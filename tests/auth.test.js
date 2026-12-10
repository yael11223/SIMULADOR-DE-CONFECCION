const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createHash } = require('node:crypto');
const app = require('../src/app');
const auth = require('../src/middlewares/auth');
const repository = require('../src/repositories/auth.repository');
const passwords = require('../src/services/password.service');
const validation = require('../src/validators/auth');
const { memory } = require('./auth-fixture.cjs');

test('Las contraseñas tienen sal independiente y verifican sin guardar texto original', async () => {
  const value = 'Una frase de prueba extensa';
  const first = await passwords.hash(value), second = await passwords.hash(value);
  assert.notEqual(first, second); assert.ok(!first.includes(value));
  assert.equal(await passwords.verify(value, first), true);
  assert.equal(await passwords.verify(value + 'x', first), false);
  assert.equal(await passwords.verify(value), false);
  await assert.rejects(passwords.verify(value, 'formato ajeno'));
});

test('Las cuentas validan nombre, usuario, rol y contraseña sin aceptar privilegios adicionales', () => {
  const value = { name: 'Una Persona', username: 'Persona.UNO', role: 'ingenieria', password: 'Una frase de prueba extensa' };
  assert.equal(validation.account(value).username, 'persona.uno');
  for (const change of [{ role: 'superadmin' }, { role: '__proto__' }, { role: 'constructor' }, { name: '' }, { username: 'a b' }, { password: '123456' }, { password: ' '.repeat(20) }, { active: true }]) assert.throws(() => validation.account({ ...value, ...change }), { status: 422 });
  assert.throws(() => validation.account({ name: 'Persona', username: 'persona', password: value.password, role: 'admin' }, true), { status: 422 });
});

test('Dos configuraciones simultáneas dejan una sola cuenta inicial', async t => {
  const store = memory(); store.install(t);
  const service = require('../src/services/auth.service');
  const results = await Promise.allSettled(['uno', 'dos'].map(suffix => service.bootstrap({ name: 'Persona de pruebas ' + suffix, username: 'admin.' + suffix, password: 'Una frase para pruebas simultaneas' })));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.status, 409);
  assert.equal(store.users.length, 1); assert.equal(store.sessions.size, 1);
});

test('La limitación de intentos expira y no confía en cabeceras de IP del visitante', () => {
  let now = 1000, passed = 0, status, retry;
  const limit = auth.limiter({ max: 2, windowMs: 5000, now: () => now });
  const response = { status(value) { status = value; return this; }, json() {}, set(_key, value) { retry = value; } };
  const req = { ip: '127.0.0.1', headers: { 'x-forwarded-for': '1.2.3.4' } };
  for (let i = 0; i < 3; i++) limit(req, response, () => passed++);
  assert.equal(passed, 2); assert.equal(status, 429); assert.equal(retry, '5');
  req.headers['x-forwarded-for'] = '5.6.7.8'; limit(req, response, () => passed++); assert.equal(passed, 2);
  now += 5001; limit(req, response, () => passed++); assert.equal(passed, 3);
});

test('La configuración inicial se limita a la computadora y las cookies duplicadas no se aceptan', () => {
  let status, next = 0;
  auth.localSetup({ socket: { remoteAddress: '192.168.1.90' } }, { status(value) { status = value; return this; }, json() {} }, () => next++);
  assert.equal(status, 403); assert.equal(next, 0);
  auth.localSetup({ socket: { remoteAddress: '::ffff:127.0.0.1' } }, {}, () => next++); assert.equal(next, 1);
  assert.equal(auth.cookie({ headers: { cookie: 'sacop_session=uno; sacop_session=dos' } }), null);
});

