window.SACOP = window.SACOP || {};

(() => {
  const S = window.SACOP;
  const D = window.SACOP_DEMO;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const number = (value, decimals = 0) => value == null ? '—' : new Intl.NumberFormat('es-MX', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value);
  const percent = value => value == null ? '—' : new Intl.NumberFormat('es-MX', { maximumFractionDigits: 1 }).format(value) + '%';
  const cell = (main, sub = '') => `<span class="cell-main">${escape(main)}</span>${sub ? `<span class="cell-sub">${escape(sub)}</span>` : ''}`;
  const badge = (label, tone = 'neutral') => `<span class="soft-badge tone-${escape(tone)}">${escape(label)}</span>`;
  const empty = (title = 'No hay registros para esta vista', description = 'Activa los ejemplos o ajusta los filtros para explorar la interfaz.') => `<div class="empty-state"><i class="bi bi-inbox" aria-hidden="true"></i><strong>${escape(title)}</strong><p>${escape(description)}</p></div>`;
  const style = id => D.styles.find(item => item.id === id);
  const module = id => D.modules.find(item => item.id === id);
  const worker = id => D.workers.find(item => item.id === id);
  const operation = code => D.operations.find(item => item.code === code);
  const date = value => value ? new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(value + 'T12:00:00Z')) : '—';
  const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const matches = (query, ...values) => !query || normalize(values.join(' ')).includes(normalize(query.trim()));
  const efficiency = (value, tone = 'blue') => `<div class="efficiency"><div class="efficiency-label"><span>${percent(value)}</span></div><div class="efficiency-track" aria-hidden="true"><span class="${escape(tone)}" style="width:${Math.max(0, Math.min(100, Number(value) || 0))}%"></span></div></div>`;

  function table(columns, rows, caption, emptyText) {
    if (!rows.length) return empty(emptyText);
    return `<div class="table-responsive" tabindex="0" role="region" aria-label="${escape(caption)}"><table class="table sacop-table"><caption class="visually-hidden">${escape(caption)} · datos de demostración</caption><thead><tr>${columns.map(column => `<th scope="col"${column.className ? ` class="${escape(column.className)}"` : ''}>${escape(column.label)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${columns.map(column => `<td${column.className ? ` class="${escape(column.className)}"` : ''}>${column.render ? column.render(row) : escape(row[column.key])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  function metrics(target, items, available = true) {
    const element = typeof target === 'string' ? document.querySelector(target) : target;
    element.innerHTML = items.map(item => `<article class="metric-card" data-tone="${item.tone || 'blue'}"><div class="metric-heading"><span class="metric-label">${escape(item.label)}</span><i class="bi bi-${escape(item.icon || 'bar-chart')} metric-icon" aria-hidden="true"></i></div><div class="metric-value">${available ? escape(item.value) : '—'}</div><div class="metric-foot">${escape(item.unit || 'Ejemplo visual')}</div></article>`).join('');
  }

  function options(select, items, label, value = 'id') {
    const first = select.options[0]?.outerHTML || '<option value="">Todos</option>';
    select.innerHTML = first + items.map(item => `<option value="${escape(item[value])}">${escape(typeof label === 'function' ? label(item) : item[label])}</option>`).join('');
  }

  function filters(form, render) {
    form.addEventListener('input', render);
    form.addEventListener('change', render);
    form.addEventListener('submit', event => { event.preventDefault(); render(); });
    form.querySelector('[data-reset]')?.addEventListener('click', () => { form.reset(); render(); });
    document.addEventListener('sacop:demochange', render);
  }

  function modal(title, body, footer = '', wide = false) {
    const element = document.getElementById('detail-modal');
    element.querySelector('.modal-dialog').classList.toggle('modal-xl', wide);
    document.getElementById('detail-modal-title').textContent = title;
    document.getElementById('detail-modal-body').innerHTML = body;
    document.getElementById('detail-modal-footer').innerHTML = footer || '<button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Cerrar detalle</button>';
    window.bootstrap.Modal.getOrCreateInstance(element).show();
  }

  function toast(message) {
    document.getElementById('toast-message').textContent = message;
    window.bootstrap.Toast.getOrCreateInstance(document.getElementById('app-toast')).show();
  }

  function confirm(title, message, onConfirm) {
    modal(title, `<p class="small-copy mb-0">${escape(message)}</p>`, '<button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Conservar selección</button><button type="button" class="btn btn-primary" id="confirm-action">Quitar selección</button>');
    document.getElementById('confirm-action').addEventListener('click', () => {
      onConfirm();
      window.bootstrap.Modal.getInstance(document.getElementById('detail-modal')).hide();
    }, { once: true });
  }

  function details(items) {
    return `<dl class="detail-grid">${items.map(([label, value]) => `<div class="detail-item"><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl>`;
  }

  function workerDetail(id) {
    const person = worker(id);
    if (!person) return;
    const columns = [
      { label: 'Operación', render: item => cell(item.code, item.description) },
      { label: 'Eficiencia por operación', render: item => efficiency(item.efficiency) },
      { label: 'Carga de trabajo', render: item => number(item.load) + ' min' },
    ];
    modal(person.name, details([['Número de empleado', person.id], ['Módulo', module(person.module).name], ['Disponibilidad', person.availability], ['Carga total de ejemplo', number(person.load) + ' min'], ['Minutos disponibles', number(person.minutes) + ' min'], ['Actividades naturales', person.activities.length + ' operaciones']]) + '<h3 class="section-title">Todas las actividades naturales</h3>' + table(columns, person.activities, 'Actividades naturales y eficiencia de ' + person.name) + `<div class="section-gap"><h3 class="section-title">Deficiencias identificadas</h3><p class="small-copy muted">${escape(person.deficiency)}</p><h3 class="section-title">Habilidades adicionales</h3>${person.skills.map(skill => `<span class="chip">${escape(skill)}</span>`).join('')}</div>`, '', true);
  }

  function moduleDetail(id) {
    const item = module(id);
    if (!item) return;
    const people = item.workers.map(worker);
    modal(item.name, details([['Código', item.id], ['Estilo asignado', style(item.style).name], ['Personal', people.length + ' operarios'], ['Tarea establecida', number(item.task) + ' prendas'], ['Minutos disponibles', number(item.minutes) + ' min'], ['Operaciones asignadas', item.operations.join(', ')]]) + '<h3 class="section-title">Personal y actividades naturales</h3>' + table([
      { label: 'Operario', render: person => cell(person.name, person.id) },
      { label: 'Actividades naturales y eficiencias', render: person => person.activities.map(activity => `<div class="small-copy">${escape(activity.code)} · ${escape(activity.description)} <strong>${percent(activity.efficiency)}</strong></div>`).join('') },
      { label: 'Minutos disponibles', render: person => number(person.minutes) + ' min' },
      { label: 'Estado', render: person => badge(person.availability, person.tone) },
    ], people, 'Personal del ' + item.name), '', true);
  }

  S.ui = { escape, number, percent, cell, badge, empty, style, module, worker, operation, date, matches, efficiency, table, metrics, options, filters, modal, toast, confirm, details, workerDetail, moduleDetail };
})();
