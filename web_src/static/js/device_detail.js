/* device_detail.js — individual device page (dynamic KPI cards) */
const COLORS = ['#d97706','#06b6d4','#10b981','#8b5cf6','#f97316',
                 '#ec4899','#84cc16','#3b82f6','#e11d48','#14b8a6','#7c3aed','#ea580c'];

/* ── Scrollable external tooltip (positioned to the side of the cursor) ── */
function _getTooltipEl(){
  let el = document.getElementById('chartHtmlTooltip');
  if(!el){
    el = document.createElement('div');
    el.id = 'chartHtmlTooltip';
    el.style.cssText = [
      'position:fixed','z-index:9999','pointer-events:none','opacity:0',
      'transition:opacity .08s','max-height:60vh','overflow-y:auto',
      'background:rgba(255,255,255,0.98)','border:1px solid #cbd5e1',
      'border-radius:9px','padding:9px 11px','box-shadow:0 10px 28px rgba(15,23,42,.16)',
      'font-size:11px','line-height:1.5','min-width:180px','max-width:300px'
    ].join(';');
    document.body.appendChild(el);
  }
  return el;
}
function _externalTooltip(context){
  const {chart, tooltip} = context;
  const el = _getTooltipEl();
  if(tooltip.opacity === 0){ el.style.opacity='0'; return; }
  let html='';
  if(tooltip.title && tooltip.title.length){
    html += `<div style="color:#0b1220;font-weight:700;margin-bottom:5px;position:sticky;top:0;background:rgba(255,255,255,0.98);padding-bottom:3px;border-bottom:1px solid #e2e8f0">${tooltip.title[0]}</div>`;
  }
  const items=(tooltip.dataPoints||[]).filter(dp=>dp.raw!=null);
  items.forEach(dp=>{
    const c=dp.dataset.borderColor||dp.dataset.backgroundColor||'#888';
    const u=dp.dataset._unit||'';
    const v=parseFloat(dp.raw).toFixed(2);
    html += `<div style="display:flex;align-items:center;gap:6px;white-space:nowrap;color:#334155">
      <span style="width:9px;height:9px;border-radius:2px;background:${c};flex:none"></span>
      <span style="flex:1;overflow:hidden;text-overflow:ellipsis">${dp.dataset.label}</span>
      <span style="color:#0b1220;font-weight:700;font-variant-numeric:tabular-nums">${v} ${u}</span></div>`;
  });
  if(!items.length) html+='<div style="color:#64748b">No values</div>';
  el.innerHTML=html;
  const rect=chart.canvas.getBoundingClientRect();
  const OFFSET=18;
  let x=rect.left+tooltip.caretX+OFFSET, y=rect.top+tooltip.caretY;
  el.style.opacity='1';
  const tw=el.offsetWidth, th=el.offsetHeight;
  if(x+tw>window.innerWidth-8) x=rect.left+tooltip.caretX-tw-OFFSET;
  if(x<8) x=8;
  y=y-th/2;
  if(y<8) y=8;
  if(y+th>window.innerHeight-8) y=window.innerHeight-th-8;
  el.style.left=x+'px'; el.style.top=y+'px';
}

const TAG_AXIS = {
  kw:'yPower', kwh:'yEnergy', pf:'yPF',
  l1v:'yVolt', l2v:'yVolt', l3v:'yVolt', l12v:'yVolt', l23v:'yVolt', l31v:'yVolt',
  l1a:'yCurr', l2a:'yCurr', l3a:'yCurr'
};


