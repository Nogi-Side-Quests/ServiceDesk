# DeskLite

Personal, local service desk for technical support reps: incidents with a board, knowledge base, CMDB (customers, lines, devices).
One Windows exe, its own window, no server, no installation, no admin rights. Data stays in a folder you choose.

Current version: **5** (Go + WebView2). Version 4 (C# + Edge window) is kept under [`legacy/v4`](legacy/v4).

| Doc | What it covers |
| --- | --- |
| [Project context](docs/PROJECT.md) | Goal, terms, work-PC constraints, next steps |
| [Architecture](docs/ARCHITECTURE.md) | How the exe, the page and the data fit together |
| [Install and update](docs/INSTALL.md) | Getting the exe onto a work PC, first run, upgrading from v4 |
| [Data](docs/DATA.md) | Where tickets, users and settings live; backups; moving the data folder |
| [Customizing](docs/CUSTOMIZE.md) | The `ui` folder: colors, card order, any page change without a rebuild |
| [Build](docs/BUILD.md) | Building the exe from source |
| [Troubleshooting](docs/TROUBLESHOOTING.md) | Known errors and their fixes |
| [Changelog](docs/CHANGELOG.md) | Versions and the decisions behind them |

Nothing in this repository holds customer or company data. Keep it that way: never commit `events.jsonl`, `users.json`, `settings.json` or anything from a data folder.
