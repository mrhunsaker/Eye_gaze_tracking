import argparse
import csv
import json
import math
import os
import random
import shutil
import subprocess
import sys
import time
from pathlib import Path


def require_ffmpeg() -> None:
    """First step of every stimulus generation: make sure ffmpeg exists.

    Checked before anything else (even before pygame loads) so a missing
    encoder fails fast with install instructions instead of after rendering.
    """
    if shutil.which("ffmpeg"):
        return
    print("ffmpeg was not found on your PATH; it is required to encode the stimulus video.")
    print("Install it with one of these, then reopen your terminal and rerun this command:")
    print("  Windows (PowerShell): winget install --id Gyan.FFmpeg   (or: choco install ffmpeg)")
    print("  macOS:                brew install ffmpeg")
    print("  Debian/Ubuntu:        sudo apt install ffmpeg")
    try:
        reply = input("Try installing ffmpeg now? [y/N] ").strip().lower()
    except (EOFError, KeyboardInterrupt):
        reply = ""
    if reply == "y":
        if sys.platform.startswith("win"):
            cmd = ["winget", "install", "--id", "Gyan.FFmpeg",
                   "--accept-source-agreements", "--accept-package-agreements"]
        elif sys.platform == "darwin":
            cmd = ["brew", "install", "ffmpeg"]
        else:
            cmd = ["sudo", "apt", "install", "-y", "ffmpeg"]
        print("Running:", " ".join(cmd))
        rc = subprocess.call(cmd)
        if rc == 0 and shutil.which("ffmpeg"):
            print("ffmpeg installed successfully.")
            return
        print(f"Automatic install did not succeed (exit code {rc}); install ffmpeg manually and rerun.")
    sys.exit(1)


require_ffmpeg()

os.environ["SDL_VIDEODRIVER"] = "dummy"
import pygame

pygame.init()

SCRIPT_DIR = Path(__file__).resolve().parent


def _load_dotenv():
    values = {}
    for candidate in (SCRIPT_DIR / ".env", SCRIPT_DIR.parent / ".env"):
        if not candidate.is_file():
            continue
        for line in candidate.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            values.setdefault(key.strip(), value.strip().strip('"').strip("'"))
    return values


_DOTENV = _load_dotenv()


def _cfg(key, default, cast=str):
    raw = os.environ.get(key)
    if raw is None or raw == "":
        raw = _DOTENV.get(key, "")
    if raw is None or raw == "":
        return default
    try:
        return cast(raw)
    except ValueError:
        raise SystemExit(f"Invalid value for {key}: {raw!r} (expected {cast.__name__})")


# --- Display & Timing Configuration (overridable via .env / environment, see .env.template) ---
WIDTH = _cfg("STIM_WIDTH", 1920, int)
HEIGHT = _cfg("STIM_HEIGHT", 1080, int)
FPS = _cfg("STIM_FPS", 60, int)
DURATION_S = _cfg("STIM_DURATION_S", 60.0, float)
SAMPLE_INTERVAL_S = _cfg("STIM_SAMPLE_INTERVAL_S", 0.25, float)

# Circle radius in px; also written to the JSON so the fusion page can derive
# exact object bounding boxes without asking the user. Default is a 132 px
# diameter (3x the original 44 px) so the circles are easy to see and to
# gaze-localize on a laptop webcam.
RADIUS_PX = _cfg("STIM_RADIUS_PX", 66, int)

TOTAL_FRAMES = int(FPS * DURATION_S)

PALETTE = {
    "red": (255, 65, 65),
    "orange": (255, 145, 35),
    "yellow": (250, 220, 50),
    "green": (55, 225, 105),
    "blue": (70, 150, 255),
    "white": (240, 240, 240),
    "magenta": (255, 60, 220),
    "cyan": (60, 220, 255),
    "purple": (170, 80, 255),
}
TRAJECTORY_MODES = (
    "perimeter_cw",
    "corners_and_edges",
    "extremes_sweep",
    "perimeter_ccw",
    "lissajous_borders",
)


