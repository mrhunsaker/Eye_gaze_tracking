window.Sessions = (function () {
  "use strict";

  let cfgPromise = null;

  // Offline cache: register the service worker (localhost only, after first load).
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator && location.hostname === "127.0.0.1") {
    try { navigator.serviceWorker.register("sw.js").catch(() => {}); } catch (e) { /* ignore */ }
  }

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

  function toast(message, kind) {
    if (typeof document === "undefined" || !document.body) return;
    let holder = document.getElementById("eg-toast-holder");
    if (!holder) {
      holder = document.createElement("div");
      holder.id = "eg-toast-holder";
      holder.setAttribute("role", "status");
      holder.setAttribute("aria-live", "polite");
      document.body.appendChild(holder);
    }
    const item = document.createElement("div");
    item.className = "eg-toast" + (kind === "err" ? " eg-toast-err" : "");
    const icon = document.createElement("span");
    icon.className = "eg-toast-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = kind === "err" ? "!" : "✔";
    const msg = document.createElement("span");
    msg.className = "eg-toast-msg";
    msg.textContent = message;
    const close = document.createElement("button");
    close.className = "eg-toast-close";
    close.type = "button";
    close.setAttribute("aria-label", "Dismiss save confirmation");
    close.textContent = "×";
    const kill = () => { if (item.parentNode) item.parentNode.removeChild(item); };
    close.addEventListener("click", kill);
    item.appendChild(icon);
    item.appendChild(msg);
    item.appendChild(close);
    holder.appendChild(item);
    while (holder.children.length > 4) holder.removeChild(holder.firstChild);
    setTimeout(kill, 8000);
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
          toast("Saved " + fname + " to " + where);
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
    toast("Downloaded " + fname + " — check your Downloads folder (the local save folder is unavailable)", "err");
    if (onSaved) onSaved("Downloaded " + fname + " — the local save folder is unavailable (check the browser's Downloads folder)", fname);
    return { saved: false };
  }

  async function openFolder(which, sessionDir) {
    if (!which) which = "data";
    try {
      const params = new URLSearchParams({ which });
      if (which === "session" && sessionDir) params.set("session", sanitize(sessionDir));
      const res = await fetch("/open-folder?" + params.toString(), { cache: "no-store" });
      const j = await res.json().catch(() => null);
      if (res.ok && j && j.ok) {
        toast("Opened " + j.opened);
        return { opened: true, path: j.opened };
      }
      toast((j && j.error) ? j.error : "Could not open the folder (local server unavailable)", "err");
    } catch (e) {
      toast("Opening folders needs the local server (uv run serve.py) — unavailable on this page", "err");
    }
    return { opened: false };
  }

  return { stamp, sanitize, config, analysisFolder, save, openFolder, toast };
})();
