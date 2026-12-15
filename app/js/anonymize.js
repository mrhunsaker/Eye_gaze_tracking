const Anonymize = {
  PRIVACY_NOTE: "Landmark coordinates and derived eye features only — no image data. Keep this JSON on the local machine; the .anonymized.webm (dots on a blank background, no face image) is the artifact designed to be safe to upload.",

  REVIEW_PROMPT: `Anonymized frame from an eye-gaze study. The image is a schematic of the stimulus screen the student watched — no face image is present anywhere:
- Black background with a faint 12x8 grid (each cell is 8.3% of the screen width/height).
- The white crosshair and the trailing dots show the RECORDED gaze track (computed from MediaPipe face landmarks) at this moment.
- The inset box (top right) shows only MediaPipe landmark dots for the eyes (contours, eye corners, and the irises as larger bright dots) and the nose (bridge, tip, and nostril wings in green).
The text after this message gives the recorded values for this frame.

Your task: from the eye geometry in the inset (iris position between the eye corners and eyelids, relative eye aperture) and the shape of the recorded trajectory, judge where the student was looking on the screen, and whether the recorded point is plausible.
- If the recorded crosshair disagrees with the eye geometry and you are confident, correct it.
- If the track jumped, froze, or the eye dots are missing/degenerate, say so.
Answer with ONLY a JSON object:
{"face_detected": true, "eyes_closed": false, "looking_at_screen": true, "gaze_x": 0.5, "gaze_y": 0.5, "confidence": 0.5, "quality": "good", "track_ok": true, "note": "short reason"}
- "gaze_x"/"gaze_y": your (corrected) point of regard on the screen, normalized 0 (left/top) to 1 (right/bottom); null if looking away or eyes are closed.
- "track_ok": true if the recorded point is plausible as-is, false if you corrected it.
- "confidence": 0 to 1, your certainty in the (corrected) gaze estimate.
- "quality": "good" if the eye dots are clear and well formed; "degraded" if sparse, blurred, or extreme; "unusable" if no usable eye dots.`,

  COMPACT_ORDER: {
    eyeR: [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7],
    eyeL: [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382],
    anchors: [1, 10, 152, 234, 454],
    lids: [159, 145, 386, 374],
    irisR: [468, 469, 470, 471, 472],
    irisL: [473, 474, 475, 476, 477],
    nose: [6, 197, 195, 5, 4, 98, 97, 326, 327],
  },

  compactIndices() {
    const o = this.COMPACT_ORDER;
    return [].concat(o.eyeR, o.eyeL, o.anchors, o.lids, o.irisR, o.irisL, o.nose);
  },

  compactLandmarks(lm) {
    const out = [];
    for (const i of this.compactIndices()) {
      out.push(+lm[i].x.toFixed(4), +lm[i].y.toFixed(4));
    }
    return out;
  },

  gazeAt(samples, tMs, windowMs) {
    if (!samples || !samples.length) return null;
    let lo = 0;
    let hi = samples.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (samples[mid].t < tMs) lo = mid + 1;
      else hi = mid;
    }
    let best = null;
    for (let i = Math.max(0, lo - 1); i < samples.length && samples[i].t <= tMs + windowMs; i++) {
      const s = samples[i];
      if (!s.face || !Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
      const d = Math.abs(s.t - tMs);
      if (d <= windowMs && (!best || d < best.d)) best = { d, x: s.x, y: s.y, face: true };
    }
    return best ? { x: best.x, y: best.y, face: true } : null;
  },

  fixWebmDuration(video) {
    return new Promise((resolve) => {
      if (isFinite(video.duration) && video.duration > 0) return resolve();
      const onSeek = () => {
        video.removeEventListener("seeked", onSeek);
        video.currentTime = 0;
        resolve();
      };
      video.addEventListener("seeked", onSeek);
      video.currentTime = 1e10;
      setTimeout(() => { video.removeEventListener("seeked", onSeek); resolve(); }, 4000);
    });
  },

  seekTo(video, tSec) {
    return new Promise((resolve) => {
      const done = () => { video.removeEventListener("seeked", done); resolve(); };
      video.addEventListener("seeked", done);
      video.currentTime = Math.min(tSec, Math.max(0, (video.duration || 0) - 0.05));
      setTimeout(resolve, 2500);
    });
  },

  async loadVideo(fileOrBlob) {
    const url = URL.createObjectURL(fileOrBlob);
    const video = document.createElement("video");
    video.src = url;
    video.muted = true;
    video.playsInline = true;
    await new Promise((r) => video.addEventListener("loadedmetadata", r, { once: true }));
    await this.fixWebmDuration(video);
    return { video, url };
  },

  recordCanvas(canvas) {
    const stream = canvas.captureStream(30);
    const mime = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]
      .find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || "";
    const chunks = [];
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const empty = { blob: new Blob(chunks, { type: "video/webm" }), mimeType: "video/webm" };
    const stop = () => new Promise((resolve) => {
      recorder.onstop = () => resolve({ blob: new Blob(chunks, { type: recorder.mimeType || "video/webm" }), mimeType: recorder.mimeType || "video/webm" });
      if (recorder.state !== "inactive") recorder.stop();
      else resolve(empty);
    });
    recorder.start();
    return { recorder, stop };
  },

  _pt(src, i) {
    if (Array.isArray(src)) return { x: src[i * 2], y: src[i * 2 + 1] };
    return src[i];
  },

  drawEyeInset(ctx, ox, oy, pw, ph, src) {
    ctx.fillStyle = "rgba(255,255,255,0.05)";
    ctx.fillRect(ox, oy, pw, ph);
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.lineWidth = 1;
    ctx.strokeRect(ox, oy, pw, ph);
    if (!src) {
      ctx.fillStyle = "rgba(255,255,255,0.6)";
      ctx.font = Math.max(10, Math.round(pw * 0.05)) + "px sans-serif";
      ctx.fillText("no eye landmarks", ox + 8, oy + ph / 2);
      return;
    }
    const o = this.COMPACT_ORDER;
    const dot = (p, r, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(ox + p.x * pw, oy + p.y * ph, r, 0, 2 * Math.PI);
      ctx.fill();
    };
    const rSmall = Math.max(1.2, pw * 0.008);
    const rCorner = Math.max(2, pw * 0.014);
    const rIris = Math.max(3, pw * 0.02);
    for (const i of o.eyeR) dot(this._pt(src, i), rSmall, "#cfd6ff");
    for (const i of o.eyeL) dot(this._pt(src, i), rSmall, "#cfd6ff");
    for (const i of o.lids) dot(this._pt(src, i), rSmall, "#cfd6ff");
    dot(this._pt(src, o.eyeR[0]), rCorner, "#7fd4ff");
    dot(this._pt(src, o.eyeR[8]), rCorner, "#7fd4ff");
    dot(this._pt(src, o.eyeL[0]), rCorner, "#7fd4ff");
    dot(this._pt(src, o.eyeL[8]), rCorner, "#7fd4ff");
    for (const i of o.irisR) dot(this._pt(src, i), i === o.irisR[0] ? rIris : rSmall, "#ffd24d");
    for (const i of o.irisL) dot(this._pt(src, i), i === o.irisL[0] ? rIris : rSmall, "#ffd24d");
    for (const i of o.nose) dot(this._pt(src, i), rSmall, "#a6e3a1");
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.font = Math.max(10, Math.round(pw * 0.045)) + "px sans-serif";
    ctx.fillText("eye + nose landmarks (MediaPipe, no face image)", ox + 6, oy + ph - 8);
  },

  _drawGrid(ctx, W, H) {
    ctx.fillStyle = "#0e0e12";
    ctx.fillRect(0, 0, W, H);
    const cols = 12;
    const rows = 8;
    ctx.strokeStyle = "rgba(255,255,255,0.10)";
    ctx.lineWidth = 1;
    for (let c = 1; c < cols; c++) {
      ctx.beginPath();
      ctx.moveTo((c / cols) * W, 0);
      ctx.lineTo((c / cols) * W, H);
      ctx.stroke();
    }
    for (let r = 1; r < rows; r++) {
      ctx.beginPath();
      ctx.moveTo(0, (r / rows) * H);
      ctx.lineTo(W, (r / rows) * H);
      ctx.stroke();
    }
  },

  _blurGrid(grid, cols, rows, passes) {
    let src = grid;
    for (let p = 0; p < passes; p++) {
      const dst = new Float32Array(src.length);
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          let sum = 0;
          let cnt = 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx;
              const ny = y + dy;
              if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
              sum += src[ny * cols + nx];
              cnt++;
            }
          }
          dst[y * cols + x] = sum / cnt;
        }
      }
      src = dst;
    }
    return src;
  },

  _heatColor(v) {
    const hue = 240 * (1 - Math.min(1, Math.max(0, v)));
    return "hsl(" + hue.toFixed(0) + ", 90%, 50%)";
  },

  renderHeatmapFrames(samples, W, H, opts) {
    opts = opts || {};
    const nFrames = Math.max(2, Math.min(10, Math.round(opts.frames || 8)));
    const pts = (samples || [])
      .filter((s) => s.face && Number.isFinite(s.x) && Number.isFinite(s.y))
      .sort((a, b) => a.t - b.t);
    const out = [];
    if (!pts.length) return out;
    const cols = 64;
    const rows = Math.max(8, Math.round(cols * H / W));
    const gridAll = new Float32Array(cols * rows);
    for (const s of pts) {
      const cx = Math.min(cols - 1, Math.max(0, Math.floor(s.x * cols)));
      const cy = Math.min(rows - 1, Math.max(0, Math.floor(s.y * rows)));
      gridAll[cy * cols + cx] += 1;
    }
    const blurredAll = this._blurGrid(gridAll, cols, rows, 2);
    let maxAll = 0;
    for (let i = 0; i < blurredAll.length; i++) maxAll = Math.max(maxAll, blurredAll[i]);
    if (maxAll <= 0) return out;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    for (let f = 0; f < nFrames; f++) {
      const frac = (f + 1) / nFrames;
      const upto = Math.max(1, Math.ceil(frac * pts.length));
      const grid = new Float32Array(cols * rows);
      for (let i = 0; i < upto; i++) {
        const cx = Math.min(cols - 1, Math.max(0, Math.floor(pts[i].x * cols)));
        const cy = Math.min(rows - 1, Math.max(0, Math.floor(pts[i].y * rows)));
        grid[cy * cols + cx] += 1;
      }
      const blurred = this._blurGrid(grid, cols, rows, 2);
      this._drawGrid(ctx, W, H);
      for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
          const v = blurred[gy * cols + gx] / maxAll;
          if (v < 0.06) continue;
          ctx.globalAlpha = Math.min(0.62, 0.12 + v * 0.9);
          ctx.fillStyle = this._heatColor(v);
          ctx.fillRect(gx * W / cols, gy * H / rows, Math.ceil(W / cols) + 1, Math.ceil(H / rows) + 1);
        }
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      ctx.font = Math.max(11, Math.round(W * 0.022)) + "px sans-serif";
      ctx.fillText("cumulative gaze heatmap — " + Math.round(frac * 100) + "% of session", W * 0.02, W * 0.032);
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.font = Math.max(10, Math.round(W * 0.018)) + "px sans-serif";
      ctx.fillText("no color = never fixated (blind spot)", W * 0.02, W * 0.058);
      const d = ctx.getImageData(0, 0, W, H).data;
      const idx = new Uint8Array(W * H);
      for (let p = 0, q = 0; p < d.length; p += 4, q++) idx[q] = this._quantize(d[p], d[p + 1], d[p + 2]);
      out.push({ width: W, height: H, indices: idx, delayCs: f === nFrames - 1 ? 120 : 60 });
    }
    return out;
  },

  drawAnonFrame(ctx, W, H, src, gp, trail, tMs, extra) {
    this._drawGrid(ctx, W, H);
    if (trail && trail.length) {
      for (let i = 0; i < trail.length; i++) {
        const p = trail[i];
        ctx.globalAlpha = ((i + 1) / trail.length) * 0.45;
        ctx.fillStyle = "#8ab4ff";
        ctx.beginPath();
        ctx.arc(p.x * W, p.y * H, 2.5, 0, 2 * Math.PI);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    if (extra && extra.orig && Number.isFinite(extra.orig.x) && Number.isFinite(extra.orig.y)) {
      ctx.fillStyle = "rgba(160,160,170,0.55)";
      ctx.beginPath();
      ctx.arc(extra.orig.x * W, extra.orig.y * H, 3, 0, 2 * Math.PI);
      ctx.fill();
    }
    if (gp && Number.isFinite(gp.x) && Number.isFinite(gp.y)) {
      const px = gp.x * W;
      const py = gp.y * H;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 7, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(px - 12, py); ctx.lineTo(px - 4, py);
      ctx.moveTo(px + 4, py); ctx.lineTo(px + 12, py);
      ctx.moveTo(px, py - 12); ctx.lineTo(px, py - 4);
      ctx.moveTo(px, py + 4); ctx.lineTo(px, py + 12);
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.75)";
      ctx.font = Math.max(10, Math.round(W * 0.02)) + "px sans-serif";
      ctx.fillText("recorded", px + 14, py - 10);
    } else {
      ctx.fillStyle = "rgba(255,120,120,0.85)";
      ctx.font = Math.max(12, Math.round(W * 0.025)) + "px sans-serif";
      ctx.fillText("no landmark gaze at this frame", W * 0.03, H * 0.08);
    }
    const pw = Math.round(W * 0.34);
    const ph = Math.round(pw * H / W);
    this.drawEyeInset(ctx, W - pw - Math.round(W * 0.02), Math.round(H * 0.02), pw, ph, src);
    const s = Math.max(0, tMs) / 1000;
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.font = Math.max(11, Math.round(W * 0.022)) + "px sans-serif";
    ctx.fillText("t=" + s.toFixed(2) + "s", W * 0.02, H - W * 0.025);
  },

  async buildLandmarkVideo(opts) {
    const G = window.GazeKit;
    const { video, url } = await this.loadVideo(opts.file);
    try {
      const canvas = opts.canvas;
      const width = opts.width || 640;
      canvas.width = width;
      canvas.height = Math.round((video.videoHeight / video.videoWidth) * width) || 480;
      const W = canvas.width;
      const H = canvas.height;
      const ctx = canvas.getContext("2d");
      const durMs = Math.round(video.duration * 1000);

      let fit = null;
      let display = null;
      const meta = opts.sessionMeta;
      if (meta && meta.calibration && meta.calibration.points && meta.calibration.points.length >= 7) {
        fit = G.fitAffine(meta.calibration.points);
      }
      if (meta && meta.display && meta.display.stageW > 0 && meta.display.dispW > 0) display = meta.display;
      const useCsv = !!(opts.gaze && opts.gaze.length);
      const computed = [];
      const frames = [];
      const fullFrames = opts.full ? [] : null;
      let fullTruncated = false;
      const trail = [];

      const animSpeed = Math.max(1, Math.min(100, Math.round(opts.animationSpeed || 10)));
      const captureMs = animSpeed * 100;
      const animW = Math.max(2, Math.round(W / 2));
      const animH = Math.max(2, Math.round(H / 2));
      const animCanvas = document.createElement("canvas");
      animCanvas.width = animW;
      animCanvas.height = animH;
      const actx = animCanvas.getContext("2d", { willReadFrequently: true });
      const animFrames = [];
      let animTruncated = false;
      let lastCaptureT = -1e12;

      this.drawAnonFrame(ctx, W, H, null, null, null, 0, null);
      const { recorder, stop } = this.recordCanvas(canvas);

      const result = await new Promise((resolve, reject) => {
        let settled = false;
        let cancelScan = null;
        let scanSummary = null;
        const settle = async () => {
          if (settled) return;
          settled = true;
          video.pause();
          await new Promise((r) => setTimeout(r, 350));
          resolve(Object.assign(await stop(), { scanSummary }));
        };
        if (opts.setCancel) {
          opts.setCancel(() => { if (cancelScan) cancelScan(); settle(); });
        }
        cancelScan = G.scanVideo(opts.landmarker, video, { stride: 1 }, (ts, res) => {
          const lm = res && res.faceLandmarks && res.faceLandmarks[0] || null;
          const f = lm ? G.extractFeatures(lm) : null;
          let gp = null;
          if (useCsv) {
            gp = this.gazeAt(opts.gaze, ts, 120);
          } else if (f) {
            const p = fit ? fit.toScreen(f) : G.fallbackToScreen(f);
            if (p) {
              let x = p.x;
              let y = p.y;
              let inside = true;
              if (display) {
                x = (p.x * display.stageW - display.dispX) / display.dispW;
                y = (p.y * display.stageH - display.dispY) / display.dispH;
                inside = x >= 0 && x <= 1 && y >= 0 && y <= 1;
              }
              gp = { t: ts, x, y, face: inside };
              computed.push(gp);
            }
          }
          if (gp) {
            trail.push(gp);
            if (trail.length > 60) trail.shift();
          }
          this.drawAnonFrame(ctx, W, H, lm, gp, trail, ts, null);
          if (ts - lastCaptureT >= captureMs) {
            lastCaptureT = ts;
            if (animFrames.length < 1200) {
              actx.drawImage(canvas, 0, 0, animW, animH);
              const d = actx.getImageData(0, 0, animW, animH).data;
              const idx = new Uint8Array(animW * animH);
              for (let p = 0, q = 0; p < d.length; p += 4, q++) idx[q] = this._quantize(d[p], d[p + 1], d[p + 2]);
              animFrames.push({ width: animW, height: animH, indices: idx });
            } else {
              animTruncated = true;
            }
          }
          frames.push({ tMs: ts, face: !!lm, gaze: gp ? { x: +gp.x.toFixed(4), y: +gp.y.toFixed(4) } : null, features: f, lm: lm ? this.compactLandmarks(lm) : null });
          if (fullFrames && lm) {
            if (fullFrames.length >= 12000) fullTruncated = true;
            else fullFrames.push({ tMs: ts, lm: lm.map((p) => [+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3)]) });
          }
          if (opts.onProgress) opts.onProgress(ts, durMs);
        }, async (summary) => {
          scanSummary = summary || null;
          await settle();
        });
      });

      return {
        blob: result.blob,
        mimeType: result.mimeType,
        width: W,
        height: H,
        durMs,
        frames,
        fullFrames,
        fullTruncated,
        animFrames,
        animSpeed,
        animTruncated,
        computedGaze: computed,
        recomputed: !useCsv && computed.length > 0,
        calibrated: !!fit,
        displayUsed: !!display,
        detectErrors: result.scanSummary ? result.scanSummary.detectErrors : 0,
        detectError: result.scanSummary ? result.scanSummary.firstDetectError : null,
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  },

  async replotVideo(opts) {
    const { video, url } = await this.loadVideo(opts.file);
    try {
      const canvas = opts.canvas;
      const width = opts.width || 640;
      canvas.width = width;
      canvas.height = Math.round((video.videoHeight / video.videoWidth) * width) || 480;
      const W = canvas.width;
      const H = canvas.height;
      const ctx = canvas.getContext("2d");
      const durMs = Math.round(video.duration * 1000);
      const frames = opts.frames || [];
      const samples = opts.samples || [];
      const trail = [];
      let fi = 0;

      this.drawAnonFrame(ctx, W, H, null, null, null, 0, null);
      const { recorder, stop } = this.recordCanvas(canvas);

      const result = await new Promise((resolve) => {
        let finished = false;
        const finish = async () => {
          if (finished) return;
          finished = true;
          clearInterval(watchdog);
          video.pause();
          await new Promise((r) => setTimeout(r, 350));
          resolve(await stop());
        };
        const watchdog = setInterval(() => { if (video.ended) finish(); }, 1000);
        const useRVFC = typeof video.requestVideoFrameCallback === "function";
        const step = () => {
          if (finished) return;
          const ts = Math.round(video.currentTime * 1000);
          while (fi + 1 < frames.length && frames[fi + 1].tMs <= ts) fi++;
          const fr = frames[fi];
          const near = this.gazeAt(samples, ts, 80);
          let orig = null;
          if (near) {
            let lo = 0;
            let hi = samples.length;
            while (lo < hi) {
              const mid = (lo + hi) >> 1;
              if (samples[mid].t < ts) lo = mid + 1;
              else hi = mid;
            }
            const cand = samples[Math.min(lo, samples.length - 1)];
            if (cand && cand.x0 != null && Number.isFinite(cand.x0) && (Math.abs(cand.x0 - near.x) > 1e-4 || Math.abs(cand.y0 - near.y) > 1e-4)) {
              orig = { x: cand.x0, y: cand.y0 };
            }
          }
          if (near) {
            trail.push(near);
            if (trail.length > 60) trail.shift();
          }
          this.drawAnonFrame(ctx, W, H, fr && fr.lm ? fr.lm : null, near, trail, ts, { orig });
          if (opts.onProgress) opts.onProgress(ts, durMs);
          if (video.ended) { finish(); return; }
          if (useRVFC) video.requestVideoFrameCallback(step);
          else requestAnimationFrame(step);
        };
        video.play().then(() => {
          if (useRVFC) video.requestVideoFrameCallback(step);
          else requestAnimationFrame(step);
        }).catch(() => finish());
      });

      return { blob: result.blob, mimeType: result.mimeType, width: W, height: H, durMs };
    } finally {
      URL.revokeObjectURL(url);
    }
  },

  _gifColorTable() {
    if (this._gifCt) return this._gifCt;
    const ct = new Uint8Array(256 * 3);
    let j = 0;
    for (let r = 0; r < 6; r++) {
      for (let g = 0; g < 6; g++) {
        for (let b = 0; b < 6; b++) {
          ct[j++] = r * 51;
          ct[j++] = g * 51;
          ct[j++] = b * 51;
        }
      }
    }
    this._gifCt = ct;
    return ct;
  },

  _quantize(r, g, b) {
    const q = (c) => Math.min(5, Math.round(c / 51));
    return q(r) * 36 + q(g) * 6 + q(b);
  },

  _lzw(indices, minCodeSize) {
    const clear = 1 << minCodeSize;
    const eoi = clear + 1;
    const mask = clear - 1;
    let next = eoi + 1;
    let codeSize = minCodeSize + 1;
    let table = new Map();
    const out = [];
    let cur = 0;
    let curBits = 0;
    const emit = (code) => {
      cur |= code << curBits;
      curBits += codeSize;
      while (curBits >= 8) {
        out.push(cur & 255);
        cur >>= 8;
        curBits -= 8;
      }
    };
    emit(clear);
    let ib = indices[0] & mask;
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i] & mask;
      const key = (ib << 8) | k;
      const c = table.get(key);
      if (c === undefined) {
        emit(ib);
        if (next === 4096) {
          emit(clear);
          next = eoi + 1;
          codeSize = minCodeSize + 1;
          table = new Map();
        } else {
          if (next >= (1 << codeSize)) codeSize++;
          table.set(key, next++);
        }
        ib = k;
      } else {
        ib = c;
      }
    }
    emit(ib);
    emit(eoi);
    if (curBits > 0) out.push(cur & 255);
    return out;
  },

  encodeGif(frames, opts) {
    opts = opts || {};
    if (!frames || !frames.length) throw new Error("no animation frames were captured — build the anonymized video first");
    const delayCs = Math.max(2, Math.round(opts.delayCs || 10));
    const bytes = [];
    const push = (...a) => { for (const v of a) bytes.push(v & 255); };
    const pushStr = (s) => { for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i)); };
    const push16 = (v) => { bytes.push(v & 255, (v >> 8) & 255); };

    pushStr("GIF89a");
    push16(frames[0].width);
    push16(frames[0].height);
    push(0xF7, 0, 0);
    const ct = this._gifColorTable();
    for (let i = 0; i < ct.length; i++) bytes.push(ct[i]);

    push(0x21, 0xFF, 0x0B);
    pushStr("NETSCAPE2.0");
    push(0x03, 0x01);
    push16(opts.loop != null ? opts.loop : 0);
    push(0x00);

    for (const f of frames) {
      push(0x21, 0xF9, 0x04, 0x04);
      push16(f.delayCs != null ? Math.max(2, Math.round(f.delayCs)) : delayCs);
      push(0x00, 0x00);
      push(0x2C);
      push16(0);
      push16(0);
      push16(f.width);
      push16(f.height);
      push(0x00);
      push(8);
      const data = this._lzw(f.indices, 8);
      for (let i = 0; i < data.length; i += 255) {
        const n = Math.min(255, data.length - i);
        push(n);
        for (let j = 0; j < n; j++) bytes.push(data[i + j]);
      }
      push(0x00);
    }
    push(0x3B);
    return new Blob([new Uint8Array(bytes)], { type: "image/gif" });
  },

  reviewContext(samples, tMs) {
    const near = this.gazeAt(samples, tMs, 150);
    let rec;
    if (near) {
      rec = "recorded gaze x=" + near.x.toFixed(3) + ", y=" + near.y.toFixed(3);
    } else {
      rec = "no landmark gaze at this moment (dropout)";
    }
    const before = this.gazeAt(samples, tMs - 150, 60);
    const after = this.gazeAt(samples, tMs + 150, 60);
    const fmt = (p) => p ? "(" + p.x.toFixed(3) + ", " + p.y.toFixed(3) + ")" : "none";
    return "Recorded values for this frame: t=" + (tMs / 1000).toFixed(2) + "s, " + rec +
      ". Neighboring recorded points: t-0.15s " + fmt(before) + ", t+0.15s " + fmt(after) + ".";
  },

  async reviewFrames(opts) {
    const { video, url } = await this.loadVideo(opts.blob);
    try {
      const W = 512;
      const H = Math.round((video.videoHeight / video.videoWidth) * W) || 288;
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");
      const samples = opts.samples || [];
      const intervalMs = Math.max(200, opts.intervalMs || 500);
      const durMs = video.duration * 1000;
      const provider = opts.provider;
      const estimates = [];
      const details = [];
      let frameCount = 0;
      let failCount = 0;
      let lastErr = null;
      for (let t = 0; t < durMs; t += intervalMs) {
        frameCount++;
        if (opts.onStatus) opts.onStatus(`Uploading anonymized frame ${frameCount} (t=${(t / 1000).toFixed(1)}s / ${(durMs / 1000).toFixed(1)}s) to ${provider.label}…`);
        await this.seekTo(video, t / 1000);
        ctx.drawImage(video, 0, 0, W, H);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.6);
        const prompt = this.REVIEW_PROMPT + "\n\n" + this.reviewContext(samples, t);
        const callT0 = performance.now();
        let replyText = null;
        try {
          replyText = await provider.call({
            key: opts.key,
            model: opts.model,
            prompt,
            imageBase64: dataUrl.split(",")[1],
            mime: "image/jpeg",
          });
          const j = opts.parseJson ? opts.parseJson(replyText) : JSON.parse(replyText);
          const e = (opts.parseEstimate || (window.Refine && window.Refine.parseEstimate))(j);
          if (e) {
            e.t = t;
            estimates.push(e);
          }
          details.push({
            tMs: t,
            ok: true,
            trackOk: j && j.track_ok !== false,
            note: j && j.note != null ? String(j.note).slice(0, 200) : null,
            estimate: e,
          });
          if (opts.onLog) opts.onLog(`frame ${frameCount}  t=${t}ms  OK in ${Math.round(performance.now() - callT0)}ms  attention=${e ? e.attention : "none"}  track_ok=${j && j.track_ok !== false}`);
        } catch (err) {
          failCount++;
          lastErr = err && err.message ? err.message : String(err);
          details.push({ tMs: t, ok: false, error: lastErr.slice(0, 300) });
          if (opts.onLog) opts.onLog(`frame ${frameCount}  t=${t}ms  FAILED in ${Math.round(performance.now() - callT0)}ms — ${lastErr}`);
        }
        if (opts.onProgress) opts.onProgress(t, durMs);
      }
      return { estimates, details, frameCount, failCount, lastErr, intervalMs, durMs: Math.round(durMs) };
    } finally {
      URL.revokeObjectURL(url);
    }
  },
};

if (typeof window !== "undefined") window.Anonymize = Anonymize;
