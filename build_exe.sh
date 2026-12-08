#!/bin/sh
# PDFView.exe derlemesi (Windows 10/11, amd64). Gerekenler: Node.js (npm ci), Go 1.24+
set -e
cd "$(dirname "$0")"
node build.mjs
cd launcher
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -mod=vendor -trimpath -ldflags "-H windowsgui -s -w" -o ../dist/PDFView.exe .
ls -la ../dist
