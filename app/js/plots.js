const Heatmap = {
  COLS: 48,
  ROWS: 27,
  COLOR_CUTOFF: 0.02,

  newGrid() {
    return new Float32Array(this.COLS * this.ROWS);
  },

  accumulate(grid, samples) {
    for (const s of samples) {
      if (!s.face) continue;
      const c = Math.min(this.COLS - 1, Math.max(0, Math.floor(s.x * this.COLS)));
      const r = Math.min(this.ROWS - 1, Math.max(0, Math.floor(s.y * this.ROWS)));
      grid[r * this.COLS + c] += 1;
    }
    return grid;
  },

  accumulateZones(grid, samples) {
    const colW = this.COLS / 3, rowH = this.ROWS / 3;
    for (const s of samples) {
      if (!s.face) continue;
      const c0 = Math.min(2, Math.max(0, Math.floor(s.x * 3))) * colW;
      const r0 = Math.min(2, Math.max(0, Math.floor(s.y * 3))) * rowH;
      for (let r = r0; r < r0 + rowH; r++) {
        for (let c = c0; c < c0 + colW; c++) {
          grid[r * this.COLS + c] += 1;
        }
      }
    }
    return grid;
  },

  blur(grid, passes = 2) {
    const { COLS, ROWS } = this;
    let g = grid;
    for (let p = 0; p < passes; p++) {
      const out = new Float32Array(g.length);
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          let sum = 0, wsum = 0;
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              const rr = r + dr, cc = c + dc;
              if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS) continue;
              const w = dr === 0 && dc === 0 ? 4 : (dr === 0 || dc === 0 ? 2 : 1);
              sum += g[rr * COLS + cc] * w;
              wsum += w;
            }
          }
          out[r * COLS + c] = sum / wsum;
        }
      }
      g = out;
    }
    return g;
  },

  blurredMax(grid) {
    let max = 0;
    const blurred = this.blur(grid, 2);
    for (const v of blurred) max = Math.max(max, v);
    return max;
  },

  blindSpotRegions(grid, minCells = 4) {
    const { COLS, ROWS } = this;
    const seen = new Uint8Array(COLS * ROWS);
    const regions = [];
    for (let start = 0; start < grid.length; start++) {
      if (grid[start] > 0 || seen[start]) continue;
      const cells = [];
      const stack = [start];
      seen[start] = 1;
      while (stack.length) {
        const cur = stack.pop();
        cells.push(cur);
        const cr = (cur / COLS) | 0, cc = cur % COLS;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (!dr && !dc) continue;
            const rr = cr + dr, cc2 = cc + dc;
            if (rr < 0 || rr >= ROWS || cc2 < 0 || cc2 >= COLS) continue;
            const j = rr * COLS + cc2;
            if (!seen[j] && grid[j] <= 0) {
              seen[j] = 1;
              stack.push(j);
            }
          }
        }
      }
      if (cells.length >= minCells) regions.push(cells);
    }
    return regions;
  },

  summarize(total) {
    const { COLS, ROWS } = this;
    const blurred = this.blur(total, 2);
    let max = 0;
    for (const v of blurred) max = Math.max(max, v);
    let activeCells = 0, sum = 0;
    for (let i = 0; i < total.length; i++) {
      sum += blurred[i];
      if (total[i] > 0) activeCells++;
    }
    const coverage = activeCells / (COLS * ROWS);
    const band = (from, to, axis) => {
      let n = 0;
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const v = axis === "col" ? c : r;
          if (v >= from && v < to) n += blurred[r * COLS + c];
        }
      }
      return sum > 0 ? n / sum : 0;
    };
    const C = COLS, R = ROWS;
    const thirds = {
      left: band(0, C / 3, "col"),
      centerCol: band(C / 3, (2 * C) / 3, "col"),
      right: band((2 * C) / 3, C, "col"),
      top: band(0, R / 3, "row"),
      centerRow: band(R / 3, (2 * R) / 3, "row"),
      bottom: band((2 * R) / 3, R, "row"),
    };
    const gaps = [];
    for (const [name, v] of Object.entries(thirds)) {
      if (v < this.COLOR_CUTOFF) gaps.push(`${name}: ${fmtPct(v)} of gaze`);
    }
    return { coverage, gaps, thirds, emptyCellPct: 1 - coverage, blurred, max, total };
  },

  progressiveGrids(sortedPts, times) {
    const grids = [];
    const grid = this.newGrid();
    let pi = 0;
    for (let k = 0; k < times.length; k++) {
      while (pi < sortedPts.length && sortedPts[pi].t <= times[k]) {
        this.accumulate(grid, [sortedPts[pi]]);
        pi++;
      }
      grids.push(Float32Array.from(grid));
    }
    while (pi < sortedPts.length) {
      this.accumulate(grid, [sortedPts[pi]]);
      pi++;
    }
    if (grids.length) grids[grids.length - 1] = grid;
    return grids;
  },
};

function colormap(t) {
  t = Math.min(1, Math.max(0, t));
  const r = Math.round(255 * Math.min(1, t * 2));
  const g = Math.round(255 * Math.min(1, (1 - t) * 2));
  return `rgba(${r},${g},40,${(0.15 + 0.75 * t).toFixed(3)})`;
}

function paintHeatmap(ctx, grid, W, H, fixedMax) {
  const blurred = Heatmap.blur(grid, 2);
  let max = 0;
  if (Number.isFinite(fixedMax)) {
    max = fixedMax;
  } else {
    for (const v of blurred) max = Math.max(max, v);
  }
  if (max <= 0) return { max: 0 };
  const cellW = W / Heatmap.COLS, cellH = H / Heatmap.ROWS;
  for (let r = 0; r < Heatmap.ROWS; r++) {
    for (let c = 0; c < Heatmap.COLS; c++) {
      const i = r * Heatmap.COLS + c;
      if (grid[i] <= 0) continue;
      const t = blurred[i] / max;
      ctx.fillStyle = colormap(t);
      ctx.fillRect(c * cellW, r * cellH, cellW + 1, cellH + 1);
    }
  }
  return { max };
}

