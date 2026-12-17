import argparse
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


# --- Tracking configuration (CLI flags override .env / environment) ---
WIDTH = _cfg("STIM_WIDTH", 1920, int)
HEIGHT = _cfg("STIM_HEIGHT", 1080, int)
FPS = _cfg("STIM_FPS", 60, int)
DURATION_S = _cfg("STIM_DURATION_S", 60.0, float)
SAMPLE_INTERVAL_S = _cfg("STIM_SAMPLE_INTERVAL_S", 0.25, float)

# Seconds the target dwells on one grid cell before jumping to the next.
# One movement per second by default; lower for faster, higher for slower.
STEP_S = _cfg("STIM_TRACK_STEP_S", 1.0, float)

TARGET_COLOR_DEFAULT = _cfg("STIM_TRACK_COLOR", "yellow")
TARGET_RADIUS_PX = _cfg("STIM_TRACK_RADIUS_PX", 36, int)
SEED = _cfg("STIM_TRACK_SEED", 7, int)
OUT_PREFIX = _cfg("STIM_TRACK_OUTPUT_PREFIX", "tracking_grid")
STIM_OUT_DIR = Path(_cfg(
    "EYEGAZE_STIM_DIR",
    str(Path.home() / "Documents" / "eye-gaze-tracking" / "stimulus-videos"),
)).expanduser()
CRF = _cfg("STIM_CRF", 18, int)
FFMPEG_PRESET = _cfg("STIM_PRESET", "medium")

# Grid circles are medium grey (midway between white and black); the single
# moving target is bright.
BACKGROUND = (22, 22, 26)
GRID_CIRCLE_COLOR = (128, 128, 128)
BRIGHT_COLORS = {
    "red": (255, 60, 60),
    "green": (60, 225, 100),
    "blue": (70, 150, 255),
    "orange": (255, 145, 35),
    "yellow": (250, 220, 50),
}

GRID_COLS, GRID_ROWS = 12, 8
CELL_W = WIDTH / GRID_COLS
CELL_H = HEIGHT / GRID_ROWS


def _uuid7_hex() -> str:
    """UUIDv7 (.hex form, no hyphens) per RFC 9562: 48-bit unix-ms timestamp,
    version 7, variant 10, random bits. Unique per run so batch generation
    never collides or overwrites."""
    ts_ms = time.time_ns() // 1_000_000 & ((1 << 48) - 1)
    rand_a = int.from_bytes(os.urandom(2), "big") & 0x0FFF
    rand_b = int.from_bytes(os.urandom(8), "big") & 0x3FFFFFFFFFFFFFFF
    value = (ts_ms << 80) | (0x7 << 76) | (rand_a << 64) | (0b10 << 62) | rand_b
    return f"{value:032x}"


def cell_center(col: int, row: int) -> tuple[float, float]:
    return (col + 0.5) * CELL_W, (row + 0.5) * CELL_H


def build_path(steps: int, seed: int) -> list[tuple[int, int]]:
    """Seeded full-coverage walk over the 12x8 grid, one adjacent cell per step.

    Spatial coverage is maximized over randomness: the target follows a random
    Hamiltonian cycle, visiting every one of the 96 cells exactly once before
    any cell is repeated. Every hop is to an adjacent cell (diagonals allowed),
    including the wrap from the last cell back to the first. Fixed seed -> the
    same video on every run; different seeds -> different laps.
    """
    rng = random.Random(seed)
    total = GRID_COLS * GRID_ROWS
    cells = [(c, r) for r in range(GRID_ROWS) for c in range(GRID_COLS)]

    def neighbors(cell):
        c0, r0 = cell
        return [
            (c, r)
            for dc in (-1, 0, 1)
            for dr in (-1, 0, 1)
            if (dc or dr)
            and 0 <= (c := c0 + dc) < GRID_COLS
            and 0 <= (r := r0 + dr) < GRID_ROWS
        ]

    def unvisited_degree(cell, visited):
        return sum(1 for n in neighbors(cell) if n not in visited)

    def hamiltonian_cycle():
        for _ in range(500):
            start = rng.choice(cells)
            path = [start]
            visited = {start}
            while len(path) < total:
                options = [n for n in neighbors(path[-1]) if n not in visited]
                if not options:
                    break
                options.sort(key=lambda cell: (unvisited_degree(cell, visited), rng.random()))
                path.append(options[0])
                visited.add(options[0])
            if len(path) == total and max(
                abs(path[-1][0] - start[0]), abs(path[-1][1] - start[1])
            ) == 1:
                return path
        return None

    cycle = hamiltonian_cycle()
    if cycle is None:
        raise RuntimeError("Could not build a full-coverage grid path; please report this.")
    return [cycle[i % total] for i in range(steps + 1)]


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Generate the 12x8 tracking-grid stimulus video: 96 static "
                    "medium-grey circles; one bright circle hops cell to cell, "
                    "visiting every cell once before repeating (one movement per "
                    "STIM_TRACK_STEP_S, default 1 s)."
    )
    parser.add_argument("--color", "--tracking", dest="color",
                        choices=sorted(BRIGHT_COLORS), default=TARGET_COLOR_DEFAULT,
                        help="Bright color of the moving target circle (default: %(default)s)")
    parser.add_argument("--step-duration", type=float, default=None, metavar="SECONDS",
                        help="Seconds per grid step, 1 movement per this many seconds "
                             "(default: STIM_TRACK_STEP_S or 1.0)")
    parser.add_argument("--duration", type=float, default=None, metavar="SECONDS",
                        help="Video length in seconds (default: STIM_DURATION_S or 60)")
    parser.add_argument("--seed", type=int, default=None,
                        help="Path seed; same seed = same coverage lap, different seed = different lap "
                             "(default: STIM_TRACK_SEED or 7)")
    return parser.parse_args()


