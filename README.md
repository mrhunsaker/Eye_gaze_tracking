# Eye Gaze Study

[![Docs](https://img.shields.io/badge/docs-GitHub%20Pages-4f8cff)](https://mrhunsaker.github.io/Eye_gaze_tracking/)
[![Docs deploy](https://github.com/mrhunsaker/Eye_gaze_tracking/actions/workflows/deploy-pages.yml/badge.svg)](https://github.com/mrhunsaker/Eye_gaze_tracking/actions/workflows/deploy-pages.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-green)](LICENSE)
[![Runs on](https://img.shields.io/badge/runs%20on-laptop%20browser-8f6cff)](#quick-start)
[![Privacy](https://img.shields.io/badge/privacy-runs%20100%25%20local-37c98b)](docs/privacy.html)
[![Python](https://img.shields.io/badge/python-3.13%2B-3776ab?logo=python&logoColor=white)](pyproject.toml)
[![uv](https://img.shields.io/badge/runs%20with-uv-de5a76?logo=uv)](https://docs.astral.sh/uv/)
[![Tracking](https://img.shields.io/badge/tracking-MediaPipe%20Face%20Landmarker-0097a7)](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker)
[![Accessible](https://img.shields.io/badge/accessible-maidr%20braille%20%2B%20sonification-8f6cff)](https://maidr.ai)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-ff6b6b)](CONTRIBUTING.md)
[![Code of Conduct](https://img.shields.io/badge/code%20of%20conduct-Contributor%20Covenant-ffb547)](CODE_OF_CONDUCT.md)
[![Security policy](https://img.shields.io/badge/security-SECURITY.md-blue)](SECURITY.md)
[![Changelog](https://img.shields.io/badge/changelog-v2026.12.15-4f8cff)](CHANGELOG.md)


A browser-based eye-gaze study tool for vision-screening research: it plays a video to a
student while the laptop webcam records them, then — entirely afterward, not in real time —
estimates where the student was looking, plots gaze over time, aggregates a cumulative heat
map to reveal visual-field gaps, and fuses gaze with the video's on-screen content to score
stimulus tracking and re-selection of objects after a break.

**Designed for students who cannot keep their heads still.** There are no live trials to
finish: one click starts the webcam recording and the stimulus video together, and every
analysis step runs afterward on the recording. Head position is measured and compensated
per frame; detection dropouts are interpolated; and a vision-LLM engine is available when
head movement defeats landmark tracking altogether.

**Anonymization is built in.** Before any vision LLM is involved, the Anonymize tab
converts the recording into a landmark-only video — a gaze crosshair on a blank schematic
of the stimulus screen plus an inset of eye- and nose-landmark dots, with no face image — so a
stronger cloud LLM can verify and correct the gaze track without ever seeing the student.
Everything runs in the browser on ordinary laptops — no install, no build step, no server
beyond a static file host.

## Seeing a visual-field gap

![Sped-up anonymized landmark-only animation with the cumulative gaze heatmap overlaid as it
develops; the lower-right quadrant of the stimulus schematic never receives color, revealing
a lower-right visual-field blind spot](docs/img/anonymized-heatmap-blind-spot.gif)

**What the animation shows** (the `Export animation + heatmap` output, `<label>.anonymized-heatmap.webm`,
converted to GIF): the white crosshair and trailing dots are the recorded gaze point on a blank
schematic of the stimulus screen — dots only, no face image anywhere. The colored overlay is the
cumulative gaze heatmap developing in step with the animation: color appears at a cell's first
fixation and **never fades or vanishes**, however faint; brightness and redness are relative to
the session's peak density. In this session the student never looked toward the **lower right**
of the stimulus, so that quadrant stays colorless in every frame including the final full-session
heatmap (identical to the analysis page's cumulative heat map) — a candidate lower-right
visual-field blind spot, safe to share because the recording contains no face imagery. On
the final frames, any three or more touching 12×8 screen regions that received no fixation
(the same regions as the analysis page's visual-field-gap grid) are lightly tinted and
outlined in bright magenta and labeled "blind spot," so gaps are obvious at a glance while
small one-region absences stay unflagged — a deliberately conservative measure.

## Features

- **Synchronized capture** — webcam recording and stimulus playback start together on one
  shared clock; optional tab/window capture records exactly what the student saw.
- **Optional 9-point calibration** — fits an affine model from pupil/eye-corner offsets and
  head yaw/pitch to screen coordinates. Skip it for coarse/relative gaze; attention states
  and left/center/right behavior still work.
- **Two offline analysis engines**
  - *Landmarks (MediaPipe Face Landmarker, 478 landmarks incl. irises)* — per-frame gaze
    mapped through calibration; head pose is part of the model; dropouts up to 500 ms are
    interpolated. Frame stride 1 = maximum sensitivity.
  - *Vision LLM (head-robust)* — sampled webcam frames are classified into attention states
    (on-screen / away / eyes closed) and a 9-region screen zone. No calibration needed.
- **Anonymization before any LLM sees the student** — the **Anonymize** tab rebuilds the
  recording as a **landmark-only video**: every frame redrawn from MediaPipe landmarks on a
  blank canvas (gaze crosshair + trail on a gridded schematic of the stimulus screen, inset
  of eye- and nose-landmark dots, timecode — no face image), recorded to
  `<label>.anonymized.webm`, the artifact designed to be safe to upload, with a
  **Save animation** button that exports the same drawing as a sped-up WebM clip at a chosen
  speed-up (default 10×, full-quality lossless frames) and an **Export animation + heatmap**
  button that overlays the cumulative gaze heatmap on the same screen as it develops frame
  by frame — the final frame is the full-session heatmap, identical to the analysis page's
  cumulative heatmap (uncolored areas were never fixated). It replots the
  saved gaze CSV as-is **or** recalculates landmarks from the recording (calibration
  applied), saves per-frame landmark JSON, and can send the anonymized frames **frame by
  frame** to a vision LLM together with the recorded points (Ollama `qwen3-vl` locally by
  default; any cloud provider from the page). The LLM's per-frame JSON feeds the consensus
  engine to refine and re-plot the track into a corrected anonymized video and a consensus
  CSV.
- **LLM verification & consensus pass** — a vision LLM re-reads the recording
  (pupils relative to eye corners + nose/head orientation) to verify the landmark track and
  correct it where head movement disrupted MediaPipe: disagreement anchors become a smooth
  correction field, gaps are re-filled, and the original + refined tracks are merged into a
  consensus gaze file. All consensus points are then plotted on video frame 1 (empty grid
  cells = candidate blind spots) and scored against the stim-generate circle positions. Run
  it on the **anonymized landmark video** (no face imagery sent) or on the raw recording.
- **Gaze analytics** — gaze-over-time plot with fixation detection, per-session stats,
  cumulative heat map across sessions, and a visual-field-gap report (screen regions
  receiving <2% of gaze). Every cell with at least one fixation keeps its color however
  faint — the <2% measure only scales intensity — so uncolored areas mean exactly
  "never fixated," and color, once given, never fades or vanishes in the heatmap video,
  the cumulative heat map, or the gaps plot.
- **Stimulus fusion, two ways**
  - *Ground truth (recommended)* — stimuli built with the included
    [`stim-generate/`](stim-generate/) generator ship a JSON log of every object's exact
    screen position at 0.25 s bins. Fusion is deterministic: gaze samples are interpolated
    against those positions — no API key, no screen capture, exact moving-object tracking.
  - *Vision LLM (arbitrary videos)* — on-screen objects and bounding boxes are labeled at
    sampled timestamps (Kimi via OpenRouter by default; ChatGPT, Claude, or Gemini keys also
    work) and intersected with the gaze timeline: % gaze per object, tracking of moving
    objects, and re-appearance events (did the student re-select the same object out of a set
    after a break, with look latency and first-look target).
- **Privacy-first** — webcam video and all gaze processing never leave the laptop; the
  calibration is written to the session folder as its own `<label>.calibration.json`, and
  the Anonymize tab produces an upload-safe landmark-only video so even cloud LLM
  refinement never needs face imagery; only downscaled stimulus frames go to the LLM
  provider in fusion, and only when you run it with your own API key.
- **Screen-reader friendly** — every diagram in the docs has an accessible name and a full
  text description (`accTitle`/`accDescr` + `aria-label`), all plots and canvases in the app
  carry `role="img"` descriptions, status lines are live regions, and every control has a
  visible text label.
- **Accessible data exploration for blind colleagues** — the heat map and blind-spot plot
  are bound to [maidr](https://maidr.ai): keyboard navigation, refreshable-braille output,
  sonification, and optional AI chart descriptions (the reader's own key, or a local Ollama
  model). A built-in, locally generated plain-language report describes what the data show —
  coverage, gaze distribution, and every region with zero gaze, named by screen position —
  so visual-field gaps are available as text without any sighted intermediation.
- **No-terminal option for colleagues** — build a double-clickable `EyeGazeStudy.exe` for
  Windows (`packaging/build_windows.bat`) so blind and low-vision researchers can run
  sessions and read the results without ever opening a command line.

## Quick start

Use Chrome or Edge on a laptop with a webcam. The webcam requires a secure context, so the
app is served over `localhost` by `serve.py` — by design it runs only on the laptop
(`127.0.0.1`), never from a public site.

### Run locally with uv (recommended)

```bash
cp .env.template .env      # Ollama (local) is active by default; edit if you want a cloud provider
uv run serve               # http://127.0.0.1:8000 — entry point from pyproject
uv run serve.py            # same result, runs the file directly
uv run serve.py --open     # same, plus opens the browser
uv run serve.py 7911       # custom port (CLI wins over EYEGAZE_PORT in .env)
```

Busy ports (Docker, other projects): set `EYEGAZE_PORT=7911` in `.env` (or the
environment) to move off the defaults; if the preferred port is taken the server falls
back through 8000–8010.

Without uv, any static server works: `python3 serve.py` or `python3 -m http.server 8000`
(the latter doesn't read `.env`; paste keys into the page instead).

**LLM providers via `.env` (pick exactly one)** — copy `.env.template` to `.env` and
uncomment exactly ONE provider block; every other block stays commented out. The shipped
template has the **Ollama (local)** block active so the privacy-preserving setup is the
default: every video frame and every analysis stays on this laptop and no cloud key is
ever in play. Prefer a cloud provider? Comment the Ollama block out and uncomment the
OpenRouter (Kimi), OpenAI, Anthropic, or Gemini block instead, then paste your key. The
app prefills the active provider's key and model automatically. `.env` is gitignored and
stays local; `serve.py` exposes only whitelisted, non-empty values at a same-origin
`/env.json` endpoint and never serves the file itself. Manual entry in the app always takes
precedence. On GitHub Pages there is no `.env` — paste keys into the page.

**Stimulus generation options also live in `.env`** — `stim-generate/generate_stimulus.py`
reads optional `STIM_*` variables (canvas size, fps, duration, sample interval, radius,
margins, circle colors/trajectories, output names, ffmpeg quality) from the same `.env` —
see `.env.template` for the full list with defaults. Real environment variables win over
`.env` values, and a `stim-generate/.env` next to the script overrides the repo root one.

### Windows executable (one-click icon)

For colleagues who should never open a terminal (including blind users running sessions),
build a single-file Windows program that serves the app and opens the browser on
double-click:

```bat
packaging\build_windows.bat        :: needs uv; output: dist\EyeGazeStudy.exe
```

Double-clicking `EyeGazeStudy.exe` starts a loopback-only server (ports 8000–8010 with
automatic fallback), opens the default browser at the study's home page, and serves the
bundled app and documentation. To enable AI features, copy `.env.template` next to the exe,
rename it `.env`, and add your key — the console confirms what loaded. Close the console
window to stop. See [docs/windows-app.html](docs/windows-app.html) for build details,
SmartScreen notes, troubleshooting, and a licensing note (PyInstaller's GPL does not extend
to its output executables, and the doc lists GPL-free build alternatives such as Nuitka
that preserve the Apache-2.0 license). The build must run on Windows (no cross-compiling).

### Linux AppImage & macOS app (built by CI)

Two more artifacts are built automatically by the **Build desktop artifacts** workflow:

- **Linux** — `EyeGazeStudy-<version>-x86_64.AppImage`, one executable file (Python is
  bundled); `chmod +x` and run, or add to your app launcher.
- **macOS** — `EyeGazeStudy-macOS-<version>.zip` containing `EyeGazeStudy.app`
  (unsigned — right-click → Open on first launch).

Run the workflow from the Actions tab (**Run workflow**) to get artifacts on the run, or
push a version tag (`v2026.12.16`) and both files are attached to the matching release.
Build locally on the matching platform with `packaging/build_appimage.sh` /
`packaging/build_macos.sh`. Details, Gatekeeper notes, and version naming:
[docs/packaging.html](docs/packaging.html).

### GitHub Pages (documentation only)

Once Pages is enabled (Settings → Pages, or automatic via the included workflow), the full
documentation is published at
**https://mrhunsaker.github.io/Eye_gaze_tracking/**. The app itself is intentionally not
runnable there — it needs the local server for `.env` keys and session saving, and only
runs at `127.0.0.1`.

### Typical session

1. **Generate the stimulus** (optional but recommended) — `stim-generate/` builds the
   5-circle visual-field video **and** its ground-truth JSON log of object positions
   (0.25 s bins). See [Stimulus generation](#stimulus-generation).
2. **Record** — enter a label, choose the stimulus video, enable the webcam, click
   **Record & play video** (the stimulus goes fullscreen automatically). Calibrate first
   only if you want screen-accurate coordinates; calibration also runs fullscreen and
   returns to the page afterward.
3. **Save** — the webcam `.webm`, the `.session.json`, the `.calibration.json` (when
   calibrated), and (if enabled) the captured `.stimulus.webm` are saved to a
   UTC-timestamped folder for the session:
   `~/Documents/eye-gaze-tracking/<session_label>_%Y%m%d%H%M%S%f/` (subsecond precision
   means batch sessions never overwrite each other). The server writes a `README.md`
   into each session folder explaining every file it may hold. Download links are also
   shown as an
   optional extra copy; move the base folder with `EYEGAZE_DATA_DIR` in `.env`, and use
   the page's **Open session folder** / **Open data folder** / **Open stimulus videos**
   buttons to jump straight to these locations. Everything
   a later step needs lives in this one folder, and every loading page can take the folder
   itself and match files by name.
4. **Analyze** — pick the session **folder** (the recording, session JSON, and calibration
   load automatically by name), pick an engine, run. The original gaze CSV
   (`<label>.gaze.csv` — the file the anonymize and refine pages ask for) is saved
   automatically into the session folder when the run finishes; fixations CSV and heat-map
   PNG are one-click exports.
5. **Anonymize (recommended before any cloud LLM)** — pick the session folder and click
   **Build anonymized video & landmark JSON**. The landmark-only video contains no face
   image, so it can be uploaded to a more powerful cloud vision LLM; the Anonymize page can
   also send its frames frame-by-frame (with the recorded points in the prompt) to your
   provider — Ollama `qwen3-vl` locally by default. The LLM's per-frame JSON refines and
   re-plots the landmark track; outputs land in the session folder (consensus CSV, refine
   report, LLM review JSON, and a re-plotted refined anonymized video).
6. **Refine (optional)** — pick the session's **folder** once and the webcam
   `.webm`, session JSON, and gaze CSV fill in automatically (individual file pickers also
   work). The vision LLM verifies/corrects the track and builds a **consensus gaze CSV**,
   the frame-1 blind-spot plot, and the circle comparison. **Test connection** probes the
   provider before you run, and the **Diagnostic log** records every model call — including
   the raw reply when a frame fails — saveable as a text file for bug reports. (This page's
   LLM pass sends face imagery; for privacy-critical studies use the anonymized path from
   step 5 instead.)
7. **Fuse** — load a gaze CSV (consensus preferred), then either:
   - **Ground truth:** load the `stim-generate` JSON and click **Score with ground truth**
     — no API key needed; or
   - **Vision LLM:** load the stimulus video, pick a provider, paste an API key, run.
     Cache the stimulus timeline to re-score later without API calls.

## Stimulus generation

[`stim-generate/`](stim-generate/) contains three pygame + ffmpeg generators. All check for
**ffmpeg on your PATH first** — before loading anything else — and offer a one-keypress
install (`winget`/`brew`/`apt`) if it is missing.

Full details for all three generators, including every option and the JSON formats, live in the
[stimulus generation docs](https://mrhunsaker.github.io/Eye_gaze_tracking/stimulus.html).

### 1 · Five-circle visual-field movie (`generate_stimulus.py`)

Renders the controlled **5-circle visual-field stimulus** (`visual_field_5circles_60s_<uuid7>.mp4`,
1920×1080, 60 fps, 60 s): five colored circles sweeping the far edges, corners, and full
screen to probe the entire visual field. Circles are drawn at a **132 px diameter** by
default (`STIM_RADIUS_PX=66`, 3× the original 44 px) so they are easy to see and to
gaze-localize on a laptop webcam. Every file is written to
**`stim-generate/generated_movies/5circle/`** (the `EYEGAZE_STIM_DIR`
override moves them elsewhere — see [Configuration reference](#configuration-reference)) with a **UUIDv7
suffix** (`.hex` form, no
hyphens) before the extension, so batch runs never collide or produce `(1)` copies — and
the JSON keeps the same name as the video except the extension. The five-circle
choreography is fully deterministic, so its files carry the fixed `seed0` marker:

- `visual_field_5circles_60s_seed0_<uuid7>.mp4` — the stimulus video to play in the recorder;
- `visual_field_5circles_60s_seed0_<uuid7>.json` — **ground truth**: every circle's exact pixel
  position every **0.25 s** (plus `circle_radius_px`), used directly by the fusion page;
- `visual_field_5circles_60s_seed0_<uuid7>_frames.csv` — per-frame coordinates for all five circles.

A nonzero seed (`--seed N` / `STIM_SEED`, or via `generate_batch`) jitters each circle's
trajectory phase for a different arrangement. Before rendering, the generator checks —
positions only, no rendering — that every cell of the 12×8 grid is still visited by at
least 2 distinct circles; if not, it walks forward (`seed`, `seed+1`, …) to the first seed
that passes, records it as `effective_seed` in the JSON, and prints a note. Same requested
seed always reproduces the same video. If no candidate passes (e.g. a very short
duration), the requested seed is kept and the rendered report lists the under-visited
cells.

```bash
uv run --extra stim generate_stimulus                 # entry point
uv run --extra stim python stim-generate/generate_stimulus.py   # run the file directly
```

### 2 · Tracking-grid movie (`generate_tracking_stimulus.py`)

For students not yet ready for fluid motion: **96 medium-grey circles fill a 12×8 grid**, and
one bright target circle **hops cell to cell — one movement per second** by default, no
gliding. The path **maximizes spatial coverage**: a seeded lap that visits **every one of
the 96 cells exactly once before any cell repeats** (a random Hamiltonian cycle — every hop
to an adjacent cell, including the wrap back to the start), so tracking skill is probed
across the whole screen; at 1 s/step a full lap takes 96 s. Same seed → same lap (sessions
comparable), different seed → different lap. The JSON records the colored circle's location
at every timepoint; the other 95 circles are just visual reference points. Outputs go to
**`stim-generate/generated_movies/stimtrack/`** (the `EYEGAZE_STIM_DIR`
override moves them elsewhere) with the same **UUIDv7** naming as the
five-circle generator plus the path seed in the name:
`tracking_grid_<color>_<duration>s_seed<seed>_<uuid7>.mp4` and a matching
`.json` (same name, different extension).

```bash
uv run --extra stim generate_tracking_stimulus --color yellow        # or: --tracking yellow
uv run --extra stim generate_tracking_stimulus --color blue --step-duration 0.5 --duration 30
```

| Flag | .env fallback | Default | Meaning |
| --- | --- | --- | --- |
| `--color` (alias `--tracking`) | `STIM_TRACK_COLOR` | `yellow` | Bright target color: red, green, blue, orange, yellow |
| `--step-duration` | `STIM_TRACK_STEP_S` | `1.0` | Seconds per grid step (1 movement per this many seconds) |
| `--duration` | `STIM_DURATION_S` | `60` | Video length in seconds |
| `--seed` | `STIM_TRACK_SEED` | `7` | Path seed; same seed = same coverage lap, different seed = different lap |

Fluid (interpolated) motion is deliberately not implemented yet; it can be added later as
an opt-in flag without changing the JSON format.

### 3 · Field-map movie (`field_map.py`)

For blind-spot mapping: **96 medium-grey circles fill the same 12×8 grid**, but instead of
one target moving, circles **flash one at a time in a seeded pseudorandom order** — a
circle turns a bright (alternating) color on for **1 s**, the screen shows **nothing
flashing for a dark gap**, then the next circle signals. **The gap is derived so the whole
plan fits the 60 s target** (`STIM_DURATION_S`): at the defaults that is 48 flashes of 1 s
each with a 0.25 s dark gap — **full 50% coverage completes in 60 s**, the same default
length as the other stimulus options. Generation stops after **half the field
(48 of 96 cells) has flashed**, so most dots never flash; each of the **3×3 screen zones**
(top-left, top-mid, top-right, … bottom-right) contributes its **proportional share** of
the flashes, so the signals cover the screen evenly even though the individual dots are
random. Same seed → same flashes and order, different seed → a different plan. The JSON
records **every flash event** — grid cell, pixel x/y, color, onset and offset time — plus
0.25 s samples; that is what fusion tracks. The fusion and refine pages accept it directly:
each flashed circle is scored as its own object over its flash window, so the report gives
gaze-on-flash per location — a flashed circle nobody looked at is a candidate blind spot.
Outputs go to
**`stim-generate/generated_movies/fieldmap/`** (the `EYEGAZE_STIM_DIR`
override moves them elsewhere) with the same **UUIDv7** naming plus the plan seed:
`field_map_<n>flashes_<duration>s_seed<seed>_<uuid7>.mp4` and a matching `.json` (same name,
different extension).

```bash
uv run --extra stim field_map                             # 48 flashes in 60 s
uv run --extra stim python stim-generate/field_map.py     # run the file directly
uv run --extra stim field_map --fraction 0.25 --gap 0.5   # fixed gap, fewer flashes
```

| Flag | .env fallback | Default | Meaning |
| --- | --- | --- | --- |
| `--flash-duration` | `STIM_FMAP_FLASH_S` | `1.0` | Seconds one circle stays bright |
| `--gap` | `STIM_FMAP_GAP_S` | derived | Seconds of nothing flashing between flashes; without it the gap is derived so the plan fits the duration target |
| `--fraction` | `STIM_FMAP_FRACTION` | `0.5` | Fraction of the 96 cells that flash (0–1) |
| `--duration` | `STIM_DURATION_S` | `60` | Target length: with the derived gap the plan is fitted into it; with a fixed gap, later flashes are dropped |
| `--seed` | `STIM_FMAP_SEED` | `7` | Plan seed; same seed = same flashes and order, different seed = different plan |

Because object positions are known exactly from the JSON, you never need to record the
screen during a session: fusion binds gaze to the generator's coordinates, and the screen
capture option can stay off.

### 4 · Batch generation over seeds (`generate_batch.py`)

One command to generate with **all three generators for a range of seeds**: it **asks for
seeds (comma-separated, no spaces — e.g. `7,8,9`)**, then runs the tracking-grid and
field-map generators once per seed and the five-circle generator with each seed's
trajectory-phase jitter, writing everything into each generator's own subfolder of
`stim-generate/generated_movies/` (`5circle/`, `stimtrack/`, `fieldmap/`). Use it for seed
studies (same protocol, several stimulus arrangements) or to stock up on session stimuli.

```bash
uv run --extra stim generate_batch                  # interactive: asks for the seeds
uv run --extra stim generate_batch --seeds 7,8,9    # skip the prompt
uv run --extra stim generate_batch --seeds 7,8 --duration 10
uv run --extra stim generate_batch --generators tracking,fieldmap
uv run --extra stim generate_batch --seeds 7,8,9 --timeout 600
```

Seeds are integers; same seed always reproduces the same videos (each run still gets a
unique UUIDv7 suffix so nothing is overwritten). The script reports a per-run status line
and exits nonzero if any run failed. Each generator run must finish within `--timeout`
seconds (default 1800); timed-out or failed runs are marked `FAILED` and their complete
output is kept in `generated_movies/batch_logs/<generator>_seed<seed>_<timestamp>.log`
for diagnosis. The script refuses to start when ffmpeg is missing.

Note that the five-circle generator may substitute a seed: if a requested seed's
arrangement leaves part of the screen under-visited at the chosen duration, it
automatically walks forward to the first seed that passes its coverage check (recorded as
`effective_seed` in the JSON; see the five-circle section above for details).

Every generator setting is optional and configurable from `.env` — duration, fps,
resolution, 0.25 s sample interval, circle radius, margins, the circle list
(`color:mode` pairs, e.g. `STIM_CIRCLES=red:perimeter_cw,blue:lissajous_borders`), output
file names, and ffmpeg quality. See [Configuration reference](#configuration-reference)
for the full list; outputs are always written to the stimulus folder
(`EYEGAZE_STIM_DIR`, default `stim-generate/generated_movies/`) with a
`seed<seed>` marker and a
UUIDv7 suffix derived from the moment of generation.

**Trajectory modes** (the `mode` in each `color:mode` pair — how that circle moves):

| Mode | Motion | Role |
| --- | --- | --- |
| `perimeter_cw` | Outer border clockwise (through all 4 corners) + center wobble | Edge and corner coverage |
| `corners_and_edges` | Corner-to-corner hops with eased glide and a dwell at each corner | Concentrates samples exactly on the corners |
| `extremes_sweep` | Repeated swings to far-left/right and top/bottom extremes | Strongest left/right and up/down field probe |
| `perimeter_ccw` | Border counter-clockwise, different timing | Edge coverage in the opposite direction |
| `lissajous_borders` | Full-width/height figure-eight | Smooth continuous coverage through edges *and* center |

Colors and modes are independent — `red:perimeter_cw,red:lissajous_borders` gives two red
circles on different paths; any of `red, orange, yellow, green, blue, white, magenta,
cyan, purple` may be reused, 1–8 entries total. Together the default five guarantee every
cell of a 12×8 screen grid is visited by at least 2 distinct circles (the generator
verifies this and reports under-visited cells), so a zero-gaze cell in the coverage plot
means a gap in the student's looking, not a hole in the stimulus.

## Configuration reference

All configuration lives in `.env` (copy `.env.template`). Precedence: real environment
variables → `stim-generate/.env` (generator only) → repo-root `.env` → built-in defaults.
Everything below is optional.

**Session saving** (how recordings and exports land on disk):

| Variable | Default | Meaning |
| --- | --- | --- |
| `EYEGAZE_DATA_DIR` | `~/Documents/eye-gaze-tracking` | Base folder the local server saves into. Each session gets one UTC-timestamped subfolder: `<session_label>_%Y%m%d%H%M%S%f` (year→seconds + microseconds), so batch sessions and repeated exports never overwrite each other. Inside it, the original recording, `.session.json`, `.calibration.json`, and the data exports (csv/json/txt) stay at the top level, exported stills go to `images/`, and every video that is not the original recording goes to `videos/`; a `README.md` documenting the layout is written into each session folder. When the local server is not available (GitHub Pages), files fall back to the browser's Downloads folder. |
| `EYEGAZE_STIM_DIR` | `stim-generate/generated_movies` (repo checkouts; `~/Documents/eye-gaze-tracking/stimulus-videos` otherwise) | Folder the stim-generate programs write their stimulus videos into (`5circle/`, `stimtrack/`, `fieldmap/` subfolders), and the folder the recorder page's **Open stimulus videos** button opens. |
| `EYEGAZE_PORT` | `8000` | Preferred port for `serve.py` (a CLI port argument wins). Use e.g. `7911` when Docker or other projects already occupy 8000/8080; if the preferred port is busy, 8000–8010 are tried before giving up. |
| `EYEGAZE_RETENTION_DAYS` | `0` (off) | Days to keep each session's original webcam recording. When set, `serve.py` deletes only the original `.webm` of sessions older than this at startup; every data export (`.session.json`, `.calibration.json`, csv/json/txt) is always kept. |

**LLM providers** — in `.env.template`, uncomment exactly ONE provider block and leave all
others commented (Ollama ships active as the privacy-preserving default); the provider you
select on the page is the one used, and keys never leave the laptop:

Ollama (local, active by default): choose **Ollama (local)** on the analysis/refine/fusion
pages to run the vision pass on your own laptop (nothing uploaded). Point it at your server with
`OLLAMA_BASE_URL` (default `http://localhost:11434/v1`, Ollama's OpenAI-compatible
endpoint), pick the model with `OLLAMA_MODEL` (default `qwen2.5vl:latest`), and raise
`OLLAMA_TIMEOUT` if a big local model is slow. Thinking models (`qwen3-vl`, …) are called
through Ollama's native API with thinking disabled first — otherwise they return empty
replies — falling back to the OpenAI-compatible endpoint. No API key unless your server has auth
(`OLLAMA_API_KEY`). Because the app is served from `127.0.0.1`, open it via
`http://localhost:<port>` or set `OLLAMA_ORIGINS=http://127.0.0.1:*` on the Ollama side.

| Variable | Default | Meaning |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | — | OpenRouter key (Kimi vision models; recommended default) |
| `OPENAI_API_KEY` | — | OpenAI key (ChatGPT vision models) |
| `ANTHROPIC_API_KEY` | — | Anthropic key (Claude vision models) |
| `GEMINI_API_KEY` | — | Google key (Gemini vision models) |
| `OPENROUTER_MODEL` | `moonshotai/kimi-vl-a3b-thinking` | Model override (must be vision-capable) |
| `OPENAI_MODEL` | `gpt-4o-mini` | Model override |
| `ANTHROPIC_MODEL` | `claude-3-5-sonnet-latest` | Model override |
| `GEMINI_MODEL` | `gemini-2.0-flash` | Model override |
| `OLLAMA_BASE_URL` | `http://localhost:11434/v1` | Ollama server (OpenAI-compatible endpoint) for the local provider |
| `OLLAMA_MODEL` | `qwen2.5vl:latest` | Local vision model pulled into Ollama (e.g. `ollama pull qwen2.5vl`) |
| `OLLAMA_TIMEOUT` | `1800` | Seconds before a local frame request is aborted |
| `OLLAMA_API_KEY` | — | Only if your Ollama server has API auth enabled |

**Stimulus generation** (`STIM_*`, read by all three generators in `stim-generate/`):

| Variable | Default | Meaning |
| --- | --- | --- |
| `STIM_WIDTH` | `1920` | Video width in px |
| `STIM_HEIGHT` | `1080` | Video height in px |
| `STIM_FPS` | `60` | Video frame rate |
| `STIM_DURATION_S` | `60` | Video duration in seconds |
| `STIM_SAMPLE_INTERVAL_S` | `0.25` | Ground-truth JSON bin size (fusion interpolates between bins) |
| `STIM_RADIUS_PX` | `66` | Circle radius (132 px diameter, 3× the original 44 px); also the on-object hit-test radius in fusion |
| `STIM_MARGIN_X` | `28` | Horizontal margin circles can reach (px) |
| `STIM_MARGIN_Y` | `28` | Vertical margin circles can reach (px) |
| `STIM_CIRCLES` | 5 defaults above | `color:mode` pairs, 1–8 entries |
| `STIM_OUTPUT_PREFIX` | `visual_field_5circles` | Output file name prefix (written to `EYEGAZE_STIM_DIR/5circle/` with a `seed0` marker and UUIDv7 suffix; JSON matches the video name except the extension) |
| `STIM_CRF` | `18` | ffmpeg libx264 quality (lower = better/larger) |
| `STIM_PRESET` | `medium` | ffmpeg libx264 preset |

**Tracking stimulus** (`STIM_TRACK_*`, read by `stim-generate/generate_tracking_stimulus.py`; CLI flags `--color`/`--tracking`, `--step-duration`, `--duration`, `--seed` override these):

| Variable | Default | Meaning |
| --- | --- | --- |
| `STIM_TRACK_STEP_S` | `1.0` | Seconds per grid step (1 movement per this many seconds) |
| `STIM_TRACK_COLOR` | `yellow` | Bright target color (CLI `--color`/`--tracking` overrides) |
| `STIM_TRACK_RADIUS_PX` | `36` | Target circle radius in px |
| `STIM_TRACK_SEED` | `7` | Path seed (same seed = same full-coverage lap) |
| `STIM_TRACK_OUTPUT_PREFIX` | `tracking_grid` | Output file-name prefix (written to `EYEGAZE_STIM_DIR/stimtrack/` with a `seed<seed>` marker and UUIDv7 suffix) |

**Field-map stimulus** (`STIM_FMAP_*`, read by `stim-generate/field_map.py`; CLI flags `--flash-duration`, `--gap`, `--fraction`, `--duration`, `--seed` override these):

| Variable | Default | Meaning |
| --- | --- | --- |
| `STIM_FMAP_FLASH_S` | `1.0` | Seconds one circle stays bright |
| `STIM_FMAP_GAP_S` | derived | Seconds of nothing flashing after each flash; left unset, it is derived so the whole plan fits `STIM_DURATION_S` (0.25 s at the defaults) |
| `STIM_FMAP_FRACTION` | `0.5` | Fraction of the 96 grid cells that flash before the video ends |
| `STIM_FMAP_BLINK_HZ` | `0` | Optional blinking inside the flash window (on/off at this many Hz); 0 = solidly bright |
| `STIM_FMAP_COLORS` | `red,green,blue,orange,yellow` | Bright colors, alternating from flash to flash and cycling through the list |
| `STIM_FMAP_RADIUS_PX` | `36` | Grid circle radius in px |
| `STIM_FMAP_SEED` | `7` | Plan seed (same seed = same flashes and order) |
| `STIM_FMAP_OUTPUT_PREFIX` | `field_map` | Output file-name prefix (written to `EYEGAZE_STIM_DIR/fieldmap/` with a `seed<seed>` marker and UUIDv7 suffix) |
**In-app options** (per page, saved with the session): engine choice and frame stride
(sensitivity), dropout interpolation limit, calibration on/off, screen capture on/off,
VLM frame interval and confidence threshold on the refine page, fusion radius override and
re-appearance look-latency window, and "remember key on this laptop". Each guide under
[Documentation](#documentation) explains its page's controls; defaults are listed in the
[design & logic documentation](https://mrhunsaker.github.io/Eye_gaze_tracking/design.html).

**How to run everything:**

```bash
uv run serve.py                                   # app at http://127.0.0.1:8000
uv run serve.py --open                            # + open the browser
uv run serve.py 8500                              # custom port
uv run --extra stim python stim-generate/generate_stimulus.py   # stimulus + ground truth (needs ffmpeg on PATH)
```

Without uv: `python3 serve.py`, or any static server (`python3 -m http.server 8000` —
the latter does not read `.env`, so paste keys into the page).

## Documentation

Full documentation publishes to GitHub Pages:

| Page | Contents |
| --- | --- |
| [Home](https://mrhunsaker.github.io/Eye_gaze_tracking/) | Overview and quick links |
| [Quick start](https://mrhunsaker.github.io/Eye_gaze_tracking/quickstart.html) | Setup, uv, first session in 5 minutes |
| [Stimulus generation](https://mrhunsaker.github.io/Eye_gaze_tracking/stimulus.html) | All three generators: five-circle visual-field movie, tracking-grid movie, field-map flash movie |
| [Recording guide](https://mrhunsaker.github.io/Eye_gaze_tracking/recording.html) | Calibration, synchronized capture, screen capture |
| [Analysis guide](https://mrhunsaker.github.io/Eye_gaze_tracking/analysis.html) | Both engines, sensitivity controls, heat maps, gap report |
| [Anonymization guide](https://mrhunsaker.github.io/Eye_gaze_tracking/anonymize.html) | Landmark-only video, per-frame landmark JSON, frame-by-frame LLM review |
| [Refinement guide](https://mrhunsaker.github.io/Eye_gaze_tracking/refine.html) | LLM verification, consensus file, blind-spot plot |
| [Fusion guide](https://mrhunsaker.github.io/Eye_gaze_tracking/fusion.html) | Ground-truth JSON scoring, vision-LLM setup, re-appearance events |
| [Methods & accuracy](https://mrhunsaker.github.io/Eye_gaze_tracking/methods.html) | How gaze estimation works, and how far to trust it |
| [Design & logic](https://mrhunsaker.github.io/Eye_gaze_tracking/design.html) | Full pipeline, decision points, parameters, and failure behavior with diagrams |
| [Data formats](https://mrhunsaker.github.io/Eye_gaze_tracking/data-formats.html) | Every file schema the app reads and writes |
| [Privacy & security](https://mrhunsaker.github.io/Eye_gaze_tracking/privacy.html) | Data flow, key storage, reporting |
| [FAQ / troubleshooting](https://mrhunsaker.github.io/Eye_gaze_tracking/faq.html) | Common failures and fixes |
| [Downloads & packaging](https://mrhunsaker.github.io/Eye_gaze_tracking/packaging.html) | Windows exe, Linux AppImage, macOS app: CI artifacts, local builds |

The same documents live in [`docs/`](docs/) in this repository.

## Project structure

```
app/
  index.html        Session recorder (calibration → fullscreen synchronized record & play)
  analyze.html      Offline gaze analysis (landmarks + vision-LLM engines)
  anonymize.html    Privacy step: landmark-only video + landmark JSON + frame-by-frame LLM review
  refine.html       LLM verification of the landmark track → consensus gaze, blind-spot plot, circle comparison
  fusion.html       Stimulus fusion (ground-truth JSON or vision LLM) and behavior scoring
  progress.html     Students & progress: per-student session grouping, coverage trends, printable reports, class CSV
  latency.html      Webcam-vs-screen latency self-test (flash detection through the camera)
  js/gaze.js        Face Landmarker loading, gaze features, calibration fit, scan loop, fixations
  js/gazemath.js    Pure gaze math shared by gaze/plots/refine (affine fit, medians, linear solve)
  js/anonymize.js   Anonymized-frame renderer/recorder, landmark compaction, LLM review, re-plot
  js/plots.js       Timeline plot, heat map + zone accumulation, gap analysis
  js/llm.js         Provider adapters (OpenRouter/OpenAI/Anthropic/Gemini/Ollama-local), prompts, ground-truth + LLM fusion scoring
  js/refine.js      Refinement prompt, consensus engine (correction field + gap fill), coverage plot
stim-generate/      Stimulus generators: 5-circle visual-field video + tracking-grid video + 12x8 field-map flash video (ground-truth JSONs); outputs land in stim-generate/generated_movies/{5circle,stimtrack,fieldmap}/ with seed<seed> + UUIDv7 file names; generate_batch.py runs all three for a range of seeds
generate_stimulus.py            Entry-point shim: `uv run generate_stimulus` runs stim-generate/generate_stimulus.py
generate_tracking_stimulus.py   Entry-point shim: `uv run generate_tracking_stimulus`
field_map.py                    Entry-point shim: `uv run field_map`
generate_batch.py               Entry-point shim: `uv run generate_batch`
eyegaze_config.py   Shared .env/config loader used by serve.py and the generators
serve.py            Zero-dependency static server; run with `uv run serve.py`
packaging/          Desktop builds: Windows exe (build_windows.bat, PyInstaller spec, icon), Linux AppImage (build_appimage.sh), macOS app (build_macos.sh)
docs/               Documentation site (published to GitHub Pages)
tests/              pytest suite (serve.py + generators + config) and node tests (js/gazemath.js, plot/coverage math)
.github/workflows/  Pages deploy workflow + PR CI (ruff, pytest, node checks)
```

## Privacy & security

- Webcam video, gaze features, and all analysis stay on the laptop. Nothing is uploaded.
- The **Anonymize** tab makes cloud LLM refinement possible without face imagery: the
  upload-safe artifact is a landmark-only video (dots on a blank background), and the
  per-frame landmark JSON stays local.
- API keys come from a local `.env` file (gitignored, read only by `uv run serve.py`) or
  are pasted into the page; either way they are held in the browser only. When the app
  runs through `serve.py`, LLM requests are proxied by the local server (`/llm`) so
  `.env` keys never have to be injected into the page at all.
- Every server endpoint (saves, config, session files, LLM proxy) is loopback-only and
  refuses requests whose Host/Origin is not `127.0.0.1`.
- After the first online run, a service worker caches the app's static files and the
  MediaPipe/MAIDR CDN assets, so a laptop without internet can still run sessions
  (localhost use only — the app never leaves the laptop).
- Ground-truth fusion (stim-generate JSON) sends nothing anywhere. Vision-LLM fusion sends
  **only downscaled stimulus frames** — never webcam footage — to the chosen provider.
- See [SECURITY.md](SECURITY.md) for reporting vulnerabilities and
  [the privacy docs](https://mrhunsaker.github.io/Eye_gaze_tracking/privacy.html) for the
  full data-flow description.

## Releases & changelog

Versions are named for their release date (`vYYYY.MM.DD`); see
[CHANGELOG.md](CHANGELOG.md) for what changed in each. Desktop builds — the Windows
executable, a Linux AppImage, and a macOS app archive — are built by CI for every
version tag and attached to the release; see
[Downloads & packaging](#downloads--packaging).

## Contributing

Bug reports, pilot-data-driven fixes, and study-design feedback are welcome — see
[CONTRIBUTING.md](CONTRIBUTING.md). Please note the [Code of Conduct](CODE_OF_CONDUCT.md).

## Limitations

- Webcam gaze is an approximation (a few degrees at best after calibration): suitable for
  region-of-interest, attention, and gap analysis — not clinical per-degree data.
- Vision-LLM analysis is coarse by design (9 zones); prefer the landmark engine when heads
  are stable enough to calibrate.
- LLM object labels are only as consistent as the model; reuse stable on-screen names for
  reliable re-selection scoring, and review the cached stimulus timeline.

## License

[Apache-2.0](LICENSE)
