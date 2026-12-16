// Settings for the sync; replace the "YOUR_..." values (docs/CONFIGURATION.md explains each one).
export const settings = {
  destinationBoardId: "YOUR_DESTINATION_BOARD_ID",
  sourceWorkspaceId: "YOUR_SOURCE_WORKSPACE_ID",
  dryRun: false,
  maxWritesPerRun: 150,
  syncIdColumnTitle: "Sync ID",
  sourceBoardColumnTitle: "Source board",
  skippedColumnTitles: ["Name", "Sync ID", "Source board"],
  writableColumnTypes: ["text", "long_text", "numbers", "date", "status", "dropdown", "link"],
  runLogWorkspace: "Board Sync",
};
