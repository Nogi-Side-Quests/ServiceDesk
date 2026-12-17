# Changelog

| Version | Date | Change |
| --- | --- | --- |
| 5 | 2026-12-17 | Review changes: follow-up date + 24h time; "+" dropdown in card titles (callers/authorized, lines/devices); identifiers card shows only picked or filled IDs; resizable table columns (saved, double-click to reset); footer credit "by Noga Elbahari · CurlyHead" |
| 5 | 2026-12-17 | Rewritten host in Go: one exe, own WebView2 window, no DLLs, no Edge, no build on the PC. Same data and users format as v4 |
| 5 | 2026-12-17 | `ui\` folder override: edit the page without rebuilding |
| 5 | 2026-12-17 | Import accepts `events-*.jsonl` and reports unique records; status chart includes "סגור"; save errors show their reason; imported events keep their original agent |
| 5 | 2026-12-17 | Fix: Edge-window mode no longer exits 8 s after start |
| 5 | 2026-12-17 | Three color sets (purple, black-and-white, neutral), each with light / balanced / dark |
| 5 | 2026-12-17 | Team setup: Cellcom purple palette and ticket form order פרטי הקריאה → INFODUMP (via `ui\`) |
| 4 | 2026-12-16 | ServiceNow-style layout, Settings (theme + brightness, recording agent + team), per-user passwords enforced in the host, idle auto-lock |
| 3 | 2026-12-16 | Page split into index.html / style.css / app.js; data folder path box |

## Decisions
- **Local, per-rep data, no sync** for now. A shared-folder JSON model (as other team tools use) is the likely next step if reps need to share.
- **Go + WebView2 single exe** chosen over v4's C#/Edge build: the work PC blocks PowerShell (no DLL download) and the team prefers no extra files; a colleague's single-exe tool proved this kind of exe runs on these PCs.
- **Password gates the app, files are not encrypted** (chosen as sufficient for now).
