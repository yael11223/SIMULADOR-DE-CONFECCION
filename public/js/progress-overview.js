(() => {
  const S = window.SACOP, P = S.productionProgress, e = S.escape;
  const time = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false });
  const date = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'long', year: 'numeric' });
  const statuses = { PENDIENTE: 'Próximo corte', SIN_CAPTURA: 'Sin captura', PARCIAL: 'Captura parcial', SIN_CORTE_ANTERIOR: 'Falta el corte anterior', SIN_OPERACIONES: 'Sin operaciones en este bihorario' };
  const latest = P.latest;
  const signed = (value, suffix) => value == null ? 'Por definir' : (Number(value) > 0 ? '+' : '') + S.number(value, 2) + suffix;
  const signature = ({ serverTime, ...value }) => JSON.stringify(value);

  function mount(root) {
    let dayId = null, lineId = null, moduleId = null, operationKey = '', data = null, lines = [], loading = false, refreshing = false, generation = 0;
    const $ = name => root.querySelector('[data-overview="' + name + '"]');
    root.innerHTML = '<div class="production-overview-heading"><div><p class="eyebrow mb-1">Seguimiento de hoy</p><h2 class="section-title mb-1">Avance de producción</h2><p data-overview="date" class="small muted mb-0">Fecha automática · Hora de Ciudad de México</p></div><div class="production-overview-actions"><button data-overview="refresh" class="btn btn-sm btn-outline-secondary" type="button"><i class="bi bi-arrow-clockwise me-1" aria-hidden="true"></i>Actualizar</button><button data-overview="toggle" class="btn btn-sm btn-link" type="button" aria-expanded="true" aria-controls="production-overview-body">Contraer</button></div></div>' +
      '<div id="production-overview-body" data-overview="body"><div data-overview="lines" class="production-overview-lines" role="tablist" aria-label="Línea del avance de producción"></div><p data-overview="message" class="production-overview-message" role="status"></p><div data-overview="content" hidden><div data-overview="modules" class="production-module-cards" role="tablist" aria-label="Módulo del avance de producción"></div><div class="production-chart-heading"><div><h3 data-overview="title"></h3><p class="small muted mb-0">Compara lo producido en cada periodo con su meta de referencia.</p></div><a data-overview="captures" class="btn btn-sm btn-outline-primary">Ver capturas</a></div><div class="production-operation-filter"><label class="form-label" for="production-operation">Ver avance de</label><select data-overview="operation" id="production-operation" class="form-select"></select></div><div data-overview="metrics" class="production-period-metrics"></div><div class="production-chart-legend"><span><i class="production-legend-real" aria-hidden="true"></i>Producido en el periodo</span><span><i class="production-legend-target" aria-hidden="true"></i>Meta del periodo</span></div><div data-overview="chart" class="production-period-chart"></div><p data-overview="note" class="production-overview-note"></p><details class="production-period-details"><summary>Ver cifras por bihorario</summary><div data-overview="table"></div></details><p class="production-overview-note mt-3 mb-0">Actualización automática cada 30 segundos · Solo cantidades guardadas por los líderes.</p></div></div>';

    const calendarButton=document.createElement('button');calendarButton.type='button';calendarButton.className='btn btn-sm btn-outline-primary';calendarButton.textContent='Jornada y bihorarios';calendarButton.hidden=true;root.querySelector('.production-overview-actions').prepend(calendarButton);
    const productionSummary = document.createElement('div'); productionSummary.dataset.overview = 'production'; productionSummary.setAttribute('aria-live', 'polite'); $('metrics').before(productionSummary);
    const delayLegend = document.createElement('span'); delayLegend.innerHTML = '<i class="production-legend-delay" aria-hidden="true"></i>Producción con retraso'; root.querySelector('.production-chart-legend').append(delayLegend);
    calendarButton.addEventListener('click',async()=>{try{if(dayId)await S.shiftTools.openCalendar(dayId,data?.date||new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City'}).format(new Date((await S.sessionReady).serverTime)));}catch(error){S.message(error.message);}});
    S.sessionReady.then(session=>{calendarButton.hidden=!S.shiftTools.canManage(session.user);}).catch(()=>{});
    function renderLines() {
      $('lines').innerHTML = lines.map((line, index) => '<button type="button" role="tab" data-overview-line="' + e(line.id) + '" aria-selected="' + (line.id === lineId) + '" class="production-line-button' + (line.id === lineId ? ' active' : '') + '" data-line-position="' + index % 2 + '"' + (loading ? ' disabled' : '') + '><i class="bi bi-diagram-3" aria-hidden="true"></i><span>' + e(S.lineName(line.name)) + '</span><small>' + (line.operationCount == null ? 'Avance independiente' : line.operationCount + ' operaciones') + '</small></button>').join('');
      root.dataset.linePosition = String(Math.max(0, lines.findIndex(row => row.id === lineId)) % 2);
    }
    function message(text, error = false) { $('message').hidden = !text; $('message').textContent = text; $('message').dataset.error = String(error); }
    function renderModules() {
      $('modules').innerHTML = data.modules.map(module => {
        const cut = latest(module.series), accumulated = cut?.metrics.accumulated;
        const value = !module.operationCount ? 'Sin operaciones' : !cut ? 'Sin bihorarios' : !cut.expected ? 'Sin bihorario para esta PO' : cut.state === 'PENDIENTE' ? 'Próximo bihorario' : accumulated == null ? cut.reported ? 'Captura parcial' : 'Sin captura' : S.number(accumulated, 2) + ' %';
        const progress = accumulated == null ? 0 : Math.max(0, Math.min(100, Number(accumulated)));
        const count = module.operationCount + (module.operationCount === 1 ? ' operación de la orden' : ' operaciones de la orden');
        const caption = count + (cut?.expected ? ' · ' + (cut.state === 'PENDIENTE' ? 'Próximo: ' : 'Bihorario: ') + time.format(new Date(cut.opensAt)) + (cut.reported ? ' · ' + cut.reported + ' de ' + cut.expected + ' reportadas' : '') : '');
        return '<button type="button" class="production-module-card' + (module.id === moduleId ? ' active' : '') + '" role="tab" aria-selected="' + (module.id === moduleId) + '" data-overview-module="' + e(module.id) + '"><span class="production-module-name">' + e(module.name) + '</span><strong>' + e(value) + '</strong><span class="production-module-meter" aria-hidden="true"><span style="width:' + progress + '%"></span></span>' + P.badge(cut) + '<small>' + e(caption) + '</small></button>';
      }).join('');
    }
    function renderChart() {
      const module = data.modules.find(row => row.id === moduleId); if (!module) return;
      const operation = module.operations.find(row => row.orderId + ':' + row.styleOperationId === operationKey);
      const rows = operation?.series || module.series, cut = latest(rows), unit = operation ? ' prendas' : ' %', gapUnit = operation ? ' prendas' : ' puntos porcentuales';
      const value = amount => amount == null ? '—' : S.number(amount, 2) + unit;
      $('title').textContent = S.lineName(data.lineName) + ' · ' + module.name;
      $('captures').href = '/avances.html?' + new URLSearchParams({ dayId, lineId, moduleId });
      $('operation').innerHTML = '<option value="">Todo el módulo · avance de operaciones (%)</option>' + module.operations.map(row => '<option value="' + e(row.orderId + ':' + row.styleOperationId) + '">' + e(S.poLabel(row)) + ' · ' + e(row.styleCode) + ' · ' + e(row.name) + '</option>').join('');
      $('operation').value = operation ? operationKey : ''; $('operation').disabled = !module.operationCount;
      $('production').innerHTML = module.operationCount ? P.summary(operation ? { operations: [operation] } : module, cut, { operation: Boolean(operation) }) : '';
      $('metrics').innerHTML = !module.operationCount ? '' : '<div><span>' + (cut?.reported ? 'Acumulado al corte de ' + e(time.format(new Date(cut.opensAt))) : 'Acumulado de hoy') + '</span><strong>' + value(cut?.metrics.accumulated) + '</strong></div><div><span>Producido en ese periodo</span><strong>' + value(cut?.metrics.produced) + '</strong></div><div data-gap="' + (cut?.metrics.gap == null ? 'pending' : Number(cut.metrics.gap) < 0 ? 'below' : 'above') + '"><span>Diferencia frente a la meta del periodo</span><strong>' + e(signed(cut?.metrics.gap, gapUnit)) + '</strong></div>';
      if (!module.operationCount) $('chart').innerHTML = S.empty('Esta línea no tiene operaciones activas en este módulo.');
      else {
        const max = Math.max(1, ...rows.flatMap(row => [Number(row.metrics.produced) || 0, Number(row.metrics.expectedProduced) || 0]));
        const width = amount => Math.max(0, Math.min(100, Number(amount) / max * 100));
        $('chart').innerHTML = rows.map(row => '<div class="production-period-row" data-overview-period="' + row.number + '" data-status="' + row.status + '" data-production="' + P.status(row) + '"><div class="production-period-label"><strong>' + e(time.format(new Date(row.opensAt))) + '</strong><small>' + (row.final ? 'Cierre' : row.number + '.º bihorario') + '</small></div><div class="production-period-bars" role="img" aria-label="' + e(time.format(new Date(row.opensAt)) + ': ' + (row.metrics.produced == null ? statuses[row.status] || 'Sin datos' : 'producido ' + value(row.metrics.produced)) + '. Meta ' + value(row.metrics.expectedProduced)) + '"><div class="production-bar-track production-actual-track"><span class="production-bar production-bar-real" style="width:' + (row.metrics.produced == null ? 0 : width(row.metrics.produced)) + '%"></span></div><div class="production-bar-track"><span class="production-bar production-bar-target" style="width:' + width(row.metrics.expectedProduced) + '%"></span></div></div><div class="production-period-value"><strong>' + (row.metrics.produced == null ? e(statuses[row.status] || 'Sin datos') : value(row.metrics.produced)) + '</strong><small>Meta ' + value(row.metrics.expectedProduced) + '</small>' + P.badge(row) + '</div></div>').join('');
      }
      $('note').textContent = (operation ? 'Prendas de la operación seleccionada. ' : 'El porcentaje del módulo compara las metas de todas sus operaciones; no representa prendas terminadas distintas. Selecciona una operación para ver sus prendas. ') + (data.calendar ? 'Referencia de 07:00 a 19:00: 675 minutos netos, descontando la comida de este módulo y el descanso común. ' : 'Referencia del horario anterior; el coordinador debe publicar la jornada de 07:00 a 19:00 y sus descansos. ') + 'Un corte sin captura o incompleto queda sin resultado; no se cuenta como cero.';
      $('table').innerHTML = S.table([
        { label: 'Corte', render: row => e(time.format(new Date(row.opensAt))) + (row.final ? ' · Cierre' : '') },
        { label: 'Acumulado', number: true, render: row => value(row.metrics.accumulated) },
        { label: 'Producido en el periodo', number: true, render: row => value(row.metrics.produced) },
        { label: 'Meta del periodo', number: true, render: row => value(row.metrics.expectedProduced) },
        { label: 'Diferencia con la meta', number: true, render: row => e(signed(row.metrics.gap, gapUnit)) },
        { label: 'Ritmo frente al corte anterior', number: true, render: row => e(signed(row.metrics.rateChangePct, ' %')) },
        { label: 'Captura', render: row => row.status === 'COMPLETO' ? 'Completa' : e(statuses[row.status]) },
        { label: 'Estado de producción', render: row => P.badge(row) }
      ], rows, 'Avance por bihorario de ' + module.name + ' en ' + S.lineName(data.lineName));
    }
    const editing = () => Boolean(document.querySelector('dialog[open]') || root.contains(document.activeElement) && document.activeElement.matches('input, select, textarea, [contenteditable="true"]'));
    async function load({ background = false } = {}) {
      const request = ++generation; let changed = false;
      // Keep the current view in place while refreshing the same day and line.
      if (data?.dayId !== dayId || data?.lineId !== lineId) { data = null; $('content').hidden = true; }
      if (!dayId || !lineId) { loading = false; refreshing = false; root.setAttribute('aria-busy', 'false'); renderLines(); $('refresh').disabled = true; message('Selecciona una jornada con líneas y órdenes para consultar el avance de hoy.'); return; }
      refreshing = true; loading = !background; root.setAttribute('aria-busy', 'true'); $('refresh').disabled = true;
      if (!background) renderLines();
      if (!data) message('Consultando el avance guardado de esta línea…');
      try {
        const result = await S.api('/api/progress/overview?' + new URLSearchParams({ dayId, lineId }));
        if (request !== generation) return;
        if (!Array.isArray(result?.lines) || !Array.isArray(result?.modules)) throw Error('No fue posible obtener el avance de producción. Actualiza para intentar nuevamente.');
        if (background && (document.hidden || $('body').hidden || editing())) return;
        changed = !data || signature(data) !== signature(result);
        data = result; lines = result.lines; lineId = result.lineId;
        if (!data.modules.some(row => row.id === moduleId)) moduleId = data.modules.find(row => row.operationCount)?.id || data.modules[0]?.id;
        $('date').textContent = date.format(new Date(result.serverTime)) + ' · Hora de Ciudad de México';
        message(!data.active ? 'Este plan está inactivo. Se muestran las capturas guardadas de hoy.' : data.unassignedLineCount ? data.unassignedLineCount + ' operaciones necesitan una línea definida en su orden.' : '');
        $('content').hidden = !data.modules.length;
        if (!data.modules.length) message('No hay módulos activos para consultar.');
        if (changed) { renderModules(); renderChart(); }
      } catch (error) { if (request === generation && (!background || !data)) message(error.message, true); }
      finally { if (request === generation) { loading = false; refreshing = false; root.setAttribute('aria-busy', 'false'); $('refresh').disabled = false; if (!background || changed) renderLines(); } }
    }
    root.addEventListener('click', event => {
      const line = event.target.closest('[data-overview-line]'), module = event.target.closest('[data-overview-module]');
      if (line && !loading && line.dataset.overviewLine !== lineId) { lineId = line.dataset.overviewLine; operationKey = ''; load(); }
      if (module && data && module.dataset.overviewModule !== moduleId) { moduleId = module.dataset.overviewModule; operationKey = ''; renderModules(); renderChart(); }
    });
    $('operation').addEventListener('change', () => { operationKey = $('operation').value; renderChart(); });
    $('refresh').addEventListener('click', () => load());
    $('toggle').addEventListener('click', () => { const hidden = !$('body').hidden; $('body').hidden = hidden; $('toggle').setAttribute('aria-expanded', String(!hidden)); $('toggle').textContent = hidden ? 'Mostrar avance' : 'Contraer'; });
    setInterval(() => { if (!document.hidden && !$('body').hidden && dayId && lineId && !refreshing && !editing()) load({ background: true }); }, 30000);
    return { async setDay(snapshot) { dayId = snapshot?.day.id || null; lines = snapshot?.modules.filter(row => row.active) || []; if (!lines.some(row => row.id === lineId)) lineId = lines[0]?.id || null; await load(); } };
  }
  S.progressOverview = { mount };
})();
