document.addEventListener('sacop:ready', () => {
  const S = window.SACOP, D = window.SACOP_DEMO, U = S.ui;
  const form = document.getElementById('filters');
  U.options(form.elements.module, D.modules, 'name');
  U.options(form.elements.priority, ['Alta', 'Media', 'Baja'].map(value => ({ id: value, name: value })), 'name');
  const requested = new URLSearchParams(location.search).get('modulo');
  if (D.modules.some(item => item.id === requested)) form.elements.module.value = requested;
  function render() {
    const rows = S.data.list('recommendations').filter(item => (!form.elements.module.value || item.module === form.elements.module.value) && (!form.elements.priority.value || item.priority === form.elements.priority.value) && U.matches(form.elements.query.value, item.operation, item.restriction, item.recommendation, item.cause, U.operation(item.operation).description));
    U.metrics('#recommendation-metrics', [
      { label: 'Recomendaciones mostradas', value: rows.length, icon: 'lightbulb' },
      { label: 'Prioridad alta', value: rows.filter(item => item.priority === 'Alta').length, unit: 'Oportunidades de revisión', icon: 'exclamation-circle', tone: 'danger' },
      { label: 'Módulos representados', value: new Set(rows.map(item => item.module)).size, icon: 'boxes' },
    ], S.demoEnabled);
    document.getElementById('result-count').textContent = rows.length + ' recomendaciones';
    document.getElementById('table-content').innerHTML = U.table([
      { label: 'Módulo', render: item => U.cell(U.module(item.module).short, item.module) },
      { label: 'Operación afectada', className: 'cell-wrap', render: item => U.cell(item.operation, U.operation(item.operation).description) },
      { label: 'Restricción identificada', className: 'cell-wrap', render: item => U.escape(item.restriction) },
      { label: 'Eficiencia actual', render: item => U.percent(item.efficiency) },
      { label: 'Déficit de producción', className: 'cell-number', render: item => U.number(item.deficit) + ' prendas' },
      { label: 'Posible causa', className: 'recommendation-copy', render: item => U.escape(item.cause) },
      { label: 'Recomendación', className: 'recommendation-copy', render: item => U.escape(item.recommendation) },
      { label: 'Prioridad', render: item => U.badge(item.priority, item.tone) },
      { label: 'Detalle', render: item => `<button class="icon-button" type="button" data-recommendation="${item.id}" aria-label="Ver recomendación ${item.id}"><i class="bi bi-eye" aria-hidden="true"></i></button>` },
    ], rows, 'Recomendaciones por operación y módulo');
  }
  document.getElementById('table-content').addEventListener('click', event => {
    const button = event.target.closest('[data-recommendation]');
    if (!button) return;
    const item = D.recommendations.find(record => record.id === button.dataset.recommendation);
    U.modal('Recomendación ' + item.id, U.details([['Módulo', U.module(item.module).name], ['Operación', item.operation + ' · ' + U.operation(item.operation).description], ['Prioridad', item.priority], ['Eficiencia actual', U.percent(item.efficiency)], ['Déficit de ejemplo', U.number(item.deficit) + ' prendas'], ['Restricción', item.restriction]]) + `<h3 class="section-title">Posible causa</h3><p class="small-copy muted">${U.escape(item.cause)}</p><h3 class="section-title">Oportunidad de mejora</h3><p class="small-copy muted">${U.escape(item.recommendation)}</p><div class="view-note mb-0"><i class="bi bi-info-circle" aria-hidden="true"></i><p>Recomendación de ejemplo para revisión humana. No modifica asignaciones.</p></div>`, `<button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Cerrar detalle</button><a class="btn btn-primary" href="/pages/diagnostico.html?modulo=${item.module}"><i class="bi bi-activity" aria-hidden="true"></i>Ver diagnóstico</a>`);
  });
  U.filters(form, render);
  render();
});
