"""Shared configuration helpers for the Eye Gaze Study Python entry points.

One place for reading `.env` files and overlaying environment variables, used
by `serve.py` and the stimulus generators. Precedence everywhere: real
environment variable -> `.env` value -> default.

`.env` lookup order for the generators is `stim-generate/.env`, then the
repo-root `.env`; `serve.py` reads the `.env` next to itself (or next to the
frozen executable).
"""

import os
from pathlib import Path

# Keys exposed to the browser app through serve.py's /env.json. Only provider
# configuration is whitelisted — never the whole file.
APP_ENV_PREFIXES = ("OPENROUTER_", "OPENAI_", "ANTHROPIC_", "GEMINI_", "OLLAMA_")


def parse_dotenv(path):
    """Parse a .env file into a dict (later lines do not override earlier
    ones, matching the original generators' setdefault behavior)."""
    values = {}
    try:
        lines = Path(path).read_text(encoding="utf-8").splitlines()
    except OSError:
        return values
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in values:
            values[key] = value
    return values


def load_dotenv(candidates):
    """Return the merged key/values of the first existing .env in
    `candidates` (an iterable of paths)."""
    for candidate in candidates:
        if Path(candidate).is_file():
            return parse_dotenv(candidate)
    return {}


def cfg(key, default, cast=str, dotenv=None):
    """Resolve one setting: environment variable, then .env, then default.
    Raises SystemExit on a value that cannot be cast, so a bad .env fails
    loudly instead of silently producing a wrong stimulus."""
    raw = os.environ.get(key)
    if raw is None or raw == "":
        raw = (dotenv or {}).get(key, "")
    if raw is None or raw == "":
        return default
    try:
        return cast(raw)
    except (TypeError, ValueError):
        raise SystemExit(f"Invalid value for {key}: {raw!r} (expected {cast.__name__})")


def has_cfg(key, dotenv=None):
    """True when a setting is provided by the environment or .env (presence
    check, used for flag-style options with no value)."""
    raw = os.environ.get(key)
    if raw is None or raw == "":
        return bool((dotenv or {}).get(key, ""))
    return True


def generator_dotenv_candidates(script_dir):
    """Candidates for a script in stim-generate/: its own .env first, then the
    repo root's."""
    script_dir = Path(script_dir)
    return (script_dir / ".env", script_dir.parent / ".env")
