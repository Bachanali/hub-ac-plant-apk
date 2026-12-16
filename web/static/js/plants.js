/* ================================================================
   plants.js — admin page for the Plant → Department → Drive hierarchy
   ================================================================ */
(function () {
  const $cards = document.getElementById('plantCards');
  const $empty = document.getElementById('plantEmpty');
  const $loose = document.getElementById('looseDepts');
  if (!$cards) return;

  let PLANTS = [], DEPTS = [], DEVS = [];

  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  // A drive may list several departments (comma-separated) — count it once per
  // department it appears in, so the card shows that department's drive total.
  function deptDriveCount(deptName) {
    const n = String(deptName || '').trim();
    return DEVS.filter(d => String(d.department || '').split(',')
      .map(s => s.trim()).includes(n)).length;
  }

  async function load() {
    const [plants, depts, devs] = await Promise.all([
      api.get('/api/plants').catch(() => []),
      api.get('/api/departments').catch(() => []),
      api.get('/api/devices').catch(() => []),
    ]);
    PLANTS = plants || []; DEPTS = depts || []; DEVS = devs || [];
    render();
  }

  function render() {
    $cards.innerHTML = PLANTS.map(p => {
      const mine = DEPTS.filter(d => String(d.plant_id || '0') === String(p.id));
      const drives = mine.reduce((n, d) => n + deptDriveCount(d.name), 0);
      return `
      <div class="panel" style="margin:0">
        <div class="panel-h" style="padding-bottom:6px">
          <div>
            <h2 style="font-size:1.05rem">🏭 ${esc(p.name)}</h2>
            <div class="sub">${esc(p.description) || 'No description'}</div>
          </div>
        </div>
        <div class="panel-pad" style="padding-top:4px">
          <div class="flex gap-4 flex-wrap mb-3">
            <div><span style="font-size:1.3rem;font-weight:800;color:#b45309">${mine.length}</span>
              <span class="text-xs text-slate-500">departments</span></div>
            <div><span style="font-size:1.3rem;font-weight:800;color:#047857">${drives}</span>
              <span class="text-xs text-slate-500">drives</span></div>
          </div>
          <div class="text-sm mb-3" style="color:#334155;line-height:1.7">
            ${mine.length ? mine.map(d => `
              <div style="display:flex;align-items:center;gap:8px">
                <span style="flex:1">• ${esc(d.name)}</span>
                <button class="btn btn-ghost btn-sm" style="padding:1px 7px;font-size:.68rem"
                        title="Rename department"
                        onclick="PlantsUI.renameDept(${d.id}, '${esc(d.name)}')">✎ Rename</button>
                ${deptDriveCount(d.name) === 0 ? `<button class="btn btn-danger btn-sm" style="padding:1px 7px;font-size:.68rem" title="Khali department — delete karein" onclick="PlantsUI.delDept(${d.id}, '${esc(d.name)}')">${ICON.trash}</button>` : ''}
              </div>`).join('') : '<span class="muted">No departments yet</span>'}
          </div>
          <div class="flex gap-2">
            <button class="btn btn-secondary btn-sm" onclick="PlantsUI.assign(${p.id})">🏢 Departments</button>
            <button class="btn btn-ghost btn-sm" onclick="PlantsUI.edit(${p.id})">Edit</button>
            <button class="btn btn-danger btn-sm" onclick="PlantsUI.del(${p.id}, '${esc(p.name)}')">${ICON.trash}</button>
          </div>
        </div>
      </div>`;
    }).join('');
    $cards.style.display = PLANTS.length ? '' : 'none';
    $empty.style.display = PLANTS.length ? 'none' : '';

    // Departments that belong to no plant.
    const loose = DEPTS.filter(d => !String(d.plant_id || '0').trim() || String(d.plant_id || '0') === '0');
    // Drives with NO department at all — the dashboard's "(Unassigned)" group
    const $unPanel = document.getElementById('unDrivesPanel');
    const $unList = document.getElementById('unDrivesList');
    if ($unPanel && $unList) {
      const unDevs = DEVS.filter(d => !String(d.department || '').trim());
      $unPanel.style.display = unDevs.length ? '' : 'none';
      $unList.innerHTML = unDevs.map(d =>
        `<span class="pill" style="display:inline-flex;align-items:center;gap:6px;border-color:#fca5a5;color:#b91c1c">
           ⚠ ${esc(d.name || ('Drive ' + d.id))}
           <span class="muted" style="font-size:.62rem">no department</span>
         </span>`).join('');
    }

    $loose.innerHTML = loose.length
      ? loose.map(d => `<span class="pill" style="cursor:pointer;display:inline-flex;align-items:center;gap:6px"
            onclick="PlantsUI.assignTo(${d.id}, '${esc(d.name)}')"
            title="Put this department into a plant">🏢 ${esc(d.name)} <span class="muted">→ assign</span>
            <button class="btn btn-ghost btn-sm" style="padding:0 6px;font-size:.68rem"
                    title="Rename department"
                    onclick="event.stopPropagation();PlantsUI.renameDept(${d.id}, '${esc(d.name)}')">✎</button>
            ${deptDriveCount(d.name) === 0 ? `<button class="btn btn-danger btn-sm" style="padding:0 6px;font-size:.68rem" title="Khali department — delete karein" onclick="event.stopPropagation();PlantsUI.delDept(${d.id}, '${esc(d.name)}')">${ICON.trash}</button>` : ''}</span>`).join('')
      : '<span class="muted text-sm">Every department already belongs to a plant. ✔</span>';
  }

  function openPlantModal(existing) {
    openModal({
      title: existing ? 'Edit plant' : 'Add plant',
      fields: [
        { name: 'name', label: 'Plant name', required: true, value: existing ? existing.name : '' },
        { name: 'description', label: 'Description', value: existing ? existing.description : '' },
      ],
      submitText: existing ? 'Save changes' : 'Create plant',
      onSubmit: async v => {
        if (existing) await api.put('/api/plants/' + existing.id, v);
        else await api.post('/api/plants', v);
        toast(existing ? 'Plant updated' : 'Plant created');
        await load();
      },
    });
  }

  // Department picker for one plant (also used from the "unassigned" chips).
  async function openAssign(plantId, preselectName) {
    const plant = PLANTS.find(p => String(p.id) === String(plantId));
    if (!plant) return;
    const mine = new Set(DEPTS.filter(d => String(d.plant_id || '0') === String(plantId)).map(d => d.name));
    if (preselectName) mine.add(preselectName);

    const rows = DEPTS.map(d => {
      const owner = PLANTS.find(p => String(p.id) === String(d.plant_id || '0'));
      const checked = mine.has(d.name);
      const hint = owner ? `already in ${esc(owner.name)}` : 'no plant';
      return `
        <label style="display:flex;align-items:center;gap:8px;padding:7px 10px;border-bottom:1px solid #e2e8f0;cursor:pointer;color:#0f172a;font-size:.88rem">
          <input type="checkbox" class="pd_chk" value="${esc(d.name)}" ${checked ? 'checked' : ''}>
          <span style="flex:1">🏢 ${esc(d.name)}</span>
          <span class="text-xs" style="color:#94a3b8">${hint}</span>
        </label>`;
    }).join('');

    let modal = document.getElementById('plantAssignModal');
    if (!modal) { modal = document.createElement('div'); modal.id = 'plantAssignModal'; document.body.appendChild(modal); }
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:60;display:flex;align-items:center;justify-content:center';
    modal.innerHTML = `
      <div style="background:#fff;border:1px solid #222;border-radius:14px;width:100%;max-width:520px;max-height:86vh;overflow:hidden;display:flex;flex-direction:column;margin:16px">
        <div style="padding:16px 20px;border-bottom:1px solid #1c1c22">
          <div style="color:#fff;font-weight:700">Departments in 🏭 ${esc(plant.name)}</div>
          <div style="color:#64748b;font-size:.78rem">Tick the departments of this plant. Unticking removes them from the plant.</div>
        </div>
        <div style="overflow-y:auto;flex:1;padding:6px 0">
          ${rows || '<div style="padding:16px;color:#be123c">No departments exist yet — add them from the Drives/Departments screens first.</div>'}
        </div>
        <div style="padding:14px 20px;border-top:1px solid #1c1c22;display:flex;justify-content:flex-end;gap:10px">
          <button onclick="document.getElementById('plantAssignModal').remove()" class="btn btn-ghost px-4 py-2 text-sm">Cancel</button>
          <button id="plantAssignSave" class="btn btn-amber px-4 py-2 text-sm">Save departments</button>
        </div>
      </div>`;
    modal.querySelector('#plantAssignSave').onclick = async () => {
      const names = [...modal.querySelectorAll('.pd_chk:checked')].map(c => c.value);
      const ids = DEPTS.filter(d => names.includes(d.name)).map(d => d.id);
      const btn = modal.querySelector('#plantAssignSave');
      btn.textContent = 'Saving…'; btn.disabled = true;
      try {
        await api.post('/api/plant/' + plantId + '/departments', { dept_ids: ids });
        modal.remove();
        toast('Departments updated — ' + ids.length + ' in ' + plant.name);
        await load();
      } catch (e) {
        alert('Could not save: ' + e.message);
        btn.textContent = 'Save departments'; btn.disabled = false;
      }
    };
  }

  window.PlantsUI = {
    async assignUnassigned() {
      const names = DEPTS.map(d => d.name).filter(Boolean);
      if (!names.length) { alert('Pehle ek department banayein.'); return; }
      const msg = 'Unassigned drives KIS department me daalni hain?\n\n' +
        'Departments:\n' + names.join('\n') +
        '\n\n(Naam bilkul waisa hi likhein jaisa list me hai)';
      const dept = prompt(msg, names[0] || '');
      if (!dept) return;
      try {
        const j = await api.post('/api/unassigned/assign', { department: dept.trim() });
        if (j && j.ok) {
          toast(j.moved + ' drives assigned — Unassigned group removed');
          await load();
        } else {
          alert((j && j.error) || 'Assign failed');
        }
      } catch (e) { alert('Assign failed'); }
    },
    async delDept(id, name) {
      if (!confirm('Department "' + name + '" DELETE karein?\n(Isme koi drive nahi hai.)')) return;
      try {
        await api.del('/api/departments/' + id);
        toast('Department deleted: ' + name);
        await load();
      } catch (e) {
        alert((e && e.message) || 'Delete failed');
      }
    },
    edit(id) { const p = PLANTS.find(x => String(x.id) === String(id)); if (p) openPlantModal(p); },
    assign(id) { openAssign(id); },
    assignTo(deptId, deptName) {
      if (!PLANTS.length) { openPlantModal(null); return; }
      if (PLANTS.length === 1) { openAssign(PLANTS[0].id, deptName); return; }
      // Several plants exist → ask which one this department belongs to.
      let modal = document.getElementById('plantPickModal');
      if (!modal) { modal = document.createElement('div'); modal.id = 'plantPickModal'; document.body.appendChild(modal); }
      modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:61;display:flex;align-items:center;justify-content:center';
      modal.innerHTML = `
        <div style="background:#fff;border:1px solid #222;border-radius:14px;width:100%;max-width:440px;max-height:80vh;overflow:hidden;display:flex;flex-direction:column;margin:16px">
          <div style="padding:16px 20px;border-bottom:1px solid #1c1c22">
            <div style="color:#fff;font-weight:700">Put 🏢 ${esc(deptName)} into…</div>
            <div style="color:#64748b;font-size:.78rem">Pick the plant this department belongs to.</div>
          </div>
          <div style="overflow-y:auto;flex:1;padding:6px 0">
            ${PLANTS.map(p => `
              <button data-pid="${p.id}"
                style="display:flex;width:100%;align-items:center;justify-content:space-between;gap:10px;
                       background:transparent;border:0;border-bottom:1px solid #e2e8f0;padding:11px 18px;
                       cursor:pointer;text-align:left;color:#0f172a;font-size:.92rem;font-weight:600">
                <span>🏭 ${esc(p.name)}</span>
                <span style="color:#94a3b8;font-weight:400;font-size:.76rem">
                  ${DEPTS.filter(d => String(d.plant_id || '0') === String(p.id)).length} department(s)</span>
              </button>`).join('')}
          </div>
          <div style="padding:14px 20px;border-top:1px solid #1c1c22;display:flex;justify-content:flex-end">
            <button onclick="document.getElementById('plantPickModal').remove()" class="btn btn-ghost px-4 py-2 text-sm">Cancel</button>
          </div>
        </div>`;
      modal.querySelectorAll('button[data-pid]').forEach(btn => {
        btn.onclick = () => {
          modal.remove();
          openAssign(btn.dataset.pid, deptName);
        };
      });
    },
    renameDept(id, name) {
      openModal({
        title: 'Rename department',
        fields: [{ name: 'name', label: 'Department name', required: true, value: name }],
        submitText: 'Save changes',
        onSubmit: async v => {
          await api.post('/api/department/' + id + '/rename', { name: v.name });
          toast('Department renamed to "' + v.name + '"');
          await load();
        },
      });
    },
    async del(id, name) {
      if (!await confirmDelete('plant "' + name + '"')) return;
      await api.del('/api/plants/' + id);
      toast('Plant removed — its departments are now unassigned');
      await load();
    },
  };

  document.getElementById('addPlantBtn').onclick = () => openPlantModal(null);
  load();
})();