test('El acceso real protege pantallas, datos y usuarios, y respeta el login de cada rol', async t => {
  const store = memory(); store.install(t);
  t.mock.method(require('../src/config/database'), 'getPool', async () => { throw Error('No debe consultar datos reales'); });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = 'http://127.0.0.1:' + server.address().port;
  const send = (path, value, context = {}, extraHeaders = {}) => fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, ...(context.cookie ? { Cookie: context.cookie } : {}), ...(context.csrfToken ? { 'X-CSRF-Token': context.csrfToken } : {}), ...extraHeaders }, body: JSON.stringify(value)
  });
  const signedIn = async response => {
    const value = await response.json(), cookie = response.headers.get('set-cookie');
    assert.ok(cookie.includes('HttpOnly')); assert.ok(cookie.includes('SameSite=Strict')); assert.ok(cookie.includes('Path=/'));
    assert.ok(!/password|hash|Contrasena/i.test(JSON.stringify(value)));
    return { cookie: cookie.split(';')[0], ...value.data };
  };
  let admin, engineer, leader;
  const password = 'Una frase para pruebas de acceso';

  await t.test('Salud y logins son públicos; las API y las páginas de trabajo requieren sesión', async () => {
    assert.equal((await fetch(base + '/api/health')).status, 200);
    assert.equal((await fetch(base + '/login/admin')).status, 200);
    for (const path of ['/api/styles', '/api/admin/data', '/api/auth/users', '/api/health/database']) assert.equal((await fetch(base + path)).status, 401);
    for (const path of ['/ordenes.html', '/usuarios.html', '/%6Frdenes.html', '/ORDENES.HTML']) {
      const response = await fetch(base + path, { redirect: 'manual' }); assert.equal(response.status, 302); assert.equal(response.headers.get('location'), '/login.html');
    }
    assert.equal((await fetch(base + '/.env')).status, 404);
    assert.deepEqual((await (await fetch(base + '/api/auth/session')).json()).data.user, null);
  });
  await t.test('La cuenta inicial se crea una sola vez y sin credenciales predeterminadas', async () => {
    assert.deepEqual((await (await fetch(base + '/api/auth/bootstrap')).json()).data, { required: true });
    const input = { name: 'Administradora de pruebas', username: 'admin.pruebas', password };
    assert.equal((await send('/api/auth/bootstrap', input, {}, { Origin: 'http://ajeno.invalid' })).status, 403);
    const response = await send('/api/auth/bootstrap', input); assert.equal(response.status, 201); admin = await signedIn(response);
    assert.equal(admin.user.role, 'admin'); assert.equal(admin.destination, '/usuarios.html');
    assert.equal(store.users.length, 1); assert.notEqual(store.users[0].passwordHash, password);
    assert.equal(store.sessions.has(admin.cookie.split('=')[1]), false);
    assert.equal(store.sessions.has(createHash('sha256').update(admin.cookie.split('=')[1]).digest('hex')), true);
    assert.equal((await send('/api/auth/bootstrap', { ...input, username: 'otro.admin' })).status, 409);
    assert.equal((await (await fetch(base + '/api/auth/bootstrap')).json()).data.required, false);
  });
  await t.test('El administrador accede a la sección y crea los otros tres perfiles', async () => {
    assert.equal((await fetch(base + '/usuarios.html', { headers: { Cookie: admin.cookie } })).status, 200);
    for (const role of ['ingenieria', 'lideres-linea', 'administrativos']) {
      const response = await send('/api/auth/users', { name: 'Persona de ' + role, username: 'persona.' + role, role, password }, admin);
      assert.equal(response.status, 201); assert.equal((await response.json()).data.role, role);
    }
    const response = await fetch(base + '/api/auth/users', { headers: { Cookie: admin.cookie } }), text = await response.text();
    assert.equal(response.status, 200); assert.equal(JSON.parse(text).data.length, 4); assert.ok(!/passwordHash|ContrasenaHash|scrypt\$/.test(text)); assert.ok(!text.includes(password));
    assert.equal((await send('/api/auth/users', { name: 'Duplicado', username: 'ADMIN.PRUEBAS', role: 'admin', password }, admin)).status, 409);
  });
  await t.test('Crear usuarios exige sesión de administrador, origen permitido y token CSRF', async () => {
    const input = { name: 'Otra persona', username: 'otra.persona', role: 'admin', password };
    assert.equal((await send('/api/auth/users', input)).status, 401);
    assert.equal((await send('/api/auth/users', input, { cookie: admin.cookie })).status, 403);
    assert.equal((await send('/api/auth/users', input, admin, { Origin: 'http://ajeno.invalid' })).status, 403);
    assert.equal((await send('/api/auth/users', { ...input, role: 'root' }, admin)).status, 422);
    assert.equal(store.users.length, 4);
  });
  await t.test('Las escrituras de producción también necesitan sesión y token CSRF', async t => {
    let calls = 0;
    t.mock.method(require('../src/services/worker-load.service'), 'preview', async () => { calls++; return { checked: true }; });
    const path = '/api/admin/worker-loads/preview';
    assert.equal((await send(path, {})).status, 401);
    assert.equal((await send(path, {}, { cookie: admin.cookie })).status, 403);
    assert.equal((await send(path, {}, admin)).status, 200); assert.equal(calls, 1);
  });
  await t.test('Credenciales incorrectas y login de otro rol producen el mismo rechazo', async () => {
    const cases = [
      { username: 'admin.pruebas', password: 'Una contraseña incorrecta', role: 'admin' },
      { username: 'admin.pruebas', password, role: 'ingenieria' },
      { username: 'nadie.registrado', password, role: 'admin' }
    ];
    let expected;
    for (const input of cases) {
      const response = await send('/api/auth/login', input), body = await response.json();
      assert.equal(response.status, 401); assert.equal(response.headers.get('set-cookie'), null);
      if (!expected) expected = body; else assert.deepEqual(body, expected);
    }
  });
  await t.test('Cada uno de los cuatro roles puede iniciar sesión únicamente en su acceso', async () => {
    for (const role of ['admin', 'ingenieria', 'lideres-linea', 'administrativos']) {
      const username = role === 'admin' ? 'admin.pruebas' : 'persona.' + role;
      const response = await send('/api/auth/login', { username, password, role }); assert.equal(response.status, 200);
      const result = await signedIn(response); assert.equal(result.user.role, role);
      assert.equal(result.destination, role === 'lideres-linea' ? '/avances.html' : '/ordenes.html');
      if (role === 'ingenieria') engineer = result;
      if (role === 'lideres-linea') leader = result;
      const other = await send('/api/auth/login', { username, password, role: role === 'admin' ? 'lideres-linea' : 'admin' }); assert.equal(other.status, 401);
    }
  });
  await t.test('Otros roles no pueden abrir Usuarios ni crear cuentas por petición directa', async () => {
    for (const context of [engineer, leader]) {
      assert.equal((await fetch(base + '/usuarios.html', { headers: { Cookie: context.cookie } })).status, 403);
      assert.equal((await fetch(base + '/api/auth/users', { headers: { Cookie: context.cookie } })).status, 403);
      assert.equal((await send('/api/auth/users', { name: 'Inyección', username: 'nuevo.admin', password, role: 'admin' }, context)).status, 403);
    }
    assert.equal((await fetch(base + '/ordenes.html', { headers: { Cookie: engineer.cookie } })).status, 200);
  });
  await t.test('Los enlaces alternativos no exponen la pantalla de usuarios a Ingeniería', async () => {
    for (const path of ['/%75suarios.html', '/usuarios%2ehtml', '/usuarios.html::$DATA']) {
      const response = await fetch(base + path, { headers: { Cookie: engineer.cookie }, redirect: 'manual' });
      assert.equal(response.status, 404); assert.ok(!(await response.text()).includes('Crear usuario'));
    }
    assert.equal((await fetch(base + '/USUARIOS.HTML', { headers: { Cookie: engineer.cookie } })).status, 403);
    assert.equal((await fetch(base + '/usuarios.html', { headers: { Cookie: admin.cookie } })).status, 200);
  });
  await t.test('Ingeniería puede consultar y modificar todas las secciones de trabajo', async t => {
    for (const path of ['/ordenes.html', '/operaciones.html', '/operarios.html', '/estilos.html', '/areas-modulos.html', '/integracion.html']) {
      assert.equal((await fetch(base + path, { headers: { Cookie: engineer.cookie } })).status, 200);
    }
    const calls = [];
    const allow = (module, method) => t.mock.method(require(module), method, async () => { calls.push(method); return { checked: true }; });
    allow('../src/services/catalog.service', 'save');
    for (const method of ['saveOrder', 'removeOrder', 'concludeOrder']) allow('../src/services/daily.service', method);
    for (const method of ['saveSkills', 'saveStyle', 'removeWorker']) allow('../src/services/admin.service', method);
    for (const method of ['saveAreaOperations', 'saveLineWorkers', 'saveLineOperationWorkers']) allow('../src/services/structure.service', method);
    for (const method of ['preview', 'save', 'balance']) allow('../src/services/worker-load.service', method);
    allow('../src/services/import.service', 'commit');
    const cases = [
      ['POST', '/api/catalogs/operaciones', 201], ['PUT', '/api/catalogs/operaciones', 200],
      ['POST', '/api/catalogs/estilos', 201], ['POST', '/api/catalogs/operarios', 201],
      ['POST', '/api/daily-orders', 201], ['PUT', '/api/daily-orders/1', 200],
      ['DELETE', '/api/daily-orders/1', 200], ['POST', '/api/daily-orders/1/conclude', 200],
      ['PUT', '/api/admin/workers/1/skills', 200], ['DELETE', '/api/admin/workers/1', 200],
      ['PUT', '/api/admin/styles/1/operations', 200], ['PUT', '/api/admin/areas/1/operations', 200],
      ['PUT', '/api/admin/modules/1/workers', 200], ['PUT', '/api/admin/modules/1/operations/1/workers', 200],
      ['POST', '/api/admin/worker-loads/preview', 200], ['POST', '/api/admin/worker-loads/save', 200],
      ['POST', '/api/admin/worker-loads/balance', 200], ['POST', '/api/imports/commit', 200]
    ];
    for (const [method, path, status] of cases) {
      const response = await fetch(base + path, { method, headers: { Cookie: engineer.cookie, 'X-CSRF-Token': engineer.csrfToken, 'Content-Type': 'application/json', Origin: base }, body: '{}' });
      assert.equal(response.status, status, method + ' ' + path);
    }
    assert.equal(calls.length, cases.length);
  });
  await t.test('Una sesión válida informa la persona, rol, hora y protección CSRF', async () => {
    const response = await fetch(base + '/api/auth/session', { headers: { Cookie: engineer.cookie } }), value = (await response.json()).data;
    assert.equal(value.user.role, 'ingenieria'); assert.equal(value.user.roleName, 'Ingeniería'); assert.equal(value.user.name, 'Persona de ingenieria');
    assert.equal(value.csrfToken, engineer.csrfToken); assert.ok(Number.isFinite(Date.parse(value.serverTime))); assert.equal(response.headers.get('cache-control'), 'no-store');
  });
  await t.test('No se aceptan sesiones inventadas, inactivas o caducadas', async () => {
    const hash = createHash('sha256').update(engineer.cookie.split('=')[1]).digest('hex'), value = store.sessions.get(hash);
    value.lastAccess = Date.now() - 31 * 60 * 1000;
    assert.equal((await fetch(base + '/api/styles', { headers: { Cookie: engineer.cookie } })).status, 401);
    value.lastAccess = Date.now(); value.expires = Date.now() - 1;
    assert.equal((await fetch(base + '/api/styles', { headers: { Cookie: engineer.cookie } })).status, 401);
    value.expires = Date.now() + 10000; store.users.find(user => user.role === 'ingenieria').active = false;
    assert.equal((await fetch(base + '/api/styles', { headers: { Cookie: engineer.cookie } })).status, 401);
    assert.equal((await fetch(base + '/api/styles', { headers: { Cookie: 'sacop_session=' + 'x'.repeat(43) } })).status, 401);
  });
  await t.test('Cambiar de sesión revoca el token anterior y cerrar sesión lo invalida en el servidor', async () => {
    const response = await send('/api/auth/login', { username: 'admin.pruebas', password, role: 'admin' }, admin), current = await signedIn(response);
    assert.notEqual(current.cookie, admin.cookie);
    assert.equal((await fetch(base + '/api/auth/users', { headers: { Cookie: admin.cookie } })).status, 401);
    assert.equal((await send('/api/auth/logout', {}, { cookie: current.cookie })).status, 403);
    const closed = await send('/api/auth/logout', {}, current); assert.equal(closed.status, 200); assert.ok(closed.headers.get('set-cookie').includes('Expires='));
    assert.equal((await fetch(base + '/api/auth/users', { headers: { Cookie: current.cookie } })).status, 401);
  });
  await t.test('Producción siempre marca la cookie de acceso como Secure', async () => {
    const previous = process.env.NODE_ENV; process.env.NODE_ENV = ' Production ';
    try {
      const response = await send('/api/auth/login', { username: 'admin.pruebas', password, role: 'admin' });
      assert.equal(response.status, 200); assert.ok(response.headers.get('set-cookie').includes('; Secure'));
    } finally { if (previous === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous; }
  });
  await t.test('Los fallos SQL devuelven un mensaje controlado sin detalles de conexión', async () => {
    t.mock.method(repository, 'findUser', async () => { throw Error('Servidor privado, usuario y contraseña secretos'); });
    const response = await send('/api/auth/login', { username: 'alguien.ajeno', password, role: 'admin' }), text = await response.text();
    assert.equal(response.status, 503); assert.ok(!/privado|secretos/.test(text));
  });
});
