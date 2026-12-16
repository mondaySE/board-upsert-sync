// Writes one line per run to the "Sync Runs" board, creating its workspace and board on the first run.
import { settings } from "../config/settings.ts";
import {
  createBoard, createColumn, createGroupBelow, createItem, createWorkspace, findRunLogBoard, findWorkspaceId, renameGroup, updateItem,
} from "./monday.ts";
import type { RunLogBoard } from "./monday.ts";
import { readToken } from "./secrets.ts";
import type { ColumnValues, SyncResult } from "./types.ts";

export const RUN_LOG_BOARD_NAME = "Sync Runs";
const MAX_DETAILS_LENGTH = 4000;

const COLUMNS: { title: string; type: string; defaults?: object }[] = [
  { title: "Started", type: "date" },
  { title: "Duration (s)", type: "numbers" },
  { title: "Boards found", type: "numbers" },
  { title: "Rows", type: "numbers" },
  { title: "Changed", type: "numbers" },
  { title: "Written", type: "numbers" },
  { title: "Failed", type: "numbers" },
  { title: "Status", type: "status", defaults: { labels: { 1: "OK", 2: "Failed", 3: "Partial" } } },
  { title: "Details", type: "long_text" },
];

const EMPTY_RESULT: SyncResult = { boards: 0, rows: 0, changed: 0, processed: 0, failed: 0, pending: 0, written: [], unmapped: [], errors: [] };

async function findOrCreateBoard(): Promise<RunLogBoard> {
  let workspaceId = await findWorkspaceId(settings.runLogWorkspace);
  if (!workspaceId) {
    workspaceId = await createWorkspace(settings.runLogWorkspace);
    console.log(`Created workspace ${settings.runLogWorkspace} for the run log`);
  }
  const existing = await findRunLogBoard(workspaceId, RUN_LOG_BOARD_NAME);
  if (existing) return existing;

  const board = await createBoard(RUN_LOG_BOARD_NAME, workspaceId);
  const columns = [];
  for (const column of COLUMNS) columns.push({ id: await createColumn(board.id, column.title, column.type, column.defaults), title: column.title });
  const lastRunGroupId = board.groupIds[0];
  if (!lastRunGroupId) throw new Error("New Sync Runs board has no group");
  await renameGroup(board.id, lastRunGroupId, "Last run");
  const runsGroupId = await createGroupBelow(board.id, "Runs", lastRunGroupId);
  console.log(`Created the ${RUN_LOG_BOARD_NAME} board in ${settings.runLogWorkspace}`);
  // Built from what was just created, because a new board takes a moment to show up in searches.
  return { id: board.id, columns, groups: [{ id: lastRunGroupId, title: "Last run" }, { id: runsGroupId, title: "Runs" }] };
}

function statusOf(result: SyncResult, error: unknown): "OK" | "Partial" | "Failed" {
  const written = result.processed - result.failed;
  if (error || (result.processed > 0 && written === 0)) return "Failed";
  return result.errors.length ? "Partial" : "OK";
}

function detailsOf(result: SyncResult, error: unknown): string {
  return [
    error ? `Run failed: ${error instanceof Error ? error.message : String(error)}` : "",
    result.errors.length ? "Errors:\n" + result.errors.join("\n") : "",
    result.written.length ? "Written:\n" + result.written.join("\n") : "",
    result.unmapped.length ? "Columns not synced:\n" + result.unmapped.join("\n") : "",
  ].filter(Boolean).join("\n\n").slice(0, MAX_DETAILS_LENGTH);
}

export async function logRun(startedAt: Date, result: SyncResult | undefined, error?: unknown): Promise<void> {
  if (!settings.runLogWorkspace || settings.dryRun || !readToken("MONDAY_TOKEN_B")) return;
  try {
    const run = result ?? EMPTY_RESULT;
    const board = await findOrCreateBoard();
    const columnId = (title: string): string => board.columns.find(column => column.title === title)?.id ?? title;
    const groupId = (title: string): string | undefined => (board.groups.find(group => group.title === title) ?? board.groups[0])?.id;
    const status = statusOf(run, error);
    const startedIso = startedAt.toISOString();
    const started = { date: startedIso.slice(0, 10), time: startedIso.slice(11, 19) };

    const lastRun: ColumnValues = { [columnId("Started")]: started, [columnId("Status")]: { label: status } };
    if (board.lastRunItemId) await updateItem(board.id, board.lastRunItemId, lastRun);
    else await createItem(board.id, "Last run", lastRun, groupId("Last run"));

    const written = run.processed - run.failed;
    if (!error && written === 0 && run.errors.length === 0) return;
    await createItem(board.id, startedIso.slice(0, 19).replace("T", " ") + " UTC", {
      [columnId("Started")]: started,
      [columnId("Duration (s)")]: String(Math.round((Date.now() - startedAt.getTime()) / 1000)),
      [columnId("Boards found")]: String(run.boards),
      [columnId("Rows")]: String(run.rows),
      [columnId("Changed")]: String(run.changed),
      [columnId("Written")]: String(written),
      [columnId("Failed")]: String(run.failed),
      [columnId("Status")]: { label: status },
      [columnId("Details")]: { text: detailsOf(run, error) },
    }, groupId("Runs"));
  } catch (caught) {
    console.log(`Couldn't write to the Sync Runs board: ${caught instanceof Error ? caught.message : String(caught)}`);
  }
}
