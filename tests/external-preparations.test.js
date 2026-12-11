const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('./external-preparations.fixture.cjs');
const external = require('../src/services/external-preparations.service');
const progress = require('../src/services/progress.service');
const { calendarModules } = require('../src/utils/external-preparations');
const selection = { dayId: '1', date: '2026-12-10', moduleId: '9', lineId: '1' };
const prepare = async (f, actor = f.actors.engineer, changes = {}) => ({ dayId: '1', orderId: '1', styleOperationId: '12', lineId: '1', leaderId: '104', workers: [{ workerId: '2', units: '100', active: true }], revision: (await external.context({ dayId: '1' }, actor)).revision, ...changes });

test('solo incluye Preparaciones externas de estilos y órdenes activos; conserva ambas líneas', async t => {
  const f = fixture(t); f.snapshot.operations.push({ ...f.snapshot.operations[1], id: '99', styleId: '999' });
  const data = await external.context({ dayId: '1' }, f.actors.engineer);
  assert.deepEqual(data.rows.map(row => [row.orderId, row.styleOperationId, row.lineId]), [['1', '12', '1'], ['2', '22', '2']]);
  assert.deepEqual(data.rows[0].candidates.map(row => [row.workerId, row.efficiency, row.natural]), [['1', '80', true], ['2', '90', false]]);
  f.snapshot.orders[1].active = false;
  assert.equal((await external.context({ dayId: '1' }, f.actors.admin)).rows.length, 1);
  f.snapshot.styles[0].active = false;
  assert.equal((await external.context({ dayId: '1' }, f.actors.admin)).rows.length, 0);
});
test('una jornada sin órdenes activas oculta el apartado sin fallar', async t => {
  const f = fixture(t); f.snapshot.orders.forEach(row => { row.active = false; });
  assert.deepEqual((await external.context({ dayId: '1' }, f.actors.office)).rows, []);
});
for (const role of ['admin', 'engineer', 'office']) test(role + ' guarda operarios y líder sin crear un análisis', async t => {
  const f = fixture(t); await external.save(await prepare(f, f.actors[role]), f.actors[role]);
  assert.equal(f.state.responsibilities[0].leaderId, '104');
  const route = f.snapshot.routes.find(row => row.active && row.styleOperationId === '12');
  assert.deepEqual(f.snapshot.assignments.filter(row => row.routeId === route.id && row.active).map(row => [row.workerId, row.units]), [['2', '100']]);
});
test('un líder no puede administrar responsables ni asignarse otra operación', async t => {
  const f = fixture(t); await assert.rejects(external.context({ dayId: '1' }, f.actors.leader), { status: 403 });
  await assert.rejects(external.save(await prepare(f), f.actors.leader), { status: 403 });
});
test('rechaza otra línea, operación regular, persona sin habilidad y cuenta que no es líder', async t => {
  const f = fixture(t);
  for (const changes of [{ lineId: '2' }, { styleOperationId: '11' }, { styleOperationId: '999' }, { workers: [{ workerId: '3', units: '100', active: true }] }, { leaderId: '101' }]) await assert.rejects(external.save(await prepare(f, f.actors.admin, changes), f.actors.admin), { status: 422 });
  assert.equal(f.state.responsibilities.length, 0);
});
test('rechaza un reparto excesivo y una habilidad sin eficiencia medida', async t => {
  const f = fixture(t);
  await assert.rejects(external.save(await prepare(f, f.actors.admin, { workers: [{ workerId: '2', units: '101', active: true }] }), f.actors.admin), { status: 422 });
  f.snapshot.skills.find(row => row.workerId === '2').efficiency = null;
  await assert.rejects(external.save(await prepare(f), f.actors.engineer), { status: 422 });
});
test('detecta ediciones concurrentes y conserva la última asignación confirmada', async t => {
  const f = fixture(t), draft = await prepare(f);
  await external.save(draft, f.actors.engineer);
  await assert.rejects(external.save({ ...draft, leaderId: '105' }, f.actors.engineer), { status: 409 });
  assert.equal(f.state.responsibilities[0].leaderId, '104');
});
test('el líder conserva su módulo y recibe solo las operaciones externas asignadas', async t => {
  const f = fixture(t); f.assign('1'); f.assign('2', '105');
  const meta = await progress.metadata(f.actors.leader);
  assert.deepEqual(meta.modules.map(row => row.id), ['1', '9']);
  const data = await progress.context(selection, f.actors.leader);
  assert.deepEqual(data.operations.map(row => row.orderId), ['1']);
  await assert.rejects(progress.context({ ...selection, lineId: '2' }, f.actors.leader), { status: 403 });
  assert.deepEqual((await progress.context({ ...selection, moduleId: '1' }, f.actors.leader)).operations.map(row => row.styleOperationId), ['11']);
});
test('permite asignar una preparación en la otra línea sin abrir el resto de esa línea', async t => {
  const f = fixture(t); f.assign('2');
  assert.deepEqual((await progress.metadata(f.actors.leader)).lines.map(row => row.id), ['1', '2']);
  assert.deepEqual((await progress.context({ ...selection, lineId: '2' }, f.actors.leader)).operations.map(row => row.orderId), ['2']);
  await assert.rejects(progress.context({ ...selection, moduleId: '1', lineId: '2' }, f.actors.leader), { status: 403 });
});
test('un líder sin módulo habitual puede capturar solo sus preparaciones externas', async t => {
  const f = fixture(t); f.assign('1', '106');
  assert.deepEqual((await progress.metadata(f.actors.extra)).modules.map(row => row.id), ['9']);
  assert.equal((await progress.context(selection, f.actors.extra)).operations.length, 1);
  await assert.rejects(progress.context({ ...selection, moduleId: '1' }, f.actors.extra), { status: 403 });
});
test('guarda acumulados con los operarios elegidos y respeta la ventana de diez minutos', async t => {
  const f = fixture(t); await external.save(await prepare(f), f.actors.engineer);
  const data = await progress.context(selection, f.actors.leader), payload = { ...selection, periodId: data.periods[0].id, revision: data.revision, operations: [{ orderId: '1', styleOperationId: '12', quantity: '15', version: null }] };
  await progress.save(payload, f.actors.leader);
  assert.equal(f.state.captures[0].quantity, '15'); assert.deepEqual(f.state.captures[0].workers, [{ id: '2', name: 'Operario adicional' }]);
  f.setTime('2026-12-10T15:10:00.000Z');
  await assert.rejects(progress.save({ ...payload, operations: [{ ...payload.operations[0], quantity: '16', version: '1' }] }, f.actors.leader), { status: 409 });
});
test('reasignar al líder revoca el permiso anterior y conserva el reporte histórico', async t => {
  const f = fixture(t); await external.save(await prepare(f), f.actors.engineer);
  const data = await progress.context(selection, f.actors.leader);
  await progress.save({ ...selection, periodId: data.periods[0].id, revision: data.revision, operations: [{ orderId: '1', styleOperationId: '12', quantity: '15', version: null }] }, f.actors.leader);
  await external.save(await prepare(f, f.actors.admin, { leaderId: '105' }), f.actors.admin);
  await assert.rejects(progress.context(selection, f.actors.leader), { status: 403 });
  assert.equal((await progress.context(selection, f.actors.other)).operations[0].reports[0].capturedBy, f.actors.leader.name);
});
test('los avisos incluyen preparaciones externas, sin faltas retroactivas ni duplicados por corte', async t => {
  const f = fixture(t); f.assign('1', '104', '2026-12-10T15:11:00.000Z');
  f.setTime('2026-12-10T19:11:00.000Z'); await progress.scanAlerts();
  const alerts = f.state.alerts.filter(row => row.userId === '104');
  assert.equal(alerts.length, 3); assert.equal(alerts[0].missing.some(row => row.moduleId === '9'), false);
  assert.equal(alerts[1].missing.some(row => row.moduleId === '9'), true); assert.equal(alerts[2].ordinal, 3);
  await progress.scanAlerts(); assert.equal(f.state.alerts.filter(row => row.userId === '104').length, 3);
});
test('el módulo solo entra al avance y al calendario cuando el estilo activo lo requiere', async t => {
  const f = fixture(t); assert.equal(calendarModules(f.snapshot, f.snapshot.areas).length, 2);
  const data = await progress.overview({ dayId: '1', lineId: '1' }, f.actors.office);
  assert.equal(data.modules.some(row => row.id === '9'), true);
  f.snapshot.operations.filter(row => row.areaId === '9').forEach(row => { row.active = false; });
  assert.deepEqual(calendarModules(f.snapshot, f.snapshot.areas).map(row => row.id), ['1']);
  assert.equal((await progress.overview({ dayId: '1', lineId: '1' }, f.actors.office)).modules.some(row => row.id === '9'), false);
});
test('las rutas de responsables exigen sesión, rol autorizado y protección CSRF', async t => {
  const f = fixture(t), auth = require('../src/services/auth.service');
  const actors = { E: f.actors.engineer, O: f.actors.office, L: f.actors.leader };
  t.mock.method(auth, 'session', async token => { const actor = Object.entries(actors).find(([key]) => token === key.repeat(43))?.[1]; return actor ? { user: actor, csrfToken: 'a'.repeat(64) } : null; });
  const server = require('../src/app').listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/progress/external-preparations';
  const get = cookie => fetch(base + '?dayId=1', { headers: cookie ? { Cookie: 'sacop_session=' + cookie.repeat(43) } : {} });
  const put = (actor, body, csrf = true) => fetch(base, { method: 'PUT', headers: { Cookie: 'sacop_session=' + actor.repeat(43), 'Content-Type': 'application/json', ...(csrf ? { 'X-CSRF-Token': 'a'.repeat(64) } : {}) }, body: JSON.stringify(body) });
  try {
    assert.equal((await get()).status, 401); assert.equal((await get('L')).status, 403);
    const response = await get('E'); assert.equal(response.status, 200); assert.equal((await response.json()).data.rows.length, 2);
    const payload = await prepare(f);
    assert.equal((await put('E', payload, false)).status, 403); assert.equal((await put('L', payload)).status, 403);
    assert.equal((await put('O', payload)).status, 200); assert.equal(f.state.responsibilities.length, 1);
  } finally { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
});
