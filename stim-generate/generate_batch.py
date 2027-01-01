"""Batch stimulus generation: run all three stim-generate generators for a
range of seeds.

Prompts for seeds (comma-separated, no spaces — e.g. `7,8,9`), then generates,
for every seed:
  - the 12x8 tracking-grid movie  (generate_tracking_stimulus.py --seed N)
  - the 12x8 field-map flash movie (field_map.py --seed N)
  - the five-circle visual-field movie (generate_stimulus.py --seed N)

Each generator writes into its own subfolder of stim-generate/generated_movies/
(stimtrack/, fieldmap/, 5circle/) — the same folder the recorder page's
"Open stimulus videos" button opens. EYEGAZE_STIM_DIR or the CLI flags of the
individual generators still apply; this script only orchestrates runs.

Usage:
  uv run --with pygame generate_batch                  # interactive
  uv run --with pygame generate_batch --seeds 7,8,9    # skip the prompt
  uv run --with pygame generate_batch --seeds 7,8 --duration 10
  uv run --with pygame generate_batch --generators tracking,fieldmap
"""

import argparse
import subprocess
import sys
import time
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent

# script name -> (subfolder, extra CLI args that accept a duration)
GENERATORS = {
    "5circle": ("generate_stimulus.py", "5circle"),
    "tracking": ("generate_tracking_stimulus.py", "stimtrack"),
    "fieldmap": ("field_map.py", "fieldmap"),
}
GENERATOR_ALIASES = {
    "5circle": "5circle", "5c": "5circle", "five": "5circle",
    "tracking": "tracking", "track": "tracking", "stimtrack": "tracking",
    "fieldmap": "fieldmap", "field": "fieldmap", "fm": "fieldmap",
}


def require_generators() -> None:
    missing = [name for name, (script, _) in GENERATORS.items()
               if not (SCRIPT_DIR / script).is_file()]
    if missing:
        raise SystemExit(f"Missing generator scripts next to this file: {', '.join(missing)}")


def parse_seeds(raw: str) -> list[int]:
    seeds = []
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        try:
            seeds.append(int(part))
        except ValueError:
            raise SystemExit(f"Invalid seed {part!r}: seeds must be integers, "
                             "comma-separated with no spaces (e.g. 7,8,9)")
    if not seeds:
        raise SystemExit("No seeds given: enter at least one integer seed (e.g. 7,8,9)")
    return seeds


def prompt_seeds() -> list[int]:
    try:
        raw = input("Seeds to generate (comma-separated, no spaces, e.g. 7,8,9): ")
    except (EOFError, KeyboardInterrupt):
        raise SystemExit("\nCancelled — no seeds given.")
    return parse_seeds(raw)


def parse_generator_choice(raw: str) -> list[str]:
    chosen = []
    for part in raw.split(","):
        key = GENERATOR_ALIASES.get(part.strip().lower())
        if not key:
            raise SystemExit(f"Unknown generator {part.strip()!r} "
                             f"(choose from: {', '.join(GENERATORS)})")
        if key not in chosen:
            chosen.append(key)
    return chosen or list(GENERATORS)


def prompt_generators() -> list[str]:
    try:
        raw = input(f"Generators [{', '.join(GENERATORS)}] (Enter = all): ").strip()
    except (EOFError, KeyboardInterrupt):
        raise SystemExit("\nCancelled.")
    return parse_generator_choice(raw)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Generate stimulus videos with all three stim-generate "
                    "generators for a range of seeds. Prompts for seeds "
                    "(comma-separated, no spaces) unless --seeds is given."
    )
    parser.add_argument("--seeds", default=None, metavar="7,8,9",
                        help="Seeds to run, comma-separated, no spaces "
                             "(skips the interactive prompt)")
    parser.add_argument("--generators", default=None, metavar="5circle,tracking,fieldmap",
                        help="Subset of generators to run (default: all three)")
    parser.add_argument("--duration", type=float, default=None, metavar="SECONDS",
                        help="Video length in seconds passed to every generator "
                             "(default: each generator's own default)")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    require_generators()

    seeds = parse_seeds(args.seeds) if args.seeds is not None else prompt_seeds()
    if args.generators is not None:
        generators = parse_generator_choice(args.generators)
    elif sys.stdin.isatty():
        generators = prompt_generators()
    else:
        generators = list(GENERATORS)

    runs = [(seed, key) for seed in seeds for key in generators]
    print(f"\nGenerating {len(runs)} video set(s): "
          f"seeds {','.join(str(s) for s in seeds)} x "
          f"{', '.join(generators)}" + (f", {args.duration:g}s each" if args.duration else "")
          + f"\nOutput: {(SCRIPT_DIR / 'generated_movies').resolve()}\n")

    failed = []
    started = time.time()
    for i, (seed, key) in enumerate(runs, 1):
        script, subfolder = GENERATORS[key]
        cmd = [sys.executable, str(SCRIPT_DIR / script), "--seed", str(seed)]
        if args.duration is not None:
            cmd += ["--duration", str(args.duration)]
        print(f"[{i}/{len(runs)}] {key} seed {seed} -> generated_movies/{subfolder}/")
        result = subprocess.run(cmd, cwd=str(SCRIPT_DIR))
        if result.returncode != 0:
            print(f"  FAILED (exit code {result.returncode})")
            failed.append((key, seed))
        else:
            print("  done")

    elapsed = time.time() - started
    print(f"\nFinished {len(runs) - len(failed)}/{len(runs)} run(s) in {elapsed:.0f}s.")
    if failed:
        print("Failed runs (rerun these):",
              ", ".join(f"{key} seed {seed}" for key, seed in failed))
        sys.exit(1)


if __name__ == "__main__":
    main()