def _parse_circles(spec, radius):
    entries = [e.strip() for e in spec.split(",") if e.strip()]
    if not 1 <= len(entries) <= 8:
        raise SystemExit("STIM_CIRCLES must list between 1 and 8 'color:mode' entries")
    circles = []
    for i, entry in enumerate(entries):
        name, _, mode = entry.partition(":")
        name = name.strip().lower()
        mode = (mode.strip() or "lissajous_borders").strip()
        if name not in PALETTE:
            raise SystemExit(f"STIM_CIRCLES: unknown color {name!r} (choose from {', '.join(sorted(PALETTE))})")
        if mode not in TRAJECTORY_MODES:
            raise SystemExit(f"STIM_CIRCLES: unknown mode {mode!r} (choose from {', '.join(TRAJECTORY_MODES)})")
        circles.append((name, PALETTE[name], radius, i * 0.4 * math.pi, mode))
    return circles


CIRCLES = _parse_circles(
    _cfg(
        "STIM_CIRCLES",
        "red:perimeter_cw,orange:corners_and_edges,yellow:extremes_sweep,green:perimeter_ccw,blue:lissajous_borders",
    ),
    RADIUS_PX,
)

def _uuid7_hex() -> str:
    """UUIDv7 (.hex form, no hyphens) per RFC 9562: 48-bit unix-ms timestamp,
    version 7, variant 10, random bits. Unique per run so batch generation
    never collides or overwrites."""
    ts_ms = time.time_ns() // 1_000_000 & ((1 << 48) - 1)
    rand_a = int.from_bytes(os.urandom(2), "big") & 0x0FFF
    rand_b = int.from_bytes(os.urandom(8), "big") & 0x3FFFFFFFFFFFFFFF
    value = (ts_ms << 80) | (0x7 << 76) | (rand_a << 64) | (0b10 << 62) | rand_b
    return f"{value:032x}"


SEED = _cfg("STIM_SEED", 0, int)
OUT_PREFIX = _cfg("STIM_OUTPUT_PREFIX", "visual_field_5circles")
CRF = _cfg("STIM_CRF", 18, int)
FFMPEG_PRESET = _cfg("STIM_PRESET", "medium")
# Outputs land next to the generators in stim-generate/generated_movies/<subdir>/
# so the recorder page's "Open stimulus videos" button opens the same folder;
# EYEGAZE_STIM_DIR moves them elsewhere (packaged apps, custom layouts).
STIM_OUT_DIR = Path(_cfg(
    "EYEGAZE_STIM_DIR",
    str(SCRIPT_DIR / "generated_movies"),
)).expanduser()

# Keep margins small so circles reach far-left, far-right, top, bottom, and corners
MARGIN_X = _cfg("STIM_MARGIN_X", 28, int)
MARGIN_Y = _cfg("STIM_MARGIN_Y", 28, int)
MIN_X, MAX_X = MARGIN_X, WIDTH - MARGIN_X
MIN_Y, MAX_Y = MARGIN_Y, HEIGHT - MARGIN_Y
SPAN_X = MAX_X - MIN_X
SPAN_Y = MAX_Y - MIN_Y
CX, CY = WIDTH / 2.0, HEIGHT / 2.0

# Grid used to verify >= 2 distinct circles visit every region of the screen
GRID_COLS, GRID_ROWS = 12, 8
cell_visitors = [[set() for _ in range(GRID_COLS)] for _ in range(GRID_ROWS)]


def clamp_pos(x: float, y: float) -> tuple[float, float]:
    return max(MIN_X, min(MAX_X, x)), max(MIN_Y, min(MAX_Y, y))


def perimeter_point(u: float) -> tuple[float, float]:
    """Traverse top -> right -> bottom -> left around the outer border & corners."""
    u = u % 1.0
    if u < 0.25:
        s = u / 0.25
        return MIN_X + s * SPAN_X, MIN_Y
    elif u < 0.50:
        s = (u - 0.25) / 0.25
        return MAX_X, MIN_Y + s * SPAN_Y
    elif u < 0.75:
        s = (u - 0.50) / 0.25
        return MAX_X - s * SPAN_X, MAX_Y
    else:
        s = (u - 0.75) / 0.25
        return MIN_X, MAX_Y - s * SPAN_Y


