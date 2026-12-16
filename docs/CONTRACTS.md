# Board upsert sync: what it promises

What must always be true for the people who use the boards. Each promise either holds, or it is written down here as a known gap.

## Terms

| Symbol | Meaning |
|---|---|
| `W` | The watched workspace on account A (token A) |
| `S` | The source boards: every board in `W` that has the marker column |
| `D` | The destination board on account B (token B). A and B may be the same account |
| `L` | The run log: board "Sync Runs" in workspace "Board Sync" on account B |
| `r` | One row: an item or a subitem, times one per split value when a split column is set |
| `key(r)` | The row's Sync ID: `itemId` or `subitemId`, plus `|value` in split mode |
| `checked(r)` | The row's check column equals the "yes" value (no check column = checked) |
| `run` | One scheduled call of the sync, for example every 5 minutes |

## 1. What the user is promised

| # | Promise | In plain words | Checked by |
|---|---|---|---|
| U1 | **Copy.** For every checked `r` in `S`, after one `run`, `D` has an item with `key(r)` whose mapped columns equal `r`'s. | Mark a row "yes" and it shows up on the destination within one run, with the same values. | `npm test` |
| U2 | **No duplicates.** For any `k`, `D` holds at most one item with Sync ID `k`. | Running it again never makes copies. | `npm test` |
| U3 | **Quiet when nothing changed.** If `S` did not change, a `run` writes nothing to `D`. | It only touches what changed. | `npm test` (second run = 0 writes) |
| U4 | **One way.** A `run` never writes to account A. | The source boards are read-only to the sync. | Code review: `src/monday.js` |
| U5 | **New boards join on their own.** A board added to `W` with the marker column is in `S` on the next `run`, with no config change. | Make a board from the template; it syncs. | Manual |
| U6 | **Backlog drains.** A `run` makes at most `MAX_WRITES_PER_RUN` writes. What is left goes out on later runs, and nothing is dropped. | A big change finishes over a few runs. | Manual |
| U7 | **Safe to stop.** If a `run` is cut off, the next `run` finishes the job without duplicates (follows from U2 and U3). | A crash costs time, not data. | Manual |
| U8 | **Every run is visible.** Every `run` that writes to `D` or fails adds exactly one item to `L`, and updates `L`'s "Last run". Logging never stops a sync. | One line per run that did something; "Last run" shows it's alive. | Manual |
| U9 | **Sets itself up.** If `L` does not exist, the first `run` creates the workspace and the board. Later runs find them by name, so nothing is stored. | Install it, and the log appears on its own. | Manual |

### Not promised

| # | Gap | What happens |
|---|---|---|
| G1 | Deleting a source item or subitem | The destination item stays, with old values |
| G2 | Clearing a source cell | The old value stays on the destination |
| G3 | Renaming a source item | The destination item keeps its first name |
| G4 | A row stops passing the check after it synced | The destination item stays; "Included" is unticked if that column exists |
| G5 | Two runs at once (a run longer than the schedule interval) | Both may create the same new row, or, on the very first run, a spare empty log board. The app always uses the oldest log, so the spare is harmless. A lock is the fix if runs get long |
| G6 | Renaming the "Board Sync" workspace or "Sync Runs" board | The next run creates a fresh pair; the old log stays where it is |
| G7 | A split column set, but empty on an item | That item makes no rows |

## 2. Contracts between the pieces

```text
   ACCOUNT A           ┆        THE APP (monday code)       ┆   ACCOUNT B
                       ┆                                    ┆
 ┌─────────────────┐   ┆   ┌───────────┐                    ┆  ┌────────────────┐
 │ Workspace W     │──────►│  sync.js  │◄─────────────────────►│ Destination  D │
 │ (source boards) │ read  └───────────┘  read + write      ┆  └────────────────┘
 └─────────────────┘   ┆        ▲   │                       ┆  ┌────────────────┐
        ▲              ┆        │   ▼                       ┆  │ Board Sync /   │
    template           ┆   server.js  runLog.js ──────────────►│ Sync Runs    L │
                       ┆        ▲          create once, log ┆  └────────────────┘
                       ┆    scheduler                       ┆
                       ┆   config/ · secrets: token A, token B
```

**K1. Account A → sync.** *Requires:* token A can read `W`. *Guarantees:* every board, item, subitem and column title in `W`. *On violation:* the board is logged and skipped; other boards still sync.

**K2. Config → sync.** *Requires:* every source column title either equals a destination title or is in `config/columns.js`; every source board has the marker column (templates keep this true). *On violation:* an unmapped column is logged and not copied; a board without the marker column is not in `S`.

**K3. Sync → account B.** *Requires:* token B can write `D`; `D` has text columns "Sync ID" and "Source board"; every status label used on A also exists on `D`. *Guarantees:* U1 to U3. *On violation:* that row fails, is logged in `L`, and is retried next run. When monday says the API budget is spent, the app waits as told and tries again, up to 3 times.

**K4. Scheduler → server.** *Requires:* the live app version has `POST /mndy-cronjob/item-sync`. *Guarantees:* one call per schedule tick. *On violation:* 404 in the Developer Center's Monitoring.

**K5. Sync → run log.** *Requires:* token B's user may create a workspace in account B (first run only) and write to `L`. *Guarantees:* U8, U9. *On violation:* the reason goes to the app's logs, and the sync carries on.
