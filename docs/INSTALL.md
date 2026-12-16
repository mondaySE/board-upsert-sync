# Install guide

This page takes you from nothing to a sync that runs on its own every 5 minutes. Follow the steps in order. Commands go in a **terminal**: on a Mac open the app **Terminal**; on Windows open **PowerShell** from the Start menu. Type or paste each command and press Enter.

Plan on about 45 minutes. Most of it is waiting for installs and the first upload.

## 0. What you need

- A monday.com account for the source boards (account A) and one for the destination board (account B). They can be the same account.
- Permission to create apps in the Developer Center on account B. Admins have it; if the "Create app" button is missing, ask an admin.
- A Mac or Windows computer where you can install programs.

## 1. Install Node.js and VS Code

Node.js runs JavaScript on your computer. VS Code is an editor for reading and changing the files.

- Node.js: https://nodejs.org/en/download (pick the version marked **LTS**, run the installer, click Next until done).
- VS Code: https://code.visualstudio.com/download

Close the terminal, open it again, then check:

```
node --version
```

You should see: a version number of 22 or higher, for example `v24.14.1`.

## 2. Get the code

Either download it (no git needed): on the project's GitHub page click **Code > Download ZIP**, unzip it, and remember where the folder is. Or, if you have git:

```
git clone https://github.com/mondaySE/board-upsert-sync.git
```

Then move into the folder (replace the path with wherever yours is):

```
cd board-upsert-sync
```

You should see: no output. Typing `ls` (Mac) or `dir` (Windows) lists `config`, `src`, `README.md` and the other files.

## 3. Install the project's libraries

```
npm install
```

You should see: a line like `added 174 packages`. Warnings about "vulnerabilities" are normal and can be ignored for now.

## 4. Get your API token

The token is the password the app uses to read and write boards as you.

In monday, click your profile picture (top right) > **Developers**. This opens the Developer Center. Click **API token** on the left, then **Copy**.

![API token page](images/01-api-token.png)

You should see: the token as a row of asterisks with **Copy** and **Show** next to it. Never paste it into a chat or an email. If you use two accounts, do this once in each.

## 5. Set up your boards and settings

**Source boards** (account A): put them all in one workspace. Each needs the *marker* column, which is how the app recognises a source board. With the example settings that's a dropdown column called **Regions**, plus a status column **Approved** with a label **Yes** (only "Yes" rows are copied). Columns on subitems are copied too.

![A source board](images/02-source-board.png)

**Destination board** (account B): text columns **Sync ID** and **Source board**, an optional checkbox column **Included**, and one column for every source column you want copied, with the same title.

![The destination board](images/03-destination-columns.png)

Open `config/settings.js` in VS Code (File > Open Folder, pick the project folder) and fill in the two IDs:

| Setting | Where to find it |
|---|---|
| `DESTINATION_BOARD_ID` | Open the destination board. It's the number in the address bar after `/boards/`. |
| `WATCH_WORKSPACE_ID` | Open the source workspace. It's the number in the address bar after `/workspaces/`. |

Column titles that differ between source and destination go in `config/columns.js` under `ALIASES` (the example maps "Regions" to "Region" and "Link" to "Asset link"). How a source board is read (marker, check, subitems, split) is in `config/sources.js`; each option is explained at the top of that file.

You should see: no more `"YOUR_..."` values in `config/settings.js`.

## 6. Run it once on your computer

Make a copy of `.env.example` called `.env`:

```
cp .env.example .env
```

