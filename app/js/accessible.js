const Accessible = {
  MAIDR_CDN: "https://cdn.jsdelivr.net/npm/maidr@5.0.0/dist/maidr.js",

  maidrHeat({ id, layerId, title, subtitle, xLabels, yLabels, points, fillLabel }) {
    const layer = {
      id: layerId,
      type: "heat",
      title,
      axes: {
        x: { label: "Horizontal screen position (left to right)" },
        y: { label: "Vertical screen position (top to bottom)" },
      },
      data: { points, x: xLabels, y: yLabels },
    };
    if (fillLabel) layer.axes.z = { label: fillLabel };
    return {
      id,
      title,
      subtitle: subtitle || "",
      live: true,
      subplots: [[{ id, layers: [layer] }]],
    };
  },

  register(schema) {
    window.maidr = schema;
    if (window.maidrLive && typeof window.maidrLive.setData === "function") {
      try { window.maidrLive.setData(schema); return true; } catch (e) { /* kept in window.maidr */ }
    }
    return false;
  },

  placeholder(schema) {
    window.maidr = schema;
  },

  pct(v, digits = 0) {
    return (v * 100).toFixed(digits) + "%";
  },

  regionName(c, r, cols, rows) {
    const colLeft = c < cols / 3, colRight = c >= (2 * cols) / 3;
    const rowTop = r < rows / 3, rowBottom = r >= (2 * rows) / 3;
    const colBand = colLeft ? "left" : colRight ? "right" : "center";
    const rowBand = rowTop ? "top" : rowBottom ? "bottom" : "middle";
    const exactSideC = c === 0 || c === cols - 1;
    const exactSideR = r === 0 || r === rows - 1;
    if (exactSideC && exactSideR) {
      return `${rowTop ? "upper" : "lower"}-${colBand} corner`;
    }
    if (colBand === "center" && rowBand === "middle") return "center";
    if (colBand === "center") return `${rowBand} center`;
    if (rowBand === "middle") return `${colBand} edge`;
    return `${rowBand} ${colBand}`;
  },

  bandBounds(i, n, axis) {
    const lo = (i / n) * 100, hi = ((i + 1) / n) * 100;
    const f = (v) => Math.round(v);
    return `${f(lo)}\u2013${f(hi)}% ${axis}`;
  },

  gridLabels(cols, rows) {
    const xLabels = [], yLabels = [];
    for (let c = 0; c < cols; c++) xLabels.push(this.bandBounds(c, cols, "from left"));
    for (let r = 0; r < rows; r++) yLabels.push(this.bandBounds(r, rows, "from top"));
    return { xLabels, yLabels };
  },

  describeCoverageGrid(counts, cols, rows, opts = {}) {
    const cutoff = opts.cutoff || 0;
    const density = opts.valueKind === "density";
    const total = [];
    let sum = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { total.push(counts[r][c]); sum += counts[r][c]; }
    const cells = cols * rows;
    const empty = [];
    let maxV = -1, maxC = 0, maxR = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (counts[r][c] <= cutoff) empty.push({ c, r });
        if (counts[r][c] > maxV) { maxV = counts[r][c]; maxC = c; maxR = r; }
      }
    }
    const parts = [];
    const who = opts.nSessions === 1 ? "1 session" : `${opts.nSessions} sessions`;
    if (!sum) {
      return `No valid gaze samples were available, so no coverage can be described (${who}). Check that analysis produced valid samples before interpreting the plots.`;
    }
    const emptyDesc = density
      ? `show no color (below the heat map's 2% display cutoff)`
      : `received no gaze at all`;
    parts.push(`Across ${who}, gaze landed in ${cells - empty.length} of ${cells} screen regions (${this.pct((cells - empty.length) / cells)}); ${empty.length} region${empty.length === 1 ? "" : "s"} ${emptyDesc}.`);
    if (empty.length) {
      const names = empty
        .slice(0, 12)
        .map((e) => `${this.regionName(e.c, e.r, cols, rows)} (x ${this.bandBounds(e.c, cols, "from left")}, y ${this.bandBounds(e.r, rows, "from top")})`);
      const more = empty.length > 12 ? ` — and ${empty.length - 12} more` : "";
      parts.push(`${density ? "Colorless regions" : "Regions with no gaze"}: ${names.join("; ")}${more}.`);
      const colClusters = {}, rowClusters = {};
      for (const e of empty) {
        const cb = e.c < cols / 3 ? "left" : e.c >= (2 * cols) / 3 ? "right" : "center";
        const rb = e.r < rows / 3 ? "top" : e.r >= (2 * rows) / 3 ? "bottom" : "middle";
        colClusters[cb] = (colClusters[cb] || 0) + 1;
        rowClusters[rb] = (rowClusters[rb] || 0) + 1;
      }
      for (const [label, groups] of [["column", colClusters], ["row", rowClusters]]) {
        const best = Object.entries(groups).sort((a, b) => b[1] - a[1])[0];
        if (best && best[1] >= 3 && best[1] > empty.length / 2) {
          parts.push(`The empty regions cluster mainly along the ${best[0]} ${label} (${best[1]} of ${empty.length}).`);
        }
      }
    } else {
      parts.push(density
        ? "Every screen region shows at least some color, so no field gap is suggested by this grid."
        : "Every screen region received at least some gaze, so no field gap is suggested by this grid.");
    }
    parts.push(density
      ? `The most-looked region was ${this.regionName(maxC, maxR, cols, rows)} (relative gaze density ${this.pct(maxV, 1)} of the session peak).`
      : `The most-looked region was ${this.regionName(maxC, maxR, cols, rows)} (${this.pct(maxV / sum, 1)} of all valid gaze samples).`);
    if (opts.stimulusNote) parts.push(opts.stimulusNote);
    if (opts.caveat !== false) {
      parts.push("Interpret with care: a region only counts as a candidate blind spot if the stimulus actually visited it and the gaze pipeline had valid samples there. Confirm the valid-sample percentage before drawing conclusions.");
    }
    return parts.join(" ");
  },

  describeHeatmap({ nSessions, coverage, thirds, gaps, emptyCellPct, engineNote }) {
    const parts = [];
    const who = nSessions === 1 ? "1 analyzed session" : `${nSessions} analyzed sessions`;
    parts.push(`Across ${who}, gaze shows color within ${this.pct(coverage)} of the fine screen grid (the heat map's 2% color cutoff); ${this.pct(emptyCellPct)} of cells show no color (never or negligibly fixated).`);
    if (thirds) {
      parts.push(`Gaze was distributed horizontally as left ${this.pct(thirds.left)}, center ${this.pct(thirds.centerCol)}, right ${this.pct(thirds.right)} of gaze density, and vertically as top ${this.pct(thirds.top)}, center ${this.pct(thirds.centerRow)}, bottom ${this.pct(thirds.bottom)}.`);
    }
    if (gaps && gaps.length) {
      parts.push(`Screen thirds receiving under 2% of gaze density — candidate field gaps: ${gaps.join("; ")}.`);
    } else {
      parts.push("No screen third received under 2% of gaze density, so no coarse field gap is suggested.");
    }
    if (engineNote) parts.push(engineNote);
    parts.push("Use the maidr controls on the heat map (arrow keys, B for braille, S for sonification) to explore region-by-region relative gaze density.");
    return parts.join(" ");
  },
};

if (typeof window !== "undefined") window.Accessible = Accessible;
