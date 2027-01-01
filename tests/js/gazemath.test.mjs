import { test } from "node:test";
import assert from "node:assert/strict";

await import("../../app/js/gazemath.js");
const G = globalThis.GazeMath;

test("clamp01 clamps to [0, 1]", () => {
  assert.equal(G.clamp01(1.5), 1);
  assert.equal(G.clamp01(-0.2), 0);
  assert.equal(G.clamp01(0.42), 0.42);
});

test("median handles odd/even/empty", () => {
  assert.equal(G.median([3, 1, 2]), 2);
  assert.equal(G.median([4, 1, 2, 3]), 2.5);
  assert.equal(G.median([]), 0);
  assert.equal(G.median([5]), 5);
});

test("solveLinearSystem solves exact systems", () => {
  assert.deepEqual(G.solveLinearSystem([[2, 0], [0, 3]], [4, 9]), [2, 3]);
  const x = G.solveLinearSystem([[1, 1], [1, -1]], [5, 1]);
  assert.ok(Math.abs(x[0] - 3) < 1e-9 && Math.abs(x[1] - 2) < 1e-9);
});

test("solveLinearSystem returns null for singular systems", () => {
  assert.equal(G.solveLinearSystem([[1, 2], [2, 4]], [1, 2]), null);
});

function makeCalibrationPoints() {
  const pts = [];
  for (let i = 0; i < 9; i++) {
    const f = {
      exR: Math.sin(i * 1.1) + 0.1 * i,
      eyR: Math.cos(i * 0.7) - 0.05 * i,
      exL: Math.cos(i * 1.3),
      eyL: Math.sin(i * 0.5) * 0.5,
      yaw: Math.sin(i * 2.1),
      pitch: Math.cos(i * 1.7),
    };
    pts.push({ ...f, x: 0.5 + 0.12 * f.exR + 0.08 * f.yaw, y: 0.5 + 0.1 * f.eyR - 0.06 * f.pitch });
  }
  return pts;
}

test("fitAffine recovers a linear mapping with near-zero residual", () => {
  const fit = G.fitAffine(makeCalibrationPoints());
  assert.ok(fit, "fit succeeds for 9 well-spread points");
  assert.ok(fit.residual < 1e-9, `residual ${fit.residual} should be ~0`);
  const pts = makeCalibrationPoints();
  for (const p of pts) {
    const s = fit.toScreen(p);
    assert.ok(Math.abs(s.x - p.x) < 1e-6 && Math.abs(s.y - p.y) < 1e-6);
  }
});

test("fitAffine toScreen clamps to the screen", () => {
  const fit = G.fitAffine(makeCalibrationPoints());
  const s = fit.toScreen({ exR: 100, eyR: -100, exL: 0, eyL: 0, yaw: 100, pitch: -100 });
  assert.ok(s.x >= 0 && s.x <= 1 && s.y >= 0 && s.y <= 1);
});

test("fitAffine rejects too few or rank-deficient points", () => {
  const pts = makeCalibrationPoints();
  assert.equal(G.fitAffine(pts.slice(0, 5)), null);
  const degenerate = pts.map((p) => ({ ...p, exL: p.exR, eyL: p.eyR, yaw: p.exR, pitch: p.eyR }));
  assert.equal(G.fitAffine(degenerate), null);
  assert.equal(G.fitAffine(null), null);
});

test("fallbackToScreen is a coarse monotone map clamped to the screen", () => {
  const mid = G.fallbackToScreen({ exR: 0, eyR: 0, exL: 0, eyL: 0 });
  assert.deepEqual(mid, { x: 0.5, y: 0.5 });
  const right = G.fallbackToScreen({ exR: 1, eyR: 0, exL: 1, eyL: 0 });
  assert.ok(right.x > 0.5 && right.x <= 1);
  const clamped = G.fallbackToScreen({ exR: 10, eyR: 0, exL: 10, eyL: 0 });
  assert.equal(clamped.x, 1);
  assert.equal(G.fallbackToScreen(null), null);
});
