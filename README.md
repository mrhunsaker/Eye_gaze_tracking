# Eye Gaze Study

[![Docs](https://img.shields.io/badge/docs-GitHub%20Pages-4f8cff)](https://mrhunsaker.github.io/Eye_gaze_tracking-/)
[![License](https://img.shields.io/badge/license-Apache--2.0-green)](LICENSE)
[![Runs on](https://img.shields.io/badge/runs%20on-laptop%20browser-8f6cff)](#quick-start)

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

Everything runs in the browser on ordinary laptops — no install, no build step, no server
beyond a static file host.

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
- **LLM verification & consensus pass** — a vision LLM re-reads the webcam recording
  (pupils relative to eye corners + nose/head orientation) to verify the landmark track and
  correct it where head movement disrupted MediaPipe: disagreement anchors become a smooth
  correction field, gaps are re-filled, and the original + refined tracks are merged into a
  consensus gaze file. All consensus points are then plotted on video frame 1 (empty grid
  cells = candidate blind spots) and scored against the stim-generate circle positions.
- **Gaze analytics** — gaze-over-time plot with fixation detection, per-session stats,
  cumulative heat map across sessions, and a visual-field-gap report (screen regions
  receiving <2% of gaze).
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
- **Privacy-first** — webcam video and all gaze processing never leave the laptop; only
  downscaled stimulus frames go to the LLM provider, and only when you run fusion with your
  own API key.

## Quick start

Use Chrome or Edge on a laptop with a webcam. The webcam requires a secure context, so
serve over `localhost` or HTTPS — GitHub Pages works directly.

### Run locally with uv (recommended)

```bash
cp .env.template .env      # then add your API key(s)
uv run serve.py            # http://127.0.0.1:8000 — isolated env, zero dependencies
uv run serve.py --open     # same, plus opens the browser
```

Without uv, any static server works: `python3 serve.py` or `python3 -m http.server 8000`
(the latter doesn't read `.env`; paste keys into the page instead).

**API keys via `.env`** — copy `.env.template` to `.env`, fill in the provider key(s) and
optional model overrides, and the app prefills them automatically. `.env` is gitignored and
stays local; `serve.py` exposes only whitelisted, non-empty values at a same-origin
`/env.json` endpoint and never serves the file itself. Manual entry in the app always takes
precedence. On GitHub Pages there is no `.env` — paste keys into the page.

**Stimulus generation options also live in `.env`** — `stim-generate/generate_stimulus.py`
reads optional `STIM_*` variables (canvas size, fps, duration, sample interval, radius,
margins, circle colors/trajectories, output names, ffmpeg quality) from the same `.env` —
see `.env.template` for the full list with defaults. Real environment variables win over
`.env` values, and a `stim-generate/.env` next to the script overrides the repo root one.

### Run from GitHub Pages

Once Pages is enabled (Settings → Pages, or automatic via the included workflow), the app
and the full documentation are served at
**https://mrhunsaker.github.io/Eye_gaze_tracking-/** — app at [`/app/`](https://mrhunsaker.github.io/Eye_gaze_tracking-/app/),
docs at the site root.

### Typical session

1. **Generate the stimulus** (optional but recommended) — `stim-generate/` builds the
   5-circle visual-field video **and** its ground-truth JSON log of object positions
   (0.25 s bins). See [Stimulus generation](#stimulus-generation).
2. **Record** — enter a label, choose the stimulus video, enable the webcam, click
   **Record & play video** (the stimulus goes fullscreen automatically). Calibrate first
   only if you want screen-accurate coordinates; calibration also runs fullscreen and
   returns to the page afterward.
3. **Save** — download the webcam `.webm`, the `.session.json`, and (if enabled) the
   captured `.stimulus.webm`.
4. **Analyze** — load the files, pick an engine, run. Export gaze/fixation CSVs and the
   heat map.
5. **Refine (optional, recommended)** — load the webcam `.webm`, session JSON, and gaze
   CSV; the vision LLM verifies/corrects the track and builds a **consensus gaze CSV**, the
   frame-1 blind-spot plot, and the circle comparison.
6. **Fuse** — load a gaze CSV (consensus preferred), then either:
   - **Ground truth:** load the `stim-generate` JSON and click **Score with ground truth**
     — no API key needed; or
   - **Vision LLM:** load the stimulus video, pick a provider, paste an API key, run.
     Cache the stimulus timeline to re-score later without API calls.

## Stimulus generation

[`stim-generate/`](stim-generate/) contains a pygame + ffmpeg generator that renders the
controlled **5-circle visual-field stimulus** (`visual_field_5circles_60s.mp4`, 1920×1080,
60 fps, 60 s): five colored circles sweeping the far edges, corners, and full screen to
probe the entire visual field. Alongside the video it writes:

- `visual_field_5circles_60s_0p25s.json` — **ground truth**: every circle's exact pixel
  position every **0.25 s** (plus `circle_radius_px`), used directly by the fusion page;
- `visual_field_5circles_60s_frames.csv` — per-frame coordinates for all five circles.

```bash
uv run --with pygame python stim-generate/generate_stimulus.py   # needs ffmpeg on PATH
```

Because object positions are known exactly from the JSON, you never need to record the
screen during a session: fusion binds gaze to the generator's coordinates, and the screen
capture option can stay off.

Every generator setting is optional and configurable from `.env` — duration, fps,
resolution, 0.25 s sample interval, circle radius, margins, the circle list
(`color:mode` pairs, e.g. `STIM_CIRCLES=red:perimeter_cw,blue:lissajous_borders`), output
file names, and ffmpeg quality. See `.env.template` (section *Stimulus generation*) for the
full annotated list; outputs are always written next to `generate_stimulus.py` with names
derived from your duration and sample-interval settings.

## Documentation

Full documentation publishes to GitHub Pages:

| Page | Contents |
| --- | --- |
| [Home](https://mrhunsaker.github.io/Eye_gaze_tracking-/) | Overview and quick links |
| [Quick start](https://mrhunsaker.github.io/Eye_gaze_tracking-/quickstart.html) | Setup, uv, first session in 5 minutes |
| [Recording guide](https://mrhunsaker.github.io/Eye_gaze_tracking-/recording.html) | Calibration, synchronized capture, screen capture |
| [Analysis guide](https://mrhunsaker.github.io/Eye_gaze_tracking-/analysis.html) | Both engines, sensitivity controls, heat maps, gap report |
| [Refinement guide](https://mrhunsaker.github.io/Eye_gaze_tracking-/refine.html) | LLM verification, consensus file, blind-spot plot |
| [Fusion guide](https://mrhunsaker.github.io/Eye_gaze_tracking-/fusion.html) | Ground-truth JSON scoring, vision-LLM setup, re-appearance events |
| [Methods & accuracy](https://mrhunsaker.github.io/Eye_gaze_tracking-/methods.html) | How gaze estimation works, and how far to trust it |
| [Data formats](https://mrhunsaker.github.io/Eye_gaze_tracking-/data-formats.html) | Every file schema the app reads and writes |
| [Privacy & security](https://mrhunsaker.github.io/Eye_gaze_tracking-/privacy.html) | Data flow, key storage, reporting |
| [FAQ / troubleshooting](https://mrhunsaker.github.io/Eye_gaze_tracking-/faq.html) | Common failures and fixes |

The same documents live in [`docs/`](docs/) in this repository.

## Project structure

```
app/
  index.html        Session recorder (calibration → fullscreen synchronized record & play)
  analyze.html      Offline gaze analysis (landmarks + vision-LLM engines)
  refine.html       LLM verification of the landmark track → consensus gaze, blind-spot plot, circle comparison
  fusion.html       Stimulus fusion (ground-truth JSON or vision LLM) and behavior scoring
  js/gaze.js        Face Landmarker loading, gaze features, calibration fit, scan loop, fixations
  js/plots.js       Timeline plot, heat map + zone accumulation, gap analysis
  js/llm.js         Provider adapters (OpenRouter/OpenAI/Anthropic/Gemini), prompts, ground-truth + LLM fusion scoring
  js/refine.js      Refinement prompt, consensus engine (correction field + gap fill), coverage plot
stim-generate/      Stimulus generator: 5-circle video + 0.25 s ground-truth JSON
serve.py            Zero-dependency static server; run with `uv run serve.py`
docs/               Documentation site (published to GitHub Pages)
.github/workflows/  Pages deploy workflow
```

## Privacy & security

- Webcam video, gaze features, and all analysis stay on the laptop. Nothing is uploaded.
- API keys come from a local `.env` file (gitignored, read only by `uv run serve.py`) or
  are pasted into the page; either way they are held in the browser only.
- Ground-truth fusion (stim-generate JSON) sends nothing anywhere. Vision-LLM fusion sends
  **only downscaled stimulus frames** — never webcam footage — to the chosen provider.
- See [SECURITY.md](SECURITY.md) for reporting vulnerabilities and
  [the privacy docs](https://mrhunsaker.github.io/Eye_gaze_tracking-/privacy.html) for the
  full data-flow description.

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
