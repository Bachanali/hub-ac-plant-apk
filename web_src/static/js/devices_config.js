/* devices_config.js — Device connection manager (table only, no charts) */
let _editId=null;
// _canEdit is defined in the devices.html template (admin-only).

/* Plant → Department → Drive filters. The plant comes from the drive's own
   `plant` field (stamped by /api/devices); departments carry a plant_id. */
let _allDepts=[], _plants=[];

function initDevicesConfig(){
  _loadPlantFilter();
  setInterval(loadTable, 5000);  // refresh status
}

async function _loadPlantFilter(){
  const [plants, depts] = await Promise.all([
    fetch('/api/plants').then(r=>r.json()).catch(()=>[]),
    fetch('/api/departments').then(r=>r.json()).catch(()=>[]),
  ]);
  _plants = plants||[];
  _allDepts = depts||[];
  const ps=document.getElementById('fPlant');
  if(ps) ps.innerHTML='<option value="">All plants</option>'+
    _plants.map(p=>`<option value="${p.id}">🏭 ${p.name}</option>`).join('');
  loadTable();   // department list is known now — apply it straight away
}

const _plantName = id => (_plants.find(p=>String(p.id)===String(id))||{}).name || '';

/* Rebuild a <select> only when its option set really changed, so the 5-second
   table refresh never yanks an open dropdown out from under the user. */
function _syncOptions(sel, html){
  if(!sel) return;
  if(sel.dataset.sig===html) return;
  const cur=sel.value;
  sel.innerHTML=html;
  sel.value=[...sel.options].some(o=>o.value===cur)?cur:'';
  sel.dataset.sig=html;
}

function _fillDeptFilter(){
  const plant=document.getElementById('fPlant')?.value||'';
  const items=_allDepts.filter(d=>!plant || String(d.plant_id||'0')===plant);
  _syncOptions(document.getElementById('fDept'),
    '<option value="">All departments</option>'+
    items.map(d=>`<option value="${d.name}">${d.name}</option>`).join(''));
}

function _fillDriveFilter(devs){
  const plantId=document.getElementById('fPlant')?.value||'';
  const pname=_plantName(plantId);
  const dept=document.getElementById('fDept')?.value||'';
  const items=(devs||[]).filter(d=>{
    if(plantId && String(d.plant||'')!==pname) return false;
    if(dept && !String(d.department||'').split(',').map(s=>s.trim()).includes(dept)) return false;
    return true;
  }).sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  _syncOptions(document.getElementById('fDrive'),
    '<option value="">All drives</option>'+
    items.map(d=>`<option value="${d.id}">${d.name}</option>`).join(''));
}

