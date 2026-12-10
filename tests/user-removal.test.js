const test = require('node:test'), assert = require('node:assert/strict');
const { createHash } = require('node:crypto'), { once } = require('node:events');
const { memory } = require('./auth-fixture.cjs');
const service = require('../src/services/auth.service'), repository = require('../src/repositories/auth.repository');
const hash = value => createHash('sha256').update(value).digest('hex');

function setup(t) {
  const store = memory(); store.install(t);
  const roles = ['admin', 'ingenieria', 'lideres-linea', 'administrativos', 'admin'];
  const contexts = roles.map((role, index) => {
    const id = String(index + 1), token = String.fromCharCode(65 + index).repeat(43);
    store.users.push({ id, name: 'Persona ' + id, username: 'persona.' + id, role, active: true, passwordHash: 'hash-no-expuesto' });
    store.sessions.set(hash(token), { userId: id, expires: Date.now() + 3600000, lastAccess: Date.now() });
    return { user: store.users[index], token, cookie: 'sacop_session=' + token, csrfToken: hash('csrf:' + token) };
  });
  store.leaderModules.set('3', { moduleId: '1' });
  store.productionHistory.push({ capturedBy: '3', quantity: '100', name: 'Persona 3' });
  return { store, contexts };
}

test('Eliminar retira la cuenta de la lista, revoca todas sus sesiones y su módulo, y conserva su historial', async t => {
  const { store, contexts } = setup(t), history = structuredClone(store.productionHistory);
  store.sessions.set(hash('F'.repeat(43)), { userId: '3', expires: Date.now() + 3600000, lastAccess: Date.now() });
  assert.ok(await service.session(contexts[2].token));
  const result = await service.removeUser('3', contexts[0].user);
  assert.deepEqual(result, { id: '3', name: 'Persona 3', removed: true });
  assert.equal(store.users.find(user => user.id === '3').active, false);
  assert.ok(store.users.find(user => user.id === '3').deletedAt);
  assert.equal((await service.users()).some(user => user.id === '3'), false);
  assert.equal(await service.session(contexts[2].token), null); assert.equal(await service.session('F'.repeat(43)), null);
  assert.ok(await service.session(contexts[0].token)); assert.equal(store.leaderModules.has('3'), false);
  assert.deepEqual(store.productionHistory, history);
  await assert.rejects(service.removeUser('3', contexts[0].user), { status: 404 });
});

test('Una cuenta eliminada no puede ingresar de nuevo con su contraseña correcta', async t => {
  const { store, contexts } = setup(t), passwords = require('../src/services/password.service');
  const password = 'Una frase de pruebas para eliminar'; store.users[1].passwordHash = await passwords.hash(password);
  await service.removeUser('2', contexts[0].user);
  await assert.rejects(service.login({ username: 'persona.2', password, role: 'ingenieria' }), { status: 401 });
  assert.equal(store.sessions.has(hash(contexts[1].token)), false);
});

test('La eliminación exige Administrador, rechaza IDs inválidos y protege la cuenta propia', async t => {
  const { store, contexts } = setup(t), before = structuredClone(store.users);
  for (const context of contexts.slice(1, 4)) await assert.rejects(service.removeUser('5', context.user), { status: 403 });
  for (const id of ['0', '-1', '1 OR 1=1', '2147483648']) await assert.rejects(service.removeUser(id, contexts[0].user), { status: 422 });
  await assert.rejects(service.removeUser('01', contexts[0].user), { status: 409 });
  await assert.rejects(service.removeUser('999', contexts[0].user), { status: 404 });
  assert.deepEqual(store.users, before);
});

test('Dos administradores que intentan eliminarse a la vez no pueden dejar el sistema sin acceso', async t => {
  const { store, contexts } = setup(t);
  const result = await Promise.allSettled([service.removeUser('5', contexts[0].user), service.removeUser('1', contexts[4].user)]);
  assert.equal(result.filter(row => row.status === 'fulfilled').length, 1);
  assert.equal(result.find(row => row.status === 'rejected').reason.status, 403);
  assert.equal(store.users.filter(user => user.role === 'admin' && user.active && !user.deletedAt).length, 1);
  assert.ok(await service.session(contexts[0].token)); assert.equal(await service.session(contexts[4].token), null);
});

test('Si el guardado falla, la transacción conserva la cuenta, sus sesiones y su módulo', async t => {
  const { store, contexts } = setup(t), before = structuredClone({ users: store.users, sessions: store.sessions, modules: store.leaderModules });
  const remove = store.methods.removeUser;
  t.mock.method(repository, 'removeUser', async (...args) => { await remove(...args); throw Error('Fallo controlado de prueba'); });
  await assert.rejects(service.removeUser('3', contexts[0].user), /Fallo controlado/);
  assert.deepEqual({ users: store.users, sessions: store.sessions, modules: store.leaderModules }, before);
});

test('La ruta DELETE valida sesión, rol, CSRF y origen, y revoca el acceso de la cuenta eliminada', async t => {
  const { store, contexts } = setup(t);
  const server = require('../src/app').listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = 'http://127.0.0.1:' + server.address().port;
  const remove = (id, context, overrides = {}) => fetch(base + '/api/auth/users/' + id, { method: 'DELETE', body: '{}', headers: { 'Content-Type': 'application/json', Origin: base, ...(context ? { Cookie: context.cookie, 'X-CSRF-Token': context.csrfToken } : {}), ...overrides } });
  assert.equal((await remove('3')).status, 401);
  for (const context of contexts.slice(1, 4)) assert.equal((await remove('5', context)).status, 403);
  assert.equal((await remove('3', contexts[0], { 'X-CSRF-Token': '' })).status, 403);
  assert.equal((await remove('3', contexts[0], { Origin: 'http://ajeno.invalid' })).status, 403);
  assert.equal((await remove('3', contexts[0], { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await remove('1', contexts[0])).status, 409);
  assert.equal((await remove('no-valido', contexts[0])).status, 422);
  const response = await remove('3', contexts[0]); assert.equal(response.status, 200);
  const text = await response.text(); assert.ok(!/passwordHash|ContrasenaHash|hash-no-expuesto/.test(text));
  assert.equal((await fetch(base + '/api/progress/meta', { headers: { Cookie: contexts[2].cookie } })).status, 401);
  assert.equal((await remove('3', contexts[0])).status, 404);
  const listed = await (await fetch(base + '/api/auth/users', { headers: { Cookie: contexts[0].cookie } })).json();
  assert.equal(listed.data.some(user => user.id === '3'), false); assert.equal(store.productionHistory.length, 1);
});
