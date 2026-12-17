# Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `connection to the app failed (...)` | The exe is not running behind the window (v4: exited when a leftover Edge window took over the launch) | End `DeskLite.exe` and `msedge.exe`, start again. Fixed in v5 |
| Red banner "השמירה לדיסק נכשלה" | Writing `events.jsonl` failed | v5 shows the reason in a toast. Usually permissions or a dropped share: test with a local data folder (`C:\DeskLiteData`) |
| Import: `Unexpected non-whitespace character after JSON ... line 2` | A `.jsonl` backup was given to the v4 JSON importer | v5 accepts `.jsonl` |
| Import says N records but fewer tickets appear | v4 counted event lines | v5 counts unique records |
| Status chart total lower than ticket count | v4 chart skipped "סגור" | Fixed in v5 |
| `build.bat`: "This program is blocked by group policy" | PowerShell blocked (v4 tried to download WebView2 DLLs) | v5 needs no build on the PC |
| `unpack.bat`: "UNC paths are not supported" | Run from a network share | Harmless; `pushd` handles it |
| `unpack.bat`: CHECK FAILED | `.b64.txt` incomplete or renamed/edited | Download again; keep the `.txt` name |
| Exe ~9 MB instead of ~7 MB | The `.b64.txt` was renamed to `.exe` | Rename back, run `unpack.bat` |
| Second launch does nothing | An old instance (v4) still runs | End `DeskLite.exe` / `msedge.exe` |
| Forgot password | | Delete `%APPDATA%\DeskLite\users.json`, create the user again. Data stays |
