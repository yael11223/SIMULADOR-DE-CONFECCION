const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const { fixture } = require('./user-management.fixture.cjs');
const auth = require('../src/services/auth.service');
const drain = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };
async function browser(t) {
  const f = fixture(t), calls = [], dom = new JSDOM(fs.readFileSync('src/views/usuarios.html', 'utf8'), { url: 'http://localhost:3000/usuarios.html', runScripts: 'outside-only', pretendToBeVisual: true });
  t.mock.method(require('../src/services/password.service'), 'hash', async () => 'hash-privado-de-prueba');
  dom.window.fetch = async (url, options = {}) => {
    try {
      let value; const method = options.method || 'GET', input = options.body ? JSON.parse(options.body) : null;
      calls.push({ url, method, input });
      if (url === '/api/auth/session') value = { ...await auth.session('A'.repeat(43)), serverTime: '2026-12-11T18:00:00.000Z' };
      else if (url === '/api/notifications') value = { feeds: {}, unavailable: [] };
      else if (new URL(url, 'http://localhost:3000').pathname === '/api/auth/users') value = method === 'POST' ? await auth.createUser(input) : await auth.users({ includeDeleted: new URL(url, 'http://localhost:3000').searchParams.get('includeDeleted') === 'true' });
      else {
        const match = url.match(/^\/api\/auth\/users\/(\d+)(\/password|\/status|\/restore)?$/); if (!match) throw Error('Solicitud no prevista: ' + url);
        const action = match[2] === '/password' ? auth.changePassword : match[2] === '/status' ? auth.setActive : auth.updateUser;
        value = match[2] === '/restore' ? await auth.restoreUser(match[1], f.actors.A) : await action(match[1], input, f.actors.A);
      }
      return { ok: true, status: 200, json: async () => ({ data: value }) };
    } catch (error) { return { ok: false, status: error.status || 503, json: async () => ({ message: error.message }) }; }
  };
  for (const file of ['common', 'ui', 'password-requirements', 'users']) dom.window.eval(fs.readFileSync('public/js/' + file + '.js', 'utf8'));
  await dom.window.SACOP.ready; await drain();
  assert.equal(dom.window.document.querySelectorAll('#users-list tbody tr').length, 5);
  const enter = (id, value) => { const input = dom.window.document.getElementById(id); input.value = value; input.dispatchEvent(new dom.window.Event('input', { bubbles: true })); input.dispatchEvent(new dom.window.Event('change', { bubbles: true })); };
  const submit = async () => { dom.window.document.getElementById('modal-form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); await drain(); };
  return { ...f, calls, dom, window: dom.window, document: dom.window.document, enter, submit };
}
test('editar carga datos actuales y guarda nombre, usuario y rol; la cuenta propia conserva el rol', async t => {
  const f = await browser(t);
  try {
    f.document.querySelector('[data-edit-user="102"]').click();
    assert.equal(f.document.getElementById('edit-account-username').value, 'ingenieria.prueba');
    f.enter('edit-account-name', 'Persona actualizada'); f.enter('edit-account-username', 'persona.actualizada'); f.enter('edit-account-role', 'administrativos');
    await f.submit(); assert.equal(f.document.querySelector('dialog'), null);
    assert.equal(f.users.get('102').name, 'Persona actualizada'); assert.equal(f.users.get('102').role, 'administrativos');
    assert.match(f.document.getElementById('users-list').textContent, /persona.actualizada/);
    f.document.querySelector('[data-edit-user="101"]').click(); assert.equal(f.document.getElementById('edit-account-role').disabled, true);
    f.enter('edit-account-name', 'Administración actualizada'); await f.submit();
    assert.equal(f.document.getElementById('session-name').textContent, 'Administración actualizada');
    assert.equal(f.document.querySelector('[data-user-status="101"]').disabled, true);
  } finally { f.dom.window.close(); }
});
test('cambiar contraseña muestra requisitos en vivo, confirma coincidencia y limpia los campos al cerrar', async t => {
  const f = await browser(t);
  try {
    f.document.querySelector('[data-user-password="102"]').click(); const node = f.document.querySelector('dialog');
    assert.equal(f.document.getElementById('account-password').value, ''); assert.equal(f.document.getElementById('modal-submit').disabled, true);
    f.enter('account-password', '1234567'); f.enter('account-confirm', '1234567'); assert.equal(f.document.getElementById('modal-submit').disabled, true);
    f.enter('account-password', 'nueva123'); f.enter('account-confirm', 'otra1234'); assert.equal(f.document.getElementById('modal-submit').disabled, true);
    f.enter('account-confirm', 'nueva123'); assert.equal(f.document.getElementById('modal-submit').disabled, false);
    assert.match(f.document.getElementById('account-password-requirements').textContent, /cumple todos los requisitos/);
    f.document.getElementById('account-toggle-password').click(); assert.equal(f.document.getElementById('account-password').type, 'text');
    await f.submit(); assert.equal(f.document.querySelector('dialog'), null); assert.equal(node.querySelector('#account-password').value, ''); assert.equal(node.querySelector('#account-confirm').value, '');
    assert.equal(f.calls.find(row => row.url.endsWith('/102/password')).method, 'PUT');
    assert.equal(f.users.get('102').passwordHash, 'hash-privado-de-prueba');
    assert.equal(f.document.getElementById('users-list').textContent.includes('nueva123'), false);
  } finally { f.dom.window.close(); }
});
test('activar y desactivar requieren confirmar y el filtro de estado conserva los controles de activación', async t => {
  const f = await browser(t);
  try {
    f.document.querySelector('[data-user-status="104"]').click(); assert.match(f.document.querySelector('dialog').textContent, /Desactivar cuenta/);
    f.document.querySelector('[data-modal-close]').click(); assert.equal(f.users.get('104').active, true);
    f.document.querySelector('[data-user-status="104"]').click(); await f.submit(); assert.equal(f.users.get('104').active, false);
    f.enter('user-status-filter', 'inactive'); assert.equal(f.document.querySelectorAll('#users-list tbody tr').length, 1);
    assert.equal(f.document.querySelector('[data-user-status="104"]').textContent, 'Activar'); assert.equal(f.document.querySelector('[data-leader-module="104"]').disabled, true);
    f.document.querySelector('[data-user-status="104"]').click(); await f.submit(); assert.equal(f.users.get('104').active, true);
    assert.equal(f.document.querySelector('[data-user-status="104"]'), null);
    f.enter('user-status-filter', ''); assert.equal(f.document.querySelector('[data-user-status="104"]').textContent, 'Desactivar');
    assert.deepEqual(f.assignments.get('104'), { moduleId: '1', lineId: '2' });
  } finally { f.dom.window.close(); }
});
test('un usuario de acceso duplicado conserva el formulario y muestra el error del servidor', async t => {
  const f = await browser(t);
  try {
    f.document.querySelector('[data-edit-user="102"]').click(); f.enter('edit-account-username', 'admin.prueba'); await f.submit();
    assert.ok(f.document.querySelector('dialog')); assert.match(f.document.getElementById('modal-feedback').textContent, /registrado o reservado/);
    assert.equal(f.document.getElementById('modal-submit').disabled, false); assert.equal(f.document.getElementById('edit-account-name').disabled, false);
    assert.equal(f.users.get('102').username, 'ingenieria.prueba');
  } finally { f.dom.window.close(); }
});
test('crear cuentas sigue funcionando con los campos de contraseña compartidos', async t => {
  const f = await browser(t);
  try {
    f.document.getElementById('new-user').click();
    for (const [id, value] of Object.entries({ 'account-name': 'Cuenta de prueba', 'account-username': 'cuenta.nueva', 'account-role': 'ingenieria', 'account-password': 'nueva123', 'account-confirm': 'nueva123' })) f.enter(id, value);
    await f.submit(); assert.equal(f.document.querySelector('dialog'), null); assert.equal(f.users.size, 6);
    assert.equal(f.document.querySelectorAll('#users-list tbody tr').length, 1);
    assert.equal(f.document.getElementById('user-search').value, 'cuenta.nueva');
    f.enter('user-search', ''); assert.equal(f.document.querySelectorAll('#users-list tbody tr').length, 6);
  } finally { f.dom.window.close(); }
});
test('las eliminadas se consultan aparte y restaurar requiere confirmar antes de volver como desactivada', async t => {
  const f = await browser(t);
  try {
    Object.assign(f.users.get('102'), { active: false, deleted: true });
    f.document.getElementById('refresh-users').click(); await drain();
    assert.equal(f.document.querySelector('[data-edit-user="102"]'), null);
    f.enter('user-status-filter', 'deleted');
    assert.match(f.document.getElementById('users-list').textContent, /ingenieria.prueba/);
    assert.equal(f.document.querySelector('[data-user-status="102"]'), null);
    f.document.querySelector('[data-restore-user="102"]').click();
    assert.match(f.document.querySelector('dialog').textContent, /cuenta desactivada/);
    f.document.querySelector('[data-modal-close]').click(); assert.equal(f.users.get('102').deleted, true);
    f.document.querySelector('[data-restore-user="102"]').click(); await f.submit();
    assert.equal(f.users.get('102').deleted, false); assert.equal(f.users.get('102').active, false);
    assert.equal(f.document.getElementById('user-status-filter').value, 'inactive');
    assert.equal(f.document.querySelector('[data-user-status="102"]').textContent, 'Activar');
    assert.equal(f.calls.find(row => row.url.endsWith('/102/restore')).method, 'POST');
  } finally { f.dom.window.close(); }
});
test('crear una cuenta con filtros previos la muestra inmediatamente', async t => {
  const f = await browser(t);
  try {
    f.enter('user-role-filter', 'admin'); f.enter('user-connection-filter', 'online'); f.enter('user-status-filter', 'active'); f.enter('user-search', 'sin coincidencias');
    f.document.getElementById('new-user').click();
    for (const [id, value] of Object.entries({ 'account-name': 'Persona nueva', 'account-username': 'persona.nueva', 'account-role': 'ingenieria', 'account-password': 'nueva123', 'account-confirm': 'nueva123' })) f.enter(id, value);
    await f.submit();
    assert.equal(f.document.querySelector('dialog'), null); assert.match(f.document.getElementById('users-list').textContent, /persona.nueva/);
    assert.equal(f.document.getElementById('user-role-filter').value, ''); assert.equal(f.document.getElementById('user-connection-filter').value, ''); assert.equal(f.document.getElementById('user-status-filter').value, '');
  } finally { f.dom.window.close(); }
});
test('el intento de recrear una eliminada conserva el formulario y orienta a restaurarla', async t => {
  const f = await browser(t);
  try {
    Object.assign(f.users.get('102'), { active: false, deleted: true }); f.document.getElementById('new-user').click();
    for (const [id, value] of Object.entries({ 'account-name': 'Persona de prueba', 'account-username': 'ingenieria.prueba', 'account-role': 'ingenieria', 'account-password': 'nueva123', 'account-confirm': 'nueva123' })) f.enter(id, value);
    await f.submit(); assert.ok(f.document.querySelector('dialog')); assert.match(f.document.getElementById('modal-feedback').textContent, /Cuentas eliminadas/);
    assert.equal(f.users.size, 5); assert.equal(f.users.get('102').deleted, true); assert.equal(f.document.getElementById('modal-submit').disabled, false);
  } finally { f.dom.window.close(); }
});
