#!/usr/bin/env bash
# Build the Eye Gaze Study macOS app archive.
#
# Produces dist/EyeGazeStudy-macOS-<version>.zip containing EyeGazeStudy.app:
# a double-clickable app that serves the bundled app and docs on 127.0.0.1 and
# opens the default browser. Python is bundled (PyInstaller onefile), so the
# app runs without any installation. The archive is unsigned — see the
# Gatekeeper note in docs/packaging.html.
#
# Usage (from the repo root, on macOS, with uv installed):
#     packaging/build_macos.sh
#
# The version string comes from $EYEGAZE_VERSION, else the pyproject version,
# else today's date. PyInstaller cannot cross-compile: run on macOS for the
# .app (the CI workflow builds both artifacts on native runners).

set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="${EYEGAZE_VERSION:-}"
if [ -z "$VERSION" ]; then
  VERSION="$(sed -n 's/^version = "\(.*\)"$/\1/p' pyproject.toml | head -1)"
fi
if [ -z "$VERSION" ]; then
  VERSION="$(date +%Y.%m.%d)"
fi

echo "Building EyeGazeStudy $VERSION binary (PyInstaller onefile)..."
uv sync --group build
uv run pyinstaller packaging/eye_gaze_study.spec --noconfirm

APP="dist/EyeGazeStudy.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp dist/EyeGazeStudy "$APP/Contents/MacOS/EyeGazeStudy"
chmod +x "$APP/Contents/MacOS/EyeGazeStudy"
cp packaging/eye_gaze_study.png "$APP/Contents/Resources/eye_gaze_study.png"

cat > "$APP/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleName</key>              <string>EyeGazeStudy</string>
    <key>CFBundleDisplayName</key>       <string>Eye Gaze Study</string>
    <key>CFBundleIdentifier</key>        <string>io.github.mrhunsaker.eyegazestudy</string>
    <key>CFBundleVersion</key>           <string>$VERSION</string>
    <key>CFBundleShortVersionString</key><string>$VERSION</string>
    <key>CFBundleExecutable</key>        <string>EyeGazeStudy</string>
    <key>CFBundlePackageType</key>       <string>APPL</string>
    <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
    <key>LSMinimumSystemVersion</key>    <string>10.15</string>
    <key>NSHighResolutionCapable</key>   <true/>
</dict>
</plist>
EOF

( cd dist && zip -qry "EyeGazeStudy-macOS-$VERSION.zip" EyeGazeStudy.app )
echo "Done: dist/EyeGazeStudy-macOS-$VERSION.zip"