/* ── Tag sort order — logical energy drive sequence ────────────────
   0-2:  Power (kW, kWh, PF)
   3:    Frequency
   10-12: Phase voltages L1V, L2V, L3V
   20-22: Phase currents L1A, L2A, L3A
   30-32: Line voltages L12V, L23V, L31V
   40-45: THD%
   99:    Everything else
────────────────────────────────────────────────────────────────── */
function _tagPri(name) {
  const n = (name||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  /* Power metrics */
  if (/^kw$|activepow|eqvkw|realpower/.test(n) && !/kwh|kvar|kva/.test(n)) return 0;
  if (/kwh|energy|kwhtotal/.test(n))             return 1;
  if (/^pf$|powerfac|eqvpf|cosphi/.test(n))      return 2;
  if (/freq/.test(n))                             return 3;
  /* Line voltages FIRST (before phase voltages, more specific) */
  if (/l12|l1l2/.test(n))                         return 30;
  if (/l23|l2l3/.test(n))                         return 31;
  if (/l31|l3l1/.test(n))                         return 32;
  /* Phase voltages (line voltages already caught above) */
  if (/l1v|l1volt|l1n|vl1|uan/.test(n) && !/l1a|thd/.test(n))  return 10;
  if (/l2v|l2volt|l2n|vl2|ubn/.test(n) && !/l2a|thd/.test(n))  return 11;
  if (/l3v|l3volt|l3n|vl3|ucn/.test(n) && !/l3a|thd/.test(n))  return 12;
  /* Phase currents */
  if (/l1a|l1amp|l1cur|il1/.test(n) && !/thd/.test(n))  return 20;
  if (/l2a|l2amp|l2cur|il2/.test(n) && !/thd/.test(n))  return 21;
  if (/l3a|l3amp|l3cur|il3/.test(n) && !/thd/.test(n))  return 22;
  /* THD — voltage THD */
  if (/l1.*volt.*thd|l1volt.*thd|thd.*l1volt|l1v.*thd/.test(n)) return 40;
  if (/l2.*volt.*thd|l2volt.*thd|thd.*l2volt|l2v.*thd/.test(n)) return 41;
  if (/l3.*volt.*thd|l3volt.*thd|thd.*l3volt|l3v.*thd/.test(n)) return 42;
  /* THD — current THD */
  if (/l1.*amp.*thd|l1amp.*thd|thd.*l1amp|l1a.*thd/.test(n))    return 43;
  if (/l2.*amp.*thd|l2amp.*thd|thd.*l2amp|l2a.*thd/.test(n))    return 44;
  if (/l3.*amp.*thd|l3amp.*thd|thd.*l3amp|l3a.*thd/.test(n))    return 45;
  /* catch-all THD */
  if (/thd/.test(n))    return 46;
  /* reactive / apparent power */
  if (/kvar/.test(n))   return 50;
  if (/kva/.test(n))    return 51;
  return 99;
}
let _devId, _trendChart, _kwhChart, _datasets=[], _visibleTags=new Set(), _trendLabels=[], _allDeviceTags=[];

function _releaseDevWatch(){
  if(_devId==null) return;
  const body=JSON.stringify({ids:[_devId]});
  try{
    if(navigator.sendBeacon){
      navigator.sendBeacon('/api/watch/release', new Blob([body],{type:'application/json'}));
    }else{
      fetch('/api/watch/release',{method:'POST',headers:{'Content-Type':'application/json'},body,keepalive:true});
    }
  }catch(e){}
}
window.addEventListener('pagehide', _releaseDevWatch);
window.addEventListener('beforeunload', _releaseDevWatch);
let _tagsLoaded = false, _lastEntries = null;
let _kpiBuilt = false;
let _primeTries = 0;   // holds the skeleton until the first FRESH reading

/* ── Local datetime helpers ──────────────────────────────────────── */
function _ldt(d){const z=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;}
function _ld(d){const z=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}`;}
function _lbl(s){if(!s)return '';const p=s.split('T');return (p[0]||'').slice(5).replace('-','/')+' '+(p[1]||'').slice(0,5);}

/* ── Tag color by name (fuzzy match) ────────────────────────────── */
function _tagColor(name) {
  const n = (name||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  if (/kwh|energy|energ/.test(n))              return 'text-emerald-400';
  if (/^kw$|activepow|eqvkw|ekvkw/.test(n))   return 'text-amber-400';
  if (/kvar|reactivep/.test(n))                return 'text-yellow-400';
  if (/pf$|powerfac|eqvpf/.test(n))            return 'text-violet-400';
  if (/freq/.test(n))                          return 'text-pink-400';
  if (/l12|l1l2|l1-l2/.test(n))               return 'text-sky-300';
  if (/l23|l2l3|l2-l3/.test(n))               return 'text-sky-400';
  if (/l31|l3l1|l3-l1/.test(n))               return 'text-sky-500';
  if (/l1v|l1vol/.test(n))                     return 'text-cyan-300';
  if (/l2v|l2vol/.test(n))                     return 'text-cyan-400';
  if (/l3v|l3vol/.test(n))                     return 'text-cyan-500';
  if (/l1a|l1amp|l1cur/.test(n))               return 'text-orange-300';
  if (/l2a|l2amp|l2cur/.test(n))               return 'text-orange-400';
  if (/l3a|l3amp|l3cur/.test(n))               return 'text-orange-500';
  if (/amp|curr|eqvamp/.test(n))               return 'text-orange-400';
  if (/volt/.test(n))                          return 'text-cyan-400';
  return 'text-slate-300';
}

/* ── Fuzzy TAG → axis mapping ────────────────────────────────────── */
function _axisFor(name) {
  const n = (name||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  if (/kwh|energy/.test(n))   return 'yEnergy';
  if (/^kw$|kw[^h]|activep/.test(n)) return 'yPower';
  if (/pf|powerfac/.test(n))  return 'yPF';
  if (/amp|curr|l\da/.test(n)) return 'yCurr';
  if (/volt|l\dv/.test(n))    return 'yVolt';
  return 'yPower';
}

/* ── Init ────────────────────────────────────────────────────────── */

let _pollFaultBusy = false;
async function pollDeviceFault(){
  if(!_devId || _pollFaultBusy) return;
  _pollFaultBusy = true;
  try{
    const j = await fetch('/api/alarms/active', {cache:'no-store'}).then(r=>r.json());
    const rows = (j.active || []).filter(a => Number(a.device_id) === Number(_devId));
    const hasFault = rows.length > 0;
    window._devAlarmFault = hasFault;
    const a = rows[0];

    // show fault inside the DOP/LCD meter (always visible)
    const row = document.getElementById('lcdFaultRow');
    const nameEl = document.getElementById('lcdFaultName');
    const codeEl = document.getElementById('lcdFaultCode');
    const lblEl = document.getElementById('lcdFaultLabel');
    if(row){
      row.style.display = 'flex';
      if(hasFault){
        let label = (a && (a.label || a.tag)) || 'Fault';
        const devName = (a && a.device) || '';
        if(devName) label = label.replace(devName, '').replace(/^[\s\-—:]+/, '').trim();
        if(a && a.tag === '__COMM__') label = 'Communication Lost — Offline';
        if(a && a.tag === '__STATUS__') label = 'Drive Stopped';
        row.style.background = '#7f1d1d';
        row.style.border = '1px solid #f87171';
        if(lblEl){ lblEl.textContent='FAULT'; lblEl.style.color='#fecaca'; }
        if(nameEl){ nameEl.textContent = label || 'Fault'; nameEl.style.color='#ffffff'; }
        if(codeEl){ codeEl.textContent = (a && a.tag && !a.tag.startsWith('__') && a.value != null) ? Number(a.value).toFixed(2) : 'ALM'; codeEl.style.background='#dc2626'; }
      } else {
        row.style.background = '#14532d';
        row.style.border = '1px solid #4ade80';
        if(lblEl){ lblEl.textContent='STATUS'; lblEl.style.color='#bbf7d0'; }
        if(nameEl){ nameEl.textContent = 'No active fault'; nameEl.style.color='#ffffff'; }
        if(codeEl){ codeEl.textContent = 'OK'; codeEl.style.background='#16a34a'; }
      }
    }

    // also turn on ALM/fault indicators in the meter
    const lamp = (id,on,cls='on')=>{
      const el=document.getElementById(id); if(!el) return;
      el.classList.toggle(cls, !!on);
    };
    if(hasFault){
      lamp('lampAlm', true);
      lamp('stFault', true, 'bad');
      lamp('stReady', false);
      const rdy=document.getElementById('lcdRdy');
      if(rdy) rdy.textContent='ALM';
    }
    // when no alarm, leave _refreshDOP's own state as-is (it runs from live tags)
  }catch(e){
    /* keep last state on transient error */
  } finally {
    _pollFaultBusy = false;
  }
}
async function initDeviceDetail(devId){
  _devId = devId;
  // Fetch the FULL tag list for this device from config, so every tag always
  // renders even if its live value hasn't arrived yet (or its register is
  // temporarily unreadable). Missing values show as 0 instead of the tag
  // disappearing.
  try{
    const all = await fetch('/api/tags').then(r=>r.json()).catch(()=>[]);
    _allDeviceTags = all
      .filter(t=>String(t.device_id)===String(devId))
      .map(t=>({name:t.name, unit:t.unit||'', access:String(t.access||'read'),
                write_min:t.write_min, write_max:t.write_max, write_step:t.write_step}));
  }catch(e){ _allDeviceTags=[]; }
  // Line chart shows exactly this device's mapped (template) tags.
  _visibleTags = new Set(_allDeviceTags.map(t=>t.name));
  _tagsLoaded = true;
  // If the dashboard was already drawn from an earlier poll, draw it again now
  // that we know which tags are writable — otherwise the Set Freq target tile
  // would be missing until the page is reloaded.
  if(_kpiBuilt && _lastEntries) _buildDashboard(_lastEntries);
  const now = new Date();
  document.getElementById('trendStart').value = _ld(now)+'T00:00';
  document.getElementById('trendEnd').value   = _ldt(now);
  const z=n=>String(n).padStart(2,'0');
  const mEl=document.getElementById('kwMonth');
  if(mEl) mEl.value=`${now.getFullYear()}-${z(now.getMonth()+1)}`;
  const yEl=document.getElementById('kwYear');
  if(yEl){ for(let y=now.getFullYear();y>=now.getFullYear()-5;y--){const o=document.createElement('option');o.value=y;o.textContent=y;yEl.appendChild(o);} }
  // Start live tag polling FIRST and independently, so the instrument panels
  // always render even if chart setup hits a problem.
  if (window.__devPollTimer) { clearInterval(window.__devPollTimer); window.__devPollTimer = null; }
  if (window.__devFaultTimer) { clearInterval(window.__devFaultTimer); window.__devFaultTimer = null; }
  pollLive();
  window.__devPollTimer = setInterval(pollLive, 1500);
  pollDeviceFault();
  window.__devFaultTimer = setInterval(pollDeviceFault, 5000);
  // Refresh trend every 60s ONLY while showing a live "today" window (keeps the
  // line growing and rolls over at midnight). A past date range the user picked
  // is left untouched — no refresh, no snapping to today.
  setInterval(()=>{
    const sEl=document.getElementById('trendStart'), eEl=document.getElementById('trendEnd');
    if(!sEl||!eEl) return;
    const now=new Date(), todayStr=_ld(now);
    const startDay=(sEl.value||'').slice(0,10), endDay=(eEl.value||'').slice(0,10);
    if(endDay && endDay < todayStr) return;          // viewing the past → leave alone
    if(startDay===todayStr){ eEl.value=_ldt(now); try{ loadTrend(); }catch(e){} }
  }, 60000);
  try{ _buildCharts(); loadTrend(); _initMaxPanel(); }
  catch(e){ console.warn('chart setup failed', e); }
}

/* ── Live KPI cards — DYNAMIC (works with ANY tag name) ─────────── */
// Categorize a tag into a group for the dashboard layout
function _tagGroup(name){
  const n=(name||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  if(/thd/.test(n)) return 'thd';
  if(/^kw$|kwh|^pf$|activepow|eqvkw|energy|powerfac|freq|kvar|kva/.test(n) && !/volt|amp|cur/.test(n)) return 'power';
  if(/volt|l\dv|l1n|l2n|l3n|uan|ubn|ucn|uab|ubc|uca/.test(n)) return 'voltage';
  if(/amp|cur|l\da|il\d/.test(n)) return 'current';
  return 'other';
}

let _pollLiveBusy = false;
async function pollLive(){
  if(!_devId || _pollLiveBusy) return;
  _pollLiveBusy = true;
  try {
  const d = await fetch(`/api/device/${_devId}/live`).then(r=>r.json()).catch(()=>({}));
  const tags  = d.tags || {};
  const badge = document.getElementById('onlineBadge');
  if(badge){
    badge.textContent = d.online ? '⬤ Online' : '⬤ Offline';
    badge.className = `np-online ${d.online?'on':'off'}`;
  }
  const ts = document.getElementById('lastTs');
  if(ts) ts.textContent = d.ts||'';

  // Merge live values onto the FULL configured tag list so every tag always
  // appears. A tag with no live value this poll shows as 0 rather than vanishing.
  // Values arrive exactly as the drive reads them (no offset is applied
  // anywhere), so what shows here always matches the number on the panel.
  const merged = {};
  if(_allDeviceTags.length){
    _allDeviceTags.forEach(t=>{
      const live = tags[t.name];
      merged[t.name] = live!==undefined
        ? {value: live.value, unit: live.unit||t.unit}
        : {value: 0, unit: t.unit};
    });
    // Include any live tag not in the config list (safety net)
    Object.keys(tags).forEach(nm=>{ if(!(nm in merged)) merged[nm]=tags[nm]; });
  } else {
    Object.assign(merged, tags);
  }

  const tagEntries = Object.entries(merged).sort((a,b) => _tagPri(a[0]) - _tagPri(b[0]));
  if(!tagEntries.length) return;

  if(!_kpiBuilt){
    // Don't flash the last (stale) snapshot the instant the page opens. Hold the
    // loading skeleton until we get a genuinely FRESH reading (age is small),
    // so a user who just logged in sees the live value — not the value from the
    // last logging sweep. Bounded: if the drive is offline/unreachable and never
    // returns a fresh read, build anyway after a few polls so it can't hang on
    // the skeleton forever (it then shows the 0 / offline state).
    _primeTries++;
    const fresh = (d.age != null && d.age < 6);
    if(!fresh && d.online !== false && _primeTries < 4){
      return;   // keep skeleton for one more poll
    }
    _lastEntries = tagEntries;
    _buildDashboard(tagEntries);
    _kpiBuilt = true;
  } else {
    _lastEntries = tagEntries;
    _updateStatus(tagEntries);
    _updateOperator(tagEntries);
    _updateGauges(tagEntries);
    tagEntries.forEach(([name, info])=>{
      const el = document.getElementById('kv_'+_id(name));
      if(el){
        const newVal=_fmt(info?.value);
        if(el.textContent!==newVal){
          el.textContent=newVal;
          el.classList.remove('val-flash');
          void el.offsetWidth;  // restart animation
          el.classList.add('val-flash');
        }
      }
    });
  }
  } catch(e) { /* keep last render */ }
  finally { _pollLiveBusy = false; }
}

function _heroColor(name){
  const n=(name||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  if(/current|amp/.test(n)) return '#0891b2';
  if(/speed|rpm/.test(n)) return '#7c3aed';
  if(/power|kw/.test(n)) return '#059669';
  return '#d97706';
}

function _findEntry(entries, ...hints){
  const nh=hints.map(h=>h.replace(/[^a-z0-9]/g,''));
  for(const [name,info] of entries){
    const n=(name||'').toLowerCase().replace(/[^a-z0-9]/g,'');
    for(const h of nh){ if(n===h||n.includes(h)) return [name,info]; }
  }
  return null;
}

function _driveStatus(entries){
  const f=_findEntry(entries,'outputfrequency','outfreq','outputfreq','outputhz');
  const st=_findEntry(entries,'runstatus','drivestatus','status');
  const fc=_findEntry(entries,'faultcode','faultno','fault');
  const dir=_findEntry(entries,'direction','rotation');
  const freq=f?parseFloat(f[1]?.value)||0:0;
  const stv=st?parseFloat(st[1]?.value)||0:0;
  const fcv=fc?parseFloat(fc[1]?.value)||0:0;
  let state='stop';
  if(fcv>0||stv>=2) state='fault';
  else if(stv===1||freq>0.2) state='run';
  const dirv=dir?parseFloat(dir[1]?.value)||0:0;
  return {state, dir: dirv>=1?'REV':'FWD', fault:fcv};
}

const _STATE_META={
  run:{t:'RUNNING',c:'#059669',bg:'#ecfdf5',
    icon:'<svg viewBox="0 0 16 16" style="width:12px;height:12px"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>'},
  stop:{t:'STOPPED',c:'#64748b',bg:'#f8fafc',
    icon:'<svg viewBox="0 0 16 16" style="width:12px;height:12px"><rect x="4" y="3.5" width="2.8" height="9" rx="1" fill="currentColor"/><rect x="9.2" y="3.5" width="2.8" height="9" rx="1" fill="currentColor"/></svg>'},
  fault:{t:'FAULT',c:'#dc2626',bg:'#fff1f2',
    icon:'<svg viewBox="0 0 16 16" style="width:12px;height:12px"><path d="M8 1.6 14.9 13.6H1.1L8 1.6z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M8 6.2v3.1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="11.3" r=".95" fill="currentColor"/></svg>'},
};

function _updateStatus(entries){
  const el=document.getElementById('driveStatus'); if(!el) return;
  const s=_driveStatus(entries);
  const m=_STATE_META[s.state]||_STATE_META.stop;
  el.style.background=m.bg; el.style.borderColor=m.c+'55';
  el.innerHTML=`<span class="ds-icon" style="color:${m.c}">${m.icon}</span>
    <span class="ds-lamp" style="background:${m.c};box-shadow:0 0 10px ${m.c}"></span>
    <span class="ds-state" style="color:${m.c}">${m.t}</span>
    <span class="ds-dir">${s.dir}</span>
    ${s.fault?`<span class="ds-fault">Fault code ${s.fault}</span>`:''}`;
}

/* ── Analog instrument ────────────────────────────────────────────
   A 270° dial with a scale, coloured band and a red needle — the same
   read a technician gets from a panel drive on the drive cabinet. */
const GA_START = -225, GA_SWEEP = 270;

function _niceMax(v, unit){
  const u=(unit||'').toLowerCase();
  if(u==='hz')  return 50;
  if(u==='%')   return 100;
  if(u==='rpm') return Math.max(1500, Math.ceil((v*1.25)/500)*500);
  if(u==='°c'||u==='c') return 100;
  if(u==='v')   return v>400 ? 800 : 500;
  const step=[1,2,5,10,20,25,50,100,200,500,1000];
  const target=Math.max(v*1.4, 1);
  return step.find(x=>x>=target) || Math.ceil(target/500)*500;
}

function _fmtScale(v){
  if(v>=1000) return (v/1000).toFixed(v%1000?1:0)+'k';
  return String(Math.round(v));
}

function _gaugeSVG(id, value, max, unit, accent){
  const pct=Math.max(0, Math.min(1, (value||0)/(max||1)));
  const ang=GA_START + pct*GA_SWEEP;
  const rad=d=>d*Math.PI/180;

  // 6 numbered majors (never enough to collide), 5 minors between each
  const MAJ=5, DIV=MAJ*5;
  let ticks='', nums='';
  for(let i=0;i<=DIV;i++){
    const p=i/DIV, a=rad(GA_START+p*GA_SWEEP);
    const major=(i%5===0);
    const r1=major?30:33.5, r2=37.5;
    ticks+=`<line class="gauge-tick${major?' major':''}"
      x1="${(50+Math.cos(a)*r1).toFixed(2)}" y1="${(50+Math.sin(a)*r1).toFixed(2)}"
      x2="${(50+Math.cos(a)*r2).toFixed(2)}" y2="${(50+Math.sin(a)*r2).toFixed(2)}"
      stroke-width="${major?1.6:.7}"/>`;
    if(major){
      const rn=23.5;
      nums+=`<text class="gauge-num" x="${(50+Math.cos(a)*rn).toFixed(2)}"
        y="${(50+Math.sin(a)*rn+2.6).toFixed(2)}">${_fmtScale(max*p)}</text>`;
    }
  }

  const R=41.5, C=2*Math.PI*R*(GA_SWEEP/360);
  const arc=`M ${(50+Math.cos(rad(GA_START))*R).toFixed(2)} ${(50+Math.sin(rad(GA_START))*R).toFixed(2)}
             A ${R} ${R} 0 1 1 ${(50+Math.cos(rad(GA_START+GA_SWEEP))*R).toFixed(2)} ${(50+Math.sin(rad(GA_START+GA_SWEEP))*R).toFixed(2)}`;

  return `<svg viewBox="0 0 100 100" id="g_${id}">
    <defs>
      <radialGradient id="face_${id}" cx="50%" cy="35%" r="72%">
        <stop offset="0%"  stop-color="#ffffff"/>
        <stop offset="72%" stop-color="${accent}10"/>
        <stop offset="100%" stop-color="${accent}24"/>
      </radialGradient>
    </defs>
    <circle class="gauge-face" cx="50" cy="50" r="46.5" fill="url(#face_${id})" stroke="${accent}38" stroke-width="1.2"/>
    <circle cx="50" cy="50" r="43.5" fill="none" stroke="${accent}1f" stroke-width=".7"/>
    <path class="gauge-band" d="${arc}" stroke="${accent}22" stroke-width="4.5"/>
    <path class="gauge-band gv" d="${arc}" stroke="${accent}" stroke-width="4.5"
          stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${(C*(1-pct)).toFixed(2)}"
          style="transition:stroke-dashoffset .5s cubic-bezier(.34,1.2,.64,1)"/>
    ${ticks}${nums}
    <line class="gauge-needle" x1="50" y1="50"
          x2="${(50+Math.cos(rad(ang))*28).toFixed(2)}" y2="${(50+Math.sin(rad(ang))*28).toFixed(2)}"/>
    <circle class="gauge-hub-ring" cx="50" cy="50" r="5.2" fill="#fff" stroke="${accent}55"/>
    <circle class="gauge-hub" cx="50" cy="50" r="3.2" fill="${accent}"/>
  </svg>`;
}

// Which readings get their own dial, in the order a drive keypad shows them.
const GAUGE_DEFS=[
  {hints:['outputfrequency','outfreq','outputfreq','outputhz'], cap:'Output Frequency', accent:'#d97706'},
  {hints:['outputcurrent','outcurrent','outputamp','outamp'],   cap:'Output Current',   accent:'#0e7490'},
  {hints:['motorspeed','motorrpm','speedrpm','rpm'],            cap:'Motor Speed',      accent:'#7c3aed'},
  {hints:['outputpower','outpower','activepower','motorpower'], cap:'Output Power',     accent:'#047857'},
];

let _gaugeState={};      // id -> {max, unit}

function _buildDashboard(tagEntries){
  _updateStatus(tagEntries);
  _updateOperator(tagEntries);

  const used=new Set();
  const row=document.getElementById('gaugeRow');
  if(row){
    row.innerHTML=GAUGE_DEFS.map(def=>{
      const e=_findEntry(tagEntries, ...def.hints);
      if(!e) return '';
      used.add(e[0]);
      const [name,info]=e;
      const val=parseFloat(info?.value)||0;
      const unit=info?.unit||'';
      const id=_id(name);
      const max=_niceMax(val, unit);
      _gaugeState[id]={max, unit};
      return `<div class="gauge-box" style="--ga:${def.accent}">
        <div class="gauge-cap-top">${def.cap}</div>
        ${_gaugeSVG(id, val, max, unit, def.accent)}
        <div class="gauge-val"><span id="gv_${id}">${_fmt(val)}</span><span class="gu">${unit}</span></div>
      </div>`;
    }).join('');
  }

  const rest=tagEntries.filter(([name])=>!used.has(name));
  const gg=document.getElementById('groupGrid');
  const tiles=rest.map(([name,info])=>{
    const c=_paramColor(name);
    return `<div class="param-tile" style="--pt-accent:${c}">
      <div class="pt-val"><span id="kv_${_id(name)}" style="color:${c}">${_fmt(info?.value)}</span><span class="pt-unit">${info?.unit||''}</span></div>
      <div class="pt-label" title="${name}">${name}</div>
    </div>`;
  });
  const setTile=_writeTile();
  if(setTile) tiles.push(setTile);
  gg.innerHTML=tiles.length?`<div class="param-grid">${tiles.join('')}</div>`:'';
}

/* Move the needles without rebuilding anything. */
function _updateGauges(tagEntries){
  GAUGE_DEFS.forEach(def=>{
    const e=_findEntry(tagEntries, ...def.hints);
    if(!e) return;
    const [name,info]=e, id=_id(name);
    const st=_gaugeState[id]; if(!st) return;
    const val=parseFloat(info?.value)||0;
    const svg=document.getElementById('g_'+id); if(!svg) return;
    const pct=Math.max(0, Math.min(1, val/(st.max||1)));
    const a=(GA_START+pct*GA_SWEEP)*Math.PI/180;
    const needle=svg.querySelector('.gauge-needle');
    if(needle){
      needle.setAttribute('x2',(50+Math.cos(a)*28).toFixed(2));
      needle.setAttribute('y2',(50+Math.sin(a)*28).toFixed(2));
    }
    const band=svg.querySelector('.gv');
    if(band){
      const C=2*Math.PI*41.5*(GA_SWEEP/360);
      band.setAttribute('stroke-dashoffset',(C*(1-pct)).toFixed(2));
    }
    const out=document.getElementById('gv_'+id);
    if(out) out.textContent=_fmt(val);
  });
}

/* Keep the digital operator's LCD and lamps in step with the drive. */
function _updateOperator(entries){
  const pick=(...h)=>{ const e=_findEntry(entries,...h); return e?parseFloat(e[1]?.value)||0:null; };
  const freq=pick('outputfrequency','outfreq','outputfreq','outputhz');
  const set =pick('frequencyref','setfreq','freqcommand','freqref');
  const amp =pick('outputcurrent','outcurrent','outputamp','outamp');
  const volt=pick('outputvoltage','outvoltage','motorvoltage');
  const s=_driveStatus(entries);
  const faultOn = (s.state==='fault') || !!window._devAlarmFault;

  const put=(id,v,dp)=>{ const el=document.getElementById(id);
    if(el) el.textContent=(v==null?'--.--':Number(v).toFixed(dp)); };
  put('lcdSet',set,2); put('lcdFreq',freq,2); put('lcdAmp',amp,2); put('lcdVolt',volt,1);

  const clk=document.getElementById('lcdClock');
  if(clk){ const d=new Date();
    clk.textContent=String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); }
  const dir=document.getElementById('lcdDir'); if(dir) dir.textContent=s.dir;
  const rdy=document.getElementById('lcdRdy');
  if(rdy) rdy.textContent = faultOn ? 'ALM' : (s.state==='run' ? 'Run' : 'Rdy');

  const lamp=(id,on,cls)=>{ const el=document.getElementById(id); if(!el) return;
    el.classList.toggle('on', !!on); if(cls) el.classList.add(cls); };
  lamp('lampRun', s.state==='run');
  lamp('lampAlm', faultOn);
  lamp('stReady', !faultOn);
  lamp('stRunning', s.state==='run');
  lamp('stRev', s.dir==='REV', 'warn');
  lamp('stFault', faultOn, 'bad');

  // basic fault row fallback (pollDeviceFault gives full detail)
  if(!window._devAlarmFault){
    const fRow=document.getElementById('lcdFaultRow');
    const fName=document.getElementById('lcdFaultName');
    const fCode=document.getElementById('lcdFaultCode');
    const lblEl=document.getElementById('lcdFaultLabel');
    if(fRow){
      fRow.style.display='flex';
      if(faultOn){
        fRow.style.background='#7f1d1d'; fRow.style.border='1px solid #f87171';
        if(lblEl){ lblEl.textContent='FAULT'; lblEl.style.color='#fecaca'; }
        if(fName){ fName.textContent = s.fault ? ('Fault Code ' + s.fault) : 'Drive fault'; fName.style.color='#ffffff'; }
        if(fCode){ fCode.textContent = s.fault ? String(s.fault) : 'ALM'; fCode.style.background='#dc2626'; }
      } else {
        fRow.style.background='#14532d'; fRow.style.border='1px solid #4ade80';
        if(lblEl){ lblEl.textContent='STATUS'; lblEl.style.color='#bbf7d0'; }
        if(fName){ fName.textContent='No active fault'; fName.style.color='#ffffff'; }
        if(fCode){ fCode.textContent='OK'; fCode.style.background='#16a34a'; }
      }
    }
  }
  lamp('stFault', s.state==='fault', 'bad');
}

// Accent colour for a secondary parameter tile, by what it measures.
function _paramColor(name){
  const n=(name||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  if(/setfreq|freqref|frequencyref|freqcmd/.test(n)) return '#d97706';
  if(/dcbus|dcvoltage|dclink/.test(n))               return '#0284c7';
  if(/voltage|volt/.test(n))                          return '#2563eb';
  if(/temp/.test(n))                                  return '#ea580c';
  if(/load|torque/.test(n))                           return '#7c3aed';
  if(/fault|error/.test(n))                           return '#dc2626';
  if(/status|direction/.test(n))                      return '#059669';
  return '#475569';
}

function _id(name){ return (name||'').replace(/[^a-zA-Z0-9]/g,'_'); }
function _fmt(v){ return (v==null||v==='')?'0.00':parseFloat(v).toFixed(2); }

/* ── Charts ─────────────────────────────────────────────────────── */
function _buildCharts(){
  const isLight=true;   // light theme only
  const gc=isLight?'#e2e8f0':'#1e293b', tc=isLight?'#475569':'#64748b';
  const lg=isLight?'#334155':'#e2e8f0';
  const ttBg=isLight?'rgba(255,255,255,0.97)':'rgba(15,21,33,0.92)';
  const ttTitle=isLight?'#0f172a':'#e2e8f0', ttBody=isLight?'#334155':'#475569';
  const ttBorder=isLight?'#475569':'#243049';
  _trendChart = new Chart(document.getElementById('trendChart').getContext('2d'),{
    type:'line', data:{datasets:[]},
    options:{
      responsive:true, maintainAspectRatio:false, animation:{duration:150},
      interaction:{mode:'index',intersect:false},
      plugins:{
        legend:{display:true,position:"top",labels:{color:"#334155",boxWidth:10,boxHeight:10,padding:9,font:{size:10,weight:"600"},usePointStyle:false}},
        tooltip:{
          enabled:false,
          external:_externalTooltip,
          mode:'index', intersect:false,
        }
      },
      scales:{
        x:{ticks:{color:tc,maxTicksLimit:12,maxRotation:30,font:{size:9}},grid:{color:gc}},
        yPower:{type:'linear',display:true,position:'left',
          title:{display:true,text:'Power / Energy',color:tc,font:{size:9}},
          ticks:{color:tc,font:{size:9}},grid:{color:gc},
          beginAtZero:false},
        yVolt:{type:'linear',display:true,position:'right',
          title:{display:true,text:'V',color:tc,font:{size:9}},
          ticks:{color:tc,font:{size:9}},grid:{drawOnChartArea:false}},
        yCurr:{type:'linear',display:false},
        yPF:{type:'linear',display:false,min:0,max:1.2},
        yEnergy:{type:'linear',display:false},
      }
    }
  });

  const _kwhEl = document.getElementById('kwhChart');
  if(_kwhEl) _kwhChart = new Chart(_kwhEl.getContext('2d'),{
    type:'bar',
    data:{labels:[],datasets:[{label:'kWh',data:[],_unit:'kWh',
      backgroundColor:'#d97706',hoverBackgroundColor:'#fbbf24',borderColor:'#fbbf24',borderWidth:1,borderRadius:4}]},
    options:{
      responsive:true, maintainAspectRatio:false, animation:{duration:150},
      plugins:{
        legend:{display:true,position:"top",labels:{color:"#334155",boxWidth:10,boxHeight:10,font:{size:11,weight:"600"}}},
        tooltip:{backgroundColor:ttBg,
          titleColor:ttTitle,bodyColor:ttBody,borderColor:ttBorder,borderWidth:1}
      },
      scales:{
        x:{ticks:{color:tc,maxRotation:0,font:{size:9}},grid:{color:gc}},
        y:{beginAtZero:true,ticks:{color:tc},grid:{color:gc},title:{display:true,text:'kWh',color:tc}}
      }
    }
  });
}

/* ── Trend chart data ────────────────────────────────────────────── */
/* Apply label is a CONSTANT — never read back from the DOM. Reading it caused
   "Apply stuck on Loading…": a second request started while the first was still
   running (e.g. changing the tag right after Apply) saved the button's current
   text, which was already "Loading…", then restored that. A sequence number
   makes sure only the newest request owns the button. */
const DTREND_APPLY_LABEL = 'Apply';
let _dtrendSeq = 0;
let _dtrendAbort = null;

function _dtrendBusy(on){
  const btn=document.getElementById('trendApplyBtn');
  if(!btn) return;
  btn.disabled = !!on;
  btn.textContent = on ? 'Loading…' : DTREND_APPLY_LABEL;
}

async function loadTrend(){
  // Load EXACTLY the range in the date boxes. Don't adjust dates here.
  const start=document.getElementById('trendStart').value;
  const end=document.getElementById('trendEnd').value;
  const params=new URLSearchParams();
  if(start) params.set('start',start);
  if(end)   params.set('end',end);
  _visibleTags.forEach(t=>params.append('tags',t));

  const seq = ++_dtrendSeq;
  if(_dtrendAbort){ try{ _dtrendAbort.abort(); }catch(_){} }
  const ctrl=new AbortController(); _dtrendAbort=ctrl;
  _dtrendBusy(true);
  const empty=document.getElementById('trendEmpty');
  if(empty){ empty.classList.remove('hidden'); empty.textContent='Loading data…'; }

  // Watchdog so the button can never stay stuck if the network stalls.
  const watchdog=setTimeout(()=>{ try{ ctrl.abort(); }catch(_){} }, 120000);

  let resp;
  try{
    resp=await fetch(`/api/device/${_devId}/trend?${params}`,
                     {signal:ctrl.signal, cache:'no-store'}).then(r=>r.json());
  }catch(err){
    if(seq !== _dtrendSeq) return;
    resp={datasets:[],labels:[]};
    if(empty) empty.textContent='Could not load data — try again';
  }finally{
    clearTimeout(watchdog);
    if(seq === _dtrendSeq){ _dtrendAbort=null; _dtrendBusy(false); }
  }
  if(seq !== _dtrendSeq) return;

  _datasets=resp.datasets||[];
  _trendLabels=resp.labels||[];
  if(empty) empty.textContent='No data for selected period';

  if(_visibleTags.size===0) _datasets.forEach(d=>_visibleTags.add(d.tag));
  _rebuildToggles();
  _applyTrendData();
}

function _rebuildToggles(){
  // Pills removed — Chart.js legend handles toggling. Keep all tags visible.
  _datasets.forEach(ds=>_visibleTags.add(ds.tag));
  const box=document.getElementById('tagToggles');
  if(box) box.innerHTML='';
}

function _applyTrendData(){
  const empty=document.getElementById('trendEmpty');
  const visible=_datasets.filter(d=>_visibleTags.has(d.tag));
  if(!visible.length||!_trendLabels.length){
    empty&&empty.classList.remove('hidden');
    _trendChart.data.datasets=[];_trendChart.update();return;
  }
  empty&&empty.classList.add('hidden');
  // Downsample for performance if many points
  const n=_trendLabels.length;
  const step=Math.max(1,Math.floor(n/80));
  const idx=[]; for(let i=0;i<n;i+=step) idx.push(i);
  _trendChart.data.labels=idx.map(i=>_lbl(_trendLabels[i]));
  _trendChart.data.datasets=visible.map((ds)=>{
    const ci=_datasets.indexOf(ds);
    return {
      label:`${ds.tag}${ds.unit?' ('+ds.unit+')':''}`,
      data:idx.map(i2=>ds.data[i2]),
      _unit:ds.unit||'',
      borderColor:COLORS[ci%COLORS.length],
      backgroundColor:'transparent',
      borderWidth:2, pointRadius:0, pointHoverRadius:5, tension:0.3, spanGaps:true,
      yAxisID:_axisFor(ds.tag),
    };
  });
  _trendChart.update();
}

function onKwPeriodChange(){
  const p=document.getElementById('kwPeriod').value;
  document.getElementById('kwMonth').style.display = p==='daily'?'block':'none';
  document.getElementById('kwYear').style.display  = p==='monthly'?'block':'none';
  loadKwh();
}
function _kwhLabels(labels,period){
  if(period==='monthly'){
    const M=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    return labels.map(b=>M[parseInt(b)-1]||b);
  }
  return labels;
}
async function loadKwh(){
  if(!_kwhChart) return;
  const period=document.getElementById('kwPeriod').value;
  const params=new URLSearchParams({period});
  if(period==='daily')   params.set('month',document.getElementById('kwMonth').value);
  if(period==='monthly') params.set('year',document.getElementById('kwYear').value);
  const resp=await fetch(`/api/device/${_devId}/consumption?${params}`)
              .then(r=>r.json()).catch(()=>({labels:[],values:[]}));
  const empty=document.getElementById('kwhEmpty');
  const hasData=(resp.values||[]).some(v=>v>0);
  if(!resp.labels||!resp.labels.length){empty&&empty.classList.remove('hidden');return;}
  empty&&empty.classList.add('hidden');
  _kwhChart.data.labels=_kwhLabels(resp.labels,period);
  _kwhChart.data.datasets[0].data=resp.values;
  _kwhChart.update();
}

function exportTrend(){
  const s=document.getElementById('trendStart').value;
  const e=document.getElementById('trendEnd').value;
  const tags=[..._visibleTags].map(t=>'tags='+encodeURIComponent(t)).join('&');
  window.location=`/api/device/${_devId}/trend?start=${encodeURIComponent(s)}&end=${encodeURIComponent(e)}&${tags}&export=xlsx`;
}
function exportKwh(){
  const period=document.getElementById('kwPeriod').value;
  const params=new URLSearchParams({period,export:'xlsx'});
  if(period==='daily')   params.set('month',document.getElementById('kwMonth').value);
  if(period==='monthly') params.set('year',document.getElementById('kwYear').value);
  window.location=`/api/device/${_devId}/consumption?${params}`;
}

/* ── Write controls (read/write tags) ───────────────────────────────── */
// The frequency setpoint sits with the other readings as a "target" tile —
// a picker, never free text, and only for users allowed to write.
function _writeTile(){
  if(!window._canWrite) return '';

  const rw=_allDeviceTags.filter(t=>t.access==='readwrite');
  if(!rw.length){
    // The tag list may not have arrived yet on the very first paint. Rather
    // than leave a hole where the control belongs, hold the slot and say why.
    if(!_tagsLoaded){
      return `<div class="param-tile set-tile" style="--pt-accent:#d97706">
        <div class="st-row"><span class="st-wait">Loading…</span></div>
        <div class="pt-label">Set point</div>
      </div>`;
    }
    return `<div class="param-tile set-tile" style="--pt-accent:#94a3b8">
      <div class="st-row"><span class="st-wait">No writable tag</span></div>
      <div class="pt-label">Set point — mark a tag Read/Write in Tag Mapping</div>
    </div>`;
  }

  return rw.map(t=>{
    const id='w_'+t.name.replace(/[^a-zA-Z0-9]/g,'');
    const min=Number(t.write_min ?? 0), max=Number(t.write_max ?? 100);
    const step=Number(t.write_step ?? 1) || 1;
    const dec=(String(step).split('.')[1]||'').length;
    const opts=[];
    for(let v=min; v<=max+1e-9; v+=step){
      const val=Number(v.toFixed(dec));
      opts.push(`<option value="${val}">${val.toFixed(dec)}</option>`);
      if(opts.length>2000) break;
    }
    return `<div class="param-tile set-tile" style="--pt-accent:#d97706">
      <div class="st-row">
        <select id="${id}" class="st-sel">${opts.join('')}</select>
        <button class="st-btn" onclick="writeTag('${t.name.replace(/'/g,"\\'")}','${id}')">Set</button>
      </div>
      <div class="pt-label">${t.name} target${t.unit?' ('+t.unit+')':''}</div>
    </div>`;
  }).join('');
}

function _buildWriteControls(){ /* the control now renders with the tiles */ }

async function writeTag(tag, inputId){
  const el=document.getElementById(inputId);
  const msg=document.getElementById('writeMsg');
  const v=el&&el.value!==''?parseFloat(el.value):null;
  if(v===null||isNaN(v)){ if(msg){msg.textContent='Select a value first.';msg.style.color='#fca5a5';} return; }
  if(msg){ msg.textContent='Writing '+tag+' = '+v+' …'; msg.style.color='#64748b'; }
  try{
    const r=await fetch(`/api/device/${_devId}/write`,{method:'POST',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({tag,value:v})});
    const j=await r.json();
    if(j.ok){ if(msg){msg.textContent='✓ '+tag+' set to '+v;msg.style.color='#86efac';}
      typeof toast!=='undefined'&&toast(tag+' set to '+v,'success'); }
    else { if(msg){msg.textContent='✗ '+(j.error||j.message||'write failed');msg.style.color='#fca5a5';} }
  }catch(e){ if(msg){msg.textContent='✗ network error';msg.style.color='#fca5a5';} }
}

/* ── Peak values: the highest each tag reached, per day / month / year ──── */
let _maxChart=null, _maxRows=[], _maxTags=[];

const MAX_COLORS=['#d97706','#0e7490','#7c3aed','#047857','#dc2626',
                  '#2563eb','#ea580c','#0891b2','#65a30d','#be123c',
                  '#4f46e5','#b45309'];

function onMaxPeriod(){
  const p=document.getElementById('maxPeriod').value;
  document.getElementById('maxMonth').style.display = (p==='daily')?'':'none';
  document.getElementById('maxYear').style.display  = (p==='monthly')?'':'none';
  loadTagMax();
}

async function loadTagMax(){
  const p=document.getElementById('maxPeriod').value;
  const qs=new URLSearchParams({period:p});
  if(p==='daily')   qs.set('month', document.getElementById('maxMonth').value||'');
  if(p==='monthly') qs.set('year',  document.getElementById('maxYear').value||'');
  try{
    const j=await fetch(`/api/device/${_devId}/tag-max?`+qs.toString(),{cache:'no-store'})
      .then(r=>r.json());
    _maxRows=j.rows||[]; _maxTags=j.tags||[];
  }catch(e){ _maxRows=[]; _maxTags=[]; }
  _renderMax();
}

function _renderMax(){
  const empty=document.getElementById('maxEmpty');
  const canvas=document.getElementById('maxChart');
  if(!canvas) return;
  if(!_maxRows.length){
    if(empty) empty.classList.remove('hidden');
    if(_maxChart){ _maxChart.destroy(); _maxChart=null; }
    // nothing else to clear — the panel is chart-only
    return;
  }
  if(empty) empty.classList.add('hidden');

  const labels=_maxRows.map(r=>r.label);
  // One cluster per period with every tag side by side, so a single day reads
  // as one line of bars rather than a scatter of stray columns.
  const datasets=_maxTags.map((t,i)=>({
    label:t, backgroundColor:MAX_COLORS[i%MAX_COLORS.length],
    borderRadius:2, borderSkipped:false,
    categoryPercentage:0.72, barPercentage:0.98,
    data:_maxRows.map(r=>{ const v=r.values[t]; return (v===0||v==null)?null:v; }),
  }));

  if(_maxChart) _maxChart.destroy();
  _maxChart=new Chart(canvas.getContext('2d'),{
    type:'bar',
    data:{labels, datasets},
    options:{
      responsive:true, maintainAspectRatio:false,
      interaction:{mode:'index', intersect:false},
      // a day with no readings keeps its slot on the axis but draws nothing
      skipNull:true,
      plugins:{
        legend:{position:'top', labels:{boxWidth:10, boxHeight:10, padding:9,
          font:{size:10, weight:'600'}, color:'#334155'}},
        tooltip:{backgroundColor:'rgba(255,255,255,.98)', titleColor:'#0b1220',
          bodyColor:'#334155', borderColor:'#cbd5e1', borderWidth:1,
          padding:10, boxWidth:9, boxHeight:9, usePointStyle:false,
          itemSort:(a,b)=>b.parsed.y-a.parsed.y,
          filter:(it)=>it.parsed.y!=null && it.parsed.y!==0},
      },
      scales:{
        x:{ticks:{color:'#475569', font:{size:9}, maxRotation:60, minRotation:0,
             autoSkip:true, maxTicksLimit:31},
           grid:{display:false}, stacked:true},
        y:{beginAtZero:true, ticks:{color:'#475569', font:{size:9}},
           grid:{color:'#eef2f7'}, stacked:true},
      },
    },
  });

}

function exportTagMax(){
  if(!_maxRows.length) return;
  const hdr=['Period', ..._maxTags];
  const lines=[hdr.join(',')].concat(_maxRows.map(r=>
    [r.label, ..._maxTags.map(t=>r.values[t]!=null?r.values[t]:'')]
      .map(x=>`"${String(x).replace(/"/g,'""')}"`).join(',')));
  const blob=new Blob([lines.join('\n')],{type:'text/csv'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob);
  a.download='peak_values.csv'; a.click();
}

function _initMaxPanel(){
  const now=new Date(), z=n=>String(n).padStart(2,'0');
  const m=document.getElementById('maxMonth');
  if(m && !m.value) m.value=`${now.getFullYear()}-${z(now.getMonth()+1)}`;
  const y=document.getElementById('maxYear');
  if(y && !y.options.length){
    for(let i=0;i<5;i++){ const v=now.getFullYear()-i;
      y.insertAdjacentHTML('beforeend',`<option value="${v}">${v}</option>`); }
  }
  onMaxPeriod();
}
