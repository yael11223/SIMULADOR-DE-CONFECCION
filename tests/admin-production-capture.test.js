const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('./external-preparations.fixture.cjs');
const service = require('../src/services/progress.service');
const selection = { dayId: '1', date: '2026-12-10', moduleId: '1', lineId: '1' };
const payload = context => ({ ...selection, moduleId: context.moduleId, lineId: context.lineId, periodId: context.periods.find(row => row.state === 'ABIERTO').id, revision: context.revision,
  operations: context.operations.map(row => ({ orderId: row.orderId, styleOperationId: row.styleOperationId, quantity: '12', version: row.reports.find(report => report.periodNumber === 1)?.version || null })) });

test('el Administrador captura todos los módulos y ambas líneas sin asignación de líder', async t => {
  const f = fixture(t); f.assign('1'); f.assign('2');
  const metadata = await service.metadata(f.actors.admin);
  assert.equal(metadata.canCapture, true); assert.equal(metadata.modules.length, 2); assert.equal(metadata.lines.length, 2);
  for (const moduleId of ['1', '9']) for (const lineId of ['1', '2']) {
    const context = await service.context({ ...selection, moduleId, lineId }, f.actors.admin);
    assert.equal(context.canCapture, true); assert.ok(context.operations.length);
    const result = await service.save(payload(context), f.actors.admin);
    assert.equal(result.saved, true);
  }
  assert.equal(f.state.captures.length, 4);
  assert.ok(f.state.captures.every(row => row.userId === f.actors.admin.id && row.capturedBy === f.actors.admin.name));
});
test('Administración conserva el horario, la revisión, las versiones y la validación de acumulados', async t => {
  const f = fixture(t); const context = await service.context(selection, f.actors.admin), input = payload(context);
  await service.save(input, f.actors.admin);
  await assert.rejects(service.save(input, f.actors.admin), { status: 409 });
  await assert.rejects(service.save({ ...input, revision: '0'.repeat(64) }, f.actors.admin), { status: 409 });
  f.setTime('2026-12-10T17:03:00.000Z');
  const second = await service.context(selection, f.actors.admin), lower = payload(second);
  lower.operations.forEach(row => { row.quantity = '11'; row.version = null; });
  await assert.rejects(service.save(lower, f.actors.admin), { status: 422 });
  f.setTime('2026-12-10T17:10:00.000Z');
  await assert.rejects(service.save(lower, f.actors.admin), { status: 409 });
  assert.equal(f.state.captures.length, 1);
});
test('Coordinación e Ingeniería siguen en consulta y cada líder conserva su alcance', async t => {
  const f = fixture(t), context = await service.context(selection, f.actors.admin);
  for (const actor of [f.actors.office, f.actors.engineer]) {
    assert.equal((await service.metadata(actor)).canCapture, false);
    await assert.rejects(service.save(payload(context), actor), { status: 403 });
  }
  await assert.rejects(service.context({ ...selection, lineId: '2' }, f.actors.leader), { status: 403 });
  await assert.rejects(service.context({ ...selection, moduleId: '9' }, f.actors.leader), { status: 403 });
  assert.equal(f.state.captures.length, 0);
});
test('una PO que acaba de iniciar no genera faltas de bihorarios anteriores', async t => {
  const f = fixture(t); f.snapshot.orders.forEach(row => { row.startedAt = '2026-12-10T18:00:00.000Z'; });
  f.setTime('2026-12-10T19:03:00.000Z');
  const context = await service.context(selection, f.actors.admin);
  assert.equal(context.periods[0].expected, 0); assert.equal(context.periods[1].expected, 0); assert.equal(context.periods[2].expected, 1);
  assert.equal(context.progress.series[0].production.status, 'SIN_OPERACIONES');
  assert.equal(context.progress.series[1].production.status, 'SIN_OPERACIONES');
  assert.equal(context.progress.operations[0].series[2].metrics.expectedAccumulated, '16');
  const input = payload(context); input.operations[0].version = null;
  const saved = await service.save(input, f.actors.admin);
  assert.equal(saved.context.progress.operations[0].series[2].metrics.produced, '12');
  await service.scanAlerts(); assert.equal(f.state.alerts.length, 0);
});
test('la API de captura exige sesión y CSRF también para el Administrador', async t => {
  const f = fixture(t), auth = require('../src/services/auth.service');
  t.mock.method(auth, 'session', async token => token ? { user: token[0] === 'A' ? f.actors.admin : f.actors.office, csrfToken: 'a'.repeat(64) } : null);
  const context = await service.context(selection, f.actors.admin), input = payload(context);
  const server = require('../src/app').listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + '/api/progress/captures';
  const send = (actor, csrf = true) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(actor ? { Cookie: 'sacop_session=' + actor.repeat(43) } : {}), ...(csrf ? { 'X-CSRF-Token': 'a'.repeat(64) } : {}) }, body: JSON.stringify(input) });
  try {
    assert.equal((await send(null)).status, 401); assert.equal((await send('A', false)).status, 403);
    assert.equal((await send('O')).status, 403); assert.equal((await send('A')).status, 200);
    assert.equal(f.state.captures.length, 1); assert.equal(f.state.captures[0].userId, f.actors.admin.id);
  } finally { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
});
