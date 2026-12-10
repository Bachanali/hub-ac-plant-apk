/* ================================================================
   alarm-popup.js — plant-wide fault alert system.
   Runs on every page (loaded from base.html) so an operator sees a new
   fault the instant it happens, no matter what screen they're on.
   ================================================================ */
(function () {
  const POLL_MS = 3000;
  const MAX_CARDS = 4;
  const seen = new Set();     // alarm keys already popped up this session
  const cards = new Map();    // key -> DOM node, so we can update / remove live
  let baseTitle = null;
  let flashOn = false;
  let flashTimer = null;
  let audioCtx = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function fmtDur(s) {
    s = Math.max(0, parseInt(s) || 0);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    if (h) return `${h}h ${m}m`;
    if (m) return `${m}m ${sec}s`;
    return `${sec}s`;
  }
  function key(a) {
    return `${a.device_id}::${a.tag}::${a.since || ""}`;
  }

  /* ---- a short, unmistakable two-tone chime — no audio file needed ---- */
  function chime() {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
      const t0 = audioCtx.currentTime;
      [[880, 0], [660, 0.14]].forEach(([freq, delay]) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "square";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, t0 + delay);
        gain.gain.exponentialRampToValueAtTime(0.11, t0 + delay + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + delay + 0.13);
        osc.connect(gain).connect(audioCtx.destination);
        osc.start(t0 + delay);
        osc.stop(t0 + delay + 0.15);
      });
    } catch (e) { /* autoplay blocked before any user gesture — silent, no crash */ }
  }

  /* ---- screen-edge flash so a fault is visible even at a glance ---- */
  function screenFlash() {
    let bar = document.getElementById("alarmFlashBar");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "alarmFlashBar";
      document.body.appendChild(bar);
    }
    bar.classList.remove("go");
    void bar.offsetWidth;
    bar.classList.add("go");
  }

  /* ---- tab title blink + favicon badge while any fault is active ---- */
  function setTabAlarm(active) {
    if (active) {
      if (baseTitle === null) baseTitle = document.title;
      if (!flashTimer) {
        flashTimer = setInterval(() => {
          flashOn = !flashOn;
          document.title = flashOn ? "⚠ FAULT — " + baseTitle : baseTitle;
        }, 1000);
      }
      badgeFavicon(true);
    } else {
      if (flashTimer) { clearInterval(flashTimer); flashTimer = null; }
      if (baseTitle !== null) document.title = baseTitle;
      badgeFavicon(false);
    }
  }

  let _faviconBase = null;
  function badgeFavicon(on) {
    const link = document.getElementById("favicon");
    if (!link) return;
    if (_faviconBase === null) _faviconBase = link.getAttribute("href");
    if (!on) { link.setAttribute("href", _faviconBase); return; }
    try {
      const img = new Image();
      img.onload = () => {
        const size = 48;
        const cv = document.createElement("canvas");
        cv.width = size; cv.height = size;
        const ctx = cv.getContext("2d");
        ctx.drawImage(img, 0, 0, size, size);
        ctx.beginPath();
        ctx.arc(size - 10, size - 10, 10, 0, Math.PI * 2);
        ctx.fillStyle = "#e02424";
        ctx.fill();
        ctx.lineWidth = 3; ctx.strokeStyle = "#fff"; ctx.stroke();
        link.setAttribute("href", cv.toDataURL("image/png"));
      };
      img.onerror = () => {};
      img.src = _faviconBase;
    } catch (e) {}
  }

  /* ---- the popup stack, top-right of the viewport ---- */
  function stack() {
    let el = document.getElementById("alarmStack");
    if (!el) {
      el = document.createElement("div");
      el.id = "alarmStack";
      document.body.appendChild(el);
    }
    return el;
  }

  function renderCard(a) {
    const card = document.createElement("div");
    card.className = "alarm-card";
    card.dataset.key = key(a);
    const valTxt = a.value != null ? `<b>${Number(a.value).toFixed(1)}</b>` : "";
    card.innerHTML = `
      <div class="ac-top">
        <span class="ac-badge">⚠ NEW FAULT</span>
        <button class="ac-x" title="Dismiss" onclick="this.closest('.alarm-card').remove()">✕</button>
      </div>
      <div class="ac-dept">${a.plant ? esc(a.plant) + " › " : ""}${esc(a.department || "")}</div>
      <div class="ac-drive">${esc(a.device || "")}</div>
      <div class="ac-fault">${esc((a.label || "").replace(a.device || "", "").trim() || a.label || a.tag)} ${valTxt}</div>
      <div class="ac-foot">
        <span class="ac-since" data-since="${esc(a.since || "")}" data-base="${a.duration_s != null ? Number(a.duration_s) : ""}" data-at="${Date.now()}">${window.faultClockText ? faultClockText(a.since, a.duration_s) : fmtDur(a.duration_s) + " ago"}</span>
        <a class="ac-view" href="/device/${a.device_id}">View drive →</a>
      </div>`;
    return card;
  }

  function addPopup(a) {
    const k = key(a);
    if (cards.has(k)) return;
    const el = renderCard(a);
    stack().prepend(el);
    cards.set(k, el);
    requestAnimationFrame(() => el.classList.add("in"));

    // Trim the stack — oldest excess cards collapse away quietly.
    const all = [...stack().children];
    all.slice(MAX_CARDS).forEach(c => c.remove());
  }

  function removePopup(k) {
    const el = cards.get(k);
    if (el) { el.classList.add("out"); setTimeout(() => el.remove(), 220); }
    cards.delete(k);
  }

  /* ---- live "time since" ticking on visible cards ---- */
  function tickTimers() {
    // Tick from the SERVER's duration at fetch + elapsed client time, so the
    // popup shows exactly the same fault time as the department / drive cards
    // even when this PC's clock is off.
    document.querySelectorAll(".ac-since[data-base]").forEach(el => {
      const base = Number(el.dataset.base), at = Number(el.dataset.at);
      if (!isFinite(base) || !isFinite(at)) return;
      const d = base + (Date.now() - at) / 1000;
      el.textContent = window.faultClockText ? faultClockText(el.dataset.since, d)
                       : fmtDur(d) + " ago";
    });
  }

  async function poll() {
    try {
      const j = await fetch("/api/alarms/active", { cache: "no-store" }).then(r => r.json());
      const active = j.active || [];
      const liveKeys = new Set(active.map(key));

      // New faults this operator hasn't seen → pop up, chime, flash.
      let hasNew = false;
      active.forEach(a => {
        const k = key(a);
        if (!seen.has(k)) {
          seen.add(k);
          addPopup(a);
          hasNew = true;
        }
      });
      if (hasNew) { chime(); screenFlash(); }

      // Faults that cleared → drop their card if still shown.
      [...cards.keys()].forEach(k => { if (!liveKeys.has(k)) removePopup(k); });

      setTabAlarm(active.length > 0);
    } catch (e) { /* transient network hiccup — try again next tick */ }
  }

  document.addEventListener("DOMContentLoaded", () => {
    poll();
    setInterval(poll, POLL_MS);
    setInterval(tickTimers, 1000);
    // Browsers allow audio once the user has interacted with the page at all.
    const unlock = () => { chime.unlocked = true; document.removeEventListener("click", unlock); };
    document.addEventListener("click", unlock, { once: true });
  });
})();
