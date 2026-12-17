import argparse
import json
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


def _has_cfg(key) -> bool:
    raw = os.environ.get(key)
    if raw is None or raw == "":
        return bool(_DOTENV.get(key, ""))
    return True


# --- Field-map configuration (CLI flags override .env / environment) ---
WIDTH = _cfg("STIM_WIDTH", 1920, int)
HEIGHT = _cfg("STIM_HEIGHT", 1080, int)
FPS = _cfg("STIM_FPS", 60, int)
SAMPLE_INTERVAL_S = _cfg("STIM_SAMPLE_INTERVAL_S", 0.25, float)

# Seconds one circle stays bright, then seconds of nothing flashing before
# the next circle signals. One flash event = FLASH_S + GAP_S. By default the
# gap is derived automatically so the whole plan fits inside
# STIM_DURATION_S (60 s at defaults); setting STIM_FMAP_GAP_S fixes it instead.
FLASH_S = _cfg("STIM_FMAP_FLASH_S", 1.0, float)
GAP_S = _cfg("STIM_FMAP_GAP_S", 0.25, float)
GAP_S_EXPLICIT = _has_cfg("STIM_FMAP_GAP_S")
TARGET_DURATION_S = _cfg("STIM_DURATION_S", 60.0, float)

# Fraction of the 96 grid cells that flash before the video ends. Only half
# the field signals by default; zone quotas keep the flashing spread evenly
# over the whole screen (top-left, top-mid, top-right, ... bottom-right).
FLASH_FRACTION = _cfg("STIM_FMAP_FRACTION", 0.5, float)

# Optional blinking inside the flash window: on/off at this many Hz. 0 keeps
# the circle solidly bright for the whole flash (easier to fixate).
BLINK_HZ = _cfg("STIM_FMAP_BLINK_HZ", 0.0, float)

# Bright colors alternate from flash to flash, cycling through this list.
COLOR_NAMES = [c.strip() for c in _cfg("STIM_FMAP_COLORS", "red,green,blue,orange,yellow").split(",") if c.strip()]

RADIUS_PX = _cfg("STIM_FMAP_RADIUS_PX", 36, int)
SEED = _cfg("STIM_FMAP_SEED", 7, int)
OUT_PREFIX = _cfg("STIM_FMAP_OUTPUT_PREFIX", "field_map")
STIM_OUT_DIR = Path(_cfg(
    "EYEGAZE_STIM_DIR",
    str(Path.home() / "Documents" / "eye-gaze-tracking" / "stimulus-videos"),
)).expanduser()
CRF = _cfg("STIM_CRF", 18, int)
FFMPEG_PRESET = _cfg("STIM_PRESET", "medium")

# Grid circles are medium grey; the one flashing circle at a time is bright.
BACKGROUND = (22, 22, 26)
GRID_CIRCLE_COLOR = (128, 128, 128)
BRIGHT_COLORS = {
    "red": (255, 60, 60),
    "green": (60, 225, 100),
    "blue": (70, 150, 255),
    "orange": (255, 145, 35),
    "yellow": (250, 220, 50),
    "white": (255, 255, 255),
    "magenta": (255, 60, 220),
    "cyan": (60, 230, 230),
    "purple": (170, 80, 255),
}

GRID_COLS, GRID_ROWS = 12, 8
CELL_W = WIDTH / GRID_COLS
CELL_H = HEIGHT / GRID_ROWS

# 3x3 screen zones (top/middle/bottom x left/middle/right). Column bands get
# equal col counts; row bands differ (3/3/2 rows) so quotas stay proportional
# to zone area and the flashing covers the screen evenly.
ZONE_COLS, ZONE_ROWS = 3, 3

ROW_BAND_NAMES = ["top", "middle", "bottom"]
COL_BAND_NAMES = ["left", "middle", "right"]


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


def _split_evenly(total: int, parts: int) -> list[int]:
    base, rem = divmod(total, parts)
    return [base + (1 if i < rem else 0) for i in range(parts)]


def zone_of(col: int, row: int,
            col_bounds: list[int], row_bounds: list[int]) -> tuple[int, int]:
    zc = 0
    for edge in col_bounds[1:-1]:
        if col >= edge:
            zc += 1
    zr = 0
    for edge in row_bounds[1:-1]:
        if row >= edge:
            zr += 1
    return zc, zr


def zone_name(zc: int, zr: int) -> str:
    return f"{ROW_BAND_NAMES[zr]}_{COL_BAND_NAMES[zc]}"


