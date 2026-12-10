const test = require('node:test');
const assert = require('node:assert/strict');
const { page, wait } = require('./browser-fixture.cjs');
const { session } = require('./auth-fixture.cjs');

test('El administrador ve su nombre, rol, reloj y la sección de usuarios', async t => {
  const context = session(); context.user.name = '<img src=x onerror=alert(1)>';
  const { document: d, errors } = await page(t, 'usuarios.html', async () => [context.user], '', context);
  assert.equal(d.getElementById('session-name').textContent, context.user.name);
  assert.equal(d.querySelector('.session-identity img'), null);
  assert.equal(d.getElementById('session-role').textContent, 'Administrador');
  assert.match(d.getElementById('session-time').textContent, /^\d{2}:\d{2}:\d{2}$/);
  assert.ok(d.querySelector('a.nav-item[href="/usuarios.html"]'));
  assert.equal(d.querySelectorAll('#users-list tbody tr').length, 1);
  assert.equal(d.querySelector('#users-list img'), null);
  assert.deepEqual(errors, []);
});

test('Crear una cuenta envía nombre, rol y contraseña con CSRF, y limpia el formulario al cerrar', async t => {
  const context = session(); let written;
  const value = await page(t, 'usuarios.html', async (url, method, body) => {
    if (method === 'POST') { written = body; return { id: '2', name: body.name, username: body.username, role: body.role, roleName: 'Ingeniería', active: true }; }
    return [context.user];
  });
  const { document: d, window: w, requests, errors } = value;
  d.getElementById('new-user').click(); const dialog = d.querySelector('dialog');
  const set = (id, text) => { d.getElementById(id).value = text; };
  set('account-name', 'Persona de ingeniería'); set('account-username', 'persona.ingenieria'); set('account-role', 'ingenieria');
  set('account-password', 'Una frase extensa de pruebas'); set('account-confirm', 'No coincide la contraseña');
  dialog.querySelector('form').dispatchEvent(new w.Event('submit', { cancelable: true }));
  await wait(() => !d.getElementById('modal-feedback').hidden);
  assert.match(d.getElementById('modal-feedback').textContent, /no coinciden/); assert.equal(written, undefined);
  set('account-confirm', 'Una frase extensa de pruebas');
  d.getElementById('account-toggle-password').click(); assert.equal(d.getElementById('account-password').type, 'text');
  dialog.querySelector('form').dispatchEvent(new w.Event('submit', { cancelable: true }));
  await wait(() => !d.querySelector('dialog'));
  assert.equal(written.role, 'ingenieria'); assert.equal(written.name, 'Persona de ingeniería'); assert.equal(written.username, 'persona.ingenieria');
  assert.equal(requests.find(req => req.method === 'POST').headers['X-CSRF-Token'], context.csrfToken);
  assert.equal(dialog.querySelector('#account-password').value, ''); assert.equal(dialog.querySelector('#account-confirm').value, '');
  assert.equal(d.querySelectorAll('#users-list tbody tr').length, 2);
  d.getElementById('user-role-filter').value = 'ingenieria'; d.getElementById('user-role-filter').dispatchEvent(new w.Event('change'));
  assert.equal(d.querySelectorAll('#users-list tbody tr').length, 1); assert.match(d.getElementById('users-list').textContent, /Persona de ingeniería/);
  assert.deepEqual(errors, []);
});

test('El perfil de ingeniería conserva su nombre y reloj sin mostrar la gestión de usuarios', async t => {
  const context = session(); context.user = { ...context.user, role: 'ingenieria', roleName: 'Ingeniería', name: 'Persona de ingeniería' };
  const { document: d, errors } = await page(t, 'ordenes.html', async () => [], '', context);
  assert.equal(d.getElementById('session-role').textContent, 'Ingeniería');
  assert.equal(d.querySelector('a.nav-item[href="/usuarios.html"]'), null);
  assert.deepEqual([...d.querySelectorAll('.sidebar a.nav-item')].map(link => link.getAttribute('href')), ['/ordenes.html', '/operaciones.html', '/operarios.html', '/estilos.html', '/areas-modulos.html', '/integracion.html']);
  assert.equal(d.getElementById('day-form').hidden, false);
  assert.ok(d.getElementById('session-time').textContent);
  assert.deepEqual(errors, []);
});

