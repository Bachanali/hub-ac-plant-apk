/* VFD Monitoring — live overview of every drive across all departments. */
(function () {
  let DRIVES = [];
  // Plant → Department → Drive: which plant a department belongs to, and the
  // plant list for the toolbar dropdown.
  let PLANTS = [], DEPT_PLANT = {};
  const firstDept = s => String(s || "").split(",")[0].trim();

  async function loadPlantMap() {
    try {
      const [plants, depts] = await Promise.all([
        fetch("/api/plants").then(r => r.json()),
        fetch("/api/departments").then(r => r.json()),
      ]);
      PLANTS = Array.isArray(plants) ? plants : [];
      DEPT_PLANT = {};
      (Array.isArray(depts) ? depts : []).forEach(d => {
        DEPT_PLANT[String(d.name || "").toLowerCase()] = String(d.plant_id || "0");
      });
    } catch (e) { PLANTS = []; DEPT_PLANT = {}; }
    syncPlantOptions();
  }

  const plantIdOf = deptName =>
    DEPT_PLANT[String(deptName || "").toLowerCase()] || "0";

  function syncPlantOptions() {
    const sel = document.getElementById("vfdPlant");
    if (!sel) return;
    if (!PLANTS.length) { sel.style.display = "none"; return; }
    sel.style.display = "";
    const cur = sel.value;
    sel.innerHTML = '<option value="">All plants</option>' +
      PLANTS.map(p => `<option value="${esc(p.id)}">🏭 ${esc(p.name)}</option>`).join("");
    sel.value = [...sel.options].some(o => o.value === cur) ? cur : "";
  }

  // Plant picked → the department list narrows to that plant's departments.
  window.onPlantPick = function () {
    const sel = document.getElementById("vfdDept");
    if (sel) { sel.value = ""; sel.dataset.sig = ""; }
    syncDeptOptions();
    const g = document.getElementById("vfdGrid");
    if (g) g.dataset.sig = "";
    vfdRender();
  };
  let STATE_FILTER = "";
  let timer = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function num(v, d) { const n = Number(v); return isFinite(n) ? n.toFixed(d) : "—"; }

  const STATE_LABEL = { run: "RUNNING", fault: "FAULT", stop: "STOPPED",
                        offline: "OFFLINE", disabled: "DISABLED" };

  // Small, crisp glyphs for the status chip — consistent across OSes, unlike emoji.
  const STATE_ICON = {
    run: '<svg class="si" viewBox="0 0 16 16"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    fault: '<svg class="si" viewBox="0 0 16 16"><path d="M8 1.6 14.9 13.6H1.1L8 1.6z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M8 6.2v3.1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="11.3" r=".95" fill="currentColor"/></svg>',
    stop: '<svg class="si" viewBox="0 0 16 16"><rect x="4" y="3.5" width="2.8" height="9" rx="1" fill="currentColor"/><rect x="9.2" y="3.5" width="2.8" height="9" rx="1" fill="currentColor"/></svg>',
    offline: '<svg class="si" viewBox="0 0 16 16"><path d="M2 14 14 2M8 2v3M8 11v3M2.5 8h3M10.5 8h3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    disabled: '<svg class="si" viewBox="0 0 16 16"><path d="M8 1.8v5.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M4.4 4.2a5.4 5.4 0 1 0 7.2 0" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  };

  function metric(label, value, unit, cls) {
    return `<div class="vfd-metric ${cls || ""}">
        <span class="l">${label}</span>
        <span class="v">${value}</span> <span class="u">${unit || ""}</span>
      </div>`;
  }

  /* ---- Instrument helpers ------------------------------------- */
  // A drive's own history, so each card can show where it has just been.
  const HIST = (window._vfdHist = window._vfdHist || {});
  const HIST_LEN = 40;
  function pushHist(id, v) {
    const a = (HIST[id] = HIST[id] || []);
    a.push(isFinite(v) ? v : 0);
    if (a.length > HIST_LEN) a.shift();
    return a;
  }

  // Which reading the dial sweeps against — the admin picks this once and it
  // applies to every card.
  window._gaugeKey = window._gaugeKey || "outfreq";
  const GAUGE_META = {
    outfreq: { label: "Hz",  max: 50 },
    current: { label: "A",   max: 0 },
    rpm:     { label: "RPM", max: 1500 },
    power:   { label: "kW",  max: 0 },
    temp:    { label: "°C",  max: 100 },
    voltage: { label: "V",   max: 500 },
    dcbus:   { label: "V",   max: 800 },
  };

  function gaugeScale(key, val) {
    const m = GAUGE_META[key] || GAUGE_META.outfreq;
    if (m.max) return m.max;
    // auto-range on what this installation actually reaches
    const pk = (window._gaugePeak = window._gaugePeak || {});
    pk[key] = Math.max(pk[key] || 0, val || 0, 1);
    const t = pk[key] * 1.3;
    return [5, 10, 20, 25, 50, 100, 200, 500, 1000].find(x => x >= t) || Math.ceil(t / 500) * 500;
  }

  // A professional instrument gauge: clean face, ticks, arc and needle.
  const R = 30, ARC = 2 * Math.PI * R * 0.75;
  const GS = -225, GW = 270;

  function gauge(val, setVal, max, accent, key) {
    const pct = Math.max(0, Math.min(1, (val || 0) / (max || 1)));
    const rad = d => d * Math.PI / 180;
    let ticks = "";
    for (let i = 0; i <= 20; i++) {
      const a = rad(GS + (i / 20) * GW), major = (i % 5 === 0);
      const r1 = major ? 21.5 : 25.2, r2 = 28.2;
      ticks += `<line x1="${(38 + Math.cos(a) * r1).toFixed(1)}" y1="${(38 + Math.sin(a) * r1).toFixed(1)}"
        x2="${(38 + Math.cos(a) * r2).toFixed(1)}" y2="${(38 + Math.sin(a) * r2).toFixed(1)}"
        stroke="${major ? "#64748b" : "#cbd5e1"}" stroke-width="${major ? 1.4 : .7}" stroke-linecap="round"/>`;
    }
    const dz0 = rad(GS + GW * 0.82), dz1 = rad(GS + GW);
    const dangerArc = `M ${(38 + Math.cos(dz0) * R).toFixed(1)} ${(38 + Math.sin(dz0) * R).toFixed(1)}
                 A ${R} ${R} 0 0 1 ${(38 + Math.cos(dz1) * R).toFixed(1)} ${(38 + Math.sin(dz1) * R).toFixed(1)}`;
    const a0 = rad(GS), a1 = rad(GS + GW);
    const arc = `M ${(38 + Math.cos(a0) * R).toFixed(1)} ${(38 + Math.sin(a0) * R).toFixed(1)}
                 A ${R} ${R} 0 1 1 ${(38 + Math.cos(a1) * R).toFixed(1)} ${(38 + Math.sin(a1) * R).toFixed(1)}`;
    const na = rad(GS + pct * GW);
    const sp = (key === "outfreq" && setVal > 0)
      ? Math.max(0, Math.min(1, setVal / (max || 1))) : null;
    const sa = sp == null ? 0 : rad(GS + sp * GW);
    const uid = "gg" + Math.random().toString(36).slice(2, 7);
    return `<svg class="vc-gauge" viewBox="0 0 76 76" aria-hidden="true">
      <defs>
        <radialGradient id="${uid}" cx="38%" cy="30%" r="75%">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="100%" stop-color="#eef2f7"/>
        </radialGradient>
        <filter id="${uid}sh" x="-10%" y="-10%" width="130%" height="140%">
          <feDropShadow dx="0" dy="1" stdDeviation="1.2" flood-color="#0f172a" flood-opacity=".18"/>
        </filter>
      </defs>
      <circle cx="38" cy="38" r="35.5" fill="#f8fafc" stroke="#d7e1ec" stroke-width="1"/>
      <circle cx="38" cy="38" r="33.5" fill="url(#${uid})" stroke="#e8eef5" stroke-width="1"/>
      <path d="${arc}" fill="none" stroke="#dbe4ee" stroke-width="5" stroke-linecap="round"/>
      <path d="${dangerArc}" fill="none" stroke="#fecaca" stroke-width="5" stroke-linecap="round"/>
      <path class="g-val" d="${arc}" fill="none" stroke="${accent}" stroke-width="5"
            stroke-linecap="round" stroke-dasharray="${ARC}"
            stroke-dashoffset="${(ARC * (1 - pct)).toFixed(1)}"/>
      ${ticks}
      ${sp != null ? `<g>
        <line class="g-set-line" x1="${(38 + Math.cos(sa) * 18).toFixed(1)}" y1="${(38 + Math.sin(sa) * 18).toFixed(1)}"
          x2="${(38 + Math.cos(sa) * 28.5).toFixed(1)}" y2="${(38 + Math.sin(sa) * 28.5).toFixed(1)}"
          stroke="#0f172a" stroke-width="1.6" stroke-linecap="round" opacity=".55"/>
        <circle class="g-set-dot" cx="${(38 + Math.cos(sa) * 28.8).toFixed(1)}" cy="${(38 + Math.sin(sa) * 28.8).toFixed(1)}" r="1.2" fill="#0f172a" opacity=".55"/>
      </g>` : ""}
      <line class="g-needle" x1="${(38 - Math.cos(na) * 5).toFixed(1)}" y1="${(38 - Math.sin(na) * 5).toFixed(1)}"
            x2="${(38 + Math.cos(na) * 24).toFixed(1)}" y2="${(38 + Math.sin(na) * 24).toFixed(1)}"
            stroke="#dc2626" stroke-width="2" stroke-linecap="round" filter="url(#${uid}sh)"/>
      <circle cx="38" cy="38" r="5.2" fill="#ffffff" stroke="#cbd5e1" stroke-width="1"/>
      <circle cx="38" cy="38" r="2.8" fill="#ef4444" stroke="#b91c1c" stroke-width=".6"/>
    </svg>`;
  }

  // A short trace of where this drive has just been — 40 samples of frequency.
  function sparkline(vals, accent) {
    if (!vals || vals.length < 2) return `<svg class="vc-spark" viewBox="0 0 100 22"></svg>`;
    const max = Math.max(...vals, 1), min = Math.min(...vals, 0);
    const span = (max - min) || 1;
    const step = 100 / (vals.length - 1);
    const pts = vals.map((v, i) =>
      `${(i * step).toFixed(1)},${(20 - ((v - min) / span) * 18).toFixed(1)}`).join(" ");
    return `<svg class="vc-spark" viewBox="0 0 100 22" preserveAspectRatio="none">
      <polyline points="${pts}" fill="none" stroke="${accent}" stroke-width="1.6"
                stroke-linejoin="round" stroke-linecap="round" opacity=".7"/>
    </svg>`;
  }

  // Longer readings need a smaller font so they stay inside the dial.
  function fitClass(txt) {
    const n = String(txt).replace(/[^0-9]/g, "").length + (String(txt).includes(".") ? 1 : 0);
    return n >= 6 ? " d6" : n >= 5 ? " d5" : n >= 4 ? " d4" : "";
  }

  const ACCENT = { run: "#0e9f6e", fault: "#e02424", stop: "#94a3b8",
                   offline: "#cbd5e1", disabled: "#9ca3af" };

  // Fault time on drive cards — same source and format as the alarm popup
  // and the department cards (server clock + start time).
  function vcAlarmTime(d) {
    const a = (d.alarms && d.alarms[0]) || null;
    const t = window.faultClockText ? faultClockText(a && a.since, a && a.duration_s) : "";
    return t ? ` \u00b7 ${t}` : "";
  }

  // OFFLINE placard — content ghosts behind it (DISABLED keeps its own
  // OUT-OF-SERVICE placard; STOPPED/FAULT keep values visible).
  function stateOverlayHTML(st) {
    if (st !== "offline") return "";
    return `<div class="vc-state"><span class="vc-st-ico">${STATE_ICON[st] || ""}</span><b>OFFLINE</b></div>`;
  }

  function card(d) {
    const st = d.state || "offline";
    const stLabel = STATE_LABEL[st] || "\u2014";
    const accent = ACCENT[st] || ACCENT.offline;
    const faultTxt = d.faultcode ? ` \u00b7 code ${d.faultcode}` : "";
    // disabled drive: the admin's reason (editable) — like the dept cards
    const isAdminRole = (typeof window.CURRENT_ROLE !== "undefined"
      && window.CURRENT_ROLE === "Admin");
    const disNote = st === "disabled"
      ? `<div class="vc-note"><span class="vc-pwr"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 2.8v8.4"/><path d="M7.4 5.4a8 8 0 1 0 9.2 0"/></svg></span><b>OUT OF SERVICE</b><span class="vc-reason">${d.disable_note ? esc(d.disable_note) : "<i>No reason set</i>"}</span>${isAdminRole ? `<button class="vc-note-edit" onclick="event.stopPropagation();editDisableNote('device','${d.id}','${(d.disable_note || "").replace(/'/g, "\\'")}')" title="Disable reason likhein">\u270e Reason</button>` : ""}</div>`
      : "";

    const alarmBanner = `<div class="vc-alarm${d.alarm ? "" : " is-clear"}">${d.alarm ? `\u26a0 ${esc(d.alarm)}${vcAlarmTime(d)}` : `<span class="vc-alarm-ok">\u2713 No active fault</span>`}</div>`;

    const hist = pushHist(d.id, d.outfreq);
    // Current as a share of the highest current this drive has been seen at —
    // an honest load bar without needing a nameplate rating.
    const peak = Math.max(d.current || 0, window._ampPeak?.[d.id] || 0, 1);
    (window._ampPeak = window._ampPeak || {})[d.id] = peak;
    const loadPct = Math.min(100, ((d.current || 0) / peak) * 100);

    const gkey = window._gaugeKey || "outfreq";
    const gmeta = GAUGE_META[gkey] || GAUGE_META.outfreq;
    const gv = Number(d[gkey]) || 0;
    const gmax = gaugeScale(gkey, gv);

    return `<div class="vfd-card st-${st}" data-dev-id="${d.id}"
                 onclick="if(!window._arranging)location.href='/device/${d.id}'"
                 title="Open ${esc(d.name)}">
      <div class="vc-head">
        <div class="vc-ico">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
               stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="7.5" width="12.5" height="9" rx="2.2"/><path d="M16 12h4.5"/><path d="M6.5 16.5v2.2M13.2 16.5v2.2"/><path d="M7 4.5h5"/></svg>
        </div>
        <div class="vc-tt">
          <div class="vc-name truncate" title="${esc(d.name)}">${esc(d.name)}</div>
          <div class="vc-sub">
            <span class="mc-st ${st === "run" ? "ok" : st === "fault" ? "bad" : "off"}"><i></i>${stLabel}</span>
            <span class="vc-dotsep">·</span>
            <span class="truncate" title="${esc(d.plant ? d.plant + " › " : "")}${esc(d.department) || ""}">${d.plant ? esc(d.plant) + " › " : ""}${esc(d.department) || "\u2014"}</span>
          </div>
        </div>
      </div>

      ${disNote}

      ${stateOverlayHTML(st)}

      <div class="vc-primary">
        <div class="vc-dial">
          ${gauge(gv, d.setfreq, gmax, accent, gkey)}
          <div class="vc-dial-txt">
            <span class="vc-hz${fitClass(num(gv, gkey === "rpm" ? 0 : 1))}">${num(gv, gkey === "rpm" ? 0 : 1)}</span>
            <span class="vc-hzu">${gmeta.label}</span>
          </div>
        </div>

        <div class="vc-readout">
          <div class="vc-lcd">
            <span class="vc-live-dot ${st === "run" ? "on" : ""}"></span>
            ${st === "offline" || st === "disabled"
              ? `<span class="vc-lcd-watermark">${st === "disabled" ? "DISABLED" : "OFFLINE"}</span>`
              : ""}
            <div class="lcd-line">
              <span class="ll-n">OUTPUT</span>
              <span class="ll-v">${num(d.current, 1)}</span><span class="ll-u">A</span>
            </div>
            <div class="lcd-line small">
              <span class="ll-n">SPEED</span>
              <span class="ll-v">${num(d.rpm, 0)}</span><span class="ll-u">rpm</span>
            </div>
            <div class="lcd-line small">
              <span class="ll-n">REF</span>
              <span class="ll-v">${num(d.setfreq, 1)}</span><span class="ll-u">Hz</span>
            </div>
          </div>
          ${sparkline(hist, accent)}
        </div>
      </div>

      ${alarmBanner}

      <div class="vc-metrics">
        ${metric("Power", num(d.power, 1), "kW", "m-power")}
        ${metric("Voltage", num(d.voltage, 0), "V", "m-volt")}
        ${metric("DC Bus", num(d.dcbus, 0), "V", "m-dc")}
        ${metric("Temp", num(d.temp, 1), "\u00b0C", "m-temp")}
      </div>
    </div>`;
  }

  // Update one already-rendered card in place. Rebuilding the DOM every two
  // seconds would make the dials jump; updating values lets them sweep.
  function updateCard(el, d) {
    const st = d.state || "offline";
    const accent = ACCENT[st] || ACCENT.offline;
    if (!el.classList.contains("st-" + st)) {
      el.classList.remove("st-run", "st-fault", "st-stop", "st-offline", "st-disabled");
      el.classList.add("st-" + st);
      const chip = el.querySelector(".vc-chip");
      if (chip) chip.innerHTML =
        `<span class="vfd-lamp lamp-${st}"></span>${STATE_LABEL[st] || "\u2014"}`;
      const liveDot = el.querySelector(".vc-live-dot");
      if (liveDot) liveDot.classList.toggle("on", st === "run");
      const lcd = el.querySelector(".vc-lcd");
      if (lcd) {
        let wm = lcd.querySelector(".vc-lcd-watermark");
        const stEl = el.querySelector(":scope > .vc-state");
        const wantSt = (st === "offline");
        if (wantSt && !stEl) el.insertAdjacentHTML("beforeend", stateOverlayHTML(st));
        else if (wantSt && stEl) {
          const b = stEl.querySelector("b");
          if (b) b.textContent = "OFFLINE";
        } else if (!wantSt && stEl) {
          stEl.remove();
        }
        const dim = st === "offline" || st === "disabled";
        if (dim && !wm) {
          wm = document.createElement("span");
          wm.className = "vc-lcd-watermark";
          wm.textContent = st === "disabled" ? "DISABLED" : "OFFLINE";
          lcd.prepend(wm);
        } else if (dim && wm) {
          wm.textContent = st === "disabled" ? "DISABLED" : "OFFLINE";
        } else if (!dim && wm) {
          wm.remove();
        }
      }
    }
    const set = (sel, txt) => { const n = el.querySelector(sel); if (n && n.textContent !== txt) n.textContent = txt; };

    // dial — whichever reading the admin chose
    const gkey = window._gaugeKey || "outfreq";
    const gmeta = GAUGE_META[gkey] || GAUGE_META.outfreq;
    const gv = Number(d[gkey]) || 0;
    const gmax = gaugeScale(gkey, gv);
    const pct = Math.max(0, Math.min(1, gv / (gmax || 1)));
    const arcEl = el.querySelector(".g-val");
    if (arcEl) {
      arcEl.setAttribute("stroke-dashoffset", (ARC * (1 - pct)).toFixed(2));
      arcEl.setAttribute("stroke", accent);
    }
    const na = (GS + pct * GW) * Math.PI / 180;
    const needle = el.querySelector(".g-needle");
    if (needle) {
      needle.setAttribute("x1", (38 - Math.cos(na) * 5).toFixed(1));
      needle.setAttribute("y1", (38 - Math.sin(na) * 5).toFixed(1));
      needle.setAttribute("x2", (38 + Math.cos(na) * 24).toFixed(1));
      needle.setAttribute("y2", (38 + Math.sin(na) * 24).toFixed(1));
    }
    const sp = Math.max(0, Math.min(1, (d.setfreq || 0) / (gmax || 1)));
    const sa = (GS + sp * GW) * Math.PI / 180;
    const marker = el.querySelector(".g-set-line");
    if (marker) {
      marker.setAttribute("x1", (38 + Math.cos(sa) * 18).toFixed(1));
      marker.setAttribute("y1", (38 + Math.sin(sa) * 18).toFixed(1));
      marker.setAttribute("x2", (38 + Math.cos(sa) * 28.5).toFixed(1));
      marker.setAttribute("y2", (38 + Math.sin(sa) * 28.5).toFixed(1));
    }
    const markerDot = el.querySelector(".g-set-dot");
    if (markerDot) {
      markerDot.setAttribute("cx", (38 + Math.cos(sa) * 28.8).toFixed(1));
      markerDot.setAttribute("cy", (38 + Math.sin(sa) * 28.8).toFixed(1));
    }
    const hzTxt = num(gv, gkey === "rpm" ? 0 : 1);
    set(".vc-hz", hzTxt);
    const hzEl = el.querySelector(".vc-hz");
    if (hzEl) hzEl.className = "vc-hz" + fitClass(hzTxt);
    set(".vc-hzu", gmeta.label);
    const lcd = el.querySelectorAll(".vc-lcd .ll-v");
    [num(d.current, 1), num(d.rpm, 0), num(d.setfreq, 1)]
      .forEach((v, i) => { if (lcd[i] && lcd[i].textContent !== v) lcd[i].textContent = v; });

    // load bar
    const peak = Math.max(d.current || 0, (window._ampPeak || {})[d.id] || 0, 1);
    (window._ampPeak = window._ampPeak || {})[d.id] = peak;
    const bar = el.querySelector(".vc-load span");
    if (bar) {
      bar.style.width = Math.min(100, ((d.current || 0) / peak) * 100).toFixed(0) + "%";
      bar.style.background = accent;
    }

    // sub-line, metrics, sparkline
    const mv = el.querySelectorAll(".vfd-metric .v");
    [num(d.power, 1), num(d.voltage, 0), num(d.dcbus, 0), num(d.temp, 1)]
      .forEach((v, i) => { if (mv[i] && mv[i].textContent !== v) mv[i].textContent = v; });

    const spark = el.querySelector(".vc-spark");
    if (spark) {
      const wrap = document.createElement("div");
      wrap.innerHTML = sparkline(pushHist(d.id, d.outfreq), accent);
      spark.replaceWith(wrap.firstElementChild);
    }

    // alarm banner (fixed slot) — toggle content, never add/remove (no layout shift)
    let banner = el.querySelector(".vc-alarm");
    if (!banner) {
      banner = document.createElement("div");
      banner.className = "vc-alarm is-clear";
      banner.innerHTML = '<span class="vc-alarm-ok">\u2713 No active fault</span>';
      const fins = el.querySelector(".vc-fins");
      if (fins) fins.before(banner); else el.appendChild(banner);
    }
    if (d.alarm) {
      const t = "\u26a0 " + d.alarm + vcAlarmTime(d);
      if (banner.textContent !== t) banner.textContent = t;
      banner.classList.remove("is-clear");
    } else {
      if (!banner.classList.contains("is-clear")) {
        banner.classList.add("is-clear");
        banner.innerHTML = '<span class="vc-alarm-ok">\u2713 No active fault</span>';
      }
    }
    const dir = el.querySelector(".vc-dir");
    if (dir) dir.textContent = (d.direction || "FWD") +
      (d.faultcode ? " \u00b7 code " + d.faultcode : "");
  }

  window.vfdRender = function () {
    const q = (document.getElementById("vfdSearch").value || "").toLowerCase().trim();
    const dept = document.getElementById("vfdDept").value;
    const plant = (document.getElementById("vfdPlant") || {}).value || "";
    let rows = DRIVES.filter(d => {
      if (STATE_FILTER && d.state !== STATE_FILTER) return false;
      if (dept && String(d.department) !== dept) return false;
      if (plant && plantIdOf(firstDept(d.department)) !== String(plant)) return false;
      if (q && !(String(d.name).toLowerCase().includes(q) ||
                 String(d.department).toLowerCase().includes(q) ||
                 String(d.plant || "").toLowerCase().includes(q))) return false;
      return true;
    });
    const grid = document.getElementById("vfdGrid");
    const empty = document.getElementById("vfdEmpty");
    if (!DRIVES.length) {
      grid.innerHTML = "";
      empty.style.display = "";
      return;
    }
    empty.style.display = "none";

    // Honour the admin-defined card order; anything new goes to the end.
    const ord = window._vfdOrder || [];
    if (ord.length) {
      rows = rows.slice().sort((a, b) => {
        const ia = ord.indexOf(a.id), ib = ord.indexOf(b.id);
        return (ia < 0 ? 9999 : ia) - (ib < 0 ? 9999 : ib);
      });
    }

    // Same drives on screen as last time? Then just refresh their readings.
    const sig = rows.map(r => r.id).join(",");
    if (sig && sig === grid.dataset.sig && grid.children.length === rows.length) {
      rows.forEach((d, i) => {
        const el = grid.children[i];
        if (el && String(el.dataset.devId) === String(d.id)) updateCard(el, d);
      });
      return;
    }
    grid.dataset.sig = sig;
    grid.innerHTML = rows.length
      ? rows.map(card).join("")
      : `<div class="col-span-full text-center text-slate-500 text-sm py-8">No drives match this filter.</div>`;
    if (window._arranging && typeof wireDrag === "function") wireDrag();
  };

  function setKpis(k) {
    const setK = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    setK("kpiTotal", k.total || 0);
    setK("kpiRun", k.running || 0);
    setK("kpiStop", k.stopped || 0);
    setK("kpiFault", k.faulted || 0);
    setK("kpiOffline", k.offline || 0);
    setK("kpiDisabled", k.disabled || 0);
  }

  function syncDeptOptions() {
    const sel = document.getElementById("vfdDept");
    // A department passed in the URL (from the department overview) wins the
    // first time the list is built.
    const cur = sel.value || (window._deptFromUrl || "");
    const plant = (document.getElementById("vfdPlant") || {}).value || "";
    const depts = [...new Set(DRIVES.map(d => String(d.department)).filter(Boolean))]
      .filter(n => !plant || plantIdOf(firstDept(n)) === String(plant))
      .sort();
    const want = '<option value="">All departments</option>' +
      depts.map(d => `<option value="${esc(d)}">${esc(d)}</option>`).join("");
    if (sel.dataset.sig !== want) {
      sel.innerHTML = want;
      sel.dataset.sig = want;
      sel.value = cur;
      if (window._deptFromUrl) {
        sel.value = window._deptFromUrl;
        window._deptFromUrl = null;         // only force it once
      }
    }
  }

  let _polling = false;
  async function poll() {
    if (_polling) return;
    _polling = true;
    try {
      const r = await fetch("/api/vfd/live", { cache: "no-store" });
      const j = await r.json();
      DRIVES = j.drives || [];
      window._allDriveIds = DRIVES.map(d => d.id);   // used by the order merge
      setKpis(j.kpis || {});
      syncDeptOptions();
      // While the admin is dragging cards, leave the DOM alone.
      if (!window._arranging) vfdRender();
    } catch (e) { /* keep last view on transient error */ }
    finally { _polling = false; }
  }

  window.onSearch = function () {
    const g = document.getElementById("vfdGrid");
    if (g) g.dataset.sig = "";       // different set of cards → rebuild
    vfdRender();
  };

  window.pickState = function (st) {
    STATE_FILTER = st || "";
    document.querySelectorAll(".vfd-fbtn").forEach(b =>
      b.classList.toggle("active", (b.dataset.st || "") === STATE_FILTER));
    document.querySelectorAll(".kpi-tile").forEach(b =>
      b.classList.toggle("active", (b.dataset.st || "") === STATE_FILTER));
    const g = document.getElementById("vfdGrid");
    if (g) g.dataset.sig = "";        // force a rebuild for the new selection
    vfdRender();
  };

  window.vfdInit = function () {
    loadPlantMap();                     // plant dropdown (Plant → Department → Drive)
    // Drill-down from the department overview: /vfd_monitor?department=Ring%20AC
    try {
      const p = new URLSearchParams(location.search);
      const q = p.get("department");
      if (q) window._deptFromUrl = q;
      // A department card's count links straight to that state.
      const st = p.get("state");
      if (st && ["run", "stop", "fault", "offline", "disabled"].includes(st)) window._stateFromUrl = st;
    } catch (e) {}
    document.querySelectorAll(".vfd-fbtn").forEach(b => {
      b.addEventListener("click", () => pickState(b.dataset.st || ""));
    });
    pickState(window._stateFromUrl || "");   // honour ?state= from a card

    // Press "/" anywhere to jump to the search box — muscle memory for anyone
    // who watches this screen all shift.
    document.addEventListener("keydown", e => {
      if (e.key === "/" && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) {
        e.preventDefault();
        const s = document.getElementById("vfdSearch");
        if (s) s.focus();
      }
      if (e.key === "Escape") {
        const s = document.getElementById("vfdSearch");
        if (s && document.activeElement === s && s.value) { s.value = ""; vfdRender(); }
      }
    });

    // Wait for the saved dial choice and colours, then start polling — this
    // stops the card briefly showing the default reading on load.
    Promise.resolve(window._stylePromise).then(() => {
      if (timer) { clearInterval(timer); timer = null; }
      poll();
      timer = setInterval(poll, 1000);
    });
    window.addEventListener("beforeunload", () => timer && clearInterval(timer));
  };
})();

