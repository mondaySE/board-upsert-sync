// The sync itself: runSync copies rows from the source boards to the destination board.
// Each run: find the source boards, turn their items into rows, compare every row with the destination board,
// and create or update only what differs. Rows are matched by their Sync ID, so nothing is ever duplicated.
// Functions that talk to monday are `async` and use `await` (see src/monday.js). Loops that wait on monday use
// `for (const x of list)` instead of `list.forEach(...)`, because forEach doesn't wait for `await` inside it.

import {
  DESTINATION_BOARD_ID, WATCH_WORKSPACE_ID, DRY_RUN, MAX_WRITES_PER_RUN, SYNC_ID_TITLE, SOURCE_BOARD_TITLE, INCLUDED_TITLE,
} from "../config/settings.js";
import { DEFAULTS, OVERRIDES } from "../config/sources.js";
import { ALIASES, SKIP_TITLES, WRITABLE_TYPES, ITEM_FIELDS } from "../config/columns.js";
import { fetchItems, getColumns, listAllBoards, createItem, updateItem } from "./monday.js";

// On monday code, anything printed with console.log shows up in the app's logs.
const log = console.log;

// What happened in the current run, for the Sync Runs board (see src/runLog.js).
let report = { written: [], unmapped: [], errors: [] };

// ================= HELPERS =================

// monday's error as one plain sentence (the API sends a block of JSON), for the Sync Runs board.
function shortError(error) {
  try { return JSON.parse(error.message)[0].message; } catch { return error.message; }
}

// The text monday shows for a value we'd send, so it can be compared with what's on the destination board.
function textOf(value) {
  if (typeof value !== "object") return value;          // text, long_text, numbers
  if ("label" in value) return value.label;             // status
  if ("labels" in value) return value.labels.join(", "); // dropdown
  if ("date" in value) return value.date;               // date
  if ("url" in value) return value.url;                 // link
  if ("checked" in value) return value.checked === "true" ? "v" : ""; // checkbox
  return JSON.stringify(value);
}

// Removes leading colour icons (🟦 🟨 🟩) from a column title
function cleanTitle(title) {
  title = title.trim();
  while (title.length && title.codePointAt(0) >= 0x1F000) {
    title = title.slice(String.fromCodePoint(title.codePointAt(0)).length).trim();
  }
  return title;
}

// Wraps a value in the format each column type expects
function formatValue(type, text) {
  switch (type) {
    case "status":   return { label: text };
    case "dropdown": return { labels: text.split(", ") };
    case "date":     return { date: text };
    case "link":     return { url: text, text: text };
    default:         return text; // text, long_text, numbers
  }
}

// Source column ID -> { destinationId, type }, for one source board's columns
function mapColumns(sourceColumns, destinationByTitle, skipTitles, label) {
  const map = {};
  const skipped = [];
  sourceColumns.forEach(column => {
    if (skipTitles.includes(column.title)) return;
    const destination = destinationByTitle[ALIASES[column.title] || column.title];
    if (!destination) { skipped.push(column.title); return; }
    if (!WRITABLE_TYPES.includes(destination.type)) { skipped.push(column.title + " (type " + destination.type + ")"); return; }
    map[column.id] = { destinationId: destination.id, type: destination.type };
  });
  if (skipped.length) {
    log("These columns on " + label + " weren't copied, because the destination board has no column with the same name: " + skipped.join(", "));
    report.unmapped.push(label + ": " + skipped.join("; "));
  }
  return map;
}

// Converts an item's column values into destination column values. Empty cells are left out.
function valuesFrom(columnValues, map) {
  const values = {};
  columnValues.forEach(cell => {
    const mapping = map[cell.id];
    if (mapping && cell.text) values[mapping.destinationId] = formatValue(mapping.type, cell.text);
  });
  return values;
}

// Turns one source item into destination rows: one per item (or per subitem), times one per split value.
function buildRows(source, item, context) {
  const checkCell = item.column_values.find(cell => cell.id === context.checkId);
  const checked = !context.checkId || (!!checkCell && checkCell.text === source.checkYes);
  const parentValues = valuesFrom(item.column_values, context.parentMap);
  const units = source.subitems
    ? item.subitems.map(sub => ({ id: sub.id, name: sub.name, values: { ...parentValues, ...valuesFrom(sub.column_values, context.subitemMap) } }))
    : [{ id: item.id, name: item.name, values: parentValues }];
  if (!context.splitId) return units.map(unit => ({ key: unit.id, name: unit.name, checked, values: unit.values }));

  // Split mode: "North, East" becomes two rows, keyed "<id>|North" and "<id>|East".
  const splitCell = item.column_values.find(cell => cell.id === context.splitId);
  const parts = splitCell && splitCell.text ? splitCell.text.split(",").map(part => part.trim()).filter(Boolean) : [];
  const target = context.splitDestination;
  return units.flatMap(unit => parts.map(part => ({
    key: unit.id + "|" + part,
    name: unit.name + " - " + part,
    checked,
    values: { ...unit.values, ...(target ? { [target.id]: formatValue(target.type, part) } : {}) },
  })));
}

