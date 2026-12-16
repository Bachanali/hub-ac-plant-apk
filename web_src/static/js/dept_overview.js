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
        stroke-width="7" stroke-dasharray="${len - 1.5} ${C - len + 1.5}"
        stroke-dashoffset="${-off}" transform="rotate(-90 34 34)"/>`;
      off += len;
      return el;
    }).join("");
    return `<div class="dc-donut">
      <svg viewBox="0 0 68 68">
        <circle cx="34" cy="34" r="26" fill="none" stroke="#e6ebf2" stroke-width="7"/>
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
    // Stopped / Faulted / Offline blink while their count is non-zero.
    // a FULLY-disabled department is an intentional state — its tiles
    // never blink (nothing there is a problem needing attention)
    const quiet = d.total > 0 && (Number(d.disabled) || 0) === d.total;
    const blink = (state !== "run" && !quiet && Number(value) > 0) ? " blink" : "";
    return `<button class="dc-count st-${state}${blink}" onclick="showStateDrives(event,'${esc(d.department).replace(/'/g, "\\'")}','${state}','${url.replace(/'/g, "\\'")}')"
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
    const allOff   = d.total > 0 && d.offline === d.total;
    const allDis   = d.total > 0 && (Number(d.disabled) || 0) === d.total;
    // fully-disabled department: show the admin's reason (or a placeholder)
    const offOverlay = (allOff && !allDis)
      ? `<div class="mc-off"><b>ALL DRIVES OFFLINE</b></div>`
      : "";
    const unStrip = (d.department === "(Unassigned)" && CAN_EDIT)
      ? `<div class="mc-unfix"><span>Drives without a department</span><button onclick="event.stopPropagation();deleteUnassigned()" title="Unassigned drives kisi department me daal kar ye group hatayein">\ud83d\uddd1 Assign &amp; Remove</button></div>`
      : "";
    const disNoteStrip = allDis
      ? `<div class="mc-note"><span class="mc-pwr"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 2.8v8.4"/><path d="M7.4 5.4a8 8 0 1 0 9.2 0"/></svg></span><b>OUT OF SERVICE</b><span class="mc-reason">${d.disable_note ? esc(d.disable_note) : "<i>No reason set</i>"}</span>${CAN_EDIT ? `<button class="mc-note-edit" onclick="event.stopPropagation();editDisableNote('dept','${esc(d.department).replace(/'/g, "\\'")}','${(d.disable_note || "").replace(/'/g, "\\'")}')" title="Disable reason likhein">\u270e Reason</button>` : ""}</div>`
      : "";

    // The one thing an operator reads first: the department's state.
    const chip = allDis ? `<span class="dc-chip dis"><i></i>DISABLED</span>`
      : hasFault
      ? `<span class="dc-chip bad"><i></i>${d.faulted} FAULT${d.faulted > 1 ? "S" : ""}</span>`
      : allOff ? `<span class="dc-chip off"><i></i>OFFLINE</span>`
               : `<span class="dc-chip ok"><i></i>RUNNING</span>`;

    // The fault zone is rendered on every card with a fixed height, so a fault
    // appearing or clearing never changes card height, never re-flows the grid
    // and never moves the trend / counts rows of its neighbours. Only the
    // top fault is listed (the rest are counted inline); every other fault is
    // still in the alarm popup / alarm log.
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

    // disabled drives can never run — availability measures the active fleet
    const denom = d.total - (Number(d.disabled) || 0);
    const avail = denom > 0 ? Math.round((d.running / denom) * 100) : 0;

    return `
      <div class="dc-head">
        <div class="dc-ico">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"
               stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V7l7-4v18"/><path d="M19 21V11l-6-4"/><path d="M9 10h.01M9 14h.01M9 18h.01M15 14h.01M15 18h.01"/></svg>
        </div>
        <div class="dc-tt">
          <div class="dc-name truncate" title="${esc(d.department)}">${esc(d.department)}</div>
          <div class="dc-sub">${d.total} drive${d.total === 1 ? "" : "s"}${d._rank === 1 && d.kw > 0 ? " · top load" : ""}</div>
        </div>
        ${chip}
      </div>

      ${disNoteStrip}${unStrip}${offOverlay}

      <div class="dc-hero">
        <div class="dc-hero-main">
          <span class="dc-k">Total power</span>
          <span class="dc-hero-val"><b>${num(d.kw, 1)}</b><i>kW</i></span>
          <span class="dc-hero-sub">${d._share != null ? d._share.toFixed(0) + "% of plant load" : ""}</span>
        </div>
        <div class="dc-hero-side">${donut(d)}</div>
      </div>

      <div class="dc-sparkrow">
        <span class="dc-k">Trend</span>
        ${miniSpark(pushDept(d.department, d.kw), "#0e9f6e")}
      </div>

      <div class="dc-mid">
        <div class="dc-mini">
          <span class="dc-k">Current</span>
          <span class="dc-mini-val"><b style="color:#0e7490">${num(d.amp, 1)}</b><i>A</i></span>
        </div>
        <div class="dc-avail">
          <span class="dc-k dc-krow">Availability <b class="dc-pct">${avail}%</b></span>
          <div class="dc-availbar" title="Running ${d.running} · Stopped ${d.stopped} · Faulted ${d.faulted} · Offline ${d.offline} · Disabled ${Number(d.disabled) || 0}">
            ${seg("#0e9f6e", d.running, denom)}${seg("#94a3b8", d.stopped, denom)}
            ${seg("#e02424", d.faulted, denom)}${seg("#cbd5e1", d.offline, denom)}
          </div>
        </div>
      </div>

      ${faultBlock}

      <div class="dc-counts">
        ${count(d, "Running", d.running, "run",     "#047857")}
        ${count(d, "Stopped", d.stopped, "stop",    "#ef4444")}
        ${count(d, "Faulted", d.faulted, "fault",   d.faulted ? "#b91c1c" : "#94a3b8")}
        ${count(d, "Offline", d.offline, "offline", "#64748b")}
        ${count(d, "Disabled", d.disabled, "disabled", "#ca8a04")}
      </div>`;
  }

  /* Compact (all-plants) cards show the counts as ICON tiles —
     play / pause / warning / signal-off / power, each in its state
     colour. Click and hover-tooltip behave exactly like the text tiles. */
  const TILE_LABELS = { run: "Running", stop: "Stopped", fault: "Faulted",
                        offline: "Offline", disabled: "Disabled" };
  const TILE_ICONS = {
    run: '<svg viewBox="0 0 16 16"><path d="M5.2 3.1 12.8 8l-7.6 4.9z" fill="currentColor"/></svg>',
    stop: '<svg viewBox="0 0 16 16"><rect x="4.2" y="3.2" width="2.7" height="9.6" rx="1.2" fill="currentColor"/><rect x="9.1" y="3.2" width="2.7" height="9.6" rx="1.2" fill="currentColor"/></svg>',
    fault: '<svg viewBox="0 0 16 16" fill="none"><path d="M8 1.9 15 13.7H1z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M8 6.2v3.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="11.6" r=".95" fill="currentColor"/></svg>',
    offline: '<svg viewBox="0 0 16 16" fill="none"><path d="M2 14 14 2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M4.6 8.2H2.9M13.1 8.2h-1.7M8 2.4v1.8M8 11.8v1.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    disabled: '<svg viewBox="0 0 16 16" fill="none"><path d="M8 1.6v5.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M4.6 4.1a5.2 5.2 0 1 0 6.8 0" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  };

  function iconCount(d, state, value, colour) {
    const url = `/vfd_monitor?department=${encodeURIComponent(d.department)}&state=${state}`;
    // a FULLY-disabled department is an intentional state — its tiles
    // never blink (nothing there is a problem needing attention)
    const quiet = d.total > 0 && (Number(d.disabled) || 0) === d.total;
    const blink = (state !== "run" && !quiet && Number(value) > 0) ? " blink" : "";
    return `<button class="dc-count st-${state}${blink}"
              onclick="showStateDrives(event,'${esc(d.department).replace(/'/g, "\\'")}','${state}','${url.replace(/'/g, "\\'")}')"
              title="${TILE_LABELS[state] || state} drives in ${esc(d.department)} — ${value}">
        <span class="ic">${TILE_ICONS[state] || ""}</span>
        <span class="n" style="color:${colour}">${value}</span>
      </button>`;
  }

  /* All-plants view: a MEDIUM professional card — the full card's
     identity without its height (no donut, no trend, no fault strip).
     Power and Current become colour-coded split readouts. Faults appear
     as an icon+count badge: hovering it lists the alarms in a tooltip,
     clicking jumps to the alarm log. Status moved into the sub-line as
     coloured text so it never crowds the department name. */
  function cardInnerCompact(d) {
    const hasFault = d.faulted > 0;
    const allOff   = d.total > 0 && d.offline === d.total;
    const allDis   = d.total > 0 && (Number(d.disabled) || 0) === d.total;
    // fully-disabled department: show the admin's reason (or a placeholder)
    const offOverlay = (allOff && !allDis)
      ? `<div class="mc-off"><b>ALL DRIVES OFFLINE</b></div>`
      : "";
    const unStrip = (d.department === "(Unassigned)" && CAN_EDIT)
      ? `<div class="mc-unfix"><span>Drives without a department</span><button onclick="event.stopPropagation();deleteUnassigned()" title="Unassigned drives kisi department me daal kar ye group hatayein">\ud83d\uddd1 Assign &amp; Remove</button></div>`
      : "";
    const disNoteStrip = allDis
      ? `<div class="mc-note"><span class="mc-pwr"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 2.8v8.4"/><path d="M7.4 5.4a8 8 0 1 0 9.2 0"/></svg></span><b>OUT OF SERVICE</b><span class="mc-reason">${d.disable_note ? esc(d.disable_note) : "<i>No reason set</i>"}</span>${CAN_EDIT ? `<button class="mc-note-edit" onclick="event.stopPropagation();editDisableNote('dept','${esc(d.department).replace(/'/g, "\\'")}','${(d.disable_note || "").replace(/'/g, "\\'")}')" title="Disable reason likhein">\u270e Reason</button>` : ""}</div>`
      : "";
    // disabled drives can never run — availability measures the active fleet
    const denom = d.total - (Number(d.disabled) || 0);
    const avail    = denom > 0 ? Math.round((d.running / denom) * 100) : 0;

    const st = allDis  ? { cls: "dis", txt: "DISABLED" }
             : hasFault ? { cls: "bad", txt: `${d.faulted} FAULT${d.faulted > 1 ? "S" : ""}` }
              : allOff ? { cls: "off", txt: "OFFLINE" }
                       : { cls: "ok",  txt: "RUNNING" };

    // alarm badge — icon + count; hover shows every alarm as a tooltip
    let alarmBadge = "";
    if (d.faults && d.faults.length) {
      const lines = d.faults.map(f => {
        let t = `${f.drive} \u2014 ${f.fault}`;
        if (f.value != null) t += ` ${num(f.value, 1)}`;
        if (window.faultClockText && f.since)
          t += `  (${faultClockText(f.since, f.duration_s)})`;
        return t;
      }).join("\n");
      alarmBadge = `<span class="mc-alarm" title="${esc(lines)}"
        onclick="event.stopPropagation();location.href='/alarms'">\u26a0 ${d.faults.length}</span>`;
    }

    return `
      <div class="dc-head">
        <div class="dc-ico">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"
               stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V7l7-4v18"/><path d="M19 21V11l-6-4"/><path d="M9 10h.01M9 14h.01M9 18h.01M15 14h.01M15 18h.01"/></svg>
        </div>
        <div class="dc-tt">
          <div class="dc-name truncate" title="${esc(d.department)}">${esc(d.department)}</div>
          <div class="dc-sub">${d.total} drive${d.total === 1 ? "" : "s"} \u00b7
            <b class="mc-avail-pct">${avail}% avail</b> \u00b7
            <span class="mc-st ${st.cls}"><i></i>${st.txt}</span>
          </div>
        </div>
        ${alarmBadge}
      </div>

      ${disNoteStrip}${unStrip}${offOverlay}

      <div class="mc-reads">
        <div class="mc-read">
          <span class="dc-k">Total power</span>
          <span class="mc-val"><b>${num(d.kw, 1)}</b><i>kW</i></span>
        </div>
        <div class="mc-read mc-current">
          <span class="dc-k">Current</span>
          <span class="mc-val"><b>${num(d.amp, 1)}</b><i>A</i></span>
        </div>
      </div>

      <div class="mc-avail">
        <span class="dc-k dc-krow">Availability <b class="dc-pct">${avail}%</b></span>
        <div class="dc-availbar" title="Running ${d.running} \u00b7 Stopped ${d.stopped} \u00b7 Faulted ${d.faulted} \u00b7 Offline ${d.offline} \u00b7 Disabled ${Number(d.disabled) || 0}">
          ${seg("#0e9f6e", d.running, denom)}${seg("#94a3b8", d.stopped, denom)}
          ${seg("#e02424", d.faulted, denom)}${seg("#cbd5e1", d.offline, denom)}
        </div>
      </div>

      <div class="dc-counts">
        ${iconCount(d, "run", d.running, "#047857")}
        ${iconCount(d, "stop", d.stopped, "#ef4444")}
        ${iconCount(d, "fault", d.faulted, d.faulted ? "#b91c1c" : "#94a3b8")}
        ${iconCount(d, "offline", d.offline, "#64748b")}
        ${iconCount(d, "disabled", d.disabled, "#ca8a04")}
      </div>`;
  }

  // which card to build depends only on the plant filter
  const cardBody = d => (!PLANT_SEL ? cardInnerCompact(d) : cardInner(d));

  function cardClass(d) {
    const hasFault = d.faulted > 0;
    const allOff = d.total > 0 && d.offline === d.total;
    const allDis = d.total > 0 && (Number(d.disabled) || 0) === d.total;
    return "dept-card " + (allDis ? "all-disabled"
           : (hasFault ? "has-fault" : (allOff ? "all-off" : "")));
  }

  function card(d) {
    return `<div class="${cardClass(d)}" data-dept="${esc(d.department)}"
                 onclick="openDept('${esc(d.department).replace(/'/g, "\\'")}')"
                 title="Open ${esc(d.department)}">${cardBody(d)}</div>`;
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
    el.innerHTML = cardBody(d);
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
    // All-plants view → many departments → compact cards (no scroll-fest).
    // One selected plant → the full, detailed cards.
    if (grid) grid.classList.toggle("compact", !PLANT_SEL);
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
    const sig = (PLANT_SEL ? "full|" : "compact|") + rows.map(d => d.department).join("\u0001");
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
    const dis = Number(t.disabled) || 0;
    const stop = Math.max(0, total - run - flt - off - dis);
    set("tStop", stop);
    set("tOff", off);

    // availability bar — sized against the ACTIVE fleet (disabled drives
    // are intentionally off, so the bar must reach full at 100%)
    const bar = document.getElementById("availBar");
    const disTot = Number(t.disabled) || 0;
    const active = Math.max(0, total - disTot);
    if (bar && active) {
      const pc = n => ((n / active) * 100).toFixed(2) + "%";
      const segs = bar.querySelectorAll(".seg");
      const tip = (label, n) => `${label}: ${n} of ${active} active drives`;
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
    if (pctEl) {
      const act = total - (Number(t.disabled) || 0);
      pctEl.textContent = act > 0 ? Math.round((run / act) * 100) : "—";
    }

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
      // Cards follow the selected plant; the Plant Overview band is the
      // user's WHOLE assigned scope on every page (never narrowed by the
      // plant filter), so operators always see the full picture up top.
      const rows = j.departments || [];
      DEPTS = rows.filter(inSelPlant);
      CAN_EDIT = !!j.can_edit;
      if (!window._deptOrder) window._deptOrder = (j.order || []).slice();
      setTotals(sumTotals(rows));
      if (CAN_EDIT) {
        const w = document.getElementById("arrangeWrap");
        if (w) w.classList.remove("hidden");
      }
      renderDepts();
      flashBlinkTiles();     // lit phase starts the instant cards exist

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
                faulted: 0, offline: 0, disabled: 0, kw: 0, amp: 0 };
    list.forEach(d => {
      t.drives  += Number(d.total)    || 0;
      t.running += Number(d.running)  || 0;
      t.faulted += Number(d.faulted)  || 0;
      t.offline += Number(d.offline)  || 0;
      t.disabled += Number(d.disabled) || 0;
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
    // NOTE: the alarm button/band keeps the USER's full assigned scope on
    // every page — it is not narrowed by this page's plant filter.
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

  /* ---- state drill-down popup (count tiles) ---------------------- */
  const SD = {
    run:     { label: "Running", cls: "run" },
    stop:    { label: "Stopped",  cls: "stop" },
    fault:   { label: "Faulted",  cls: "fault" },
    offline: { label: "Offline",  cls: "offline" },
    disabled: { label: "Disabled", cls: "disabled" },
  };

  window.closeStatePanel = function () {
    const p = document.getElementById("statePanel");
    if (p) p.classList.remove("open");
  };

  window.showStateDrives = async function (e, dept, state, url) {
    if (e) e.stopPropagation();               // don't trigger the card click too
    if (ARRANGING) return;
    const meta = SD[state] || SD.run;
    const panel = document.getElementById("statePanel");
    if (!panel) return;

    // chrome: title, scope, icon, footer link
    const t = document.getElementById("stateTitle");
    if (t) t.textContent = meta.label + " drives";
    const sc = document.getElementById("stateScope");
    if (sc) sc.textContent = dept || "—";
    const ic = document.getElementById("stateIcon");
    if (ic) ic.className = "sd-icon " + meta.cls;
    const cs = document.getElementById("stateCount");
    if (cs) cs.classList.toggle("bad", state === "fault");
    const oa = document.getElementById("stateOpenAll");
    if (oa && url) oa.href = url;
    panel.classList.add("open");

    const list = document.getElementById("stateList");
    if (list) list.innerHTML = `<div class="ap-empty">
      <span class="ap-ok" style="background:#f1f5f9;border-color:var(--line)">…</span>
      <b>Loading drives…</b><span>&nbsp;</span></div>`;

    let rows = [];
    try {
      const j = await fetch("/api/vfd/live", { cache: "no-store" }).then(r => r.json());
      rows = (j.drives || []).filter(d =>
        String(d.department) === String(dept) && String(d.state) === String(state));
    } catch (err) { /* keep empty */ }

    const ct = document.getElementById("stateCountTxt");
    if (ct) ct.textContent = String(rows.length);
    if (!rows.length) {
      if (list) list.innerHTML = `<div class="ap-empty"><span class="ap-ok">✓</span>
        <b>No ${meta.label.toLowerCase()} drives</b>
        <span>${esc(dept)} — nothing needs attention right now.</span></div>`;
      return;
    }
    if (list) list.innerHTML = rows.map(d => `
      <div class="sd-row" onclick="location.href='/device/${Number(d.id)}'"
           title="Open ${esc(d.name)}">
        <span class="sd-dot ${meta.cls}"></span>
        <span class="sd-main">
          <span class="sd-name">${esc(d.name)}</span>
          <span class="sd-sub">${d.plant ? esc(d.plant) + " · " : ""}${esc(d.department)}${d.alarm ? " · " + esc(d.alarm) : ""}</span>
        </span>
        <span class="sd-val">${num(d.power, 1)} kW<i>${num(d.outfreq, 1)} Hz</i></span>
      </div>`).join("");
  };

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") closeStatePanel();
  });

  /* Blink is SYNCHRONISED with the poll. The cards' innerHTML is rebuilt
     every second, so a free-running timer drifts against the rebuild and
     the lit phase gets cut at random ("sometimes it blinks, sometimes
     not"). Instead, right after each rebuild we light the blinking tiles
     for exactly 500ms and let them sit plain for the rest of the 1s
     poll — a guaranteed 0.5s coloured / 0.5s plain cycle, every cycle.
     (Operator alarm indication: no reduce-motion guard, on purpose.) */
  function flashBlinkTiles() {
    const tiles = document.querySelectorAll("#deptGrid .dc-count.blink");
    if (!tiles.length) return;
    tiles.forEach(el => el.classList.add("blink-on"));
    setTimeout(() => {
      document.querySelectorAll("#deptGrid .dc-count.blink-on")
        .forEach(el => el.classList.remove("blink-on"));
    }, 500);
  }

  /* Delete the '(Unassigned)' pseudo-department: assign every drive that
     has no department to a real one (prompt blocks the 1s re-render, so
     the dialog can't be wiped mid-edit). */
  window.deleteUnassigned = function () {
    const names = (window._deptOrder || [])
      .filter(n => n && n !== "(Unassigned)");
    if (!names.length) { alert("Koi department config nahi mila."); return; }
    const msg = "Unassigned drives KIS department me daalni hain?\n\n" +
      "Departments:\n" + names.join("\n") +
      "\n\n(Naam bilkul waisa hi likhein jaisa list me hai)";
    const dept = prompt(msg, names[0] || "");
    if (!dept) return;
    fetch("/api/unassigned/assign", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ department: dept.trim() })
    }).then(r => r.json()).then(j => {
      if (j.ok) {
        typeof toast !== "undefined" &&
          toast(j.moved + " drives assigned \u2014 Unassigned group removed", "success");
        setTimeout(() => location.reload(), 700);
      } else {
        alert(j.error || "Assign failed");
      }
    }).catch(() => alert("Assign failed"));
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
