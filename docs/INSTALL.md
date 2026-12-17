# Install and update

## First install
1. Put `DeskLite.exe` in any folder: local (`C:\DeskLite`) or a team share.
2. Run it. First run asks to create a user: name, team, password (8+ characters).
3. Settings › Data folder: set where tickets are stored (default `Documents\DeskLite`).
4. Right-click the exe › Pin to taskbar.

If Windows shows "Windows protected your PC": More info › Run anyway, or Properties › Unblock.

## PCs that accept only text files
The exe can travel as text and be rebuilt on the PC with the C# compiler built into Windows (`csc.exe`, .NET Framework 4):
1. On a build machine: `tools/pack.sh` → `DeskLite.exe.b64.txt` and an updated `tools/unpack.cs` (holds the exe's SHA-256).
2. On the PC, in one folder: `DeskLite.exe.b64.txt` (keep `.txt`), `unpack.cs`, `unpack.bat`.
3. Run `unpack.bat`. Expected: `OK: DeskLite.exe written and verified (<bytes> bytes)`. A damaged or partial file writes nothing.
4. Delete the three helper files.

`unpack.bat` uses `pushd`, so it works from a network share (`cmd` warns "UNC paths are not supported", harmless).
Note: rebuilding an exe from text is a pattern EDR/SOC tools may flag. Clear it with security first where that matters.

## Upgrading from v4
1. Close v4 and end `DeskLite.exe` and `msedge.exe` in Task Manager (v4 runs in Edge; a leftover Edge window makes the new exe think it is a second copy).
2. Move the v4 files (`index.html`, `style.css`, `app.js`, `DeskLite.cs`, `build.bat`, old exe) to an archive folder.
3. Run the v5 exe. Users, passwords, settings and the data folder carry over unchanged.
