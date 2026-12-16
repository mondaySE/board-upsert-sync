// Copies every item from every board in the source workspace to the destination board, matched by Sync ID.
import { settings } from "../config/settings.ts";
import { checkSetup } from "./setup.ts";
import { createItem, fetchItems, getColumns, listBoards, updateItem } from "./monday.ts";
import { RUN_LOG_BOARD_NAME } from "./runLog.ts";
import type { Board, Cell, Column, ColumnValue, ColumnValues, Row, SyncResult } from "./types.ts";

type ColumnMap = Record<string, Column>;
type Report = Pick<SyncResult, "written" | "unmapped" | "errors">;

const log = console.log;

function plainError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  try {
    return JSON.parse(message)[0].message;
  } catch {
    return message;
  }
}

function formatValue(type: string, text: string): ColumnValue {
  switch (type) {
    case "status": return { label: text };
    case "dropdown": return { labels: text.split(", ") };
    case "date": return { date: text };
    case "link": return { url: text, text };
    default: return text;
  }
}

// The text monday shows for a value, so it can be compared with the destination's current cell.
function displayedText(value: ColumnValue): string {
  if (typeof value === "string") return value;
  if ("label" in value) return value.label;
  if ("labels" in value) return value.labels.join(", ");
  if ("date" in value) return value.date;
  if ("url" in value) return value.url;
  return value.text;
}

function mapColumns(source: Board, destinationByTitle: Record<string, Column>, report: Report): ColumnMap {
  const map: ColumnMap = {};
  const skipped: string[] = [];
  for (const column of source.columns) {
    if (settings.skippedColumnTitles.includes(column.title)) continue;
    const destination = destinationByTitle[column.title];
    if (!destination) skipped.push(column.title);
    else if (!settings.writableColumnTypes.includes(destination.type)) skipped.push(`${column.title} (type ${destination.type})`);
    else map[column.id] = destination;
  }
  if (skipped.length) {
    log(`These columns on ${source.name} weren't copied, because the destination board has no column with the same name: ${skipped.join(", ")}`);
    report.unmapped.push(`${source.name}: ${skipped.join("; ")}`);
  }
  return map;
}

function valuesFrom(cells: Cell[], map: ColumnMap): ColumnValues {
  const values: ColumnValues = {};
  for (const cell of cells) {
    const destination = map[cell.id];
    if (destination && cell.text) values[destination.id] = formatValue(destination.type, cell.text);
  }
  return values;
}

export async function findSources(): Promise<Board[]> {
  const boards = await listBoards("MONDAY_TOKEN_A", settings.sourceWorkspaceId);
  // monday lists each board's hidden companion boards here too; only real boards count.
  const sources = boards.filter(board =>
    board.type === "board" && board.id !== settings.destinationBoardId && board.name !== RUN_LOG_BOARD_NAME);
  log(`Found ${sources.length} source boards:`);
  for (const source of sources) log(`  ${source.name}`);
  return sources;
}

async function readSourceRows(sources: Board[], destinationByTitle: Record<string, Column>, report: Report): Promise<Row[]> {
  const rows: Row[] = [];
  for (const source of sources) {
    try {
      const map = mapColumns(source, destinationByTitle, report);
      for (const item of await fetchItems(source.id, "MONDAY_TOKEN_A")) {
        rows.push({ syncId: item.id, name: item.name, boardName: source.name, values: valuesFrom(item.column_values, map) });
      }
    } catch (error) {
      log(`FAILED source ${source.name}: ${plainError(error)}`);
      report.errors.push(`Board ${source.name}: ${plainError(error)}`);
    }
  }
  return rows;
}

type DestinationRow = { id: string; cells: Record<string, string> };

async function readDestination(syncIdColumnId: string): Promise<Record<string, DestinationRow>> {
  const bySyncId: Record<string, DestinationRow> = {};
  for (const item of await fetchItems(settings.destinationBoardId, "MONDAY_TOKEN_B")) {
    const syncId = item.column_values.find(cell => cell.id === syncIdColumnId)?.text;
    if (syncId) bySyncId[syncId] = { id: item.id, cells: Object.fromEntries(item.column_values.map(cell => [cell.id, cell.text ?? ""])) };
  }
  return bySyncId;
}

function changedValues(values: ColumnValues, existing: DestinationRow): ColumnValues {
  return Object.fromEntries(Object.entries(values).filter(([id, value]) => displayedText(value) !== existing.cells[id]));
}

export async function runSync(): Promise<SyncResult> {
  checkSetup();
  const destinationColumns = await getColumns(settings.destinationBoardId, "MONDAY_TOKEN_B");
  const destinationByTitle = Object.fromEntries(destinationColumns.map(column => [column.title, column]));
  const syncIdColumn = destinationByTitle[settings.syncIdColumnTitle];
  const sourceBoardColumn = destinationByTitle[settings.sourceBoardColumnTitle];
  if (!syncIdColumn || !sourceBoardColumn) {
    throw new Error(`The destination board needs text columns titled "${settings.syncIdColumnTitle}" and "${settings.sourceBoardColumnTitle}"`);
  }

  log("---------------- Item sync ----------------");
  const report: Report = { written: [], unmapped: [], errors: [] };
  const sources = await findSources();
  const rows = await readSourceRows(sources, destinationByTitle, report);
  const destination = await readDestination(syncIdColumn.id);

  let changed = 0, processed = 0, pending = 0, failed = 0;
  for (const row of rows) {
    const existing = destination[row.syncId];
    const allValues = { ...row.values, [syncIdColumn.id]: row.syncId, [sourceBoardColumn.id]: row.boardName };
    const values = existing ? changedValues(allValues, existing) : allValues;
    if (Object.keys(values).length === 0) continue;
    changed++;
    if (processed >= settings.maxWritesPerRun) { pending++; continue; }
    processed++;

    if (settings.dryRun) {
      log(`DRY RUN ${existing ? "update" : "create"}: ${row.name} [${row.boardName}] ${Object.keys(values).join(", ")}`);
      continue;
    }
    try {
      if (existing) await updateItem(settings.destinationBoardId, existing.id, values);
      else await createItem(settings.destinationBoardId, row.name, values);
      report.written.push(`${existing ? "updated" : "created"} ${row.name}`);
      log(`  ${existing ? "Updated" : "Created"} ${row.name}`);
    } catch (error) {
      failed++;
      log(`FAILED ${row.name} [${row.boardName}]: ${plainError(error)}`);
      report.errors.push(`${row.name} [${row.boardName}]: ${plainError(error)}`);
    }
  }

  log("-------------------------------------------");
  log(`Done. ${rows.length} rows checked, ${changed} changed, ${processed - failed} ${settings.dryRun ? "would be written" : "written"}, ` +
    `${failed} failed${pending ? `, ${pending} left for the next run` : ""}.`);
  return { boards: sources.length, rows: rows.length, changed, processed, failed, pending, ...report };
}
