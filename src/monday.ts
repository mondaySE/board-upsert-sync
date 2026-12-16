// The only file that talks to the monday API: queries, writes, paging and rate-limit retries.
import { z } from "zod";
import { getToken } from "./secrets.ts";
import type { Board, Column, ColumnValues, Item, TokenName } from "./types.ts";

const MAX_ATTEMPTS = 3;

const columnSchema = z.object({ id: z.string(), title: z.string(), type: z.string() });
const boardSchema = z.object({ id: z.string(), name: z.string(), type: z.string(), columns: z.array(columnSchema) });
const itemSchema = z.object({
  id: z.string(),
  name: z.string(),
  column_values: z.array(z.object({ id: z.string(), text: z.string().nullable() })),
});
const itemsPageSchema = z.object({ cursor: z.string().nullable(), items: z.array(itemSchema) });
const idSchema = z.object({ id: z.string() });

type MondayResponse = { data?: unknown; errors?: { extensions?: { retry_in_seconds?: number } }[] };

export async function callMonday(tokenName: TokenName, query: string, variables: Record<string, unknown>, attempt = 1): Promise<unknown> {
  const response = await fetch("https://api.monday.com/v2", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: getToken(tokenName) },
    body: JSON.stringify({ query, variables }),
  });
  const body = await response.text();
  let json: MondayResponse = {};
  try {
    json = JSON.parse(body) as MondayResponse;
  } catch {
    if (response.status !== 429) throw new Error(`Not JSON. Status ${response.status}: ${body.slice(0, 300)}`);
  }
  const waitSeconds = Number(response.headers.get("retry-after") ?? json.errors?.[0]?.extensions?.retry_in_seconds ?? 0);
  if ((response.status === 429 || json.errors) && waitSeconds && attempt < MAX_ATTEMPTS) {
    console.log(`monday asked us to slow down. Waiting ${waitSeconds} seconds.`);
    await new Promise(resolve => setTimeout(resolve, waitSeconds * 1000));
    return callMonday(tokenName, query, variables, attempt + 1);
  }
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  return json.data;
}

async function query<T>(tokenName: TokenName, schema: z.ZodType<T>, text: string, variables: Record<string, unknown> = {}): Promise<T> {
  return schema.parse(await callMonday(tokenName, text, variables));
}

export async function fetchItems(boardId: string, tokenName: TokenName): Promise<Item[]> {
  const fields = "id name column_values { id text }";
  const first = await query(tokenName, z.object({ boards: z.array(z.object({ items_page: itemsPageSchema })) }),
    `query ($boardIds: [ID!]) { boards(ids: $boardIds) { items_page(limit: 100) { cursor items { ${fields} } } } }`,
    { boardIds: [boardId] });
  const firstPage = first.boards[0];
  if (!firstPage) throw new Error(`No board found for ID ${boardId}`);
  let page = firstPage.items_page;
  const items = [...page.items];
  while (page.cursor) {
    const next = await query(tokenName, z.object({ next_items_page: itemsPageSchema }),
      `query ($cursor: String!) { next_items_page(limit: 100, cursor: $cursor) { cursor items { ${fields} } } }`,
      { cursor: page.cursor });
    page = next.next_items_page;
    items.push(...page.items);
  }
  return items;
}

export async function getColumns(boardId: string, tokenName: TokenName): Promise<Column[]> {
  const result = await query(tokenName, z.object({ boards: z.array(z.object({ columns: z.array(columnSchema) })) }),
    `query ($boardIds: [ID!]) { boards(ids: $boardIds) { columns { id title type } } }`,
    { boardIds: [boardId] });
  const board = result.boards[0];
  if (!board) throw new Error(`No board found for ID ${boardId}. Check the ID and that this token's account owns the board.`);
  return board.columns;
}

export async function listBoards(tokenName: TokenName, workspaceId: string): Promise<Board[]> {
  const boards: Board[] = [];
  for (let page = 1; ; page++) {
    const result = await query(tokenName, z.object({ boards: z.array(boardSchema) }),
      `query ($page: Int!, $workspaceIds: [ID!]) {
        boards(limit: 25, page: $page, state: active, workspace_ids: $workspaceIds) { id name type columns { id title type } }
      }`,
      { page, workspaceIds: [workspaceId] });
    boards.push(...result.boards);
    if (result.boards.length < 25) return boards;
  }
}

// Writes always use token B: the sync never writes to the source account.
export async function createItem(boardId: string, name: string, values: ColumnValues, groupId?: string): Promise<void> {
  await callMonday("MONDAY_TOKEN_B",
    `mutation ($boardId: ID!, $name: String!, $values: JSON!, $groupId: String) {
      create_item(board_id: $boardId, item_name: $name, column_values: $values, group_id: $groupId) { id }
    }`,
    { boardId, name, values: JSON.stringify(values), groupId });
}

