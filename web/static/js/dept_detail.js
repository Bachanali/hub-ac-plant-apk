/* dept_detail.js — Department detail page */
const COLORS=['#f59e0b','#06b6d4','#10b981','#8b5cf6','#f97316','#ec4899','#84cc16','#3b82f6',
              '#e11d48','#14b8a6','#a78bfa','#fbbf24','#22d3ee','#4ade80','#fb7185','#60a5fa',
              '#facc15','#2dd4bf','#c084fc','#f472b6'];

/* ── External HTML tooltip ────────────────────────────────────────────
   Chart.js's built-in tooltip can't scroll, so with 20+ meters it grows
   taller than the screen and the lower series get cut off. This custom
   tooltip renders as a scrollable HTML box, positioned to the SIDE of the
   cursor (so the point under the mouse stays visible) and flips left/up when
   it would run off-screen.                                                */
function _getTooltipEl(){
  let el = document.getElementById('chartHtmlTooltip');
  if(!el){
    el = document.createElement('div');
    el.id = 'chartHtmlTooltip';
    el.style.cssText = [
      'position:fixed','z-index:9999','pointer-events:none','opacity:0',
      'transition:opacity .08s','max-height:60vh','overflow-y:auto',
      'background:rgba(15,21,33,0.97)','border:1px solid #243049',
      'border-radius:8px','padding:8px 10px','box-shadow:0 8px 24px rgba(0,0,0,.5)',
      'font-size:11px','line-height:1.5','min-width:180px','max-width:280px'
    ].join(';');
    document.body.appendChild(el);
  }
  return el;
}
function _externalTooltip(unit){
  return (context)=>{
    const {chart, tooltip} = context;
    const el = _getTooltipEl();
    if(tooltip.opacity === 0){ el.style.opacity = '0'; return; }
    // For the trend chart the unit follows the selected tag (_trendUnit);
    // the kWh chart keeps its fixed unit passed in.
    const u = (unit === '__TREND__') ? (_trendUnit || '') : (unit || '');

    // Title (x label)
    let html = '';
    if(tooltip.title && tooltip.title.length){
      html += `<div style="color:#0f172a;font-weight:600;margin-bottom:4px;position:sticky;top:0;background:rgba(15,21,33,0.97);padding-bottom:2px">${tooltip.title[0]}</div>`;
    }
    // One row per series, colour swatch + label + value. Skip null points.
    // Keep the chart's own series order (same order as the legend / cards),
    // rather than sorting by value.
    const items = (tooltip.dataPoints||[]).filter(dp => dp.raw != null);
    items.forEach(dp=>{
      const c = dp.dataset.borderColor || dp.dataset.backgroundColor || '#888';
      const v = parseFloat(dp.raw).toFixed(1);
      html += `<div style="display:flex;align-items:center;gap:6px;white-space:nowrap;color:#334155">
        <span style="width:9px;height:9px;border-radius:2px;background:${c};flex:none"></span>
        <span style="flex:1;overflow:hidden;text-overflow:ellipsis">${dp.dataset.label}</span>
        <span style="color:#fff;font-weight:600">${v} ${u}</span>
      </div>`;
    });
    if(!items.length) html += '<div style="color:#64748b">No values</div>';
    el.innerHTML = html;

    // Position: to the RIGHT of the cursor by default, offset so the point is
    // visible. Flip to the left / clamp vertically if it would overflow.
    const rect = chart.canvas.getBoundingClientRect();
    const OFFSET = 18;
    let x = rect.left + tooltip.caretX + OFFSET;
    let y = rect.top  + tooltip.caretY;
    el.style.opacity = '1';
    const tw = el.offsetWidth, th = el.offsetHeight;
    if(x + tw > window.innerWidth - 8) x = rect.left + tooltip.caretX - tw - OFFSET;  // flip left
    if(x < 8) x = 8;
    y = y - th/2;                                   // vertically centre on cursor
    if(y < 8) y = 8;
    if(y + th > window.innerHeight - 8) y = window.innerHeight - th - 8;
    el.style.left = x + 'px';
    el.style.top  = y + 'px';
  };
}

let _deptId, _trendChart, _kwhChart, _trendLabels=[];
let _arrangeMode=false, _orderIds=[], _dragEl=null;
let _allDatasets=[], _visibleDevs=new Set();
let _trendTags=['__KW__'];   // selected trend tags; '__KW__' = default Active Power (kW)
let _trendUnit='kW';         // display unit for the currently selected tag(s)
let _allKwhDatasets=[], _visibleKwhDevs=new Set();
let _watchedIds=[];   // meters this page is currently watching