// Finds the source boards: every board in the watched workspace that has the marker column.
export async function findSources() {
  const sources = [];
  const notSources = [];
  for (const board of await listAllBoards("MONDAY_TOKEN_A", WATCH_WORKSPACE_ID)) {
    if (board.type !== "board") continue; // skip the hidden boards that hold subitems
    const source = { ...DEFAULTS, ...OVERRIDES[board.name], ...OVERRIDES[board.id], name: board.name, boardId: board.id, columns: board.columns };
    if (board.columns.some(column => column.title === source.markerTitle)) sources.push(source);
    else notSources.push(board.name);
  }
  log("Found " + sources.length + " source boards:");
  sources.forEach(source => log("  " + source.name));
  if (notSources.length) log("Skipped (no marker column): " + notSources.join(", "));
  return sources;
}

// ================= SYNC =================
export async function runSync() {
  const destinationByTitle = {};
  (await getColumns(DESTINATION_BOARD_ID, "MONDAY_TOKEN_B")).forEach(column => destinationByTitle[cleanTitle(column.title)] = column);
  const syncIdColumn = destinationByTitle[SYNC_ID_TITLE];
  const sourceBoardColumn = destinationByTitle[SOURCE_BOARD_TITLE];
  if (!syncIdColumn || !sourceBoardColumn) {
    throw new Error(`The destination board needs text columns titled "${SYNC_ID_TITLE}" and "${SOURCE_BOARD_TITLE}"`);
  }
  const includedColumn = destinationByTitle[INCLUDED_TITLE]; // optional

  // 1. Find the source boards
  log("---------------- Item sync ----------------");
  report = { written: [], unmapped: [], errors: [] };
  const sources = await findSources();

  // 2. Build destination-ready rows from every source board
  const rows = [];
  for (const source of sources) {
    try {
      const checkColumn = source.columns.find(column => column.title === source.checkTitle); // missing = every row counts
      const splitColumn = source.splitTitle && source.columns.find(column => column.title === source.splitTitle);
      const parentMap = mapColumns(source.columns, destinationByTitle,
        SKIP_TITLES.concat([source.checkTitle, source.splitTitle]), source.name);

      const items = await fetchItems(source.boardId, "MONDAY_TOKEN_A", ITEM_FIELDS);
      let subitemMap = {};
      const firstSubitem = items.flatMap(item => item.subitems)[0];
      if (source.subitems && firstSubitem) {
        subitemMap = mapColumns(await getColumns(firstSubitem.board.id, "MONDAY_TOKEN_A"), destinationByTitle,
          SKIP_TITLES, source.name + " subitems");
      }

      const context = {
        parentMap, subitemMap,
        checkId: checkColumn && checkColumn.id,
        splitId: splitColumn && splitColumn.id,
        splitDestination: source.splitTitle && destinationByTitle[ALIASES[source.splitTitle] || source.splitTitle],
      };
      items.forEach(item => {
        buildRows(source, item, context).forEach(row => rows.push({ ...row, boardName: source.name }));
      });
    } catch (error) {
      log("FAILED source " + source.name + ": " + error.message);
      report.errors.push("Board " + source.name + ": " + shortError(error));
    }
  }

  // 3. Index the destination rows by Sync ID, with each row's current cell text.
  // The destination board is the record; there's no saved state. Each run compares the source with it directly.
  const destinationByKey = {};
  (await fetchItems(DESTINATION_BOARD_ID, "MONDAY_TOKEN_B", "id column_values { id text }")).forEach(item => {
    const keyCell = item.column_values.find(cell => cell.id === syncIdColumn.id);
    if (keyCell && keyCell.text) {
      destinationByKey[keyCell.text] = { id: item.id, cells: Object.fromEntries(item.column_values.map(cell => [cell.id, cell.text || ""])) };
    }
  });

  // 4. Write only what differs, capped per run. Rows past the cap are left for the next run.
  let changed = 0;
  let processed = 0;
  let pending = 0;
  let failed = 0;
  for (const row of rows) {
    const existing = destinationByKey[row.key];
    if (!existing && !row.checked) continue;   // not checked and not on the destination yet: nothing to write

    const values = { ...row.values, [syncIdColumn.id]: row.key, [sourceBoardColumn.id]: row.boardName };
    if (includedColumn) values[includedColumn.id] = { checked: row.checked ? "true" : "false" };
    // For an existing row, keep only the columns whose text differs from what the destination shows now.
    if (existing) {
      Object.keys(values).forEach(id => {
        if (textOf(values[id]) === existing.cells[id]) delete values[id];
      });
      if (Object.keys(values).length === 0) continue;   // already up to date
    }
    changed++;
    if (processed >= MAX_WRITES_PER_RUN) { pending++; continue; }
    processed++;

    if (DRY_RUN) {
      log((existing ? "DRY RUN update: " : "DRY RUN create: ") + row.name + " [" + row.boardName + "] " + Object.keys(values).join(", "));
      continue;
    }
    try {
      if (existing) {
        await updateItem(DESTINATION_BOARD_ID, existing.id, values);
      } else {
        await createItem(DESTINATION_BOARD_ID, row.name, values);
      }
      report.written.push((existing ? "updated " : "created ") + row.name);
      log("  " + (existing ? "Updated " : "Created ") + row.name);
    } catch (error) {
      failed++;
      log("FAILED " + row.name + " [" + row.boardName + "]: " + error.message);
      report.errors.push(row.name + " [" + row.boardName + "]: " + shortError(error));
    }
  }

  log("-------------------------------------------");
  log("Done. " + rows.length + " rows checked, " + changed + " changed, " + (processed - failed) + (DRY_RUN ? " would be written, " : " written, ") +
    failed + " failed" + (pending ? ", " + pending + " left for the next run" : "") + ".");
  return { boards: sources.length, rows: rows.length, changed, processed, failed, pending, ...report };
}
