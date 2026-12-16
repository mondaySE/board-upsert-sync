// Which boards the sync uses, and how it behaves. Replace every "YOUR_..." value with your own.
//
// How to find an ID:
//   Board ID:      open the board; it's the number in the address bar after /boards/
//   Workspace ID:  open the workspace; it's the number in the address bar after /workspaces/

export const DESTINATION_BOARD_ID = "YOUR_DESTINATION_BOARD_ID"; // the board rows are copied into (token B's account)
export const WATCH_WORKSPACE_ID = "YOUR_SOURCE_WORKSPACE_ID";    // workspace whose boards are synced (token A's account)

export const DRY_RUN = false;            // true = log what would be written, write nothing
export const MAX_WRITES_PER_RUN = 150;   // caps writes per run so a big backlog finishes across several runs

// Column titles on the destination board.
export const SYNC_ID_TITLE = "Sync ID";            // text column: each row's unique ID, used to find it again (upsert)
export const SOURCE_BOARD_TITLE = "Source board";  // text column: the name of the board the row came from
export const INCLUDED_TITLE = "Included";          // optional checkbox column: ticked while the source row passes the check

export const SYNC_RUNS_WORKSPACE = "Board Sync";   // workspace for the "Sync Runs" log board (made on first run). "" = no logging
