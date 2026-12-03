document.addEventListener('sacop:ready', () => {
  const S = window.SACOP, D = window.SACOP_DEMO, U = S.ui;
  const form = document.getElementById('filters');
  U.options(form.elements.module, D.modules, 'name');
  const requested = new URLSearchParams(location.search).get('modulo');
  form.elements.module.value = D.modules.some(item => item.id === requested) ? requested : 'M01';
  function render() {
    const item = S.data.list('modules').find(module => module.id === form.elements.module.value);
    const summary = item ? S.data.summary(item.id) : null;
    document.getElementById('recommendations-link').href = '/pages/recomendaciones.html' + (item ? '?modulo=' + item.id : '');
    document.getElementById('module-context').innerHTML = item ? `<section class="panel"><div class="panel-header"><div><h2 class="panel-title">${U.escape(item.name)}</h2><p class="panel-subtitle">${U.escape(item.style)} · ${U.escape(U.style(item.style).name)}</p></div>${U.badge(item.status, item.tone)}</div></section>` : U.empty('Selecciona un módulo con datos de ejemplo');
    U.metrics('#diagnostic-metrics', [
      { label: 'Tarea establecida', value: U.number(summary?.task), unit: 'Prendas por día', icon: 'clipboard2-check' },
      { label: 'Producción estimada', value: U.number(summary?.estimated), unit: 'Prendas · ejemplo', icon: 'bar-chart-line' },
      { label: 'Eficiencia global', value: U.percent(summary?.efficiency), unit: 'Módulo seleccionado', icon: 'speedometer2' },
      { label: 'Cumplimiento de tarea', value: U.percent(summary?.compliance), unit: 'Respecto a la tarea', icon: 'bullseye' },
      { label: 'Déficit de producción', value: U.number(summary?.deficit), unit: 'Prendas · ejemplo', icon: 'exclamation-circle', tone: 'danger' },
      { label: 'Cuellos de botella', value: U.number(summary?.restrictions), unit: 'Restricciones naturales', icon: 'funnel', tone: 'warning' },
    ], Boolean(item));
    const rows = item ? S.data.diagnostics(item.id).map(([code, workers, standardTask, sam, efficiency, adjustedTime, required, estimated, load, restriction]) => ({ code, workers, standardTask, sam, efficiency, adjustedTime, required, estimated, load, restriction })) : [];
    document.getElementById('diagnostic-count').textContent = rows.length + ' operaciones';
    document.getElementById('diagnostic-table').innerHTML = U.table([
      { label: 'Código de operación', render: row => `<span class="code">${row.code}</span>` },
      { label: 'Descripción', className: 'cell-wrap', render: row => U.escape(U.operation(row.code).description) },
      { label: 'Operarios asignados naturalmente', className: 'cell-wrap', render: row => row.workers.map(id => `<button type="button" class="btn btn-link btn-sm d-block p-0 mb-1" data-worker="${id}">${U.escape(U.worker(id).name)}</button>`).join('') },
      { label: 'Tarea estándar', className: 'cell-number', render: row => U.number(row.standardTask) + ' prendas' },
      { label: 'SAM estándar', className: 'cell-number', render: row => U.number(row.sam, 2) + ' min' },
      { label: 'Eficiencia actual', render: row => U.efficiency(row.efficiency) },
      { label: 'Tiempo por unidad ajustado', className: 'cell-number', render: row => U.number(row.adjustedTime, 2) + ' min' },
      { label: 'Meta requerida', className: 'cell-number', render: row => U.number(row.required) + ' prendas' },
      { label: 'Producción estimada', className: 'cell-number', render: row => U.number(row.estimated) + ' prendas' },
      { label: 'Carga de trabajo', className: 'cell-number', render: row => U.number(row.load) + ' min' },
      { label: 'Restricción detectada', render: row => U.badge(row.restriction ? 'Cuello de botella' : 'Sin restricción', row.restriction ? 'warning' : 'success') },
    ], rows, 'Diagnóstico de operaciones del módulo seleccionado');
    document.getElementById('natural-workers').innerHTML = U.table([
      { label: 'Operario', render: person => U.cell(person.name, person.id) },
      { label: 'Actividades naturales', render: person => person.activities.map(activity => `<span class="chip">${U.escape(activity.code)}</span>`).join('') },
      { label: 'Carga total de ejemplo', className: 'cell-number', render: person => U.number(person.load) + ' min' },
      { label: 'Minutos disponibles', className: 'cell-number', render: person => U.number(person.minutes) + ' min' },
      { label: 'Disponibilidad', render: person => U.badge(person.availability, person.tone) },
      { label: 'Detalle', render: person => `<button type="button" class="btn btn-outline-secondary btn-sm" data-worker="${person.id}">Ver actividades</button>` },
    ], item ? item.workers.map(U.worker) : [], 'Carga natural por operario');
  }
  document.querySelector('main').addEventListener('click', event => { const button = event.target.closest('[data-worker]'); if (button) U.workerDetail(button.dataset.worker); });
  U.filters(form, render);
  render();
});