async function loadTable(){
  const [devs, snap] = await Promise.all([
    fetch('/api/devices').then(r=>r.json()).catch(()=>[]),
    fetch('/api/live').then(r=>r.json()).catch(()=>({devices:[]}))
  ]);
  const snapMap={};
  (snap.devices||[]).forEach(d=>{snapMap[d.id]=d;});

  // Keep the cascading Plant → Department → Drive options in step with the
  // data, then filter the rows against whatever is currently selected.
  _fillDeptFilter();
  _fillDriveFilter(devs);

  // Apply filters
  const q       = (document.getElementById('fSearch')?.value||'').toLowerCase().trim();
  const fPlant  = document.getElementById('fPlant')?.value||'';
  const fDept   = document.getElementById('fDept')?.value||'';
  const fDrive  = document.getElementById('fDrive')?.value||'';
  const fStat   = document.getElementById('fStatus')?.value||'';
  const pname   = _plantName(fPlant);
  let filtered = devs.filter(d=>{
    if(q && !(`${d.name||''} ${d.host||''}`.toLowerCase().includes(q))) return false;
    if(fPlant && String(d.plant||'')!==pname) return false;
    if(fDept && !String(d.department||'').split(',').map(s=>s.trim()).includes(fDept)) return false;
    if(fDrive && String(d.id)!==String(fDrive)) return false;
    if(fStat){
      const online = snapMap[d.id]?.online;
      if(fStat==='online' && !online) return false;
      if(fStat==='offline' && online) return false;
    }
    return true;
  });

  const tb=document.getElementById('deviceTbody');
  if(!filtered.length){
    tb.innerHTML=`<tr><td colspan="9" class="empty">
      ${devs.length? 'No devices match the filter.' : (_canEdit?'No devices configured. Click "+ Add Device" to connect your first drive.':'No devices configured.')}
    </td></tr>`;
    return;
  }
  tb.innerHTML=filtered.map(d=>{
    const isEnabled = String(d.enabled ?? '1') in {'1':1,'1.0':1,'True':1,'true':1,'':1};
    const online=snapMap[d.id]?.online;
    const tagCnt=Object.keys(snapMap[d.id]?.tags||{}).length;
    let statusBadge;
    if(!isEnabled){
      statusBadge='<span class="text-xs px-2 py-0.5 rounded font-bold bg-amber-900 text-amber-300">Disabled</span>';
    }else{
      statusBadge=`<span class="text-xs px-2 py-0.5 rounded font-bold ${online?'bg-emerald-900 text-emerald-300':'bg-slate-700 text-slate-400'}">${online?'Online':'Offline'}</span>`;
    }
    return `<tr style="${isEnabled?'':'opacity:.55'}">
      <td class="font-semibold text-white text-sm">${d.name||''}</td>
      <td class="text-slate-300 text-xs">${d.plant?'🏭 '+d.plant:'<span class="text-slate-600">—</span>'}</td>
      <td class="text-slate-300 text-xs">${d.department||'—'}</td>
      <td class="text-slate-300 text-xs">${d.conn_type||''}</td>
      <td class="text-slate-300 text-xs font-mono">${d.host||'—'}</td>
      <td class="text-slate-300 text-xs">${d.slave_id||1}</td>
      <td style="text-align:center">${statusBadge}</td>
      <td style="text-align:center" class="text-xs ${tagCnt?'text-cyan-400':'text-slate-500'}">${tagCnt||0}</td>
      ${_canEdit?`<td style="text-align:right">
        <button onclick="toggleEnable(${d.id},${isEnabled?0:1})" class="btn btn-sm mr-1 ${isEnabled?'btn-ghost':'btn-secondary'}" title="${isEnabled?'Disable this drive':'Enable this drive'}">${isEnabled?'Disable':'Enable'}</button>
        <button onclick="openEditDevice(${d.id})" class="btn btn-sm btn-ghost mr-1">Edit</button>
        <button onclick="delDevice(${d.id},'${(d.name||'').replace(/'/g,"\\'")}')" class="btn btn-sm btn-danger">Delete</button>
      </td>`:''}
    </tr>`;
  }).join('');
}

async function toggleEnable(id, makeEnabled){
  try{
    await fetch('/api/devices/'+id,{
      method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({enabled:String(makeEnabled)})
    });
    loadTable();
  }catch(e){ alert('Could not update — please retry.'); }
}