test('El administrador asigna un módulo a la cuenta del líder desde Usuarios y accesos', async t => {
  const context = session(), leader = { id: '2', name: 'Líder en memoria', username: 'lider.prueba', role: 'lideres-linea', roleName: 'Líderes de línea', active: true };
  let written;
  const { document: d, window: w, requests, errors } = await page(t, 'usuarios.html', async (url, method, body) => {
    if (url.pathname === '/api/progress/alerts') return { rows: [], unread: 0 };
    if (url.pathname.endsWith('/module')) {
      if (method === 'PUT') { written = body; return { saved: true, moduleId: body.moduleId }; }
      return { user: { ...leader, moduleId: '1' }, modules: [{ id: '1', name: 'Preparación delantera' }, { id: '2', name: 'Ensamble' }] };
    }
    return [leader];
  }, '', context);
  d.querySelector('[data-leader-module="2"]').click(); await wait(() => d.getElementById('leader-module'));
  assert.equal(d.getElementById('leader-module').value, '1'); d.getElementById('leader-module').value = '2';
  d.querySelector('dialog form').dispatchEvent(new w.Event('submit', { cancelable: true })); await wait(() => written && !d.querySelector('dialog'));
  assert.deepEqual(written, { moduleId: '2' }); assert.equal(requests.find(row => row.method === 'PUT').headers['X-CSRF-Token'], context.csrfToken); assert.deepEqual(errors, []);
});

test('Eliminar usuario muestra confirmación, permite cancelar y protege la cuenta propia del administrador', async t => {
  const context = session(), other = { id: '2', name: '<img src=x onerror=alert(1)>', username: 'persona.ingenieria', role: 'ingenieria', roleName: 'Ingeniería', active: true };
  const { document: d, requests, errors } = await page(t, 'usuarios.html', async url => url.pathname === '/api/auth/users' ? [context.user, other] : { unread: 0 }, '', context);
  assert.equal(d.querySelector('[data-delete-user="1"]').disabled, true);
  d.querySelector('[data-delete-user="2"] i').click();
  const modal = d.querySelector('dialog'); assert.match(modal.textContent, /¿Estás seguro/); assert.match(modal.textContent, /persona.ingenieria/);
  assert.equal(modal.querySelector('img'), null); assert.match(modal.textContent, /historial de producción se conservará/);
  d.querySelector('dialog [data-modal-close]').click();
  assert.equal(d.querySelectorAll('#users-list tbody tr').length, 2); assert.equal(requests.some(row => row.method === 'DELETE'), false);
  assert.deepEqual(errors, []);
});

test('Confirmar la eliminación retira solo esa cuenta y actualiza sus indicadores sin duplicar peticiones', async t => {
  const context = session(), other = { id: '2', name: 'Persona de ingeniería', username: 'persona.ingenieria', role: 'ingenieria', roleName: 'Ingeniería', active: true };
  let release; const pending = new Promise(resolve => { release = resolve; });
  const { document: d, window: w, requests, errors } = await page(t, 'usuarios.html', async (url, method) => {
    if (method === 'DELETE') { await pending; return { id: '2', removed: true }; }
    return url.pathname === '/api/auth/users' ? [context.user, other] : { unread: 0 };
  }, '', context);
  d.querySelector('[data-delete-user="2"]').click(); const form = d.querySelector('dialog form');
  form.dispatchEvent(new w.Event('submit', { cancelable: true })); form.dispatchEvent(new w.Event('submit', { cancelable: true }));
  await wait(() => requests.some(row => row.method === 'DELETE'));
  assert.equal(d.getElementById('modal-submit').disabled, true); release();
  await wait(() => !d.querySelector('dialog'));
  assert.equal(d.querySelectorAll('#users-list tbody tr').length, 1); assert.ok(d.querySelector('[data-delete-user="1"]'));
  assert.equal(d.querySelector('[data-delete-user="2"]'), null); assert.equal(d.querySelectorAll('#user-stats .stat-card')[2].querySelector('strong').textContent, '0');
  const deletion = requests.filter(row => row.method === 'DELETE'); assert.equal(deletion.length, 1);
  assert.equal(deletion[0].path, '/api/auth/users/2'); assert.equal(deletion[0].headers['X-CSRF-Token'], context.csrfToken);
  assert.match(d.getElementById('feedback').textContent, /acceso quedó revocado/); assert.deepEqual(errors, []);
});

test('Un fallo al eliminar conserva la cuenta y muestra el motivo dentro de la confirmación', async t => {
  const context = session(), other = { id: '2', name: 'Otra persona', username: 'otra.persona', role: 'ingenieria', roleName: 'Ingeniería', active: true };
  const { document: d, window: w, errors } = await page(t, 'usuarios.html', async (url, method) => method === 'DELETE' ? Response.json({ message: 'No fue posible eliminar la cuenta. Intenta nuevamente.' }, { status: 503 }) : url.pathname === '/api/auth/users' ? [context.user, other] : { unread: 0 }, '', context);
  d.querySelector('[data-delete-user="2"]').click(); d.querySelector('dialog form').dispatchEvent(new w.Event('submit', { cancelable: true }));
  await wait(() => !d.getElementById('modal-feedback').hidden);
  assert.match(d.getElementById('modal-feedback').textContent, /Intenta nuevamente/);
  assert.equal(d.querySelectorAll('#users-list tbody tr').length, 2); assert.equal(d.getElementById('modal-submit').disabled, false);
  assert.deepEqual(errors, []);
});