def circle_position(idx: int, mode: str, phase: float, t: float) -> tuple[float, float]:
    """Deterministic trajectory prioritizing far-left/right, top/bottom edges, and corners."""
    # Alternate between border/corner focus and broad diagonal/center sweeps
    sweep_mix = 0.5 + 0.5 * math.sin(2.0 * math.pi * (t / 12.0) + phase)

    if mode == "perimeter_cw":
        u = (t / 10.0 + phase / (2.0 * math.pi)) % 1.0
        px, py = perimeter_point(u)
        dx = CX + (SPAN_X * 0.5) * math.cos(2.0 * math.pi * (t / 6.0) + phase)
        dy = CY + (SPAN_Y * 0.5) * math.sin(2.0 * math.pi * (t / 4.5) + phase)
        w = 0.78 - 0.35 * sweep_mix
        x, y = w * px + (1.0 - w) * dx, w * py + (1.0 - w) * dy

    elif mode == "corners_and_edges":
        corners = [
            (MIN_X, MIN_Y),
            (MAX_X, MIN_Y),
            (MAX_X, MAX_Y),
            (MIN_X, MAX_Y),
        ]
        seg_dur = 1.5
        c_idx = int((t / seg_dur + idx) % 4) % 4
        frac = ((t / seg_dur + idx) % 1.0)
        # Dwell briefly at corners/edges while gliding smoothly between them
        eased = 0.5 - 0.5 * math.cos(math.pi * min(1.0, frac * 1.35))
        c0 = corners[c_idx]
        c1 = corners[(c_idx + 1) % 4]
        x = c0[0] + (c1[0] - c0[0]) * eased
        y = c0[1] + (c1[1] - c0[1]) * eased

    elif mode == "extremes_sweep":
        # Explicitly hits far-left/far-right and top/bottom extremes across 60s
        side_x = 1.0 if math.sin(2.0 * math.pi * (t / 4.0) + phase) >= 0 else -1.0
        side_y = 1.0 if math.cos(2.0 * math.pi * (t / 3.5) + phase) >= 0 else -1.0
        ex_x = CX + (SPAN_X * 0.5) * side_x
        ex_y = CY + (SPAN_Y * 0.5) * side_y
        mid_x = CX + (SPAN_X * 0.5) * math.cos(2.0 * math.pi * (t / 7.5) + phase)
        mid_y = CY + (SPAN_Y * 0.5) * math.sin(2.0 * math.pi * (t / 5.5) + phase)
        x = 0.65 * ex_x + 0.35 * mid_x
        y = 0.65 * ex_y + 0.35 * mid_y

    elif mode == "perimeter_ccw":
        u = (1.0 - (t / 9.5 + phase / (2.0 * math.pi))) % 1.0
        px, py = perimeter_point(u)
        dx = CX + (SPAN_X * 0.5) * math.sin(2.0 * math.pi * (t / 5.5) + phase)
        dy = CY + (SPAN_Y * 0.5) * math.cos(4.0 * math.pi * (t / 6.0) + phase)
        w = 0.75 - 0.30 * sweep_mix
        x, y = w * px + (1.0 - w) * dx, w * py + (1.0 - w) * dy

    else:  # "lissajous_borders"
        x = CX + (SPAN_X * 0.5) * math.sin(2.0 * math.pi * (t / 7.2) + phase)
        y = CY + (SPAN_Y * 0.5) * math.sin(4.0 * math.pi * (t / 7.2) + phase * 0.5)

    return clamp_pos(x, y)


def record_grid_visit(circle_idx: int, x: float, y: float) -> None:
    col = min(GRID_COLS - 1, max(0, int((x / WIDTH) * GRID_COLS)))
    row = min(GRID_ROWS - 1, max(0, int((y / HEIGHT) * GRID_ROWS)))
    cell_visitors[row][col].add(circle_idx)


