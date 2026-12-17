#!/bin/sh
# Builds DeskLite.exe (Windows x64) from any OS with Go 1.24+. Not needed on the work PC.
set -e
cd "$(dirname "$0")"
go run github.com/tc-hib/go-winres@latest make --in winres/winres.json --arch amd64
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-H windowsgui -s -w" -o DeskLite.exe .
echo "Built DeskLite.exe"