def main():
    args = parse_args()
    duration_s = args.duration if args.duration is not None else DURATION_S
    step_s = args.step_duration if args.step_duration is not None else STEP_S
    seed = args.seed if args.seed is not None else SEED
    if duration_s <= 0 or step_s <= 0:
        raise SystemExit("--duration and --step-duration must be positive")
    target_color = BRIGHT_COLORS[args.color]

    total_frames = int(FPS * duration_s)
    total_steps = int(math.ceil(duration_s / step_s))
    path = build_path(total_steps + 1, seed)

    out_dir = _out_root() / "stimtrack"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_uid = _uuid7_hex()
    out_mp4 = str(out_dir / f"{OUT_PREFIX}_{args.color}_{duration_s:g}s_seed{seed}_{out_uid}.mp4")
    out_json = str(out_dir / f"{OUT_PREFIX}_{args.color}_{duration_s:g}s_seed{seed}_{out_uid}.json")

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

    grid_positions = [cell_center(c, r) for r in range(GRID_ROWS) for c in range(GRID_COLS)]

    def cell_at(t: float) -> tuple[int, int]:
        return path[min(len(path) - 1, int(t / step_s))]

    samples = []
    num_sample_steps = int(round(duration_s / SAMPLE_INTERVAL_S))
    for step in range(num_sample_steps + 1):
        t_sample = round(step * SAMPLE_INTERVAL_S, 3)
        col, row = cell_at(t_sample)
        cx, cy = cell_center(col, row)
        samples.append({
            "time_s": t_sample,
            "frame": min(total_frames - 1, int(round(t_sample * FPS))),
            "col": col,
            "row": row,
            "x": round(cx, 2),
            "y": round(cy, 2),
        })

    for frame in range(total_frames):
        t = frame / FPS
        surface.fill(BACKGROUND)

        icx, icy = int(WIDTH / 2), int(HEIGHT / 2)
        pygame.draw.line(surface, (105, 105, 115), (icx - 10, icy), (icx + 10, icy), 2)
        pygame.draw.line(surface, (105, 105, 115), (icx, icy - 10), (icx, icy + 10), 2)

        target_col, target_row = cell_at(t)
        target_pos = cell_center(target_col, target_row)
        for pos in grid_positions:
            pygame.draw.circle(surface, GRID_CIRCLE_COLOR,
                               (int(round(pos[0])), int(round(pos[1]))), TARGET_RADIUS_PX)
        pygame.draw.circle(surface, target_color,
                           (int(round(target_pos[0])), int(round(target_pos[1]))), TARGET_RADIUS_PX)

        proc.stdin.write(pygame.image.tostring(surface, "RGB"))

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
        "duration_s": duration_s,
        "sample_interval_s": SAMPLE_INTERVAL_S,
        "step_duration_s": step_s,
        "seed": seed,
        "path_mode": "full_coverage",
        "grid_cols": GRID_COLS,
        "grid_rows": GRID_ROWS,
        "target_color": args.color,
        "target_radius_px": TARGET_RADIUS_PX,
        "grid_circle_color": list(GRID_CIRCLE_COLOR),
        "samples": samples,
    }
    with open(out_json, "w", encoding="utf-8") as f_json:
        json.dump(json_payload, f_json, indent=2)

    visited = len({(s["col"], s["row"]) for s in samples})
    lap_cells = GRID_COLS * GRID_ROWS
    lap_seconds = lap_cells * step_s
    print(f"Wrote video: {out_mp4}")
    print(f"Wrote JSON: {out_json} ({len(samples)} time points at {SAMPLE_INTERVAL_S}s; "
          f"target {args.color} on a {GRID_COLS}x{GRID_ROWS} grid, 1 move per {step_s:g}s, seed {seed})")
    print(f"Distinct grid cells visited by the target: {visited} of {lap_cells} "
          f"(full lap = {lap_seconds:g}s at this step duration; no cell repeats until the lap completes)")


if __name__ == "__main__":
    main()