def coverage_under_visited(circles_list, duration_s: float, fps: int) -> list[dict]:
    """Grid cells visited by fewer than 2 distinct circles, computed without
    rendering (positions only, every frame, matching the rendered report's
    metric). Used to pre-check a seeded arrangement before spending a render
    on it. Some trajectory modes jump discontinuously between extremes, so
    single-frame sampling gaps would miss transient cell visits."""
    grid = [[set() for _ in range(GRID_COLS)] for _ in range(GRID_ROWS)]
    steps = max(1, int(duration_s * fps))
    for frame in range(steps):
        t = frame / fps
        for idx, (name, _, _, phase, mode) in enumerate(circles_list):
            x, y = circle_position(idx, mode, phase, t)
            col = min(GRID_COLS - 1, max(0, int((x / WIDTH) * GRID_COLS)))
            row = min(GRID_ROWS - 1, max(0, int((y / HEIGHT) * GRID_ROWS)))
            grid[row][col].add(idx)
    return [
        {"row": r, "col": c, "distinct_circles": len(grid[r][c])}
        for r in range(GRID_ROWS)
        for c in range(GRID_COLS)
        if len(grid[r][c]) < 2
    ]


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Generate the five-circle visual-field stimulus video and its "
                    "ground-truth JSON. Deterministic at seed 0 (the default); a "
                    "nonzero seed jitters each circle's trajectory phase for a "
                    "different but coverage-checked arrangement."
    )
    parser.add_argument("--seed", type=int, default=None,
                        help="Trajectory seed; 0 keeps the default arrangement, a nonzero "
                             "seed jitters each circle's phase (default: STIM_SEED or 0)")
    parser.add_argument("--duration", type=float, default=None, metavar="SECONDS",
                        help="Video length in seconds (default: STIM_DURATION_S or 60)")
    return parser.parse_args()


