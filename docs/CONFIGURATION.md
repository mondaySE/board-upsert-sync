# Configuration

How the sync decides what to copy, and where each setting lives.

## What it does

- **Source boards are found automatically.** Every board in the watched workspace that has the *marker* column is a source. A new board made from the same template joins on the next run.
- **Optional filter.** Only rows whose *check* column equals the "yes" value are copied.
- **Optional subitems mode.** One destination row per subitem, with the parent's values copied onto it.
- **Optional split column.** An item with "North, East" in a comma-separated column becomes two rows, one per value.
- **No saved state.** The destination board is the record. Each run compares the source with it directly and writes only the columns that differ.
- **Run log.** A "Sync Runs" board, created on the first run, gets one line per run that wrote something or failed.

## Boards

**Destination board** needs two text columns, **Sync ID** and **Source board**, and optionally a checkbox column **Included**. Add a column for every source column you want copied, with the same title, or map titles in `config/columns.js`. Titles must match exactly.

**Source boards** all live in one workspace and share the marker column. The example config expects:

| Board | Columns |
|---|---|
| Source boards | **Approved** (status: Yes / No), **Regions** (dropdown), plus anything to copy, e.g. **Priority** |
| Their subitems | anything to copy, e.g. **Due date**, **Link**, **Size** |
| Destination | **Sync ID**, **Source board**, **Included**, **Region**, **Priority**, **Due date**, **Asset link**, **Size** |

With those settings each subitem becomes one destination row per region, and only items marked **Approved = Yes** are copied.

## Settings

| File | What to set |
|---|---|
| `config/settings.js` | Destination board ID, watched workspace ID, `DRY_RUN`, `MAX_WRITES_PER_RUN`, destination column titles, run-log workspace name |
| `config/sources.js` | How a source board is recognised (`markerTitle`, `checkTitle`, `checkYes`, `subitems`, `splitTitle`) and per-board exceptions |
| `config/columns.js` | Source title to destination title (`ALIASES`), and titles never copied |
| `.env` (local) / Secrets (monday code) | `MONDAY_TOKEN_A` reads the sources, `MONDAY_TOKEN_B` writes the destination. One account: the same token twice. |

## Code

| File | What it does |
|---|---|
| `src/sync.js` | The sync: find source boards, build rows, compare, create or update |
| `src/monday.js` | The only file that talks to monday (paging, retries on rate limits) |
| `src/runLog.js` | Finds or creates the Sync Runs board and writes one line per run |
| `src/secrets.js` | Reads the two tokens from monday code Secrets, or `.env` locally |
| `src/server.js` | The endpoint the scheduler calls: `POST /mndy-cronjob/item-sync` |
| `src/run.js` | Runs the sync once on your computer |
| `test.js` | End-to-end check: runs the sync, compares every destination row with its source, runs again and expects 0 writes |

## Local output

`npm run sync` with `DRY_RUN = true` prints what would be written:

```
---------------- Item sync ----------------
Found 2 source boards:
  Team Beta
  Team Alpha
Skipped (no marker column): Sync destination
These columns on Team Alpha weren't copied, because the destination board has no column with the same name: Notes
  Created Video teaser - West
  Created Homepage banner - North
  ...
-------------------------------------------
Done. 7 rows checked, 6 changed, 6 would be written, 0 failed.
```

A second real run prints `0 changed`.

## Tips

- Make the destination board read-only for people (board menu > Permissions > Viewer role for members), so nobody hand-edits synced values. The token's owner must be a board owner.
- Make source boards from one [board template](https://support.monday.com/hc/en-us/articles/19105791772690-The-Template-Editor), so their column titles always match.
- The user behind `MONDAY_TOKEN_B` must be allowed to create a workspace for the run log. If not, the sync still runs and the log says why.
- To publish a change: create a new version in the Developer Center, `mapps code:push -a YOUR_APP_ID`, then promote it to live. Secrets and the schedule carry over.
