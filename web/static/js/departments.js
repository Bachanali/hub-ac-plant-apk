/* departments.js — department cards with data-link config */
const COLORS = ['#f59e0b','#06b6d4','#10b981','#8b5cf6','#f97316','#ec4899','#84cc16','#3b82f6'];
let _editDeptId = null, _linkDeptId = null, _allDevices = [];

/* ── Department-card theme + ordering (admin) ─────────────────────── */
const _DEPT_THEME_KEYS = ['bg','title','power','desc','label','online','titleSize','valueSize','labelSize','radius'];
let _deptTheme = {
  bg:'', title:'', power:'', desc:'', label:'', online:'',
  titleSize:'', valueSize:'', labelSize:'', radius:'16'
};
let _deptOrder = [];          // saved department-tile order (ids)
let _deptArrangeMode = false; // admin drag-reorder in progress
let _deptDragEl = null;

async function _loadDeptTheme(){
  try{ const r=await fetch('/api/dept_card_theme').then(r=>r.json()); _deptTheme={..._deptTheme, ...r}; }catch(e){}
}
async function _loadDeptOrder(){
  try{ const r=await fetch('/api/dept_card_order').then(r=>r.json()); _deptOrder=(r.order||[]).map(Number); }catch(e){}
}

function initDepartments() {
  Promise.all([_loadDeptTheme(), _loadDeptOrder()]).finally(loadCards);
  setInterval(loadCards, 5000);
  // Release this page's watched drives immediately on navigate-away so the
  // next page's drives start polling within a second.
  window.addEventListener('beforeunload', _deptReleaseWatch);
}

let _deptWatchedIds = [];
function _deptReleaseWatch(){
  if(!_deptWatchedIds.length) return;
  const body=JSON.stringify({ids:_deptWatchedIds});
  try{
    if(navigator.sendBeacon){
      navigator.sendBeacon('/api/watch/release', new Blob([body],{type:'application/json'}));
    } else {
      fetch('/api/watch/release',{method:'POST',headers:{'Content-Type':'application/json'},body,keepalive:true});
    }
  }catch(e){}
}

