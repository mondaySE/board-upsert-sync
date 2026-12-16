// Shapes shared across the app: monday boards, columns, items, and the rows the sync writes.
export type Column = { id: string; title: string; type: string };
export type Board = { id: string; name: string; type: string; columns: Column[] };
export type Cell = { id: string; text: string | null };
export type Item = { id: string; name: string; column_values: Cell[] };

export type ColumnValue =
  | string
  | { label: string }
  | { labels: string[] }
  | { date: string; time?: string }
  | { url: string; text: string }
  | { text: string };
export type ColumnValues = Record<string, ColumnValue>;

export type Row = { syncId: string; name: string; boardName: string; values: ColumnValues };

export type SyncResult = {
  boards: number;
  rows: number;
  changed: number;
  processed: number;
  failed: number;
  pending: number;
  written: string[];
  unmapped: string[];
  errors: string[];
};

export type TokenName = "MONDAY_TOKEN_A" | "MONDAY_TOKEN_B";
