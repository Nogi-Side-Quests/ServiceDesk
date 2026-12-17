# Architecture

DeskLite is a small web app packed into one exe: a local HTTP server plus a window that shows its page.

```
DeskLite.exe
├── local server  ── 127.0.0.1:<random port>, per-run token
│     ├── GET  /                index.html (+ boot data injected)
│     ├── GET  /style.css /app.js
│     ├── GET  /api/file        attachments
│     └── POST /api/*           auth, load, append, backup, kv, setdir, ...
├── window        ── WebView2 (the Edge engine Windows already has)
│                    fallback: Edge app window if WebView2 is missing
└── embedded page ── ui/index.html, ui/style.css, ui/app.js
                     (a ui\ folder next to the exe overrides them)
```

## Backend (`server.go`)
- Listens only on `127.0.0.1`, random port, written to `%APPDATA%\DeskLite\port.txt`.
- Every API call needs the `X-Token` header; the token is random per run and injected into the page. Requests with another `Host` are refused, so other local programs and web pages cannot call it.
- **Password gate in the backend**: until a user logs in, every data call returns `locked`. Passwords: PBKDF2-HMAC-SHA1, 100 000 rounds, 16-byte salt, 32-byte hash, base64 (same format as v4's .NET `Rfc2898DeriveBytes`). 5 wrong attempts lock login for 60 s.
- **Event log**: data is an append-only `events.jsonl`, one JSON event per line: `{"e":"ticket","k":"INC-00001","op":"put","f":{...},"t":"<ISO time>","u":"<agent>"}`. The page replays all lines on load; the latest `put` per key wins, `del` marks deletion. Nothing is ever rewritten in place, so a crash can cost at most the last line (repaired on next append).
- Daily automatic backup of the log on first load each day, plus manual backups; 30 kept.

## Window (`main_windows.go`)
- Uses `github.com/jchv/go-webview2`. The WebView2 loader is embedded and loaded from memory: no DLL files.
- Single instance via a named mutex: a second launch brings the open window to the front.
- If the WebView2 runtime is missing, it opens an Edge `--app` window with its own profile and stays alive while the page pings every 15 s (exits ~3 min after the window closes, or after 90 s if the page never connects).

## Frontend (`ui/`)
Plain HTML/CSS/JS, no framework, no network calls outside the local server. Hebrew RTL. Themes: light, balanced (mid), dark, plus a brightness slider. All colors are CSS variables at the top of `style.css`.
