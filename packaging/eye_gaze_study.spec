# PyInstaller spec for the Eye Gaze Study Windows executable.
#
# Produces a single-file dist/EyeGazeStudy.exe that serves the bundled app and
# docs on 127.0.0.1 and opens the default browser. Build from the repo root:
#
#     uv sync --group build
#     uv run pyinstaller packaging/eye_gaze_study.spec --noconfirm
#
# PyInstaller cannot cross-compile: run this on Windows.

import os
import sys

SPEC_DIR = os.path.dirname(os.path.abspath(SPEC))
ROOT = os.path.dirname(SPEC_DIR)

a = Analysis(
    [os.path.join(ROOT, "serve.py")],
    pathex=[ROOT],
    binaries=[],
    datas=[
        (os.path.join(ROOT, "app"), "app"),
        (os.path.join(ROOT, "docs"), "docs"),
        (os.path.join(ROOT, ".env.template"), "."),
    ],
    hiddenimports=[],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[
        "tkinter",
        "pygame",
        "numpy",
        "cv2",
        "mediapipe",
        "PIL",
        "unittest",
        "pydoc_data",
    ],
    noarchive=False,
    optimize=1,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name="EyeGazeStudy",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,
    icon=os.path.join(SPEC_DIR, "eye_gaze_study.ico") if sys.platform == "win32" else None,
)
