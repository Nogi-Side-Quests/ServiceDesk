# Build

Requirements: Go 1.24+ on any OS (cross-compiles to Windows; no CGO).

```sh
./build.sh          # → DeskLite.exe (Windows x64, GUI subsystem, icon + version info)
./tools/pack.sh     # optional: text-only transfer files (see INSTALL.md)
```

`build.sh` runs `go-winres` to embed `winres/icon.ico`, the manifest (per-monitor DPI, common controls v6) and version info, then `go build` with `GOOS=windows`.

## Testing without Windows
`go build -o desklite .` on Linux/macOS builds a headless host (`main_other.go`): it serves the page and prints the URL and token. Open the URL in a browser to test the full UI; the folder picker is Windows-only. `DESKLITE_DATA=<dir>` points settings/users to a scratch folder.

## Environment variables
| Variable | Effect |
| --- | --- |
| `DESKLITE_DATA` | Use this folder instead of `%APPDATA%\DeskLite` |
| `DESKLITE_EDGE=1` | Force the Edge app-window fallback |
