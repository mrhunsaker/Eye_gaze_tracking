# 5-Circle Visual Field Stimulus Generator

Generates a controlled **60-second** (`1920x1080`, `60 fps`) H.264 MP4 stimulus video (`visual_field_5circles_60s_<uuid7>.mp4`) featuring five colored circles (**red**, **orange**, **yellow**, **green**, and **blue**) with trajectories focused on the far-left, far-right, top, bottom edges, and all four corners while covering the full screen. It also writes a **0.25-second JSON coordinate log** and a **per-frame CSV log**. All three files are written to `stim-generate/generated_movies/5circle/`, and every run appends a **UUIDv7** (`.hex` form, no hyphens) before the extension so batch generation never overwrites files or produces `(1)` copies. The JSON always matches the video filename except the extension.

The JSON log is the ground truth used by the fusion page (`app/fusion.html`): gaze samples are bound directly to object positions from this file, so the screen never needs to be recorded. Each circle is `66 px` in radius (a 132 px diameter, 3x the original 44 px); the radius is written into the JSON as `circle_radius_px` so bounding boxes can be derived automatically.

## Prerequisites

1. **`uv` package manager**: Install `uv` ([docs.astral.sh/uv](https://docs.astral.sh/uv/)).
2. **`ffmpeg` CLI tool**: Required to encode raw RGB frames into the MP4.
   - **macOS (Homebrew):** `brew install ffmpeg`
   - **Ubuntu/Debian:** `sudo apt update && sudo apt install -y ffmpeg`
   - **Windows (winget):** `winget install Gyan.FFmpeg`

## Generating the Video and Logs

Run the script with `uv` from the repository root (or this folder) — `--with pygame` gives
the script its own isolated pygame environment without touching any other project:

```bash
uv run --with pygame python stim-generate/generate_stimulus.py
```

### Generated Files

- **`stim-generate/generated_movies/5circle/visual_field_5circles_60s_<uuid7>.mp4`**: 60-second (`3600` frames at `60 fps`) `1920x1080` MP4 video ready to download and play back for webcam eye-behavior and visual-field testing. The `<uuid7>` suffix (32 hex characters, e.g. `0198c7a2b7c07c60b1f2e3a4b5c6d7e8`) is unique per run.
- **`stim-generate/generated_movies/5circle/visual_field_5circles_60s_<uuid7>.json`**: Ground-truth coordinates sampled every `0.25` seconds (`241` time points from `0.0s` to `60.0s`) for `red`, `orange`, `yellow`, `green`, and `blue`, including each sample's `time_s`, `frame`, and `{"x", "y"}` pixel positions, plus the `circle_radius_px` shared by all circles. Same filename as the video except the extension.
- **`stim-generate/generated_movies/5circle/visual_field_5circles_60s_<uuid7>_frames.csv`**: Full per-frame coordinate log (`frame`, `time_s`, and `x`/`y` columns for each of the five circles).

## Configuration via `.env`

Every setting is optional and read from `.env` (repo root, or a `stim-generate/.env` next
to the script, which takes precedence) or from real environment variables, which win over
`.env` values. See `../.env.template` for the fully annotated list. Output files are always
written to `stim-generate/generated_movies/5circle/`, named from your duration and
sample-interval settings plus a unique UUIDv7 suffix.

| Variable | Default | Meaning |
| --- | --- | --- |
| `STIM_WIDTH` / `STIM_HEIGHT` | `1920` / `1080` | Canvas size in px |
| `STIM_FPS` | `60` | Video frame rate |
| `STIM_DURATION_S` | `60` | Video duration in seconds |
| `STIM_SAMPLE_INTERVAL_S` | `0.25` | Ground-truth JSON bin size (seconds) |
| `STIM_RADIUS_PX` | `66` | Circle radius (also written to the JSON as `circle_radius_px`) |
| `STIM_MARGIN_X` / `STIM_MARGIN_Y` | `28` / `28` | Margins the circles can reach (px) |
| `STIM_CIRCLES` | `red:perimeter_cw,orange:corners_and_edges,yellow:extremes_sweep,green:perimeter_ccw,blue:lissajous_borders` | Comma-separated `color:mode` entries (1–8). Colors: red, orange, yellow, green, blue, white, magenta, cyan, purple. Modes: `perimeter_cw`, `corners_and_edges`, `extremes_sweep`, `perimeter_ccw`, `lissajous_borders` |
| `STIM_OUTPUT_PREFIX` | `visual_field_5circles` | Output file-name prefix (written to `stim-generate/generated_movies/5circle/` with a UUIDv7 suffix) |
| `STIM_CRF` / `STIM_PRESET` | `18` / `medium` | ffmpeg libx264 quality/speed |

Invalid values fail fast with a clear message before any rendering starts.

## Coverage & Customization

- **Minimum 2-circle coverage check**: The script tracks a `12x8` spatial grid across the full 60-second run and prints the minimum number of distinct circles visiting any cell, reporting any cell with fewer than `2` visits.
- **Adjusting duration, resolution, margins, circles, or anything else**: set the `STIM_*` variables in `.env` (table above) and re-run the command above — no code edits needed.