function drawBlindSpotOutlines(ctx, grid, W, H) {
  const regions = Heatmap.blindSpotRegions(grid);
  if (!regions.length) return 0;
  const { COLS, ROWS } = Heatmap;
  const mask = new Uint8Array(COLS * ROWS);
  for (const cells of regions) for (const i of cells) mask[i] = 1;
  const cellW = W / COLS, cellH = H / ROWS;
  ctx.strokeStyle = "#ff2fd6";
  ctx.lineWidth = Math.max(2, Math.round(W / 300));
  ctx.lineJoin = "miter";
  ctx.beginPath();
  for (const cells of regions) {
    for (const i of cells) {
      const r = (i / COLS) | 0, c = i % COLS;
      const x = c * cellW, y = r * cellH;
      if (r === 0 || !mask[i - COLS]) { ctx.moveTo(x, y); ctx.lineTo(x + cellW, y); }
      if (r === ROWS - 1 || !mask[i + COLS]) { ctx.moveTo(x, y + cellH); ctx.lineTo(x + cellW, y + cellH); }
      if (c === 0 || !mask[i - 1]) { ctx.moveTo(x, y); ctx.lineTo(x, y + cellH); }
      if (c === COLS - 1 || !mask[i + 1]) { ctx.moveTo(x + cellW, y); ctx.lineTo(x + cellW, y + cellH); }
    }
  }
  ctx.stroke();
  ctx.fillStyle = "#ff2fd6";
  ctx.font = "bold " + Math.max(11, Math.round(W * 0.024)) + "px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const cells of regions) {
    let sr = 0, sc = 0;
    for (const i of cells) { sr += (i / COLS) | 0; sc += i % COLS; }
    ctx.fillText("blind spot", ((sc / cells.length) + 0.5) * cellW, ((sr / cells.length) + 0.5) * cellH);
  }
  ctx.textAlign = "start";
  ctx.textBaseline = "alphabetic";
  return regions.length;
}

function drawHeatmap(canvas, grids) {
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#0b0f18";
  ctx.fillRect(0, 0, W, H);
  if (!grids.length) return { coverage: 0, gaps: [] };

  const total = new Float32Array(Heatmap.COLS * Heatmap.ROWS);
  for (const g of grids) for (let i = 0; i < total.length; i++) total[i] += g[i];
  const res = Heatmap.summarize(total);
  paintHeatmap(ctx, total, W, H, res.max);
  return res;
}

function fmtPct(v) {
  return (v * 100).toFixed(1) + "%";
}

function drawTimeline(canvas, samples, fixations) {
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.clientWidth || 900;
  const cssH = 280;
  canvas.width = cssW * dpr;
  canvas.height = cssH * dpr;
  canvas.style.height = cssH + "px";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  ctx.fillStyle = "#0b0f18";
  ctx.fillRect(0, 0, cssW, cssH);
  if (!samples.length) return;

  const padL = 34, padR = 10, padT = 14, padH = cssH - padT - 22;
  const t0 = samples[0].t, t1 = samples[samples.length - 1].t || 1;
  const tx = (t) => padL + ((t - t0) / Math.max(1, t1 - t0)) * (cssW - padL - padR);
  const gy = (v) => padT + (1 - v) * padH;

  ctx.strokeStyle = "#2a3550";
  ctx.fillStyle = "#93a0b8";
  ctx.font = "10px sans-serif";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const v = i / 4;
    const y = gy(v);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(cssW - padR, y);
    ctx.stroke();
    ctx.fillText(v.toFixed(2), 4, y + 3);
  }
  const ticks = 6;
  for (let i = 0; i <= ticks; i++) {
    const t = t0 + ((t1 - t0) * i) / ticks;
    const label = window.GazeKit.fmtTime(t - t0);
    ctx.fillText(label, Math.min(cssW - 34, tx(t) - 14), cssH - 6);
  }

  const valid = samples.filter((s) => s.face);
  if (valid.length > 1) {
    const drawLine = (key, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      let pen = false;
      for (const s of valid) {
        const x = tx(s.t), y = gy(s[key]);
        if (!pen) { ctx.moveTo(x, y); pen = true; } else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    drawLine("x", "#4f8cff");
    drawLine("y", "#ffb547");
  }

  if (fixations) {
    ctx.fillStyle = "rgba(55, 201, 139, 0.55)";
    for (const f of fixations) {
      const x = tx((f.t0 + f.t1) / 2);
      const r = Math.min(9, 2 + f.dur / 250);
      ctx.beginPath();
      ctx.arc(x, gy(f.y), r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.font = "11px sans-serif";
  ctx.fillStyle = "#4f8cff";
  ctx.fillText("— gaze X", padL + 4, 10);
  ctx.fillStyle = "#ffb547";
  ctx.fillText("— gaze Y", padL + 74, 10);
  ctx.fillStyle = "#37c98b";
  ctx.fillText("● fixations", padL + 148, 10);
}

function drawStageMap(canvas, samples) {
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  ctx.fillStyle = "#0b0f18";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#2a3550";
  ctx.strokeRect(0.5, 0.5, W - 1, H - 1);
  ctx.fillStyle = "rgba(79, 140, 255, 0.35)";
  for (const s of samples) {
    if (!s.face) continue;
    ctx.fillRect(s.x * W - 1, s.y * H - 1, 2.4, 2.4);
  }
}
