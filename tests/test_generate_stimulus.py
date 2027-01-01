"""Tests for the five-circle generator's trajectory and coverage math.

Loads stim-generate/generate_stimulus.py as a module (it needs pygame and an
ffmpeg binary on PATH; conftest bootstraps both).
"""

import math

import pytest

from conftest import load_generator_module

gs = load_generator_module("generate_stimulus")


def test_jitter_deterministic():
    assert gs.jittered_circles(7) == gs.jittered_circles(7)
    assert gs.jittered_circles(7) != gs.jittered_circles(8)


def test_jitter_preserves_identity_and_mode():
    for j, base in zip(gs.jittered_circles(3), gs.CIRCLES):
        assert j[:3] == base[:3] and j[4] == base[4]
        assert base[3] <= j[3] <= base[3] + 2 * 3.14159265


def test_circle_position_deterministic_and_inside():
    for mode in ("perimeter_cw", "corners_and_edges", "extremes_sweep",
                 "perimeter_ccw", "lissajous_borders"):
        for t in (0.0, 3.7, 29.5, 60.0):
            pos = gs.circle_position(2, mode, 1.3, t)
            assert pos == gs.circle_position(2, mode, 1.3, t)
            x, y = pos
            assert gs.MIN_X - 1e-6 <= x <= gs.MAX_X + 1e-6
            assert gs.MIN_Y - 1e-6 <= y <= gs.MAX_Y + 1e-6


def test_coverage_seed0_full_grid_at_60s():
    under = gs.coverage_under_visited(gs.CIRCLES, 60.0, gs.FPS)
    cells = {(u["row"], u["col"]) for u in under}
    assert len(cells) <= 2, "default arrangement should near-fully cover the grid"


def test_seed_walk_substitutes_bad_seed():
    circles, effective = gs.pick_seed_arrangement(1, 60.0, 60)
    assert effective >= 1
    assert gs.coverage_under_visited(circles, 60.0, gs.FPS) == []


def test_seed_walk_keeps_seed_when_nothing_passes(capsys):
    circles, effective = gs.pick_seed_arrangement(2, 2.0, 60)
    assert effective == 2
    assert circles == gs.jittered_circles(2)
    assert "Warning" in capsys.readouterr().out


def test_seed_walk_passes_good_seed_untouched(capsys):
    circles, effective = gs.pick_seed_arrangement(2, 60.0, 60)
    assert effective == 2
    assert circles == gs.jittered_circles(2)
    assert "Note" not in capsys.readouterr().out


def test_default_circles_shape():
    assert 1 <= len(gs.CIRCLES) <= 8
    for name, color, radius, phase, mode in gs.CIRCLES:
        assert isinstance(name, str) and name
        assert len(color) == 3
        assert radius > 0
        assert 0 <= phase < 2 * math.pi
        assert mode in ("perimeter_cw", "corners_and_edges", "extremes_sweep",
                        "perimeter_ccw", "lissajous_borders")


def test_render_smoke(tmp_path, monkeypatch):
    """Full render at tiny resolution; skipped when ffmpeg is unavailable."""
    pytest.importorskip("pygame")
    import shutil
    if not shutil.which("ffmpeg"):
        pytest.skip("ffmpeg not available")
    monkeypatch.setenv("EYEGAZE_STIM_DIR", str(tmp_path))
    monkeypatch.setattr(gs, "STIM_OUT_DIR", tmp_path)
    monkeypatch.setattr(gs, "WIDTH", 160)
    monkeypatch.setattr(gs, "HEIGHT", 90)
    monkeypatch.setattr(gs, "TOTAL_FRAMES", 12)
    monkeypatch.setattr(gs, "DURATION_S", 0.2)
    monkeypatch.setattr(gs, "SAMPLE_INTERVAL_S", 0.1)
    monkeypatch.chdir(tmp_path)
    argv = ["generate_stimulus.py", "--seed", "0"]
    monkeypatch.setattr("sys.argv", argv)
    gs.main()
    out = list(tmp_path.rglob("*.mp4"))
    assert len(out) == 1
    js = list(tmp_path.rglob("*.json"))
    assert len(js) == 1
    import json
    payload = json.loads(js[0].read_text())
    assert payload["seed"] == 0
    assert payload["effective_seed"] == 0
    assert len(payload["samples"]) == 3
