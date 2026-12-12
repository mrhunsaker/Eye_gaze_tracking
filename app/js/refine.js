const Refine = {
  REFINE_PROMPT: `This is a frame from a webcam recording of a student watching a video on a screen in front of them.
Estimate where on that screen the student is looking, using the pupil positions relative to the eye corners and eyelids, and the nose/head orientation.
If the head is turned, judge gaze from the eyes' position in the head first, then refine with head yaw/pitch.
Answer with ONLY a JSON object:
{"face_detected": true, "eyes_closed": false, "looking_at_screen": true, "gaze_x": 0.5, "gaze_y": 0.5, "confidence": 0.5, "quality": "good"}
- "gaze_x"/"gaze_y": estimated point of regard on the screen in front of them, normalized 0 (left/top) to 1 (right/bottom); null if looking away or eyes are closed.
- "confidence": 0 to 1, your certainty in the gaze estimate.
- "quality": "good" if the face is large, sharp and well lit; "degraded" if small, blurred, or extreme head pose; "unusable" if no usable face.`,

  parseEstimate(j) {
    if (!j || typeof j !== "object") return null;
    const face = j.face_detected !== false;
    const eyesClosed = !!j.eyes_closed;
    const conf = Math.max(0, Math.min(1, Number(j.confidence) || 0));
    const quality = ["good", "degraded", "unusable"].indexOf(j.quality) !== -1 ? j.quality : "degraded";
    let attention = !face ? "no_face" : eyesClosed ? "eyes_closed" : j.looking_at_screen ? "on_screen" : "away";
    const rawX = j.gaze_x;
    const rawY = j.gaze_y;
    let x = Number(rawX);
    let y = Number(rawY);
    const coordsValid =
      rawX != null && rawY != null && String(rawX).trim() !== "" && String(rawY).trim() !== "" &&
      Number.isFinite(x) && Number.isFinite(y);
    if (attention === "on_screen" && !coordsValid) {
      attention = "away";
    }
    if (attention !== "on_screen") {
      return { attention, x: null, y: null, confidence: conf, quality };
    }
    return {
      attention,
      x: Math.max(0, Math.min(1, x)),
      y: Math.max(0, Math.min(1, y)),
      confidence: conf,
      quality,
    };
  },

  landmarkAt(gaze, tMs, windowMs) {
    let lo = 0;
    let hi = gaze.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (gaze[mid].t < tMs) lo = mid + 1;
      else hi = mid;
    }
    const xs = [];
    const ys = [];
    for (let i = lo; i < gaze.length && gaze[i].t <= tMs + windowMs; i++) {
      if (gaze[i].t >= tMs - windowMs && gaze[i].face) {
        xs.push(gaze[i].x);
        ys.push(gaze[i].y);
      }
    }
    for (let i = lo - 1; i >= 0 && gaze[i].t >= tMs - windowMs; i--) {
      if (gaze[i].face) {
        xs.push(gaze[i].x);
        ys.push(gaze[i].y);
      }
    }
    if (!xs.length) return null;
    const med = (arr) => arr.slice().sort((a, b) => a - b)[Math.floor(arr.length / 2)];
    return { x: med(xs), y: med(ys), n: xs.length };
  },

  offsetAt(anchors, tMs, smoothMs) {
    let sw = 0;
    let sx = 0;
    let sy = 0;
    for (const a of anchors) {
      if (a.conf <= 0) continue;
      const dt = Math.abs(a.t - tMs);
      if (dt > smoothMs) continue;
      const w = a.conf * (1 - dt / smoothMs);
      sx += a.ox * w;
      sy += a.oy * w;
      sw += w;
    }
    if (sw <= 0) return { ox: 0, oy: 0, w: 0 };
    return { ox: sx / sw, oy: sy / sw, w: Math.min(1, sw / 0.5) };
  },

  buildConsensus(gazeSamples, estimates, opts = {}) {
    const agreeMax = opts.agreeMax != null ? opts.agreeMax : 0.12;
    const vlmMinConf = opts.vlmMinConfidence != null ? opts.vlmMinConfidence : 0.5;
    const windowMs = opts.windowMs != null ? opts.windowMs : 300;
    const smoothMs = opts.smoothMs != null ? opts.smoothMs : 1200;
    const fillMs = opts.fillMs != null ? opts.fillMs : 600;

    const gaze = gazeSamples.slice().sort((a, b) => a.t - b.t);
    const usable = estimates.filter(
      (e) => e && e.attention === "on_screen" && e.x != null && e.y != null && e.quality !== "unusable" && e.confidence >= vlmMinConf
    );

    const anchors = [];
    let agreeCount = 0;
    let disagreeCount = 0;
    for (const e of usable) {
      const near = this.landmarkAt(gaze, e.t, windowMs);
      if (!near) {
        anchors.push({ t: e.t, ox: 0, oy: 0, conf: 0, agree: true, estimate: e });
        continue;
      }
      const dist = Math.hypot(e.x - near.x, e.y - near.y);
      const agree = dist <= agreeMax;
      if (agree) agreeCount++;
      else disagreeCount++;
      anchors.push({ t: e.t, ox: e.x - near.x, oy: e.y - near.y, conf: e.confidence, agree, dist, estimate: e });
    }

    const out = [];
    let nCorrected = 0;
    let nVlm = 0;
    let nAway = 0;
    let corrSum = 0;
    let corrMax = 0;
    let ui = 0;
    for (const g of gaze) {
      const row = {
        t: g.t,
        x0: g.x,
        y0: g.y,
        x: g.x,
        y: g.y,
        face: g.face,
        source: g.face ? "landmark" : "dropped",
        confidence: null,
      };
      if (!g.face) {
        while (ui < usable.length && usable[ui].t < g.t) ui++;
        const after = ui < usable.length && usable[ui].t - g.t <= fillMs ? usable[ui] : null;
        const before = ui > 0 && g.t - usable[ui - 1].t <= fillMs ? usable[ui - 1] : null;
        if (before && after) {
          const f = (g.t - before.t) / Math.max(1, after.t - before.t);
          row.x = before.x + (after.x - before.x) * f;
          row.y = before.y + (after.y - before.y) * f;
          row.face = true;
          row.source = "vlm";
          row.confidence = Math.min(before.confidence, after.confidence);
          nVlm++;
        } else if (after) {
          row.x = after.x;
          row.y = after.y;
          row.face = true;
          row.source = "vlm";
          row.confidence = after.confidence;
          nVlm++;
        } else {
          nAway++;
        }
        out.push(row);
        continue;
      }
      const { ox, oy, w } = this.offsetAt(anchors, g.t, smoothMs);
      if (w > 0.05) {
        row.x = Math.max(0, Math.min(1, g.x + ox * w));
        row.y = Math.max(0, Math.min(1, g.y + oy * w));
        row.source = "corrected";
        row.confidence = w;
        nCorrected++;
        const d = Math.hypot(row.x - row.x0, row.y - row.y0);
        corrSum += d;
        if (d > corrMax) corrMax = d;
      }
      out.push(row);
    }

    const nAnchors = agreeCount + disagreeCount;
    return {
      samples: out,
      stats: {
        nOriginal: gaze.length,
        nCorrected,
        nVlm,
        nAway,
        agreementPct: nAnchors ? agreeCount / nAnchors : null,
        anchors: nAnchors,
        meanCorrection: nCorrected ? corrSum / nCorrected : 0,
        maxCorrection: corrMax,
      },
      anchors,
    };
  },

  toVideoRect(x, y, d) {
    if (!d || !d.stageW || !d.dispW) return { x, y, inside: true };
    const vx = (x * d.stageW - d.dispX) / d.dispW;
    const vy = (y * d.stageH - d.dispY) / d.dispH;
    return { x: vx, y: vy, inside: vx >= 0 && vx <= 1 && vy >= 0 && vy <= 1 };
  },

  fromVideoRect(vx, vy, d) {
    if (!d || !d.stageW || !d.dispW) return { x: vx, y: vy };
    return { x: (vx * d.dispW + d.dispX) / d.stageW, y: (vy * d.dispH + d.dispY) / d.stageH };
  },

  gridGaps(samples, cols = 12, rows = 8) {
    const counts = [];
    for (let r = 0; r < rows; r++) counts.push(new Array(cols).fill(0));
    let n = 0;
    for (const s of samples) {
      if (!s.face || !Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
      const c = Math.min(cols - 1, Math.max(0, Math.floor(s.x * cols)));
      const r = Math.min(rows - 1, Math.max(0, Math.floor(s.y * rows)));
      counts[r][c]++;
      n++;
    }
    const gaps = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (counts[r][c] === 0) {
          gaps.push({
            col: c,
            row: r,
            x0: +(c / cols).toFixed(3),
            x1: +((c + 1) / cols).toFixed(3),
            y0: +(r / rows).toFixed(3),
            y1: +((r + 1) / rows).toFixed(3),
            label: `x ${(c / cols * 100) | 0}\u2013${((c + 1) / cols * 100) | 0}%, y ${(r / rows * 100) | 0}\u2013${((r + 1) / rows * 100) | 0}%`,
          });
        }
      }
    }
    return { counts, gaps, totalPoints: n };
  },

  pointColor(frac) {
    const hue = 215 - 215 * Math.max(0, Math.min(1, frac));
    return `hsl(${hue.toFixed(0)}, 90%, 55%)`;
  },

  drawCoverage(canvas, frameCanvas, samples, opts = {}) {
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (frameCanvas) ctx.drawImage(frameCanvas, 0, 0, canvas.width, canvas.height);
    else {
      ctx.fillStyle = "#16161a";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    const cols = opts.cols || 12;
    const rows = opts.rows || 8;
    if (opts.showGrid) {
      ctx.strokeStyle = "rgba(255,255,255,0.15)";
      ctx.lineWidth = 1;
      for (let c = 1; c < cols; c++) {
        ctx.beginPath();
        ctx.moveTo((c / cols) * canvas.width, 0);
        ctx.lineTo((c / cols) * canvas.width, canvas.height);
        ctx.stroke();
      }
      for (let r = 1; r < rows; r++) {
        ctx.beginPath();
        ctx.moveTo(0, (r / rows) * canvas.height);
        ctx.lineTo(canvas.width, (r / rows) * canvas.height);
        ctx.stroke();
      }
      if (opts.gaps) {
        ctx.fillStyle = "rgba(255,60,60,0.18)";
        for (const g of opts.gaps) {
          ctx.fillRect(g.x0 * canvas.width, g.y0 * canvas.height, (g.x1 - g.x0) * canvas.width, (g.y1 - g.y0) * canvas.height);
        }
      }
    }
    const pts = samples.filter((s) => s.face && Number.isFinite(s.x) && Number.isFinite(s.y));
    const t0 = pts.length ? pts[0].t : 0;
    const t1 = pts.length ? pts[pts.length - 1].t : 1;
    for (const s of pts) {
      const frac = t1 > t0 ? (s.t - t0) / (t1 - t0) : 0;
      ctx.fillStyle = this.pointColor(frac);
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.arc(s.x * canvas.width, s.y * canvas.height, 2.5, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  },
};

if (typeof window !== "undefined") window.Refine = Refine;
