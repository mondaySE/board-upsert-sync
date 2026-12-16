// Writes a line to the "Sync Runs" board after each run, so you can see on monday what the sync did.
// Every run that writes or fails gets one item;
// the "Last run" item at the top updates on every run, so you can see the job is alive.
// The board sets itself up: if the workspace or board doesn't exist yet, the first run creates them.
// Both are found by name every run, so no ID is stored anywhere.
// If logging itself breaks, the sync doesn't care: the error is printed and the run carries on.

import { SYNC_RUNS_WORKSPACE, DRY_RUN } from "../config/settings.js";
import {
  findWorkspaceId, findRunLogBoard, createWorkspace, createBoard, createColumn, renameGroup, createGroup,
  createItem, updateItem,
} from "./monday.js";

const BOARD_NAME = "Sync Runs";
const COLUMNS = [
  ["Started", "date"],
  ["Duration (s)", "numbers"],
  ["Boards found", "numbers"],
  ["Rows", "numbers"],
  ["Changed", "numbers"],
  ["Written", "numbers"],
  ["Failed", "numbers"],
  ["Status", "status", { labels: { 1: "OK", 2: "Failed", 3: "Partial" } }],
  ["Details", "long_text"],
];

const MAX_DETAILS = 4000; // characters; long text cells can hold more, but nobody reads that much

// Finds the "Sync Runs" board in the log workspace, creating the workspace and board if they're missing.
async function findOrCreateBoard() {
  let workspaceId = await findWorkspaceId(SYNC_RUNS_WORKSPACE);
  if (!workspaceId) {
    workspaceId = await createWorkspace(SYNC_RUNS_WORKSPACE);
    console.log("Created workspace " + SYNC_RUNS_WORKSPACE + " for the run log");
  }
  const existing = await findRunLogBoard(workspaceId, BOARD_NAME);
  if (existing) return existing;

  const board = await createBoard(BOARD_NAME, workspaceId);
  const columns = [];
  for (const [title, type, defaults] of COLUMNS) {
    const res = await createColumn(board.id, title, type, defaults);
    columns.push({ id: res.data.create_column.id, title });
  }
  const lastRunGroupId = board.groups[0].id;
  await renameGroup(board.id, lastRunGroupId, "Last run");
  const runs = await createGroup(board.id, "Runs", lastRunGroupId);
  console.log("Created the " + BOARD_NAME + " board in " + SYNC_RUNS_WORKSPACE);
  // Built from what was just created: monday can take a moment before a new board shows up in searches.
  return { id: board.id, columns, groups: [{ id: lastRunGroupId, title: "Last run" }, { id: runs.data.create_group.id, title: "Runs" }] };
}

// startedAt: when the run began. totals: what checkBoard returned. error: set if checkBoard threw.
export async function logRun(startedAt, totals, error) {
  if (!SYNC_RUNS_WORKSPACE || DRY_RUN) return; // logging off, or a dry run that wrote nothing
  try {
    const board = await findOrCreateBoard();
    const columnId = title => board.columns.find(c => c.title === title)?.id;
    const run = totals || { boards: 0, rows: 0, changed: 0, processed: 0, failed: 0, written: [], unmapped: [], errors: [] };
    const writtenCount = run.processed - run.failed;
    // Failed: the run crashed, or every write it tried failed. Partial: some rows or boards failed.
    const status = error || (run.processed > 0 && writtenCount === 0) ? "Failed" : run.errors.length ? "Partial" : "OK";

    // Dates in monday are stored in UTC: { date: "2026-12-16", time: "19:03:12" }
    const startedIso = startedAt.toISOString();
    const started = { date: startedIso.slice(0, 10), time: startedIso.slice(11, 19) };

    // "Last run" updates on every run, even when nothing changed.
    const lastRun = { [columnId("Started")]: started, [columnId("Status")]: { label: status } };
    if (board.lastRunItemId) await updateItem(board.id, board.lastRunItemId, lastRun);
    else await createItem(board.id, "Last run", lastRun, (board.groups.find(g => g.title === "Last run") || board.groups[0]).id);

    // A run item only when something was written or something failed.
    if (!error && writtenCount === 0 && run.errors.length === 0) return;
    const details = [
      error ? "Run failed: " + error.message : "",
      run.errors.length ? "Errors:\n" + run.errors.join("\n") : "",
      run.written.length ? "Written:\n" + run.written.join("\n") : "",
      run.unmapped.length ? "Columns not synced:\n" + run.unmapped.join("\n") : "",
    ].filter(Boolean).join("\n\n").slice(0, MAX_DETAILS);

    const runsGroup = board.groups.find(g => g.title === "Runs") || board.groups[0];
    await createItem(board.id, startedIso.slice(0, 19).replace("T", " ") + " UTC", {
      [columnId("Started")]: started,
      [columnId("Duration (s)")]: String(Math.round((Date.now() - startedAt) / 1000)),
      [columnId("Boards found")]: String(run.boards),
      [columnId("Rows")]: String(run.rows),
      [columnId("Changed")]: String(run.changed),
      [columnId("Written")]: String(writtenCount),
      [columnId("Failed")]: String(run.failed),
      [columnId("Status")]: { label: status },
      [columnId("Details")]: { text: details },
    }, runsGroup.id);
  } catch (e) {
    console.log("Couldn't write to the Sync Runs board (the sync itself is fine): " + e.message);
  }
}
