/* Department overview — one card per department with summed kW / A,
   live fault list, drag ordering (admin), and drill-down on click. */
(function () {
  let DEPTS = [], CAN_EDIT = false, ARRANGING = false, timer = null, dragEl = null;

  // Plant filter (Plant → Department → Drive). PLANTS/DEPT_PLANT are loaded
  // once at start; PLANT_SEL is the selected plant id ("" = all plants).
  let PLANTS = [], DEPT_PLANT = {}, PLANT_SEL = "";

  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (v, d) => { const n = Number(v); return isFinite(n) ? n.toFixed(d) : "—"; };
  const fmtDur = (s) => {
    s = Math.max(0, parseInt(s) || 0);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    if (h) return `${h}h ${m}m`;
    if (m) return `${m}m ${sec}s`;
    return `${sec}s`;
  };

  // Donut of drive states — the department's health at a glance.
  function donut(d) {
    const C = 2 * Math.PI * 26;
    const total = Math.max(d.total, 1);
    const segs = [
      { n: d.running, c: "#0e9f6e" },
      { n: d.faulted, c: "#e02424" },
      { n: d.stopped, c: "#94a3b8" },
      { n: d.offline, c: "#d5dbe4" },
    ].filter(s => s.n > 0);
    let off = 0;
    const rings = segs.map(sg => {
      const len = (sg.n / total) * C;
      const el = `<circle cx="34" cy="34" r="26" fill="none" stroke="${sg.c}"
        stroke-width="9" stroke-dasharray="${len - 1.5} ${C - len + 1.5}"
        stroke-dashoffset="${-off}" transform="rotate(-90 34 34)"/>`;
      off += len;
      return el;
    }).join("");
    return `<div class="dc-donut">
      <svg viewBox="0 0 68 68">
        <circle cx="34" cy="34" r="26" fill="none" stroke="#eef2f7" stroke-width="9"/>
        ${rings}
      </svg>
      <div class="dc-donut-txt"><span>${d.total}</span><i>drives</i></div>
    </div>`;
  }

  function seg(colour, n, total) {
    if (!n || !total) return "";
    return `<span style="width:${((n / total) * 100).toFixed(2)}%;background:${colour}"></span>`;
  }

  // A count that takes you straight to those drives.
  function count(d, label, value, state, colour) {
    const url = `/vfd_monitor?department=${encodeURIComponent(d.department)}&state=${state}`;
    return `<button class="dc-count" onclick="goState(event,'${url.replace(/'/g, "\\'")}')"
              title="Show ${label.toLowerCase()} drives in ${esc(d.department)}">
        <span class="c">${label}</span>
        <span class="n" style="color:${colour}">${value}</span>
      </button>`;
  }

  window.goState = function (e, url) {
    e.stopPropagation();          // don't also trigger the card's own click
    if (ARRANGING) return;
    location.href = url;
  };

  // Each department keeps its own short load history.
  const DH = (window._deptHist = window._deptHist || {});
  function pushDept(name, kw) {
    const a = (DH[name] = DH[name] || []);
    a.push(Number(kw) || 0);
    if (a.length > 40) a.shift();
    return a;
  }
  function miniSpark(vals, colour) {
    if (!vals || vals.length < 2) return `<svg class="dc-spark" viewBox="0 0 120 24"></svg>`;
    const max = Math.max(...vals, 1), min = Math.min(...vals, 0);
    const span = (max - min) || 1;
    const step = 120 / (vals.length - 1);
    const pts = vals.map((v, i) =>
      `${(i * step).toFixed(1)},${(22 - ((v - min) / span) * 20).toFixed(1)}`).join(" ");
    return `<svg class="dc-spark" viewBox="0 0 120 24" preserveAspectRatio="none">
      <polyline points="${pts}" fill="none" stroke="${colour}" stroke-width="1.6"
                stroke-linejoin="round" stroke-linecap="round" opacity=".8"/>
    </svg>`;
  }

  function cardInner(d) {
    const hasFault = d.faulted > 0;

    // Load bars are relative to this department's own peak, so each card shows
    // how hard it is working against its own normal.
    const pk = (window._deptPeak = window._deptPeak || {});
    const p = pk[d.department] = {
      kw:  Math.max(d.kw,  (pk[d.department] || {}).kw  || 0, 1),
      amp: Math.max(d.amp, (pk[d.department] || {}).amp || 0, 1),
    };
    const kwPct  = Math.min(100, (d.kw  / p.kw)  * 100);
    const ampPct = Math.min(100, (d.amp / p.amp) * 100);
    const pill = hasFault ? `${d.faulted} FAULT${d.faulted > 1 ? "S" : ""}`
                          : (d.total > 0 && d.offline === d.total ? "ALL OFFLINE" : `${d.running} RUNNING`);

    // The fault zone is rendered on every card with a fixed height, so a fault
    // appearing or clearing never changes card height, never re-flows the grid
    // and never moves the load-trend / counts rows of its neighbours. Only the
    // top fault is listed (the rest are counted inline) so the strip stays one
    // line tall — every other fault is still in the alarm popup / alarm log.
    const showFault = hasFault && d.faults.length > 0;
    const faultBlock = `
      <div class="dc-faults${showFault ? "" : " is-clear"}">
        ${showFault ? (() => {
          const f = d.faults[0];
          const val = (f.value != null) ? ` <b class="fx-val">${num(f.value, 1)}</b>` : "";
          const durTxt = window.faultClockText ? faultClockText(f.since, f.duration_s)
            : (f.duration_s != null ? fmtDur(f.duration_s) : "");
          const dur = durTxt ? `<span class="fx-dur">${durTxt}</span>` : "";
          const more = d.faults.length > 1
            ? `<span class="dc-more" title="${d.faults.length - 1} more fault(s) in this department">+${d.faults.length - 1} more</span>` : "";
          const full = `${f.drive} — ${f.fault}${f.value != null ? " " + num(f.value, 1) : ""}`;
          return `<div class="dc-fault-row" title="${esc(full)}"
            onclick="event.stopPropagation();location.href='/device/${f.device_id}'">
            <span class="fd">${esc(f.drive)}</span>
            <span class="fx">${esc(f.fault)}${val}</span>
            ${dur}${more}
          </div>`;
        })() : `<span class="dc-clear">No active faults</span>`}
      </div>`;

    return `
      <div class="dc-head">
        <div style="min-width:0">
          <div class="dc-name truncate" title="${esc(d.department)}">${esc(d.department)}</div>
          <div class="dc-sub">${d.total} drive${d.total === 1 ? "" : "s"}</div>
        </div>
        ${d._rank === 1 && d.kw > 0 ? '<span class="dc-rank">TOP LOAD</span>' : ""}
        <span class="dc-pill">${pill}</span>
      </div>

      <div class="dc-availbar" title="Running ${d.running} · Stopped ${d.stopped} · Faulted ${d.faulted} · Offline ${d.offline}">
        ${seg("#0e9f6e", d.running, d.total)}${seg("#94a3b8", d.stopped, d.total)}
        ${seg("#e02424", d.faulted, d.total)}${seg("#cbd5e1", d.offline, d.total)}
      </div>

      <div class="dc-body">
        ${donut(d)}
        <div class="dc-metrics">
          <div class="dc-metric">
            <div class="dc-mrow">
              <span class="dc-big" style="color:#047857">${num(d.kw, 1)}</span>
              <span class="dc-unit">kW</span>
            </div>
            <div class="dc-bar"><span style="width:${kwPct.toFixed(0)}%;background:#0e9f6e"></span></div>
            <div class="dc-cap">Total power</div>
            <div class="dc-share">${d._share != null ? d._share.toFixed(0) + "% of plant" : ""}</div>
          </div>
          <div class="dc-metric">
            <div class="dc-mrow">
              <span class="dc-big" style="color:#0e7490">${num(d.amp, 1)}</span>
              <span class="dc-unit">A</span>
            </div>
            <div class="dc-bar"><span style="width:${ampPct.toFixed(0)}%;background:#0e7490"></span></div>
            <div class="dc-cap">Total current</div>
          </div>
        </div>
      </div>

      <div class="dc-trend">
        <span class="dt-l">Load trend</span>
        ${miniSpark(pushDept(d.department, d.kw), "#0e9f6e")}
      </div>

      ${faultBlock}

      <div class="dc-counts">
        ${count(d, "Running", d.running, "run",     "#0e9f6e")}
        ${count(d, "Stopped", d.stopped, "stop",    "#64748b")}
        ${count(d, "Faulted", d.faulted, "fault",   d.faulted ? "#e02424" : "#b6c0ce")}
        ${count(d, "Offline", d.offline, "offline", "#94a3b8")}
      </div>`;
  }

  function cardClass(d) {
    const hasFault = d.faulted > 0;
    const allOff = d.total > 0 && d.offline === d.total;
    return "dept-card " + (hasFault ? "has-fault" : (allOff ? "all-off" : ""));
  }

  function card(d) {
    return `<div class="${cardClass(d)}" data-dept="${esc(d.department)}"
                 onclick="openDept('${esc(d.department).replace(/'/g, "\\'")}')"
                 title="Open ${esc(d.department)}">${cardInner(d)}</div>`;
  }

  // Refresh an already-rendered card without touching the DOM node itself —
  // rebuilding the whole grid every second (the previous behaviour) replayed
  // each card's entrance animation on every poll, which read as flicker.
  // Keeping the outer element and only replacing its contents means the CSS
  // "cardIn" animation — which fires when the element is first inserted —
  // never restarts, so the card just quietly refreshes its numbers.
  function updateDeptCard(el, d) {
    const cls = cardClass(d);
    if (el.className !== cls) el.className = cls;
    el.innerHTML = cardInner(d);
  }

  window.openDept = function (name) {
    if (ARRANGING) return;                        // dragging, not navigating
    location.href = "/vfd_monitor?department=" + encodeURIComponent(name);
  };

  window.renderDepts = function () {
    // rank by load so the busiest department is obvious, and show each
    // department's share of total plant power
    const totalKw = DEPTS.reduce((s2, x) => s2 + (Number(x.kw) || 0), 0);
    const byLoad = DEPTS.slice().sort((a, b) => (b.kw || 0) - (a.kw || 0));
    DEPTS.forEach(x => {
      x._rank = byLoad.indexOf(x) + 1;
      x._share = totalKw > 0 ? (Number(x.kw) || 0) / totalKw * 100 : null;
    });
    const el = document.getElementById("dSearch");
    const q = (((el && el.value) || "")).toLowerCase().trim();
    const rows = DEPTS.filter(d => !q || String(d.department).toLowerCase().includes(q));
    const grid = document.getElementById("deptGrid");
    const empty = document.getElementById("deptEmpty");
    if (!DEPTS.length) {
      grid.dataset.sig = "";
      if (PLANT_SEL) {
        // A plant with no departments mapped yet — say so instead of the
        // generic "no departments exist" message.
        empty.style.display = "none";
        grid.innerHTML = `<div class="col-span-full text-center py-10">
          <div class="text-3xl mb-2">🏭</div>
          <div class="text-slate-400 text-sm">No departments in <b>${esc(plantName(PLANT_SEL))}</b> yet.
          Assign them from the <a href="/plants" style="color:#f59e0b">Plants</a> page.</div></div>`;
      } else {
        grid.innerHTML = "";
        empty.style.display = "";
      }
      return;
    }
    empty.style.display = "none";

    if (!rows.length) {
      grid.innerHTML = `<div class="col-span-full text-center text-slate-500 text-sm py-8">No department matches that search.</div>`;
      grid.dataset.sig = "";
      return;
    }

    // Same departments, same order as last time? Refresh each card's numbers
    // in place instead of tearing the grid down and rebuilding it — that was
    // replaying every card's entrance animation once a second.
    const sig = rows.map(d => d.department).join("\u0001");
    if (!ARRANGING && grid.dataset.sig === sig && grid.children.length === rows.length) {
      rows.forEach((d, i) => {
        const el = grid.children[i];
        if (el && el.dataset && el.dataset.dept === d.department) updateDeptCard(el, d);
      });
      return;
    }

    grid.dataset.sig = sig;
    grid.innerHTML = rows.map(card).join("");
    if (ARRANGING) wireDeptDrag();
  };

  // Plant-level history so the hero can show where load has just been.
  const PH = { kw: [], amp: [] };
  const PH_LEN = 60;

  function sparkInto(id, vals, colour) {
    const svg = document.getElementById(id);
    if (!svg) return;
    if (vals.length < 2) { svg.innerHTML = ""; return; }
    const max = Math.max(...vals, 1), min = Math.min(...vals, 0);
    const span = (max - min) || 1;
    const step = 120 / (vals.length - 1);
    const pts = vals.map((v, i) =>
      `${(i * step).toFixed(1)},${(24 - ((v - min) / span) * 22).toFixed(1)}`).join(" ");
    svg.innerHTML =
      `<polyline points="${pts}" fill="none" stroke="${colour}" stroke-width="1.8"
                 stroke-linejoin="round" stroke-linecap="round" opacity="1"/>`;
  }

  function setTotals(t) {
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    set("tDepts", t.departments || 0);
    set("tDrives", t.drives || 0);
    set("tRun", t.running || 0);
    set("tFault", t.faulted || 0);
    set("tKw", num(t.kw, 1));
    set("tAmp", num(t.amp, 1));

    const total = t.drives || 0;
    const run = t.running || 0, flt = t.faulted || 0, off = t.offline || 0;
    const stop = Math.max(0, total - run - flt - off);
    set("tStop", stop);
    set("tOff", off);

    // availability bar
    const bar = document.getElementById("availBar");
    if (bar && total) {
      const pc = n => ((n / total) * 100).toFixed(2) + "%";
      const segs = bar.querySelectorAll(".seg");
      const tip = (label, n) => `${label}: ${n} of ${total} drives`;
      if (segs[0]) { segs[0].style.width = pc(run);  segs[0].title = tip("Running", run); }
      if (segs[1]) { segs[1].style.width = pc(stop); segs[1].title = tip("Stopped", stop); }
      if (segs[2]) { segs[2].style.width = pc(flt);  segs[2].title = tip("Faulted", flt); }
      if (segs[3]) { segs[3].style.width = pc(off);  segs[3].title = tip("Offline", off); }
    }

    // rolling sparklines
    PH.kw.push(Number(t.kw) || 0);  if (PH.kw.length > PH_LEN) PH.kw.shift();
    PH.amp.push(Number(t.amp) || 0); if (PH.amp.length > PH_LEN) PH.amp.shift();
    sparkInto("sparkKw", PH.kw, "#4ade80");
    sparkInto("sparkAmp", PH.amp, "#7dd3fc");

    // headline availability — the single number a manager looks for
    const pctEl = document.getElementById("availPct");
    if (pctEl) pctEl.textContent = total ? Math.round((run / total) * 100) : "—";

    // highest the plant has reached while this page has been open
    PH.peakKw = Math.max(PH.peakKw || 0, Number(t.kw) || 0);
    PH.peakAmp = Math.max(PH.peakAmp || 0, Number(t.amp) || 0);
    const pk = document.getElementById("peakKw");
    if (pk) pk.textContent = PH.peakKw ? `· peak ${num(PH.peakKw, 1)}` : "";
    const pa = document.getElementById("peakAmp");
    if (pa) pa.textContent = PH.peakAmp ? `· peak ${num(PH.peakAmp, 1)}` : "";

    const trend = (id, arr, cur) => {
      const el = document.getElementById(id);
      if (!el || arr.length < 6) { if (el) el.textContent = ""; return; }
      const past = arr[Math.max(0, arr.length - 30)];
      const diff = cur - past;
      const pct = past > 0 ? (diff / past) * 100 : 0;
      const dir = Math.abs(pct) < 1.5 ? "flat" : (pct > 0 ? "up" : "down");
      el.className = "ph-trend " + dir;
      el.textContent = dir === "flat" ? "steady"
        : `${pct > 0 ? "▲" : "▼"} ${Math.abs(pct).toFixed(0)}%`;
    };
    trend("trendKw", PH.kw, Number(t.kw) || 0);
    trend("trendAmp", PH.amp, Number(t.amp) || 0);

    const clk = document.getElementById("phClock");
    if (clk) clk.textContent = new Date().toLocaleTimeString();
    const dt = document.getElementById("phDate");
    if (dt) dt.textContent = new Date().toLocaleDateString(undefined,
      { weekday: "short", day: "2-digit", month: "short" });
  }

  // (The plant fault strip was removed — the alarm popup reports faults.)

  async function poll() {
    if (ARRANGING) return;                        // don't disturb a drag
    try {
      const j = await fetch("/api/departments/vfd-summary", { cache: "no-store" })
        .then(r => r.json());
      // Only the departments of the selected plant are on screen; totals,
      // fault strip and hero all follow that subset.
      DEPTS = (j.departments || []).filter(inSelPlant);
      CAN_EDIT = !!j.can_edit;
      if (!window._deptOrder) window._deptOrder = (j.order || []).slice();
      const totals = sumTotals(DEPTS);
      setTotals(totals);
      if (CAN_EDIT) {
        const w = document.getElementById("arrangeWrap");
        if (w) w.classList.remove("hidden");
      }
      renderDepts();
      const sub = document.getElementById("sectSub");
      if (sub) {
        const where = PLANT_SEL ? ` in ${plantName(PLANT_SEL)}` : "";
        sub.textContent =
          `${totals.departments} department${totals.departments === 1 ? "" : "s"}${where} · ` +
          `${totals.drives} drives · ${num(totals.kw, 1)} kW total`;
      }
    } catch (e) { /* keep last view */ }
  }

  /* ---- plant filter ------------------------------------------- */
  const plantName = id => {
    const p = PLANTS.find(x => String(x.id) === String(id));
    return p ? p.name : "";
  };

  // Plant name of a department (from the map loaded at page start).
  const plantNameOfDept = deptName =>
    plantName(DEPT_PLANT[String(deptName || "").toLowerCase().trim()] || "");

  function inSelPlant(d) {
    if (!PLANT_SEL) return true;                       // "All plants"
    const pid = DEPT_PLANT[String(d.department || "").toLowerCase().trim()];
    return String(pid || "0") === String(PLANT_SEL);
  }

  // Totals for whatever subset is on screen — same maths the server uses for
  // the unfiltered view, so "All plants" and one plant read consistently.
  function sumTotals(list) {
    const t = { departments: list.length, drives: 0, running: 0, stopped: 0,
                faulted: 0, offline: 0, kw: 0, amp: 0 };
    list.forEach(d => {
      t.drives  += Number(d.total)    || 0;
      t.running += Number(d.running)  || 0;
      t.faulted += Number(d.faulted)  || 0;
      t.offline += Number(d.offline)  || 0;
      t.kw      += Number(d.kw)       || 0;
      t.amp     += Number(d.amp)      || 0;
    });
    t.kw  = Number(t.kw.toFixed(2));
    t.amp = Number(t.amp.toFixed(1));
    return t;
  }

  function renderPlantBar() {
    const bar = document.getElementById("plantBar");
    const box = document.getElementById("pbChips");
    if (!bar || !box) return;
    if (!PLANTS.length) { bar.style.display = "none"; return; }
    bar.style.display = "";
    const opts = [{ id: "", name: "All plants" }].concat(PLANTS);
    box.innerHTML = opts.map(p => {
      const on = String(p.id) === String(PLANT_SEL);
      return `<button class="pb-chip${on ? " on" : ""}" data-pid="${esc(p.id)}"
                onclick="setPlantFilter('${esc(p.id)}')">${p.id ? "🏭 " : ""}${esc(p.name)}</button>`;
    }).join("");
  }

  window.setPlantFilter = function (pid) {
    PLANT_SEL = String(pid || "");
    try {
      if (PLANT_SEL) localStorage.setItem("vfdPlantFilter", PLANT_SEL);
      else localStorage.removeItem("vfdPlantFilter");
    } catch (e) {}
    try {
      const u = new URL(location.href);
      if (PLANT_SEL) u.searchParams.set("plant", PLANT_SEL);
      else u.searchParams.delete("plant");
      history.replaceState(null, "", u);
    } catch (e) {}
    // The rolling kW/A history belongs to whichever plant was on screen —
    // start fresh so the sparklines don't mix two plants together.
    PH.kw = []; PH.amp = []; PH.peakKw = 0; PH.peakAmp = 0;
    renderPlantBar();
    // Keep the shared alarm button's count scoped to the same plant.
    if (window.setAlarmBarScope)
      setAlarmBarScope(PLANT_SEL, plantName(PLANT_SEL), DEPT_PLANT);
    poll();
  };

  // Load plants + each department's plant once at page start.
  async function loadPlants() {
    try {
      const [plants, depts] = await Promise.all([
        fetch("/api/plants").then(r => r.json()),
        fetch("/api/departments").then(r => r.json()),
      ]);
      PLANTS = Array.isArray(plants) ? plants : [];
      DEPT_PLANT = {};
      (Array.isArray(depts) ? depts : []).forEach(d => {
        const nm = String(d.name || "").toLowerCase().trim();
        let pid = Number(d.plant_id);
        if (!isFinite(pid)) pid = 0;
        if (nm) DEPT_PLANT[nm] = pid;
      });
    } catch (e) { PLANTS = []; DEPT_PLANT = {}; }

    // ?plant=<id> wins, then the last choice made on this device.
    let sel = "";
    try { sel = new URLSearchParams(location.search).get("plant") || ""; } catch (e) {}
    if (!sel) { try { sel = localStorage.getItem("vfdPlantFilter") || ""; } catch (e) {} }
    if (sel && !PLANTS.some(p => String(p.id) === String(sel))) sel = "";
    PLANT_SEL = sel;
    renderPlantBar();
    if (window.setAlarmBarScope)
      setAlarmBarScope(PLANT_SEL, plantName(PLANT_SEL), DEPT_PLANT);
  }

  /* ---- drag to reorder ---------------------------------------- */
  window.setDeptArrange = function (on) {
    ARRANGING = on;
    const grid = document.getElementById("deptGrid");
    if (grid) grid.classList.toggle("arranging", on);
    const btn = document.getElementById("saveOrderBtn");
    if (btn) btn.classList.toggle("hidden", !on);
    if (on) wireDeptDrag();
  };

  function wireDeptDrag() {
    const grid = document.getElementById("deptGrid");
    if (!grid) return;
    [...grid.children].forEach(c => {
      c.draggable = true;
      c.ondragstart = e => { dragEl = c; c.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; };
      c.ondragend = () => { c.classList.remove("dragging"); persistDeptOrder(); };
      c.ondrop = e => { e.preventDefault(); persistDeptOrder(); };
      c.ondragover = e => {
        e.preventDefault();
        if (!dragEl || dragEl === c) return;
        const r = c.getBoundingClientRect();
        const after = (e.clientX - r.left) > r.width / 2;
        grid.insertBefore(dragEl, after ? c.nextSibling : c);
      };
    });
  }

  // Persist automatically after each drop so the order survives a reload even
  // if the admin never presses Save.
  let dTimer = null;
  function persistDeptOrder() {
    clearTimeout(dTimer);
    dTimer = setTimeout(async () => {
      const order = mergedDeptOrder();
      if (!order) return;
      try {
        await fetch("/api/departments/card-order", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ order })
        });
      } catch (e) {}
    }, 600);
  }

  // A search filter can hide some departments; keep their saved positions
  // instead of dropping them when the visible ones are rearranged.
  function mergedDeptOrder() {
    const grid = document.getElementById("deptGrid");
    if (!grid) return null;
    const visible = [...grid.children].map(c => c.dataset.dept).filter(Boolean);
    if (!visible.length) return null;
    const full = (window._deptOrder || []).slice();
    DEPTS.forEach(d => { if (!full.includes(d.department)) full.push(d.department); });
    const slots = [];
    full.forEach((n, i) => { if (visible.includes(n)) slots.push(i); });
    slots.forEach((slot, k) => { full[slot] = visible[k]; });
    window._deptOrder = full;
    return full;
  }

  window.saveDeptOrder = async function () {
    const order = mergedDeptOrder();
    if (!order) return;
    try {
      const r = await fetch("/api/departments/card-order", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order })
      });
      const j = await r.json();
      if (j.ok) {
        typeof toast !== "undefined" && toast("Department order saved", "success");
        setDeptArrange(false);
        const cb = document.getElementById("arrangeDepts"); if (cb) cb.checked = false;
        poll();
      }
    } catch (e) { typeof toast !== "undefined" && toast("Could not save order", "error"); }
  };

  window.deptInit = function () {
    // Plant list first so the very first poll is already filtered.
    const start = () => {
      poll();
      timer = setInterval(poll, 1000);
    };
    loadPlants().then(start, start);
    window.addEventListener("beforeunload", () => timer && clearInterval(timer));
  };
})();
