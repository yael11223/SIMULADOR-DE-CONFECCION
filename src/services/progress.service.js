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
const externalRepository = require('../repositories/external-preparations.repository');
const external = require('../utils/external-preparations');
const fail = (status, message) => Object.assign(new Error(message), { status });
const key = row => row.orderId + ':' + row.styleOperationId;
const receivesAlerts = actor => ['admin', 'administrativos'].includes(actor.role);
const capturesProduction = actor => ['admin', 'lideres-linea'].includes(actor?.role);
const authorizesLateCapture = actor => actor?.role === 'admin';
const lateWindowOpen = (period, now) => Boolean(period?.lateCapture && clock.state(period, now) === 'CERRADO'
  && Date.parse(period.lateCapture.authorizedAt) <= now.getTime() && now.getTime() < Date.parse(period.lateCapture.expiresAt));
const captureWindowOpen = (period, now) => Boolean(period && (clock.state(period, now) === 'ABIERTO' || lateWindowOpen(period, now)));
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
  const responsibilities = await externalRepository.responsibilities(null), own = leaders.find(row => row.userId === actor.id);
  const allowed = allowedModules(modules, actor, own, responsibilities);
  return { days, lines: allowedLines(lines, actor, own, responsibilities), modules: allowed,
    assigned: actor.role !== 'lideres-linea' || allowed.length > 0, canCapture: capturesProduction(actor),
    receivesAlerts: receivesAlerts(actor), canAuthorizeLateCapture: authorizesLateCapture(actor), canManageCalendar: shiftCalendar.canManage(actor), today: clock.today(clock.now()), serverTime: clock.now().toISOString(), timeZone: clock.TIME_ZONE };
}
const ownExternal = (responsibilities, actor) => responsibilities.filter(row => row.leaderId === actor.id && row.leaderName);
function allowedModules(modules, actor, own, responsibilities) {
  return modules.filter(module => module.active && (actor.role !== 'lideres-linea' || (module.external
    ? ownExternal(responsibilities, actor).some(row => row.moduleId === module.id)
    : module.id === own?.moduleId)));
}
function allowedLines(lines, actor, own, responsibilities, module) {
  return lines.filter(line => line.active && (actor.role !== 'lideres-linea'
    || (!module?.external && own && (!own.lineId || line.id === own.lineId))
    || ownExternal(responsibilities, actor).some(row => row.lineId === line.id && (!module || row.moduleId === module.id))));
}
function scopedRows(rows, modules, actor, own, responsibilities) {
  if (actor.role !== 'lideres-linea') return rows;
  return rows.filter(row => external.isExternal(modules, row.moduleId)
    ? ownExternal(responsibilities, actor).some(value => key(value) === key(row) && value.lineId === row.lineId && value.moduleId === row.moduleId)
    : row.moduleId === own?.moduleId && (!own.lineId || row.lineId === own.lineId));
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
  const plan = workloads.activeProjection(snapshot, records, { dayId: snapshot.day.id });
  const activeStyles = new Set(snapshot.styles.filter(row => row.active).map(row => row.id));
  const orders = new Map(snapshot.orders.filter(row => row.active && activeStyles.has(row.styleId)).map(row => [row.id, row]));
  const steps = new Map(snapshot.operations.filter(row => row.active && (moduleId == null || row.areaId === moduleId)).map(row => [row.id, row]));
  const styles = new Map(snapshot.styles.map(row => [row.id, row]));
  return plan.operations.filter(row => orders.has(row.orderId) && steps.has(row.styleOperationId)).map(row => {
    const order = orders.get(row.orderId), step = steps.get(row.styleOperationId), style = styles.get(order.styleId);
    const saved = snapshot.routes.some(route => route.active && route.orderId === row.orderId && route.styleOperationId === row.styleOperationId);
    return { orderId: row.orderId, poNumber: order.poNumber || null, styleOperationId: row.styleOperationId, operationId: row.operationId, startedAt: order.startedAt || null,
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
  const own = leaders.find(row => row.userId === actor.id), responsibilities = await externalRepository.responsibilities(input.dayId, scope);
  const allowed = allowedModules(allModules, actor, own, responsibilities);
  if (actor.role === 'lideres-linea' && (!allowed.length || input.moduleId && !allowed.some(row => row.id === input.moduleId))) throw fail(403, 'Solo puedes capturar tu módulo y las Preparaciones externas que te asignaron.');
  const moduleId = input.moduleId || allowed[0]?.id;
  if (!moduleId || !allowed.some(row => row.id === moduleId)) throw failure('Selecciona un módulo de producción activo.');
  const activeLines = allowedLines(snapshot.modules, actor, own, responsibilities, allowed.find(module => module.id === moduleId)), lineId = input.lineId || activeLines[0]?.id;
  if (input.lineId && !snapshot.modules.some(row => row.active && row.id === input.lineId)) throw failure('Selecciona una línea de producción activa.');
  if (actor.role === 'lideres-linea' && input.lineId && !activeLines.some(row => row.id === input.lineId)) throw fail(403, 'Solo puedes capturar las operaciones y líneas que tienes asignadas.');
  if (!lineId || !activeLines.some(row => row.id === lineId)) throw failure('Selecciona una línea de producción activa.');
  const records = await admin.data(scope), allRows = scopedRows(operations(snapshot, records, moduleId), allModules, actor, own, responsibilities), rows = allRows.filter(row => row.lineId === lineId);
  const originalPeriods = await ensurePeriods(scope, snapshot, input.date), captures = await repository.captures(input.dayId, input.date, scope);
  const authorizations = await repository.lateAuthorizations(input.dayId, input.date, scope);
  const periods = originalPeriods.map(period => ({ ...period, lateCapture: authorizations.find(row => row.periodId === period.id && row.moduleId === moduleId && row.lineId === lineId) || null }));
  const calendar = await shiftRepository.calendar(input.dayId, input.date, scope);
  const now = clock.now();
  const revision = createHash('sha256').update(JSON.stringify({ actor: actor.id, date: input.date, dayId: input.dayId, moduleId, lineId, own: own?.assignedAt, external: ownExternal(responsibilities, actor), active: snapshot.day.active, rows })).digest('hex');
  const exposed = rows.map(row => ({ ...row, reports: captures.filter(capture => key(capture) === key(row) && capture.moduleId === moduleId && capture.lineId === lineId).map(capture => ({ periodId: capture.periodId, periodNumber: capture.periodNumber, quantity: capture.quantity, version: capture.version, capturedBy: capture.capturedBy, updatedAt: capture.updatedAt, workers: parse(capture.workersJSON),
    lateCapture: capture.authorizationId ? { id: capture.authorizationId, authorizedBy: capture.authorizedBy, reason: capture.authorizationReason, authorizedAt: capture.authorizedAt, expiresAt: capture.authorizationExpiresAt } : null })) }));
  return { date: input.date, day: { ...snapshot.day, minutes: periods[0]?.duration || snapshot.day.minutes }, modules: allowed, moduleId,
    moduleName: allowed.find(row => row.id === moduleId).name, lineId, lineName: activeLines.find(row => row.id === lineId).name,
    lines: activeLines.map(line => ({ id: line.id, name: line.name, operationCount: allRows.filter(row => row.lineId === line.id).length })),
    unassignedLineCount: allRows.filter(row => row.lineId == null).length, calendar: calendar?.config || null, scheduleReady: periods.some(row => row.id), revision, serverTime: now.toISOString(), timeZone: clock.TIME_ZONE,
    canCapture: capturesProduction(actor) && snapshot.day.active && input.date === clock.today(now), operations: exposed,
    canAuthorizeLateCapture: authorizesLateCapture(actor) && snapshot.day.active && input.date === clock.today(now),
    progress: productionReport.build(exposed, referencePeriods(periods, input.date, calendar, moduleId, Boolean(calendar) || periods.some(row => row.id)), calendar ? '675' : periods[0]?.duration || snapshot.day.minutes, now, calendar?.config),
    periods: periods.map(period => { const reported = exposed.filter(row => row.reports.some(report => report.periodId === period.id)).length;
      const expected = exposed.filter(row => !row.startedAt || Date.parse(row.startedAt) < Date.parse(period.closesAt)).length;
      return { ...period, state: clock.state(period, now), expected, reported, pending: expected - reported, complete: expected > 0 && reported === expected }; }) };
}
async function context(input, actor) {
  const value = validate.selection(input);
  if (value.date > clock.today(clock.now())) throw failure('No se puede capturar una fecha futura.');
  return repository.transaction(value.dayId, scope => build(scope, value, actor));
}
async function reminders(actor) {
  if (actor?.role !== 'lideres-linea') throw fail(403, 'Los recordatorios de bihorarios corresponden al líder de línea.');
  const now = clock.now(), date = clock.today(now);
  const rows = await repository.transaction(null, async scope => {
    const modules = (await repository.modules(scope)).filter(row => row.active), own = (await repository.leaders(scope)).find(row => row.userId === actor.id);
    const responsibilities = await externalRepository.responsibilities(null, scope);
    if (!own && !ownExternal(responsibilities, actor).length) return [];
    const records = await admin.data(scope), result = [];
    for (const day of await repository.days(scope)) {
      const snapshot = await daily.snapshot(day.id, scope); if (!snapshot?.day.active) continue;
      const assigned = responsibilities.filter(row => row.dayId === day.id);
      const operationsForLeader = scopedRows(operations(snapshot, records, null), modules, actor, own, assigned)
        .filter(row => modules.some(module => module.id === row.moduleId) && snapshot.modules.some(line => line.active && line.id === row.lineId));
      if (!operationsForLeader.length) continue;
      let periods = await repository.periods(day.id, date, scope);
      if (!periods.length) {
        const calendar = await shiftRepository.calendar(day.id, date, scope);
        if (!calendar) continue; // Do not invent a schedule or publish capture windows from this read.
        periods = shiftCalendar.periods(date, calendar.config);
      }
      const captures = await repository.captures(day.id, date, scope), groups = new Map();
      for (const row of operationsForLeader) {
        const groupKey = row.moduleId + ':' + row.lineId;
        if (!groups.has(groupKey)) groups.set(groupKey, []);
        groups.get(groupKey).push(row);
      }
      for (const period of periods.filter(row => Date.parse(row.closesAt) > now.getTime())) for (const group of groups.values()) {
        const first = group[0], reported = group.filter(row => captures.some(capture => period.id && capture.periodId === period.id && capture.moduleId === first.moduleId && capture.lineId === first.lineId && key(capture) === key(row))).length;
        result.push({ key: [day.id, date, period.opensAt, first.moduleId, first.lineId].join('|'),
          dayId: day.id, dayName: day.name, date, moduleId: first.moduleId,
          moduleName: modules.find(module => module.id === first.moduleId).name, lineId: first.lineId, lineName: first.lineName,
          number: period.number, final: Boolean(period.final), opensAt: period.opensAt, closesAt: period.closesAt,
          operationCount: group.length, reported, complete: reported === group.length });
      }
    }
    return result.sort((a, b) => Date.parse(a.opensAt) - Date.parse(b.opensAt) || a.key.localeCompare(b.key));
  });
  return { date, serverTime: now.toISOString(), leadMinutes: 10, rows };
}
async function overview(input, actor) {
  const value = validate.overview(input);
  return repository.transaction(value.dayId, async scope => {
    const snapshot = await daily.snapshot(value.dayId, scope);
    if (!snapshot) throw fail(404, 'La jornada ya no existe.');
    const now = clock.now(), date = clock.today(now);
    const own = (await repository.leaders(scope)).find(row => row.userId === actor.id), responsibilities = await externalRepository.responsibilities(value.dayId, scope);
    if (actor.role === 'lideres-linea' && !own && !ownExternal(responsibilities, actor).length) throw fail(403, 'Tu cuenta todavía no tiene operaciones a cargo.');
    const lines=allowedLines(snapshot.modules, actor, own, responsibilities),lineId=value.lineId||lines[0]?.id;
    if (actor.role === 'lideres-linea' && value.lineId && snapshot.modules.some(row => row.active && row.id === value.lineId) && !lines.some(row => row.id === value.lineId)) throw fail(403, 'Solo puedes consultar las operaciones y líneas que tienes asignadas.');
    if(!lineId||!lines.some(row=>row.id===lineId))throw failure('Selecciona una línea de producción activa.');
    const modules = allowedModules(await repository.modules(scope), actor, own, responsibilities).filter(module => !module.external || external.inUse(snapshot, module.id));
    const allRows = scopedRows(operations(snapshot, await admin.data(scope), null), modules, actor, own, responsibilities).filter(row => modules.some(module => module.id === row.moduleId));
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
      modules: modules.filter(module => !module.external || rows.some(row => row.moduleId === module.id)).map(module => ({ id: module.id, name: module.name, ...productionReport.build(exposed.filter(row => row.moduleId === module.id),
        referencePeriods(periods, date, calendar, module.id, Boolean(calendar) || stored.length > 0), calendar ? '675' : minutes, now, calendar?.config) })) };
  });
}
async function save(input, actor) {
  if (!capturesProduction(actor)) throw fail(403, 'La captura de producción corresponde al Líder de línea o al Administrador.');
  const value = validate.capture(input);
  return repository.transaction(value.dayId, async scope => {
    const data = await build(scope, value, actor), period = data.periods.find(row => row.id === value.periodId);
    if (!data.canCapture || !captureWindowOpen(period, clock.now())) throw fail(409, 'El corte está cerrado. Solo puedes capturar durante sus primeros 10 minutos o con una autorización vigente del Administrador.');
    if (data.revision !== value.revision) throw fail(409, 'Las operaciones o sus responsables cambiaron. Actualiza antes de capturar.');
    for (const item of value.operations) {
      const row = data.operations.find(row => key(row) === key(item));
      if (!row) throw fail(403, 'La operación no está activa en una orden de la línea y el módulo seleccionados.');
      if (row.startedAt && Date.parse(row.startedAt) >= Date.parse(period.closesAt)) throw fail(409, 'La PO inició después de este bihorario. No se puede capturar en un corte anterior.');
      const current = row.reports.find(report => report.periodId === period.id);
      if ((current?.version ?? null) !== item.version) throw fail(409, 'La captura cambió en otra ventana. Actualiza antes de guardar.');
      const before = row.reports.filter(report => report.periodNumber < period.number), after = row.reports.filter(report => report.periodNumber > period.number);
      if (before.some(report => BigInt(item.quantity) < BigInt(report.quantity)) || after.some(report => BigInt(item.quantity) > BigInt(report.quantity))) throw failure('El total acumulado de ' + row.name + ' debe respetar las cantidades de los otros cortes del día.');
    }
    for (const item of value.operations) {
      const row = data.operations.find(row => key(row) === key(item));
      await repository.saveCapture(scope, period.id, { ...item, moduleId: data.moduleId, lineId: row.lineId, workers: row.workers, authorizationId: lateWindowOpen(period, clock.now()) ? period.lateCapture.id : null }, actor.id);
    }
    const context = await build(scope, value, actor);
    if (!captureWindowOpen(period, clock.now())) throw fail(409, 'La ventana terminó antes de completar el guardado. No se registraron cambios.');
    return { saved: true, count: value.operations.length, context };
  });
}
async function authorizeLateCapture(input, actor) {
  if (!authorizesLateCapture(actor)) throw fail(403, 'Solo el Administrador puede autorizar capturas fuera de horario.');
  const value = validate.lateCapture(input);
  if (value.date !== clock.today(clock.now())) throw failure('Solo puedes autorizar bihorarios del día actual.');
  return repository.transaction(value.dayId, async scope => {
    const current = await repository.user(actor.id, scope);
    if (!current?.active || current.role !== 'admin') throw fail(403, 'Solo un Administrador activo puede autorizar capturas fuera de horario.');
    const snapshot = await daily.snapshot(value.dayId, scope);
    if (!snapshot) throw fail(404, 'La jornada ya no existe.');
    if (!snapshot.day.active) throw fail(409, 'La jornada debe estar activa para autorizar una captura.');
    const data = await build(scope, value, actor), period = data.periods.find(row => row.id === value.periodId), now = clock.now();
    if (!data.canAuthorizeLateCapture || !period || clock.state(period, now) !== 'CERRADO' || !period.expected) throw fail(409, 'Selecciona un bihorario cerrado con operaciones activas de este módulo y línea.');
    if (data.revision !== value.revision) throw fail(409, 'Las operaciones o sus responsables cambiaron. Actualiza antes de autorizar.');
    if (lateWindowOpen(period, now)) throw fail(409, 'Este bihorario ya tiene una autorización vigente. No se amplió su vencimiento.');
    await repository.saveLateAuthorization(scope, { ...value, authorizedAt: now.toISOString(), expiresAt: new Date(now.getTime() + 10 * 60000).toISOString() }, actor.id);
    return { authorized: true, minutes: 10, context: await build(scope, value, actor) };
  });
}
async function scanAlerts() {
  const date = clock.today(clock.now());
  const result = await repository.transaction(null, async scope => {
    const primary = await repository.leaders(scope), accounts = await externalRepository.leaders(scope);
    const leaders = accounts.map(account => ({ ...account, ...primary.find(row => row.userId === account.userId) }));
    if (!leaders.length) return { created: 0 };
    const modules = await repository.modules(scope), days = await repository.days(scope), records = await admin.data(scope), targets = [];
    for (const day of days.sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : 1)) {
      await repository.lockDay(scope, day.id);
      const snapshot = await daily.snapshot(day.id, scope); if (!snapshot?.day.active) continue;
      const periods = await ensurePeriods(scope, snapshot, date), captures = await repository.captures(day.id, date, scope);
      const responsibilities = await externalRepository.responsibilities(day.id, scope);
      const allRows = operations(snapshot, records, null).filter(row => snapshot.modules.some(line => line.active && line.id === row.lineId) && modules.some(module => module.active && module.id === row.moduleId));
      for (const leader of leaders) {
        const actor = { id: leader.userId, role: 'lideres-linea' }, rows = scopedRows(allRows, modules, actor, leader, responsibilities);
        if (!rows.length) continue;
        for (const period of periods.filter(row => row.id && clock.state(row, clock.now()) === 'CERRADO')) {
          const missing = rows.filter(row => {
            if (row.startedAt && Date.parse(row.startedAt) >= Date.parse(period.closesAt)) return false;
            const assignedAt = external.isExternal(modules, row.moduleId) ? ownExternal(responsibilities, actor).find(value => key(value) === key(row) && value.lineId === row.lineId)?.assignedAt : leader.assignedAt;
            return Date.parse(assignedAt) < Date.parse(period.closesAt) && !captures.some(capture => capture.periodId === period.id && capture.moduleId === row.moduleId && capture.lineId === row.lineId && key(capture) === key(row) && capture.onTime !== false);
          }).map(row => ({ dayId: day.id, orderId: row.orderId, styleOperationId: row.styleOperationId, moduleId: row.moduleId,
            moduleName: modules.find(module => module.id === row.moduleId)?.name, lineId: row.lineId, lineName: row.lineName, code: row.code, name: row.name, styleCode: row.styleCode, poNumber: row.poNumber }));
          if (missing.length) {
            const previous = targets.find(value => value.leader.userId === leader.userId && value.period.opensAt === period.opensAt);
            if (previous) previous.missing.push(...missing);
            else targets.push({ leader: { ...leader, moduleId: leader.moduleId || missing[0].moduleId }, period, missing });
          }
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
module.exports = { metadata, context, reminders, overview, save, authorizeLateCapture, moduleSettings, saveModule, scanAlerts, alerts, readAlerts, productionRows: operations };
