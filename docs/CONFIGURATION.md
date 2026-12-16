# Configuration

What the sync copies, and where each setting lives.

## What it does

- **Every board in one workspace is a source.** The destination board and the Sync Runs board are left out if they live there too. A new board in the workspace joins on the next run.
- **One destination row per source item.** Its **Sync ID** is the source item's ID, so each run finds it again and never makes a copy.
- **Columns are matched by exact title.** A source column is copied when the destination has a column with the same title and a type the sync can write (text, long text, numbers, date, status, dropdown, link). Other columns are named in the log and left out.
- **Only changes are written.** The destination board is the record; each run compares the source with it and writes only the cells that differ.
- **Run log.** A "Sync Runs" board, created on the first run, gets one line per run that wrote something or failed.

## Boards

**Source boards** live in one workspace. Any columns work; the example uses **Status**, **Notes**, **Due date** and **Link**.

**Destination board** needs two text columns, **Sync ID** and **Source board**, plus one column for every source column you want copied, with exactly the same title.

| Board | Example columns |
|---|---|
| Source boards | **Status**, **Notes**, **Due date**, **Link** |
| Destination | **Sync ID**, **Source board**, **Status**, **Notes**, **Due date**, **Link** |

## Settings

All settings are in `config/settings.ts`:

| Setting | What it is |
|---|---|
| `destinationBoardId` | The board rows are copied into: the number after `/boards/` in its address |
| `sourceWorkspaceId` | The workspace whose boards are copied: the number after `/workspaces/` |
| `dryRun` | `true` logs what would be written and writes nothing |
| `maxWritesPerRun` | Cap on writes per run; a bigger backlog finishes over several runs |
| `syncIdColumnTitle`, `sourceBoardColumnTitle` | Titles of the two required destination columns |
| `skippedColumnTitles` | Titles never copied |
| `writableColumnTypes` | Destination column types the sync writes to |
| `runLogWorkspace` | Workspace for the Sync Runs board; `""` turns logging off |

Tokens: `MONDAY_TOKEN_A` reads the sources and `MONDAY_TOKEN_B` writes the destination. Put them in `.env` locally and in the app's Secrets on monday code. With one account, use the same token twice. A run checks the settings and both tokens first and lists every problem in one message.

## Code

| File | What it does |
|---|---|
| `src/sync.ts` | The sync: find source boards, read items, compare, create or update |
| `src/monday.ts` | The only file that talks to monday (paging, rate-limit retries, response checks) |
| `src/runLog.ts` | Finds or creates the Sync Runs board and writes one line per run |
| `src/setup.ts` | Checks the settings and tokens before a run |
| `src/secrets.ts` | Reads the two tokens from monday code Secrets, or `.env` locally |
| `src/server.ts` | The endpoint the scheduler calls: `POST /mndy-cronjob/item-sync` |
| `src/run.ts`, `src/runOnce.ts` | One run on your computer, and the run-and-log step both entry points share |
| `src/types.ts` | Shared types: `Board`, `Column`, `Item`, `Row` |
| `test/sync.test.ts` | End-to-end test against your real boards |

It is TypeScript that Node runs directly, so there is no build step. `npm run typecheck` checks the types.

## Local output

`npm run sync` with `dryRun: true` prints what would be written:

```
---------------- Item sync ----------------
Found 2 source boards:
  Team Beta
  Team Alpha
These columns on Team Alpha weren't copied, because the destination board has no column with the same name: Internal note
DRY RUN create: Update website copy [Team Beta] ...
-------------------------------------------
Done. 5 rows checked, 5 changed, 5 would be written, 0 failed.
```

A second real run prints `0 changed`. `npm test` runs the sync and checks that every source item is on the destination with the same values, that each item appears once, and that a second run writes nothing.

## Tips

- Make the destination board read-only for people (board menu > Permissions > Viewer role for members), so nobody hand-edits synced values. The token's owner must be a board owner.
- Make source boards from one [board template](https://support.monday.com/hc/en-us/articles/19105791772690-The-Template-Editor), so their column titles always match the destination.
- The user behind `MONDAY_TOKEN_B` must be allowed to create a workspace for the run log. If not, the sync still runs and the log says why.
- To publish a change: create a new version in the Developer Center, `mapps code:push -a YOUR_APP_ID`, then promote it to live. Secrets and the schedule carry over.
