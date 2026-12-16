// End-to-end check: `npm test`. Runs the sync for real, then checks the destination board against the source boards.
// It reads every destination row and compares it, column by column, with the source item it came from.
// Then it runs the sync a second time and confirms nothing was written, because nothing changed.
// It checks promises U1, U2 and U3 in docs/CONTRACTS.md.

import * as settings from "./config/settings.js";
import { ALIASES, SKIP_TITLES, WRITABLE_TYPES, ITEM_FIELDS } from "./config/columns.js";
import { getColumns, fetchItems } from "./src/monday.js";
import { runSync, findSources } from "./src/sync.js";

// Refuse to run on a half-filled settings file, or in dry-run mode (a dry run writes nothing to check).
const ids = [settings.DESTINATION_BOARD_ID, settings.WATCH_WORKSPACE_ID];
if (settings.DRY_RUN || ids.some(id => !id || id.startsWith("YOUR_"))) {
  console.log("Not running: set DRY_RUN = false and fill in every ID in config/settings.js first.");
  process.exit(1);
}

const problems = { U1: [], U2: [], U3: [] };
const cleanTitle = title => title.replace(/^[\s\u{1F000}-\u{1FFFF}]+/u, "").trim();

// 1. Run the sync once, so the destination board is up to date.
console.log("Running the sync...");
await runSync();

// 2. Work out, straight from the source boards, which rows the destination should have and what's in them.
const destinationColumns = await getColumns(settings.DESTINATION_BOARD_ID, "MONDAY_TOKEN_B");
const destinationByTitle = Object.fromEntries(destinationColumns.map(column => [cleanTitle(column.title), column]));
const syncIdId = destinationByTitle[settings.SYNC_ID_TITLE].id;
const includedId = destinationByTitle[settings.INCLUDED_TITLE]?.id;
const expected = {}; // row key -> { name, checked, cells: { destination column ID: text } }

for (const source of await findSources()) {
  const titleOf = Object.fromEntries(source.columns.map(column => [column.id, column.title]));
  const items = await fetchItems(source.boardId, "MONDAY_TOKEN_A", ITEM_FIELDS);
  const firstSubitem = items.flatMap(item => item.subitems)[0];
  if (firstSubitem) (await getColumns(firstSubitem.board.id, "MONDAY_TOKEN_A")).forEach(column => titleOf[column.id] = column.title);

  // Source cell text, keyed by the destination column it should land in.
  const cellsFor = columnValues => {
    const cells = {};
    for (const cell of columnValues) {
      const title = titleOf[cell.id];
      if (SKIP_TITLES.includes(title) || title === source.checkTitle || title === source.splitTitle) continue;
      const destination = destinationByTitle[ALIASES[title] || title];
      if (destination && WRITABLE_TYPES.includes(destination.type) && cell.text) cells[destination.id] = cell.text;
    }
    return cells;
  };

  for (const item of items) {
    const text = title => (item.column_values.find(cell => titleOf[cell.id] === title) || {}).text || "";
    const hasCheckColumn = source.columns.some(column => column.title === source.checkTitle);
    const checked = !hasCheckColumn || text(source.checkTitle) === source.checkYes;
    const units = source.subitems
      ? item.subitems.map(sub => ({ id: sub.id, name: sub.name, cells: { ...cellsFor(item.column_values), ...cellsFor(sub.column_values) } }))
      : [{ id: item.id, name: item.name, cells: cellsFor(item.column_values) }];
    const hasSplitColumn = source.splitTitle && source.columns.some(column => column.title === source.splitTitle);
    const parts = hasSplitColumn ? text(source.splitTitle).split(",").map(part => part.trim()).filter(Boolean) : [null];
    const splitDestination = hasSplitColumn && destinationByTitle[ALIASES[source.splitTitle] || source.splitTitle];
    for (const unit of units) for (const part of parts) {
      expected[part ? unit.id + "|" + part : unit.id] = {
        name: part ? unit.name + " - " + part : unit.name,
        checked,
        cells: {
          ...unit.cells,
          ...(splitDestination ? { [splitDestination.id]: part } : {}),
          [destinationByTitle[settings.SOURCE_BOARD_TITLE].id]: source.name,
        },
      };
    }
  }
}

// 3. Compare every destination row with what the source says it should be.
const destinationRows = await fetchItems(settings.DESTINATION_BOARD_ID, "MONDAY_TOKEN_B", "id name column_values { id text }");
const seen = new Set();
let matching = 0;

for (const row of destinationRows) {
  const text = id => (row.column_values.find(cell => cell.id === id) || {}).text || "";
  const key = text(syncIdId);
  const want = expected[key];
  if (seen.has(key)) problems.U2.push(`"${row.name}" appears twice on the destination board (key ${key})`);
  seen.add(key);
  if (!want) { problems.U1.push(`"${row.name}" is on the destination board but no longer comes from any source item`); continue; }

  const rowProblems = [];
  // The sync never renames a row after creating it, so the name is only compared for information.
  if (row.name !== want.name) console.log(`  note: "${row.name}" was renamed on the source to "${want.name}" (the sync doesn't rename rows)`);
  if (includedId && (text(includedId) === "v") !== want.checked) rowProblems.push(`"${settings.INCLUDED_TITLE}" should be ${want.checked ? "ticked" : "unticked"}`);
  for (const column of destinationColumns) {
    if (!WRITABLE_TYPES.includes(column.type) || column.id === syncIdId) continue;
    const got = text(column.id);
    const wanted = want.cells[column.id] || "";
    if (got !== wanted) rowProblems.push(`"${column.title}" is "${got}" but the source says "${wanted}"`);
  }
  if (rowProblems.length) problems.U1.push(`"${row.name}": ` + rowProblems.join("; "));
  else matching++;
}

// Every checked source row must be on the destination. (Unchecked rows are only copied once they're checked.)
const missing = Object.entries(expected).filter(([key, want]) => want.checked && !seen.has(key));
missing.forEach(([, want]) => problems.U1.push(`"${want.name}" passes the check on the source but is missing from the destination board`));

// 4. Run the sync again. Nothing changed, so it should write nothing.
console.log("Running the sync a second time...");
const second = await runSync();
if (second.processed !== 0) problems.U3.push(`The second run wrote ${second.processed} rows; it should write 0 when nothing changed`);

const promises = {
  U1: "Copy: every checked source row is on the destination board with the same values",
  U2: "No duplicates: each row appears once on the destination board",
  U3: "Quiet when nothing changed: the second run wrote nothing",
};
console.log("");
console.log(`Source rows: ${Object.keys(expected).length} (${Object.values(expected).filter(want => want.checked).length} pass the check)`);
console.log(`Destination rows: ${destinationRows.length}, matching the source exactly: ${matching}`);
console.log(`Writes on the second run: ${second.processed}`);
for (const [id, promise] of Object.entries(promises)) {
  console.log(`${problems[id].length ? "FAIL" : "PASS"}  ${id} ${promise}`);
  problems[id].forEach(problem => console.log("        problem: " + problem));
}
const failed = Object.values(problems).some(list => list.length);
console.log(failed ? "FAIL" : "PASS");
process.exit(failed ? 1 : 0);
