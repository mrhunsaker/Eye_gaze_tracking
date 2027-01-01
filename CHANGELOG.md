# Changelog

All notable changes to Eye Gaze Study are documented in this file. Versions carry the
calendar date of the release (`vYYYY.MM.DD`).

## Unreleased

Planned for v2026.12.16.

### Added

- **Session folder layout: images/, videos/, README** — every export of a session now
  stays inside that session's folder: the original recording, `.session.json`,
  `.calibration.json`, and the data exports (csv/json/txt) at the top level, exported
  stills in a new `images/` subfolder, and every video that is not the original recording
  (the `.stimulus.webm` copy and all anonymized/refined exports) in a new `videos/`
  subfolder. `serve.py` routes the saves and writes a `README.md` into each session
  folder listing every file it may hold, what the naming means, and how to interpret
  each format. The analyze page's cumulative heat map now saves into the session folder
  too when a single session is loaded (multi-session runs keep the
  `analysis_<timestamp>` folder).
- **Folder buttons on the recorder page** — **Open session folder** (after a save),
  **Open data folder**, and **Open stimulus videos** open the corresponding location
  through the local server's new `/open-folder` endpoint. The stimulus-videos folder is
  `EYEGAZE_STIM_DIR` in `.env` (default
  `~/Documents/eye-gaze-tracking/stimulus-videos`); all other buttons open the
  `EYEGAZE_DATA_DIR` location. Requires running through `serve.py` (or the desktop
  builds); on GitHub Pages a note explains the buttons are unavailable.
- **Seeded stimulus filenames** — every stim-generate output now carries its seed in the
  name (`tracking_grid_yellow_60s_seed7_<uuid7>.mp4`,
  `field_map_48flashes_59.75s_seed7_<uuid7>.mp4`), so a video can always be reproduced
  by re-running its generator with the same `--seed`/`STIM_*_SEED` value; the
  fully-deterministic five-circle generator marks its files `seed0`. The generators also
  write into the new `EYEGAZE_STIM_DIR` folder (default
  `~/Documents/eye-gaze-tracking/stimulus-videos/`, subfolders `5circle/`, `stimtrack/`,
  `fieldmap/`) instead of `stim-generate/generated_movies/`, so the recorder page's
  **Open stimulus videos** button always opens the folder that holds them.
- **Batch generation over seeds** — new `stim-generate/generate_batch.py`
  (`uv run generate_batch`): asks for seeds (comma-separated, no spaces) and generates with
  all three generators — the five-circle, tracking-grid, and field-map movies — writing
  each into its own subfolder of the stimulus folder. `--seeds`, `--generators`, and
  `--duration` skip the prompts; the script reports a per-run status and exits nonzero if
  any run failed.
- **Five-circle seed support** — `generate_stimulus.py` gains `--seed`/`STIM_SEED` (default
  0 keeps the exact current arrangement): a nonzero seed jitters each circle's trajectory
  phase for a different but coverage-checked arrangement, recorded in the JSON and the
  file name (`seed<seed>`); it also gains a `--duration` flag like the other generators.
- **Deterministic seed substitution for under-visiting arrangements** — before rendering,
  the five-circle generator checks (positions only, every frame, no rendering) whether a
  seeded arrangement leaves any 12×8 cell visited by fewer than 2 distinct circles; if so,
  it walks forward (`seed`, `seed+1`, …, up to 10 candidates) until one passes, records
  the substituted seed in the JSON's new `effective_seed` field, and prints a note (same
  requested seed always reproduces the same video). If no candidate passes (e.g. short
  durations), the requested seed is kept and the rendered report shows the shortfall.
- **Batch generation hardening** — `generate_batch.py` checks for ffmpeg before starting,
  supports `--timeout` (default 1800 s per generator run) and writes each run's full
  output to `generated_movies/batch_logs/<generator>_seed<seed>_<timestamp>.log` so
  failures (including timeouts and missing ffmpeg) are diagnosable after the fact.
- **Generated stimulus output is git-ignored** — `stim-generate/generated_movies/` (and
  `batch_logs/`) no longer land in `git status`; the tracked sample JSON stays versioned.
- **Stimulus folder back in the repo** — generator outputs default to
  `stim-generate/generated_movies/` again (`5circle/`, `stimtrack/`, `fieldmap/`
  subfolders), so the recorder page's **Open stimulus videos** button opens the folder the
  videos are actually generated into; `EYEGAZE_STIM_DIR` still moves them anywhere
  (packaged apps without the repo layout fall back to the Documents folder), and the
  button creates the folder on first use instead of erroring.
- **Fix: tracking generator broken on startup** — `generate_tracking_stimulus.py` crashed
  with a `NameError` (`_out_root` undefined, a leftover from the session-folder refactor)
  on every run; it now uses the configured `EYEGAZE_STIM_DIR` output folder.
