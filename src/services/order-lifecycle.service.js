const repository = require('../repositories/shift.repository');
const progressRepository = require('../repositories/progress.repository');
const daily = require('../repositories/daily.repository');
const admin = require('./admin.service');
const clock = require('../utils/production-clock');
const shift = require('./shift-calendar.service');
const queue = require('./order-queue.service');
const { object, date: validDate } = require('../validators/input');
const { big } = require('../validators/daily');
const fail = (status, message) => Object.assign(Error(message), { status });
const authorized = actor => { if (!shift.canManage(actor)) throw fail(403, 'Solo el Coordinador de área y el Administrador pueden definir compromisos y concluir órdenes.'); };
const end = date => shift.at(date, 1140).getTime();

async function list(dayId, actor) {
  dayId = big(dayId);
  const [deadlines, closures] = await Promise.all([repository.deadlines(dayId), repository.closures(dayId)]);
  return { dayId, canManage: shift.canManage(actor), deadlines, closures, serverTime: clock.now().toISOString() };
}
async function deadline(orderId, input, actor) {
  authorized(actor); object(input, ['date']); orderId = big(orderId); const date = validDate(input.date);
  const dayId = await daily.orderDay(orderId); if (!dayId) throw fail(404, 'La orden ya no existe.');
  return progressRepository.transaction(dayId, async scope => {
    const snapshot = await daily.snapshot(dayId, scope), order = snapshot?.orders.find(row => row.id === orderId);
    if (!order?.active && !order?.waiting) throw fail(409, 'Solo puedes definir el compromiso de una PO activa o en espera.');
    await repository.saveDeadline(orderId, date, actor.id, scope);
    return { saved: true, date, deadlineTime: '19:00' };
  });
}
function orderSummary(snapshot, order, rows, captures, date, deadline, closed) {
  const style = snapshot.styles.find(row => row.id === order.styleId);
  return { orderId: order.id, poNumber: order.poNumber || null, styleCode: style?.code || '', styleName: style?.name || '', goal: order.quantity,
    lines: order.moduleIds.map(id => ({ id, name: snapshot.modules.find(row => row.id === id)?.name || 'Línea por definir' })),
    deadline: deadline || null, state: closed ? closed.state : !deadline ? 'SIN_COMPROMISO' : end(deadline) < clock.now().getTime() ? 'NO_CONCLUIDO' : 'EN_PROCESO',
    closedAt: closed?.closedAt || null, closedBy: closed?.closedBy || null, captureDate: date,
    operations: rows.filter(row => row.orderId === order.id).map(row => {
      const report = captures.filter(value => value.orderId === order.id && value.styleOperationId === row.styleOperationId && value.lineId === row.lineId && value.moduleId === row.moduleId).sort((a, b) => b.periodNumber - a.periodNumber)[0];
      return { moduleId: row.moduleId, moduleName: snapshot.areas.find(module => module.id === row.moduleId)?.name || 'Módulo por definir', lineId: row.lineId, lineName: row.lineName,
        operationId: row.styleOperationId, name: row.name, goal: row.goal, quantity: report?.quantity ?? null,
        missing: report ? String(BigInt(row.goal) > BigInt(report.quantity) ? BigInt(row.goal) - BigInt(report.quantity) : 0n) : null,
        reportedAt: report?.updatedAt || null, periodNumber: report?.periodNumber || null };
    }) };
}
async function conclude(orderId, input, actor) {
  authorized(actor); object(input, []); orderId = big(orderId);
  const dayId = await daily.orderDay(orderId); if (!dayId) throw fail(404, 'La orden ya no existe.');
  return queue.transaction(dayId, async scope => {
    const snapshot = await daily.snapshot(dayId, scope), order = snapshot?.orders.find(row => row.id === orderId);
    if (!order) throw fail(404, 'La orden ya no existe.');
    if (order.waiting) throw fail(409, 'Esta PO está en espera; todavía no ha iniciado su producción.');
    if (!order.active) {
      const closures = await repository.closures(dayId, scope);
      const closed = closures.find(row => row.orderId === orderId);
      if (closed) return { id: orderId, dayId, active: false, state: closed.state, message: 'Esta orden ya estaba concluida; su cierre se conservó.' };
      throw fail(409, 'Esta orden está inactiva y no tiene un cierre registrado.');
    }
    const deadline = (await repository.deadlines(dayId, scope)).find(row => row.orderId === orderId)?.date;
    if (!deadline) throw fail(409, 'Define la fecha compromiso de esta orden antes de concluirla.');
    const now = clock.now(), date = clock.today(now), state = now.getTime() > end(deadline) ? 'CON_RETRASO' : 'CONCLUIDO';
    const rows = require('./progress.service').productionRows(snapshot, await admin.data(scope), null);
    const summary = orderSummary(snapshot, order, rows, await progressRepository.captures(dayId, date, scope), date, deadline, { state, closedAt: now.toISOString(), closedBy: actor.name });
    await repository.closeOrder(orderId, deadline, state, summary, actor.id, now, scope);
    const activated = await queue.activateAvailable(scope);
    const next = activated.length ? ' Se activó automáticamente la siguiente PO de la línea disponible.' : '';
    return { id: orderId, dayId, active: false, state, activated, message: (state === 'CON_RETRASO' ? 'Orden concluida con retraso. Su cierre e historial quedaron registrados.' : 'Orden concluida a tiempo. Su cierre e historial quedaron registrados.') + next };
  });
}
async function scanEndOfDay() {
  const now = clock.now(), date = clock.today(now);
  if (now.getTime() < shift.at(date, 1150).getTime()) return { created: 0 };
  const days = await daily.days(); let created = 0;
  for (const day of days) {
    await progressRepository.transaction(day.id, async scope => {
      if (await repository.dayReport(day.id, date, scope)) return;
      const snapshot = await daily.snapshot(day.id, scope); if (!snapshot) return;
      const closures = (await repository.closures(day.id, scope)).filter(row => clock.today(new Date(row.closedAt)) === date);
      if (!snapshot.day.active && !closures.length || !snapshot.orders.some(row => row.active) && !closures.length) return;
      const deadlines = await repository.deadlines(day.id, scope), captures = await progressRepository.captures(day.id, date, scope);
      const rows = require('./progress.service').productionRows(snapshot, await admin.data(scope), null);
      const active = snapshot.orders.filter(row => row.active).map(order => orderSummary(snapshot, order, rows, captures, date, deadlines.find(row => row.orderId === order.id)?.date));
      const orders = [...active, ...closures.filter((row, index, all) => all.findIndex(value => value.orderId === row.orderId) === index && !active.some(value => value.orderId === row.orderId)).map(row => row.summary)];
      if (!orders.length) return;
      await repository.saveDayReport(day.id, date, { date, at: '19:10', dayName: snapshot.day.name, orders,
        completed: orders.filter(row => row.state === 'CONCLUIDO').length, lateCompleted: orders.filter(row => row.state === 'CON_RETRASO').length,
        notCompleted: orders.filter(row => row.state === 'NO_CONCLUIDO').length, inProgress: orders.filter(row => row.state === 'EN_PROCESO').length,
        withoutDeadline: orders.filter(row => row.state === 'SIN_COMPROMISO').length }, now, scope); created++;
    });
  }
  return { created };
}
async function reports(date, actor) {
  if (actor.role !== 'admin') throw fail(403, 'Los informes de fin de jornada corresponden al Administrador.');
  if (date) validDate(date);
  const rows = await repository.dayReports(date || null, actor.id);
  return { rows, unread: rows.filter(row => !row.seen).length };
}
async function readReport(reportId, actor) {
  if (actor.role !== 'admin') throw fail(403, 'Solo el Administrador puede marcar estos informes.');
  reportId = big(reportId);
  return progressRepository.transaction(null, async scope => { await repository.readDayReport(reportId, actor.id, scope); return { read: true }; });
}
module.exports = { list, deadline, conclude, orderSummary, scanEndOfDay, reports, readReport };