// When the page closes or the user navigates away, immediately tell the server
// to stop polling this page's meters — so the next page's meters get polled
// right away (faster data, no waiting for the watch to time out).
function _releaseWatch(){
  if(!_watchedIds.length) return;
  const body=JSON.stringify({ids:_watchedIds});
  // sendBeacon survives page unload; fall back to fetch keepalive.
  try{
    if(navigator.sendBeacon){
      navigator.sendBeacon('/api/watch/release', new Blob([body],{type:'application/json'}));
    }else{
      fetch('/api/watch/release',{method:'POST',headers:{'Content-Type':'application/json'},body,keepalive:true});
    }
  }catch(e){}
}
window.addEventListener('pagehide', _releaseWatch);
window.addEventListener('beforeunload', _releaseWatch);

// Card theme — defaults; overwritten by the server-saved theme on load.
let _cardTheme={
  bg:'#0f1c30', title:'#ffffff', kw:'#f59e0b', kwh:'#10b981', pf:'#8b5cf6',
  volt:'#06b6d4', amp:'#f97316', label:'#94a3b8',
  titleSize:'13', valueSize:'18', labelSize:'10', radius:'14'
};
async function _loadCardTheme(){
  try{
    const r=await fetch('/api/card_theme').then(r=>r.json());
    _cardTheme={..._cardTheme, ...r};
  }catch(e){}
}
const _THEME_KEYS=['bg','title','kw','kwh','pf','volt','amp','label','titleSize','valueSize','labelSize','radius'];
function openThemeModal(){
  _THEME_KEYS.forEach(k=>{
    const el=document.getElementById('th_'+k);
    if(el) el.value=_cardTheme[k];
  });
  document.getElementById('themeModal').classList.remove('hidden');
}
async function saveTheme(){
  const body={};
  _THEME_KEYS.forEach(k=>{
    const el=document.getElementById('th_'+k);
    if(el) body[k]=el.value;
  });
  try{
    await fetch('/api/card_theme',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(body)});
    _cardTheme={..._cardTheme, ...body};
    document.getElementById('themeModal').classList.add('hidden');
    loadDevCards();   // re-render with new theme immediately
  }catch(e){ alert('Could not save theme — please retry.'); }
}
async function resetTheme(){
  try{
    const r=await fetch('/api/card_theme/reset',{method:'POST'}).then(r=>r.json());
    if(r.theme){ _cardTheme={..._cardTheme, ...r.theme}; }
    openThemeModal();   // refresh inputs to defaults
    loadDevCards();
  }catch(e){}
}

