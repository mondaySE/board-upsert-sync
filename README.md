## Overview

This is the "Board upsert sync" example monday app. It runs on [monday code](https://developer.monday.com/apps/docs/hosting-your-app-with-monday-code) on a schedule.

Every run it copies rows from the boards in one workspace (account A) into one destination board (account B, or the same account), **upserting by a unique ID**: a row that's already there is updated, never duplicated, and only the columns that changed are written.

![How the board sync works](docs/images/architecture.svg)

- **Source boards** are found automatically: every board in the watched workspace that has a chosen *marker* column. A new board made from the same template joins on the next run.
- **Optional filter:** only rows whose *check* column equals a "yes" value are copied.
- **Optional subitems mode:** one destination row per subitem, with the parent's values copied onto it.
- **Optional split column:** one item with "North, East" in a comma-separated column becomes two rows, one per value.
- **No saved state:** the destination board is the record. Each run compares the source with it directly.
- **Run log:** a "Sync Runs" board (created automatically) gets one line per run that wrote something or failed.

<br>This app demonstrates how to use:
- [Scheduled jobs on monday code](https://developer.monday.com/apps/docs/schedule-cron-jobs-in-monday-code)
- [Secrets](https://developer.monday.com/apps/docs/monday-code-javascript-sdk) with `@mondaycom/apps-sdk`
- The [monday API](https://developer.monday.com/api-reference/docs/basics): paging items, reading columns, creating and updating items, and handling [rate limits](https://developer.monday.com/api-reference/docs/rate-limits)

`docs/CONTRACTS.md` lists exactly what the sync promises, and what it doesn't do.

### What's in this folder

| File | What it does |
|---|---|
| `config/settings.js` | Destination board, watched workspace, `DRY_RUN`, `MAX_WRITES_PER_RUN`, destination column titles |
| `config/sources.js` | How a source board is recognised (marker, check, subitems, split) and per-board exceptions |
| `config/columns.js` | Which source column goes to which destination column (`ALIASES`), and which are never copied |
| `src/sync.js` | The sync: find source boards, build rows, compare, create or update |
| `src/monday.js` | The only file that talks to monday |
| `src/runLog.js` | Writes one line per run to the Sync Runs board |
| `src/secrets.js` | Reads the two API tokens |
| `src/server.js` | The endpoint the scheduler calls: `POST /mndy-cronjob/item-sync` |
| `src/run.js` | Runs the sync once on your computer |
| `test.js` | End-to-end check: runs the sync and compares every destination row with its source |

## Install guide

New to this? [docs/INSTALL.md](docs/INSTALL.md) walks through every step, from installing Node to watching the first run, with screenshots. The sections below are the short version.

## Prepare your boards

**Destination board** (account B) needs two text columns: **Sync ID** and **Source board**. Optionally add a checkbox column **Included**. Add a column for every source column you want copied, with the same title (or map titles in `config/columns.js`).

**Source boards** (account A) all live in one workspace and share the marker column. The example config expects:

| Board | Columns |
|---|---|
| Source boards | **Approved** (status: Yes / No), **Regions** (dropdown), plus anything you want copied, e.g. **Priority** |
| Their subitems | anything you want copied, e.g. **Due date**, **Link**, **Size** |
| Destination | **Sync ID**, **Source board**, **Included**, **Region**, **Priority**, **Due date**, **Asset link**, **Size** |

With those settings, each subitem becomes one destination row per region, and only items marked **Approved = Yes** are copied. Change `config/sources.js` to match your own boards.

## Install dependencies

You need [Node.js](https://nodejs.org/en/download) 22 or newer. In the project directory, run:

```
npm install
```

Copy `.env.example` to `.env` and paste your [monday API tokens](https://developer.monday.com/api-reference/docs/authentication). `MONDAY_TOKEN_A` reads the source boards; `MONDAY_TOKEN_B` writes the destination. One account? Paste the same token twice. `.env` is git-ignored and is never uploaded.

Fill in the `"YOUR_..."` IDs in `config/settings.js`.

## Run locally

Set `DRY_RUN = true` in `config/settings.js` to see what would be written, then run the sync once:

```
npm run sync
```

Example output:

```
---------------- Item sync ----------------
Found 2 source boards:
  Team Beta
  Team Alpha
Skipped (no marker column): Sync destination
These columns on Team Alpha weren't copied, because the destination board has no column with the same name: Notes
  Created Video teaser - West
  Created Homepage banner - North
  Created Homepage banner - East
  ...
-------------------------------------------
Done. 7 rows checked, 6 changed, 6 written, 0 failed.
```

Set `DRY_RUN = false` to write for real. Run it again and it says `0 changed`.

To check everything end to end:

```
npm test
```

It runs the sync, compares every destination row with its source, runs the sync again, and prints `PASS` or `FAIL` for promises U1 to U3 in `docs/CONTRACTS.md`.

## Deploy your app

Install the [monday apps CLI](https://developer.monday.com/apps/docs/command-line-interface-cli) and connect it to your account:

```
npm install -g @mondaycom/apps-cli
mapps init
```

Push the code to your app (create the app first, see below):

```
mapps code:push -a YOUR_APP_ID
```

Create the schedule, here every 5 minutes:

```
mapps scheduler:create -a YOUR_APP_ID -n item-sync -e item-sync -s "*/5 * * * *" -d "Runs the board sync every 5 minutes" -r 1 -b 10 -t 300
```

Run it once by hand instead of waiting:

```
mapps scheduler:run -a YOUR_APP_ID -n item-sync
```

To publish a change later: create a new version in the Developer Center, `mapps code:push -a YOUR_APP_ID`, then promote it to live. Secrets and the schedule carry over.

## Configure app in the monday UI

1. Open monday.com, log in, and go to the "Developers" section (profile picture > Developers).
2. Click "Create app" and give it a name. The number after `/manage/` in the address bar is your app ID.
3. After the first `mapps code:push`, open "Host on monday" > "Server-side code" > "Secrets" and add `MONDAY_TOKEN_A` and `MONDAY_TOKEN_B`.
4. Click "Promote to live". The scheduler only calls the live version.
5. Watch each run under "Host on monday" > "Logs", and each scheduled call under "Monitoring".
6. Open the "Board Sync" workspace in monday to see the "Sync Runs" board. The user behind `MONDAY_TOKEN_B` must be allowed to create a workspace; if not, the sync still runs and the log says why.

Tips:
- Make the destination board read-only for people (board menu > Permissions > Viewer role for members), so nobody hand-edits synced values. The token's owner must be a board owner.
- Make source boards from one [board template](https://support.monday.com/hc/en-us/articles/19105791772690-The-Template-Editor), so their column titles always match.

## License

MIT. See [LICENSE](LICENSE).
