document.addEventListener('sacop:ready', () => {
  const S = window.SACOP, D = window.SACOP_DEMO, U = S.ui;
  const form = document.getElementById('scenario-form');
  U.options(form.elements.module, D.modules, 'name');
  const requested = new URLSearchParams(location.search).get('modulo');
  form.elements.module.value = D.modules.some(item => item.id === requested) ? requested : 'M01';
  const fixture = () => D.extraordinary.find(item => item.module === form.elements.module.value && item.absent === form.elements.absent.value);
  function populateCandidates() {
    const example = fixture();
    form.elements.candidate.innerHTML = '<option value="">Selecciona un candidato</option>';
    U.options(form.elements.candidate, example?.candidates || [], item => U.worker(item.worker).name + ' · ' + item.worker, 'worker');
    form.elements.candidate.value = example?.candidates[0]?.worker || '';
    form.elements.candidate.disabled = !example;
  }
  function populatePeople() {
    const module = U.module(form.elements.module.value);
    form.elements.absent.innerHTML = '<option value="">Selecciona un operario</option>';
    U.options(form.elements.absent, module ? module.workers.map(U.worker) : [], item => item.id + ' · ' + item.name);
    form.elements.absent.value = D.extraordinary.find(item => item.module === module?.id)?.absent || '';
    populateCandidates();
  }
  function render() {
    const example = S.demoEnabled ? fixture() : null;
    const candidate = example?.candidates.find(item => item.worker === form.elements.candidate.value);
    const module = example ? U.module(example.module) : null;
    const missing = U.empty('Sin ejemplo para esta combinación', 'Activa los ejemplos o selecciona otro módulo y operario. No se ejecuta ninguna simulación.');
    document.getElementById('affected-operations').innerHTML = example ? `<div class="mb-2">${U.cell(U.worker(example.absent).name, example.absent + ' · ausente en el escenario')}</div>${example.affected.map(code => `<span class="chip">${U.escape(code)} · ${U.escape(U.operation(code).description)}</span>`).join('')}` : missing;
    document.getElementById('candidate-table').innerHTML = U.table([
      { label: 'Candidato / actividades naturales', className: 'cell-wrap', render: item => U.cell(U.worker(item.worker).name, item.worker + ' · ' + U.module(U.worker(item.worker).module).short) + U.worker(item.worker).activities.map(activity => `<div class="cell-sub">${U.escape(activity.code)} · ${U.escape(activity.description)} · ${U.percent(activity.efficiency)}</div>`).join('') },
      { label: 'Operación de apoyo / eficiencia', render: item => U.cell(item.operation, U.percent(item.efficiency)) },
      { label: 'Minutos disponibles', className: 'cell-number', render: item => U.number(item.minutes) + ' min' },
      { label: 'Consultar', render: item => `<button class="btn btn-outline-secondary btn-sm" type="button" data-candidate="${item.worker}">${item.worker === candidate?.worker ? 'Seleccionado' : 'Ver ejemplo'}</button>` },
    ], example?.candidates || [], 'Candidatos de apoyo de ejemplo', 'Sin candidatos de ejemplo para esta selección');
    document.getElementById('scenario-comparison').innerHTML = candidate ? U.table([
      { label: 'Indicador', key: 'label' }, { label: 'Diagnóstico normal', key: 'normal' }, { label: 'Escenario de ejemplo', key: 'scenario' },
    ], [
      { label: 'Producción estimada', normal: U.number(module.estimated) + ' prendas', scenario: U.number(candidate.estimated) + ' prendas' },
      { label: 'Cumplimiento de tarea', normal: U.percent(module.compliance), scenario: U.percent(candidate.compliance) },
      { label: 'Déficit de producción', normal: U.number(module.deficit) + ' prendas', scenario: U.number(candidate.deficit) + ' prendas' },
      { label: 'Cuellos de botella', normal: module.restrictions, scenario: candidate.restrictions },
    ], 'Comparación de diagnóstico normal y escenario predefinido') : missing;
    document.getElementById('natural-impact').innerHTML = candidate ? `<div class="natural-impact"><div class="d-flex align-items-start justify-content-between gap-3 mb-2"><h3 class="mb-0">${U.escape(U.worker(candidate.worker).name)}</h3>${U.badge(candidate.impact, candidate.tone)}</div><p>${U.escape(candidate.note)}</p></div><p class="small-copy muted mt-3 mb-0">Comparación ilustrativa precargada. El personal conserva sus actividades naturales; no se realiza ninguna reasignación.</p>` : missing;
  }
  form.addEventListener('submit', event => event.preventDefault());
  form.elements.module.addEventListener('change', () => { populatePeople(); render(); });
  form.elements.absent.addEventListener('change', () => { populateCandidates(); render(); });
  form.elements.candidate.addEventListener('change', render);
  document.getElementById('candidate-table').addEventListener('click', event => { const button = event.target.closest('[data-candidate]'); if (button) { form.elements.candidate.value = button.dataset.candidate; render(); } });
  document.addEventListener('sacop:demochange', render);
  populatePeople();
  render();
});
