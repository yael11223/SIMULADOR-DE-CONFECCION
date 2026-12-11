const repository = require('../repositories/notification.repository');
const progress = require('./progress.service');
const lifecycle = require('./order-lifecycle.service');
const { roles } = require('../config/roles');
const { object } = require('../validators/input');
const { big } = require('../validators/daily');
const fail = (status, message) => Object.assign(Error(message), { status });
function authorize(actor) {
  if (!['admin', 'administrativos'].includes(actor?.role)) throw fail(403, 'Las notificaciones corresponden al Administrador y al Coordinador de área.');
}
const reportLink = row => '/avances.html?view=alerts&date=' + encodeURIComponent(row.date);
function accessFeed(data) {
  return { unread: data.unread, lastId: data.lastId, criticalUnread: 0, positiveUnread: data.unread, rows: data.rows.map(row => ({
    kind: 'access', id: String(row.id), seen: Boolean(row.seen), severity: 'positive',
    title: 'Usuario conectado', message: row.name + ' inició sesión · ' + (roles[row.role] || 'Usuario'),
    createdAt: row.createdAt, href: null
  })) };
}
function captureFeed(data) {
  const rows = data.rows.map(row => ({
    kind: 'captures', id: String(row.id), seen: Boolean(row.seen), severity: 'critical',
    title: 'Bihorario sin completar',
    message: row.leaderName + ' · ' + row.moduleName + ' · ' + (row.final ? 'Cierre de jornada' : 'Bihorario ' + row.periodNumber),
    createdAt: row.closesAt, href: reportLink(row)
  }));
  return { rows, unread: data.unread, criticalUnread: data.unread, positiveUnread: 0 };
}
function reportFeed(data) {
  const rows = data.rows.map(row => {
    const summary = row.summary || {}, delayed = Number(summary.notCompleted || 0) + Number(summary.lateCompleted || 0);
    return { kind: 'reports', id: String(row.id), seen: Boolean(row.seen), severity: delayed ? 'critical' : 'positive',
      title: delayed ? 'Jornada con pendientes o retrasos' : 'Resumen de fin de jornada',
      message: row.dayName + ' · ' + row.date + ' · ' + Number(summary.completed || 0) + ' concluidas' + (delayed ? ' · ' + delayed + ' con pendientes o retrasos' : ''),
      createdAt: row.date + 'T19:10:00-06:00', href: reportLink(row) };
  });
  return { rows, unread: rows.filter(row => !row.seen).length,
    criticalUnread: rows.filter(row => !row.seen && row.severity === 'critical').length,
    positiveUnread: rows.filter(row => !row.seen && row.severity === 'positive').length };
}
async function list(actor) {
  authorize(actor);
  const sources = [
    ['access', () => repository.forUser(actor.id), accessFeed],
    ['captures', () => progress.alerts(null, actor), captureFeed],
    ...(actor.role === 'admin' ? [['reports', () => lifecycle.reports(null, actor), reportFeed]] : [])
  ];
  const results = await Promise.allSettled(sources.map(async ([, get, map]) => map(await get())));
  const feeds = {}, unavailable = [];
  results.forEach((result, index) => { if (result.status === 'fulfilled') feeds[sources[index][0]] = result.value; else unavailable.push(sources[index][0]); });
  if (!Object.keys(feeds).length) throw fail(503, 'No fue posible actualizar tus notificaciones. Intenta nuevamente.');
  return { feeds, unavailable, serverTime: new Date().toISOString() };
}
async function read(input, actor) {
  authorize(actor); object(input, ['kind', 'id']);
  const id = big(input.id);
  if (input.kind === 'access') {
    if (!await repository.read(actor.id, id)) throw fail(404, 'La notificación no está disponible.');
  } else if (input.kind === 'captures') await progress.readAlerts({ ids: [id] }, actor);
  else if (input.kind === 'reports') await lifecycle.readReport(id, actor);
  else throw fail(422, 'Selecciona una notificación válida.');
  return { read: true };
}
async function readAll(input, actor) {
  authorize(actor); object(input, []);
  // Mark only notifications present when the action started, so a concurrent login stays unread.
  const { feeds, unavailable } = await list(actor);
  if (feeds.access) await repository.read(actor.id, null, feeds.access.lastId);
  const ids = feeds.captures?.rows.filter(row => !row.seen).map(row => row.id) || [];
  for (let offset = 0; offset < ids.length; offset += 1000) await progress.readAlerts({ ids: ids.slice(offset, offset + 1000) }, actor);
  for (const row of feeds.reports?.rows || []) if (!row.seen) await lifecycle.readReport(row.id, actor);
  return { read: true, unavailable };
}
module.exports = { list, read, readAll };
