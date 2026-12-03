document.addEventListener('sacop:ready', () => {
  const S = window.SACOP;
  const D = window.SACOP_DEMO;
  const U = S.ui;
  const form = document.getElementById('filters');
  U.options(form.elements.module, D.modules, 'name');
  U.options(form.elements.style, D.styles, item => item.id + ' · ' + item.name);
  const charts = new Map();
  window.Chart.defaults.font.family = "'Segoe UI', Arial, sans-serif";
  window.Chart.defaults.font.size = 12;
  window.Chart.defaults.color = '#7c8ca2';
  const colors = { success: '#5a9f7a', warning: '#d1a252', danger: '#cb6a72' };
  const baseOptions = () => ({ responsive: true, maintainAspectRatio: false, animation: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? false : { duration: 300 }, plugins: { legend: { display: false }, tooltip: { backgroundColor: '#20334f', padding: 12, bodyFont: { size: 13 } } }, scales: { x: { border: { display: false }, grid: { display: false }, ticks: { font: { size: 12 } } }, y: { beginAtZero: true, border: { display: false }, grid: { color: '#edf1f7' }, ticks: { padding: 8, font: { size: 12 } } } } });

  function draw(id, type, data, options, available) {
    charts.get(id)?.destroy();
    charts.delete(id);
    const canvas = document.getElementById(id);
    const placeholder = canvas.parentElement.querySelector('.chart-placeholder');
    placeholder.hidden = available;
    canvas.hidden = !available;
    if (!available) { placeholder.innerHTML = U.empty('Sin datos para graficar', 'Activa los ejemplos o ajusta la selección.'); return; }
    charts.set(id, new window.Chart(canvas, { type, data, options }));
  }

  function render() {
    const moduleId = form.elements.module.value;
    const styleId = form.elements.style.value;
    const date = form.elements.date.value;
    const rows = S.data.list('modules').filter(item => (!moduleId || item.id === moduleId) && (!styleId || item.style === styleId) && (!date || date === D.date));
    const summary = rows.length ? S.data.summary(rows.length === 1 ? rows[0].id : styleId || 'all') : null;
    U.metrics('#dashboard-metrics', [
      { label: 'Tarea establecida', value: U.number(summary?.task), unit: 'Prendas por día', icon: 'clipboard2-check' },
      { label: 'Producción estimada', value: U.number(summary?.estimated), unit: 'Según eficiencias de ejemplo', icon: 'bar-chart-line' },
      { label: 'Cumplimiento de tarea', value: U.percent(summary?.compliance), unit: 'Respecto a la tarea', icon: 'bullseye' },
      { label: 'Eficiencia global', value: U.percent(summary?.efficiency), unit: 'Módulos seleccionados', icon: 'speedometer2' },
      { label: 'Déficit de producción', value: U.number(summary?.deficit), unit: 'Prendas de diferencia', icon: 'exclamation-circle', tone: 'danger' },
      { label: 'Cuellos de botella', value: U.number(summary?.restrictions), unit: 'Restricciones naturales', icon: 'funnel', tone: 'warning' },
    ], Boolean(summary));
    const labels = rows.map(item => item.short);
    draw('production-chart', 'bar', { labels, datasets: [
      { label: 'Tarea establecida', data: rows.map(item => item.task), backgroundColor: '#c7d8f8', borderRadius: 4, maxBarThickness: 27 },
      { label: 'Producción estimada', data: rows.map(item => item.estimated), backgroundColor: '#3772df', borderRadius: 4, maxBarThickness: 27 },
    ] }, baseOptions(), rows.length > 0);

    draw('compliance-chart', 'doughnut', { labels: ['Cumplimiento', 'Por completar'], datasets: [{ data: summary?.ring || [], backgroundColor: ['#3772df', '#edf1f8'], borderWidth: 0, hoverOffset: 3 }] }, { responsive: true, maintainAspectRatio: false, cutout: '80%', animation: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: context => context.label + ': ' + U.percent(context.raw) } } } }, Boolean(summary));
    document.getElementById('compliance-value').textContent = U.percent(summary?.compliance);
    document.querySelector('.donut-center').hidden = !summary;
    document.getElementById('compliance-estimated').textContent = U.number(summary?.estimated) + (summary ? ' prendas' : '');
    document.getElementById('compliance-target').textContent = U.number(summary?.task) + (summary ? ' prendas' : '');

    const efficiencyOptions = baseOptions();
    efficiencyOptions.indexAxis = 'y';
    efficiencyOptions.scales.x = { beginAtZero: true, max: 100, border: { display: false }, grid: { color: '#edf1f7' }, ticks: { callback: value => value + '%' } };
    efficiencyOptions.scales.y = { border: { display: false }, grid: { display: false } };
    draw('efficiency-chart', 'bar', { labels, datasets: [{ label: 'Eficiencia global (%)', data: rows.map(item => item.efficiency), backgroundColor: rows.map(item => colors[item.tone]), borderRadius: 4, maxBarThickness: 22 }] }, efficiencyOptions, rows.length > 0);
    const restrictionOptions = baseOptions();
    restrictionOptions.scales.y.ticks.precision = 0;
    draw('restrictions-chart', 'bar', { labels, datasets: [{ label: 'Restricciones', data: rows.map(item => item.restrictions), backgroundColor: rows.map(item => item.restrictions ? colors[item.tone] : '#d8e1ed'), borderRadius: 4, maxBarThickness: 36 }] }, restrictionOptions, rows.length > 0);

    document.getElementById('module-count').textContent = rows.length + ' módulos';
    document.getElementById('module-summary').innerHTML = U.table([
      { label: 'Módulo / estilo', render: item => `<div class="d-flex align-items-center"><span class="module-symbol" aria-hidden="true"><i class="bi bi-boxes"></i></span><span>${U.cell(item.short, item.id + ' · ' + item.style)}</span></div>` },
      { label: 'Tarea', className: 'cell-number', render: item => U.number(item.task) },
      { label: 'Producción estimada', className: 'cell-number', render: item => U.number(item.estimated) },
      { label: 'Cumplimiento', render: item => U.efficiency(item.compliance, item.tone) },
      { label: 'Eficiencia', render: item => U.percent(item.efficiency) },
      { label: 'Déficit', className: 'cell-number', render: item => U.number(item.deficit) },
      { label: 'Restricciones', render: item => U.number(item.restrictions) },
      { label: 'Estado', render: item => U.badge(item.status, item.tone) },
      { label: 'Detalle', render: item => `<a class="icon-button" href="/pages/diagnostico.html?modulo=${item.id}" aria-label="Ver diagnóstico del ${U.escape(item.short)}"><i class="bi bi-eye" aria-hidden="true"></i></a>` },
    ], rows, 'Indicadores por módulo: tarea, producción, eficiencia, cumplimiento y restricciones');
  }
  U.filters(form, render);
  render();
});