def main():
    args = parse_args()
    seed = args.seed if args.seed is not None else SEED
    global DURATION_S, TOTAL_FRAMES
    if args.duration is not None:
        if args.duration <= 0:
            raise SystemExit("--duration must be positive")
        DURATION_S = args.duration
        TOTAL_FRAMES = int(FPS * DURATION_S)

    circles = CIRCLES
    effective_seed = seed
    if seed != 0:
        # A nonzero seed jitters the phases and can under-visit cells. Walk
        # forward deterministically (seed, seed+1, ...) until an arrangement
        # passes the render-free coverage check — same requested seed always
        # yields the same video, so reproducibility is preserved. The check is
        # cheap (positions only, no rendering), so trying all candidates costs
        # nothing; if none passes (e.g. short durations), keep the requested
        # seed and rely on the rendered report.
        rng = random.Random(seed)
        circles = [
            (name, color, radius, phase + rng.uniform(0.0, 2.0 * math.pi), mode)
            for (name, color, radius, phase, mode) in CIRCLES
        ]
        if coverage_under_visited(circles, DURATION_S, FPS):
            effective = seed
            while effective < seed + 10:
                effective += 1
                rng = random.Random(effective)
                circles = [
                    (name, color, radius, phase + rng.uniform(0.0, 2.0 * math.pi), mode)
                    for (name, color, radius, phase, mode) in CIRCLES
                ]
                if not coverage_under_visited(circles, DURATION_S, FPS):
                    break
            if coverage_under_visited(circles, DURATION_S, FPS):
                rng = random.Random(seed)
                circles = [
                    (name, color, radius, phase + rng.uniform(0.0, 2.0 * math.pi), mode)
                    for (name, color, radius, phase, mode) in CIRCLES
                ]
                print(f"Warning: seeds {seed}-{effective} all under-visit the "
                      f"coverage grid; using seed {seed} anyway (see the report below).")
            else:
                effective_seed = effective
                print(f"Note: seed {seed} under-visits the coverage grid; "
                      f"using seed {effective} (passes). Same {seed} always "
                      f"reproduces this video.")

    out_dir = STIM_OUT_DIR / "5circle"
    out_uid = _uuid7_hex()
    out_mp4 = str(out_dir / f"{OUT_PREFIX}_{DURATION_S:g}s_seed{seed}_{out_uid}.mp4")
    out_json = str(out_dir / f"{OUT_PREFIX}_{DURATION_S:g}s_seed{seed}_{out_uid}.json")
    out_csv = str(out_dir / f"{OUT_PREFIX}_{DURATION_S:g}s_seed{seed}_{out_uid}_frames.csv")

    Path(out_mp4).parent.mkdir(parents=True, exist_ok=True)
    surface = pygame.Surface((WIDTH, HEIGHT))

    ffmpeg_cmd = [
        "ffmpeg",
        "-y",
        "-f", "rawvideo",
        "-vcodec", "rawvideo",
        "-s", f"{WIDTH}x{HEIGHT}",
        "-pix_fmt", "rgb24",
        "-r", str(FPS),
        "-i", "-",
        "-c:v", "libx264",
        "-preset", FFMPEG_PRESET,
        "-crf", str(CRF),
        "-pix_fmt", "yuv420p",
        out_mp4,
    ]

    proc = subprocess.Popen(ffmpeg_cmd, stdin=subprocess.PIPE)

    # Build exact sample timestamps: 0.0, SAMPLE_INTERVAL_S, 2*SAMPLE_INTERVAL_S, ..., DURATION_S
    num_sample_steps = int(round(DURATION_S / SAMPLE_INTERVAL_S))
    samples = []
    for step in range(num_sample_steps + 1):
        t_sample = round(step * SAMPLE_INTERVAL_S, 3)
        frame_sample = min(TOTAL_FRAMES - 1, int(round(t_sample * FPS)))
        circles_map = {}
        for idx, (name, _, _, phase, mode) in enumerate(circles):
            sx, sy = circle_position(idx, mode, phase, t_sample)
            circles_map[name] = {"x": round(sx, 2), "y": round(sy, 2)}
        samples.append({
            "time_s": t_sample,
            "frame": frame_sample,
            "circles": circles_map,
        })

    csv_header = ["frame", "time_s"]
    for name, _, _, _, _ in circles:
        csv_header.extend([f"{name}_x", f"{name}_y"])

    with open(out_csv, "w", newline="") as f_csv:
        csv_writer = csv.writer(f_csv)
        csv_writer.writerow(csv_header)

        for frame in range(TOTAL_FRAMES):
            t = frame / FPS
            surface.fill((22, 22, 26))

            # Subtle center fixation cross
            icx, icy = int(CX), int(CY)
            pygame.draw.line(surface, (105, 105, 115), (icx - 10, icy), (icx + 10, icy), 2)
            pygame.draw.line(surface, (105, 105, 115), (icx, icy - 10), (icx, icy + 10), 2)

            csv_row = [frame, round(t, 6)]

            for idx, (name, color, radius, phase, mode) in enumerate(circles):
                x, y = circle_position(idx, mode, phase, t)
                record_grid_visit(idx, x, y)
                pygame.draw.circle(surface, color, (int(round(x)), int(round(y))), radius)
                csv_row.extend([round(x, 2), round(y, 2)])

            proc.stdin.write(pygame.image.tostring(surface, "RGB"))
            csv_writer.writerow(csv_row)

    proc.stdin.close()
    rc = proc.wait()
    pygame.quit()

    if rc != 0:
        raise RuntimeError(f"ffmpeg exited with code {rc}")

    json_payload = {
        "video_file": Path(out_mp4).name,
        "width": WIDTH,
        "height": HEIGHT,
        "fps": FPS,
        "duration_s": DURATION_S,
        "sample_interval_s": SAMPLE_INTERVAL_S,
        "seed": seed,
        "effective_seed": effective_seed,
        "circle_colors": [c[0] for c in circles],
        "circle_radius_px": RADIUS_PX,
        "samples": samples,
    }

    with open(out_json, "w", encoding="utf-8") as f_json:
        json.dump(json_payload, f_json, indent=2)

    min_visits = min(len(cell_visitors[r][c]) for r in range(GRID_ROWS) for c in range(GRID_COLS))
    under_visited = [
        {"row": r, "col": c, "distinct_circles": len(cell_visitors[r][c])}
        for r in range(GRID_ROWS)
        for c in range(GRID_COLS)
        if len(cell_visitors[r][c]) < 2
    ]

    print(f"Wrote video: {out_mp4}")
    print(f"Wrote JSON: {out_json} ({len(samples)} time points at {SAMPLE_INTERVAL_S}s from 0.0s to {DURATION_S:g}s)")
    print(f"Wrote frame CSV: {out_csv}")
    print(f"Minimum distinct circles visiting any {GRID_COLS}x{GRID_ROWS} cell: {min_visits}")
    if under_visited:
        print("Cells with fewer than 2 distinct circles:", under_visited)


if __name__ == "__main__":
    main()
