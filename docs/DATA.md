# Data

| What | Where | Notes |
| --- | --- | --- |
| Tickets, KB, CMDB | `<data folder>\events.jsonl` | Append-only event log |
| Attachments | `<data folder>\attachments\` | Served only with the run token |
| Backups | `<data folder>\backups\events-YYYYMMDD[-HHMMSS].jsonl` | Daily + manual, 30 kept |
| Exported notes / CSV | `<data folder>\notes\`, `exports\` | |
| Users + password hashes | `%APPDATA%\DeskLite\users.json` | Delete to reset a forgotten password (data stays) |
| Settings (theme, data folder, SLA, ...) | `%APPDATA%\DeskLite\settings.json` | `_dir` = data folder |
| WebView2 cache | `%LOCALAPPDATA%\DeskLite\webview\` | Safe to delete |

The data folder defaults to `Documents\DeskLite`; change it in Settings (path box or folder picker). The path is checked with a write test before it is saved.

The data files are not encrypted. The password gates the app, not the files: anyone with access to the folder can read `events.jsonl`. Do not document passwords or customer financial data in tickets.

## Restoring
- **Whole log**: close DeskLite, copy a `backups\events-*.jsonl` over `events.jsonl`, start DeskLite.
- **Merge**: Settings › Import backup accepts either a full JSON export or an `events-*.jsonl`; events are replayed on top of the current data (same keys merge, nothing is duplicated). The count shown is unique records, not lines.