def build_flash_plan(seed: int, fraction: float) -> list[dict]:
    """Seeded pseudorandom flash order over the 12x8 grid, stratified by zone.

    Only fraction of the cells flash (half the field by default), but each of
    the 3x3 screen zones contributes its proportional share of the flashes, so
    the signals cover the screen evenly — every area is represented even
    though most dots never flash. Within a zone the flashed cells are random;
    the global flash order is a seeded shuffle. Same seed -> same video.
    """
    if not 0 < fraction <= 1:
        raise SystemExit(f"Flash fraction must be in (0, 1]; got {fraction}")
    rng = random.Random(seed)
    cells = [(c, r) for r in range(GRID_ROWS) for c in range(GRID_COLS)]
    total = len(cells)
    n_flash = max(1, int(round(total * fraction)))
    n_flash = min(n_flash, total)

    col_bounds = [0]
    for size in _split_evenly(GRID_COLS, ZONE_COLS):
        col_bounds.append(col_bounds[-1] + size)
    row_bounds = [0]
    for size in _split_evenly(GRID_ROWS, ZONE_ROWS):
        row_bounds.append(row_bounds[-1] + size)

    zones = {}
    for c, r in cells:
        zones.setdefault(zone_of(c, r, col_bounds, row_bounds), []).append((c, r))

    raw_quota = {z: len(zcells) * (n_flash / total) for z, zcells in zones.items()}
    quotas = {z: int(q) for z, q in raw_quota.items()}
    remainder = n_flash - sum(quotas.values())
    for z in sorted(zones, key=lambda z: (-(raw_quota[z] - quotas[z]), z)):
        if remainder <= 0:
            break
        quotas[z] += 1
        remainder -= 1

    chosen = []
    for z, zcells in zones.items():
        k = min(quotas[z], len(zcells))
        chosen.extend(rng.sample(zcells, k))
    rng.shuffle(chosen)

    plan = []
    for i, (c, r) in enumerate(chosen):
        plan.append({
            "index": i,
            "col": c,
            "row": r,
            "zone": zone_name(*zone_of(c, r, col_bounds, row_bounds)),
        })
    return plan


def parse_color_list(names: list[str]) -> list[tuple[int, int, int]]:
    colors = []
    for name in names:
        key = name.lower()
        if key not in BRIGHT_COLORS:
            raise SystemExit(f"Unknown color {name!r}; choices: {', '.join(sorted(BRIGHT_COLORS))}")
        colors.append(BRIGHT_COLORS[key])
    if not colors:
        raise SystemExit("STIM_FMAP_COLORS parsed to an empty list")
    return colors


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Generate the 12x8 field-map stimulus video: 96 static "
                    "medium-grey circles; one at a time, in pseudorandom order, "
                    "a circle flashes a bright (alternating) color for "
                    "STIM_FMAP_FLASH_S seconds, followed by a dark gap sized so "
                    "the whole plan finishes within STIM_DURATION_S (60 s by "
                    "default). Stops after STIM_FMAP_FRACTION "
                    "of the cells have flashed, with each 3x3 screen zone "
                    "contributing its proportional share so coverage is even."
    )
    parser.add_argument("--flash-duration", type=float, default=None, metavar="SECONDS",
                        help="Seconds one circle stays bright (default: STIM_FMAP_FLASH_S or 1.0)")
    parser.add_argument("--gap", type=float, default=None, metavar="SECONDS",
                        help="Fixed seconds of nothing flashing between flashes; without this, "
                             "the gap is derived so the plan fits the 60 s target "
                             "(default: derived, or STIM_FMAP_GAP_S when set)")
    parser.add_argument("--fraction", type=float, default=None,
                        help="Fraction of grid cells that flash, 0-1 (default: STIM_FMAP_FRACTION or 0.5)")
    parser.add_argument("--duration", type=float, default=None, metavar="SECONDS",
                        help="Target length in seconds: with the derived gap the plan is fitted "
                             "into it; with a fixed gap, later flashes beyond it are dropped "
                             "(default: STIM_DURATION_S or 60)")
    parser.add_argument("--seed", type=int, default=None,
                        help="Plan seed; same seed = same flashes and order, different seed = different plan "
                             "(default: STIM_FMAP_SEED or 7)")
    return parser.parse_args()


