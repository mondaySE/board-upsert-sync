// Which source columns go to which destination columns, and which are never copied.
// Columns are matched by title. Leading colour icons (🟦 🟨) on destination titles are ignored.

// Source title -> destination title, where they differ. Titles not listed must match exactly.
export const ALIASES = {
  "Regions": "Region",
  "Link": "Asset link",
};

export const SKIP_TITLES = ["Name", "Subitems", "Item ID", "Connect boards", "Sync ID"];
export const WRITABLE_TYPES = ["text", "long_text", "numbers", "date", "status", "dropdown", "link"];
export const ITEM_FIELDS = "id name column_values { id text } subitems { id name board { id } column_values { id text } }";
