import { FaceLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";

const TASKS_VERSION = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

import "./gazemath.js";

const { clamp01, median, fitAffine, fallbackToScreen } = window.GazeMath;

window.GazeKit = {
  _lastDetectTs: new WeakMap(),
  CALIBRATION_POINTS: [
    [0.1, 0.1], [0.5, 0.1], [0.9, 0.1],
    [0.1, 0.5], [0.5, 0.5], [0.9, 0.5],
    [0.1, 0.9], [0.5, 0.9], [0.9, 0.9],
  ],

  async createLandmarker() {
    const vision = await FilesetResolver.forVisionTasks(TASKS_VERSION);
    try {
      return await FaceLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
        runningMode: "VIDEO",
        numFaces: 1,
      });
    } catch (e) {
      return await FaceLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
        runningMode: "VIDEO",
        numFaces: 1,
      });
    }
  },

  extractFeatures(lm) {
    if (!lm || lm.length < 478) return null;
    const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const rOuter = lm[33], rInner = lm[133], rIris = lm[468];
    const lInner = lm[362], lOuter = lm[263], lIris = lm[473];
    const rMid = mid(rOuter, rInner), lMid = mid(lInner, lOuter);
    const rW = Math.abs(rInner.x - rOuter.x) + 1e-6;
    const lW = Math.abs(lOuter.x - lInner.x) + 1e-6;
    const nose = lm[1], left = lm[234], right = lm[454], top = lm[10], chin = lm[152];
    const faceW = Math.abs(right.x - left.x) + 1e-6;
    const faceH = Math.abs(chin.y - top.y) + 1e-6;
    return {
      exR: (rIris.x - rMid.x) / rW,
      eyR: (rIris.y - rMid.y) / rW,
      exL: (lIris.x - lMid.x) / lW,
      eyL: (lIris.y - lMid.y) / lW,
      yaw: (nose.x - (left.x + right.x) / 2) / faceW,
      pitch: (nose.y - (top.y + chin.y) / 2) / faceH,
    };
  },

  scanVideo(landmarker, video, opts, onFrame, onDone) {
    const stride = Math.max(1, (opts && opts.stride) || 1);
    let i = 0;
    let last = -1;
    let stop = false;
    let finished = false;
    let lastTime = -1;
    let lastProgress = performance.now();
    let detectTs = GazeKit._lastDetectTs.get(landmarker) || 0;
    let detectErrors = 0;
    let firstDetectError = null;
    const useRVFC = typeof video.requestVideoFrameCallback === "function";
    const finish = () => {
      if (finished) return;
      finished = true;
      clearInterval(watchdog);
      onDone({ frames: i, detectErrors, firstDetectError });
    };
    const watchdog = setInterval(() => {
      if (stop || finished) { clearInterval(watchdog); return; }
      if (video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        lastProgress = performance.now();
        return;
      }
      if (video.ended || performance.now() - lastProgress > 4000) finish();
    }, 1000);
    function frame() {
      if (stop || finished) return;
      const ts = Math.max(last + 1, Math.round(video.currentTime * 1000));
      last = ts;
      let res = null;
      if (video.readyState >= 2) {
        detectTs = Math.max(detectTs + 1, ts);
        try { res = landmarker.detectForVideo(video, detectTs); }
        catch (e) {
          detectErrors++;
          if (!firstDetectError) firstDetectError = e && e.message ? e.message : String(e);
          res = null;
        }
        GazeKit._lastDetectTs.set(landmarker, detectTs);
      }
      if (i % stride === 0) onFrame(ts, res);
      i++;
      if (video.ended) { finish(); return; }
      if (useRVFC) video.requestVideoFrameCallback(frame);
      else requestAnimationFrame(frame);
    }
    video.play();
    if (useRVFC) video.requestVideoFrameCallback(frame);
    else requestAnimationFrame(frame);
    return () => { stop = true; clearInterval(watchdog); video.pause(); };
  },

  detectFixations(samples, speedThresh = 0.12, minMs = 120) {
    const fix = [];
    let cur = null;
    const flush = () => {
      if (cur && cur.dur >= minMs) fix.push({ ...cur });
      cur = null;
    };
    for (let k = 1; k < samples.length; k++) {
      const a = samples[k - 1], b = samples[k];
      if (!a.face || !b.face) { flush(); continue; }
      const dt = (b.t - a.t) / 1000;
      if (dt <= 0) continue;
      const sp = Math.hypot(b.x - a.x, b.y - a.y) / dt;
      if (sp < speedThresh) {
        if (!cur) cur = { t0: a.t, t1: b.t, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dur: b.t - a.t };
        else { cur.t1 = b.t; cur.dur = cur.t1 - cur.t0; cur.x = cur.x / 2 + b.x / 2; cur.y = cur.y / 2 + b.y / 2; }
      } else flush();
    }
    flush();
    return fix;
  },

  median,
  fitAffine,
  fallbackToScreen,

  fmtTime(ms) {
    if (ms == null || !isFinite(ms)) return "--:--";
    const s = Math.max(0, Math.round(ms / 1000));
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  },

  download(name, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  },
};