(Windows: `copy .env.example .env`.) Open `.env` in VS Code and paste your token after both `=` signs (`MONDAY_TOKEN_A` reads the sources, `MONDAY_TOKEN_B` writes the destination; with one account they're the same). `.env` stays on your computer: it is never committed or uploaded.

First a dry run, which shows what would be written and writes nothing. In `config/settings.js` set `DRY_RUN = true`, save, then:

```
npm run sync
```

You should see something like:

```
---------------- Item sync ----------------
Found 2 source boards:
  Team Beta
  Team Alpha
Skipped (no marker column): Sync destination
These columns on Team Alpha weren't copied, because the destination board has no column with the same name: Notes
DRY RUN create: Video teaser - West [Team Beta] ...
-------------------------------------------
Done. 7 rows checked, 6 changed, 6 would be written, 0 failed.
```

"weren't copied" lines name source columns with no matching destination column. That's how you catch a typo in a title.

Now set `DRY_RUN = false`, save, and run `npm run sync` again. The rows appear on the destination board. Run it a third time:

```
Done. 7 rows checked, 0 changed, 0 written, 0 failed.
```

`0 changed` means it only writes when something changed.

## 7. Install the monday apps CLI

The CLI ("command-line interface") is monday's tool for uploading code and managing the app from the terminal.

```
npm install -g @mondaycom/apps-cli
mapps init
```

`mapps init` asks for an access token: paste the same API token as in step 4.

You should see: `mapps --version` prints a version such as `@mondaycom/apps-cli/4.10.8`.

## 8. Create the app in the Developer Center

In monday: profile picture > **Developers** > **Create app**. Give it a name and a slug (a short permanent ID, letters and dashes), then **Create app**.

![Create new app](images/04-create-app.png)

On the app's page, scroll to **App ID** and copy the number. The commands below call it `YOUR_APP_ID`.

![App ID](images/05-app-id.png)

You should see: the app in your list with a **v1 Draft** version.

## 9. Upload the code

This sends the project to monday's servers. It takes about 5 to 10 minutes the first time.

```
mapps code:push -a YOUR_APP_ID
```

You should see, at the end:

```
Using version - 12345678 for app id - YOUR_APP_ID
...
Deployment successfully finished, deployment url: https://....us.monday.app
```

Your `.env` file is not uploaded (the upload skips everything listed in `.gitignore`).

## 10. Add your tokens as secrets

Secrets are where the app keeps your tokens on monday's servers. This tab only works after the first upload in step 9; before that it says "No monday code release found".

In the Developer Center, open your app > **Host on monday** > **Server-side code** > **Secrets**, then **Add new secret**.

![The Secrets tab](images/06-secrets-tab.png)

Type the key `MONDAY_TOKEN_A`, paste your token into **Secret - US** (leave EU, AU and IL empty unless your app runs there), and click **Save**. Do the same for `MONDAY_TOKEN_B`.

![Add new secret](images/07-add-secret.png)

You should see: both keys listed on the Secrets tab. The values can't be read back, only replaced.

If the Secrets tab keeps showing grey loading bars, set them from the terminal instead (this puts the token in your terminal history, so prefer the tab when it works):

```
mapps code:secret -i YOUR_APP_ID -m set -k MONDAY_TOKEN_A -v "paste-your-token-here"
mapps code:secret -i YOUR_APP_ID -m set -k MONDAY_TOKEN_B -v "paste-your-token-here"
mapps code:secret -i YOUR_APP_ID -m list-keys
```

The last command lists the key names (never the values), so you can check both are there.

## 11. Create the scheduled job

A scheduled job calls the app on a timer. `*/5 * * * *` means every 5 minutes ([what the five fields mean](https://crontab.guru/#*/5_*_*_*_*)).

```
mapps scheduler:create -a YOUR_APP_ID -n item-sync -e item-sync -s "*/5 * * * *" -d "Runs the board sync every 5 minutes" -r 1 -b 10 -t 300
```

`-r 1` retries a failed run once, `-b 10` waits 10 seconds before that retry, `-t 300` allows each run up to 5 minutes.

You should see:

```
| (index) | name        | description                           | schedule      | targetUrl    | ...
| 0       | 'item-sync' | 'Runs the board sync every 5 minutes' | '*/5 * * * *' | '/item-sync' | ...
```

## 12. Promote to live

The scheduler only calls the **live** version of the app. On the app's page, click **Promote to live** (top left) and confirm.

![Promote to live](images/08-promote.png)

Or from the terminal (the version ID is the number after `/app_versions/` in the app page's address):

```
mapps app:promote -a YOUR_APP_ID -i YOUR_VERSION_ID
```

You should see: `App is now in live status`, and the version label changes from **Draft** to **Live**.

If you promoted before adding the secrets, runs fail with `Missing token: MONDAY_TOKEN_B` in the logs. That is expected. The running app may keep failing for a while after you save them, because it reads secrets when it starts; to apply them right away, publish a new version: on the app's page click **New version** (where "Promote to live" was), run `mapps code:push -a YOUR_APP_ID` again, then promote it.

## 13. Check that it works

Run the job once now instead of waiting for the timer:

```
mapps scheduler:run -a YOUR_APP_ID -n item-sync
```

You should see: `Successfully triggered job: item-sync`. Then, within a minute:

**On the destination board,** every row that passed the check is there, one per subitem and region, with its **Sync ID** and **Source board** filled in:

![The destination board after a run](images/09-destination-after.png)

**On the Sync Runs board** (in a workspace called "Board Sync", created on the first run), **Last run** shows the time of the latest run, and each run that wrote something adds a line with its counts. Click a run's **Details** cell to see which rows it wrote.

![The Sync Runs board](images/10-sync-runs.png)

**In the Developer Center,** your app > **Host on monday** > **Logs** shows what each run printed. A run with nothing to do ends like this:

![Logs](images/11-logs.png)

```
Done. 8 rows checked, 0 changed, 0 written, 0 failed.
```

**Monitoring** (just above Logs) lists each scheduled call. A `404` there means the live version doesn't have the code: repeat steps 9 and 12.

From now on the job runs every 5 minutes. Change something on a source board, wait up to 5 minutes, and the destination follows.

## Troubleshooting

These are real errors from setting this up.

| You see | Why | Fix |
|---|---|---|
| `Missing token: MONDAY_TOKEN_B` in the logs | The secrets aren't saved yet (or `.env` is empty, when running locally) | Add both secrets (step 10) or fill in `.env` (step 6) |
| Secrets tab says "No monday code release found" | The code hasn't been uploaded yet | Run `mapps code:push` (step 9) first |
| `mapps scheduler:create` stops and asks a question | An optional flag is missing | Answer the question, or use the full command from step 11 |
| `This status label doesn't exist` next to a row | A status label used on a source board doesn't exist on the destination column | Add the same label to the destination's status column; the row is retried on the next run |
| `monday asked us to slow down. Waiting 13 seconds.` | Your account hit monday's per-minute API limit | Nothing; the app waits and retries by itself |
| `Region parameter is not allowed for this app` | `-z` was added to `mapps code:push` | Leave out `-z` |
