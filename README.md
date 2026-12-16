# Board upsert sync

A [monday code](https://developer.monday.com/apps/docs/hosting-your-app-with-monday-code) app that copies rows from boards in one workspace into a single destination board, on a schedule. Rows are matched by a unique ID, so each run updates what changed and never creates duplicates. Source and destination can be on different monday accounts.

![How the board sync works](docs/images/architecture.svg)

## Quick start

Requires [Node.js](https://nodejs.org/en/download) 22 or newer.

```
npm install
cp .env.example .env        # add your monday API token(s)
npm run sync                # one run on your computer (DRY_RUN in config/settings.js)
npm test                    # end-to-end check
```

Deploy with the [monday apps CLI](https://developer.monday.com/apps/docs/command-line-interface-cli):

```
npm install -g @mondaycom/apps-cli
mapps init
mapps code:push -a YOUR_APP_ID
mapps scheduler:create -a YOUR_APP_ID -n item-sync -e item-sync -s "*/5 * * * *" -d "Runs the board sync every 5 minutes" -r 1 -b 10 -t 300
```

Then add the token secrets in the Developer Center and promote the version to live.

## Documentation

| | |
|---|---|
| [Install guide](docs/INSTALL.md) | Every step from a new computer to the first scheduled run, with screenshots |
| [Configuration](docs/CONFIGURATION.md) | Boards, settings, options and what each file does |
| [Contracts](docs/CONTRACTS.md) | What the sync guarantees, and what it doesn't |

## License

[MIT](LICENSE)