async function loadCards() {
  if (_deptArrangeMode) return;   // don't re-render while admin is reordering
  const [live, depts] = await Promise.all([
    fetch('/api/departments/live').then(r=>r.json()).catch(()=>[]),
    fetch('/api/departments').then(r=>r.json()).catch(()=>[])
  ]);
  const grid = document.getElementById('deptCards');
  if (!depts.length) { grid.innerHTML='<p class="text-slate-400 col-span-full text-sm">No departments. Click "+ Add Department" to create one.</p>'; return; }

  const liveMap = {};
  live.forEach(l => liveMap[l.id] = l);
  // Remember which drives this page is watching (for release on navigate-away)
  try{
    const s=new Set();
    live.forEach(l => (l.device_ids||[]).forEach(id => s.add(Number(id))));
    _deptWatchedIds = [...s];
  }catch(e){}

  // Apply the admin-saved tile order: saved ids first, then any new depts.
  if (_deptOrder.length) {
    const pos = {}; _deptOrder.forEach((id,i)=>pos[id]=i);
    depts.sort((a,b)=>{
      const pa = pos[parseInt(a.id)], pb = pos[parseInt(b.id)];
      if (pa==null && pb==null) return 0;
      if (pa==null) return 1;
      if (pb==null) return -1;
      return pa-pb;
    });
  }

  const T = _deptTheme;
  // Admin theme values are applied ONLY when actually set, so the default
  // (professional) look below comes from the stylesheet, not inline colors.
  const stName   = `${T.title?`color:${T.title};`:''}${T.titleSize?`font-size:${T.titleSize}px;`:''}`;
  const stDesc   = T.desc ? `color:${T.desc};` : '';
  const stLabel  = `${T.label?`color:${T.label};`:''}${T.labelSize?`font-size:${T.labelSize}px;`:''}`;
  const stVal    = T.valueSize ? `font-size:${T.valueSize}px;` : '';
  const stOnline = T.online ? `color:${T.online};` : '';
  const html = depts.map((d,i) => {
    const l = liveMap[parseInt(d.id)] || {};
    const clr = COLORS[i%COLORS.length];
    const kw  = l.kW != null ? parseFloat(l.kW).toFixed(2) : '--';
    const cnt = l.device_count != null ? l.device_count : (l.device_ids||[]).length;
    const onl = l.online != null ? l.online : 0;
    const pct = cnt>0 ? Math.round(onl/cnt*100) : 0;
    const accent = (T.power && T.power!=='') ? T.power : clr;
    const bg  = T.bg ? `background:${T.bg};` : '';
    const rad = (T.radius && T.radius!=='') ? `border-radius:${T.radius}px;` : '';
    const nm  = (d.name||'').replace(/"/g,'&quot;');
    return `
    <div class="dept-tile" data-id="${d.id}"
         style="--tile-accent:${accent};${bg}${rad}min-height:var(--dept-card-minh,168px)">
      <div class="dt-head">
        <div class="dt-ico">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"
               stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V7l7-4v18"/><path d="M19 21V11l-6-4"/><path d="M9 10h.01M9 14h.01M9 18h.01M15 14h.01M15 18h.01"/></svg>
        </div>
        <div class="dt-tt">
          <div class="dt-name" style="${stName}" title="${nm}">${d.name}</div>
          <div class="dt-desc" style="${stDesc}">${d.description||'—'}</div>
        </div>
        <span class="dt-chip ${onl>0?'on':''}"><i></i>${onl>0?'Online':'Offline'}</span>
      </div>

      <div class="dt-power">
        <div>
          <div class="cap" style="${stLabel}">Active power</div>
          <div class="vwrap">
            <span class="v" style="color:${accent};${stVal}">${kw}</span><span class="u">kW</span>
          </div>
        </div>
        <div class="dt-count">
          <div class="n" style="${stOnline}">${onl}<i>/${cnt}</i></div>
          <span class="c" style="${stLabel}">drives online</span>
        </div>
      </div>

      <div class="dt-online">
        <div class="row" style="${stLabel}">
          <span>Availability</span><span class="pct">${pct}%</span>
        </div>
        <div class="track"><div class="fill" style="width:${pct}%;background:${accent}"></div></div>
      </div>

      <div class="dt-actions">
        <a href="/department/${d.id}" class="dt-btn primary">Open →</a>
        ${_canEdit ? `
        <button onclick="openLinkModal(${d.id},'${(d.name||'').replace(/'/g,"\\'")}')" class="dt-btn" title="Link drives">🔗</button>
        <button onclick="openEditDept(${d.id})" class="dt-btn icon" title="Edit">✏</button>
        <button onclick="delDept(${d.id})" class="dt-btn icon danger" title="Delete">✕</button>
        ` : ''}
      </div>
    </div>`;
  }).join('');
  grid.innerHTML = html;
}

/* ── Card Theme (admin) ──────────────────────────────────────────── */
function openDeptTheme(){
  _DEPT_THEME_KEYS.forEach(k=>{
    const el=document.getElementById('dth_'+k);
    if(!el) return;
    if(k==='bg' || k==='power'){
      const auto=document.getElementById('dth_'+k+'_auto');
      const isAuto = !_deptTheme[k];
      if(auto){ auto.checked=isAuto; el.disabled=isAuto; }
      el.value=_deptTheme[k] || (k==='bg' ? '#101a2e' : '#f59e0b');
    } else {
      el.value=_deptTheme[k];
    }
  });
  document.getElementById('deptThemeModal').classList.remove('hidden');
}
async function saveDeptTheme(){
  const body={};
  _DEPT_THEME_KEYS.forEach(k=>{
    const el=document.getElementById('dth_'+k);
    if(!el) return;
    if(k==='bg' || k==='power'){
      const auto=document.getElementById('dth_'+k+'_auto');
      body[k] = (auto && auto.checked) ? '' : el.value;   // "" = auto/per-dept
    } else {
      body[k]=el.value;
    }
  });
  try{
    await fetch('/api/dept_card_theme',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    _deptTheme={..._deptTheme, ...body};
    document.getElementById('deptThemeModal').classList.add('hidden');
    loadCards();
  }catch(e){ alert('Could not save theme — please retry.'); }
}
async function resetDeptTheme(){
  try{
    const r=await fetch('/api/dept_card_theme/reset',{method:'POST'}).then(r=>r.json());
    if(r.theme){ _deptTheme={..._deptTheme, ...r.theme}; }
    openDeptTheme();
    loadCards();
  }catch(e){}
}

/* ── Arrange / reorder tiles (admin drag-and-drop) ───────────────── */
function toggleDeptArrange(){
  _deptArrangeMode=!_deptArrangeMode;
  const btn=document.getElementById('deptArrangeBtn');
  const grid=document.getElementById('deptCards');
  if(_deptArrangeMode){
    btn.textContent='✓ Save Order'; btn.classList.add('btn-amber');
    grid.classList.add('arranging');
    _applyDeptArrange();
  }else{
    btn.textContent='⇅ Arrange Cards'; btn.classList.remove('btn-amber');
    grid.classList.remove('arranging');
    _saveDeptOrder();
  }
}
function _applyDeptArrange(){
  const grid=document.getElementById('deptCards');
  [...grid.children].forEach(card=>{
    card.setAttribute('draggable','true');
    card.style.cursor='grab';
    card.ondragstart=e=>{ _deptDragEl=card; card.classList.add('dragging'); e.dataTransfer.effectAllowed='move'; };
    card.ondragend=()=>{ card.classList.remove('dragging'); _deptDragEl=null; };
    card.ondragover=e=>{
      e.preventDefault();
      if(!_deptDragEl||_deptDragEl===card) return;
      const r=card.getBoundingClientRect();
      const after=(e.clientX-r.left)>r.width/2;
      grid.insertBefore(_deptDragEl, after?card.nextSibling:card);
    };
  });
}
async function _saveDeptOrder(){
  const grid=document.getElementById('deptCards');
  const order=[...grid.children].map(c=>parseInt(c.getAttribute('data-id'))).filter(x=>!isNaN(x));
  if(!order.length) return;
  _deptOrder=order.slice();
  try{
    await fetch('/api/dept_card_order',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({order})});
    typeof toast!=='undefined' && toast('Department order saved','success');
  }catch(e){ alert('Could not save order — please retry.'); }
  loadCards();
}

