# /// script
# requires-python = ">=3.9"
# dependencies = []
# ///
"""Static file server for the Eye Gaze Study app.

Run with uv (creates an isolated environment automatically):

    uv run serve.py            # http://127.0.0.1:8000
    uv run serve.py 8500       # custom port (CLI wins)
    uv run serve.py --open     # also open the browser
    uv run serve.py --no-open  # never open the browser (frozen builds default to opening)

The port can also be set with `EYEGAZE_PORT` in `.env` (or a real environment
variable) — useful when Docker or other projects already occupy 8000/8080.
Precedence: CLI argument → `EYEGAZE_PORT` → 8000. If the preferred port is
busy, the server tries 8000–8010 before giving up.

Or without uv: python3 serve.py

When packaged as a Windows executable (see packaging/), the bundled app and
docs are served automatically and the browser opens on launch. A `.env` file
placed next to the executable (a copy of `.env.template` with keys filled in)
enables the AI features; its whitelisted, non-empty values are exposed to the
app at the same-origin endpoint `/env.json`. The `.env` file itself is never
served, and the server only accepts loopback connections.

Session recordings, session JSONs, and every analysis export are saved by the
server into an `eye-gaze-tracking` folder in the user's Documents folder (one
UTC-timestamped subfolder per session). Set `EYEGAZE_DATA_DIR` in `.env` to
choose a different location. The app falls back to ordinary browser downloads
when the server endpoint is not available (e.g. GitHub Pages).
"""

import http.server
import json
import os
import re
import sys
import urllib.parse
import webbrowser
from pathlib import Path

FROZEN = getattr(sys, "frozen", False)
if FROZEN:
    ROOT = Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))
    DOTENV_DIR = Path(sys.executable).resolve().parent
else:
    ROOT = Path(__file__).resolve().parent
    DOTENV_DIR = ROOT

ENV_PREFIXES = ("OPENROUTER_", "OPENAI_", "ANTHROPIC_", "GEMINI_", "OLLAMA_")
DEFAULT_PORT = 8000
DEFAULT_DATA_DIR = "~/Documents/eye-gaze-tracking"
MAX_SAVE_BYTES = 4 * 1024 * 1024 * 1024


def read_dotenv():
    values = {}
    path = DOTENV_DIR / ".env"
    if not path.is_file():
        return values
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key.startswith(ENV_PREFIXES) and value:
            values[key] = value
    return values


def read_env_value(key, default=None):
    path = DOTENV_DIR / ".env"
    if path.is_file():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            if k.strip() == key:
                v = v.strip().strip('"').strip("'")
                if v:
                    return v
    return default


def data_dir():
    return Path(os.path.expanduser(
        os.environ.get("EYEGAZE_DATA_DIR") or read_env_value("EYEGAZE_DATA_DIR", DEFAULT_DATA_DIR)
    ))


def read_port():
    if len(sys.argv) > 1 and sys.argv[1].isdigit():
        return int(sys.argv[1])
    raw = os.environ.get("EYEGAZE_PORT") or read_env_value("EYEGAZE_PORT")
    try:
        port = int(raw) if raw else 0
    except ValueError:
        port = 0
    else:
        if raw and port <= 0:
            print(f"Ignoring invalid EYEGAZE_PORT={raw!r}; using {DEFAULT_PORT}.")
    return port if port > 0 else DEFAULT_PORT


def sanitize_component(raw):
    """Reduce a client-supplied path piece to a safe single folder/file name."""
    name = re.sub(r"[^A-Za-z0-9._ -]", "_", raw).strip(". ").replace(" ", "_")
    name = re.sub(r"_+", "_", name)[:120]
    return name


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def translate_path(self, path):
        clean = path.split("?", 1)[0].split("#", 1)[0]
        if Path(clean).name == ".env":
            return str(ROOT / ".env-is-not-served")
        return super().translate_path(path)

    def do_GET(self):
        route = self.path.split("?", 1)[0]
        if route == "/":
            self.send_response(302)
            self.send_header("Location", "/app/index.html")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if route == "/env.json":
            body = json.dumps(read_dotenv()).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if route == "/save-config":
            body = json.dumps({"base": str(data_dir())}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def _json(self, code, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path != "/save":
            self._json(404, {"ok": False, "error": "not found"})
            return
        if self.headers.get("X-EyeGaze-Save") != "1":
            self._json(403, {"ok": False, "error": "missing save token"})
            return
        host = (self.headers.get("Host") or "").split(":")[0]
        origin = self.headers.get("Origin")
        if host != "127.0.0.1" or (origin and not re.fullmatch(r"http://127\.0\.0\.1(:\d+)?", origin)):
            self._json(403, {"ok": False, "error": "loopback only"})
            return
        query = urllib.parse.parse_qs(parsed.query)
        session = sanitize_component((query.get("session") or [""])[0])
        name = sanitize_component(Path((query.get("name") or [""])[0]).name)
        if not name or name in {".", ".."}:
            self._json(400, {"ok": False, "error": "missing file name"})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_SAVE_BYTES:
            self._json(400, {"ok": False, "error": "empty or oversized body"})
            return
        target_dir = data_dir() / (session or "unsorted")
        target_dir.mkdir(parents=True, exist_ok=True)
        target = target_dir / name
        remaining = length
        try:
            with open(target, "wb") as out:
                while remaining > 0:
                    chunk = self.rfile.read(min(65536, remaining))
                    if not chunk:
                        break
                    out.write(chunk)
                    remaining -= len(chunk)
        except OSError as exc:
            self._json(500, {"ok": False, "error": str(exc)})
            return
        self._json(200, {"ok": True, "dir": str(target_dir), "file": name, "bytes": length - remaining})


def bind_server(preferred):
    candidates = [preferred] + [p for p in range(8000, 8011) if p != preferred]
    last_error = None
    for port in candidates:
        try:
            return http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler), port
        except OSError as exc:
            last_error = exc
            if port == preferred:
                print(f"Port {port} is busy; trying the next free port...")
    raise SystemExit(f"Could not bind a port (tried {preferred}, then 8000-8010): {last_error}")


def main():
    server, port = bind_server(read_port())
    url = f"http://127.0.0.1:{port}/app/index.html"
    env_keys = ", ".join(sorted(read_dotenv()))
    print(f"Eye Gaze Study serving at {url}  (close this window to stop)")
    if env_keys:
        print(f"Config: {env_keys}")
    elif FROZEN:
        print("Tip: copy .env.template next to this program, rename it .env, and add "
              "your API key to enable the AI refinement features.")
    else:
        print("Config: no .env loaded")
    open_browser = "--open" in sys.argv or (FROZEN and "--no-open" not in sys.argv)
    if open_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