- **Re-plotted animation + heatmap export** — the Anonymize page's last step gains
  **Export re-plotted animation + heatmap (WebM)**, producing
  `<label>.anonymized-refined-heatmap.webm`: the LLM-corrected re-plotted video with the
  cumulative heatmap of the corrected track developing in step (PR #39).
- **Magenta blind-spot outlines** — on the final frames of both heatmap exports, any three
  or more touching 12×8 screen regions that received no fixation (adjacent or diagonal;
  the same regions as the analysis gap grid) are lightly tinted, outlined in bright
  magenta, and labeled "blind spot"; the outlined final frame is held for several frames
  so the ending is easy to read. Deliberately conservative: smaller absences are not
  flagged (PR #39, refined in #42).
- **Desktop artifacts** — CI builds a Linux AppImage and a macOS app archive on demand
  and for every `v*` tag, with artifacts attached to the release; see the README's
  "Downloads & packaging" section (PR #40).
- **Field-map stimulus generator** — new `stim-generate/field_map.py` (`uv run field_map`):
  the same 12×8 grid of 96 medium-grey circles as the tracking stimulus, but circles flash
  one at a time in a seeded pseudorandom order — a bright (alternating) color on for 1 s,
  then a dark gap — stopping after half the field (48 cells) has flashed, with each 3×3
  screen zone contributing its proportional share so coverage is even for blind-spot
  mapping. The dark gap is derived automatically so the full plan fits the 60 s
  `STIM_DURATION_S` target (1 s bright + 0.25 s dark at the defaults), matching the other
  stimulus options' default length; set `STIM_FMAP_GAP_S` to fix the gap yourself. The JSON
  records every flash event (cell, pixel x/y, color, onset/offset time) plus 0.25 s
  samples; configurable via the new `STIM_FMAP_*` variables in `.env.template`.
- **Grid ground-truth JSONs in fusion and refine** — the fusion and refine pages now accept
  every stim-generate JSON shape: grid-style exports (the tracking grid and the new field
  map) are converted to the standard per-object circles form before scoring, and field-map
  flashes are scored per flashed circle over its own onset→offset window
  (`flash_001` … `flash_048`), so dark-gap gaze never dilutes the percentages. The tracking
  JSON's `target_radius_px` is now auto-picked-up as the hit-test radius too.
- **Students & progress page** — new "6 · Students & progress" tab (`progress.html`):
  groups all sessions on this laptop by student (the session label), shows per-student
  coverage percentage, empty 12×8 cells, blind-spot regions, and a session-over-session
  trend chart, with a printable per-student report and a class-summary CSV export.
  Backed by new `serve.py` endpoints: `GET /sessions` (session inventory),
  `GET /session-file` (sanitized single-file download, used by the analyze page's
  "Load from this laptop" picker too), and `POST /session-delete` (loopback + token,
  constrained to a direct child of the data folder).
- **Calibration quality gate + drift recheck** — the recorder reports per-point residuals
  after calibration and refuses a poor fit (worst point ≥ 10 % of screen) with a strong
  warning; a **Recheck calibration** button shows the center dot, samples the gaze, and
  reports drift (< 6 % good, < 12 % acceptable) against the saved fit.
- **Webcam-vs-screen latency self-test** — new `latency.html`: flashes white/black on
  screen while the camera watches, detects each flash in the camera frames, and reports
  median/mean/worst camera-behind-screen delay with interpretation advice, so stimulus-
  to-gaze timing offsets can be measured and justified per laptop.
- **LLM proxy through the local server** — new `POST /llm` endpoint in `serve.py` forwards
  provider calls (OpenRouter/OpenAI/Anthropic/Gemini/Ollama) to the chosen provider using
  the `.env` keys, so keys no longer need to be injected into the page; the pages fall
  back to direct browser calls when the server is absent (GitHub Pages) or no key is
  configured, and manual entry still wins.
- **Offline service worker** — `app/sw.js` (registered only on 127.0.0.1) caches the
  app's static files and the MediaPipe/MAIDR CDN assets after the first online run, so a
  laptop without internet can still run sessions; server endpoints are never cached.
- **Recording retention** — new `EYEGAZE_RETENTION_DAYS` in `.env`: at startup, `serve.py`
  deletes only the original webcam recording (`.webm`) of sessions older than N days;
  every data export is always kept. 0 (default) disables pruning.
- **Loopback hardening on all server endpoints** — every route (`/env.json`,
  `/save-config`, `/open-folder`, `/sessions`, `/session-file`, `/session-delete`,
  `/llm`) now also verifies the request's Host/Origin, refusing non-loopback Host
  headers (e.g. a machine's LAN name) even when bound to 127.0.0.1.
- **Shared config module** — new `eyegaze_config.py`: one `.env` parser/loader used by
  `serve.py` and all four generators, so `EYEGAZE_STIM_DIR`, `EYEGAZE_DATA_DIR`, and the
  `STIM_*` variables behave identically everywhere.
- **Removed the unused root `main.py`** (dead entry point; `uv run serve.py` and the
  generator shims are the supported entry points).
- **Test suite + PR CI** — a `tests/` suite (pytest for `serve.py`, the shared config
  module, and all stimulus generators; `node --test` for the extracted gaze math and the
  plot/coverage math) and a `.github/workflows/ci.yml` that runs ruff, `py_compile`, the
  pytest suite, `node --check` over every app script, and the node tests on every pull
  request.
- **pygame is now an optional extra** — stimulus generators that draw with pygame install
  with `uv run --extra stim`; the server and analysis pages stay dependency-free.

## v2026.12.15 — 2026-12-15

### Added

- Favicon: an eye with a gaze crosshair in the app's theme colors, wired into every app
  page (PR #33).
- One consistent analytical framework across the cumulative heat map, the coverage
  numbers, the visual-field-gap report, and the accessible (maidr) gaps grid — all
  derived from the same blurred, session-peak-normalized field (PR #35).
- Documentation: expanded README badge set, a "Seeing a visual-field gap" figure with a
  full caption, heat-map color-rule and anonymization diagrams, and a packaging
  discussion in the FAQ (PR #38).
- Transient GitHub Pages deployment failures are retried automatically (PR #37).

### Fixed

- Heatmap videos normalized each frame by that frame's own maximum, so early-fixated
  areas faded back through green and vanished near the end of long sessions. All frames
  now share the session-final peak: once a cell has color it keeps it, however faint
  (PR #34).
- Color ⇔ fixation made exact everywhere: any cell with at least one gaze sample is
  painted regardless of the 2% measure (which now only scales intensity), so
  "no color = never fixated" is literally true in the heatmap video, the cumulative heat
  map, and the gaps plot (PR #36).
