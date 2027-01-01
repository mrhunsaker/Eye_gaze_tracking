"""Tests for field_map.py's flash-plan builder (zone-stratified coverage)."""

from collections import Counter

from conftest import load_generator_module

fm = load_generator_module("field_map")

GRID_COLS, GRID_ROWS = 12, 8


def test_plan_deterministic_per_seed():
    assert fm.build_flash_plan(7, 0.5) == fm.build_flash_plan(7, 0.5)
    assert fm.build_flash_plan(7, 0.5) != fm.build_flash_plan(8, 0.5)


def test_plan_flashes_half_the_cells():
    plan = fm.build_flash_plan(7, 0.5)
    total = GRID_COLS * GRID_ROWS
    assert len(plan) == max(1, round(total * 0.5))
    cells = [(p["col"], p["row"]) for p in plan]
    assert len(set(cells)) == len(cells), "no cell may flash twice"


def test_plan_indices_are_sequential():
    plan = fm.build_flash_plan(3, 0.5)
    assert [p["index"] for p in plan] == list(range(len(plan)))


def test_plan_covers_all_nine_zones():
    plan = fm.build_flash_plan(11, 0.5)
    zones = Counter(p["zone"] for p in plan)
    assert len(zones) == 9
    assert all(n >= 2 for n in zones.values()), "every screen zone represented"


def test_zone_share_proportional():
    flash = Counter(p["zone"] for p in fm.build_flash_plan(5, 0.5))
    cells = Counter(p["zone"] for p in fm.build_flash_plan(5, 1.0))
    for zone, n in flash.items():
        share = n / cells[zone]
        assert 0.3 <= share <= 0.75, f"zone {zone} share {share:.2f} off 50%"


def test_fraction_bounds_enforced():
    for bad in (0.0, -0.5, 1.5):
        try:
            fm.build_flash_plan(1, bad)
        except SystemExit:
            pass
        else:
            raise AssertionError(f"expected SystemExit for fraction {bad}")


def test_full_fraction_flashes_everything():
    plan = fm.build_flash_plan(2, 1.0)
    assert len(plan) == GRID_COLS * GRID_ROWS
