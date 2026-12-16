const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('./external-preparations.fixture.cjs');
const service = require('../src/services/progress.service');
const repository = require('../src/repositories/progress.repository');
const calendar = require('../src/services/shift-calendar.service');
const selection = { dayId: '1', date: '2026-12-10', moduleId: '1', lineId: '1' };
const authorization = context => ({ ...selection, moduleId: context.moduleId, lineId: context.lineId, periodId: context.periods[0].id, revision: context.revision, reason: 'Incidencia de conexión reportada por el líder' });
const capture = (context, number = 1, quantity = '12') => ({ ...selection, moduleId: context.moduleId, lineId: context.lineId, periodId: context.periods.find(row => row.number === number).id, revision: context.revision,
  operations: context.operations.map(row => ({ orderId: row.orderId, styleOperationId: row.styleOperationId, quantity, version: row.reports.find(report => report.periodNumber === number)?.version ?? null })) });
async function closed(t) {
  const f = fixture(t); await service.context(selection, f.actors.admin);
  f.setTime('2026-12-10T15:12:00.000Z');
  return { ...f, context: await service.context(selection, f.actors.admin) };
}

test('solo un Administrador activo autoriza; Coordinación, Ingeniería y líderes no pueden', async t => {
  const f = await closed(t), input = authorization(f.context);
  for (const actor of [f.actors.office, f.actors.engineer, f.actors.leader]) {
    assert.equal((await service.metadata(actor)).canAuthorizeLateCapture, false);
    await assert.rejects(service.authorizeLateCapture(input, actor), { status: 403 });
  }
  f.actors.admin.active = false; await assert.rejects(service.authorizeLateCapture(input, f.actors.admin), { status: 403 });
  f.actors.admin.active = true; assert.equal((await service.metadata(f.actors.admin)).canAuthorizeLateCapture, true);
  const result = await service.authorizeLateCapture(input, f.actors.admin);
  assert.equal(result.minutes, 10); assert.equal(f.state.authorizations.length, 1);
  assert.equal(f.state.authorizations[0].authorizedById, f.actors.admin.id);
});

test('la ventana dura exactamente diez minutos y respeta bihorario, módulo, línea y permisos habituales', async t => {
  const f = await closed(t), original = structuredClone(f.state.periods), mappings = structuredClone(f.state.mappings);
  await service.authorizeLateCapture(authorization(f.context), f.actors.admin);
  const context = await service.context(selection, f.actors.leader), grant = context.periods[0].lateCapture;
  assert.equal(Date.parse(grant.expiresAt) - Date.parse(grant.authorizedAt), 600000);
  assert.equal(context.periods[0].state, 'CERRADO'); assert.equal(context.periods[1].lateCapture, null);
  assert.deepEqual(f.state.periods, original); assert.deepEqual(f.state.mappings, mappings);
  const saved = await service.save(capture(context), f.actors.leader);
  assert.equal(saved.context.operations[0].reports[0].lateCapture.authorizedBy, f.actors.admin.name);
  assert.equal(f.state.captures[0].authorizationId, grant.id); assert.equal(f.state.captures[0].onTime, false);
  const otherLine = await service.context({ ...selection, lineId: '2' }, f.actors.admin);
  assert.equal(otherLine.periods[0].lateCapture, null); await assert.rejects(service.save(capture(otherLine), f.actors.admin), { status: 409 });
  const otherModule = await service.context({ ...selection, moduleId: '9' }, f.actors.admin);
  assert.equal(otherModule.periods[0].lateCapture, null);
  await assert.rejects(service.context({ ...selection, lineId: '2' }, f.actors.leader), { status: 403 });
  await assert.rejects(service.context({ ...selection, moduleId: '9' }, f.actors.leader), { status: 403 });
});

