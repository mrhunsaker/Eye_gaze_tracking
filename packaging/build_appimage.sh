#!/usr/bin/env bash
# Build the Eye Gaze Study Linux AppImage.
#
# Produces dist/EyeGazeStudy-<version>-x86_64.AppImage: a single-file desktop
# application that serves the bundled app and docs on 127.0.0.1 and opens the
# default browser. Python is bundled (PyInstaller onefile), so nothing needs to
# be installed on the target machine.
#
# Usage (from the repo root, on Linux, with uv installed):
#     packaging/build_appimage.sh [path-to-appimagetool]
#
# appimagetool is resolved in this order: the optional argument, a program on
# the PATH, or a download of the official latest release. The version string
# comes from $EYEGAZE_VERSION, else the pyproject version, else today's date.

set -euo pipefail
cd "$(dirname "$0")/.."

APPIMAGETOOL="${1:-}"
if [ -z "$APPIMAGETOOL" ]; then
  if command -v appimagetool >/dev/null 2>&1; then
    APPIMAGETOOL="appimagetool"
  else
    APPIMAGETOOL="$(mktemp -d)/appimagetool-x86_64.AppImage"
    echo "Downloading appimagetool..."
    curl -fsSL -o "$APPIMAGETOOL" \
      https://github.com/AppImage/appimagetool/releases/latest/download/appimagetool-x86_64.AppImage
    chmod +x "$APPIMAGETOOL"
  fi
fi

VERSION="${EYEGAZE_VERSION:-}"
if [ -z "$VERSION" ]; then
  VERSION="$(sed -n 's/^version = "\(.*\)"$/\1/p' pyproject.toml | head -1)"
fi
if [ -z "$VERSION" ]; then
  VERSION="$(date +%Y.%m.%d)"
fi

echo "Building EyeGazeStudy $VERSION binary (PyInstaller onefile)..."
uv sync --group build
uv run pyinstaller packaging/eye_gaze_study.spec --noconfirm --distpath build/appimage

APPDIR="build/appimage/EyeGazeStudy.AppDir"
rm -rf "$APPDIR"
mkdir -p "$APPDIR/usr/bin"
cp build/appimage/EyeGazeStudy "$APPDIR/usr/bin/EyeGazeStudy"
cp packaging/eye_gaze_study.png "$APPDIR/eye_gaze_study.png"

cat > "$APPDIR/eye-gaze-study.desktop" <<'EOF'
[Desktop Entry]
Name=Eye Gaze Study
Comment=Browser-based eye-gaze study tool; serves http://127.0.0.1 only
Exec=EyeGazeStudy
Icon=eye_gaze_study
Type=Application
Categories=Science;
StartupNotify=true
EOF

cat > "$APPDIR/AppRun" <<'EOF'
#!/bin/sh
exec "$(dirname "$(readlink -f "$0")")/usr/bin/EyeGazeStudy" "$@"
EOF
chmod +x "$APPDIR/AppRun"

mkdir -p dist
OUT="dist/EyeGazeStudy-$VERSION-x86_64.AppImage"
echo "Packing $OUT..."
RUNTIME_FILE="$(mktemp -d)/runtime-x86_64"
curl -fsSL -o "$RUNTIME_FILE" \
  https://github.com/AppImage/type2-runtime/releases/download/continuous/runtime-x86_64
"$APPIMAGETOOL" --appimage-extract-and-run --runtime-file "$RUNTIME_FILE" "$APPDIR" "$OUT"
echo "Done: $OUT"
