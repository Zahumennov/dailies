#!/bin/bash
# Builds build/icon.icns from design/icon.svg using tools that ship with macOS
# (sips, iconutil) plus the Electron already installed for the app.
set -euo pipefail
cd "$(dirname "$0")/.."

work="$(mktemp -d)"
iconset="$work/icon.iconset"
mkdir "$iconset"

./node_modules/.bin/electron design/render-icon.js "$work/icon-1024.png"

# macOS wants each size twice: plain and "@2x" for Retina screens.
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" "$work/icon-1024.png" --out "$iconset/icon_${size}x${size}.png" >/dev/null
  double=$((size * 2))
  sips -z "$double" "$double" "$work/icon-1024.png" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done

iconutil --convert icns "$iconset" --output build/icon.icns
cp "$work/icon-1024.png" design/icon.png
rm -rf "$work"
echo "Wrote build/icon.icns and design/icon.png"
