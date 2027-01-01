(window => {
  "use strict";

  const clamp01 = (v) => Math.min(1, Math.max(0, v));

  function median(values) {
    if (!values.length) return 0;
    const s = [...values].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  function solveLinearSystem(A, b) {
    const d = A.length;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < d; c++) {
      let p = c;
      for (let r = c + 1; r < d; r++) {
        if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      }
      if (Math.abs(M[p][c]) < 1e-10) return null;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < d; r++) {
        if (r === c) continue;
        const f = M[r][c] / M[c][c];
        for (let k = c; k <= d; k++) M[r][k] -= f * M[c][k];
      }
    }
    return M.map((row, i) => row[d] / M[i][i]);
  }

  function fitAffine(points) {
    if (!points || points.length < 7) return null;
    const d = 7;
    const X = points.map((p) => [1, p.exR, p.eyR, p.exL, p.eyL, p.yaw, p.pitch]);
    const XtX = Array.from({ length: d }, () => new Array(d).fill(0));
    const tx = new Array(d).fill(0);
    const ty = new Array(d).fill(0);
    for (let i = 0; i < X.length; i++) {
      const row = X[i];
      for (let a = 0; a < d; a++) {
        for (let b = 0; b < d; b++) XtX[a][b] += row[a] * row[b];
        tx[a] += row[a] * points[i].x;
        ty[a] += row[a] * points[i].y;
      }
    }
    const cx = solveLinearSystem(XtX, tx);
    const cy = solveLinearSystem(XtX, ty);
    if (!cx || !cy) return null;
    let resid = 0;
    for (let i = 0; i < X.length; i++) {
      let px = 0, py = 0;
      for (let a = 0; a < d; a++) { px += cx[a] * X[i][a]; py += cy[a] * X[i][a]; }
      resid += Math.hypot(px - points[i].x, py - points[i].y);
    }
    resid /= X.length;
    return {
      cx, cy, residual: resid, n: points.length,
      toScreen(f) {
        if (!f) return null;
        const r = [1, f.exR, f.eyR, f.exL, f.eyL, f.yaw, f.pitch];
        let x = 0, y = 0;
        for (let a = 0; a < d; a++) { x += cx[a] * r[a]; y += cy[a] * r[a]; }
        return { x: clamp01(x), y: clamp01(y) };
      },
    };
  }

  function fallbackToScreen(f) {
    if (!f) return null;
    const ex = (f.exR + f.exL) / 2;
    const ey = (f.eyR + f.eyL) / 2;
    return { x: clamp01(0.5 + ex * 1.5), y: clamp01(0.5 + ey * 1.5) };
  }

  window.GazeMath = { clamp01, median, solveLinearSystem, fitAffine, fallbackToScreen };
})(typeof window !== "undefined" ? window : globalThis);
