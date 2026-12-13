"""Entry-point shim so `uv run generate_stimulus` works.

The implementation lives in stim-generate/generate_stimulus.py (a standalone,
runnable script); this wrapper just loads and runs it.
"""

import importlib.util
import sys
from pathlib import Path

_IMPL = Path(__file__).resolve().parent / "stim-generate" / "generate_stimulus.py"


def _load():
    spec = importlib.util.spec_from_file_location("stim_generate_impl", _IMPL)
    module = importlib.util.module_from_spec(spec)
    sys.modules["stim_generate_impl"] = module
    spec.loader.exec_module(module)
    return module


def main():
    _load().main()


if __name__ == "__main__":
    main()
