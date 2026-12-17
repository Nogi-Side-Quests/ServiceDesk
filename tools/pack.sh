#!/bin/sh
# Turns DeskLite.exe into DeskLite.exe.b64.txt + an unpack.cs with the matching SHA-256,
# for PCs that only accept text files. On the PC: unpack.bat rebuilds and verifies the exe.
set -e
cd "$(dirname "$0")/.."
H=$(sha256sum DeskLite.exe | cut -d' ' -f1)
base64 -w 76 DeskLite.exe > DeskLite.exe.b64.txt
sed -i "s/const string want = \"[0-9a-f]*\"/const string want = \"$H\"/" tools/unpack.cs
echo "SHA-256 $H"