/* ── Data Link modal ─────────────────────────────────────────────────── */
async function openLinkModal(deptId, deptName) {
  _linkDeptId = deptId;
  document.getElementById('linkDeptName').textContent = deptName;
  const [devs, cfg] = await Promise.all([
    fetch('/api/devices').then(r=>r.json()),
    fetch(`/api/department/${deptId}/devices`).then(r=>r.json())
  ]);
  _allDevices = devs;
  const linked = new Set((cfg.device_ids||[]).map(String));
  const list   = document.getElementById('linkDeviceList');
  if (!devs.length) { list.innerHTML='<p class="text-slate-400 text-sm">No devices configured yet.</p>'; }
  else {
    list.innerHTML = devs.map(d=>`
      <label class="flex items-center gap-3 p-2 rounded-lg hover:bg-slate-700/50 cursor-pointer">
        <input type="checkbox" value="${d.id}" ${linked.has(String(d.id))?'checked':''}
               class="w-4 h-4 accent-amber-500">
        <div>
          <div class="text-white text-sm font-medium">${d.name}</div>
          <div class="text-slate-400 text-xs">${d.department} / ${d.location} — ${d.conn_type||''} ${d.host||''}</div>
        </div>
      </label>`).join('');
  }
  document.getElementById('linkModal').classList.remove('hidden');
}
function closeLinkModal() { document.getElementById('linkModal').classList.add('hidden'); }
async function saveLinkModal() {
  const checked = [...document.querySelectorAll('#linkDeviceList input[type=checkbox]:checked')].map(cb=>parseInt(cb.value));
  await fetch(`/api/department/${_linkDeptId}/devices`, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({device_ids: checked})
  });
  closeLinkModal(); loadCards();
  typeof toast!=='undefined' && toast('Data link saved', 'success');
}


