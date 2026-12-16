// How the sync recognises a source board, and how to read it.
// Every board in the watched workspace (WATCH_WORKSPACE_ID in config/settings.js) that has the marker column
// is a source board. A new board made from the same template joins on the next run, with no change here.
//
//   markerTitle  boards with a column of this title are source boards
//   checkTitle   optional: only rows whose cell in this column equals checkYes are copied ("" = copy every row;
//                a board without this column also copies every row)
//   checkYes     the label that means yes
//   subitems     false = one row per item; true = one row per subitem (parent values are copied onto each)
//   splitTitle   optional: a column of comma-separated values (e.g. a dropdown). Each value becomes its own row,
//                and the value is written to the destination column of the same title. "" = no splitting

export const DEFAULTS = { markerTitle: "Regions", checkTitle: "Approved", checkYes: "Yes", subitems: true, splitTitle: "Regions" };

// Boards that differ from the defaults, by board name or board ID. Only list what's different, e.g.:
//   "Archive board": { checkTitle: "" },
export const OVERRIDES = {};
