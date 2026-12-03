document.addEventListener('sacop:ready', () => {
  const S = window.SACOP;
  const D = window.SACOP_DEMO;
  const U = S.ui;
  const page = document.body.dataset.page;
  const form = document.getElementById('filters');
  const field = name => form.elements.namedItem(name)?.value || '';
  if (form.elements.namedItem('style')) U.options(form.elements.namedItem('style'), D.styles, item => item.id + ' · ' + item.name);
  if (form.elements.namedItem('module')) U.options(form.elements.namedItem('module'), D.modules, 'name');
  if (form.elements.namedItem('status')) {
    const values = page === 'operarios' ? ['Disponible', 'Permiso parcial'] : ['En proceso', 'En riesgo', 'Pendiente', 'Completada'];
    U.options(form.elements.namedItem('status'), values.map(value => ({ id: value, name: value })), 'name');
  }
  function count(value, noun) { document.getElementById('result-count').textContent = value + ' ' + noun; }
  function showTable(columns, rows, caption) { document.getElementById('table-content').innerHTML = U.table(columns, rows, caption); }
  function catalogMetrics(items) { U.metrics('#catalog-metrics', items, S.demoEnabled); }
  const detailButton = (attribute, id, label) => `<button type="button" class="icon-button" ${attribute}="${U.escape(id)}" aria-label="${U.escape(label)}" title="${U.escape(label)}"><i class="bi bi-eye" aria-hidden="true"></i></button>`;
  const moduleCell = id => U.cell(U.module(id).short, id);
  const styleCell = id => U.cell(id, U.style(id).name);

  function renderOperations() {
    const rows = S.data.list('operations').filter(item => (!field('style') || item.style === field('style')) && U.matches(field('query'), item.style, U.style(item.style).name, item.code, item.description));
    count(rows.length, 'operaciones');
    catalogMetrics([{ label: 'Estilos mostrados', value: new Set(rows.map(item => item.style)).size, icon: 'tag' }, { label: 'Operaciones de referencia', value: rows.length, icon: 'list-task' }, { label: 'Fuente de información', value: 'Ejemplo', unit: 'Datos visuales precargados', icon: 'database' }]);
    showTable([
      { label: 'Secuencia', render: item => `<span class="code">${U.number(item.sequence, 0)}</span>` },
      { label: 'Estilo', render: item => styleCell(item.style) },
      { label: 'Operación', render: item => U.cell(item.code, item.description) },
      { label: 'Tarea diaria estándar', className: 'cell-number', render: item => U.number(item.standardTask) + ' prendas' },
      { label: 'Minutos de referencia', className: 'cell-number', render: item => U.number(item.referenceMinutes) + ' min' },
      { label: 'SAM estándar', className: 'cell-number', render: item => U.number(item.sam, 2) + ' min/prenda' },
      { label: 'Detalle', render: item => detailButton('data-operation', item.style + ':' + item.code, 'Ver operación ' + item.code + ' del estilo ' + item.style) },
    ], rows, 'Desglose de operaciones por estilo');
  }

  function renderWorkers() {
    const rows = S.data.list('workers').filter(item => (!field('module') || item.module === field('module')) && (!field('status') || item.availability === field('status')) && U.matches(field('query'), item.id, item.name, item.deficiency, item.activities.map(activity => activity.description + ' ' + activity.code).join(' ')));
    count(rows.length, 'operarios');
    catalogMetrics([{ label: 'Operarios mostrados', value: rows.length, icon: 'people' }, { label: 'Actividades naturales registradas', value: rows.flatMap(item => item.activities).length, unit: 'Sin límite de actividades por persona', icon: 'diagram-3' }, { label: 'Módulos representados', value: new Set(rows.map(item => item.module)).size, icon: 'boxes' }]);
    showTable([
      { label: 'Empleado', render: item => `<div class="employee-name"><span class="employee-avatar" aria-hidden="true">${U.escape(item.name.split(' ').map(name => name[0]).slice(0, 2).join(''))}</span><span>${U.cell(item.name, item.id)}</span></div>` },
      { label: 'Módulo', render: item => moduleCell(item.module) },
      { label: 'Actividades naturales', className: 'cell-wrap', render: item => item.activities.slice(0, 2).map(activity => `<span class="chip">${U.escape(activity.code)}</span>`).join('') + `<button type="button" class="btn btn-link btn-sm p-0 d-block mt-1" data-worker="${item.id}">Ver las ${item.activities.length} actividades</button>` },
      { label: 'Eficiencia por operación', render: item => item.activities.slice(0, 2).map(activity => `<div class="small-copy text-nowrap">${U.escape(activity.code)} <strong>${U.percent(activity.efficiency)}</strong></div>`).join('') + '<span class="cell-sub">Todas en el detalle</span>' },
      { label: 'Deficiencias identificadas', className: 'cell-wrap', render: item => U.escape(item.deficiency) },
      { label: 'Habilidades adicionales', className: 'cell-wrap', render: item => item.skills.map(skill => `<span class="chip">${U.escape(skill)}</span>`).join('') },
      { label: 'Disponibilidad', render: item => U.badge(item.availability, item.tone) },
      { label: 'Detalle', render: item => detailButton('data-worker', item.id, 'Ver detalle de ' + item.name) },
    ], rows, 'Operarios y habilidades');
  }

  function renderModules() {
    const rows = S.data.list('modules').filter(item => (!field('style') || item.style === field('style')) && U.matches(field('query'), item.id, item.name));
    count(rows.length, 'módulos');
    catalogMetrics([{ label: 'Módulos mostrados', value: rows.length, icon: 'boxes' }, { label: 'Personal de referencia', value: rows.flatMap(item => item.workers).length, unit: 'Operarios en los módulos mostrados', icon: 'people' }, { label: 'Estilos asignados', value: new Set(rows.map(item => item.style)).size, icon: 'tag' }]);
    document.getElementById('module-cards').innerHTML = rows.length ? rows.map(item => `<article class="panel"><div class="panel-header"><div class="module-card-header"><span class="module-card-icon"><i class="bi bi-boxes" aria-hidden="true"></i></span><div><h2 class="panel-title">${U.escape(item.name)}</h2><p class="panel-subtitle">${U.escape(item.id)} · ${U.escape(item.style)}</p></div></div>${U.badge(item.status, item.tone)}</div><div class="panel-body"><span class="form-label d-block mb-1">Estilo asignado</span><strong class="small-copy">${U.escape(U.style(item.style).name)}</strong><dl class="module-card-data"><div><dt>Operarios</dt><dd>${item.workers.length}</dd></div><div><dt>Tarea establecida</dt><dd>${U.number(item.task)} <span class="cell-sub">prendas/día</span></dd></div><div><dt>Minutos disponibles</dt><dd>${U.number(item.minutes)} <span class="cell-sub">min · módulo</span></dd></div></dl><span class="form-label d-block">Operaciones asignadas</span>${item.operations.map(code => `<span class="chip">${U.escape(code)}</span>`).join('')}<div class="module-card-footer"><button type="button" class="btn btn-outline-secondary btn-sm" data-module="${item.id}"><i class="bi bi-people" aria-hidden="true"></i>Ver personal y detalle</button><a class="btn btn-link btn-sm p-0" href="/pages/diagnostico.html?modulo=${item.id}">Ver diagnóstico</a></div></div></article>`).join('') : U.empty();
  }

  function renderOrders() {
    const rows = S.data.list('orders').filter(item => (!field('module') || item.module === field('module')) && (!field('style') || item.style === field('style')) && (!field('status') || item.status === field('status')) && U.matches(field('query'), item.po, item.style, U.style(item.style).name));
    count(rows.length, 'órdenes');
    showTable([
      { label: 'Número de PO', render: item => `<span class="cell-main code">${U.escape(item.po)}</span>` },
      { label: 'Estilo', render: item => styleCell(item.style) },
      { label: 'Cantidad de prendas', className: 'cell-number', render: item => U.number(item.quantity) },
      { label: 'Fecha de inicio', className: 'cell-number', render: item => U.date(item.start) },
      { label: 'Fecha de compromiso', className: 'cell-number', render: item => U.date(item.due) },
      { label: 'Módulo asignado', render: item => moduleCell(item.module) },
      { label: 'Tarea diaria establecida', className: 'cell-number', render: item => U.cell(U.number(item.task) + ' prendas', 'Definida para esta PO') },
      { label: 'Estado', render: item => U.badge(item.status, item.tone) },
    ], rows, 'Órdenes de producción');
  }

  function renderSchedules() {
    const rows = S.data.list('schedules').filter(item => (!field('module') || item.module === field('module')) && (!field('date') || item.date === field('date')));
    count(rows.length, 'módulos');
    showTable([
      { label: 'Módulo', render: item => moduleCell(item.module) },
      { label: 'Fecha', className: 'cell-number', render: item => U.date(item.date) },
      { label: 'Entrada', render: item => item.entry },
      { label: 'Salida', render: item => item.exit },
      { label: 'Tiempo de comida', className: 'cell-number', render: item => item.meal + ' min' },
      { label: 'Minutos disponibles', className: 'cell-number', render: item => U.cell(U.number(item.minutes) + ' min', 'Total del módulo') },
      { label: 'Ausencias', render: item => U.badge(item.absences, item.tone) },
      { label: 'Personal', render: item => detailButton('data-module', item.module, 'Ver disponibilidad del personal del ' + U.module(item.module).short) },
    ], rows, 'Horarios y disponibilidad productiva');
  }

  document.querySelector('main').addEventListener('click', event => {
    const personButton = event.target.closest('[data-worker]');
    const moduleButton = event.target.closest('[data-module]');
    const operationButton = event.target.closest('[data-operation]');
    if (personButton) U.workerDetail(personButton.dataset.worker);
    if (moduleButton) U.moduleDetail(moduleButton.dataset.module);
    if (operationButton) {
      const [styleId, code] = operationButton.dataset.operation.split(':');
      const item = D.operations.find(operation => operation.style === styleId && operation.code === code);
      U.modal(item.description, U.details([['Código de estilo', item.style], ['Nombre del estilo', U.style(item.style).name], ['Código de operación', item.code], ['Secuencia', item.sequence], ['Tarea diaria estándar', U.number(item.standardTask) + ' prendas'], ['Minutos de referencia', U.number(item.referenceMinutes) + ' min'], ['SAM estándar', U.number(item.sam, 2) + ' min/prenda']]) + '<p class="small-copy muted mb-0">Valores de referencia de demostración.</p>');
    }
  });
  const render = { operaciones: renderOperations, operarios: renderWorkers, modulos: renderModules, ordenes: renderOrders, horarios: renderSchedules }[page];
  U.filters(form, render);
  render();
});
