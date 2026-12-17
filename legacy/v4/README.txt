DeskLite - local helpdesk for one rep (incidents + board, CMDB), ServiceNow-style

FILES (one folder, preferably local such as C:\DeskLite): index.html, style.css, app.js, DeskLite.cs, DeskLite.ico, build.bat

BUILD (once; no admin, no SDK)
 1. End any running DeskLite.exe (Task Manager -> Details).
 2. Double-click build.bat. If the PC can reach nuget.org it downloads 3 Microsoft WebView2 files next to the exe,
    and the app then opens in its own window (no Edge window). If not, it builds the Edge app-window version.
 3. Run DeskLite.exe. Pin it: right-click -> Pin to taskbar.

FIRST RUN
 - Create the first user: name, team, password (8+ characters). Every new ticket opens with that team and name.
 - Later runs show a login screen. Lock button in the top bar; auto-lock after N idle minutes (Settings -> Security).
 - Settings: appearance (theme + brightness), recording agent and team, SLA hours, users, data folder, import/export.
 - Forgot the password: delete %APPDATA%\DeskLite\users.json and create the user again (data files stay).
 - The password protects the app. events.jsonl itself is not encrypted.

DATA: Documents\DeskLite (change in Settings: type a path, press the apply button).
 events.jsonl (history), backups\ (daily, 30 kept), notes\ (TXT), exports\. No server, no sync.
