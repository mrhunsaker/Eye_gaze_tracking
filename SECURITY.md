# Security Policy

## Scope

Eye Gaze Study handles sensitive data: webcam recordings of students, gaze traces derived
from them, and the user's LLM provider API keys. The privacy-relevant behavior below is
part of the security contract; regressions in it are security bugs.

## Supported versions

Only the latest commit on `main` is supported. The app has no versioned releases; if you
deploy it somewhere (e.g. GitHub Pages), you are responsible for tracking updates.

## Reporting a vulnerability

**Do not open a public issue for security problems.**

Use [GitHub private vulnerability reporting](https://github.com/mrhunsaker/Eye_gaze_tracking/security/advisories/new)
(Repository → Security → Report a vulnerability). Include:

- What data could be exposed or what could go wrong
- Steps or a patch to reproduce/demonstrate
- Affected pages (`index.html`, `analyze.html`, `fusion.html`) and scripts

You can expect an initial response within 7 days. Please allow up to 90 days for a fix
before any public disclosure.

## Security model & promises

- **No telemetry, no uploads.** Webcam video, gaze features, calibration data, and session
  metadata are processed in the browser and saved only where the user downloads them.
- **Permitted network calls** are exactly:
  1. MediaPipe tasks-vision WASM + face-landmarker model assets from jsdelivr /
     storage.googleapis.com (loaded by `js/gaze.js`).
  2. The LLM provider API the user selects (OpenRouter, OpenAI, Anthropic, Google), called
     only with **downscaled stimulus frames** (fusion) or **downscaled webcam frames**
     (vision-LLM analysis engine), never full recordings, and only with the user's own key.

  Any other outbound request from the app is a vulnerability.
- **API keys** come from the user (pasted into the page) or from a local `.env` file that
  only `serve.py` reads and exposes — whitelisted, non-empty values only — at the
  same-origin `/env.json` endpoint. The `.env` file itself is never served, and `.env` is
  gitignored. In the browser, keys are held in page memory and, if the user opts in,
  `localStorage` under `gaze-llm-<provider>`. They are never transmitted anywhere except
  the chosen provider's API endpoint.
- **No secrets in the repository.** CI (GitHub Pages deploy) ships static files only.

## Known limitations (not vulnerabilities, but be aware)

- The app assumes it is served over a trusted origin. Anyone who can modify the served
  files (or the CDN assets, absent subresource integrity) could exfiltrate data from a
  running session. Serve from a machine you control; keep the laptop offline if the threat
  model demands it.
- `localStorage` key storage is readable by anything running in the same origin on the same
  browser profile. Prefer leaving "Remember key" unchecked on shared laptops, and keep keys
  in `.env` instead — but note `/env.json` exposes those keys to the served page on that
  origin by design; don't host the app somewhere untrusted and point it at a `.env` with
  production keys.
- Recordings exported by the app contain identifiable faces; store and share them per your
  IRB/consent obligations.

## Hardening recommendations for deployments

- Serve on `127.0.0.1` for single-laptop studies (default of `uv run serve.py`).
- If hosting on GitHub Pages or HTTPS, the origin is public: treat the app as a tool users
  bring their own key to, and never host student recordings alongside it.
- Consider pinning the MediaPipe asset versions and adding SRI if you need a
  high-assurance deployment; file an issue if you want this built in.
