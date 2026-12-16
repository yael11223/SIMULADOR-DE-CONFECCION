(() => {
  const S = window.SACOP, P = S.productionProgress, e = S.escape, $ = id => document.getElementById(id), query = new URLSearchParams(location.search);
  const time = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false });
  const calendar = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' });
  const ordinals = ['Primer', 'Segundo', 'Tercer', 'Cuarto', 'Quinto', 'Sexto', 'Séptimo', 'Octavo', 'Noveno', 'Décimo', 'Undécimo', 'Duodécimo'];
  const label = period => period.final ? 'Cierre de jornada' : (ordinals[period.number - 1] || period.number + '.º') + ' bihorario';
  const rowKey = row => row.orderId + ':' + row.styleOperationId;
  const draftPrefix = () => selected + ':' + data?.lineId + ':';
  const draftKey = row => draftPrefix() + rowKey(row);
  const quantity = value => value == null ? '—' : S.number(value, 0);
  const statusText = (row, state) => row.expected === 0 ? 'Sin operaciones' : state === 'PENDIENTE' ? 'Próximamente' : lateWindowOpen(row) ? 'Captura adicional autorizada' : row.complete ? 'Captura completa' : state === 'ABIERTO' ? 'Abierto para capturar' : row.reported ? 'Captura incompleta' : 'Sin captura';
  const signature = ({ serverTime, ...value }) => JSON.stringify(value);
  let metadata, data, selected = null, selectedLine = null, offset = 0, busy = false, loading = false, generation = 0, view = 'captures', alerts = [], currentDate = null, followToday = true;
  const drafts = new Map();
  let backgroundLoading = false;
  let productionViewKey = null;
  const mobile = window.matchMedia?.('(max-width: 720px)');
  const now = () => Date.now() + offset;
  const period = () => data?.periods.find(row => row.number === selected);
  const periodState = row => now() < Date.parse(row.opensAt) ? 'PENDIENTE' : now() < Date.parse(row.closesAt) ? 'ABIERTO' : 'CERRADO';
  const lateWindowOpen = row => Boolean(row?.lateCapture && periodState(row) === 'CERRADO' && Date.parse(row.lateCapture.authorizedAt) <= now() && now() < Date.parse(row.lateCapture.expiresAt));
  const canFill = () => Boolean(!loading && data?.date === calendar.format(new Date(now())) && data?.lineId === selectedLine && data?.canCapture && period()?.id && (periodState(period()) === 'ABIERTO' || lateWindowOpen(period())));
  const syncClock = value => { offset = Date.parse(value) - Date.now(); };
  const action = async work => { try { await work(); } catch (error) { S.message(error.message); } };
  const productionCut = (row, number = selected) => row?.series.find(cut => cut.number === number);
  const operationProgress = row => {
    const operation = data.progress?.operations.find(item => rowKey(item) === rowKey(row));
    return '<div data-production-operation="' + e(rowKey(row)) + '">' + P.operation(productionCut(operation), periodState(period())) + '</div>';
  };

  function renderProduction() {
    if (!data?.progress || !period()) return;
    const revision = selected + ':' + data.periods.map(periodState).join(':');
    if (revision === productionViewKey) return;
    productionViewKey = revision;
    const cut = productionCut(data.progress), state = periodState(period());
    $('capture-production').innerHTML = P.summary(data.progress, cut, { state });
    document.querySelectorAll('[data-cut-production]').forEach(node => {
      const number = Number(node.dataset.cutProduction), row = data.periods.find(item => item.number === number);
      node.innerHTML = P.badge(productionCut(data.progress, number), periodState(row));
    });
    document.querySelectorAll('[data-production-operation]').forEach(node => {
      const operation = data.progress.operations.find(row => rowKey(row) === node.dataset.productionOperation);
      node.innerHTML = P.operation(productionCut(operation), state);
    });
  }

  function renderDate() {
    const captures = view === 'captures', input = $('progress-date');
    input.readOnly = captures; input.max = currentDate;
    if (captures) input.value = currentDate;
    $('progress-date-label').textContent = captures ? 'Día de captura' : 'Fecha de consulta';
    $('progress-date-help').textContent = captures ? 'Fecha automática · Hora de Ciudad de México.' : 'Puedes consultar las alertas de días anteriores.';
  }

  function renderLineDrafts() {
    document.querySelectorAll('[data-progress-line]').forEach(button => {
      const dirty = [...drafts.keys()].some(key => key.split(':')[1] === button.dataset.progressLine);
      button.querySelector('.progress-line-draft').hidden = !dirty;
      button.disabled = busy || loading;
    });
  }
  function renderLines() {
    const lines = data?.lines || metadata?.lines || [];
    $('progress-lines').innerHTML = lines.map((line, index) => '<button type="button" role="tab" class="progress-line-tab' + (line.id === selectedLine ? ' active' : '') + '" data-progress-line="' + e(line.id) + '" data-line-position="' + index % 2 + '" aria-selected="' + (line.id === selectedLine) + '" aria-controls="progress-workspace"><span><i class="bi bi-diagram-3" aria-hidden="true"></i><strong>' + e(S.lineName(line.name)) + '</strong></span><small>' + (line.operationCount == null ? 'Captura independiente' : line.operationCount + ' operaciones activas') + '</small><span class="progress-line-draft" hidden>Sin guardar</span></button>').join('');
    renderLineDrafts();
  }

  function renderSchedule() {
    if (!data) { $('progress-schedule').innerHTML = ''; return; }
    $('progress-schedule').innerHTML = data.periods.map(row => {
      const state = periodState(row), text = statusText(row, state);
      return '<button type="button" class="progress-cut' + (row.number === selected ? ' active' : '') + '" data-period="' + row.number + '" data-state="' + state + '" data-complete="' + row.complete + '" aria-pressed="' + (row.number === selected) + '"><strong>' + e(label(row)) + '</strong><span class="progress-cut-time">' + e(time.format(new Date(row.opensAt))) + '</span><small>Captura hasta ' + e(time.format(new Date(row.closesAt))) + '</small><span class="progress-cut-state">' + e(text) + '</span><span data-cut-production="' + row.number + '">' + P.badge(productionCut(data.progress, row.number), state) + '</span></button>';
    }).join('');
    if (mobile?.matches) { const active = $('progress-schedule').querySelector('.active'); if (active) $('progress-schedule').scrollLeft = Math.max(0, active.offsetLeft - 8); }
  }
  function renderOperations() {
    const current = period(); if (!current) return;
    const search = S.normalize($('capture-search').value);
    const rows = data.operations.filter(row => S.matchesSearch([S.poLabel(row), row.poNumber, row.styleCode, row.code, row.name, ...row.workers.map(worker => worker.name)].join(' '), search));
    const reportFor = row => row.reports.find(value => value.periodId === current.id);
    const workersHTML = row => {
      const report = reportFor(row), workers = report?.workers || row.workers;
      return workers.length ? workers.map(worker => '<span class="progress-worker">' + e(worker.name) + '</span>').join('') + '<span class="progress-cell-note">' + (report ? 'Responsables al capturar' : row.responsibilitySource === 'ASIGNACION_ORDEN' ? 'Asignación de la orden' : 'Distribución habitual') + '</span>' : '<span class="progress-cell-note">Responsable por definir en la orden</span>';
    };
    const amountHTML = row => {
      const report = reportFor(row), value = drafts.get(draftKey(row)) ?? report?.quantity ?? '';
      const input = metadata.canCapture ? '<input type="number" class="form-control progress-quantity" data-progress-quantity="' + e(rowKey(row)) + '" min="0" max="2147483647" step="1" inputmode="numeric" value="' + e(value) + '" placeholder="Sin captura" aria-label="Prendas acumuladas de ' + e(row.name) + ', orden ' + e(row.orderId) + '">' : '<strong>' + quantity(report?.quantity) + '</strong>';
      return input + (report ? '<span class="progress-cell-note">Guardado por ' + e(report.capturedBy) + '<br>' + e(time.format(new Date(report.updatedAt))) + '</span>' + (report.lateCapture ? '<span class="progress-cell-note text-warning-emphasis" title="' + e(report.lateCapture.reason) + '">Fuera de horario · Autorizado por ' + e(report.lateCapture.authorizedBy) + '</span>' : '') : '');
    };
    const previous = row => row.reports.filter(value => value.periodNumber < current.number).sort((a, b) => b.periodNumber - a.periodNumber)[0]?.quantity;
    if (!rows.length) $('progress-operations').innerHTML = S.empty('No hay operaciones activas para esta línea y módulo.');
    else if (mobile?.matches) {
      $('progress-operations').innerHTML = rows.length ? '<div class="progress-operation-cards">' + rows.map(row => '<article class="progress-operation-card"><div class="progress-card-order"><strong>' + e(S.poLabel(row)) + ' · ' + e(row.styleCode) + '</strong><span>' + e(S.lineName(row.lineName)) + '</span></div><h3>' + e(row.sequence) + '. ' + e(row.name) + '</h3><div class="progress-card-workers"><span class="progress-card-label">Responsables</span>' + workersHTML(row) + '</div><div class="progress-card-values"><div><span class="progress-card-label">Meta</span><strong>' + quantity(row.goal) + '</strong><span class="progress-card-label mt-2">Acumulado anterior</span><strong>' + quantity(previous(row)) + '</strong></div><div><span class="progress-card-label">Acumulado de hoy</span>' + amountHTML(row) + '</div></div>' + operationProgress(row) + '<span class="progress-card-status">' + (reportFor(row) ? 'Reporte guardado' : 'Pendiente de reportar') + '</span></article>').join('') + '</div>' : S.empty('No hay operaciones activas para esta línea y módulo.');
    } else $('progress-operations').innerHTML = S.table([
      { label: 'Orden / línea', render: row => '<strong>' + e(S.poLabel(row)) + '</strong><span class="progress-operation-meta">' + e(S.lineName(row.lineName)) + '<br>' + e(row.styleCode) + '</span>' },
      { label: 'Operación activa', render: row => '<strong class="progress-operation-name">' + e(row.sequence) + '. ' + e(row.name) + '</strong><span class="progress-operation-meta">' + e(row.code) + '</span>' },
      { label: 'Responsables', render: workersHTML },
      { label: 'Meta de la orden', number: true, render: row => quantity(row.goal) },
      { label: 'Acumulado anterior', number: true, render: row => quantity(previous(row)) },
      { label: 'Acumulado de hoy', number: true, render: amountHTML },
      { label: 'Avance de producción', render: operationProgress },
      { label: 'Reporte', render: row => row.reports.some(value => value.periodId === current.id) ? '<span class="status-pill status-active">Reportado</span>' : '<span class="status-pill status-inactive">Pendiente</span>' }
    ], rows, 'Avance acumulado de las operaciones activas del módulo');
    tick();
  }
  function render({ preserveScroll = false } = {}) {
    const scheduleLeft = $('progress-schedule').scrollLeft, scroller = $('progress-operations').querySelector('.table-responsive'), left = scroller?.scrollLeft || 0, top = scroller?.scrollTop || 0;
    productionViewKey = null;
    renderLines(); renderSchedule(); const current = period(); $('progress-workspace').hidden = !current;
    if (!current) return;
    $('capture-module').textContent = data.moduleName + ' · ' + S.lineName(data.lineName);
    $('capture-title').textContent = label(current);
    $('capture-window').textContent = time.format(new Date(current.opensAt)) + ' a ' + time.format(new Date(current.closesAt)) + ' · Hora de Ciudad de México';
    $('capture-completion').textContent = S.lineName(data.lineName) + ' · ' + current.reported + ' de ' + current.expected + ' operaciones reportadas';
    $('progress-line-warning').hidden = !data.unassignedLineCount;
    $('progress-line-warning').textContent = data.unassignedLineCount ? 'Hay ' + data.unassignedLineCount + ' operaciones del módulo que necesitan una línea definida en su orden antes de capturarse.' : '';
    $('progress-schedule-note').textContent = data.calendar ? 'Jornada: 07:00–19:00 · 675 minutos netos · Comida del módulo: ' + (data.calendar.meals.find(row=>row.moduleId===data.moduleId)?.time||'Por definir') + ' (30 min) · Descanso común: ' + data.calendar.breakTime + ' (15 min). Ventanas de captura de 10 minutos. Cierre final: 19:00–19:10.' : data.scheduleReady ? 'Horario anterior conservado. Solicita al Coordinador de área publicar la jornada de 07:00–19:00 y los descansos. Las capturas existentes se conservan.' : 'Horario pendiente: el Coordinador de área debe publicar los bihorarios, la comida de cada módulo y el descanso común.';
    renderOperations();
    if (preserveScroll) {
      $('progress-schedule').scrollLeft = scheduleLeft;
      const replacement = $('progress-operations').querySelector('.table-responsive');
      if (replacement) { replacement.scrollLeft = left; replacement.scrollTop = top; }
    }
  }
  function tick() {
    const actual = calendar.format(new Date(now()));
    if (currentDate && actual !== currentDate && !busy && !loading) {
      currentDate = actual; renderDate();
      if (view === 'captures' || followToday) { $('progress-date').value = actual; drafts.clear(); selected = null; action(load); return; }
    }
    const current = period(); if (!current) return;
    renderProduction();
    const state = periodState(current), late = lateWindowOpen(current), remaining = Math.max(0, Math.ceil((Date.parse(late ? current.lateCapture.expiresAt : current.closesAt) - now()) / 1000));
    $('capture-timer').dataset.state = late ? 'ABIERTO' : state;
    $('capture-timer').textContent = late ? 'Autorización: ' + Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0') : state === 'ABIERTO' ? 'Cierra en ' + Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0') : state === 'PENDIENTE' ? 'Aún no abre' : 'Corte cerrado';
    $('authorize-late-capture').hidden = !metadata?.canAuthorizeLateCapture || !data.canAuthorizeLateCapture || !current.id || state !== 'CERRADO' || !current.expected;
    $('authorize-late-capture').disabled = busy || loading || late;
    const notice = $('late-capture-notice'), grant = current.lateCapture;
    notice.hidden = !grant;
    if (grant) {
      const html = '<strong>' + (late ? 'Captura fuera de horario autorizada' : 'La autorización de captura venció') + '</strong><div class="small mt-1">' + e(data.moduleName) + ' · ' + e(S.lineName(data.lineName)) + ' · ' + e(label(current)) + '. Autorizó: ' + e(grant.authorizedBy) + '. Vigencia: ' + e(time.format(new Date(grant.authorizedAt))) + '–' + e(time.format(new Date(grant.expiresAt))) + '.</div><div class="small mt-1">Motivo: ' + e(grant.reason) + '. El horario original y las alertas previas se conservan.</div>';
      if (notice.dataset.content !== html) { notice.innerHTML = html; notice.dataset.content = html; }
    }
    $('capture-fields').disabled = busy || !canFill(); $('capture-save').hidden = !metadata?.canCapture;
    for (const id of ['progress-day', 'progress-date', 'progress-module', 'progress-refresh', 'view-captures', 'view-alerts']) $(id).disabled = busy || id === 'progress-module' && metadata.canCapture && metadata.modules.length < 2;
    const currentDrafts = [...drafts.keys()].some(key => key.startsWith(draftPrefix()));
    $('capture-save').disabled = busy || !canFill() || !currentDrafts;
    $('capture-help').textContent = loading ? 'Cargando las operaciones de la línea…' : !metadata?.canCapture ? 'Vista de consulta. El Líder de línea o el Administrador registra las cantidades.' : canFill() ? S.lineName(data.lineName) + ' · ' + (late ? 'Autorización vigente. ' : '') + 'Cierra en ' + Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0') + '. Guarda tu avance antes del cierre.' : state === 'PENDIENTE' ? 'La captura se habilitará a la hora indicada.' : currentDrafts ? 'El corte cerró. Hay cambios sin guardar; solo el Administrador puede autorizar otros 10 minutos.' : 'Captura cerrada. Solo el Administrador puede autorizar otros 10 minutos; las cantidades guardadas se conservan.';
    if(data.scheduleReady===false)$('capture-help').textContent='El Coordinador de área debe publicar el horario antes de habilitar la captura.';
    renderLineDrafts();
    document.querySelectorAll('[data-period]').forEach(node => { const row = data.periods.find(row => String(row.number) === node.dataset.period), state = periodState(row); node.dataset.state = state; node.disabled = busy; node.querySelector('.progress-cut-state').textContent = statusText(row, state); });
  }
  const refreshBlocked = () => Boolean(document.hidden || busy || loading || drafts.size || document.querySelector('dialog[open]') || document.activeElement?.matches('input, select, textarea, [contenteditable="true"]'));
  async function loadContext({ background = false } = {}) {
    const version = ++generation;
    loading = !background;
    if (!background) { tick(); renderLines(); }
    try {
      if (!metadata.days.length || !metadata.modules.length || !metadata.lines.length || !metadata.assigned) {
        data = null; renderLines(); renderSchedule(); $('progress-workspace').hidden = true; return;
      }
      const params = new URLSearchParams({ dayId: $('progress-day').value, date: currentDate, moduleId: $('progress-module').value });
      if (selectedLine) params.set('lineId', selectedLine);
      const result = await S.api('/api/progress/context?' + params);
      if (version !== generation) return;
      syncClock(result.serverTime);
      // A leader may start typing while the request is still in flight.
      if (background && (view !== 'captures' || refreshBlocked())) return;
      const changed = !data || signature(data) !== signature(result);
      data = result; selectedLine = result.lineId;
      if (!data.periods.some(row => row.number === selected)) selected = data.periods.find(row => row.state === 'ABIERTO')?.number ?? data.periods.filter(row => row.state === 'CERRADO').at(-1)?.number ?? data.periods[0]?.number;
      if (!background || changed) render({ preserveScroll: background });
    } finally { if (version === generation) { loading = false; tick(); renderLineDrafts(); } }
  }
  async function loadAlerts({ background = false } = {}) {
    if (!metadata?.receivesAlerts) return;
    const result = await S.api('/api/progress/alerts?date=' + encodeURIComponent($('progress-date').value));
    if (background && (view !== 'alerts' || refreshBlocked())) return;
    alerts = result.rows;
    $('progress-alert-count').textContent = String(result.unread); $('progress-alert-count').hidden = !result.unread;
    $('alerts-read').disabled = !result.unread;
    $('alerts-explanation').textContent = (await S.sessionReady).user.role === 'admin' ? 'Recibes alertas a partir de la tercera falta de captura de cada líder en el día.' : 'Recibes cada falta de captura. Desde la tercera del líder en el día también se notifica al Administrador.';
    renderAlertRows({ preservePage: background });
    await S.shiftTools.renderReports($('day-end-reports'),$('progress-date').value);
  }
  function renderAlertRows({ preservePage = false } = {}) {
    if (mobile?.matches) {
      $('progress-alerts').innerHTML = alerts.length ? '<div class="progress-operation-cards">' + alerts.map(row => '<article class="progress-operation-card"><div class="progress-card-order"><strong>' + e(row.moduleName) + '</strong><span>' + (row.seen ? 'Leída' : '<span class="progress-alert-new">Nueva</span>') + '</span></div><h3>' + e(row.leaderName) + '</h3><p class="small mb-2">' + e(label({ number: row.periodNumber, final: row.final })) + ' · ' + e(time.format(new Date(row.opensAt))) + '–' + e(time.format(new Date(row.closesAt))) + '</p><p class="progress-cell-note">Falta ' + e(row.ordinal) + ' del día · ' + e(row.missing.length) + ' operaciones pendientes.' + (row.escalated ? ' Notificada también al Administrador.' : '') + '</p><button type="button" class="btn btn-sm btn-outline-secondary mt-3" data-alert-details="' + e(row.id) + '">Ver operaciones pendientes</button></article>').join('') + '</div>' : S.empty('No hay alertas para tu perfil en esta fecha.');
      return;
    }
    S.ui.grid('progress-alerts', { caption: 'Alertas de captura de la fecha seleccionada', rows: alerts, preservePage, columns: [
      { label: 'Líder / módulo', render: row => '<strong>' + e(row.leaderName) + '</strong><span class="progress-operation-meta">' + e(row.moduleName) + '</span>' },
      { label: 'Corte', render: row => e(label({ number: row.periodNumber, final: row.final })) + '<span class="progress-operation-meta">' + e(time.format(new Date(row.opensAt))) + '–' + e(time.format(new Date(row.closesAt))) + '</span>' },
      { label: 'Falta del día', render: row => '<strong>' + e(row.ordinal) + '</strong>' + (row.escalated ? '<span class="progress-cell-note">Notificada también al Administrador</span>' : '') },
      { label: 'Pendientes', render: row => e(row.missing.length) + ' operaciones' },
      { label: 'Estado', render: row => row.seen ? '<span class="small muted">Leída</span>' : '<span class="progress-alert-new">Nueva</span>' },
      { label: 'Detalle', render: row => '<button type="button" class="btn btn-sm btn-outline-secondary" data-alert-details="' + e(row.id) + '">Ver operaciones</button>' }
    ] });
  }
  async function load() { if (view === 'alerts') await loadAlerts(); else await loadContext(); }
  async function refresh() {
    if (backgroundLoading) return;
    if (refreshBlocked()) {
      // A grant must reach a leader whose unsaved draft survived the original close.
      // Merge only authorization metadata, preserving inputs, focus and scroll.
      if (document.hidden || busy || loading || view !== 'captures' || !drafts.size || !data || !period() || periodState(period()) !== 'CERRADO' || document.querySelector('dialog[open]')) return;
      backgroundLoading = true;
      const target = data, version = generation;
      try {
        const params = new URLSearchParams({ dayId: data.day.id, date: data.date, moduleId: data.moduleId, lineId: data.lineId });
        const result = await S.api('/api/progress/context?' + params);
        if (data !== target || generation !== version || result.revision !== data.revision || busy || loading) return;
        syncClock(result.serverTime);
        for (const row of data.periods) row.lateCapture = result.periods.find(item => item.id === row.id)?.lateCapture || null;
        data.canCapture = result.canCapture; data.canAuthorizeLateCapture = result.canAuthorizeLateCapture;
        tick();
      } catch { /* Keep unsaved quantities if the connection fails. */ }
      finally { backgroundLoading = false; }
      return;
    }
    backgroundLoading = true;
    try { if (view === 'alerts') await loadAlerts({ background: true }); else await loadContext({ background: true }); }
    catch { /* The connection indicator reports failures; keep the current view and drafts. */ }
    finally { backgroundLoading = false; }
  }
  function setView(next) {
    view = next === 'alerts' && metadata?.receivesAlerts ? 'alerts' : 'captures';
    renderDate(); followToday = $('progress-date').value === currentDate;
    for (const name of ['captures', 'alerts']) { $('view-' + name).classList.toggle('active', name === view); $('view-' + name).setAttribute('aria-selected', String(name === view)); $(name + '-view').hidden = name !== view; }
    $('progress-day-field').hidden = view === 'alerts'; $('progress-module-field').hidden = view === 'alerts'; return action(load);
  }
  function switchContext(work) {
    if (!drafts.size) { action(work); return; }
    S.ui.modal({ title: 'Cambiar la vista de captura', body: '<p>Hay cantidades que todavía no se guardaron. Puedes cancelar para volver a ellas o descartarlas y continuar.</p>', submit: 'Descartar y continuar', onSubmit: async () => { drafts.clear(); await work(); } });
  }
  $('progress-schedule').addEventListener('click', event => { const button = event.target.closest('[data-period]'); if (button && !busy) { selected = Number(button.dataset.period); render(); } });
  $('progress-lines').addEventListener('click', event => {
    const button = event.target.closest('[data-progress-line]'); if (!button || button.disabled || button.dataset.progressLine === selectedLine) return;
    selectedLine = button.dataset.progressLine; $('progress-workspace').hidden = true; action(loadContext);
  });
  $('capture-search').addEventListener('input', renderOperations);
  $('authorize-late-capture').addEventListener('click', () => {
    const current = period();
    if (busy || loading || !metadata?.canAuthorizeLateCapture || !data?.canAuthorizeLateCapture || !current?.id || periodState(current) !== 'CERRADO' || lateWindowOpen(current)) return;
    const target = { dayId: data.day.id, date: data.date, moduleId: data.moduleId, lineId: data.lineId, periodId: current.id, revision: data.revision };
    S.ui.modal({ title: 'Autorizar captura fuera de horario', submit: 'Autorizar 10 minutos', body: '<p><strong>' + e(data.moduleName) + ' · ' + e(S.lineName(data.lineName)) + '</strong><br>' + e(label(current)) + ' · Horario original: ' + e(time.format(new Date(current.opensAt))) + '–' + e(time.format(new Date(current.closesAt))) + '.</p><p>Se habilitarán 10 minutos desde la autorización, únicamente para este bihorario, módulo y línea. Los líderes conservarán sus permisos actuales y las alertas previas permanecerán registradas.</p><label class="form-label" for="late-capture-reason">Motivo de la autorización</label><textarea id="late-capture-reason" class="form-control" rows="3" minlength="3" maxlength="500" required></textarea>', onSubmit: async node => {
      busy = true; tick();
      try {
        const result = await S.api('/api/progress/late-capture-authorizations', { method: 'POST', body: JSON.stringify({ ...target, reason: node.querySelector('#late-capture-reason').value }) });
        data = result.context; syncClock(data.serverTime); render({ preserveScroll: true });
        S.message('Se autorizaron 10 minutos adicionales para este bihorario de ' + data.moduleName + ' · ' + S.lineName(data.lineName) + '.', false);
      } finally { busy = false; tick(); }
    } });
  });
  mobile?.addEventListener('change', () => { if (data) { renderSchedule(); renderOperations(); } if (metadata?.receivesAlerts) renderAlertRows(); });
  $('progress-operations').addEventListener('input', event => { const input = event.target.closest('[data-progress-quantity]'); if (!input || busy || !canFill()) return; drafts.set(draftPrefix() + input.dataset.progressQuantity, input.value); tick(); });
  $('progress-form').addEventListener('submit', event => {
    event.preventDefault(); action(async () => {
      if (busy || !canFill()) return;
      const current = period(), operations = data.operations.filter(row => drafts.has(draftKey(row))).map(row => ({ orderId: row.orderId, styleOperationId: row.styleOperationId, quantity: drafts.get(draftKey(row)), version: row.reports.find(value => value.periodId === current.id)?.version ?? null }));
      if (!operations.length) return;
      if (operations.some(row => !/^\d+$/.test(row.quantity))) throw Error('Escribe un total acumulado válido. Utiliza 0 si no hubo avance.');
      busy = true; tick();
      try {
        const result = await S.api('/api/progress/captures', { method: 'POST', body: JSON.stringify({ dayId: data.day.id, date: data.date, moduleId: data.moduleId, lineId: data.lineId, periodId: current.id, revision: data.revision, operations }) });
        for (const row of operations) drafts.delete(draftPrefix() + rowKey(row));
        data = result.context; syncClock(data.serverTime); render();
        S.captureReminders?.refresh();
        S.message('Avance guardado en ' + S.lineName(data.lineName) + '. ' + period().reported + ' de ' + data.operations.length + ' operaciones reportadas en este corte.', false);
      } finally { busy = false; tick(); }
    });
  });
  for (const id of ['progress-day', 'progress-module']) $(id).addEventListener('change', () => switchContext(async () => { selected = null; selectedLine = null; await load(); }));
  $('progress-date').addEventListener('change', () => {
    if (view === 'captures') { renderDate(); return; }
    switchContext(async () => { followToday = $('progress-date').value === currentDate; await load(); });
  });
  $('progress-refresh').addEventListener('click', () => switchContext(() => action(async () => { S.message(''); await loadMetadata(); await load(); })));
  $('progress-calendar').addEventListener('click',()=>action(()=>S.shiftTools.openCalendar($('progress-day').value,currentDate)));
  window.addEventListener('sacop-shift-updated',()=>action(async()=>{await loadMetadata();await load();}));
  window.addEventListener('sacop-open-capture',event=>{
    const target=event.detail;if(!target||busy)return;
    const show=()=>{$('progress-workspace').scrollIntoView({behavior:'smooth',block:'start'});};
    if(data?.day.id===target.dayId&&data.moduleId===target.moduleId&&data.lineId===target.lineId&&selected===target.number){show();return;}
    switchContext(async()=>{
      await loadMetadata();
      if(!metadata.days.some(row=>row.id===target.dayId)||!metadata.modules.some(row=>row.id===target.moduleId)||!metadata.lines.some(row=>row.id===target.lineId))throw Error('Tu asignación cambió. Actualiza los avisos antes de continuar.');
      $('progress-day').value=target.dayId;$('progress-module').value=target.moduleId;selectedLine=target.lineId;selected=target.number;
      await loadContext();show();
    });
  });
  $('view-captures').addEventListener('click', () => setView('captures')); $('view-alerts').addEventListener('click', () => setView('alerts'));
  $('alerts-read').addEventListener('click', () => action(async () => { const ids = alerts.filter(row => !row.seen).map(row => row.id); if (!ids.length) return; $('alerts-read').disabled = true; await S.api('/api/progress/alerts/read', { method: 'POST', body: JSON.stringify({ ids }) }); await loadAlerts(); window.dispatchEvent(new Event('sacop-alerts-updated')); }));
  $('progress-alerts').addEventListener('click', event => {
    const button = event.target.closest('[data-alert-details]'); if (!button) return;
    const row = alerts.find(row => row.id === button.dataset.alertDetails);
    S.ui.modal({ title: 'Operaciones sin reporte · ' + row.moduleName, readOnly: true,
      body: '<p class="small muted">' + e(row.leaderName) + ' · ' + e(label({ number: row.periodNumber, final: row.final })) + ' · Falta ' + e(row.ordinal) + ' del día.</p><ul class="progress-alert-details">' + row.missing.map(item => '<li><strong>' + e(S.lineName(item.lineName || 'Línea sin especificar')) + ' · ' + e(S.poLabel(item)) + ' · ' + e(item.styleCode) + (item.moduleName ? ' · ' + e(item.moduleName) : '') + '</strong>' + e(item.code) + ' · ' + e(item.name) + '</li>').join('') + '</ul>' });
  });
  async function loadMetadata() {
    const day = $('progress-day').value, module = $('progress-module').value;
    metadata = await S.api('/api/progress/meta'); syncClock(metadata.serverTime); currentDate = metadata.today;
    if (!metadata.receivesAlerts) view = 'captures';
    selectedLine = metadata.lines.some(line => line.id === (selectedLine || query.get('lineId'))) ? selectedLine || query.get('lineId') : metadata.lines[0]?.id || null;
    renderLines();
    document.body.dataset.singlePlan = String(metadata.days.length === 1);
    if (metadata.canCapture && metadata.modules[0]) document.querySelector('.page-subtitle').textContent = (await S.sessionReady).user.role === 'admin' ? 'Selecciona cualquier módulo y línea para registrar sus totales acumulados por operación.' : metadata.modules[0].name + ' · Totales acumulados por operación y orden.';
    if (!$('progress-date').value) $('progress-date').value = view === 'alerts' ? query.get('date') || metadata.today : metadata.today;
    renderDate(); followToday = $('progress-date').value === currentDate;
    $('progress-day').innerHTML = metadata.days.map(row => '<option value="' + e(row.id) + '">' + e(row.name) + ' · ' + e(row.minutes) + ' min</option>').join('');
    $('progress-day').value = metadata.days.some(row => row.id === (day || query.get('dayId'))) ? day || query.get('dayId') : metadata.days[0]?.id || '';
    $('progress-module').innerHTML = metadata.modules.map(row => '<option value="' + e(row.id) + '">' + e(row.name) + '</option>').join('');
    $('progress-module').value = metadata.modules.some(row => row.id === (module || query.get('moduleId'))) ? module || query.get('moduleId') : metadata.modules[0]?.id || '';
    $('progress-module').disabled = metadata.canCapture && metadata.modules.length < 2;
    document.body.dataset.multipleModules = String(metadata.modules.length > 1);
    $('view-alerts').hidden = !metadata.receivesAlerts;
    $('progress-calendar').hidden=!metadata.canManageCalendar;$('progress-calendar').disabled=!metadata.days.length;
    const empty = !metadata.assigned ? 'Tu cuenta todavía no tiene un módulo a cargo. Solicita al administrador que lo asigne en Usuarios y accesos.' : !metadata.days.length ? 'No hay órdenes activas. Las capturas estarán disponibles cuando exista una orden de producción activa.' : !metadata.modules.length ? 'No hay módulos de producción activos.' : '';
    $('progress-empty').textContent = empty; $('progress-empty').hidden = !empty;
  }
  S.ready = action(async () => {
    await S.sessionReady; view = query.get('view') === 'alerts' ? 'alerts' : 'captures'; await loadMetadata();
    if (view === 'alerts') await setView(view); else await loadContext();
    setInterval(tick, 1000); setInterval(refresh, 30000);
  });
})();
