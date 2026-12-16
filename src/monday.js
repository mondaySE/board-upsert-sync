// The only file that talks to the monday API. Everything else asks this file for data.
//
// It uses fetch, which is built into Node. fetch is "asynchronous": it starts the request and hands back a promise of the answer.
// Writing `await` in front of it means "wait here for the answer", so the code still reads top to bottom.
// Any function that uses `await` is marked `async`, and whoever calls it also writes `await`.
// Docs: https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch
//       https://developer.monday.com/api-reference/docs/basics
// Next step, once this feels familiar: monday's official client, @mondaydotcomorg/api, wraps these calls (https://www.npmjs.com/package/@mondaydotcomorg/api).

import { getToken } from "./secrets.js";

export async function callMonday(tokenName, query, variables, attempt = 1) {
  const token = getToken(tokenName);
  const res = await fetch("https://api.monday.com/v2", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: token },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.text();
  let json = {};
  try {
    json = JSON.parse(body);
  } catch (e) {
    if (res.status !== 429) throw new Error("Not JSON. Status " + res.status + ": " + body.slice(0, 300));
  }
  // monday limits how much you can ask for per minute. When you hit the limit it says how long to wait,
  // so wait that long and try again (up to 3 times). Docs: https://developer.monday.com/api-reference/docs/rate-limits
  const waitSeconds = res.headers.get("retry-after") || json.errors?.[0]?.extensions?.retry_in_seconds;
  if ((res.status === 429 || json.errors) && waitSeconds && attempt < 3) {
    console.log("monday asked us to slow down. Waiting " + waitSeconds + " seconds.");
    await new Promise(resolve => setTimeout(resolve, waitSeconds * 1000));
    return callMonday(tokenName, query, variables, attempt + 1);
  }
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  return json;
}

// Reads every item on a board. `fields` is the list of fields to return for each item.
export async function fetchItems(boardId, tokenName, fields) {
  const first = await callMonday(tokenName,
    `query ($boardIds: [ID!]) { boards(ids: $boardIds) { items_page(limit: 100) { cursor items { ${fields} } } } }`,
    { boardIds: [boardId] });
  let page = first.data.boards[0].items_page;
  let items = page.items;
  while (page.cursor) {
    const next = await callMonday(tokenName,
      `query ($cursor: String!) { next_items_page(limit: 100, cursor: $cursor) { cursor items { ${fields} } } }`,
      { cursor: page.cursor });
    page = next.data.next_items_page;
    items = items.concat(page.items);
  }
  return items;
}

export async function getColumns(boardId, tokenName) {
  const res = await callMonday(tokenName,
    `query ($boardIds: [ID!]) { boards(ids: $boardIds) { columns { id title type } } }`,
    { boardIds: [boardId] });
  const board = res.data.boards[0];
  if (!board) throw new Error("No board found for ID " + boardId + ". Check the ID and that this token's account owns the board.");
  return board.columns;
}

export async function listAllBoards(tokenName, workspaceId) {
  let boards = [];
  let page = 1;
  while (true) {
    const res = await callMonday(tokenName,
      `query ($page: Int!, $wsIds: [ID!]) {
        boards(limit: 25, page: $page, state: active, workspace_ids: $wsIds) { id name type columns { id title type } }
      }`,
      { page, wsIds: [workspaceId] });
    const batch = res.data.boards;
    boards = boards.concat(batch);
    if (batch.length < 25) break;
    page++;
  }
  return boards;
}

// The only writes, all with token B: the sync never writes to account A.
export async function createItem(boardId, name, values, groupId) {
  return callMonday("MONDAY_TOKEN_B",
    `mutation ($boardId: ID!, $name: String!, $values: JSON!, $groupId: String) {
      create_item(board_id: $boardId, item_name: $name, column_values: $values, group_id: $groupId) { id }
    }`,
    { boardId, name, values: JSON.stringify(values), groupId });
}

export async function updateItem(boardId, itemId, values) {
  return callMonday("MONDAY_TOKEN_B",
    `mutation ($boardId: ID!, $itemId: ID!, $values: JSON!) {
      change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $values) { id }
    }`,
    { boardId, itemId, values: JSON.stringify(values) });
}

// ---- Sync Runs board (src/runLog.js). All token B. ----

// Two runs at once can each create a copy; always picking the oldest (lowest ID) keeps every run on the same one.
const oldest = list => list.sort((a, b) => Number(a.id) - Number(b.id))[0];

// The ID of the active workspace with this exact name, or undefined.
export async function findWorkspaceId(name) {
  let matches = [];
  for (let page = 1; ; page++) {
    const res = await callMonday("MONDAY_TOKEN_B",
      `query ($page: Int!) { workspaces(limit: 100, page: $page, state: active) { id name } }`, { page });
    matches = matches.concat(res.data.workspaces.filter(w => w.name === name));
    if (res.data.workspaces.length < 100) return oldest(matches)?.id;
  }
}

// The active board with this name in a workspace: its columns, groups and "Last run" item. Or undefined.
export async function findRunLogBoard(workspaceId, boardName) {
  const res = await callMonday("MONDAY_TOKEN_B",
    `query ($workspaceIds: [ID!]) { boards(workspace_ids: $workspaceIds, state: active, limit: 100) {
      id name columns { id title } groups { id title }
      items_page(limit: 1, query_params: { rules: [{ column_id: "name", compare_value: ["Last run"] }] }) { items { id } }
    } }`,
    { workspaceIds: [workspaceId] });
  const board = oldest(res.data.boards.filter(b => b.name === boardName));
  if (!board) return undefined;
  return { id: board.id, columns: board.columns, groups: board.groups, lastRunItemId: board.items_page.items[0]?.id };
}

export async function createWorkspace(name) {
  const res = await callMonday("MONDAY_TOKEN_B",
    `mutation ($name: String!) { create_workspace(name: $name, kind: open) { id } }`, { name });
  return res.data.create_workspace.id;
}

// An empty board: just the Name column and one group.
export async function createBoard(name, workspaceId) {
  const res = await callMonday("MONDAY_TOKEN_B",
    `mutation ($name: String!, $workspaceId: ID!) {
      create_board(board_name: $name, board_kind: public, workspace_id: $workspaceId, empty: true) { id groups { id } }
    }`,
    { name, workspaceId });
  return res.data.create_board;
}

export async function createColumn(boardId, title, type, defaults) {
  return callMonday("MONDAY_TOKEN_B",
    `mutation ($boardId: ID!, $title: String!, $type: ColumnType!, $defaults: JSON) {
      create_column(board_id: $boardId, title: $title, column_type: $type, defaults: $defaults) { id }
    }`,
    { boardId, title, type, defaults: defaults && JSON.stringify(defaults) });
}

export async function renameGroup(boardId, groupId, title) {
  return callMonday("MONDAY_TOKEN_B",
    `mutation ($boardId: ID!, $groupId: String!, $title: String!) {
      update_group(board_id: $boardId, group_id: $groupId, group_attribute: title, new_value: $title) { id }
    }`,
    { boardId, groupId, title });
}

// A new group placed just below another one.
export async function createGroup(boardId, title, belowGroupId) {
  return callMonday("MONDAY_TOKEN_B",
    `mutation ($boardId: ID!, $title: String!, $belowGroupId: String) {
      create_group(board_id: $boardId, group_name: $title, relative_to: $belowGroupId, position_relative_method: after_at) { id }
    }`,
    { boardId, title, belowGroupId });
}
