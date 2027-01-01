const Llm = {
  _envConfigPromise: null,

  loadEnvConfig() {
    if (!this._envConfigPromise) {
      this._envConfigPromise = fetch("/env.json", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : {}))
        .then((env) => { this._env = env; return env; })
        .catch(() => { this._env = {}; return this._env; });
    }
    return this._envConfigPromise;
  },

  // Synchronous check for a server-side .env key (the cache is filled by
  // applyEnvPrefill on page load, before any run button can be clicked).
  envHasKey(providerName) {
    if (!this._env && this._envPromise) return false;
    return !!(this._env && this._env[String(providerName).toUpperCase() + "_API_KEY"]);
  },

  async envKeyAvailable(providerName) {
    const env = await this.loadEnvConfig();
    return !!(env[String(providerName).toUpperCase() + "_API_KEY"]);
  },

  // Route a call/probe through the local server's /llm endpoint, which
  // injects the .env API key server-side so the key never reaches the page.
  // Returns null when no local server is available, so callers can fall back
  // to the direct browser call with a manually entered key.
  async _proxy(payload) {
    let res;
    try {
      res = await fetch("/llm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    } catch (e) {
      return null;
    }
    if (res.status === 404) return null;
    const j = await res.json().catch(() => null);
    if (!j) return { ok: false, error: `Local /llm proxy returned HTTP ${res.status}` };
    return j;
  },

  async applyEnvPrefill({ provider, keyInput, modelInput, statusEl }) {
    const env = await this.loadEnvConfig();
    const p = provider.value.toUpperCase();
    const envKey = env[p + "_API_KEY"];
    const envModel = env[p + "_MODEL"];
    if (envModel) modelInput.value = envModel;
    if (statusEl && (envKey || envModel)) {
      statusEl.textContent = envKey
        ? "Configured from the local .env — the API key stays on the server. Pasting a key here overrides it."
        : "Model preconfigured from local .env — manual entry still overrides.";
      statusEl.className = "status ok";
    }
  },

  async _probeModels(url, headers) {
    const t0 = performance.now();
    const r = await fetch(url, { headers: headers || {}, cache: "no-store" });
    const ms = Math.round(performance.now() - t0);
    if (!r.ok) return { ok: false, ms, detail: `HTTP ${r.status}: ${(await r.text()).slice(0, 200)}` };
    const j = await r.json().catch(() => null);
    const ids = j && j.data ? j.data.map((m) => m.id) : j && j.models ? j.models.map((m) => String(m.name || m.id || "").replace(/^models\//, "")) : null;
    return { ok: true, ms, ids, detail: ids && ids.length ? ids.length + " model(s) available" : "reachable" };
  },

  PROVIDERS: {
    openrouter: {
      label: "OpenRouter (Kimi)",
      defaultModel: "moonshotai/kimi-vl-a3b-thinking",
      async call({ key, model, prompt, imageBase64, mime }) {
        const proxied = await Llm._proxy({ op: "call", provider: "openrouter", model, prompt, image_base64: imageBase64, mime, key: key || null });
        if (proxied) {
          if (proxied.ok) return proxied.text;
          throw new Error(`OpenRouter: ${proxied.error}`);
        }
        const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
          body: JSON.stringify({
            model,
            max_tokens: 700,
            messages: [{
              role: "user",
              content: [
                { type: "text", text: prompt },
                { type: "image_url", image_url: { url: `data:${mime};base64,${imageBase64}` } },
              ],
            }],
          }),
        });
        if (!r.ok) throw new Error(`OpenRouter ${r.status}: ${(await r.text()).slice(0, 300)}`);
        const j = await r.json();
        return j.choices[0].message.content;
      },
      async probe({ key, model }) {
        const proxied = await Llm._proxy({ op: "probe", provider: "openrouter", key: key || null, model });
        if (proxied) return proxied;
        try {
          return await Llm._probeModels("https://openrouter.ai/api/v1/models", { "Authorization": "Bearer " + key });
        } catch (e) {
          return { ok: false, detail: "Could not reach openrouter.ai (" + e.message + ")" };
        }
      },
    },
    ollama: {
      label: "Ollama (local)",
      defaultModel: "qwen2.5vl:latest",
      keyOptional: true,
      async call({ key, model, prompt, imageBase64, mime }) {
        const proxied = await Llm._proxy({ op: "call", provider: "ollama", model, prompt, image_base64: imageBase64, mime, key: key || null });
        if (proxied) {
          if (proxied.ok) return proxied.text;
          throw new Error(`Ollama: ${proxied.error}`);
        }
        const env = await Llm.loadEnvConfig();
        const base = (env.OLLAMA_BASE_URL || "http://localhost:11434/v1").replace(/\/+$/, "");
        const nativeBase = base.replace(/\/v1$/, "");
        const headers = { "Content-Type": "application/json" };
        if (key) headers["Authorization"] = "Bearer " + key;
        const timeoutS = Number(env.OLLAMA_TIMEOUT) > 0 ? Number(env.OLLAMA_TIMEOUT) : 1800;
        const attempt = async (url, body) => {
          const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
          const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutS * 1000) : null;
          try {
            const r = await fetch(url, {
              method: "POST",
              headers,
              signal: ctrl ? ctrl.signal : undefined,
              body: JSON.stringify(body),
            });
            if (!r.ok) throw new Error(`Ollama ${r.status}: ${(await r.text()).slice(0, 300)}`);
            return await r.json();
          } catch (e) {
            if (e.name === "AbortError") {
              throw new Error(`Ollama timed out after ${timeoutS}s (set OLLAMA_TIMEOUT in .env to change this). If the browser blocks the request, open the app via http://localhost:<port> or set OLLAMA_ORIGINS to include http://127.0.0.1:*.`, e);
            }
            throw e;
          } finally {
            if (timer) clearTimeout(timer);
          }
        };

        let nativeErr = null;
        try {
          const j = await attempt(nativeBase + "/api/chat", {
            model,
            stream: false,
            think: false,
            format: "json",
            messages: [{ role: "user", content: prompt, images: [imageBase64] }],
          });
          const msg = j.message || {};
          const text = String(msg.content || "").trim();
          if (text) return text;
          const thinking = String(msg.thinking || "").trim();
          if (thinking) return thinking.slice(-4000);
        } catch (e) {
          nativeErr = e;
        }

        const j = await attempt(base + "/chat/completions", {
          model,
          max_tokens: 2000,
          messages: [{
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: `data:${mime};base64,${imageBase64}` } },
            ],
          }],
        });
        const m = (j.choices && j.choices[0] && j.choices[0].message) || {};
        const text = String(m.content || "").trim()
          || String(m.reasoning_content || m.reasoning || "").trim().slice(-4000);
        if (!text) {
          throw new Error("Ollama returned an empty reply on both the native and the OpenAI-compatible endpoint"
            + (nativeErr ? " (native endpoint: " + nativeErr.message + ")" : "")
            + " — update Ollama (thinking models need a recent version) or pick a non-thinking vision model such as qwen2.5vl");
        }
        return text;
      },
      async probe({ key, model }) {
        const proxied = await Llm._proxy({ op: "probe", provider: "ollama", key: key || null, model });
        if (proxied) return proxied;
        const env = await Llm.loadEnvConfig();
        const base = (env.OLLAMA_BASE_URL || "http://localhost:11434/v1").replace(/\/+$/, "");
        const headers = {};
        if (key) headers["Authorization"] = "Bearer " + key;
        try {
          const res = await Llm._probeModels(base + "/models", headers);
          if (!res.ok) return res;
          if (res.ids && model && !res.ids.some((id) => id === model || id.split(":")[0] === model.split(":")[0])) {
            res.detail += ` — note: "${model}" is not installed; run: ollama pull ${model}`;
          }
          return res;
        } catch (e) {
          return { ok: false, detail: `Could not reach ${base}/models (${e.message}). Check that Ollama is running, and that the browser is allowed to call it: open this app via http://localhost:<port>, or start Ollama with OLLAMA_ORIGINS=http://127.0.0.1:* (CORS).` };
        }
      },
    },
    openai: {
      label: "OpenAI (ChatGPT)",
      defaultModel: "gpt-4o-mini",
      async call({ key, model, prompt, imageBase64, mime }) {
        const proxied = await Llm._proxy({ op: "call", provider: "openai", model, prompt, image_base64: imageBase64, mime, key: key || null });
        if (proxied) {
          if (proxied.ok) return proxied.text;
          throw new Error(`OpenAI: ${proxied.error}`);
        }
        const r = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
          body: JSON.stringify({
            model,
            max_tokens: 700,
            messages: [{
              role: "user",
              content: [
                { type: "text", text: prompt },
                { type: "image_url", image_url: { url: `data:${mime};base64,${imageBase64}` } },
              ],
            }],
          }),
        });
        if (!r.ok) throw new Error(`OpenAI ${r.status}: ${(await r.text()).slice(0, 300)}`);
        const j = await r.json();
        return j.choices[0].message.content;
      },
      async probe({ key, model }) {
        const proxied = await Llm._proxy({ op: "probe", provider: "openai", key: key || null, model });
        if (proxied) return proxied;
        try {
          return await Llm._probeModels("https://api.openai.com/v1/models", { "Authorization": "Bearer " + key });
        } catch (e) {
          return { ok: false, detail: "Could not reach api.openai.com (" + e.message + ")" };
        }
      },
    },
    anthropic: {
      label: "Anthropic (Claude)",
      defaultModel: "claude-3-5-sonnet-latest",
      async call({ key, model, prompt, imageBase64, mime }) {
        const proxied = await Llm._proxy({ op: "call", provider: "anthropic", model, prompt, image_base64: imageBase64, mime, key: key || null });
        if (proxied) {
          if (proxied.ok) return proxied.text;
          throw new Error(`Anthropic: ${proxied.error}`);
        }
        const r = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": key,
            "anthropic-version": "2023-06-01",
            "anthropic-dangerous-direct-browser-access": "true",
          },
          body: JSON.stringify({
            model,
            max_tokens: 700,
            messages: [{
              role: "user",
              content: [
                { type: "image", source: { type: "base64", media_type: mime, data: imageBase64 } },
                { type: "text", text: prompt },
              ],
            }],
          }),
        });
        if (!r.ok) throw new Error(`Anthropic ${r.status}: ${(await r.text()).slice(0, 300)}`);
        const j = await r.json();
        return j.content.map((c) => c.text || "").join("");
      },
      async probe({ key, model }) {
        const proxied = await Llm._proxy({ op: "probe", provider: "anthropic", key: key || null, model });
        if (proxied) return proxied;
        try {
          return await Llm._probeModels("https://api.anthropic.com/v1/models", { "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" });
        } catch (e) {
          return { ok: false, detail: "Could not reach api.anthropic.com (" + e.message + ")" };
        }
      },
    },
    gemini: {
      label: "Google (Gemini)",
      defaultModel: "gemini-2.0-flash",
      async call({ key, model, prompt, imageBase64, mime }) {
        const proxied = await Llm._proxy({ op: "call", provider: "gemini", model, prompt, image_base64: imageBase64, mime, key: key || null });
        if (proxied) {
          if (proxied.ok) return proxied.text;
          throw new Error(`Gemini: ${proxied.error}`);
        }
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{
              parts: [
                { text: prompt },
                { inline_data: { mime_type: mime, data: imageBase64 } },
              ],
            }],
            generationConfig: { maxOutputTokens: 700 },
          }),
        });
        if (!r.ok) throw new Error(`Gemini ${r.status}: ${(await r.text()).slice(0, 300)}`);
        const j = await r.json();
        const parts = j.candidates?.[0]?.content?.parts || [];
        return parts.map((p) => p.text || "").join("");
      },
      async probe({ key, model }) {
        const proxied = await Llm._proxy({ op: "probe", provider: "gemini", key: key || null, model });
        if (proxied) return proxied;
        try {
          return await Llm._probeModels(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
        } catch (e) {
          return { ok: false, detail: "Could not reach generativelanguage.googleapis.com (" + e.message + ")" };
        }
      },
    },
  },

  parseJson(text) {
    let t = String(text == null ? "" : text).trim();
    if (!t) throw new Error("Model returned an empty reply");
    const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fence) t = fence[1].trim();
    const start = t.indexOf("{");
    const end = t.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) {
      try { return JSON.parse(t); } catch (e) { /* fall through to the descriptive error */ }
      throw new Error("Model returned no JSON object — reply began: " + JSON.stringify(t.slice(0, 160)));
    }
    try {
      return JSON.parse(t.slice(start, end + 1));
    } catch (e) {
      throw new Error("Model reply contained invalid JSON (" + e.message + ") — reply began: " + JSON.stringify(t.slice(0, 160)));
    }
  },

  VLM_GAZE_PROMPT: `This is a frame from a webcam recording of a student watching a video on a screen in front of them.
From the face and eyes judge:
- "eyes_closed": eyes closed or nearly closed
- "looking_at_screen": head roughly oriented toward the screen/camera and eyes open
- "gaze_zone": where the gaze points on the screen in front of them — one of "up-left", "up", "up-right", "left", "center", "right", "down-left", "down", "down-right"; use "away" if the student is clearly looking off-screen; use "center" if unsure
Answer with ONLY a JSON object: {"eyes_closed": false, "looking_at_screen": true, "gaze_zone": "center", "confidence": 0.5}`,

  ZONE_CENTERS: {
    "up-left": [1 / 6, 1 / 6], "up": [0.5, 1 / 6], "up-right": [5 / 6, 1 / 6],
    "left": [1 / 6, 0.5], "center": [0.5, 0.5], "right": [5 / 6, 0.5],
    "down-left": [1 / 6, 5 / 6], "down": [0.5, 5 / 6], "down-right": [5 / 6, 5 / 6],
  },

  FRAME_PROMPT: `You are analyzing one frame of a video shown to a student, for an eye-tracking stimulus study.
Identify the distinct, salient visual objects or elements on screen (text blocks count as one element each; UI chrome does not).
For each object return:
- "name": short stable label (reuse the same label for the same object across frames)
- "bbox": its bounding box as percent of frame size: [leftPct, topPct, widthPct, heightPct]
- "moving": whether this object is something that moves/animates in a video like this
Also return "scene": a one-sentence description.
Answer with ONLY a JSON object: {"scene": "...", "objects": [{"name": "...", "bbox": [l, t, w, h], "moving": true}]}`,

  stimRadiusPx(json, fallbackPx = 22) {
    const r = json && (json.circle_radius_px != null ? json.circle_radius_px
      : json.target_radius_px != null ? json.target_radius_px : json.radius_px);
    const n = Number(r);
    return Number.isFinite(n) && n > 0 ? n : fallbackPx;
  },

  // Accept every stim-generate JSON shape. Five-circle exports already carry
  // samples[].circles maps; the grid generators (tracking, field-map) record
  // col/row/x/y per bin instead — convert those into the same circles form so
  // scoring works identically. Field-map exports also get a `visible` map
  // (object name → [startMs, endMs]) because each flashed circle exists only
  // during its own flash window, never between flashes.
  normalizeStimJson(json) {
    if (!json || !Array.isArray(json.samples) || !json.samples.length) return json;
    if (json.samples[0].circles) return json;
    const first = json.samples[0];
    if (first.col == null || first.x == null) return json;
    const events = Array.isArray(json.events) && json.events.length ? json.events : null;
    const flashName = (i) => `flash_${String(i + 1).padStart(3, "0")}`;
    const samples = json.samples.map((s) => {
      const circles = {};
      if (s.x != null && s.y != null) {
        if (events && s.event != null) circles[flashName(s.event)] = { x: s.x, y: s.y };
        else if (!events) circles.target = { x: s.x, y: s.y };
      }
      return { ...s, circles };
    });
    const visible = {};
    if (events) {
      for (const e of events) visible[flashName(e.index)] = [e.onset_s * 1000, e.offset_s * 1000];
      // A very short flash can fall between sample bins; give every event at
      // least one bin so its object exists for scoring.
      const seen = new Set(samples.flatMap((s) => Object.keys(s.circles)));
      for (const e of events) {
        const name = flashName(e.index);
        if (!seen.has(name)) {
          samples.push({ time_s: e.onset_s, circles: { [name]: { x: e.x, y: e.y } } });
        }
      }
      samples.sort((a, b) => a.time_s - b.time_s);
    }
    return { ...json, samples, ...(events ? { visible } : {}) };
  },

  stimPositionAt(json, name, tSec) {
    const samples = json.samples || [];
    if (!samples.length) return null;
    const at = (s) => {
      const c = s.circles && s.circles[name];
      return c ? { x: c.x, y: c.y } : null;
    };
    if (tSec <= samples[0].time_s) return at(samples[0]);
    const last = samples[samples.length - 1];
    if (tSec >= last.time_s) return at(last);
    let lo = 0;
    let hi = samples.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (samples[mid].time_s <= tSec) lo = mid;
      else hi = mid;
    }
    const a = samples[lo];
    const b = samples[hi];
    const ca = at(a);
    const cb = at(b);
    if (!ca || !cb) return ca || cb;
    const f = (tSec - a.time_s) / Math.max(1e-9, b.time_s - a.time_s);
    return { x: ca.x + (cb.x - ca.x) * f, y: ca.y + (cb.y - ca.y) * f };
  },

  scoreGroundTruth(json, gazeSamples, opts = {}) {
    if (!json || !Array.isArray(json.samples) || !json.samples.length) {
      throw new Error("Stimulus JSON has no samples array.");
    }
    const radiusPx = opts.radiusPx || this.stimRadiusPx(json);
    const width = Number(json.width) || 1920;
    const height = Number(json.height) || 1080;
    const names = [...new Set(json.samples.flatMap((s) => Object.keys(s.circles || {})))];
    if (!names.length) throw new Error("Stimulus JSON samples have no circles.");
    const first = json.samples[0];
    const last = json.samples[json.samples.length - 1];
    const t0Ms = first.time_s * 1000;
    const tEndMs = last.time_s * 1000;
    const trackingThreshold = opts.trackingThreshold || 0.4;

    const gaze = gazeSamples.filter(
      (s) => s.face && isFinite(s.x) && isFinite(s.y) && s.t >= t0Ms && s.t <= tEndMs
    );

    const stats = {};
    for (const n of names) stats[n] = { hits: 0, total: 0, firstHitMs: null };
    const visible = json.visible || null;
    const assignments = [];
    for (const g of gaze) {
      const tSec = g.t / 1000;
      const gx = g.x * width;
      const gy = g.y * height;
      let best = null;
      const inside = [];
      const considered = [];
      for (const name of names) {
        const win = visible && visible[name];
        if (win && (g.t < win[0] || g.t > win[1])) continue;
        const p = this.stimPositionAt(json, name, tSec);
        if (!p) continue;
        considered.push(name);
        const distPx = Math.hypot(p.x - gx, p.y - gy);
        if (!best || distPx < best.distPx) best = { name, distPx };
        if (distPx <= radiusPx) inside.push(name);
      }
      for (const n of considered) {
        stats[n].total += 1;
        if (inside.indexOf(n) !== -1) {
          stats[n].hits += 1;
          if (stats[n].firstHitMs == null) stats[n].firstHitMs = g.t;
        }
      }
      assignments.push({
        tMs: Math.round(g.t),
        x: g.x,
        y: g.y,
        nearestObject: best ? best.name : null,
        nearestDistPx: best ? Math.round(best.distPx) : null,
        onObject: inside.join("|") || "",
      });
    }

    const stimuli = names.map((name) => {
      const st = stats[name];
      const pct = st.total ? st.hits / st.total : 0;
      return {
        name,
        startMs: Math.round(t0Ms),
        endMs: Math.round(tEndMs),
        durMs: Math.round(tEndMs - t0Ms),
        bbox: null,
        moving: true,
        groundTruth: true,
        gazeSamples: st.total,
        gazeOnObjectPct: pct,
        tracked: st.total > 0 && pct >= trackingThreshold,
        seen: st.hits > 0,
        firstHitMs: st.firstHitMs,
      };
    });

    return {
      stimuli,
      reappearances: [],
      assignments,
      meta: {
        source: "stim-generate",
        videoFile: json.video_file || null,
        width,
        height,
        radiusPx,
        sampleIntervalS: json.sample_interval_s || null,
        bins: json.samples.length,
        t0Ms: Math.round(t0Ms),
        tEndMs: Math.round(tEndMs),
        gazeSamples: gaze.length,
      },
    };
  },

  summarizeGroundTruth(scores) {
    const m = scores.meta || {};
    const lines = [];
    lines.push(
      `Ground-truth scoring from stim-generate JSON (${m.bins} bins at ${m.sampleIntervalS}s, radius ${m.radiusPx}px; ${m.gazeSamples} gaze samples matched).`
    );
    const tracked = scores.stimuli.filter((s) => s.tracked);
    lines.push(
      `Objects tracked (\u226540% of gaze within the true object position while visible): ${tracked.length}${tracked.length ? " \u2014 " + tracked.map((s) => s.name).join(", ") : ""}.`
    );
    const firstHits = scores.stimuli.filter((s) => s.firstHitMs != null);
    if (firstHits.length) {
      const parts = firstHits
        .slice()
        .sort((a, b) => a.firstHitMs - b.firstHitMs)
        .map((s) => `${s.name} ${(s.firstHitMs / 1000).toFixed(1)}s`);
      lines.push(`Time to first look per object: ${parts.join("; ")}.`);
    } else {
      lines.push("No gaze samples landed on any object \u2014 check that the gaze CSV covers the stimulus video times.");
    }
    lines.push("");
    lines.push("Re-appearance scoring is not applicable: stim-generate stimuli are continuously visible. Use the vision-LLM path below for videos with disappearing objects.");
    return lines.join("\n");
  },

  buildStimulusTimeline(frameAnalyses, mergeToleranceMs = 1500) {
    const objects = [];
    for (const fa of frameAnalyses) {
      if (!fa.analysis || !Array.isArray(fa.analysis.objects)) continue;
      for (const o of fa.analysis.objects) {
        if (!o || !o.name || !Array.isArray(o.bbox) || o.bbox.length < 4) continue;
        objects.push({
          name: String(o.name).toLowerCase().trim(),
          t: fa.tMs,
          bbox: o.bbox.map((v) => Math.max(0, Math.min(100, v)) / 100),
          moving: !!o.moving,
        });
      }
    }
    objects.sort((a, b) => a.t - b.t);
    const intervals = [];
    for (const o of objects) {
      const prev = intervals.find(
        (iv) => iv.name === o.name && !iv.closed && o.t - iv.endMs <= mergeToleranceMs
      );
      if (prev) {
        prev.endMs = o.t;
        prev.frames.push(o);
      } else {
        intervals.push({ name: o.name, startMs: o.t, endMs: o.t, moving: o.moving, closed: false, frames: [o] });
      }
    }
    for (const iv of intervals) {
      iv.closed = true;
      const med = (arr) => arr.sort((a, b) => a - b)[Math.floor(arr.length / 2)];
      iv.bbox = [
        med(iv.frames.map((f) => f.bbox[0])),
        med(iv.frames.map((f) => f.bbox[1])),
        med(iv.frames.map((f) => f.bbox[2])),
        med(iv.frames.map((f) => f.bbox[3])),
      ];
      delete iv.frames;
    }
    intervals.sort((a, b) => a.startMs - b.startMs);

    const reappearances = [];
    const byName = {};
    for (const iv of intervals) (byName[iv.name] = byName[iv.name] || []).push(iv);
    for (const [name, list] of Object.entries(byName)) {
      for (let k = 1; k < list.length; k++) {
        const gap = list[k].startMs - list[k - 1].endMs;
        if (gap >= 3000) {
          reappearances.push({
            name,
            onsetMs: list[k].startMs,
            gapMs: gap,
            interval: list[k],
            distractors: intervals.filter(
              (iv) => iv !== list[k] && iv.startMs <= list[k].startMs && iv.endMs >= list[k].startMs
            ).map((iv) => iv.name),
          });
        }
      }
    }
    return { intervals, reappearances, sceneByFrame: frameAnalyses };
  },

  inBbox(x, y, bbox, pad = 0.01) {
    const [l, t, w, h] = bbox;
    return x >= l - pad && x <= l + w + pad && y >= t - pad && y <= t + h + pad;
  },

  scoreStimuli(timeline, gazeSamples, opts = {}) {
    const gaze = gazeSamples.filter((s) => s.face && s.x != null);
    const latencyWindowMs = opts.latencyWindowMs || 5000;

    const results = timeline.intervals.map((iv) => {
      const inWin = gaze.filter((g) => g.t >= iv.startMs && g.t <= iv.endMs);
      const hits = inWin.filter((g) => Llm.inBbox(g.x, g.y, iv.bbox)).length;
      const pct = inWin.length ? hits / inWin.length : 0;
      return {
        name: iv.name,
        startMs: iv.startMs,
        endMs: iv.endMs,
        durMs: iv.endMs - iv.startMs,
        bbox: iv.bbox,
        moving: iv.moving,
        gazeSamples: inWin.length,
        gazeOnObjectPct: pct,
        tracked: iv.moving && pct >= (opts.trackingThreshold || 0.4),
        seen: inWin.length > 0 && pct > 0.02,
      };
    });

    const reappearances = timeline.reappearances.map((ev) => {
      const target = ev.interval;
      const after = gaze
        .filter((g) => g.t >= ev.onsetMs && g.t <= ev.onsetMs + latencyWindowMs)
        .sort((a, b) => a.t - b.t);
      let latencyMs = null;
      for (const g of after) {
        if (Llm.inBbox(g.x, g.y, target.bbox, 0.02)) { latencyMs = g.t - ev.onsetMs; break; }
      }
      let firstLook = null;
      const present = [{ name: ev.name, bbox: target.bbox }].concat(
        ev.distractors.map((d) => {
          const iv = timeline.intervals.find((x) => x.name === d && x.startMs <= ev.onsetMs && x.endMs >= ev.onsetMs);
          return iv ? { name: d, bbox: iv.bbox } : null;
        }).filter(Boolean)
      );
      for (const g of after) {
        const hit = present.find((p) => Llm.inBbox(g.x, g.y, p.bbox, 0.02));
        if (hit) { firstLook = hit.name; break; }
      }
      return {
        name: ev.name,
        onsetMs: ev.onsetMs,
        gapMs: ev.gapMs,
        distractors: ev.distractors,
        selectedSameObject: latencyMs != null,
        latencyMs,
        firstLook,
      };
    });

    return { stimuli: results, reappearances };
  },

  summarize(scores) {
    const { stimuli, reappearances } = scores;
    const lines = [];
    const seen = stimuli.filter((s) => s.seen).length;
    lines.push(`Stimulus intervals detected: ${stimuli.length} (${seen} received gaze).`);
    const tracked = stimuli.filter((s) => s.tracked);
    lines.push(`Moving stimuli tracked (≥40% of gaze on object while visible): ${tracked.length}${tracked.length ? " — " + tracked.map((s) => s.name).join(", ") : ""}.`);
    lines.push("");
    lines.push("Re-appearances after a break (recognition / selection):");
    if (!reappearances.length) {
      lines.push("  • None detected.");
    } else {
      for (const r of reappearances) {
        const lat = r.latencyMs != null ? (r.latencyMs / 1000).toFixed(1) + "s" : "no look within 5s";
        const first = r.firstLook ? `first look went to "${r.firstLook}"` : "no object of interest was fixated first";
        lines.push(`  • "${r.name}" reappeared after ${(r.gapMs / 1000).toFixed(1)}s — same object re-selected: ${r.selectedSameObject ? "YES" : "no"} (latency ${lat}; ${first}).`);
      }
    }
    return lines.join("\n");
  },
};

if (typeof window !== "undefined") window.Llm = Llm;
