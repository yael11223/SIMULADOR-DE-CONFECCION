const { test } = require('node:test');
const assert = require('node:assert/strict');
const { lineFixture } = require('./external-line-leader.fixture.cjs');
const external = require('../src/services/external-preparations.service');
const repository = require('../src/repositories/external-preparations.repository');
const progress = require('../src/services/progress.service');
const selection = { dayId: '1', date: '2026-12-10', moduleId: '9', lineId: '1' };
const input = async (f, actor = f.actors.admin, values = {}) => ({ dayId: '1', lineId: '1', leaderId: '105', revision: (await external.context({ dayId: '1' }, actor)).revision, ...values });

for (const role of ['admin', 'engineer', 'office']) test(role+' asigna todas las externas de una línea y conserva operarios, cantidades y módulo habitual', async t => {
  const f = lineFixture(t); f.assign('2', '106');
  const before = structuredClone({ routes: f.snapshot.routes, assignments: f.snapshot.assignments, mappings: f.state.mappings });
  const original = (await external.context({ dayId: '1' }, f.actors[role])).rows.filter(row => row.lineId === '1').map(row => row.assigned);
  const result = await external.saveLineLeader(await input(f, f.actors[role]), f.actors[role]);
  assert.equal(result.count, 2); assert.equal(result.lineId, '1');
  assert.deepEqual({ routes: f.snapshot.routes, assignments: f.snapshot.assignments, mappings: f.state.mappings }, before);
  const after = await external.context({ dayId: '1' }, f.actors[role]);
  assert.deepEqual(after.rows.filter(row => row.lineId === '1').map(row => row.assigned), original);
  assert.ok(after.rows.filter(row => row.lineId === '1').every(row => row.leaderId === '105'));
  assert.equal(after.rows.find(row => row.lineId === '2').leaderId, '106');
  assert.deepEqual((await progress.context(selection, f.actors.other)).operations.map(row => row.styleOperationId), ['12', '13']);
  await assert.rejects(progress.context({ ...selection, moduleId: '1' }, f.actors.other), { status: 403 });
  assert.deepEqual((await progress.context({ ...selection, moduleId: '1', lineId: '2' }, f.actors.other)).operations.map(row => row.styleOperationId), ['21']);
});
test('asignar al líder no depende de repartir unidades ni cambia asignaciones incompletas existentes', async t => {
  const f = lineFixture(t); f.assign('1');
  const route = f.snapshot.routes.find(row => row.styleOperationId === '12');
  f.snapshot.assignments.push({ routeId: route.id, workerId: '1', units: null, assignedMinutes: null, active: true });
  const before = structuredClone(f.snapshot.assignments);
  await external.saveLineLeader(await input(f), f.actors.admin);
  assert.deepEqual(f.snapshot.assignments, before); assert.equal(f.state.responsibilities.filter(row => row.leaderId === '105').length, 2);
});
test('reasignar la línea retira el permiso anterior y conserva las capturas históricas', async t => {
  const f = lineFixture(t); f.assign('1');
  const context = await progress.context(selection, f.actors.leader);
  await progress.save({ ...selection, periodId: context.periods[0].id, revision: context.revision, operations: [{ orderId: '1', styleOperationId: '12', quantity: '15', version: null }] }, f.actors.leader);
  const history = structuredClone(f.state.captures);
  await external.saveLineLeader(await input(f), f.actors.admin);
  await assert.rejects(progress.context(selection, f.actors.leader), { status: 403 });
  assert.deepEqual(f.state.captures, history);
  assert.equal((await progress.context(selection, f.actors.other)).operations[0].reports[0].capturedBy, f.actors.leader.name);
});
test('un fallo intermedio revierte todas las responsabilidades y una revisión antigua no sobrescribe cambios', async t => {
  const f = lineFixture(t), payload = await input(f), save = repository.save;
  const failing = t.mock.method(repository, 'save', async (scope, value, actorId) => { if (value.styleOperationId === '13') throw Error('Fallo simulado'); return save(scope, value, actorId); });
  await assert.rejects(external.saveLineLeader(payload, f.actors.admin), /Fallo simulado/);
  assert.deepEqual(f.state.responsibilities, []); failing.mock.restore();
  await external.saveLineLeader(payload, f.actors.admin);
  await assert.rejects(external.saveLineLeader({ ...payload, leaderId: '104' }, f.actors.admin), { status: 409 });
  assert.ok(f.state.responsibilities.every(row => row.leaderId === '105'));
});
test('valida líder activo y línea, y un líder no puede administrarse permisos adicionales', async t => {
  const f = lineFixture(t);
  await assert.rejects(external.saveLineLeader(await input(f), f.actors.leader), { status: 403 });
  for (const changes of [{ leaderId: '101' }, { leaderId: '999' }, { leaderId: null }, { lineId: '999' }]) await assert.rejects(external.saveLineLeader(await input(f, f.actors.admin, changes), f.actors.admin), { status: 422 });
  f.actors.other.active = false;
  await assert.rejects(external.saveLineLeader(await input(f), f.actors.admin), { status: 422 });
  assert.deepEqual(f.state.responsibilities, []);
});
test('no revive una ruta retirada ni convierte una orden en espera en responsabilidad activa', async t => {
  const f = lineFixture(t); f.assign('1');
  f.snapshot.routes.find(row => row.styleOperationId === '12').active = false;
  await assert.rejects(external.saveLineLeader(await input(f), f.actors.admin), { status: 422 });
  f.snapshot.orders[0].active = false; f.snapshot.orders[0].waiting = true;
  await assert.rejects(external.saveLineLeader(await input(f), f.actors.admin), { status: 422 });
});
test('una PO anterior con dos líneas conserva la línea inferida y repetir el mismo líder no reinicia su responsabilidad', async t => {
  const f = lineFixture(t); f.snapshot.orders[0].moduleIds = ['1', '2'];
  await external.saveLineLeader(await input(f), f.actors.admin);
  const original = structuredClone(f.state.responsibilities);
  f.setTime('2026-12-10T17:05:00.000Z');
  await external.saveLineLeader(await input(f, f.actors.office), f.actors.office);
  assert.deepEqual(f.state.responsibilities, original);
  assert.deepEqual((await progress.context(selection, f.actors.other)).operations.map(row => row.styleOperationId), ['12', '13']);
});
test('la API masiva exige sesión, rol autorizado y CSRF', async t => {
  const f = lineFixture(t), auth = require('../src/services/auth.service');
  const actors = { A: f.actors.admin, E: f.actors.engineer, O: f.actors.office, L: f.actors.leader };
  t.mock.method(auth, 'session', async token => token && actors[token[0]] ? { user: actors[token[0]], csrfToken: 'a'.repeat(64) } : null);
  const server = require('../src/app').listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const url = 'http://127.0.0.1:'+server.address().port+'/api/progress/external-preparations/leader';
  const payload = await input(f);
  const request = (actor, csrf = true) => fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...(actor?{ Cookie: 'sacop_session='+actor.repeat(43) }:{}), ...(csrf?{ 'X-CSRF-Token': 'a'.repeat(64) }:{}) }, body: JSON.stringify(payload) });
  try {
    assert.equal((await request(null)).status, 401); assert.equal((await request('L')).status, 403); assert.equal((await request('A', false)).status, 403);
    assert.equal((await request('E')).status, 200); assert.equal(f.state.responsibilities.length, 2);
  } finally { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
});