/* ================================================================
   Card appearance + ordering (Admin configures; everyone sees it)
   ================================================================ */
(function () {
  const FIELDS = [
    ["bg",          "Card background"],
    ["border",      "Card border"],
    ["text",        "Drive name"],
    ["label",       "Labels"],
    ["value",       "Values"],
    ["amp",         "Current (A)"],
    ["metricBg",    "Metric strip"],
    ["accentRun",   "Running accent"],
    ["accentFault", "Fault accent"],
    ["accentStop",  "Stopped accent"],
  ];
  const VAR = { bg:"--c-bg", border:"--c-border", text:"--c-text", label:"--c-label",
                value:"--c-value", amp:"--c-amp", metricBg:"--c-metricbg",
                accentRun:"--c-run", accentFault:"--c-fault", accentStop:"--c-stop" };

  let STYLE = {}, DEFAULTS = {}, CAN_EDIT = false;

  function applyStyle(st) {
    const root = document.documentElement;
    Object.keys(VAR).forEach(k => { if (st[k]) root.style.setProperty(VAR[k], st[k]); });
  }

  function buildGaugePicker(choices, current) {
    const box = document.getElementById("gaugePick");
    if (!box) return;
    box.innerHTML = Object.entries(choices).map(([k, v]) =>
      `<option value="${k}"${k === current ? " selected" : ""}>${v.label} (${v.unit})</option>`).join("");
  }

  window.onGaugeChange = function (key) {
    window._gaugeKey = key;
    const g = document.getElementById("vfdGrid");
    if (g) g.dataset.sig = "";      // rebuild so the scale and label change
    vfdRender();
  };

  function buildSwatches() {
    const grid = document.getElementById("colorGrid");
    if (!grid) return;
    grid.innerHTML = FIELDS.map(([k, label]) => `
      <label class="swatch">
        <input type="color" id="c_${k}" value="${STYLE[k] || "#ffffff"}"
               oninput="onColorChange('${k}', this.value)">
        <span class="sw-l">${label}</span>
      </label>`).join("");
  }

  window.onColorChange = function (key, val) {
    STYLE[key] = val;
    applyStyle(STYLE);
  };

  window.toggleCustom = function () {
    const p = document.getElementById("customPanel");
    if (p) p.classList.toggle("hidden");
  };

  window.resetStyle = function () {
    STYLE = Object.assign({}, DEFAULTS);
    applyStyle(STYLE);
    buildSwatches();
    msg("Reset to defaults — press Save to keep it.", "#b45309");
  };

  function msg(t, c) {
    const m = document.getElementById("styleMsg");
    if (m) { m.textContent = t; m.style.color = c || "#556074"; }
  }

  window.saveStyle = async function () {
    try {
      const r = await fetch("/api/vfd/card-style", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ style: STYLE, order: window._vfdOrder || [],
                               gauge: window._gaugeKey || "outfreq" })
      });
      const j = await r.json();
      if (j.ok) { msg("✓ Saved — every user will see this.", "#047857");
                  typeof toast !== "undefined" && toast("Card style saved", "success"); }
      else msg("✗ " + (j.error || "save failed"), "#be123c");
    } catch (e) { msg("✗ network error", "#be123c"); }
  };

  /* ---- Drag to reorder ---------------------------------------- */
  let dragEl = null;
  window.setArrange = function (on) {
    const grid = document.getElementById("vfdGrid");
    if (!grid) return;
    grid.classList.toggle("arranging", on);
    window._arranging = on;
    if (on) {
      wireDrag();                    // attach the drag handlers to every card
    } else {
      [...grid.children].forEach(c => { c.draggable = false; });
    }
    msg(on ? "Drag cards into the order you want, then press Save."
           : "", "#556074");
  };

  window.wireDrag = function () {
    const grid = document.getElementById("vfdGrid");
    if (!grid || !window._arranging) return;
    [...grid.children].forEach(card => {
      card.draggable = true;
      card.ondragstart = e => { dragEl = card; card.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; };
      card.ondragend   = () => { card.classList.remove("dragging"); captureOrder(true); };
      card.ondragover  = e => {
        e.preventDefault();
        if (!dragEl || dragEl === card) return;
        const r = card.getBoundingClientRect();
        const after = (e.clientX - r.left) > r.width / 2;
        grid.insertBefore(dragEl, after ? card.nextSibling : card);
        captureOrder();
      };
      card.ondrop = e => { e.preventDefault(); captureOrder(true); };
    });
  };

  let saveTimer = null;
  function captureOrder(persist) {
    const grid = document.getElementById("vfdGrid");
    if (!grid) return;

    // Only the drives currently on screen were dragged. Writing just those as
    // the whole order would wipe the positions of every other department, so
    // slot the new sequence back into the places those drives already occupied
    // and leave everything else exactly where it was.
    const visible = [...grid.children]
      .map(c => parseInt(c.dataset.devId))
      .filter(n => !isNaN(n));
    if (!visible.length) return;

    const full = (window._vfdOrder || []).slice();
    (window._allDriveIds || []).forEach(id => { if (!full.includes(id)) full.push(id); });

    const slots = [];
    full.forEach((id, i) => { if (visible.includes(id)) slots.push(i); });
    slots.forEach((slot, k) => { full[slot] = visible[k]; });

    window._vfdOrder = full;
    if (persist) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(persistOrder, 600);   // debounce rapid drags
    }
  }

  async function persistOrder() {
    try {
      const r = await fetch("/api/vfd/card-style", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order: window._vfdOrder || [] })
      });
      const j = await r.json();
      if (j.ok) msg("✓ Order saved.", "#047857");
    } catch (e) { msg("✗ could not save order", "#be123c"); }
  }

  /* ---- Load saved style on page open --------------------------- */
  window._stylePromise = (async function initStyle() {
    try {
      const j = await fetch("/api/vfd/card-style", { cache: "no-store" }).then(r => r.json());
      STYLE = j.style || {}; DEFAULTS = j.defaults || {}; CAN_EDIT = !!j.can_edit;
      window._vfdOrder = j.order || [];
      window._gaugeKey = j.gauge || "outfreq";
      applyStyle(STYLE);
      if (CAN_EDIT) {
        const b = document.getElementById("vfdCustomBtn");
        if (b) b.classList.remove("hidden");
        buildSwatches();
        buildGaugePicker(j.gaugeChoices || {}, window._gaugeKey);
      }
    } catch (e) {}
  })();
})();
