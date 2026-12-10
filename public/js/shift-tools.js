(() => {
  const S = window.SACOP, e = S.escape;
  const states = { CONCLUIDO: 'Concluida a tiempo', CON_RETRASO: 'Concluida con retraso', NO_CONCLUIDO: 'No concluida', EN_PROCESO: 'En proceso', SIN_COMPROMISO: 'Fecha compromiso pendiente', SIN_CIERRE_REGISTRADO: 'Inactiva · sin cierre registrado' };
  const instant = value => value ? new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : 'Sin fecha registrada';
  const badge = state => '<span class="badge ' + (state === 'CONCLUIDO' ? 'text-bg-success' : state === 'CON_RETRASO' || state === 'NO_CONCLUIDO' ? 'text-bg-warning' : 'text-bg-secondary') + '">' + e(states[state] || state) + '</span>';
  const canManage = user => ['admin', 'administrativos'].includes(user.role);
  async function openCalendar(dayId, date) {
    let dateRequest=0;
    let settings = await S.api('/api/progress/calendar?' + new URLSearchParams({ dayId, date }));
    if (!settings.canManage) throw Error('Solo el Coordinador de área y el Administrador pueden configurar horarios.');
    const body = () => '<p class="shift-day-reference"><strong>07:00–19:00</strong><span>720 min de jornada − 30 de comida − 15 de descanso = <strong>675 min netos</strong></span></p><div class="row g-3 mb-4"><div class="col-sm-6"><label class="form-label" for="shift-date">Fecha del horario</label><input id="shift-date" type="date" class="form-control" value="' + e(settings.date) + '" required></div><div class="col-sm-6"><label class="form-label" for="shift-break">Inicio del descanso común · 15 minutos</label><input id="shift-break" type="time" class="form-control" value="' + e(settings.config.breakTime) + '" min="07:00" max="18:45" required></div></div><h3 class="section-title">Comida por módulo · 30 minutos</h3><p class="small muted">Cada módulo puede salir a una hora diferente. El descanso de 15 minutos es común a todos.</p><div class="shift-meals">' + settings.modules.map(module => '<div><label class="form-label" for="shift-meal-' + e(module.id) + '">' + e(module.name) + '</label><input id="shift-meal-' + e(module.id) + '" data-meal-module="' + e(module.id) + '" type="time" class="form-control" value="' + e(settings.config.meals.find(row => row.moduleId === module.id)?.time || '') + '" min="07:00" max="18:30" required></div>').join('') + '</div><h3 class="section-title mt-4">Bihorarios de captura</h3><p class="small muted">Horas de apertura para ambas líneas. Cada ventana dura 10 minutos. El cierre final abre a las 19:00 y termina a las 19:10.</p><div id="shift-cuts" class="shift-cuts">' + settings.config.cuts.map(value => cutInput(value)).join('') + '</div><button type="button" class="btn btn-sm btn-outline-secondary mt-2" data-add-cut>Añadir bihorario</button><p class="note mt-4 mb-0">Al publicar se ajusta la jornada y las disponibilidades completas a 675 minutos. Se conservan las ausencias y jornadas parciales. Los bihorarios que ya abrieron deben conservar su hora.</p>';
    function cutInput(value = '') { return '<div class="shift-cut-input"><input type="time" class="form-control" data-shift-cut value="' + e(value) + '" aria-label="Hora de apertura del bihorario" min="07:10" max="19:00" required' + (value === '19:00' ? ' readonly' : '') + '>' + (value === '19:00' ? '<span class="small muted">Cierre</span>' : '<button type="button" class="icon-button" data-remove-cut aria-label="Retirar bihorario"><i class="bi bi-x-lg" aria-hidden="true"></i></button>') + '</div>'; }
    const node = S.ui.modal({ title: 'Jornada y bihorarios', submit: 'Publicar horario', body: '<div id="shift-editor">' + body() + '</div>',
      async onSubmit(dialog) {
        const date = dialog.querySelector('#shift-date').value;
        if (date !== settings.date) throw Error('Espera a que termine de cargar la fecha seleccionada.');
        await S.api('/api/progress/calendar', { method: 'PUT', body: JSON.stringify({ dayId, date, version: settings.version, breakTime: dialog.querySelector('#shift-break').value,
          meals: [...dialog.querySelectorAll('[data-meal-module]')].map(input => ({ moduleId: input.dataset.mealModule, time: input.value })), cuts: [...dialog.querySelectorAll('[data-shift-cut]')].map(input => input.value) }) });
        window.dispatchEvent(new CustomEvent('sacop-shift-updated')); S.message('Horario publicado: jornada de 07:00 a 19:00, 675 minutos netos.', false);
      }
    });
    node.classList.add('shift-calendar-dialog');
    node.addEventListener('click', event => {
      if (event.target.closest('[data-add-cut]')) { const last = node.querySelector('[data-shift-cut][readonly]').closest('.shift-cut-input'); last.insertAdjacentHTML('beforebegin', cutInput()); }
      event.target.closest('[data-remove-cut]')?.closest('.shift-cut-input').remove();
    });
    node.addEventListener('change', async event => {
      if (event.target.id !== 'shift-date') return;
      const request=++dateRequest,selectedDate=event.target.value;
      node.querySelector('#modal-submit').disabled = true;
      try { const result = await S.api('/api/progress/calendar?' + new URLSearchParams({ dayId, date: selectedDate })); if(request!==dateRequest)return;settings=result;node.querySelector('#shift-editor').innerHTML = body(); }
      catch (error) { if(request===dateRequest){node.querySelector('#modal-feedback').textContent = error.message; node.querySelector('#modal-feedback').hidden = false;} }
      finally { if(request===dateRequest)node.querySelector('#modal-submit').disabled = false; }
    });
  }
  function summaryHTML(summary) {
    return '<div class="shift-summary-head"><strong>Orden #' + e(summary.orderId) + ' · ' + e(summary.styleCode) + '</strong>' + badge(summary.state) + '<p class="small muted mt-2">Meta: ' + S.number(summary.goal, 0) + ' prendas · Compromiso: ' + e(summary.deadline || 'Por definir') + (summary.deadline ? ' a las 19:00' : '') + '</p>' + (summary.closedAt ? '<p class="small">Concluida: ' + e(instant(summary.closedAt)) + ' · ' + e(summary.closedBy || '') + '</p>' : '') + '</div>' + S.table([
      { label: 'Línea / módulo', render: row => e(S.lineName(row.lineName)) + '<span class="record-subtitle">' + e(row.moduleName) + '</span>' },
      { label: 'Operación', render: row => e(row.name) },
      { label: 'Meta', number: true, render: row => S.number(row.goal, 0) },
      { label: 'Acumulado reportado', number: true, render: row => row.quantity == null ? 'Sin captura' : S.number(row.quantity, 0) },
      { label: 'Pendiente según reporte', number: true, render: row => row.missing == null ? 'Por verificar' : S.number(row.missing, 0) },
      { label: 'Última captura', render: row => e(instant(row.reportedAt)) }
    ], summary.operations || [], 'Información de producción de la orden ' + summary.orderId) + '<p class="small muted mt-3 mb-0">Cantidades del día ' + e(summary.captureDate || '') + '. Las operaciones no se suman como prendas terminadas. Una captura ausente queda por verificar. El cierre lo confirma el coordinador o administrador.</p>';
  }
  function mountOrders(root) {
    let snapshot = null, data = null, sequence = 0, user = null;
    const ready = S.sessionReady.then(session => { user = session.user; });
    function decorate() {
      for (const card of document.querySelectorAll('[data-order-card]')) {
        card.querySelector('.order-commitment')?.remove();
        const id = card.dataset.orderCard, order = snapshot?.orders.find(row => row.id === id), finish = card.querySelector('[data-conclude-order]');
        if (finish) finish.hidden = !user || !canManage(user);
        if (!order || !data) continue;
        if (!order.active) { card.hidden = true; continue; }
        const deadline = data.deadlines.find(row => row.orderId === id), node = document.createElement('div'); node.className = 'order-commitment';
        if(finish){finish.disabled=!deadline||Boolean(document.getElementById('orders-list').inert);finish.title=deadline?'':'Define primero la fecha compromiso.';}
        node.innerHTML = '<span class="small muted">Fecha compromiso · 19:00</span><strong>' + e(deadline?.date || 'Por definir') + '</strong>' + (data.canManage ? '<button class="btn btn-sm btn-link p-0" type="button" data-order-deadline="' + e(id) + '">' + (deadline ? 'Cambiar compromiso' : 'Definir compromiso') + '</button>' : '');
        if (finish) finish.before(node); else card.append(node);
      }
    }
    function render() {
      decorate(); if (!snapshot || !data) return;
      const container=document.getElementById('orders-list');container.querySelector('[data-no-active-orders]')?.remove();if(!snapshot.orders.some(row=>row.active)){const empty=document.createElement('div');empty.dataset.noActiveOrders='';empty.innerHTML=S.empty('No hay órdenes activas en esta jornada.','Consulta sus cierres en el desplegable de órdenes concluidas.');container.append(empty);}
      const legacy = snapshot.orders.filter(order => !order.active && !data.closures.some(row => row.orderId === order.id)).map(order => ({ id: 'legacy-' + order.id, orderId: order.id, state: 'SIN_CIERRE_REGISTRADO', closedAt: null, closedBy: null,
        summary: { orderId: order.id, goal: order.quantity, styleCode: snapshot.styles.find(row => row.id === order.styleId)?.code, state: 'SIN_CIERRE_REGISTRADO', operations: [] } }));
      const rows = [...data.closures, ...legacy]; root.hidden = false;
      root.innerHTML = '<details class="card mt-4"><summary class="card-header">Órdenes concluidas y cierres registrados <span class="badge text-bg-secondary ms-2">' + rows.length + '</span></summary><div>' + S.table([
        { label: 'Orden / estilo', render: row => '<strong>Orden #' + e(row.orderId) + '</strong><span class="record-subtitle">' + e(row.summary.styleCode || '') + '</span>' },
        { label: 'Estado', render: row => badge(row.state) }, { label: 'Fecha y responsable', render: row => e(instant(row.closedAt)) + '<span class="record-subtitle">' + e(row.closedBy || '') + '</span>' },
        { label: 'Información', render: row => '<button class="btn btn-sm btn-outline-primary" type="button" data-closure="' + e(row.id) + '">Ver información</button>' }
      ], rows, 'Órdenes concluidas e historial de sus cierres') + '</div></details>';
      root._closures = rows;
    }
    async function setDay(value) {
      const request = ++sequence; snapshot = value; data = null; await ready; decorate();
      if (!snapshot) { root.hidden = true; return; }
      try { const result = await S.api('/api/days/' + snapshot.day.id + '/order-status'); if (request !== sequence) return;
        if (!Array.isArray(result.deadlines) || !Array.isArray(result.closures)) throw Error('No se pudo consultar el historial de cierres.'); data = result; render();
      } catch (error) { if (request === sequence) { root.hidden = false; root.innerHTML = '<p class="small muted mt-3">' + e(error.message) + '</p>'; } }
    }
    document.getElementById('orders-list').addEventListener('click', event => {
      const button = event.target.closest('[data-order-deadline]'); if (!button || !data?.canManage) return;
      const id = button.dataset.orderDeadline, current = data.deadlines.find(row => row.orderId === id);
      S.ui.modal({ title: 'Fecha compromiso · Orden #' + id, submit: 'Guardar compromiso', body: '<label class="form-label" for="order-commitment-date">Fecha compromiso</label><input id="order-commitment-date" type="date" class="form-control" value="' + e(current?.date || '') + '" required><p class="small muted mt-3 mb-0">El plazo termina a las 19:00 de esta fecha. El cierre posterior quedará registrado con retraso.</p>',
        async onSubmit(dialog) { await S.api('/api/daily-orders/' + id + '/deadline', { method: 'PUT', body: JSON.stringify({ date: dialog.querySelector('#order-commitment-date').value }) }); await setDay(snapshot); S.message('Fecha compromiso guardada.', false); }
      });
    });
    root.addEventListener('click', event => { const button = event.target.closest('[data-closure]'); if (!button) return; const row = root._closures.find(value => value.id === button.dataset.closure); S.ui.modal({ title: 'Información del cierre · Orden #' + row.orderId, readOnly: true, body: summaryHTML(row.summary) }).classList.add('shift-summary-dialog'); });
    return { setDay, decorate };
  }
  async function renderReports(root, date) {
    const session = await S.sessionReady; root.hidden = session.user.role !== 'admin'; if (root.hidden) return;
    try {
      const result = await S.api('/api/progress/day-reports?date=' + encodeURIComponent(date));
      root.innerHTML = '<h2 class="section-title mt-4">Resumen de fin de jornada · 19:10</h2>' + (result.rows.length ? result.rows.map(row => '<details class="card mb-3"><summary class="card-header">' + e(row.dayName) + ' · ' + e(row.date) + (row.seen ? '' : ' · Nuevo') + '</summary><div class="card-body"><div class="metric-grid mb-3">' + S.metric('Concluidas a tiempo', row.summary.completed) + S.metric('Concluidas con retraso', row.summary.lateCompleted) + S.metric('No concluidas', row.summary.notCompleted) + S.metric('Sin compromiso', row.summary.withoutDeadline) + '</div><div class="shift-report-orders">' + row.summary.orders.map(order => '<details class="shift-report-order"><summary>Orden #' + e(order.orderId) + ' · ' + e(order.styleCode) + ' ' + badge(order.state) + '</summary><div class="mt-3">' + summaryHTML(order) + '</div></details>').join('') + '</div>' + (row.seen ? '' : '<button type="button" class="btn btn-sm btn-outline-primary mt-3" data-report-read="' + e(row.id) + '">Marcar informe como leído</button>') + '</div></details>').join('') : S.empty('No hay un informe de fin de jornada para esta fecha.', 'Se genera a las 19:10 con las órdenes, sus compromisos y la producción reportada por línea y módulo.'));
      root.onclick = async event => { const button = event.target.closest('[data-report-read]'); if (!button) return; button.disabled = true; try { await S.api('/api/progress/day-reports/' + button.dataset.reportRead + '/read', { method: 'POST', body: '{}' }); await renderReports(root, date); window.dispatchEvent(new Event('sacop-alerts-updated')); } catch (error) { S.message(error.message); button.disabled = false; } };
    } catch (error) { root.innerHTML = '<p class="small muted">' + e(error.message) + '</p>'; }
  }
  S.shiftTools = { openCalendar, mountOrders, renderReports, canManage, summaryHTML };
})();
