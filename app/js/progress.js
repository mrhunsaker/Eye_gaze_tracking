window.Students = (function () {
  "use strict";

  const COLS = 12, ROWS = 8;

  function studentOf(sessionName) {
    return String(sessionName || "").replace(/_\d{20,}$/, "") || String(sessionName || "");
  }

  function sessionDate(sessionName) {
    const m = String(sessionName || "").match(/_(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\d{0,6}$/);
    if (!m) return "";
    return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]} UTC`;
  }

  async function fetchJson(sessionName, fileName) {
    try {
      const res = await fetch("/session-file?session=" + encodeURIComponent(sessionName)
        + "&name=" + encodeURIComponent(fileName), { cache: "no-store" });
      if (!res.ok) return null;
      return await res.json();
    } catch (e) {
      return null;
    }
  }

  async function fetchCsv(sessionName, fileName) {
    try {
      const res = await fetch("/session-file?session=" + encodeURIComponent(sessionName)
        + "&name=" + encodeURIComponent(fileName), { cache: "no-store" });
      if (!res.ok) return null;
      const text = await res.text();
      const lines = text.trim().split(/\r?\n/);
      if (lines.length < 2) return [];
      const header = lines[0].split(",");
      const idx = (name) => header.indexOf(name);
      const ix = idx("x"), iy = idx("y"), iface = idx("face");
      if (ix === -1 || iy === -1) return null;
      const rows = [];
      for (let i = 1; i < lines.length; i++) {
        const parts = lines[i].split(",");
        const x = parseFloat(parts[ix]), y = parseFloat(parts[iy]);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        rows.push({
          t: parseFloat(parts[idx("t")]) || 0,
          x, y,
          face: iface === -1 ? 1 : (parseInt(parts[iface], 10) ? 1 : 0),
        });
      }
      return rows;
    } catch (e) {
      return null;
    }
  }

  function consensusGrid(samples) {
    const grid = new Array(COLS * ROWS).fill(0);
    for (const s of samples) {
      if (!s.face) continue;
      const c = Math.min(COLS - 1, Math.max(0, Math.floor(s.x * COLS)));
      const r = Math.min(ROWS - 1, Math.max(0, Math.floor(s.y * ROWS)));
      grid[r * COLS + c] += 1;
    }
    return grid;
  }

  // Same rule as the analyze page's blind-spot detection: connected regions
  // (8-neighborhood) of empty 12x8 cells covering at least 3 cells.
  function blindSpotRegions12x8(grid, minCells = 3) {
    const empty = (i) => grid[i] <= 0;
    const seen = new Uint8Array(grid.length);
    const regions = [];
    for (let start = 0; start < grid.length; start++) {
      if (!empty(start) || seen[start]) continue;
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
            if (!seen[j] && empty(j)) {
              seen[j] = 1;
              stack.push(j);
            }
          }
        }
      }
      if (cells.length >= minCells) regions.push(cells);
    }
    return regions;
  }

  function regionLabels(cells) {
    const marks = cells.map((i) => {
      const r = (i / COLS) | 0, c = i % COLS;
      const v = r < ROWS / 3 ? "top" : r < (2 * ROWS) / 3 ? "mid" : "bottom";
      const h = c < COLS / 3 ? "left" : c < (2 * COLS) / 3 ? "center" : "right";
      return v + " " + h;
    });
    return [...new Set(marks)];
  }

  function coveragePct(grid) {
    return Math.round(100 * grid.filter((v) => v > 0).length / (COLS * ROWS));
  }

  function drawTrend(canvas, points, { max = 100, unit = "%", label = "" } = {}) {
    const ctx = canvas.getContext("2d");
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "#ddd";
    ctx.beginPath();
    for (let g = 0; g <= 4; g++) {
      const y = (H - 24) * g / 4 + 12;
      ctx.moveTo(34, y); ctx.lineTo(W - 8, y);
    }
    ctx.stroke();
    ctx.fillStyle = "#555";
    ctx.font = "11px sans-serif";
    for (let g = 0; g <= 4; g++) {
      const v = Math.round(max * (4 - g) / 4);
      ctx.fillText(String(v) + unit, 2, (H - 24) * g / 4 + 16);
    }
    if (!points.length) {
      ctx.fillText("no data", 60, H / 2);
      return;
    }
    const px = (i) => 44 + (W - 60) * (points.length === 1 ? 0.5 : i / (points.length - 1));
    const py = (v) => 12 + (H - 24) * (1 - Math.min(max, Math.max(0, v)) / max);
    ctx.strokeStyle = "#1c64d8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    points.forEach((p, i) => {
      const y = py(typeof p === "object" ? p.v : p);
      if (i === 0) ctx.moveTo(px(i), y); else ctx.lineTo(px(i), y);
    });
    ctx.stroke();
    ctx.fillStyle = "#1c64d8";
    points.forEach((p, i) => {
      ctx.beginPath();
      ctx.arc(px(i), py(typeof p === "object" ? p.v : p), 3, 0, Math.PI * 2);
      ctx.fill();
    });
    if (label) ctx.fillStyle = "#333", ctx.fillText(label, 44, H - 2);
    if (points.length > 1 && typeof points[0] === "object" && points[0].label) {
      ctx.fillStyle = "#777";
      ctx.fillText(points[0].label, 44, 10);
      const last = points[points.length - 1].label || "";
      if (last) {
        const w = ctx.measureText(last).width;
        ctx.fillText(last, W - 10 - w, 10);
      }
    }
  }

  return {
    COLS, ROWS,
    studentOf, sessionDate,
    fetchJson, fetchCsv,
    consensusGrid, blindSpotRegions12x8, regionLabels, coveragePct,
    drawTrend,
  };
})();
