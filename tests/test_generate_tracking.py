"""Tests for the tracking generator's Hamiltonian-cycle path builder."""

from conftest import load_generator_module

gt = load_generator_module("generate_tracking_stimulus")

GRID_COLS, GRID_ROWS = 12, 8
TOTAL = GRID_COLS * GRID_ROWS


def test_path_deterministic_per_seed():
    assert gt.build_path(TOTAL, 7) == gt.build_path(TOTAL, 7)
    assert gt.build_path(TOTAL, 7) != gt.build_path(TOTAL, 8)


def test_path_is_a_hamiltonian_cycle():
    path = gt.build_path(TOTAL, 7)
    assert len(path) == TOTAL + 1
    cells = path[:-1]
    assert len(set(cells)) == TOTAL, "every cell visited exactly once before repeat"
    assert path[-1] == path[0], "path wraps back to the start"
    assert set(cells) == {(c, r) for r in range(GRID_ROWS) for c in range(GRID_COLS)}


def test_hops_are_adjacent():
    path = gt.build_path(TOTAL * 2, 3)
    for (c0, r0), (c1, r1) in zip(path, path[1:]):
        assert max(abs(c1 - c0), abs(r1 - r0)) == 1, "each hop reaches a neighboring cell"


def test_path_extends_beyond_one_lap():
    path = gt.build_path(TOTAL + 5, 4)
    assert len(path) == TOTAL + 6
    assert path[TOTAL] == path[0], "second lap restarts the same cycle"


def test_cell_center_inside_grid():
    x, y = gt.cell_center(0, 0)
    assert x > 0 and y > 0
    x, y = gt.cell_center(GRID_COLS - 1, GRID_ROWS - 1)
    assert x < gt.WIDTH and y < gt.HEIGHT
