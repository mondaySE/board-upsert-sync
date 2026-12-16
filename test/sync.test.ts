// End-to-end test against real monday boards (no mocks): promises U1, U2 and U3 in docs/CONTRACTS.md.
import { beforeAll, describe, expect, it } from "vitest";
import { settings } from "../config/settings.ts";
import { fetchItems, getColumns } from "../src/monday.ts";
import { findSources, runSync } from "../src/sync.ts";
import type { Column, Item, SyncResult } from "../src/types.ts";

type TitledItem = { board: string; name: string; id: string; cells: Record<string, string> };

function byTitle(item: Item, columns: Column[]): Record<string, string> {
  const titleOf = Object.fromEntries(columns.map(column => [column.id, column.title]));
  return Object.fromEntries(item.column_values.map(cell => [titleOf[cell.id] ?? cell.id, cell.text ?? ""]));
}

describe("board upsert sync", () => {
  let firstRun: SyncResult;
  let sourceItems: TitledItem[];
  let destinationRows: TitledItem[];
  let destinationColumns: Column[];

  beforeAll(async () => {
    firstRun = await runSync();
    sourceItems = [];
    for (const source of await findSources()) {
      for (const item of await fetchItems(source.id, "MONDAY_TOKEN_A")) {
        sourceItems.push({ board: source.name, name: item.name, id: item.id, cells: byTitle(item, source.columns) });
      }
    }
    destinationColumns = await getColumns(settings.destinationBoardId, "MONDAY_TOKEN_B");
    destinationRows = (await fetchItems(settings.destinationBoardId, "MONDAY_TOKEN_B"))
      .map(item => ({ board: "", name: item.name, id: item.id, cells: byTitle(item, destinationColumns) }));
  });

  it("every source item is on the destination with the same values", () => {
    expect(firstRun.failed).toBe(0);
    const copiedTitles = destinationColumns
      .filter(column => settings.writableColumnTypes.includes(column.type) && !settings.skippedColumnTitles.includes(column.title))
      .map(column => column.title);
    for (const source of sourceItems) {
      const row = destinationRows.find(candidate => candidate.cells[settings.syncIdColumnTitle] === source.id);
      expect(row, `"${source.name}" from ${source.board} is missing`).toBeDefined();
      expect(row?.cells[settings.sourceBoardColumnTitle]).toBe(source.board);
      for (const title of copiedTitles) {
        if (source.cells[title]) expect(row?.cells[title], `"${title}" on "${source.name}"`).toBe(source.cells[title]);
      }
    }
  });

  it("each item appears once", () => {
    const syncIds = destinationRows.map(row => row.cells[settings.syncIdColumnTitle]).filter(Boolean);
    expect(new Set(syncIds).size).toBe(syncIds.length);
  });

  it("a second run writes nothing", async () => {
    const secondRun = await runSync();
    expect(secondRun.processed).toBe(0);
  });
});