def main():
    args = parse_args()
    flash_s = args.flash_duration if args.flash_duration is not None else FLASH_S
    fraction = args.fraction if args.fraction is not None else FLASH_FRACTION
    seed = args.seed if args.seed is not None else SEED
    if flash_s <= 0:
        raise SystemExit("--flash-duration must be positive")

    colors = parse_color_list(COLOR_NAMES)
    plan = build_flash_plan(seed, fraction)

    fit_duration = args.gap is None and not GAP_S_EXPLICIT
    if fit_duration:
        target_s = args.duration if args.duration is not None else TARGET_DURATION_S
        if target_s <= 0:
            raise SystemExit("--duration must be positive")
        gap_s = max(0.0, (target_s - len(plan) * flash_s) / len(plan))
        if len(plan) * flash_s > target_s:
            print(f"Warning: {len(plan)} flashes at {flash_s:g}s each exceed the "
                  f"{target_s:g}s target even with no gap; the video runs long.")
    else:
        gap_s = args.gap if args.gap is not None else GAP_S
        if gap_s < 0:
            raise SystemExit("--gap must be non-negative")

    cycle_s = flash_s + gap_s
    for i, event in enumerate(plan):
        event["color_index"] = i % len(colors)
        event["onset_s"] = round(i * cycle_s, 3)
        event["offset_s"] = round(i * cycle_s + flash_s, 3)
        cx, cy = cell_center(event["col"], event["row"])
        event["x"] = round(cx, 2)
        event["y"] = round(cy, 2)

    planned_duration_s = plan[-1]["offset_s"] if plan else 0.0
    duration_s = planned_duration_s
    if args.duration is not None:
        if args.duration <= 0:
            raise SystemExit("--duration must be positive")
        duration_s = min(duration_s, args.duration)
        plan = [e for e in plan if e["onset_s"] < duration_s]
    if not plan:
        raise SystemExit("No flashes fit in the requested duration")
    duration_s = round(duration_s, 3)

    total_frames = int(FPS * duration_s)

    out_dir = STIM_OUT_DIR / "fieldmap"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_uid = _uuid7_hex()
    out_mp4 = str(out_dir / f"{OUT_PREFIX}_{len(plan)}flashes_{duration_s:g}s_seed{seed}_{out_uid}.mp4")
    out_json = str(out_dir / f"{OUT_PREFIX}_{len(plan)}flashes_{duration_s:g}s_seed{seed}_{out_uid}.json")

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
    blink_period_s = 1.0 / BLINK_HZ if BLINK_HZ > 0 else 0.0

    for frame in range(total_frames):
        t = frame / FPS
        surface.fill(BACKGROUND)

        icx, icy = int(WIDTH / 2), int(HEIGHT / 2)
        pygame.draw.line(surface, (105, 105, 115), (icx - 10, icy), (icx + 10, icy), 2)
        pygame.draw.line(surface, (105, 105, 115), (icx, icy - 10), (icx, icy + 10), 2)

        for pos in grid_positions:
            pygame.draw.circle(surface, GRID_CIRCLE_COLOR,
                               (int(round(pos[0])), int(round(pos[1]))), RADIUS_PX)

        for event in plan:
            if event["onset_s"] <= t < event["offset_s"]:
                if blink_period_s > 0 and (t - event["onset_s"]) % blink_period_s >= blink_period_s / 2:
                    continue
                pygame.draw.circle(surface, colors[event["color_index"]],
                                   (int(round(event["x"])), int(round(event["y"]))), RADIUS_PX)
                break

        proc.stdin.write(pygame.image.tostring(surface, "RGB"))

    proc.stdin.close()
    rc = proc.wait()
    pygame.quit()

    if rc != 0:
        raise RuntimeError(f"ffmpeg exited with code {rc}")

    samples = []
    num_sample_steps = int(round(duration_s / SAMPLE_INTERVAL_S))
    for step in range(num_sample_steps + 1):
        t_sample = round(step * SAMPLE_INTERVAL_S, 3)
        active = next((e for e in plan if e["onset_s"] <= t_sample < e["offset_s"]), None)
        samples.append({
            "time_s": t_sample,
            "frame": min(total_frames - 1, int(round(t_sample * FPS))),
            "col": active["col"] if active else None,
            "row": active["row"] if active else None,
            "x": active["x"] if active else None,
            "y": active["y"] if active else None,
            "event": active["index"] if active else None,
            "color_index": active["color_index"] if active else None,
            "flashing": active is not None,
        })

    json_payload = {
        "video_file": Path(out_mp4).name,
        "width": WIDTH,
        "height": HEIGHT,
        "fps": FPS,
        "duration_s": duration_s,
        "sample_interval_s": SAMPLE_INTERVAL_S,
        "flash_duration_s": flash_s,
        "gap_s": gap_s,
        "gap_fitted_to_duration": fit_duration,
        "blink_hz": BLINK_HZ,
        "flash_fraction": fraction,
        "seed": seed,
        "grid_cols": GRID_COLS,
        "grid_rows": GRID_ROWS,
        "zone_cols": ZONE_COLS,
        "zone_rows": ZONE_ROWS,
        "flash_colors": COLOR_NAMES,
        "circle_radius_px": RADIUS_PX,
        "grid_circle_color": list(GRID_CIRCLE_COLOR),
        "events": plan,
        "samples": samples,
    }
    with open(out_json, "w", encoding="utf-8") as f_json:
        json.dump(json_payload, f_json, indent=2)

    zone_counts = {}
    for event in plan:
        zone_counts[event["zone"]] = zone_counts.get(event["zone"], 0) + 1
    print(f"Wrote video: {out_mp4}")
    print(f"Wrote JSON: {out_json} ({len(plan)} flash events, {len(samples)} time points at {SAMPLE_INTERVAL_S}s)")
    print(f"Flashed {len(plan)} of {GRID_COLS * GRID_ROWS} cells "
          f"({len(plan) / (GRID_COLS * GRID_ROWS):.0%}); one flash every {cycle_s:g}s "
          f"({flash_s:g}s bright + {gap_s:g}s dark), seed {seed} "
          f"({duration_s:g}s total"
          + (", gap fitted to the duration target)" if fit_duration else ")"))
    print("Flashes per screen zone:", ", ".join(f"{z}={n}" for z, n in sorted(zone_counts.items())))


if __name__ == "__main__":
    main()
