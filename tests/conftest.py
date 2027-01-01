"""Test bootstrap: repo root on sys.path, ffmpeg on PATH (from
imageio-ffmpeg when the system has none), fast low-res defaults for the
pygame-based generator modules."""

import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))


def _ensure_ffmpeg_on_path():
    if os.environ.get("EYEGAZE_TEST_NO_FFMPEG_BOOTSTRAP"):
        return
    try:
        import imageio_ffmpeg
    except ImportError:
        return
    exe = imageio_ffmpeg.get_ffmpeg_exe()
    bin_dir = Path(tempfile.gettempdir()) / "eyegaze-test-bin"
    bin_dir.mkdir(exist_ok=True)
    link = bin_dir / ("ffmpeg.exe" if os.name == "nt" else "ffmpeg")
    if not link.exists():
        try:
            os.symlink(exe, link)
        except OSError:
            return
    os.environ["PATH"] = str(bin_dir) + os.path.pathsep + os.environ.get("PATH", "")


_ensure_ffmpeg_on_path()

os.environ.setdefault("STIM_WIDTH", "480")
os.environ.setdefault("STIM_HEIGHT", "270")
os.environ.setdefault("STIM_DURATION_S", "2")
os.environ.setdefault("SDL_VIDEODRIVER", "dummy")


def load_generator_module(name):
    """Import a stim-generate/<name>.py standalone script as a module."""
    import importlib.util

    path = ROOT / "stim-generate" / (name + ".py")
    spec = importlib.util.spec_from_file_location("eyegaze_" + name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules["eyegaze_" + name] = module
    spec.loader.exec_module(module)
    return module
