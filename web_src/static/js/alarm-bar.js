/* ==================================================================
   alarm-bar.js — the one alarm button + popup, on EVERY page.
   Replaces the old auto-popping toast cards (alarm-popup.js): faults
   are now reported only here, through the badge count and the popup.
   The button is parked in each page's own top toolbar. On the department
   dashboard it follows the selected plant; elsewhere it counts all plants.
   ================================================================== */
(function () {
  const POLL_MS = 3000;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtDur = s => {
    s = Math.max(0, parseInt(s) || 0);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    if (h) return `${h}h ${m}m`;
    if (m) return `${m}m ${sec}s`;
    return `${sec}s`;
  };

  let ALARMS = [], panelOpen = false, timer = null;
  let scope = { id: "", name: "", deptPlant: {} };

  // The dashboard calls this with its plant filter; any other page just
  // leaves the scope empty (= all plants).
  window.setAlarmBarScope = function (id, name, deptPlant) {
    scope = { id: String(id || ""), name: name || "", deptPlant: deptPlant || {} };
    refresh();
  };

  function inScope(a) {
    if (!scope.id) return true;
    const dept = String(a.department || "").toLowerCase().trim();
    return String(scope.deptPlant[dept] || "0") === scope.id;
  }
  function visible() { return ALARMS.filter(inScope); }

  function alarmTime(a) {
    if (window.faultClockText && a.since) return faultClockText(a.since, a.duration_s);
    return fmtDur(a.duration_s) + " ago";
  }

  function renderPanel() {
    const list = document.getElementById("apList");
    if (!list) return;
    const rows = visible();
    const n = rows.length;
    const s = document.getElementById("apScope");
    if (s) s.textContent = scope.name ? scope.name : "All plants";

    const st = document.getElementById("apStatus");
    const stTxt = document.getElementById("apStatusTxt");
    if (st) st.classList.toggle("bad", n > 0);
    if (stTxt) stTxt.textContent = n ? `${n} active` : "All clear";

    const depts = new Set(rows.map(a => String(a.department || ""))).size;
    const oldest = rows.reduce((m, a) => Math.max(m, Number(a.duration_s) || 0), 0);
    const sum = document.getElementById("apSummary");
    if (sum) sum.innerHTML = `
      <div class="ap-stat${n ? " alert" : ""}"><span class="as-k">Active faults</span>
        <span class="as-v">${n}</span></div>
      <div class="ap-stat"><span class="as-k">Areas affected</span>
        <span class="as-v">${depts}</span></div>
      <div class="ap-stat"><span class="as-k">Oldest fault</span>
        <span class="as-v">${esc(oldest ? fmtDur(oldest) : "—")}</span></div>`;

    if (!n) {
      list.innerHTML = `<div class="ap-empty"><span class="ap-ok">✓</span>
        <b>All clear</b><span>No active faults in this view.</span></div>`;
      return;
    }
    list.innerHTML = rows.map(a => {
      const dev = String(a.device || "");
      const label = (String(a.label || a.tag || "Alarm").replace(dev, "").trim()) || a.tag || "Alarm";
      const where = [a.plant, a.department].filter(Boolean).map(esc).join(" › ");
      const val = a.value != null ? ` · ${Number(a.value).toFixed(1)}` : "";
      return `<div class="ap-row" onclick="location.href='/device/${Number(a.device_id)}'"
                   title="Open ${esc(dev)}">
        <span class="ap-i">⚠</span>
        <span class="ap-main">
          <span class="ap-t">${esc(dev || a.tag || "Alarm")}${where ? " · " + where : ""}</span>
          <span class="ap-s">${esc(label)}${val}</span>
          <span class="ap-tag">${esc(a.tag || "Fault")}</span>
        </span>
        <span class="ap-d"><span class="ap-time">${esc(alarmTime(a))}</span>
          <span class="ap-go">VIEW →</span></span>
      </div>`;
    }).join("");
  }

  async function refresh() {
    try {
      const j = await fetch("/api/alarms/active", { cache: "no-store" }).then(r => r.json());
      ALARMS = Array.isArray(j.active) ? j.active : [];
    } catch (e) { /* keep the last reading on a transient hiccup (e.g. login page) */ }
    const n = visible().length;
    const btn = document.getElementById("globalAlarmBtn");
    const cnt = document.getElementById("globalAlarmCount");
    if (btn) {
      btn.classList.toggle("bad", n > 0);
      btn.title = n ? `${n} active alarm${n === 1 ? "" : "s"}` : "No active alarms";
    }
    if (cnt) cnt.textContent = n;
    // Plant-overview bands (gv + dashboard) show the same scoped count.
    document.querySelectorAll(".ph-alarmv").forEach(el => {
      el.textContent = n;
      const cell = el.closest(".ph-count");
      if (cell) cell.classList.toggle("bad", n > 0);
    });
    if (panelOpen) renderPanel();
  }
  window.refreshAlarmBar = refresh;

  window.toggleAlarmPanel = function (e) {
    if (e) e.stopPropagation();
    panelOpen = !panelOpen;
    const p = document.getElementById("alarmPanel");
    if (p) p.classList.toggle("open", panelOpen);
    if (panelOpen) { renderPanel(); refresh(); }
  };
  window.closeAlarmPanel = function () {
    panelOpen = false;
    const p = document.getElementById("alarmPanel");
    if (p) p.classList.remove("open");
  };
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && panelOpen) closeAlarmPanel();
  });

  document.addEventListener("DOMContentLoaded", () => {
    // Every page has its own top toolbar (marked data-alarm-bar). Park the
    // button at that bar's right end; if a page has no marker, it stays
    // floating instead of disappearing.
    const host = document.querySelector("[data-alarm-bar]");
    const btn = document.getElementById("globalAlarmBtn");
    if (host && btn) { host.appendChild(btn); btn.classList.add("in-bar"); }
    refresh();
    timer = setInterval(refresh, POLL_MS);
  });
  window.addEventListener("beforeunload", () => { if (timer) clearInterval(timer); });
})();
