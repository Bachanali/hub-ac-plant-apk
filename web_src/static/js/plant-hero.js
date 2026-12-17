/* ==================================================================
   plant-hero.js — the global Plant Overview band, on every page
   except the dashboard (which keeps its own plant-filter-aware copy
   and is detected via #deptGrid). Polls the same summary endpoint
   the dashboard uses and feeds the gv-* elements in base.html.
   ================================================================== */
(function () {
  const POLL_MS = 3000, HLEN = 40;
  const hist = { kw: [], amp: [] };
  const peak = { kw: 0, amp: 0 };
  let timer = null;

  const set = (id, v) => {
    const e = document.getElementById(id);
    if (e) e.textContent = v;
  };

  function sparkInto(id, vals, colour) {
    const svg = document.getElementById(id);
    if (!svg) return;
    if (!vals || vals.length < 2) { svg.innerHTML = ""; return; }
    const max = Math.max(...vals, 1), min = Math.min(...vals, 0);
    const span = (max - min) || 1;
    const step = 120 / (vals.length - 1);
    const pts = vals.map((v, i) =>
      `${(i * step).toFixed(1)},${(24 - ((v - min) / span) * 22).toFixed(1)}`).join(" ");
    svg.innerHTML =
      `<polyline points="${pts}" fill="none" stroke="${colour}" stroke-width="1.8"
                 stroke-linejoin="round" stroke-linecap="round" opacity=".9"/>`;
  }

  // same trend maths as the dashboard so both bands read alike
  function trend(id, arr, cur) {
    const el = document.getElementById(id);
    if (!el) return;
    if (arr.length < 6) { el.className = "ph-trend"; el.textContent = ""; return; }
    const past = arr[Math.max(0, arr.length - 30)];
    const diff = cur - past;
    const pct = past > 0 ? (diff / past) * 100 : 0;
    const dir = Math.abs(pct) < 1.5 ? "flat" : (pct > 0 ? "up" : "down");
    el.className = "ph-trend " + dir;
    el.textContent = dir === "flat" ? "steady"
      : `${pct > 0 ? "\u25b2" : "\u25bc"} ${Math.abs(pct).toFixed(0)}%`;
  }

  function render(j) {
    const rows = j.departments || [];
    let kw = 0, amp = 0, drives = 0, running = 0, stopped = 0,
        faulted = 0, offline = 0, disabled = 0;
    rows.forEach(d => {
      kw       += Number(d.kw)       || 0;
      amp      += Number(d.amp)      || 0;
      drives   += Number(d.total)    || 0;
      running  += Number(d.running)  || 0;
      stopped  += Number(d.stopped)  || 0;
      faulted  += Number(d.faulted)  || 0;
      offline  += Number(d.offline)  || 0;
      disabled += Number(d.disabled) || 0;
    });
    kw = Number(kw.toFixed(2));
    amp = Number(amp.toFixed(1));

    set("gvKw", kw.toFixed(1));
    set("gvAmp", amp.toFixed(1));
    peak.kw = Math.max(peak.kw, kw);
    peak.amp = Math.max(peak.amp, amp);
    set("gvPeakKw", peak.kw ? `\u00b7 peak ${peak.kw.toFixed(1)}` : "");
    set("gvPeakAmp", peak.amp ? `\u00b7 peak ${peak.amp.toFixed(1)}` : "");

    hist.kw.push(kw); if (hist.kw.length > HLEN) hist.kw.shift();
    hist.amp.push(amp); if (hist.amp.length > HLEN) hist.amp.shift();
    sparkInto("gvSparkKw", hist.kw, "#34d399");
    sparkInto("gvSparkAmp", hist.amp, "#38bdf8");
    trend("gvTrendKw", hist.kw, kw);
    trend("gvTrendAmp", hist.amp, amp);

    const act = drives - disabled;   // disabled drives can never run
    set("gvAvailPct", act > 0 ? String(Math.round((running / act) * 100)) : "\u2014");
    set("gvDrives", drives);
    set("gvRun", running);
    set("gvStop", stopped);
    set("gvFault", faulted);
    set("gvOff", offline);
    set("gvDis", disabled);
    set("gvDepts", rows.length);

    const bar = document.getElementById("gvAvailBar");
    // sized against the ACTIVE fleet (act = drives - disabled, already
    // computed above) so the bar reaches full at 100% availability
    if (bar && act) {
      const pc = n => ((n / act) * 100).toFixed(2) + "%";
      const segs = bar.querySelectorAll(".seg");
      const tip = (l, n) => `${l}: ${n} of ${act} active drives`;
      if (segs[0]) { segs[0].style.width = pc(running);  segs[0].title = tip("Running", running); }
      if (segs[1]) { segs[1].style.width = pc(stopped);  segs[1].title = tip("Stopped", stopped); }
      if (segs[2]) { segs[2].style.width = pc(faulted); segs[2].title = tip("Faulted", faulted); }
      if (segs[3]) { segs[3].style.width = pc(offline); segs[3].title = tip("Offline", offline); }
    }

    const now = new Date();
    set("gvClock", now.toLocaleTimeString(undefined, { hour12: false }));
    set("gvDate", now.toLocaleDateString(undefined,
      { weekday: "short", day: "2-digit", month: "short" }));
  }

  let _busy = false;
  async function poll() {
    if (_busy) return;
    _busy = true;
    try {
      const j = await fetch("/api/departments/vfd-summary",
        { cache: "no-store" }).then(r => r.json());
      render(j);
    } catch (e) { /* keep the last reading on a transient hiccup */ }
    finally { _busy = false; }
  }

  document.addEventListener("DOMContentLoaded", () => {
    // The dashboard has its own filter-aware band — don't double it up.
    if (document.getElementById("deptGrid")) return;
    const wrap = document.getElementById("gvWrap");
    if (!wrap) return;
    wrap.style.display = "";
    if (timer) { clearInterval(timer); timer = null; }
    poll();
    timer = setInterval(poll, POLL_MS);
  });

  window.addEventListener("beforeunload", () => {
    if (timer) clearInterval(timer);
  });
})();
