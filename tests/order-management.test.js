const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('./external-preparations.fixture.cjs');
const daily = require('../src/services/daily.service');
const repository = require('../src/repositories/daily.repository');
const order = { dayId: '1', styleId: '1', quantity: '100', moduleIds: ['1'], active: true };
let poSequence=0;
const nextOrder=()=>({...order,poNumber:'TEST-PO-'+(++poSequence)});
function orders(t) {
  const f = fixture(t);
  let sequence = 2n;
  t.mock.method(require('../src/repositories/production.repository'), 'snapshot', async id => ({ style: f.snapshot.styles.find(style => style.id === id) }));
  t.mock.method(repository, 'saveOrder', async (_scope, input, id) => {
    const row = id ? f.snapshot.orders.find(value => value.id === id) : { id: String(Math.max(...f.snapshot.orders.map(value => Number(value.id))) + 1) };
    Object.assign(row, structuredClone(input)); if (!id || input.newSequence) row.sequence = String(++sequence); if (!id) f.snapshot.orders.push(row); return { id: row.id };
  });
  return f;
}
test('una línea ocupada registra la siguiente PO en espera sin alterar la actual', async t => {
  const f = orders(t);
  const result = await daily.saveOrder(nextOrder()); assert.equal(result.waiting, true); assert.equal(result.active, false); assert.deepEqual(result.positions, [{ moduleId: '1', position: 1 }]); assert.equal(f.snapshot.orders.length, 3);
  await daily.saveOrder({ ...nextOrder(), quantity: '120' }, '1', f.actors.engineer);
  assert.equal(f.snapshot.orders[0].quantity, '120');
});
test('concluir la PO activa automáticamente solo la siguiente de su línea', async t => {
  const f = orders(t);
  await daily.saveOrder(nextOrder()); await daily.saveOrder(nextOrder()); await daily.saveOrder({ ...nextOrder(), moduleIds: ['2'] });
  const result = await daily.concludeOrder('1'); assert.equal(result.activated[0].id, '3');
  assert.equal(f.snapshot.orders.filter(row => row.active && row.moduleIds.includes('1')).length, 1);
  assert.equal(f.snapshot.orders.find(row => row.id === '4').waiting, true);
  assert.equal(f.snapshot.orders.find(row => row.id === '2').active, true);
  assert.equal(f.snapshot.orders.find(row => row.id === '5').waiting, true);
  await daily.concludeOrder('3'); assert.equal(f.snapshot.orders.find(row => row.id === '4').active, true);
});
test('la cola respeta también una PO activa de otra jornada', async t => {
  const f = orders(t); f.snapshot.orders[0].active = false;
  const scheduled = repository.scheduledLineOrders;
  t.mock.method(repository, 'scheduledLineOrders', async scope => [...await scheduled(scope), { orderId: '99', dayId: '999', moduleId: '1', lineName: 'Línea 1', sequence: '99', active: true, waiting: false }]);
  const result = await daily.saveOrder(nextOrder()); assert.equal(result.waiting, true);
});
test('dos registros simultáneos dejan una PO activa y otra en espera; las líneas son independientes', async t => {
  const f = orders(t); f.snapshot.orders.forEach(row => { row.active = false; });
  const attempts = await Promise.allSettled([daily.saveOrder(nextOrder()), daily.saveOrder(nextOrder())]);
  assert.equal(attempts.filter(row => row.status === 'fulfilled').length, 2);
  assert.equal(f.snapshot.orders.filter(row => row.waiting).length, 1);
  await daily.saveOrder({ ...nextOrder(), moduleIds: ['2'] });
  assert.equal(f.snapshot.orders.filter(row => row.active).length, 2);
});
test('reactivar una PO antigua la pone al final y editar una PO en espera no cambia su lugar', async t => {
  const f = orders(t); await daily.saveOrder(nextOrder()); await daily.saveOrder(nextOrder());
  const sequence = f.snapshot.orders.find(row => row.id === '3').sequence;
  await daily.saveOrder({ ...nextOrder(), quantity: '120' }, '3', f.actors.admin);
  assert.equal(f.snapshot.orders.find(row => row.id === '3').sequence, sequence);
  f.snapshot.orders[0].active = false;
  await daily.saveOrder(order, '1', f.actors.admin);
  assert.equal(f.snapshot.orders.find(row => row.id === '3').active, true);
  assert.ok(BigInt(f.snapshot.orders[0].sequence) > BigInt(f.snapshot.orders.find(row => row.id === '4').sequence));
});
test('las PO en espera no se suman a las cargas ni se pueden concluir antes de iniciar', async t => {
  const f = orders(t); const result = await daily.saveOrder(nextOrder());
  const plan = require('../src/services/worker-load.service').build(f.snapshot, f.records, { dayId: '1' });
  assert.equal(plan.result.orders.some(row => row.id === result.id), false);
  await assert.rejects(require('../src/services/order-lifecycle.service').conclude(result.id, {}, f.actors.admin), { status: 409 });
});
test('el cierre de producción conserva su historial y no adelanta dos veces la cola si se repite', async t => {
  const f = orders(t), shift = require('../src/repositories/shift.repository'), lifecycle = require('../src/services/order-lifecycle.service'), closed = [];
  t.mock.method(shift, 'deadlines', async () => [{ orderId: '1', date: '2026-12-10' }]);
  t.mock.method(shift, 'closures', async () => closed);
  t.mock.method(shift, 'closeOrder', async (id, deadline, state, summary) => { f.snapshot.orders.find(row => row.id === id).active = false; closed.push({ orderId: id, deadline, state, summary }); });
  await daily.saveOrder(nextOrder()); await daily.saveOrder(nextOrder());
  const first = await lifecycle.conclude('1', {}, f.actors.office);
  assert.equal(first.activated[0].id, '3'); assert.equal(closed.length, 1);
  assert.equal(closed[0].summary.goal, '100'); assert.ok(closed[0].summary.operations.length > 0);
  await lifecycle.conclude('1', {}, f.actors.admin);
  assert.equal(closed.length, 1); assert.equal(f.snapshot.orders.find(row => row.id === '4').waiting, true);
});
test('una PO concluida conserva su cierre y no se puede reactivar como una nueva producción', async t => {
  const f = orders(t); Object.assign(f.snapshot.orders[0], { active: false, closed: true });
  await assert.rejects(daily.saveOrder(order, '1', f.actors.admin), { status: 409 });
  assert.equal(f.snapshot.orders[0].active, false);
});
test('una PO compartida respeta la prioridad sin bloquear colas de líneas ajenas', async t => {
  const f = orders(t); f.snapshot.modules.push({ id: '3', name: 'Línea 3', active: true });
  const shared = await daily.saveOrder({ ...nextOrder(), moduleIds: ['1', '2'] });
  await daily.saveOrder({ ...nextOrder(), moduleIds: ['2'] });
  const other = await daily.saveOrder({ ...nextOrder(), moduleIds: ['3'] }); assert.equal(other.active, true);
  await daily.concludeOrder('2'); assert.equal(f.snapshot.orders.find(row => row.id === shared.id).waiting, true);
  const next = await daily.concludeOrder('1'); assert.equal(next.activated[0].id, shared.id);
  assert.deepEqual(next.activated[0].moduleIds, ['1', '2']);
});
test('Ingeniería no puede reactivar una orden concluida ni se admiten órdenes sin línea', async t => {
  const f = orders(t); f.snapshot.orders[0].active = false;
  await assert.rejects(daily.saveOrder(order, '1', f.actors.engineer), { status: 403 });
  await assert.rejects(daily.saveOrder({ ...nextOrder(), moduleIds: [] }), { status: 422 });
});
test('la API reserva crear y eliminar órdenes al Administrador y al Coordinador', async t => {
  const f = fixture(t), auth = require('../src/services/auth.service'), calls = [];
  const actors = { A: f.actors.admin, O: f.actors.office, E: f.actors.engineer, L: f.actors.leader };
  t.mock.method(auth, 'session', async token => { const actor = Object.entries(actors).find(([letter]) => token === letter.repeat(43))?.[1]; return actor ? { user: actor, csrfToken: 'a'.repeat(64) } : null; });
  t.mock.method(daily, 'saveOrder', async (_input, id) => { calls.push(id ? 'edit' : 'create'); return { id: id || '55' }; });
  t.mock.method(daily, 'removeOrder', async () => { calls.push('delete'); return { id: '55' }; });
  const server = require('../src/app').listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/daily-orders';
  const request = (actor, method, csrf = true) => fetch(base + (method === 'POST' ? '' : '/55'), { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Cookie: 'sacop_session=' + actor.repeat(43) } : {}), ...(csrf ? { 'X-CSRF-Token': 'a'.repeat(64) } : {}) }, body: JSON.stringify(method === 'DELETE' ? {} : order) });
  try {
    assert.equal((await request(null, 'POST')).status, 401);
    for (const role of ['E', 'L']) for (const method of ['POST', 'DELETE']) assert.equal((await request(role, method)).status, 403);
    assert.deepEqual(calls, []);
    for (const role of ['A', 'O']) { assert.equal((await request(role, 'POST')).status, 201); assert.equal((await request(role, 'DELETE')).status, 200); }
    assert.equal((await request('E', 'PUT')).status, 200);
    assert.equal((await request('A', 'POST', false)).status, 403);
    assert.deepEqual(calls, ['create', 'delete', 'create', 'delete', 'edit']);
  } finally { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
});
test('solo el Administrador consulta la presencia; la API no expone secretos de sesión', async t => {
  const f = fixture(t), auth = require('../src/services/auth.service'), authRepository = require('../src/repositories/auth.repository');
  t.mock.method(authRepository, 'users', async () => [
    { id: '101', name: 'Administrador', username: 'admin.prueba', role: 'admin', active: true, online: true, lastSeenAt: '2026-12-11T13:00:00.000Z', passwordHash: 'NO PUBLICAR', TokenHash: 'NO PUBLICAR' },
    { id: '102', name: 'Ingeniería', username: 'ingenieria.prueba', role: 'ingenieria', active: false, online: true }
  ]);
  const users = await auth.users(); assert.equal(users[0].online, true); assert.equal(users[1].online, false);
  assert.equal(JSON.stringify(users).includes('NO PUBLICAR'), false);
  t.mock.method(auth, 'session', async token => token ? { user: token[0] === 'A' ? f.actors.admin : f.actors.engineer, csrfToken: 'a'.repeat(64) } : null);
  const server = require('../src/app').listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + '/api/auth/users';
  try {
    assert.equal((await fetch(url, { headers: { Cookie: 'sacop_session=' + 'E'.repeat(43) } })).status, 403);
    const response = await fetch(url, { headers: { Cookie: 'sacop_session=' + 'A'.repeat(43) } }); assert.equal(response.status, 200);
    assert.equal((await response.json()).data[0].online, true);
  } finally { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
});