function _ld(d){const z=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}`;}
function _ldt(d){const z=n=>String(n).padStart(2,'0');return `${_ld(d)}T${z(d.getHours())}:${z(d.getMinutes())}`;}
function _lbl(s){if(!s)return '';const p=s.split('T');return (p[0]||'').slice(5).replace('-','/')+' '+(p[1]||'').slice(0,5);}
function fmtS(v,d=1){
  if(v==null||isNaN(v))return '0';
  const n=parseFloat(v);
  // Full number — no K/M suffix. Large values rounded to whole, small keep decimals.
  if(Math.abs(n)>=1000) return Math.round(n).toLocaleString('en-US');
  return n.toFixed(d);
}
function fmt(v,d=2){return (v==null||isNaN(v))?'0':parseFloat(v).toFixed(d);}

async function initDeptDetail(deptId){
  _deptId = deptId;
  const now = new Date();
  document.getElementById('tStart').value = _ld(now)+'T00:00';
  document.getElementById('tEnd').value   = _ldt(now);
  // kWh filter defaults
  const z=n=>String(n).padStart(2,'0');
  const mEl=document.getElementById('kwhMonth');
  if(mEl) mEl.value=`${now.getFullYear()}-${z(now.getMonth()+1)}`;
  const yEl=document.getElementById('kwhYear');
  if(yEl){ for(let y=now.getFullYear();y>=now.getFullYear()-5;y--){const o=document.createElement('option');o.value=y;o.textContent=y;yEl.appendChild(o);} }
  _buildCharts();
  await _loadCardTheme();
  _restoreCardSize();
  loadSummary();
  loadDevCards();
  await loadTrendMeterMenu();   // sets the default (first meter only) before the fetch below
  loadTrendTagMenu();
  loadTrend();
  loadKwh();
  setInterval(()=>{ loadSummary(); if(!_arrangeMode) loadDevCards(); }, 3000);
  // Refresh the trend every 60s ONLY while it's showing a live "today" window,
  // so today's line keeps growing and rolls over at midnight. If the user has
  // selected a PAST date range, leave the chart exactly as they set it — no
  // auto-refresh, no snapping back to today.
  setInterval(()=>{ if(!_arrangeMode && _autoAdvanceTrendWindow()) loadTrend(); }, 60000);
}

/* ── Summary bar ─────────────────────────────────────────────────── */
async function loadSummary(){
  const live = await fetch('/api/departments/live?dept='+_deptId).then(r=>r.json()).catch(()=>[]);
  const d    = live.find(x=>x.id==_deptId)||{};
  const kw   = d.kW!=null ? parseFloat(d.kW) : null;
  document.getElementById('totalKw').textContent   = kw!=null ? fmtS(kw) : '--';
  const oc=document.getElementById('onlineCount');
  if(oc) oc.textContent = (d.online||0)+'/'+(d.device_count||0);
}

/* ── Device cards ────────────────────────────────────────────────── */
async function loadDevCards(){
  if(_arrangeMode) return;  // don't re-render while admin is reordering
  const cfg  = await fetch('/api/department/'+_deptId+'/mapped_devices').then(r=>r.json()).catch(()=>({device_ids:[]}));
  const ids  = (cfg.device_ids||[]).map(Number);
  _watchedIds = ids;   // remember which meters this page is watching
  const todayKwh = await fetch('/api/devices/today_kwh').then(r=>r.json()).catch(()=>({}));
  const [cards]  = await Promise.all([
    fetch('/api/devices/cards').then(r=>r.json()).catch(()=>[])
  ]);
  // Order cards by the saved card order (ids is already ordered)
  const cardMap = {};
  cards.forEach(c=>{ cardMap[Number(c.id)] = c; });
  const devCards = ids.map(id=>cardMap[id]).filter(Boolean);
  const grid = document.getElementById('deptDevCards');
  _orderIds = ids.slice();

  // Today Energy (kWh) — sum ONLY the Data-Link meters for this department
  const linkCfg = await fetch('/api/department/'+_deptId+'/devices').then(r=>r.json()).catch(()=>({device_ids:[]}));
  const linkIds = (linkCfg.device_ids||[]).map(Number);
  let sumTodayKwh=0;
  linkIds.forEach(id=>{ sumTodayKwh += (todayKwh[id]||0); });
  const tkEl=document.getElementById('totalKwh');
  if(tkEl) tkEl.textContent = linkIds.length ? fmtS(sumTodayKwh) : '0';

  if(!devCards.length){
    grid.innerHTML=`<div class="col-span-full text-center py-8">
      <div class="text-slate-400 text-sm">No devices linked to this department.</div>
      <div class="text-slate-500 text-xs mt-1">Use the "🔗 Data Link" button above to add meters.</div>
    </div>`;
    return;
  }

  grid.innerHTML = devCards.map(d=>{
    const online=d.online;
    const accent=online?'#10b981':'#ef4444';
    const T=_cardTheme;
    return `
    <div class="scada-card ${online?'':'offline'}" data-id="${d.id}"
         onclick="if(!_arrangeMode)location.href='/device/${d.id}?from='+_deptId"
         style="--accent:${accent};background:${T.bg};border-radius:${T.radius}px">
      <div class="scada-card-top"></div>
      <div class="scada-card-body">
        <div class="flex items-center justify-between mb-2">
          <span class="font-bold truncate flex-1" style="color:${T.title};font-size:${T.titleSize}px">${d.name}</span>
          <span class="scada-status ${online?'on':'off'}">
            <span class="scada-dot"></span>${online?'LIVE':'OFF'}
          </span>
        </div>
        <div class="grid grid-cols-3 gap-1.5 mb-2">
          <div class="scada-kpi" style="--c:${T.kw}">
            <div class="scada-kpi-val" style="font-size:${T.valueSize}px">${fmtS(d.kW)}</div>
            <div class="scada-kpi-lbl" style="font-size:${T.labelSize}px;color:${T.label}">kW</div>
          </div>
          <div class="scada-kpi" style="--c:${T.kwh}">
            <div class="scada-kpi-val" style="font-size:${T.valueSize}px">${fmtS(todayKwh[d.id]||0)}</div>
            <div class="scada-kpi-lbl" style="font-size:${T.labelSize}px;color:${T.label}">Today kWh</div>
          </div>
          <div class="scada-kpi" style="--c:${T.pf}">
            <div class="scada-kpi-val" style="font-size:${T.valueSize}px">${fmt(d.PF,3)}</div>
            <div class="scada-kpi-lbl" style="font-size:${T.labelSize}px;color:${T.label}">PF</div>
          </div>
        </div>
        <div class="scada-card-foot">
          <div class="scada-foot-row">
            <span class="scada-foot-ico v" style="color:${T.volt}">⚡</span>
            <span class="scada-foot-val v" style="color:${T.volt}">${isNaN(d.L1V)?'0':Math.round(d.L1V)} / ${isNaN(d.L2V)?'0':Math.round(d.L2V)} / ${isNaN(d.L3V)?'0':Math.round(d.L3V)}</span>
            <span class="scada-foot-unit" style="color:${T.label}">V</span>
          </div>
          <div class="scada-foot-row">
            <span class="scada-foot-ico a" style="color:${T.amp}">⟳</span>
            <span class="scada-foot-val a" style="color:${T.amp}">${fmtS(d.L1A)} / ${fmtS(d.L2A)} / ${fmtS(d.L3A)}</span>
            <span class="scada-foot-unit" style="color:${T.label}">A</span>
          </div>
        </div>
      </div>
    </div>`;
  }).join('');
  if(_arrangeMode) _applyArrangeMode();
}

/* ── Card arrange (admin drag-reorder) ───────────────────────────── */
/* ── Card size (per-browser persisted) ───────────────────────────── */
// Apply the given width/height to the grid. If w/h omitted, read from sliders.
function _applyCardSize(w, h){
  w = w || document.getElementById('cardW')?.value || 200;
  h = h || document.getElementById('cardH')?.value || 160;
  const grid=document.getElementById('deptDevCards');
  if(grid) grid.style.gridTemplateColumns=`repeat(auto-fill,minmax(${w}px,1fr))`;
  document.documentElement.style.setProperty('--scada-card-minh', h+'px');
}

// Called when an Admin moves a slider → apply live + save to the SERVER so the
// size persists for everyone (no localStorage; every user/device sees it).
let _cardSizeSaveTimer=null;
function setCardSize(){
  const w=document.getElementById('cardW')?.value||200;
  const h=document.getElementById('cardH')?.value||160;
  _applyCardSize(w,h);
  // Debounce the save so dragging the slider doesn't spam the server.
  clearTimeout(_cardSizeSaveTimer);
  _cardSizeSaveTimer=setTimeout(()=>{
    fetch('/api/department/'+_deptId+'/card_size',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({w,h})
    }).catch(()=>{});
  },400);
}

// On page load: fetch the saved size from the server and apply it for ALL users.
async function _restoreCardSize(){
  try{
    const r=await fetch('/api/department/'+_deptId+'/card_size').then(r=>r.json());
    const w=r.w||200, h=r.h||160;
    if(document.getElementById('cardW')) document.getElementById('cardW').value=w;
    if(document.getElementById('cardH')) document.getElementById('cardH').value=h;
    _applyCardSize(w,h);
  }catch(e){ _applyCardSize(); }
}

function toggleArrange(){
  _arrangeMode=!_arrangeMode;
  const btn=document.getElementById('arrangeBtn');
  const grid=document.getElementById('deptDevCards');
  if(_arrangeMode){
    btn.textContent='✓ Save Order';
    btn.classList.add('btn-amber');
    grid.classList.add('arranging');
    _applyArrangeMode();
  }else{
    btn.textContent='⇅ Arrange Cards';
    btn.classList.remove('btn-amber');
    grid.classList.remove('arranging');
    _saveOrder();
  }
}
function _applyArrangeMode(){
  const grid=document.getElementById('deptDevCards');
  [...grid.children].forEach(card=>{
    card.setAttribute('draggable','true');
    card.ondragstart=e=>{ _dragEl=card; card.classList.add('dragging'); e.dataTransfer.effectAllowed='move'; };
    card.ondragend=()=>{ card.classList.remove('dragging'); _dragEl=null; };
    card.ondragover=e=>{
      e.preventDefault();
      if(!_dragEl||_dragEl===card) return;
      const r=card.getBoundingClientRect();
      const after=(e.clientX-r.left)>r.width/2;
      grid.insertBefore(_dragEl, after?card.nextSibling:card);
    };
  });
}
async function _saveOrder(){
  const grid=document.getElementById('deptDevCards');
  const order=[...grid.children].map(c=>parseInt(c.getAttribute('data-id'))).filter(x=>!isNaN(x));
  if(!order.length) return;
  await fetch('/api/department/'+_deptId+'/card_order',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({order})
  }).catch(()=>{});
  typeof toast!=='undefined'&&toast('Card order saved — charts updated','success');
  // Refresh charts to follow the new order
  loadTrend(); loadKwh();
}

/* ── Charts ─────────────────────────────────────────────────────── */
function _buildCharts(){
  const isLight=true;   // light theme only
  const gc=isLight?'#e2e8f0':'#1e293b', tc=isLight?'#475569':'#94a3b8';
  const ttBg=isLight?'rgba(255,255,255,0.97)':'rgba(15,21,33,0.95)';
  const ttTitle=isLight?'#0f172a':'#e2e8f0', ttBody=isLight?'#334155':'#cbd5e1';
  const ttBorder=isLight?'#cbd5e1':'#243049';
  const baseOpts=(yTitle,isBar)=>({
    responsive:true, maintainAspectRatio:false, animation:{duration:200},
    spanGaps:true,
    interaction:{mode:'index', intersect:false},
    plugins:{
      legend:{display:true,position:'top',labels:{color:'#cbd5e1',boxWidth:10,padding:8,font:{size:10}}},
      tooltip:{
        enabled:false,                 // use the custom scrollable HTML tooltip
        external:_externalTooltip(yTitle),
        mode:'index', intersect:false,
      }
    },
    scales:{
      x:{ticks:{color:tc,maxTicksLimit:10,maxRotation:0,font:{size:9}},grid:{color:gc}},
      y:{ticks:{color:tc,font:{size:9}},grid:{color:gc},
         title:{display:true,text:(yTitle==='__TREND__'?(_trendUnit||''):yTitle),color:tc,font:{size:9}},
         beginAtZero:false}
    }
  });

  _trendChart = new Chart(document.getElementById('trendChart').getContext('2d'),
    {type:'line', data:{labels:[],datasets:[]}, options:baseOpts('__TREND__',false)});
  _kwhChart   = new Chart(document.getElementById('kwhChart').getContext('2d'),
    {type:'bar',  data:{labels:[],datasets:[]}, options:{...baseOpts('kWh',true),
      scales:{x:{stacked:true,ticks:{color:tc,maxRotation:0,font:{size:9}},grid:{color:gc}},
               y:{stacked:true,beginAtZero:true,ticks:{color:tc,font:{size:9}},grid:{color:gc},title:{display:true,text:'kWh',color:tc}}}}});
}

/* ── Trend ───────────────────────────────────────────────────────── */
/* ── Trend meter multi-select ────────────────────────────────────── */
let _trendMeters=[];           // selected meter ids — always >=1 once loaded
let _trendMeterAll=[];         // [{id,name}] for the department
let _trendMeterDefaulted=false; // only auto-pick the first meter ONCE per page load
async function loadTrendMeterMenu(){
  const menu=document.getElementById('trendMeterMenu'); if(!menu) return;
  let ids=[], names={};
  try{
    const md=await fetch(`/api/department/${_deptId}/mapped_devices`).then(r=>r.json());
    ids=md.device_ids||[];
    const devs=await fetch('/api/devices').then(r=>r.json()).catch(()=>[]);
    devs.forEach(d=>{ names[parseInt(d.id)]=d.name; });
  }catch(e){}
  _trendMeterAll = ids.map(id=>({id:parseInt(id), name:names[parseInt(id)]||('Meter '+id)}));
  // On the very first load, default the trend to just the FIRST linked meter
  // instead of every meter — with several meters on one department, fetching
  // + drawing all of them on open made the chart slow. There's no "All
  // meters" bulk toggle any more (removed by request); pick any additional
  // meters you want one at a time from this same menu.
  if(!_trendMeterDefaulted){
    _trendMeterDefaulted = true;
    if(_trendMeterAll.length) _trendMeters = [_trendMeterAll[0].id];
  }
  const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const sel=new Set(_trendMeters);
  const row=(val,label,checked)=>`<label class="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-slate-800 cursor-pointer text-xs text-slate-200">`+
      `<input type="checkbox" value="${val}" ${checked?'checked':''} onchange="_onTrendMeterChange(event)"><span>${esc(label)}</span></label>`;
  menu.innerHTML = _trendMeterAll.map(m=>row(m.id, m.name, sel.has(m.id))).join('')
      || `<div class="px-2 py-1.5 text-xs text-slate-500">No meters linked</div>`;
  _updateTrendMeterBtn();
}
function toggleTrendMeters(e){
  if(e) e.stopPropagation();
  const m=document.getElementById('trendMeterMenu'); if(m) m.classList.toggle('hidden');
}
function _updateTrendMeterBtn(){
  const btn=document.getElementById('trendMeterBtn'); if(!btn) return;
  if(_trendMeters.length===1){
    const m=_trendMeterAll.find(x=>x.id===_trendMeters[0]); btn.textContent=m?m.name:'1 meter';
  } else if(_trendMeters.length>1){
    btn.textContent=`${_trendMeters.length} meters`;
  } else {
    btn.textContent='Select meter';
  }
}
function _onTrendMeterChange(e){
  // Always keep at least one meter selected — an empty selection would just
  // show a blank chart, which looks like a bug rather than "nothing chosen".
  const boxes=[...document.querySelectorAll('#trendMeterMenu input[type=checkbox]')];
  if(!boxes.some(c=>c.checked)){
    if(e && e.target) e.target.checked = true;
    return;
  }
  _commitTrendMeters();
}
function _commitTrendMeters(){
  const boxes=[...document.querySelectorAll('#trendMeterMenu input[type=checkbox]')];
  _trendMeters = boxes.filter(c=>c.checked).map(c=>parseInt(c.value));
  _updateTrendMeterBtn();
  _visibleDevs.clear();
  loadTrend();
}
function _trendMeterParams(){
  return _trendMeters.map(id=>`&meters=${id}`).join('');
}

/* ── Trend tag multi-select ──────────────────────────────────────── */
async function loadTrendTagMenu(){
  const menu=document.getElementById('trendTagMenu'); if(!menu) return;
  let tags=[];
  try{ tags=(await fetch(`/api/department/${_deptId}/tags`).then(r=>r.json())).tags||[]; }catch(e){}
  // drop the virtual "Total kWh" (not meaningful on an instantaneous trend)
  tags=tags.filter(t=>t!=='Total kWh');
  const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const row=(val,label,checked)=>`<label class="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-slate-800 cursor-pointer text-xs text-slate-200">`+
      `<input type="checkbox" value="${esc(val)}" ${checked?'checked':''} onchange="_onTrendTagChange()"><span>${esc(label)}</span></label>`;
  menu.innerHTML = row('__KW__','⚡ Active Power (kW)', _trendTags.includes('__KW__'))
    + `<div style="height:1px;background:#f1f5f9;margin:4px 0"></div>`
    + tags.map(t=>row(t,t,_trendTags.includes(t))).join('');
}
function toggleTrendTags(e){
  if(e) e.stopPropagation();
  const m=document.getElementById('trendTagMenu'); if(!m) return;
  m.classList.toggle('hidden');
}
document.addEventListener('click',(e)=>{
  const w=document.getElementById('trendTagWrap'), m=document.getElementById('trendTagMenu');
  if(w&&m&&!w.contains(e.target)) m.classList.add('hidden');
  const mw=document.getElementById('trendMeterWrap'), mm=document.getElementById('trendMeterMenu');
  if(mw&&mm&&!mw.contains(e.target)) mm.classList.add('hidden');
});
function _onTrendTagChange(){
  const menu=document.getElementById('trendTagMenu');
  _trendTags=[...menu.querySelectorAll('input:checked')].map(c=>c.value);
  if(_trendTags.length===0) _trendTags=['__KW__'];   // never empty → fall back to kW
  // update button label
  const btn=document.getElementById('trendTagBtn');
  if(_trendTags.length===1 && _trendTags[0]==='__KW__') btn.textContent='⚡ Active Power (kW)';
  else{
    const names=_trendTags.map(t=>t==='__KW__'?'kW':t);
    btn.textContent = names.length<=2 ? names.join(', ') : `${names.length} tags`;
  }
  _visibleDevs.clear();   // show all new series
  loadTrend();
}
function _trendTagParams(){
  const real=_trendTags.filter(t=>t!=='__KW__');
  let qs=real.map(t=>`&tags=${encodeURIComponent(t)}`).join('');
  if(_trendTags.includes('__KW__')) qs+='&kw=1';
  return qs;
}

function _autoAdvanceTrendWindow(){
  // Called ONLY by the auto-refresh timer. It keeps a live "today" chart moving
  // and rolls it onto the new day after midnight — but it must NEVER touch a
  // past range the user deliberately selected. So it acts only when the window
  // already ends today or later; if the user picked an earlier day, we leave it
  // completely alone.
  const sEl=document.getElementById('tStart'), eEl=document.getElementById('tEnd');
  if(!sEl||!eEl) return false;
  const now=new Date(), todayStr=_ld(now);
  const startDay=(sEl.value||'').slice(0,10);
  const endDay=(eEl.value||'').slice(0,10);
  // User is viewing a PAST range (end is before today) → don't touch it.
  if(endDay && endDay < todayStr) return false;
  if(startDay===todayStr){
    // Live today view: just extend the end time so new points stay in range.
    eEl.value=_ldt(now);
    return true;
  }
  return false;
}

/* Trend loading guard.
   The Apply label is a CONSTANT — never read back from the DOM. Reading it was
   the bug behind "Apply stuck on Loading…": if a second request started while
   the first was still running (e.g. changing the tag right after Apply), it
   saved the button's *current* text — which was already "Loading…" — and later
   restored that, leaving the button stuck even though the chart had rendered.
   A sequence number makes sure only the newest request owns the button. */
const TREND_APPLY_LABEL = 'Apply';
let _trendSeq = 0;
let _trendAbort = null;

function _trendBusy(on){
  const btn = document.getElementById('trendApplyBtn');
  if(!btn) return;
  btn.disabled = !!on;
  btn.textContent = on ? 'Loading…' : TREND_APPLY_LABEL;
}

async function loadTrend(){
  // Load EXACTLY the range shown in the date boxes. Do not adjust the dates
  // here — that would override a date the user just picked.
  const s=document.getElementById('tStart').value;
  const e=document.getElementById('tEnd').value;

  const seq = ++_trendSeq;                 // this call's ticket
  if(_trendAbort){ try{ _trendAbort.abort(); }catch(_){} }
  const ctrl = new AbortController();
  _trendAbort = ctrl;
  _trendBusy(true);
  const empty=document.getElementById('trendEmpty');
  if(empty){ empty.classList.remove('hidden'); empty.textContent='Loading data…'; }

  // Watchdog: whatever happens on the network, never leave the button stuck.
  const watchdog = setTimeout(()=>{ try{ ctrl.abort(); }catch(_){} }, 120000);

  let resp;
  try{
    resp=await fetch(`/api/department/${_deptId}/devices_trend?start=${encodeURIComponent(s)}&end=${encodeURIComponent(e)}${_trendMeterParams()}${_trendTagParams()}`,
                     {signal:ctrl.signal, cache:'no-store'}).then(r=>r.json());
  }catch(err){
    if(seq !== _trendSeq) return;          // superseded — the newer call owns the UI
    resp={datasets:[],labels:[]};
    if(empty) empty.textContent='Could not load data — try again';
  }finally{
    clearTimeout(watchdog);
    // Only the newest request clears the busy state, so an aborted older one
    // can never re-enable (or mislabel) the button.
    if(seq === _trendSeq){ _trendAbort=null; _trendBusy(false); }
  }
  if(seq !== _trendSeq) return;            // a newer request is running

  _allDatasets=resp.datasets||[];
  _trendLabels=resp.labels||[];
  _trendUnit=(resp.unit!==undefined)?resp.unit:'kW';   // unit for the selected tag(s)
  if(empty) empty.textContent='No data for selected period';
  if(_visibleDevs.size===0) _allDatasets.forEach(d=>_visibleDevs.add(d.device));
  _buildToggles('trendToggles',_allDatasets,_visibleDevs,'device',()=>_applyTrend());
  _applyTrend();
}

function _applyTrend(){
  const empty=document.getElementById('trendEmpty');
  const vis=_allDatasets.filter(d=>_visibleDevs.has(d.device));
  if(!vis.length||!_trendLabels.length){
    empty.classList.remove('hidden'); _trendChart.data.datasets=[]; _trendChart.update(); return;
  }
  empty.classList.add('hidden');
  const n=_trendLabels.length;
  const step=Math.max(1,Math.floor(n/80));
  const idx=[]; for(let i=0;i<n;i+=step) idx.push(i);
  _trendChart.data.labels=idx.map(i=>_lbl(_trendLabels[i]));
  _trendChart.data.datasets=vis.map((ds)=>{
    const ci=_allDatasets.indexOf(ds);
    return {label:ds.device,data:idx.map(i2=>ds.data[i2]),
           borderColor:COLORS[ci%COLORS.length],backgroundColor:'transparent',
           borderWidth:2,pointRadius:0,pointHoverRadius:5,tension:0.3,spanGaps:true};
  });
  // Keep the y-axis unit in sync with the selected tag
  if(_trendChart.options?.scales?.y?.title){
    _trendChart.options.scales.y.title.text = _trendUnit || '';
  }
  _trendChart.update();
}

function exportTrend(){
  const s=document.getElementById('tStart').value,e=document.getElementById('tEnd').value;
  window.location=`/api/department/${_deptId}/devices_trend?start=${encodeURIComponent(s)}&end=${encodeURIComponent(e)}${_trendMeterParams()}${_trendTagParams()}&export=xlsx`;
}

/* ── kWh ─────────────────────────────────────────────────────────── */
function onKwhPeriodChange(){
  const p=document.getElementById('kwhPeriod').value;
  document.getElementById('kwhMonth').style.display = p==='daily'?'block':'none';
  document.getElementById('kwhYear').style.display  = p==='monthly'?'block':'none';
  loadKwh();
}

function _kwhBucketLabels(labels){
  const p=document.getElementById('kwhPeriod').value;
  if(p==='monthly'){
    const M=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    return labels.map(b=>M[parseInt(b)-1]||b);
  }
  return labels;
}

async function loadKwh(){
  const period=document.getElementById('kwhPeriod').value;
  const params=new URLSearchParams({period});
  if(period==='daily')   params.set('month',document.getElementById('kwhMonth').value);
  if(period==='monthly') params.set('year',document.getElementById('kwhYear').value);
  const resp=await fetch(`/api/department/${_deptId}/devices_consumption?${params}`)
              .then(r=>r.json()).catch(()=>({datasets:[],labels:[]}));
  _allKwhDatasets=resp.datasets||[];
  const labels=_kwhBucketLabels(resp.labels||[]);
  if(_visibleKwhDevs.size===0) _allKwhDatasets.forEach(d=>_visibleKwhDevs.add(d.device));
  _buildToggles('kwhToggles',_allKwhDatasets,_visibleKwhDevs,'device',()=>_applyKwh(labels));
  _applyKwh(labels);
}

function _applyKwh(labels){
  const empty=document.getElementById('kwhEmpty');
  const vis=_allKwhDatasets.filter(d=>_visibleKwhDevs.has(d.device));
  if(!vis.length||!labels.length){empty.classList.remove('hidden');return;}
  empty.classList.add('hidden');
  _kwhChart.data.labels=labels;
  _kwhChart.data.datasets=vis.map((ds)=>{
    const ci=_allKwhDatasets.indexOf(ds);
    return {
      label:ds.device, data:ds.data,
      backgroundColor:COLORS[ci%COLORS.length],
      borderColor:COLORS[ci%COLORS.length], borderWidth:0, borderRadius:0,
      stack:'kwh'
    };
  });
  _kwhChart.update();
}

function exportKwh(){
  const period=document.getElementById('kwhPeriod').value;
  const params=new URLSearchParams({period,export:'xlsx'});
  if(period==='daily')   params.set('month',document.getElementById('kwhMonth').value);
  if(period==='monthly') params.set('year',document.getElementById('kwhYear').value);
  window.location=`/api/department/${_deptId}/devices_consumption?${params}`;
}

/* ── Toggle pills ────────────────────────────────────────────────── */
function _buildToggles(containerId, datasets, visSet, key, onToggle){
  // Pills removed — Chart.js legend is used for toggling instead.
  // Ensure all series are visible by default.
  datasets.forEach(ds=>visSet.add(ds[key]));
  const box=document.getElementById(containerId);
  if(box) box.innerHTML='';
}

/* ── Data Link ───────────────────────────────────────────────────── */
async function openLinkModal(){
  const [devs,cfg]=await Promise.all([
    fetch('/api/devices').then(r=>r.json()).catch(()=>[]),
    fetch('/api/department/'+_deptId+'/devices').then(r=>r.json()).catch(()=>({device_ids:[]}))
  ]);
  const linked=new Set((cfg.device_ids||[]).map(String));
  const list=document.getElementById('linkDevList');
  list.innerHTML=devs.length?devs.map(d=>`
    <label class="flex items-center gap-3 p-2 rounded hover:bg-slate-700/50 cursor-pointer">
      <input type="checkbox" value="${d.id}" ${linked.has(String(d.id))?'checked':''}
             class="w-4 h-4 accent-amber-500">
      <div>
        <div class="text-white text-sm font-medium">${d.name}</div>
        <div class="text-slate-400 text-xs">${d.conn_type||''} ${d.host||''}</div>
      </div>
    </label>`).join('')
  :'<p class="text-slate-400 text-sm">No devices configured.</p>';
  document.getElementById('linkModal').classList.remove('hidden');
}

async function saveLink(){
  const checked=[...document.querySelectorAll('#linkDevList input:checked')].map(cb=>parseInt(cb.value));
  await fetch('/api/department/'+_deptId+'/devices',{method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({device_ids:checked})});
  document.getElementById('linkModal').classList.add('hidden');
  _visibleDevs.clear(); _visibleKwhDevs.clear();
  loadSummary(); loadDevCards(); loadTrend(); loadKwh();
  typeof toast!=='undefined'&&toast('Data link saved','success');
}