test('duplicar una autorización vigente no prolonga el tiempo; al vencer se requiere otra autorización explícita', async t => {
  const f = await closed(t), input = authorization(f.context);
  await service.authorizeLateCapture(input, f.actors.admin);
  const expiresAt = f.state.authorizations[0].expiresAt;
  f.setTime('2026-12-10T15:15:00.000Z'); await assert.rejects(service.authorizeLateCapture(input, f.actors.admin), { status: 409 });
  assert.equal(f.state.authorizations.length, 1); assert.equal(f.state.authorizations[0].expiresAt, expiresAt);
  f.setTime('2026-12-10T15:21:59.999Z'); await service.save(capture(await service.context(selection, f.actors.leader)), f.actors.leader);
  f.setTime(expiresAt); const before = structuredClone(f.state.captures);
  await assert.rejects(service.save(capture(await service.context(selection, f.actors.leader), 1, '13'), f.actors.leader), { status: 409 });
  assert.deepEqual(f.state.captures, before);
  const result = await service.authorizeLateCapture({ ...input, reason: 'Segunda incidencia documentada' }, f.actors.admin);
  assert.equal(f.state.authorizations.length, 2); assert.notEqual(result.context.periods[0].lateCapture.id, '1');
  assert.equal(f.state.authorizations[1].expiresAt, '2026-12-10T15:32:00.000Z');
});

test('rechaza otros días, cortes abiertos o futuros, motivos inválidos y operaciones cambiadas o inexistentes', async t => {
  const f = await closed(t), input = authorization(f.context);
  for (const patch of [{ date: '2026-12-09' }, { date: '2026-12-11' }, { reason: '' }, { reason: 'a'.repeat(501) }, { lineId: null }, { minutes: 60 }]) {
    await assert.rejects(service.authorizeLateCapture({ ...input, ...patch }, f.actors.admin), { status: 422 });
  }
  await assert.rejects(service.authorizeLateCapture({ ...input, revision: '0'.repeat(64) }, f.actors.admin), { status: 409 });
  await assert.rejects(service.authorizeLateCapture({ ...input, periodId: f.context.periods[1].id }, f.actors.admin), { status: 409 });
  await assert.rejects(service.authorizeLateCapture({ ...input, periodId: '999' }, f.actors.admin), { status: 409 });
  f.setTime('2026-12-10T15:03:00.000Z'); await assert.rejects(service.authorizeLateCapture(input, f.actors.admin), { status: 409 });
  f.setTime('2026-12-10T15:12:00.000Z'); f.snapshot.day.active = false;
  await assert.rejects(service.authorizeLateCapture(input, f.actors.admin), { status: 409 });
  f.snapshot.day.active = true; f.snapshot.orders[0].startedAt = '2026-12-10T15:11:00.000Z';
  const current = await service.context(selection, f.actors.admin);
  await assert.rejects(service.authorizeLateCapture(authorization(current), f.actors.admin), { status: 409 });
  assert.equal(f.state.authorizations.length, 0);
});

test('la autorización conserva las validaciones de acumulados, versiones y la hora de inicio de la PO', async t => {
  const f = await closed(t);
  f.setTime('2026-12-10T17:03:00.000Z');
  await service.save(capture(await service.context(selection, f.actors.leader), 2, '30'), f.actors.leader);
  await service.authorizeLateCapture(authorization(await service.context(selection, f.actors.admin)), f.actors.admin);
  const current = await service.context(selection, f.actors.leader);
  await assert.rejects(service.save(capture(current, 1, '40'), f.actors.leader), { status: 422 });
  await service.save(capture(current, 1, '20'), f.actors.leader);
  await assert.rejects(service.save(capture(current, 1, '21'), f.actors.leader), { status: 409 });
  f.snapshot.orders[0].startedAt = '2026-12-10T15:11:00.000Z';
  await assert.rejects(service.save(capture(await service.context(selection, f.actors.leader), 1, '20'), f.actors.leader), { status: 409 });
});

