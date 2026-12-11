const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('./external-preparations.fixture.cjs');
const daily = require('../src/services/daily.service');
const repository = require('../src/repositories/daily.repository');
const order = { dayId: '1', styleId: '1', quantity: '100', moduleIds: ['1'], active: true };
function orders(t) {
  const f = fixture(t);
  t.mock.method(require('../src/repositories/production.repository'), 'snapshot', async id => ({ style: f.snapshot.styles.find(style => style.id === id) }));
  t.mock.method(repository, 'saveOrder', async (_scope, input, id) => {
    const row = id ? f.snapshot.orders.find(value => value.id === id) : { id: String(Math.max(...f.snapshot.orders.map(value => Number(value.id))) + 1) };
    Object.assign(row, structuredClone(input)); if (!id) f.snapshot.orders.push(row); return { id: row.id };
  });
  return f;
}
test('una línea ocupada rechaza otra orden y conserva la existente', async t => {
  const f = orders(t);
  await assert.rejects(daily.saveOrder(order), { status: 409 }); assert.equal(f.snapshot.orders.length, 2);
  await daily.saveOrder({ ...order, quantity: '120' }, '1', f.actors.engineer);
  assert.equal(f.snapshot.orders[0].quantity, '120');
});
test('concluir la orden libera su línea para registrar la siguiente', async t => {
  const f = orders(t); f.snapshot.orders[0].active = false;
  const result = await daily.saveOrder(order); assert.equal(result.id, '3');
  assert.equal(f.snapshot.orders.filter(row => row.active && row.moduleIds.includes('1')).length, 1);
});
test('la ocupación se comprueba también contra las órdenes de otras jornadas', async t => {
  const f = orders(t); f.snapshot.orders[0].active = false;
  t.mock.method(repository, 'activeLineOrders', async () => [{ orderId: '99', dayId: '999', moduleId: '1', lineName: 'Línea 1' }]);
  await assert.rejects(daily.saveOrder(order), { status: 409 });
});
test('cada línea es independiente y dos solicitudes simultáneas no duplican una línea libre', async t => {
  const f = orders(t); f.snapshot.orders.forEach(row => { row.active = false; });
  const attempts = await Promise.allSettled([daily.saveOrder(order), daily.saveOrder(order)]);
  assert.equal(attempts.filter(row => row.status === 'fulfilled').length, 1);
  assert.equal(attempts.find(row => row.status === 'rejected').reason.status, 409);
  await daily.saveOrder({ ...order, moduleIds: ['2'] });
  assert.equal(f.snapshot.orders.filter(row => row.active).length, 2);
});
test('Ingeniería no puede reactivar una orden concluida ni se admiten órdenes sin línea', async t => {
  const f = orders(t); f.snapshot.orders[0].active = false;
  await assert.rejects(daily.saveOrder(order, '1', f.actors.engineer), { status: 403 });
  await assert.rejects(daily.saveOrder({ ...order, moduleIds: [] }), { status: 422 });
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
