import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const appJs = join(here, "..", "..", "app", "js");

function loadScript(file, expose) {
  const src = readFileSync(join(appJs, file), "utf8");
  const context = { console, Math, Float32Array, Array, Object, Set, Map, isNaN, isFinite, parseInt, parseFloat };
  vm.createContext(context);
  vm.runInContext(src + `\n;globalThis.__exported = ${expose};`, context);
  return context.__exported;
}

const Heatmap = loadScript("plots.js", "typeof Heatmap !== 'undefined' ? Heatmap : undefined");
const Refine = loadScript("refine.js", "typeof Refine !== 'undefined' ? Refine : undefined");

test("Heatmap constants match the 12x8 region grid", () => {
  assert.equal(Heatmap.BLOCK_COLS, 12);
  assert.equal(Heatmap.BLOCK_ROWS, 8);
  assert.equal(Heatmap.BLOCK_COLS * Heatmap.BLOCK_ROWS, 96);
});

const FINE = 48 * 27;

test("blindSpotRegions finds connected empty regions >= 3 blocks", () => {
  const grid = new Array(FINE).fill(0).map((_, i) => (i % 3 === 0 ? 1 : 0));
  const regions = Heatmap.blindSpotRegions(grid, 3);
  assert.ok(Array.isArray(regions));
  for (const cells of regions) {
    assert.ok(cells.length >= 3, "regions smaller than 3 blocks are not blind spots");
    for (const i of cells) assert.equal(grid[i], 0, "blind-spot cells must be empty");
  }
});

test("blindSpotRegions on a full grid finds nothing", () => {
  const grid = new Array(FINE).fill(1);
  assert.equal(Heatmap.blindSpotRegions(grid, 3).length, 0);
});

test("blindSpotRegions on an empty grid finds one whole-screen region", () => {
  const grid = new Array(FINE).fill(0);
  const regions = Heatmap.blindSpotRegions(grid, 3);
  assert.equal(regions.length, 1);
  assert.equal(regions[0].length, 96);
});

test("Refine.gridGaps reports empty 12x8 cells and visit counts", () => {
  const samples = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 12; c++) {
      if (c === 11 && r === 7) continue;
      samples.push({ x: (c + 0.5) / 12, y: (r + 0.5) / 8, face: 1 });
    }
  }
  const result = Refine.gridGaps(samples, 12, 8);
  assert.equal(result.totalPoints, samples.length);
  assert.equal(result.gaps.length, 1);
  assert.equal(result.gaps[0].col, 11);
  assert.equal(result.gaps[0].row, 7);
  assert.equal(result.counts.length, 8);
  assert.equal(result.counts[0].length, 12);
});
