#!/bin/bash
cd "$(dirname "$0")"
if [ ! -d "node_modules/electron" ]; then
  echo "Installing Satoshi Watch desktop runtime (one-time setup)..."
  npm install
fi
# Brand the local macOS Electron helper bundle so the top-left menu bar displays "Satoshi Watch" instead of "Electron"
PLIST="node_modules/electron/dist/Electron.app/Contents/Info.plist"
if [ -f "$PLIST" ] && [ -x "/usr/libexec/PlistBuddy" ]; then
  /usr/libexec/PlistBuddy -c "Set :CFBundleName Satoshi Watch" "$PLIST" 2>/dev/null || true
  /usr/libexec/PlistBuddy -c "Set :CFBundleDisplayName Satoshi Watch" "$PLIST" 2>/dev/null || true
fi
npm start
