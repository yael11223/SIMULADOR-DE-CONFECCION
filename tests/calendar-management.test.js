const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture: base } = require('./external-preparations.fixture.cjs');
const service = require('../src/services/shift-calendar.service');
const repository = require('../src/repositories/shift.repository');
const date = '2026-12-10';
function fixture(t) {
  const f = base(t); f.setTime(date + 'T16:00:00.000Z');
  f.state.periods = service.periods(date, f.state.calendar.config).map((row, index) => ({ ...row, id: String(index + 1), date }));
  t.mock.method(repository, 'saveCalendar', async (_day, _date, config) => { f.state.calendar = { version: (f.state.calendar?.version || 0) + 1, config: structuredClone(config) }; });
  t.mock.method(repository, 'replacePeriods', async (_day, date, periods) => { f.state.periods = periods.map(row => ({ ...row, date, id: f.state.periods.find(old => old.number === row.number)?.id || String(row.number) })); });
  t.mock.method(repository, 'normalizeLabor', async () => { f.snapshot.day.minutes = '675'; });
  t.mock.method(repository, 'deleteCalendar', async () => { f.state.calendar = null; f.state.periods = []; });
  return f;
}
const payload = f => ({ dayId: '1', date, version: f.state.calendar?.version || null, ...structuredClone(f.state.calendar.config) });
test('un bihorario cerrado y sin registros se puede corregir o retirar', async t => {
  const f = fixture(t), initial = payload(f);
  await service.save({ ...initial, cuts: ['09:30', '11:00', '13:00', '15:00', '17:00', '19:00'] }, f.actors.admin);
  assert.equal(f.state.periods[0].opensAt, date + 'T15:30:00.000Z');
  await service.save({ ...payload(f), cuts: ['11:00', '13:00', '15:00', '17:00', '19:00'] }, f.actors.office);
  assert.equal(f.state.periods.length, 5); assert.equal(f.state.periods[0].opensAt, date + 'T17:00:00.000Z');
});
test('las capturas y alertas protegen hora, número y referencias de sus cortes', async t => {
  const f = fixture(t); f.state.captures.push({ periodId: '1' });
  await assert.rejects(service.save({ ...payload(f), cuts: ['09:30', '11:00', '13:00', '15:00', '17:00', '19:00'] }, f.actors.admin), { status: 409 });
  f.state.captures = []; f.state.alerts.push({ periodId: '2' });
  await assert.rejects(service.save({ ...payload(f), cuts: ['11:00', '13:00', '15:00', '17:00', '19:00'] }, f.actors.admin), { status: 409 });
  await service.save({ ...payload(f), cuts: ['09:30', '11:00', '13:30', '15:00', '17:00', '19:00'] }, f.actors.admin);
  assert.equal(f.state.periods[1].id, '2'); assert.equal(f.state.periods[1].opensAt, date + 'T17:00:00.000Z');
});
test('una ventana abierta no puede moverse ni eliminarse aunque todavía no tenga capturas', async t => {
  const f = fixture(t); f.setTime(date + 'T15:05:00.000Z');
  const settings = await service.settings({ dayId: '1', date }, f.actors.admin);
  assert.equal(settings.canDelete, false); assert.match(settings.protectedPeriods[0].reason, /abierta/);
  await assert.rejects(service.save({ ...payload(f), cuts: ['09:30', '11:00', '13:00', '15:00', '17:00', '19:00'] }, f.actors.admin), { status: 409 });
  await assert.rejects(service.remove({ dayId: '1', date, version: 1 }, f.actors.admin), { status: 409 });
  await service.save({ ...payload(f), cuts: ['09:00', '11:30', '13:00', '15:00', '17:00', '19:00'] }, f.actors.admin);
});
test('eliminar un horario sin uso conserva órdenes, asignaciones y jornada', async t => {
  const f = fixture(t), before = structuredClone(f.snapshot);
  const settings = await service.settings({ dayId: '1', date }, f.actors.office); assert.equal(settings.canDelete, true);
  const result = await service.remove({ dayId: '1', date, version: 1 }, f.actors.office);
  assert.equal(result.deleted, true); assert.equal(f.state.calendar, null); assert.deepEqual(f.state.periods, []); assert.deepEqual(f.snapshot, before);
  await assert.rejects(service.remove({ dayId: '1', date, version: null }, f.actors.admin), { status: 404 });
});
test('no se elimina un horario con capturas, alertas o resumen final', async t => {
  const f = fixture(t);
  for (const type of ['captures', 'alerts', 'reports']) {
    f.state[type] = [{ periodId: '1' }];
    await assert.rejects(service.remove({ dayId: '1', date, version: 1 }, f.actors.admin), { status: 409 });
    assert.equal(f.state.calendar.version, 1); assert.equal(f.state.periods.length, 6); f.state[type] = [];
  }
});
test('los horarios históricos y la versión publicada se respetan al editar o eliminar', async t => {
  const f = fixture(t);
  await assert.rejects(service.remove({ dayId: '1', date, version: 2 }, f.actors.admin), { status: 409 });
  await service.save(payload(f), f.actors.admin);
  await assert.rejects(service.remove({ dayId: '1', date, version: 1 }, f.actors.admin), { status: 409 });
  f.setTime('2026-12-11T14:00:00.000Z');
  const settings = await service.settings({ dayId: '1', date }, f.actors.admin); assert.match(settings.readOnlyReason, /anteriores/);
  await assert.rejects(service.remove({ dayId: '1', date, version: 2 }, f.actors.admin), { status: 422 });
});
test('la API permite eliminar solo al administrador o coordinador, con sesión y CSRF', async t => {
  const f = fixture(t), auth = require('../src/services/auth.service');
  t.mock.method(auth, 'session', async token => { const actor = ({ A: f.actors.admin, O: f.actors.office, E: f.actors.engineer, L: f.actors.leader })[token?.[0]]; return actor ? { user: actor, csrfToken: 'a'.repeat(64) } : null; });
  const server = require('../src/app').listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + '/api/progress/calendar';
  const request = (role, csrf = true) => fetch(url, { method: 'DELETE', headers: { 'Content-Type': 'application/json', ...(role ? { Cookie: 'sacop_session=' + role.repeat(43) } : {}), ...(csrf ? { 'X-CSRF-Token': 'a'.repeat(64) } : {}) }, body: JSON.stringify({ dayId: '1', date, version: 1 }) });
  try {
    assert.equal((await request()).status, 401);
    for (const role of ['E', 'L']) assert.equal((await request(role)).status, 403);
    assert.equal((await request('A', false)).status, 403);
    assert.equal((await request('O')).status, 200); assert.equal(f.state.calendar, null);
  } finally { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
});