test('si vence mientras se guarda se revierte toda la captura; el historial de autorizaciones se conserva', async t => {
  const f = await closed(t); await service.authorizeLateCapture(authorization(f.context), f.actors.admin);
  const original = repository.saveCapture;
  t.mock.method(repository, 'saveCapture', async (...args) => { await original(...args); f.setTime('2026-12-10T15:22:00.000Z'); });
  await assert.rejects(service.save(capture(await service.context(selection, f.actors.leader)), f.actors.leader), { status: 409 });
  assert.equal(f.state.captures.length, 0); assert.equal(f.state.authorizations.length, 1);
});

test('capturar tarde no borra las alertas ni evita registrar la falta aunque el escaneo ocurra después', async t => {
  const f = await closed(t); await service.authorizeLateCapture(authorization(f.context), f.actors.admin);
  await service.save(capture(await service.context(selection, f.actors.leader)), f.actors.leader);
  await service.scanAlerts();
  const original = structuredClone(f.state.alerts), alert = f.state.alerts.find(row => row.userId === f.actors.leader.id);
  assert.ok(alert); assert.equal(alert.missing[0].lineId, '1');
  await service.scanAlerts(); assert.deepEqual(f.state.alerts, original);
});

test('corregir fuera de horario una captura que sí llegó a tiempo no crea una falta de captura', async t => {
  const f = fixture(t); await service.save(capture(await service.context(selection, f.actors.leader)), f.actors.leader);
  f.setTime('2026-12-10T15:12:00.000Z');
  await service.authorizeLateCapture(authorization(await service.context(selection, f.actors.admin)), f.actors.admin);
  await service.save(capture(await service.context(selection, f.actors.leader), 1, '15'), f.actors.leader);
  assert.equal(f.state.captures[0].onTime, true); assert.ok(f.state.captures[0].authorizationId);
  await service.scanAlerts(); assert.equal(f.state.alerts.some(row => row.userId === f.actors.leader.id), false);
});

test('un corte con autorización conserva su hora y no permite eliminar el horario aunque no tenga capturas', async t => {
  const f = await closed(t); await service.authorizeLateCapture(authorization(f.context), f.actors.admin);
  const settings = await calendar.settings({ dayId: '1', date: selection.date }, f.actors.admin);
  assert.equal(settings.canDelete, false); assert.match(settings.protectedPeriods[0].reason, /autorizaciones/);
  await assert.rejects(calendar.remove({ dayId: '1', date: selection.date, version: 1 }, f.actors.admin), { status: 409 });
  await assert.rejects(calendar.save({ dayId: '1', date: selection.date, version: 1, ...f.state.calendar.config, cuts: ['09:30', '11:00', '13:00', '15:00', '17:00', '19:00'] }, f.actors.office), { status: 409 });
});

test('la API de autorización exige Administrador, sesión y CSRF', async t => {
  const f = await closed(t), auth = require('../src/services/auth.service');
  t.mock.method(auth, 'session', async token => { const actor = ({ A: f.actors.admin, O: f.actors.office, E: f.actors.engineer, L: f.actors.leader })[token?.[0]]; return actor ? { user: actor, csrfToken: 'a'.repeat(64) } : null; });
  const server = require('../src/app').listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); });
  const send = (actor, csrf = true) => fetch('http://127.0.0.1:' + server.address().port + '/api/progress/late-capture-authorizations', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(actor ? { Cookie: 'sacop_session=' + actor.repeat(43) } : {}), ...(csrf ? { 'X-CSRF-Token': 'a'.repeat(64) } : {}) }, body: JSON.stringify(authorization(f.context))
  });
  assert.equal((await send(null)).status, 401); assert.equal((await send('A', false)).status, 403);
  for (const actor of ['O', 'E', 'L']) assert.equal((await send(actor)).status, 403);
  assert.equal((await send('A')).status, 200); assert.equal(f.state.authorizations.length, 1);
});
