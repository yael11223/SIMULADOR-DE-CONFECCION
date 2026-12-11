window.SACOP = (() => {
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Rounding happens only here, for display; large decimal strings never
  // pass through Number and therefore retain their significant digits.
  const number = (value, digits = 4) => {
    if (value == null) return '—';
    const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(value));
    if (!match) return '—';
    const decimal = (match[3] || '').padEnd(digits + 1, '0');
    let scaled = BigInt(match[2] + decimal.slice(0, digits));
    if (decimal[digits] >= '5') scaled++;
    const scale = 10n ** BigInt(digits), whole = scaled / scale;
    const fraction = digits ? String(scaled % scale).padStart(digits, '0').replace(/0+$/, '') : '';
    return (match[1] && scaled ? '-' : '') + new Intl.NumberFormat('es-MX').format(whole) + (fraction ? '.' + fraction : '');
  };
  const percent = value => value == null ? '—' : number(value) + ' %';
  function timeBalance(summary) {
    const pending = { label: 'Tiempo por asignar', value: 'Por definir', overloaded: false };
    const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(summary?.remainingMinutes ?? ''));
    if (!match) return pending;
    try {
      const exact = summary.exact?.remainingMinutes, decimals = match[3] || '';
      const numerator = BigInt(exact?.numerator ?? (match[1] + match[2] + decimals));
      const denominator = exact ? BigInt(exact.denominator) : 10n ** BigInt(decimals.length);
      if (denominator <= 0n) return pending;
      const overloaded = numerator < 0n, magnitude = overloaded ? -numerator : numerator;
      // Convert the exact minute balance, rounding only the displayed seconds.
      const seconds = (magnitude * 120n + denominator) / (2n * denominator);
      return { label: overloaded ? 'Tiempo excedido' : 'Tiempo por asignar', value: number(String(seconds / 60n), 0) + ' min ' + String(seconds % 60n).padStart(2, '0') + ' s', overloaded };
    } catch { return pending; }
  }
  function taskTime(worker) {
    const result = timeBalance(worker.summary);
    if (worker.improvement?.completion?.status === 'DEFICIENCIA_TAREA') result.label = 'Tiempo faltante';
    return result;
  }
  function workerBadge(worker) {
    const status = worker.improvement?.completion?.status;
    return badge(['DEFICIENCIA_TAREA', 'SOBRECARGA_TRABAJO'].includes(status) ? status : worker.state);
  }
  function taskNotice(worker, { detail = false, axis = null } = {}) {
    const task = worker.improvement?.completion;
    if (!['DEFICIENCIA_TAREA', 'SOBRECARGA_TRABAJO'].includes(task?.status)) return '';
    const deficiency = task.status === 'DEFICIENCIA_TAREA', label = deficiency ? 'Deficiencia para completar la tarea' : 'Sobrecarga de trabajo';
    const efficiency = deficiency ? '<p class="task-shortfall-summary">La tarea no se completa en esta jornada con la eficiencia actual.</p><div class="task-efficiency-values"><span class="task-current-efficiency">Eficiencia actual estimada: <strong>' + number(task.metrics.currentEfficiencyPct, 2) + ' %</strong></span><span class="task-required-efficiency">Eficiencia requerida: <strong>' + number(task.metrics.requiredEfficiencyPct, 2) + ' %</strong></span></div><p class="task-efficiency-gap">Incremento de eficiencia requerido: <strong>' + number(task.metrics.efficiencyGapPoints, 2) + ' puntos porcentuales</strong>.</p>' : '<p class="task-shortfall-summary">La carga asignada supera la jornada en <strong>' + number(task.metrics.missingPct, 2) + ' %</strong>.</p>';
    return '<div class="task-shortfall ' + (deficiency ? 'is-deficiency' : 'is-overload') + '" role="note" aria-label="' + label + '"><strong class="task-shortfall-title">' + label + '</strong>' + efficiency + '<p class="task-shortfall-time">Tiempo adicional requerido: <strong>' + escape(taskTime(worker).value) + '</strong>.</p>' + (deficiency && task.exceedsStandard ? '<p class="task-shortfall-note">La eficiencia requerida supera la referencia del 100 %. Es necesario revisar la distribución de la carga asignada.</p>' : '') + (axis != null ? '<p class="task-shortfall-axis">Barra escalada a ' + number(axis, 2) + ' %.</p>' : '') + (detail ? '<p class="task-shortfall-note">' + escape(task.note) + '</p>' : '') + '</div>';
  }
  function operationCount(line) {
    const count = line.operations?.length || 0;
    return number(count, 0) + (count === 1 ? ' operación' : ' operaciones');
  }
  function improvementBar(worker, { detail = false } = {}) {
    const value = worker.improvement;
    if (!value) return '';
    const m = value.metrics, ready = ['ESTIMADA', 'SIN_ASIGNACIONES'].includes(value.status) && m.unassignedPct != null;
    const state = { DATOS_PENDIENTES: 'Por definir', SIN_ASIGNACIONES: 'Sin operaciones asignadas', AUSENTE: 'Ausente', SIN_DISPONIBILIDAD: 'Sin jornada disponible', SIN_CAPACIDAD: 'Sin capacidad' };
    const pct = amount => number(amount, 2) + ' %', width = amount => Math.max(0, Math.min(100, Number(amount) || 0));
    const breakdown = 'Deficiencia por eficiencia: ' + pct(m.efficiencyImprovementPct) + ' + tiempo por asignar: ' + pct(m.unassignedPct);
    const label = ready ? 'Trabajo al estándar: ' + pct(m.realPct) + '. Área de mejora: ' + pct(m.improvementPct) + '. Incluye la deficiencia por eficiencia y el tiempo por asignar. Referencia: toda la jornada es el 100 %.' : state[value.status] || 'Por definir';
    const lines = worker.capacity?.lines || [], lineParts = lines.map((line, index) => '<span class="improvement-line capacity-line-' + index % 2 + '" data-improvement-line="' + escape(line.moduleId) + '" style="width:' + width(line.metrics.standardBarPct) + '%">' + (line.operations || []).filter(op => Number(op.metrics.standardLineSharePct) > 0).map((op, position) => {
      const tag = detail ? 'span' : 'button', text = 'Op. ' + op.position + ' · ' + lineName(line.name) + ' · Orden #' + op.orderId + ' · ' + op.name + ' · Trabajo al estándar: ' + pct(op.metrics.standardDayPct) + ' de la jornada';
      return '<' + tag + ' class="improvement-operation capacity-line-' + index % 2 + ' capacity-tone-' + position % 3 + '" style="width:' + width(op.metrics.standardLineSharePct) + '%" data-improvement-operation="' + escape(op.key) + '" title="' + escape(text) + '"' + (detail ? '' : ' type="button" data-worker-chart="' + escape(worker.id) + '" aria-label="' + escape(text) + '. Ver actividades del operario"') + '>' + pct(op.metrics.standardDayPct) + '</' + tag + '>';
    }).join('') + '</span>').join('');
    const lineLegend = detail ? '<div class="improvement-lines">' + lines.map((line, index) => '<span><i class="improvement-line-key capacity-line-' + index % 2 + '" aria-hidden="true"></i>' + escape(lineName(line.name)) + ' <strong>' + pct(line.metrics.standardPct) + '</strong><span class="capacity-operation-count">· ' + operationCount(line) + '</span></span>').join('') + '</div>' : '';
    const operationLabels = lines.flatMap((line, index) => (line.operations || []).filter(op => Number(op.metrics.standardLineSharePct) > 0).map((op, position) => {
      const tag = detail ? 'span' : 'button', color = '--worker-line-' + index % 2 + (position % 3 ? '-tone-' + position % 3 : ''), improvement = op.metrics.improvementDayPct == null ? 'Por definir' : pct(op.metrics.improvementDayPct), text = lineName(line.name) + ' · Orden #' + op.orderId + ' · ' + op.name + ' · Trabajo al estándar: ' + pct(op.metrics.standardDayPct) + ' · Área de mejora: ' + improvement + ' de la jornada';
      return '<' + tag + ' class="operation-percent-label" data-operation-percent="' + escape(op.key) + '" title="' + escape(text) + '"' + (detail ? '' : ' type="button" data-worker-chart="' + escape(worker.id) + '" aria-label="' + escape(text) + '. Ver actividades del operario"') + '><span class="operation-percent-main"><i class="operation-percent-key" style="background:var(' + color + ')" aria-hidden="true"></i>Op. ' + escape(op.position) + ' <strong>' + pct(op.metrics.standardDayPct) + '</strong></span><span class="operation-improvement-value" data-operation-improvement="' + escape(op.key) + '">Área de mejora <strong>' + improvement + '</strong></span></' + tag + '>';
    })).join('');
    const operationLegend = operationLabels ? '<div class="improvement-operations" role="group" aria-label="Porcentaje de la jornada por operación"><span class="improvement-operations-caption">Por operación · % de jornada</span><div class="operation-percent-list">' + operationLabels + '</div></div>' : '';
    return '<section class="worker-improvement" data-improvement-state="' + escape(value.status) + '" aria-label="Área de mejora de ' + escape(worker.fullName) + '" title="' + escape(value.note) + '"><div class="improvement-heading"><strong>Área de mejora</strong><span>Jornada · 100 %</span></div><div class="improvement-meter" role="' + (detail ? 'img' : 'group') + '" aria-label="' + escape(label) + '">' + (ready ? '<span class="improvement-real" style="width:' + width(m.realBarPct) + '%">' + lineParts + '</span><span class="improvement-deficiency improvement-opportunity" style="width:' + width(m.improvementPct) + '%" title="' + escape(breakdown + ' = Área de mejora: ' + pct(m.improvementPct)) + '"></span>' : '') + '</div>' + (ready ? lineLegend + operationLegend + '<div class="improvement-legend"><span>Trabajo al estándar <strong>' + pct(m.realPct) + '</strong></span></div><div class="improvement-total" title="' + escape(breakdown) + '"><span><i class="improvement-key improvement-opportunity" aria-hidden="true"></i>Área de mejora</span><strong>' + pct(m.improvementPct) + '</strong></div>' + (detail ? '<p class="improvement-breakdown improvement-note">' + escape(breakdown) + '</p>' : '') + (detail && Number(m.excessPct) > 0 ? '<p class="improvement-note">Las eficiencias mayores al 100 % se conservan en las operaciones. En esta barra su aporte se limita al tiempo asignado de cada operación.</p>' : '') : '<p class="improvement-pending">' + escape(label) + '</p>') + (detail ? '<p class="improvement-note">' + escape(value.note) + '</p>' : '') + '</section>';
  }
  const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  // Saved analyses retain their original data and technical keys. Translate
  // only their generated labels at display time, without changing calculations.
  const lineName = value => String(value ?? '').replace(/\bM[oó]dulo (\d+)\b/g, 'Línea $1').replace(/\bMódulo no disponible\b/g, 'Línea no disponible').replace(/\bSin módulo\b/g, 'Sin línea');
  const moduleScope = value => value === 'Áreas independientes' ? 'Todos los módulos' : String(value ?? '');
  const analysisMessage = value => String(value ?? '')
    .replace('Define el área y módulo de ', 'Define el módulo y la línea de ')
    .replace('La asignación natural o su módulo de ejecución no son válidos.', 'La asignación natural o su línea de ejecución no son válidas.')
    .replace('para esta jornada y módulo.', 'para esta jornada y línea.')
    .replace('y del módulo indicado.', 'y de la línea indicada.');
  const labels = { COMPLETO: 'Completo', PARCIAL: 'Datos pendientes', CAPACIDAD_DISPONIBLE: 'Capacidad disponible', JORNADA_COMPLETA: 'Jornada completamente requerida', SOBRECARGA: 'Sobrecarga', DEFICIENCIA_TAREA: 'Deficiencia para completar la tarea', SOBRECARGA_TRABAJO: 'Sobrecarga de trabajo', DATOS_INCOMPLETOS: 'Datos incompletos', SIN_CAPACIDAD: 'Sin capacidad para una actividad asignada', CUBIERTA: 'Cubierta', SIN_COBERTURA: 'Sin operario natural', DISTRIBUCION_PENDIENTE: 'Distribución pendiente', PENDIENTE_CALCULO: 'Pendiente de calcular' };
  const badge = state => `<span class="badge ${['SOBRECARGA', 'SOBRECARGA_TRABAJO', 'SIN_CAPACIDAD', 'SIN_COBERTURA'].includes(state) ? 'text-bg-danger' : ['PARCIAL', 'DEFICIENCIA_TAREA', 'DATOS_INCOMPLETOS', 'DISTRIBUCION_PENDIENTE'].includes(state) ? 'text-bg-warning' : ['COMPLETO', 'CUBIERTA', 'CAPACIDAD_DISPONIBLE'].includes(state) ? 'text-bg-success' : 'text-bg-secondary'}">${escape(labels[state] || state)}</span>`;
  const empty = (title, detail = '') => `<div class="empty-state"><strong>${escape(title)}</strong>${escape(detail)}</div>`;
  function table(columns, rows, caption, className = '') {
    if (!rows.length) return empty('Sin registros para esta consulta.');
    return `<div class="table-responsive" tabindex="0" role="region" aria-label="${escape(caption)}"><table class="table ${className}"><caption class="visually-hidden">${escape(caption)}</caption><thead><tr>${columns.map(c => `<th scope="col" class="${c.number ? 'number' : ''}">${escape(c.label)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${columns.map(c => `<td class="${c.number ? 'number' : ''}">${c.render(row)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  function message(text, danger = true) {
    const box = document.getElementById('feedback'); box.hidden = !text; box.className = 'alert ' + (danger ? 'alert-danger' : 'alert-success'); box.textContent = text || '';
  }
  const sessionReady = (async () => {
    let response;
    try { response = await fetch('/api/auth/session', { cache: 'no-store', credentials: 'same-origin' }); }
    catch { throw new Error('No fue posible comprobar tu sesión. Revisa la conexión con SACOP e intenta nuevamente.'); }
    const body = await response.json();
    if (!response.ok) throw new Error(body.message || 'No fue posible comprobar la sesión.');
    if (!body.data?.user) { location.replace('/login.html'); throw new Error('Tu sesión terminó. Inicia sesión nuevamente.'); }
    return body.data;
  })();
  sessionReady.then(session => {
    let checking = false;
    async function heartbeat() {
      if (document.hidden || checking) return;
      checking = true;
      try {
        const response = await fetch('/api/auth/session', { cache: 'no-store', credentials: 'same-origin' });
        if (!response.ok) return;
        const current = (await response.json()).data;
        if (!current?.user) { location.replace('/login/' + session.user.role); return; }
        if (current.user.id !== session.user.id || current.user.role !== session.user.role) { location.reload(); return; }
        session.csrfToken = current.csrfToken;
      } catch {} finally { checking = false; }
    }
    setInterval(heartbeat, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) heartbeat(); });
  }).catch(() => {});
  async function api(url, options = {}) {
    const session = await sessionReady;
    const writing = !['GET', 'HEAD'].includes((options.method || 'GET').toUpperCase());
    let response;
    try { response = await fetch(url, { ...options, credentials: 'same-origin', headers: { ...options.headers, ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(writing ? { 'X-CSRF-Token': session.csrfToken } : {}) } }); }
    catch { const label = document.getElementById('connection'); if (label) {label.textContent = 'Sin conexión';label.dataset.state='offline';} throw new Error('No fue posible comunicar con SACOP. Comprueba que el servidor esté iniciado.'); }
    const body = await response.json();
    const connection = document.getElementById('connection');
    if (connection) {
      const metadata=/^\/api\/(catalogs\/meta|imports\/(meta|inspect)|health$)/.test(url);
      if(!response.ok){connection.textContent='Revisar conexión o datos';connection.dataset.state='warning';}
      else if(!metadata){connection.textContent='SQL Server conectado';connection.dataset.state='connected';}
      else if(connection.dataset.state!=='connected'){connection.textContent='Servidor disponible';connection.dataset.state='server';}
    }
    if (response.status === 401) location.replace('/login/' + session.user.role);
    if (!response.ok) throw new Error(body.message || 'No se pudo completar la solicitud.');
    return body.data;
  }
  const metric = (label, value) => `<div class="metric"><span>${escape(label)}</span><strong>${escape(value)}</strong></div>`;
  return { escape, number, percent, timeBalance, taskTime, workerBadge, taskNotice, operationCount, improvementBar, normalize, lineName, moduleScope, analysisMessage, badge, empty, table, message, api, metric, sessionReady };
})();
