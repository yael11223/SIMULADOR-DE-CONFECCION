const { createHash } = require('node:crypto');
const repository = require('../repositories/progress.repository');
const daily = require('../repositories/daily.repository');
const admin = require('./admin.service');
const workloads = require('./worker-load.service');
const validate = require('../validators/progress');
const { integer, date: validDate, failure } = require('../validators/input');
const clock = require('../utils/production-clock');
const shiftRepository = require('../repositories/shift.repository');
const shiftCalendar = require('./shift-calendar.service');
const productionReport = require('./progress-overview.service');
const fail = (status, message) => Object.assign(new Error(message), { status });
const key = row => row.orderId + ':' + row.styleOperationId;
const receivesAlerts = actor => ['admin', 'administrativos'].includes(actor.role);
const parse = value => JSON.parse(value || '[]');

function referencePeriods(periods, date, calendar, moduleId, ready) {
  return periods.map(period => {
    if (!ready) return { ...period, referenceAvailable: false };
    if (!calendar) return period;
    const workedMinutes = shiftCalendar.worked(date, period.opensAt, calendar.config, moduleId);
    return { ...period, workedMinutes, referenceAvailable: workedMinutes != null };
  });
}

async function moduleSettings(userId) {
  userId = integer(userId);
  const user = await repository.user(userId);
  if (!user) throw fail(404, 'La cuenta ya no existe.');
  if (user.role !== 'lideres-linea') throw failure('Selecciona una cuenta de Líderes de línea.');
  return { user, modules: (await repository.modules()).filter(row => row.active),lines:(await repository.lines()).filter(row=>row.active) };
}
async function saveModule(userId, input, actor) {
  if (actor.role !== 'admin') throw fail(403, 'Solo el administrador puede asignar módulos a los líderes.');
  userId = integer(userId); const value = validate.moduleAssignment(input);
  return repository.transaction(null, async scope => {
    const user = await repository.user(userId, scope), modules = await repository.modules(scope);
    if (!user || !user.active || user.role !== 'lideres-linea') throw failure('Selecciona una cuenta activa de Líderes de línea.');
    if (value.moduleId && !modules.some(row => row.id === value.moduleId && row.active)) throw failure('Selecciona un módulo de producción activo.');
    const lineId=value.moduleId?(Object.hasOwn(input,'lineId')?value.lineId:user.lineId||null):null;
    if(lineId&&!(await repository.lines(scope)).some(row=>row.active&&row.id===lineId))throw failure('Selecciona una línea de producción activa.');
    await repository.saveModule(scope, userId, value.moduleId, actor.id,lineId);
    return { saved: true, moduleId: value.moduleId,lineId };
  });
}
async function metadata(actor) {
  const [days, modules, lines, leaders] = await Promise.all([repository.days(), repository.modules(), repository.lines(), repository.leaders()]);
  const own = leaders.find(row => row.userId === actor.id);
  return { days, lines: lines.filter(row => row.active && (actor.role!=='lideres-linea'||!own?.lineId||row.id===own.lineId)), modules: modules.filter(row => row.active && (actor.role !== 'lideres-linea' || row.id === own?.moduleId)),
    assigned: actor.role !== 'lideres-linea' || Boolean(own), canCapture: actor.role === 'lideres-linea',
    receivesAlerts: receivesAlerts(actor), canManageCalendar: shiftCalendar.canManage(actor), today: clock.today(clock.now()), serverTime: clock.now().toISOString(), timeZone: clock.TIME_ZONE };
}
async function ensurePeriods(scope, snapshot, date) {
  let rows = await repository.periods(snapshot.day.id, date, scope);
  const calendar = await shiftRepository.calendar(snapshot.day.id, date, scope);
  if (!rows.length && calendar && date === clock.today(clock.now()) && snapshot.day.active && snapshot.orders.some(order => order.active)) {
    await repository.createPeriods(scope, snapshot.day.id, date, shiftCalendar.periods(date, calendar.config));
    rows = await repository.periods(snapshot.day.id, date, scope);
  }
  return rows.length ? rows : (calendar ? shiftCalendar.periods(date, calendar.config) : shiftCalendar.periods(date, { cuts: ['09:00', '11:00', '13:00', '15:00', '17:00', '19:00'] })).map(row => ({ ...row, id: null }));
}
function operations(snapshot, records, moduleId) {
  if (!snapshot.orders.some(row => row.active)) return [];
  const plan = workloads.build(snapshot, records, { dayId: snapshot.day.id });
  const activeStyles = new Set(snapshot.styles.filter(row => row.active).map(row => row.id));
  const orders = new Map(snapshot.orders.filter(row => row.active && activeStyles.has(row.styleId)).map(row => [row.id, row]));
  const steps = new Map(snapshot.operations.filter(row => row.active && (moduleId == null || row.areaId === moduleId)).map(row => [row.id, row]));
  const styles = new Map(snapshot.styles.map(row => [row.id, row]));
  return plan.operations.filter(row => orders.has(row.orderId) && steps.has(row.styleOperationId)).map(row => {
    const order = orders.get(row.orderId), step = steps.get(row.styleOperationId), style = styles.get(order.styleId);
    const saved = snapshot.routes.some(route => route.active && route.orderId === row.orderId && route.styleOperationId === row.styleOperationId);
    return { orderId: row.orderId, styleOperationId: row.styleOperationId, operationId: row.operationId,
      moduleId: step.areaId, lineId: row.moduleId, lineName: snapshot.modules.find(line => line.id === row.moduleId)?.name || 'Línea por definir',
      styleCode: style.code, styleName: style.name, sequence: step.sequence, code: step.code, name: step.name, goal: String(order.quantity),
      responsibilitySource: saved ? 'ASIGNACION_ORDEN' : 'DISTRIBUCION_HABITUAL',
      workers: row.assigned.filter(person => snapshot.workers.some(worker => worker.id === person.workerId && worker.active)).map(person => ({ id: person.workerId, name: person.name })).sort((a, b) => a.id.localeCompare(b.id)) };
  });
}
async function build(scope, input, actor) {
  const snapshot = await daily.snapshot(input.dayId, scope);
  if (!snapshot) throw fail(404, 'La jornada ya no existe.');
  const allModules = (await repository.modules(scope)).filter(row => row.active), leaders = await repository.leaders(scope);
  const own = leaders.find(row => row.userId === actor.id);
  if (actor.role === 'lideres-linea' && (!own || input.moduleId && input.moduleId !== own.moduleId)) throw fail(403, 'Solo puedes capturar las operaciones del módulo que tienes asignado.');
  const allowed = actor.role === 'lideres-linea' ? allModules.filter(row => row.id === own.moduleId) : allModules;
  const moduleId = input.moduleId || allowed[0]?.id;
  if (!moduleId || !allowed.some(row => row.id === moduleId)) throw failure('Selecciona un módulo de producción activo.');
  if(actor.role==='lideres-linea'&&own.lineId&&input.lineId&&own.lineId!==input.lineId)throw fail(403,'Solo puedes capturar la línea que tienes asignada.');
  const activeLines = snapshot.modules.filter(row => row.active&&(actor.role!=='lideres-linea'||!own.lineId||row.id===own.lineId)), lineId = input.lineId || activeLines[0]?.id;
  if (!lineId || !activeLines.some(row => row.id === lineId)) throw failure('Selecciona una línea de producción activa.');
  const records = await admin.data(scope), allRows = operations(snapshot, records, moduleId), rows = allRows.filter(row => row.lineId === lineId);
  const periods = await ensurePeriods(scope, snapshot, input.date), captures = await repository.captures(input.dayId, input.date, scope);
  const calendar = await shiftRepository.calendar(input.dayId, input.date, scope);
  const now = clock.now();
  const revision = createHash('sha256').update(JSON.stringify({ actor: actor.id, date: input.date, dayId: input.dayId, moduleId, lineId, own: own?.assignedAt, active: snapshot.day.active, rows })).digest('hex');
  const exposed = rows.map(row => ({ ...row, reports: captures.filter(capture => key(capture) === key(row) && capture.moduleId === moduleId && capture.lineId === lineId).map(capture => ({ periodId: capture.periodId, periodNumber: capture.periodNumber, quantity: capture.quantity, version: capture.version, capturedBy: capture.capturedBy, updatedAt: capture.updatedAt, workers: parse(capture.workersJSON) })) }));
  return { date: input.date, day: { ...snapshot.day, minutes: periods[0]?.duration || snapshot.day.minutes }, modules: allowed, moduleId,
    moduleName: allowed.find(row => row.id === moduleId).name, lineId, lineName: activeLines.find(row => row.id === lineId).name,
    lines: activeLines.map(line => ({ id: line.id, name: line.name, operationCount: allRows.filter(row => row.lineId === line.id).length })),
    unassignedLineCount: allRows.filter(row => row.lineId == null).length, calendar: calendar?.config || null, scheduleReady: periods.some(row => row.id), revision, serverTime: now.toISOString(), timeZone: clock.TIME_ZONE,
    canCapture: actor.role === 'lideres-linea' && snapshot.day.active && input.date === clock.today(now), operations: exposed,
    progress: productionReport.build(exposed, referencePeriods(periods, input.date, calendar, moduleId, Boolean(calendar) || periods.some(row => row.id)), calendar ? '675' : periods[0]?.duration || snapshot.day.minutes, now),
    periods: periods.map(period => { const reported = exposed.filter(row => row.reports.some(report => report.periodId === period.id)).length;
      return { ...period, state: clock.state(period, now), expected: rows.length, reported, pending: rows.length - reported, complete: rows.length > 0 && reported === rows.length }; }) };
}
async function context(input, actor) {
  const value = validate.selection(input);
  if (value.date > clock.today(clock.now())) throw failure('No se puede capturar una fecha futura.');
  return repository.transaction(value.dayId, scope => build(scope, value, actor));
}
async function overview(input, actor) {
  const value = validate.overview(input);
  return repository.transaction(value.dayId, async scope => {
    const snapshot = await daily.snapshot(value.dayId, scope);
    if (!snapshot) throw fail(404, 'La jornada ya no existe.');
    const now = clock.now(), date = clock.today(now);
    const own = (await repository.leaders(scope)).find(row => row.userId === actor.id);
    if (actor.role === 'lideres-linea' && !own) throw fail(403, 'Tu cuenta todavía no tiene un módulo a cargo.');
    if(actor.role==='lideres-linea'&&own.lineId&&value.lineId&&own.lineId!==value.lineId)throw fail(403,'Solo puedes consultar la línea que tienes asignada.');
    const lines=snapshot.modules.filter(row=>row.active&&(actor.role!=='lideres-linea'||!own.lineId||row.id===own.lineId)),lineId=value.lineId||lines[0]?.id;
    if(!lineId||!lines.some(row=>row.id===lineId))throw failure('Selecciona una línea de producción activa.');
    const modules = (await repository.modules(scope)).filter(row => row.active && (actor.role !== 'lideres-linea' || row.id === own.moduleId));
    const allRows = operations(snapshot, await admin.data(scope), null).filter(row => modules.some(module => module.id === row.moduleId));
    const rows = allRows.filter(row => row.lineId === lineId);
    const stored = await repository.periods(value.dayId, date, scope);
    const calendar = await shiftRepository.calendar(value.dayId, date, scope);
    const periods = stored.length ? stored : calendar ? shiftCalendar.periods(date, calendar.config) : shiftCalendar.periods(date, {cuts:['09:00','11:00','13:00','15:00','17:00','19:00']}).map(row=>({...row,referenceAvailable:false}));
    const captures = await repository.captures(value.dayId, date, scope), minutes = periods[0]?.duration || snapshot.day.minutes;
    const exposed = rows.map(row => ({ ...row, reports: captures.filter(capture => capture.orderId === row.orderId && capture.styleOperationId === row.styleOperationId && capture.moduleId === row.moduleId && capture.lineId === lineId) }));
    return { date, serverTime: now.toISOString(), timeZone: clock.TIME_ZONE, dayId: value.dayId, lineId,
      lineName: lines.find(row => row.id === lineId).name, active: snapshot.day.active,
      lines: lines.map(line => ({ id: line.id, name: line.name, operationCount: allRows.filter(row => row.lineId === line.id).length })),
      unassignedLineCount: allRows.filter(row => row.lineId == null).length,
      calendar: calendar?.config || null, scheduleReady: stored.length>0||Boolean(calendar),
      modules: modules.map(module => ({ id: module.id, name: module.name, ...productionReport.build(exposed.filter(row => row.moduleId === module.id),
        referencePeriods(periods, date, calendar, module.id, Boolean(calendar) || stored.length > 0), calendar ? '675' : minutes, now) })) };
  });
}
async function save(input, actor) {
  if (actor.role !== 'lideres-linea') throw fail(403, 'La captura de producción corresponde al líder del módulo.');
  const value = validate.capture(input);
  return repository.transaction(value.dayId, async scope => {
    const data = await build(scope, value, actor), period = data.periods.find(row => row.id === value.periodId);
    if (!data.canCapture || !period || clock.state(period, clock.now()) !== 'ABIERTO') throw fail(409, 'El corte está cerrado. Solo puedes capturar durante sus primeros 10 minutos.');
    if (data.revision !== value.revision) throw fail(409, 'Las operaciones o sus responsables cambiaron. Actualiza antes de capturar.');
    for (const item of value.operations) {
      const row = data.operations.find(row => key(row) === key(item));
      if (!row) throw fail(403, 'La operación no está activa en una orden de la línea y el módulo seleccionados.');
      const current = row.reports.find(report => report.periodId === period.id);
      if ((current?.version ?? null) !== item.version) throw fail(409, 'La captura cambió en otra ventana. Actualiza antes de guardar.');
      const before = row.reports.filter(report => report.periodNumber < period.number), after = row.reports.filter(report => report.periodNumber > period.number);
      if (before.some(report => BigInt(item.quantity) < BigInt(report.quantity)) || after.some(report => BigInt(item.quantity) > BigInt(report.quantity))) throw failure('El total acumulado de ' + row.name + ' debe respetar las cantidades de los otros cortes del día.');
    }
    for (const item of value.operations) {
      const row = data.operations.find(row => key(row) === key(item));
      await repository.saveCapture(scope, period.id, { ...item, moduleId: data.moduleId, lineId: row.lineId, workers: row.workers }, actor.id);
    }
    const context = await build(scope, value, actor);
    if (clock.state(period, clock.now()) !== 'ABIERTO') throw fail(409, 'La ventana terminó antes de completar el guardado. No se registraron cambios.');
    return { saved: true, count: value.operations.length, context };
  });
}
async function scanAlerts() {
  const date = clock.today(clock.now());
  const result = await repository.transaction(null, async scope => {
    const leaders = await repository.leaders(scope); if (!leaders.length) return { created: 0 };
    const days = await repository.days(scope), records = await admin.data(scope), targets = [];
    for (const day of days.sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : 1)) {
      await repository.lockDay(scope, day.id);
      const snapshot = await daily.snapshot(day.id, scope); if (!snapshot?.day.active) continue;
      const periods = await ensurePeriods(scope, snapshot, date), captures = await repository.captures(day.id, date, scope);
      const grouped = new Map();
      for (const leader of leaders) {
        if (!grouped.has(leader.moduleId)) grouped.set(leader.moduleId, operations(snapshot, records, leader.moduleId).filter(row => snapshot.modules.some(line => line.active && line.id === row.lineId)));
        const rows = grouped.get(leader.moduleId).filter(row=>!leader.lineId||row.lineId===leader.lineId); if (!rows.length) continue;
        for (const period of periods.filter(row => row.id && clock.state(row, clock.now()) === 'CERRADO' && Date.parse(leader.assignedAt) < Date.parse(row.closesAt))) {
          const missing = rows.filter(row => !captures.some(capture => capture.periodId === period.id && capture.moduleId === leader.moduleId && capture.lineId === row.lineId && key(capture) === key(row))).map(row => ({ orderId: row.orderId, styleOperationId: row.styleOperationId, lineId: row.lineId, lineName: row.lineName, code: row.code, name: row.name, styleCode: row.styleCode }));
          if (missing.length) targets.push({ leader, period, missing });
        }
      }
    }
    targets.sort((a, b) => Date.parse(a.period.opensAt) - Date.parse(b.period.opensAt) || a.leader.userId.localeCompare(b.leader.userId));
    let created = 0;
    for (const target of targets) {
      const { leader, period, missing } = target;
      if (await repository.findAlert(scope, date, leader.userId, period.opensAt)) continue;
      const ordinal = (await repository.alertCount(scope, date, leader.userId)) + 1;
      await repository.insertAlert(scope, { periodId: period.id, date, userId: leader.userId, moduleId: leader.moduleId, opensAt: period.opensAt, ordinal, missing }); created++;
    }
    return { created };
  });
  await require('./order-lifecycle.service').scanEndOfDay();
  return result;
}
async function alerts(date, actor) {
  if (!receivesAlerts(actor)) throw fail(403, 'Las alertas de captura corresponden al Coordinador de área y al Administrador.');
  date = validDate(date || clock.today(clock.now()));
  const rows = (await repository.alerts(date, actor)).map(row => ({ ...row, seen: Boolean(row.seen), missing: parse(row.missingJSON), missingJSON: undefined }));
  return { date, rows, unread: rows.filter(row => !row.seen).length, serverTime: clock.now().toISOString() };
}
async function readAlerts(input, actor) {
  if (!receivesAlerts(actor)) throw fail(403, 'No tienes acceso a estas alertas.');
  const ids = validate.readAlerts(input);
  return repository.transaction(null, async scope => {
    for (const id of ids) {
      const alert = await repository.alertById(id, scope);
      if (!alert || actor.role === 'admin' && !alert.escalated) throw fail(403, 'No tienes acceso a esta alerta.');
      await repository.readAlert(scope, id, actor.id);
    }
    return { read: true };
  });
}
module.exports = { metadata, context, overview, save, moduleSettings, saveModule, scanAlerts, alerts, readAlerts, productionRows: operations };
