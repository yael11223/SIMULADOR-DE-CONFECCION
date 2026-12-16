(() => {
  const S = window.SACOP, e = S.escape;
  const labels = {
    CON_RETRASO: 'Producción con retraso', EN_META: 'Avance conforme a la meta', META_CUMPLIDA: 'Meta alcanzada',
    PENDIENTE: 'Próximo bihorario', SIN_CAPTURA: 'Sin captura', CAPTURA_PARCIAL: 'Captura parcial',
    SIN_REFERENCIA: 'Meta del bihorario pendiente', SIN_OPERACIONES: 'Sin operaciones en este bihorario',
    SIN_BIHORARIO: 'Sin bihorarios disponibles'
  };
  const percent = value => value == null ? 'Sin dato' : S.number(value, 2) + ' %';
  const amount = value => value == null ? '—' : S.number(value, 2);
  const time = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false });
  function status(cut, state = cut?.state) {
    if (!cut) return 'SIN_BIHORARIO';
    if (!cut.expected) return 'SIN_OPERACIONES';
    if (state === 'PENDIENTE') return 'PENDIENTE';
    if (cut.metrics.expectedAccumulated == null) return 'SIN_REFERENCIA';
    if (cut.production?.lateOperations > 0) return 'CON_RETRASO';
    if (!cut.reported) return 'SIN_CAPTURA';
    if (cut.reported < cut.expected) return 'CAPTURA_PARCIAL';
    return cut.production?.goalReached ? 'META_CUMPLIDA' : 'EN_META';
  }
  function badge(cut, state) {
    const value = status(cut, state);
    return '<span class="production-status" data-production-status="' + value + '"><i class="bi ' + (value === 'CON_RETRASO' ? 'bi-exclamation-triangle' : ['EN_META', 'META_CUMPLIDA'].includes(value) ? 'bi-check-circle' : 'bi-clock') + '" aria-hidden="true"></i>' + e(labels[value]) + '</span>';
  }
  function meter(cut) {
    const actual = cut?.metrics.progressPct, expected = cut?.metrics.expectedProgressPct;
    const width = value => Math.max(0, Math.min(100, Number(value) || 0));
    return '<div class="production-progress-meter" data-progress-known="' + (actual != null) + '" role="img" aria-label="' + e('Avance acumulado: ' + percent(actual) + '. Meta del bihorario: ' + percent(expected)) + '"><span class="production-progress-fill" style="width:' + width(actual) + '%"></span>' + (expected == null ? '' : '<span class="production-progress-target" style="left:' + width(expected) + '%" title="Meta al bihorario: ' + e(percent(expected)) + '"></span>') + '</div>';
  }
  function operation(cut, state) {
    if (!cut) return '';
    const value = status(cut, state), gap = cut.metrics.accumulatedGap;
    return '<div class="production-operation-progress" data-operation-production="' + value + '">' + badge(cut, state) + meter(cut) +
      '<span class="production-progress-caption"><strong>' + e(percent(cut.metrics.progressPct)) + '</strong> de la meta de la orden</span>' +
      '<span class="production-progress-caption">Meta al bihorario: ' + e(amount(cut.metrics.expectedAccumulated)) + ' prendas</span>' +
      (value === 'CON_RETRASO' && gap != null ? '<span class="production-progress-gap">Brecha de producción: ' + e(amount(-Number(gap))) + ' prendas</span>' : '') + '</div>';
  }
  function summary(report, cut, options = {}) {
    if (!cut) return '';
    const value = status(cut, options.state), isOperation = Boolean(options.operation);
    const effectiveState = options.state || cut.state;
    const late = effectiveState === 'PENDIENTE' ? [] : (report.operations || []).filter(row => status(row.series.find(item => item.number === cut.number), effectiveState) === 'CON_RETRASO');
    const incomplete = cut.reported < cut.expected;
    return '<div class="production-progress-summary" data-production-summary="' + value + '"><div class="production-progress-heading"><div><span class="production-progress-kicker">' + (isOperation ? 'Avance de la operación' : 'Avance del módulo') + ' · Bihorario ' + e(time.format(new Date(cut.opensAt))) + '</span><strong class="production-progress-value">' + e(percent(cut.metrics.progressPct)) + '</strong></div>' + badge(cut, options.state) + '</div>' + meter(cut) +
      '<div class="production-progress-caption"><span>Meta acumulada al bihorario: <strong>' + e(percent(cut.metrics.expectedProgressPct)) + '</strong></span><span>' + cut.reported + ' de ' + cut.expected + ' operaciones reportadas</span></div>' +
      (incomplete && cut.expected ? '<p class="production-progress-note">' + (effectiveState === 'CERRADO' ? 'La ventana de captura terminó. ' : '') + 'El avance total no se puede confirmar hasta contar con todas las capturas. Los datos faltantes no se consideran cero.</p>' : '') +
      (value === 'SIN_REFERENCIA' ? '<p class="production-progress-note">Publica el horario y los descansos del módulo para calcular su meta por bihorario.</p>' : '') +
      (late.length ? '<div class="production-delay-details"><strong>' + late.length + (late.length === 1 ? ' operación por debajo' : ' operaciones por debajo') + ' de la meta acumulada del bihorario</strong><ul>' + late.map(row => {
        const item = row.series.find(item => item.number === cut.number);
        return '<li><strong>' + e(S.poLabel(row)) + ' · ' + e(row.name) + '</strong><span>' + e(amount(item.metrics.accumulated)) + ' prendas acumuladas · Meta al bihorario: ' + e(amount(item.metrics.expectedAccumulated)) + ' · Brecha: ' + e(amount(-Number(item.metrics.accumulatedGap))) + ' prendas</span></li>';
      }).join('') + '</ul></div>' : '') +
      '<p class="production-progress-note mb-0">' + (isOperation ? 'Prendas acumuladas de esta operación frente a su meta diaria.' : 'El avance del módulo mide el trabajo de sus operaciones; no equivale a prendas terminadas. Una operación adelantada no oculta el retraso de otra.') + '</p></div>';
  }
  function latest(rows) {
    // A PO activated after a cut must not inherit that earlier cut's empty
    // status. Keep applicable past cuts visible, including missing reports.
    const applicable = rows.filter(row => row.expected > 0);
    return applicable.findLast(row => row.state !== 'PENDIENTE') || applicable[0] || rows.findLast(row => row.state !== 'PENDIENTE') || rows[0];
  }
  S.productionProgress = { status, badge, meter, operation, summary, latest };
})();
