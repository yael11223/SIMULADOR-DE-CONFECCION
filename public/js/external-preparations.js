(() => {
  const S = window.SACOP, e = S.escape, number = value => S.number(value, 0);
  const key = row => row.orderId + ':' + row.styleOperationId;
  function mount(root, options = {}) {
    let snapshot = null, context = null, generation = 0, lineId = '', search = '';
    const planOperation = row => options.plan?.()?.operations.find(value => key(value) === key(row)) || row;
    function render() {
      if (!context || !snapshot) return;
      root.hidden = !context.rows.length;
      if (root.hidden) return;
      const lines = snapshot.modules.filter(line => context.rows.some(row => row.lineId === line.id));
      if (!lines.some(line => line.id === lineId)) lineId = lines[0]?.id || '';
      const rows = context.rows.filter(row => (!row.lineId || row.lineId === lineId) && S.matchesSearch(row.name + ' ' + row.code + ' ' + row.styleCode + ' ' + (row.poNumber || row.orderId), search));
      root.innerHTML = '<div class="card-header external-heading"><div><p class="eyebrow mb-1">Operaciones de las órdenes activas</p><h2 class="section-title mb-1">Preparaciones externas</h2><p class="small muted mb-0">Asigna quién realiza cada operación y qué líder registra sus bihorarios.</p></div><span class="chip">' + context.rows.length + ' operaciones</span></div><div class="toolbar external-toolbar"><div class="external-line-tabs" role="tablist" aria-label="Línea de Preparaciones externas">' + lines.map(line => '<button type="button" class="btn btn-sm ' + (line.id === lineId ? 'btn-primary' : 'btn-outline-primary') + '" role="tab" aria-selected="' + (line.id === lineId) + '" data-external-line="' + e(line.id) + '">' + e(S.lineName(line.name)) + '</button>').join('') + '</div><div class="search-control"><i class="bi bi-search" aria-hidden="true"></i><input class="form-control" id="external-search" value="' + e(search) + '" placeholder="Buscar operación, estilo u orden" aria-label="Buscar Preparaciones externas"></div></div><div class="external-operation-list">' + (rows.length ? rows.map(row => {
        const operation = planOperation(row);
        return '<article class="external-operation" data-external-operation="' + e(key(row)) + '"><div><span class="op-code">' + e(S.poLabel(row)) + ' · ' + e(row.styleCode) + ' · ' + e(S.lineName(row.lineName || 'Línea por definir')) + '</span><h3>' + e(row.name) + '</h3>'+S.samBadge(row)+'<p class="small muted mb-0">' + e(row.code) + ' · Meta: ' + number(row.metrics.requiredUnits) + ' unidades</p></div><div class="external-responsibles"><span class="person-note">Operarios asignados</span>' + (operation.assigned.length ? operation.assigned.map(person => '<span>' + e(person.name) + ' <strong>' + S.percent(person.efficiency) + '</strong></span>').join('') : '<strong class="external-pending">Operario por asignar</strong>') + '</div><div class="external-responsibles"><span class="person-note">Líder de captura</span><strong class="' + (!row.leaderId ? 'external-pending' : '') + '">' + e(row.leaderName || 'Líder por asignar') + '</strong>' + (row.leaderId ? '<a href="/avances.html?' + new URLSearchParams({ dayId: context.dayId, moduleId: snapshot.operations.find(step => step.id === row.styleOperationId).areaId, lineId: row.lineId }) + '">Ver bihorarios</a>' : '<small>Elige al responsable para habilitar su captura.</small>') + '</div><button type="button" class="btn btn-outline-primary btn-sm" data-external-assign="' + e(key(row)) + '">Asignar responsables</button></article>';
      }).join('') : S.empty('No hay Preparaciones externas para esta búsqueda.')) + '</div>';
      const lineRows = context.rows.filter(row => row.lineId === lineId), firstLeader = lineRows[0]?.leaderId;
      const commonLeader = firstLeader && lineRows.every(row => row.leaderId === firstLeader) ? lineRows[0].leaderName : null;
      const assigned = lineRows.filter(row => row.leaderId).length, section = document.createElement('div');
      section.className = 'external-line-assignment';
      section.innerHTML = '<div><h3>Líder de Preparaciones externas · '+e(S.lineName(lines.find(line => line.id === lineId)?.name || 'Línea por definir'))+'</h3><p>'+lineRows.length+' '+(lineRows.length === 1 ? 'operación activa' : 'operaciones activas')+' · '+(commonLeader?'Responsable: '+e(commonLeader):assigned?assigned+' con líder asignado':'Líder por asignar')+'</p><small>Elige un responsable para todas las operaciones externas activas de esta línea.</small></div><button type="button" class="btn btn-primary btn-sm" data-external-line-leader="'+e(lineId)+'" '+(!lineRows.length?'disabled':'')+'>Asignar líder a toda la línea</button>';
      root.querySelector('.external-toolbar').after(section);
    }
    function balance(person) {
      const worker = S.workerLoadView(options.plan?.()?.result.workers.find(row => row.id === person.workerId));
      const lines = worker?.capacity?.lines || [];
      const segments = lines.map((line, index) => '<span class="external-load-segment capacity-line-' + index % 2 + '" style="width:' + Math.max(0, Math.min(100, Number(line.metrics.barPct) || 0)) + '%" title="' + e(S.lineName(line.name) + ': ' + S.percent(line.metrics.knownPct)) + '">' + (line.operations || []).filter(op => Number(op.metrics.lineSharePct) > 0).map((op, position) => '<span class="external-load-operation capacity-line-' + index % 2 + ' capacity-tone-' + position % 3 + (op.isNext ? ' is-next' : '') + '" style="width:' + Math.max(0, Math.min(100, Number(op.metrics.lineSharePct) || 0)) + '%" title="' + e((op.isNext ? 'Siguiente · ' : '') + S.poLabel(op) + ' · ' + op.name + ' · ' + S.percent(op.metrics.dayPct)) + '"></span>').join('') + '</span>').join('');
      return '<div class="external-load" role="img" aria-label="' + e(lines.map(line => S.lineName(line.name) + ': ' + S.percent(line.metrics.knownPct)).join('; ')) + '">' + segments + '</div><small>' + (worker ? e(S.taskTime(worker).label + ': ' + S.taskTime(worker).value) : 'Carga por actualizar') + '</small>' + S.plannedLoad(worker);
    }
    function editLineLeader(selectedLine) {
      if (options.busy?.() || !context || !snapshot) return;
      const rows = context.rows.filter(row => row.lineId === selectedLine); if (!rows.length) return;
      const dayId = context.dayId, revision = context.revision, first = rows[0].leaderId;
      const common = first && rows.every(row => row.leaderId === first) ? first : null;
      const lineName = S.lineName(snapshot.modules.find(line => line.id === selectedLine)?.name || 'Línea por definir');
      const noLeaders = !context.leaders.length;
      const node = S.ui.modal({ title: 'Líder de Preparaciones externas · '+lineName, submit: 'Asignar a toda la línea',
        body: '<p><strong>'+rows.length+' '+(rows.length === 1?'operación externa activa':'operaciones externas activas')+'</strong> de '+e(lineName)+'.</p><label class="form-label" for="external-line-leader">Líder responsable de los bihorarios</label><select id="external-line-leader" class="form-select" required '+(noLeaders?'disabled':'')+'><option value="">Seleccionar líder…</option>'+context.leaders.map(leader => '<option value="'+e(leader.userId)+'" '+(leader.userId === common?'selected':'')+'>'+e(leader.name)+'</option>').join('')+'</select><p class="small muted mt-3">Este líder quedará a cargo de todas las operaciones externas activas de esta línea, incluidas las que no muestra la búsqueda. Sus otras responsabilidades y el reparto de operarios se conservarán.</p>'+(noLeaders?'<div class="info-panel">No hay cuentas activas de Líderes de línea. El Administrador debe activar, restaurar o crear la cuenta del responsable.'+(context.canManageUsers?'<a class="d-block mt-2" href="/usuarios.html">Abrir Usuarios y accesos</a>':'')+'</div>':''),
        onSubmit: async dialog => {
          if (options.busy?.()) throw Error('Espera a que termine el guardado de la jornada antes de asignar al líder.');
          if (!snapshot || snapshot.day.id !== dayId) throw Error('La jornada cambió. Cierra y vuelve a abrir la asignación de la línea.');
          const result = await S.api('/api/progress/external-preparations/leader', { method: 'PUT', body: JSON.stringify({ dayId, lineId: selectedLine, leaderId: dialog.querySelector('#external-line-leader').value, revision }) });
          await options.onSaved?.(); S.changed(); S.message(result.message, false);
        }
      });
      node.classList.add('external-line-leader-dialog');
      if (noLeaders) node.querySelector('#modal-submit').disabled = true;
    }
    function edit(row) {
      if (options.busy?.()) return;
      const operation = planOperation(row), selected = new Map(operation.assigned.map(person => [person.workerId, { workerId: person.workerId, units: person.units, active: true }]));
      const candidates = [...operation.candidates].sort((a, b) => Number(b.natural) - Number(a.natural) || a.name.localeCompare(b.name, 'es'));
      const revision = context.revision, dayId = context.dayId;
      const node = S.ui.modal({ title: 'Asignar responsables · Preparaciones externas', submit: 'Guardar responsables',
        body: '<p class="external-dialog-operation"><strong>' + e(row.name) + '</strong><span>' + e(S.poLabel(row)) + ' · ' + e(row.styleCode) + ' · Meta: ' + number(row.metrics.requiredUnits) + ' unidades</span></p><div class="row g-3"><div class="col-md-5"><label class="form-label" for="external-order-line">Línea de la orden</label><select id="external-order-line" class="form-select" required>' + (row.lineId ? '' : '<option value="">Seleccionar línea…</option>') + row.allowedLines.map(line => '<option value="' + e(line.id) + '" ' + (line.id === row.lineId ? 'selected' : '') + '>' + e(S.lineName(line.name)) + '</option>').join('') + '</select></div><div class="col-md-7"><label class="form-label" for="external-leader">Líder responsable de los bihorarios</label><select id="external-leader" class="form-select"><option value="">Líder por asignar</option>' + context.leaders.map(leader => '<option value="' + e(leader.userId) + '" ' + (leader.userId === row.leaderId ? 'selected' : '') + '>' + e(leader.name) + '</option>').join('') + '</select><p class="small muted mt-2">Esta asignación permite capturar solo esta operación, orden y línea. Conserva el módulo habitual del líder.</p></div></div><h3 class="section-title mt-4">Personas que saben realizar la operación</h3><label class="visually-hidden" for="external-worker-search">Buscar operario por nombre o número</label><input id="external-worker-search" class="form-control mb-3" placeholder="Buscar operario por nombre o número"><div id="external-candidates"></div><p class="small mt-3 mb-0" id="external-distribution" role="status"></p><p class="small muted mt-2 mb-0">Los porcentajes corresponden a la habilidad registrada. Las cargas consideran las otras operaciones y líneas de la jornada.</p>',
        onSubmit: async dialog => {
          if (options.busy?.()) throw Error('Espera a que termine el guardado de la jornada antes de cambiar responsables.');
          if (!snapshot || snapshot.day.id !== dayId) throw Error('La jornada cambió. Cierra esta ventana y vuelve a abrir la asignación.');
          await S.api('/api/progress/external-preparations', { method: 'PUT', body: JSON.stringify({ dayId, orderId: row.orderId, styleOperationId: row.styleOperationId, lineId: dialog.querySelector('#external-order-line').value, leaderId: dialog.querySelector('#external-leader').value || null, workers: [...selected.values()], revision }) });
          await options.onSaved?.(); S.changed(); S.message('Responsables de Preparaciones externas guardados para esta orden y línea.', false);
        }
      });
      node.classList.add('external-assignment-dialog');
      if (!context.leaders.length) node.querySelector('#external-leader').insertAdjacentHTML('afterend', '<p class="small external-pending mt-2">No hay cuentas activas de Líderes de línea. Solicita al Administrador activar, restaurar o crear la cuenta del responsable en Usuarios y accesos.</p>');
      function distribution() {
        const units = [...selected.values()].reduce((total, value) => total + BigInt(/^\d+$/.test(value.units || '') ? value.units : '0'), 0n);
        node.querySelector('#external-distribution').textContent = selected.size + ' personas seleccionadas · ' + units + ' de ' + row.metrics.requiredUnits + ' unidades distribuidas.';
      }
      function people() {
        const query = S.normalize(node.querySelector('#external-worker-search').value);
        const rows = candidates.filter(person => S.matchesSearch(person.name + ' ' + person.employeeNumber, query));
        node.querySelector('#external-candidates').innerHTML = rows.length ? rows.map(person => '<div class="external-candidate"><label class="external-person-check"><input type="checkbox" class="form-check-input" data-external-worker="' + e(person.workerId) + '" ' + (selected.has(person.workerId) ? 'checked' : '') + ' ' + (!selected.has(person.workerId) && !(Number(person.efficiency) > 0) ? 'disabled' : '') + '><span><strong>' + e(person.name) + '</strong><small>' + e(person.employeeNumber) + ' · ' + (person.natural ? 'Actividad natural' : 'Habilidad adicional') + '</small></span></label><div><strong>' + S.percent(person.efficiency) + '</strong><small>Eficiencia registrada</small></div><div>' + balance(person) + '</div><div><label class="form-label" for="external-units-' + e(person.workerId) + '">Unidades</label><input type="number" id="external-units-' + e(person.workerId) + '" class="form-control form-control-sm" min="0" max="' + e(row.metrics.requiredUnits) + '" step="1" data-external-units="' + e(person.workerId) + '" value="' + e(selected.get(person.workerId)?.units ?? '') + '" ' + (selected.has(person.workerId) ? 'required' : 'disabled') + '></div></div>').join('') : S.empty(candidates.length ? 'No hay personas para esta búsqueda.' : 'No hay habilidades registradas para esta operación.', 'Registra la habilidad y su eficiencia antes de asignar una persona.');
        distribution();
      }
      node.querySelector('#external-worker-search').addEventListener('input', people);
      node.addEventListener('change', event => {
        const checkbox = event.target.closest('[data-external-worker]'); if (!checkbox) return;
        if (!checkbox.checked) selected.delete(checkbox.dataset.externalWorker);
        else { const person = candidates.find(row => row.workerId === checkbox.dataset.externalWorker); selected.set(person.workerId, { workerId: person.workerId, units: person.metrics.suggestedUnits ?? '', active: true }); }
        people();
      });
      node.addEventListener('input', event => { const input = event.target.closest('[data-external-units]'); if (input && selected.has(input.dataset.externalUnits)) { selected.get(input.dataset.externalUnits).units = input.value || null; distribution(); } });
      people();
    }
    root.addEventListener('click', event => {
      const line = event.target.closest('[data-external-line]'); if (line) { lineId = line.dataset.externalLine; render(); return; }
      const leader = event.target.closest('[data-external-line-leader]'); if (leader) { editLineLeader(leader.dataset.externalLineLeader); return; }
      const button = event.target.closest('[data-external-assign]'); if (button) { const row = context?.rows.find(row => key(row) === button.dataset.externalAssign); if (row) edit(row); }
    });
    root.addEventListener('input', event => { if (event.target.id !== 'external-search') return; search = event.target.value; const start = event.target.selectionStart; render(); const input = root.querySelector('#external-search'); input.focus({ preventScroll: true }); input.setSelectionRange(start, start); });
    return {
      async setDay(value) {
        const request = ++generation; snapshot = value; context = null; root.hidden = true;
        if (!value?.day.active) return;
        const result = await S.api('/api/progress/external-preparations?' + new URLSearchParams({ dayId: value.day.id }));
        if (request !== generation) return;
        context = result; render();
      },
      refresh: render
    };
  }
  S.externalPreparations = { mount };
})();
