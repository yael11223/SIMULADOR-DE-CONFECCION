(() => {
  const S = window.SACOP, e = S.escape;
  function open({ operation, orderLabel, lineLabel, replaceWorkerId = null, capacity, onConfirm, onInspect, restoreFocus, initial = {} }) {
    const assigned = new Set(operation.assigned.map(person => person.workerId));
    const replacing = operation.assigned.find(person => person.workerId === replaceWorkerId);
    const people = operation.candidates.slice().sort((a, b) => Number(b.natural) - Number(a.natural) || a.name.localeCompare(b.name, 'es'));
    let selected = initial.workerId || '', search = initial.search || '';
    const dialog = S.ui.modal({
      title: (replacing ? 'Cambiar operario · ' : 'Asignar operario · ') + operation.name,
      submit: replacing ? 'Confirmar cambio de operario' : 'Asignar operario', restoreFocus,
      body: '<section class="picker-operation-context"><span>' + e(orderLabel) + ' · ' + e(lineLabel) + '</span><strong>' + e(operation.name) + '</strong><small>' + e(operation.code) + ' · Meta: ' + S.number(operation.metrics.requiredUnits, 0) + ' unidades</small>' + (replacing ? '<p>Vas a sustituir a <strong>' + e(replacing.name) + '</strong>. Se conservarán sus unidades asignadas en esta operación.</p>' : '<p>Asignados: ' + e(operation.assigned.map(person => person.name).join(', ') || 'Operario por definir') + '.</p>') + '</section><div class="picker-search"><label class="form-label" for="order-worker-search">Buscar operario</label><div class="search-control"><i class="bi bi-search" aria-hidden="true"></i><input id="order-worker-search" class="form-control" type="search" placeholder="Nombre, apellidos o número de empleado" autocomplete="off"></div><p class="small muted mb-0 mt-2" id="order-worker-count" role="status"></p></div><p class="small muted">Se muestran las personas con habilidad registrada para esta operación. Revisa su carga activa y el trabajo previsto de las próximas PO.</p><div class="picker-candidates"></div><p class="picker-selection" role="status"></p>',
      onClose: () => document.body.classList.remove('worker-picker-open'),
      onSubmit: async () => {
        const person = people.find(person => person.workerId === selected);
        if (!person || assigned.has(person.workerId) || !(Number(person.efficiency) > 0)) throw Error('Selecciona una persona con eficiencia registrada para esta operación.');
        await onConfirm(person.workerId, replacing?.workerId || null);
      }
    });
    dialog.classList.add('order-worker-picker'); document.body.classList.add('worker-picker-open');
    const input = dialog.querySelector('#order-worker-search'), list = dialog.querySelector('.picker-candidates'), submit = dialog.querySelector('#modal-submit');
    input.value = search;
    function selection() {
      const person = people.find(person => person.workerId === selected);
      dialog.querySelector('.picker-selection').textContent = person ? 'Seleccionado: ' + person.name : 'Selecciona al operario y confirma para aplicar el cambio.';
      submit.disabled = !person;
    }
    function render() {
      const rows = people.filter(person => S.matchesSearch(person.name + ' ' + person.employeeNumber, search));
      dialog.querySelector('#order-worker-count').textContent = rows.length + ' de ' + people.length + ' personas con habilidad registrada';
      list.innerHTML = rows.length ? rows.map(person => {
        const disabled = assigned.has(person.workerId) || !(Number(person.efficiency) > 0), id = 'pick-order-worker-' + person.workerId;
        return '<article class="candidate-row picker-person' + (selected === person.workerId ? ' is-selected' : '') + '" data-picker-worker="' + e(person.workerId) + '"><div><div class="picker-person-name"><input type="radio" class="form-check-input" name="order-worker-choice" id="' + e(id) + '" value="' + e(person.workerId) + '" ' + (selected === person.workerId ? 'checked ' : '') + (disabled ? 'disabled' : '') + '><label for="' + e(id) + '">' + e(person.name) + '</label></div><small>' + e(person.employeeNumber) + ' · ' + (person.natural ? 'Actividad natural' : 'Habilidad adicional') + '</small><button type="button" class="btn btn-sm btn-link px-0" data-picker-inspect="' + e(person.workerId) + '">Ver sus operaciones</button></div><div><span class="person-efficiency">' + S.percent(person.efficiency) + '</span><small>Eficiencia</small>' + (assigned.has(person.workerId) ? '<small class="text-primary">Ya está asignado</small>' : !(Number(person.efficiency) > 0) ? '<small>Falta registrar eficiencia</small>' : '') + '</div><div class="picker-person-load">' + capacity(person) + '</div></article>';
      }).join('') : S.empty(people.length ? 'No hay coincidencias para esta búsqueda.' : 'No hay habilidades registradas para esta operación.');
      selection();
    }
    input.addEventListener('input', () => { search = input.value; render(); });
    list.addEventListener('change', event => {
      if (!event.target.matches('[name="order-worker-choice"]')) return;
      selected = event.target.value;
      list.querySelectorAll('[data-picker-worker]').forEach(row => row.classList.toggle('is-selected', row.dataset.pickerWorker === selected));
      selection();
    });
    list.addEventListener('click', event => {
      const button = event.target.closest('[data-picker-inspect],[data-worker-chart]');
      if (button) onInspect(button.dataset.pickerInspect || button.dataset.workerChart, { search, workerId: selected });
    });
    render(); input.focus({ preventScroll: true }); return dialog;
  }
  S.orderWorkerPicker = { open };
})();