export async function updateItem(boardId: string, itemId: string, values: ColumnValues): Promise<void> {
  await callMonday("MONDAY_TOKEN_B",
    `mutation ($boardId: ID!, $itemId: ID!, $values: JSON!) {
      change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $values) { id }
    }`,
    { boardId, itemId, values: JSON.stringify(values) });
}

// Two runs at once can each create a copy, so always use the oldest (lowest ID).
const oldest = <T extends { id: string }>(list: T[]): T | undefined => [...list].sort((a, b) => Number(a.id) - Number(b.id))[0];

export async function findWorkspaceId(name: string): Promise<string | undefined> {
  const matches: { id: string; name: string }[] = [];
  for (let page = 1; ; page++) {
    const result = await query("MONDAY_TOKEN_B", z.object({ workspaces: z.array(z.object({ id: z.string(), name: z.string() })) }),
      `query ($page: Int!) { workspaces(limit: 100, page: $page, state: active) { id name } }`, { page });
    matches.push(...result.workspaces.filter(workspace => workspace.name === name));
    if (result.workspaces.length < 100) return oldest(matches)?.id;
  }
}

export type RunLogBoard = { id: string; columns: { id: string; title: string }[]; groups: { id: string; title: string }[]; lastRunItemId?: string };

export async function findRunLogBoard(workspaceId: string, boardName: string): Promise<RunLogBoard | undefined> {
  const titled = z.object({ id: z.string(), title: z.string() });
  const result = await query("MONDAY_TOKEN_B", z.object({
    boards: z.array(z.object({
      id: z.string(), name: z.string(), columns: z.array(titled), groups: z.array(titled),
      items_page: z.object({ items: z.array(idSchema) }),
    })),
  }),
    `query ($workspaceIds: [ID!]) { boards(workspace_ids: $workspaceIds, state: active, limit: 100) {
      id name columns { id title } groups { id title }
      items_page(limit: 1, query_params: { rules: [{ column_id: "name", compare_value: ["Last run"] }] }) { items { id } }
    } }`,
    { workspaceIds: [workspaceId] });
  const board = oldest(result.boards.filter(candidate => candidate.name === boardName));
  if (!board) return undefined;
  return { id: board.id, columns: board.columns, groups: board.groups, lastRunItemId: board.items_page.items[0]?.id };
}

export async function createWorkspace(name: string): Promise<string> {
  const result = await query("MONDAY_TOKEN_B", z.object({ create_workspace: idSchema }),
    `mutation ($name: String!) { create_workspace(name: $name, kind: open) { id } }`, { name });
  return result.create_workspace.id;
}

export async function createBoard(name: string, workspaceId: string): Promise<{ id: string; groupIds: string[] }> {
  const result = await query("MONDAY_TOKEN_B", z.object({ create_board: z.object({ id: z.string(), groups: z.array(idSchema) }) }),
    `mutation ($name: String!, $workspaceId: ID!) {
      create_board(board_name: $name, board_kind: public, workspace_id: $workspaceId, empty: true) { id groups { id } }
    }`,
    { name, workspaceId });
  return { id: result.create_board.id, groupIds: result.create_board.groups.map(group => group.id) };
}

export async function createColumn(boardId: string, title: string, type: string, defaults?: object): Promise<string> {
  const result = await query("MONDAY_TOKEN_B", z.object({ create_column: idSchema }),
    `mutation ($boardId: ID!, $title: String!, $type: ColumnType!, $defaults: JSON) {
      create_column(board_id: $boardId, title: $title, column_type: $type, defaults: $defaults) { id }
    }`,
    { boardId, title, type, defaults: defaults && JSON.stringify(defaults) });
  return result.create_column.id;
}

export async function renameGroup(boardId: string, groupId: string, title: string): Promise<void> {
  await callMonday("MONDAY_TOKEN_B",
    `mutation ($boardId: ID!, $groupId: String!, $title: String!) {
      update_group(board_id: $boardId, group_id: $groupId, group_attribute: title, new_value: $title) { id }
    }`,
    { boardId, groupId, title });
}

export async function createGroupBelow(boardId: string, title: string, aboveGroupId: string): Promise<string> {
  const result = await query("MONDAY_TOKEN_B", z.object({ create_group: idSchema }),
    `mutation ($boardId: ID!, $title: String!, $aboveGroupId: String) {
      create_group(board_id: $boardId, group_name: $title, relative_to: $aboveGroupId, position_relative_method: after_at) { id }
    }`,
    { boardId, title, aboveGroupId });
  return result.create_group.id;
}