/* ── Modal ──────────────────────────────────────────────────────── */
async function openAddDevice(){
  _editId=null;
  document.getElementById('devModalTitle').textContent='Add Device';
  ['dName','dHost','dBaud','dSlave'].forEach(id=>document.getElementById(id).value='');
  document.getElementById('dEnabled').value='1';
  document.getElementById('dTemplate').value='';
  await _loadDeptTmpl();
  document.getElementById('devModal').classList.remove('hidden');
}
async function openEditDevice(id){
  _editId=id;
  const devs=await fetch('/api/devices').then(r=>r.json()).catch(()=>[]);
  const d=devs.find(x=>parseInt(x.id)===parseInt(id)); if(!d)return;
  document.getElementById('devModalTitle').textContent='Edit — '+d.name;
  document.getElementById('dName').value=d.name||'';
  document.getElementById('dHost').value=d.host||'';
  document.getElementById('dBaud').value=d.baud_rate||'';
  document.getElementById('dSlave').value=d.slave_id||'1';
  document.getElementById('dEnabled').value=String(d.enabled||'1');
  await _loadDeptTmpl(d.department);
  // Set conn_type — add the option if it's not in the list (real devices use varied names)
  const connSel=document.getElementById('dConn');
  const ct=d.conn_type||'Modbus TCP';
  if(![...connSel.options].some(o=>o.value===ct)) connSel.add(new Option(ct,ct));
  connSel.value=ct;
  document.getElementById('devModal').classList.remove('hidden');
}
async function _loadDeptTmpl(selDept=''){
  const[depts,tmpls]=await Promise.all([
    fetch('/api/departments').then(r=>r.json()).catch(()=>[]),
    fetch('/api/templates').then(r=>r.json()).catch(()=>[]),
  ]);
  // Multi-select department checkboxes (a drive can be in several departments)
  const selected=String(selDept||'').split(',').map(s=>s.trim()).filter(Boolean);
  const box=document.getElementById('dDeptBox');
  box.innerHTML=depts.length
    ?depts.map(d=>`
      <label style="display:flex;align-items:center;gap:6px;padding:2px 0;cursor:pointer">
        <input type="checkbox" class="dDeptChk accent-amber-500" value="${d.name}"
               ${selected.includes(d.name)?'checked':''}>
        <span class="text-slate-200 text-sm">${d.name}</span>
      </label>`).join('')
    :'<span class="text-slate-500 text-xs">— Add a department first —</span>';
  const tSel=document.getElementById('dTemplate');
  tSel.innerHTML='<option value="">No template</option>'
    +tmpls.map(t=>`<option value="${t.id}">${t.name} (${t.make||''} ${t.model||''})</option>`).join('');
}
function _selectedDepts(){
  return [...document.querySelectorAll('.dDeptChk:checked')].map(c=>c.value).join(', ');
}

// Create a department inline (the Departments page was removed — drives are
// grouped by department on the VFD Monitoring page). Keeps current selection
// and ticks the newly-added one.
async function addDeptInline(){
  const el=document.getElementById('dNewDept');
  const name=(el?.value||'').trim();
  if(!name){ return; }
  const keep=_selectedDepts();
  try{
    const r=await fetch('/api/departments',{method:'POST',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({name})});
    if(!r.ok) throw 0;
    if(el) el.value='';
    const sel = keep ? keep+', '+name : name;
    await _loadDeptTmpl(sel);
    document.querySelectorAll('.dDeptChk').forEach(c=>{ if(c.value===name) c.checked=true; });
    typeof toast!=='undefined' && toast('Department "'+name+'" added','success');
  }catch(e){ typeof toast!=='undefined' && toast('Could not add department','error'); }
}

function closeDevModal(){document.getElementById('devModal').classList.add('hidden');}

async function saveDevice(){
  const payload={
    name:document.getElementById('dName').value.trim(),
    department:_selectedDepts(),
    conn_type:document.getElementById('dConn').value,
    host:document.getElementById('dHost').value.trim(),
    baud_rate:document.getElementById('dBaud').value||9600,
    slave_id:document.getElementById('dSlave').value||1,
    enabled:document.getElementById('dEnabled').value,
  };
  if(!payload.name){alert('Device name is required.');return;}
  const tid=document.getElementById('dTemplate').value;
  const url=_editId?`/api/devices/${_editId}`:'/api/devices';
  const method=_editId?'PUT':'POST';
  try{
    const resp=await fetch(url,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    if(!resp.ok){ alert('Save failed (HTTP '+resp.status+'). Please retry.'); return; }
    const saved=await resp.json();
    if(!_editId&&tid&&saved.id){
      await fetch(`/api/device/${saved.id}/apply-template/${tid}`,{method:'POST'});
    }
    closeDevModal();
    loadTable();
    const msg=_editId?'Device updated':(tid?'Device added + tags auto-mapped!':'Device added');
    typeof toast!=='undefined'&&toast(msg,'success');
  }catch(e){
    alert('Error saving device: '+e.message);
  }
}

async function delDevice(id,name){
  if(!confirm(`Delete "${name||id}"? This cannot be undone.`))return;
  try{
    await fetch(`/api/devices/${id}`,{method:'DELETE'});
    typeof toast!=='undefined'&&toast(`"${name||id}" deleted`,'info');
  }catch(e){
    alert('Error deleting device');
  }
  loadTable();
}
