# Contributing to Eye Gaze Study

Thanks for helping improve a tool used with real students — reliability and privacy
regressions matter more than features here.

## Ways to contribute

- **Bug reports** — especially from pilot sessions: what you clicked, what happened, browser
  + OS, and (if possible) the `.session.json` (never the webcam video).
- **Pilot-data-driven fixes** — if an engine fails on your students' recordings, describe
  the failure mode (no face detected, drifting calibration, wrong zones…). Frame samples
  help, but strip any identifying imagery first.
- **Study-design feedback** — ROI definitions, re-appearance scoring windows, report fields.
- **Code** — see the workflow below.

## Development setup

The app is plain HTML/JS with no build step and no runtime dependencies beyond the
MediaPipe CDN assets.

```bash
git clone https://github.com/mrhunsaker/Eye_gaze_tracking.git
cd Eye_gaze_tracking

# Recommended: isolated environment via uv (zero dependencies; uv creates one automatically)
uv run serve.py --open

# Or any static server
python3 -m http.server 8000
```

Python is used only for the optional `serve.py`; it runs under `uv` with inline script
metadata (PEP 723), so `uv run serve.py` gives you an isolated environment with nothing to
install. If you touch `serve.py`, keep it dependency-free.

## Before opening a PR

Run the checks locally — they are deliberately trivial:

```bash
node --check js/gaze.js && node --check js/plots.js && node --check js/llm.js
```

and verify all three pages load from the local server without console errors (with and
without a webcam; analysis pages can be exercised with any recorded `.webm`).

## Ground rules

- **Privacy is a hard constraint.** Never add code that uploads webcam frames, gaze data,
  or session metadata anywhere. The only permitted network calls from the app are (a) the
  MediaPipe CDN model assets and (b) the LLM provider APIs the user explicitly configures
  with their own key, for stimulus frames or gaze-zone classification only.
- **No new runtime dependencies** without discussion; the app must keep running from a
  static host on ordinary laptops.
- **Keep the calibration-optional, offline-first design.** Features that require a still
  head or real-time processing are out of scope.
- Match the existing code style (plain ES modules/global helpers, small functions, no
  frameworks, no transpilation).
- Keep PRs focused; describe the study context if behavior scoring changes.

## Reporting issues

Open a GitHub issue with: steps to reproduce, expected vs. actual behavior, browser/OS,
and the relevant console errors. For security-sensitive matters, follow
[SECURITY.md](SECURITY.md) instead of filing a public issue.

## Code of Conduct

By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).
