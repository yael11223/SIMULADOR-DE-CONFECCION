const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('./user-management.fixture.cjs');
const service = require('../src/services/auth.service');
const repository = require('../src/repositories/auth.repository');
const passwords = require('../src/services/password.service');
const validate = require('../src/validators/auth');
const profile = { name: 'Nombre actualizado', username: 'usuario.actualizado', role: 'ingenieria' };

test('los formularios de cuenta validan campos, roles, estado booleano y contraseña mínima de ocho', () => {
  assert.deepEqual(validate.profile({ ...profile, name: '  Nombre   actualizado ', username: 'USUARIO.ACTUALIZADO' }), profile);
  for (const input of [{ ...profile, name: '' }, { ...profile, username: 'con espacios' }, { ...profile, role: 'root' }, { ...profile, active: false }]) assert.throws(() => validate.profile(input), { status: 422 });
  for (const active of ['false', 'true', 1, 0, null]) assert.throws(() => validate.status({ active }), { status: 422 });
  assert.equal(validate.status({ active: false }).active, false);
  for (const password of ['1234567', ' '.repeat(8), 'a'.repeat(129), '1234567\0']) assert.throws(() => validate.passwordChange({ password }), { status: 422 });
  assert.equal(validate.passwordChange({ password: '12345678' }).password.length, 8);
});
test('editar solo el nombre conserva sesiones; cambiar usuario o rol las revoca y mantiene la identidad', async t => {
  const f = fixture(t), initial = f.users.get('102');
  const named = await service.updateUser('102', { ...initial, passwordHash: undefined }, f.actors.A).catch(error => error);
  assert.equal(named.status, 422);
  const first = await service.updateUser('102', { ...profile, username: initial.username }, f.actors.A);
  assert.equal(first.sessionsRevoked, false); assert.equal(f.sessions.has(require('node:crypto').createHash('sha256').update('E'.repeat(43)).digest('hex')), true);
  const second = await service.updateUser('102', { ...profile, role: 'administrativos' }, f.actors.A);
  assert.equal(second.user.id, '102'); assert.equal(second.user.roleName, 'Coordinador de área'); assert.equal(second.sessionsRevoked, true);
  assert.equal(await service.session('E'.repeat(43)), null); assert.equal(Object.hasOwn(second.user, 'passwordHash'), false);
});
test('el nombre de usuario sigue siendo único y un fallo no modifica la cuenta', async t => {
  const f = fixture(t), before = structuredClone(f.users.get('102'));
  await assert.rejects(service.updateUser('102', { ...profile, username: 'admin.prueba' }, f.actors.A), { status: 409 });
  assert.deepEqual(f.users.get('102'), before); assert.equal(f.events.length, 0);
});
test('desactivar revoca el acceso; reactivar exige nueva sesión y conserva las asignaciones del líder', async t => {
  const f = fixture(t), assigned = structuredClone(f.assignments.get('104'));
  const suspended = await service.setActive('104', { active: false }, f.actors.A);
  assert.equal(suspended.user.active, false); assert.equal(await service.session('L'.repeat(43)), null);
  t.mock.method(passwords, 'verify', async () => true);
  await assert.rejects(service.login({ username: 'lider.prueba', password: 'clave de prueba', role: 'lideres-linea' }), { status: 401 });
  await service.setActive('104', { active: true }, f.actors.A);
  assert.equal(await service.session('L'.repeat(43)), null); assert.deepEqual(f.assignments.get('104'), assigned);
  assert.equal(f.events.filter(row => row.type === 'resume').length, 1);
  const signedIn = await service.login({ username: 'lider.prueba', password: 'clave de prueba', role: 'lideres-linea' });
  assert.equal((await service.session(signedIn.token)).user.id, '104');
});
test('la contraseña se guarda con scrypt; la anterior y las sesiones anteriores dejan de funcionar', async t => {
  const f = fixture(t); f.users.get('102').passwordHash = await passwords.hash('anterior-prueba');
  const result = await service.changePassword('102', { password: 'nueva123' }, f.actors.A);
  assert.equal(result.sessionsRevoked, true); assert.match(f.users.get('102').passwordHash, /^scrypt\$/);
  assert.notEqual(f.users.get('102').passwordHash, 'nueva123'); assert.equal(JSON.stringify(result).includes('scrypt$'), false);
  assert.equal(await service.session('E'.repeat(43)), null);
  await assert.rejects(service.login({ username: 'ingenieria.prueba', password: 'anterior-prueba', role: 'ingenieria' }), { status: 401 });
  const valid = await service.login({ username: 'ingenieria.prueba', password: 'nueva123', role: 'ingenieria' }); assert.equal(valid.user.id, '102');
});
test('un administrador puede editarse y cambiar su contraseña, pero no desactivarse ni cambiar su propio rol', async t => {
  const f = fixture(t);
  await assert.rejects(service.setActive('101', { active: false }, f.actors.A), { status: 409 });
  await assert.rejects(service.updateUser('101', profile, f.actors.A), { status: 409 });
  const named = await service.updateUser('101', { name: 'Administración actualizada', username: 'admin.prueba', role: 'admin' }, f.actors.A); assert.equal(named.reauthenticate, false);
  const renamed = await service.updateUser('101', { name: 'Administración actualizada', username: 'admin.actualizado', role: 'admin' }, f.actors.A); assert.equal(renamed.reauthenticate, true);
  t.mock.method(passwords, 'hash', async () => 'hash-nuevo-privado');
  const reset = await service.changePassword('101', { password: 'nueva123' }, f.actors.A); assert.equal(reset.reauthenticate, true);
});
test('solo un administrador vigente modifica cuentas; un usuario eliminado no se puede reactivar', async t => {
  const f = fixture(t);
  for (const actor of [null, f.actors.E, f.actors.O, f.actors.L]) for (const call of [() => service.updateUser('102', profile, actor), () => service.changePassword('102', { password: 'nueva123' }, actor), () => service.setActive('102', { active: false }, actor)]) await assert.rejects(call(), { status: 403 });
  f.users.get('102').deleted = true; await assert.rejects(service.setActive('102', { active: true }, f.actors.A), { status: 404 });
  f.users.get('101').role = 'ingenieria'; await assert.rejects(service.updateUser('104', profile, f.actors.A), { status: 403 });
});
test('dos administradores que intentan desactivarse mutuamente no dejan el sistema sin acceso', async t => {
  const f = fixture(t);
  const results = await Promise.allSettled([service.setActive('105', { active: false }, f.actors.A), service.setActive('101', { active: false }, f.actors.B)]);
  assert.equal(results.filter(row => row.status === 'fulfilled').length, 1); assert.equal(results.find(row => row.status === 'rejected').reason.status, 403);
  assert.equal([...f.users.values()].filter(row => row.active && row.role === 'admin').length, 1);
  await assert.rejects(service.updateUser('101', profile, f.actors.A), { status: 409 });
});
test('un acceso simultáneo con datos anteriores no genera una sesión después de cambiar la contraseña', async t => {
  const f = fixture(t);
  t.mock.method(passwords, 'verify', async () => { f.users.get('102').passwordHash = 'hash-cambiado'; return true; });
  await assert.rejects(service.login({ username: 'ingenieria.prueba', password: 'anterior-prueba', role: 'ingenieria' }), { status: 401 });
  assert.equal(f.events.some(row => row.type === 'login'), false);
});
test('las API de edición, contraseña y estado exigen Administrador y CSRF, y limpian la cookie al cambiar las credenciales propias', async t => {
  const f = fixture(t); t.mock.method(passwords, 'hash', async () => 'hash-de-prueba-privado');
  const server = require('../src/app').listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + '/api/auth/users/';
  const request = (letter, id, path, method, value, csrf = true) => {
    const token = letter?.repeat(43), expected = require('node:crypto').createHash('sha256').update('csrf:' + token).digest('hex');
    return fetch(url + id + path, { method, headers: { 'Content-Type': 'application/json', ...(letter ? { Cookie: 'sacop_session=' + token } : {}), ...(csrf ? { 'X-CSRF-Token': expected } : {}) }, body: JSON.stringify(value) });
  };
  try {
    for (const [path, method, body] of [['', 'PUT', profile], ['/password', 'PUT', { password: 'nueva123' }], ['/status', 'PATCH', { active: false }]]) {
      assert.equal((await request(null, '102', path, method, body)).status, 401);
      for (const role of ['E', 'O', 'L']) assert.equal((await request(role, '102', path, method, body)).status, 403);
      assert.equal((await request('A', '102', path, method, body, false)).status, 403);
    }
    const edited = await request('A', '102', '', 'PUT', profile); assert.equal(edited.status, 200); assert.equal((await edited.json()).data.user.username, profile.username);
    const reset = await request('A', '102', '/password', 'PUT', { password: 'nueva123' }); assert.equal(reset.status, 200); assert.equal((await reset.text()).includes('hash-de-prueba'), false);
    assert.equal((await request('A', '102', '/status', 'PATCH', { active: false })).status, 200);
    assert.equal((await request('A', '102', '/status', 'PATCH', { active: true })).status, 200);
    const own = await request('A', '101', '/password', 'PUT', { password: 'nueva123' }); assert.equal(own.status, 200);
    assert.equal((await own.json()).data.reauthenticate, true); assert.match(own.headers.get('set-cookie'), /sacop_session=;.*Expires=Thu, 01 Jan 1970/i);
    assert.equal(await service.session('A'.repeat(43)), null);
  } finally { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
});
test('registrar un usuario eliminado explica cómo recuperarlo sin duplicar ni reactivar la cuenta', async t => {
  const f = fixture(t); Object.assign(f.users.get('102'), { active: false, deleted: true });
  const before = structuredClone(f.users.get('102'));
  await assert.rejects(service.createUser({ name: 'Ingeniería', username: 'INGENIERIA.PRUEBA', role: 'ingenieria', password: 'nueva123' }), error => error.status === 409 && /cuenta eliminada/.test(error.message));
  assert.deepEqual(f.users.get('102'), before); assert.equal(f.users.size, 5); assert.equal(f.events.length, 0);
  f.users.get('102').deleted = false;
  await assert.rejects(service.createUser({ name: 'Ingeniería', username: 'ingenieria.prueba', role: 'ingenieria', password: 'nueva123' }), error => error.status === 409 && /cuenta desactivada/.test(error.message));
});
test('la consulta de cuentas eliminadas es explícita y solo devuelve datos públicos', async t => {
  const f = fixture(t); Object.assign(f.users.get('102'), { active: false, deleted: true });
  assert.equal((await service.users()).some(row => row.id === '102'), false);
  const row = (await service.users({ includeDeleted: true })).find(row => row.id === '102');
  assert.ok(row.deletedAt); assert.equal(row.online, false); assert.equal(Object.hasOwn(row, 'passwordHash'), false);
  assert.equal(Object.hasOwn(row, 'deleted'), false); assert.equal(Object.hasOwn(row, 'password'), false);
});
test('restaurar conserva la identidad y contraseña, revoca sesiones y exige una activación posterior', async t => {
  const f = fixture(t), previous = structuredClone(f.users.get('102')); Object.assign(f.users.get('102'), { active: false, deleted: true });
  const result = await service.restoreUser('102', f.actors.A);
  assert.equal(result.user.id, '102'); assert.equal(result.user.active, false); assert.equal(result.user.deletedAt, null);
  for (const field of ['username', 'name', 'role', 'passwordHash']) assert.equal(f.users.get('102')[field], previous[field]);
  assert.equal(f.users.size, 5); assert.equal(await service.session('E'.repeat(43)), null);
  t.mock.method(passwords, 'verify', async () => true);
  await assert.rejects(service.login({ username: previous.username, password: 'clave de prueba', role: 'ingenieria' }), { status: 401 });
  await service.setActive('102', { active: true }, f.actors.A);
  const login = await service.login({ username: previous.username, password: 'clave de prueba', role: 'ingenieria' });
  assert.equal(login.user.id, '102'); assert.equal(JSON.stringify(result).includes('test-hash-private'), false);
});
test('restaurar comprueba al administrador vigente, serializa duplicados y revierte si falla la revocación', async t => {
  const f = fixture(t); Object.assign(f.users.get('102'), { active: false, deleted: true });
  for (const actor of [null, f.actors.E, f.actors.O, f.actors.L]) await assert.rejects(service.restoreUser('102', actor), { status: 403 });
  await assert.rejects(service.restoreUser('999', f.actors.A), { status: 404 });
  const revoke = t.mock.method(repository, 'revokeSessions', async () => { throw Error('Fallo simulado'); });
  await assert.rejects(service.restoreUser('102', f.actors.A), /Fallo simulado/);
  assert.equal(f.users.get('102').deleted, true); assert.equal(f.events.some(row => row.type === 'restore'), false);
  revoke.mock.restore();
  const attempts = await Promise.allSettled([service.restoreUser('102', f.actors.A), service.restoreUser('102', f.actors.A)]);
  assert.equal(attempts.filter(row => row.status === 'fulfilled').length, 1);
  assert.equal(attempts.find(row => row.status === 'rejected').reason.status, 409);
  f.users.get('101').active = false; f.users.get('102').deleted = true;
  await assert.rejects(service.restoreUser('102', f.actors.A), { status: 403 });
});
test('las API de eliminadas y restauración exigen Administrador y CSRF, sin exponer contraseñas', async t => {
  const f = fixture(t);
  const server = require('../src/app').listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/auth/users';
  const request = (letter, restore = false, csrf = true) => {
    const token = letter?.repeat(43), expected = require('node:crypto').createHash('sha256').update('csrf:' + token).digest('hex');
    return fetch(base + (restore ? '/102/restore' : '?includeDeleted=true'), { method: restore ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(letter ? { Cookie: 'sacop_session=' + token } : {}), ...(csrf ? { 'X-CSRF-Token': expected } : {}) }, ...(restore ? { body: '{}' } : {}) });
  };
  try {
    assert.equal((await request(null)).status, 401); assert.equal((await request(null, true)).status, 401);
    for (const actor of ['E', 'O', 'L']) { assert.equal((await request(actor)).status, 403); assert.equal((await request(actor, true)).status, 403); }
    Object.assign(f.users.get('102'), { active: false, deleted: true });
    const list = await request('A'); assert.equal(list.status, 200); const body = await list.text(); assert.ok(JSON.parse(body).data.some(row => row.id === '102' && row.deletedAt)); assert.equal(body.includes('test-hash-private'), false);
    assert.equal((await request('A', true, false)).status, 403); assert.equal(f.users.get('102').deleted, true);
    const restored = await request('A', true); assert.equal(restored.status, 200); assert.equal((await restored.json()).data.user.active, false);
  } finally { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
});
