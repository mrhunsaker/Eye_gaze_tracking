# /// script
# requires-python = ">=3.9"
# dependencies = []
# ///
"""Static file server for the Eye Gaze Study app.

Run with uv (creates an isolated environment automatically):

    uv run serve.py            # http://127.0.0.1:8000
    uv run serve.py 8500       # custom port
    uv run serve.py --open     # also open the browser
    uv run serve.py --no-open  # never open the browser (frozen builds default to opening)

Or without uv: python3 serve.py

When packaged as a Windows executable (see packaging/), the bundled app and
docs are served automatically and the browser opens on launch. A `.env` file
placed next to the executable (a copy of `.env.template` with keys filled in)
enables the AI features; its whitelisted, non-empty values are exposed to the
app at the same-origin endpoint `/env.json`. The `.env` file itself is never
served, and the server only accepts loopback connections.
"""

import http.server
import json
import sys
import webbrowser
from pathlib import Path

FROZEN = getattr(sys, "frozen", False)
if FROZEN:
    ROOT = Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))
    DOTENV_DIR = Path(sys.executable).resolve().parent
else:
    ROOT = Path(__file__).resolve().parent
    DOTENV_DIR = ROOT

PORT = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 8000
ENV_PREFIXES = ("OPENROUTER_", "OPENAI_", "ANTHROPIC_", "GEMINI_")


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
        super().do_GET()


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
    raise SystemExit(f"Could not bind a port in 8000-8010: {last_error}")


def main():
    server, port = bind_server(PORT)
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
