window.Sessions = (function () {
  "use strict";

  let cfgPromise = null;

  const pad = (n, w) => String(n).padStart(w, "0");

  function stamp() {
    const t = typeof performance !== "undefined" && isFinite(performance.timeOrigin)
      ? performance.timeOrigin + performance.now()
      : Date.now();
    const ms = Math.floor(t);
    const us = Math.max(0, Math.min(999999, Math.floor((t - ms) * 1000)));
    const d = new Date(ms);
    return "" + d.getUTCFullYear() + pad(d.getUTCMonth() + 1, 2) + pad(d.getUTCDate(), 2) +
      pad(d.getUTCHours(), 2) + pad(d.getUTCMinutes(), 2) + pad(d.getUTCSeconds(), 2) + pad(us, 6);
  }

  function sanitize(raw) {
    return String(raw || "")
      .replace(/[^A-Za-z0-9._ -]/g, "_")
      .replace(/^[. ]+|[. ]+$/g, "")
      .replace(/ /g, "_")
      .replace(/_+/g, "_")
      .slice(0, 120);
  }

  function config() {
    if (!cfgPromise) {
      cfgPromise = fetch("/save-config", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
    }
    return cfgPromise;
  }

  function analysisFolder() {
    if (!analysisFolder.name_) analysisFolder.name_ = "analysis_" + stamp();
    return analysisFolder.name_;
  }

  async function save(name, blob, sessionDir, onSaved) {
    const fname = sanitize(name);
    if (!fname) return { saved: false };
    let dir = null;
    try {
      const cfg = await config();
      if (cfg && cfg.base) {
        dir = sanitize(sessionDir) || analysisFolder();
        const res = await fetch(
          "/save?session=" + encodeURIComponent(dir) + "&name=" + encodeURIComponent(fname),
          {
            method: "POST",
            headers: { "Content-Type": "application/octet-stream", "X-EyeGaze-Save": "1" },
            body: blob,
          }
        );
        if (res.ok) {
          const j = await res.json().catch(() => null);
          const where = j && j.dir ? j.dir : "the eye-gaze-tracking folder";
          if (onSaved) onSaved("Saved to " + where, where);
          return { saved: true, dir: where };
        }
      }
    } catch (e) {
      dir = null;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fname;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    if (onSaved) onSaved("Downloaded " + fname + " — the local save folder is unavailable (check the browser's Downloads folder)", fname);
    return { saved: false };
  }

  return { stamp, sanitize, config, analysisFolder, save };
})();