/* ── Show department devices ─────────────────────────────────────── */
async function openDeptDevices(deptId, deptName) {
  document.getElementById('deptDevTitle').textContent = deptName + ' — Devices';
  document.getElementById('deptDevSub').textContent   = 'Live data for devices linked to this department';
  document.getElementById('deptDevModal').classList.remove('hidden');
  const grid = document.getElementById('deptDevCards');
  grid.innerHTML = '<div class="text-slate-400 text-sm col-span-full text-center py-8">Loading…</div>';

  // Get linked device IDs
  const cfg  = await fetch('/api/department/'+deptId+'/devices').then(r=>r.json()).catch(()=>({device_ids:[]}));
  const ids  = cfg.device_ids||[];
  if(!ids.length){
    grid.innerHTML='<p class="text-slate-400 text-sm col-span-full text-center py-8">No devices linked. Use "🔗 Link" to add drives.</p>';
    return;
  }
  // Get live cards
  const cards = await fetch('/api/devices/cards').then(r=>r.json()).catch(()=>[]);
  const devCards = cards.filter(c=>ids.includes(c.id)||ids.includes(String(c.id)));
  if(!devCards.length){
    grid.innerHTML='<p class="text-slate-400 text-sm col-span-full text-center py-8">No live data yet for linked devices.</p>';
    return;
  }
  const fmt=v=>(v==null||isNaN(v))?'--':parseFloat(v).toFixed(1);
  const fmtS=(v,d=1)=>{if(v==null||isNaN(v))return '--';const n=parseFloat(v);if(Math.abs(n)>=1e6)return (n/1e6).toFixed(d)+'M';if(Math.abs(n)>=1e4)return (n/1e3).toFixed(d)+'K';if(Math.abs(n)>=1000)return n.toFixed(0);return n.toFixed(d);};
  grid.innerHTML = devCards.map(d=>`
    <div class="panel rounded-lg p-3 cursor-pointer hover:border-amber-500/30 border border-transparent transition-all"
         onclick="location.href='/device/${d.id}?from=${deptId}'">
      <div class="flex items-center justify-between mb-1">
        <span class="text-white font-semibold text-xs truncate flex-1">${d.name}</span>
        <span class="text-xs px-1.5 py-0.5 rounded font-bold ${d.online?'bg-emerald-900 text-emerald-300':'bg-slate-700 text-slate-400'}">${d.online?'Live':'Off'}</span>
      </div>
      <div class="grid grid-cols-3 gap-1 my-2">
        <div class="bg-slate-800/60 rounded p-1.5 text-center"><div class="font-mono font-bold text-amber-400" style="font-size:13px">${fmtS(d.kW)}</div><div class="text-slate-500 text-xs">kW</div></div>
        <div class="bg-slate-800/60 rounded p-1.5 text-center"><div class="font-mono font-bold text-emerald-400" style="font-size:13px">${fmtS(d.kWh)}</div><div class="text-slate-500 text-xs">kWh</div></div>
        <div class="bg-slate-800/60 rounded p-1.5 text-center"><div class="font-mono font-bold text-violet-400" style="font-size:13px">${fmt(d.PF)}</div><div class="text-slate-500 text-xs">PF</div></div>
      </div>
      <div class="flex justify-between" style="font-size:10px">
        <span class="text-cyan-400 font-mono">${isNaN(d.L1V)?'--':Math.round(d.L1V)} / ${isNaN(d.L2V)?'--':Math.round(d.L2V)} / ${isNaN(d.L3V)?'--':Math.round(d.L3V)} V</span>
      </div>
    </div>`).join('');
}

/* ── Add / Edit dept modal ───────────────────────────────────────────── */
function openAddDept() {
  _editDeptId = null;
  document.getElementById('deptModalTitle').textContent = 'Add Department';
  document.getElementById('deptName').value = '';
  document.getElementById('deptDesc').value = '';
  document.getElementById('deptModal').classList.remove('hidden');
}
async function openEditDept(id) {
  _editDeptId = id;
  const rows = await fetch('/api/departments').then(r=>r.json());
  const d    = rows.find(x=>parseInt(x.id)===id); if(!d) return;
  document.getElementById('deptModalTitle').textContent = 'Edit Department';
  document.getElementById('deptName').value = d.name||'';
  document.getElementById('deptDesc').value = d.description||'';
  document.getElementById('deptModal').classList.remove('hidden');
}
function closeDeptModal() { document.getElementById('deptModal').classList.add('hidden'); }
async function saveDept() {
  const payload = { name: document.getElementById('deptName').value,
                    description: document.getElementById('deptDesc').value };
  const url    = _editDeptId ? `/api/departments/${_editDeptId}` : '/api/departments';
  const method = _editDeptId ? 'PUT' : 'POST';
  await fetch(url, {method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)});
  closeDeptModal(); loadCards();
  typeof toast!=='undefined' && toast(_editDeptId?'Department updated':'Department added','success');
}
async function delDept(id) {
  if (!confirm('Delete this department?')) return;
  await fetch(`/api/departments/${id}`, {method:'DELETE'});
  loadCards();
  typeof toast!=='undefined' && toast('Department deleted','info');
}
