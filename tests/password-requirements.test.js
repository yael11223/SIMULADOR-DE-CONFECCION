const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const validate = require('../src/validators/auth');
const source = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const account = password => ({ name: 'Persona de prueba', username: 'cuenta.prueba', role: 'ingenieria', password });
const enter = (window, input, value) => { input.value = value; input.dispatchEvent(new window.Event('input', { bubbles: true })); };

test('el servidor acepta ocho caracteres, números y frases, y mantiene el límite superior', () => {
  for (const password of ['12345678', 'abcdefgh', 'frase de prueba', 'x'.repeat(128)]) assert.equal(validate.account(account(password)).password, password);
  for (const password of ['', '1234567', ' '.repeat(8), 'x'.repeat(129), 'prueba\0x']) assert.throws(() => validate.account(account(password)), { status: 422 });
  const { role, ...initial } = account('12345678');
  assert.equal(validate.account(initial, true).role, 'admin');
});
test('iniciar sesión conserva la validación de credenciales existentes', () => {
  assert.equal(validate.login({ username: 'cuenta.prueba', password: 'abc', role: 'ingenieria' }).password, 'abc');
  assert.equal(validate.login({ username: 'cuenta.prueba', password: ' clave de prueba ', role: 'ingenieria' }).password, ' clave de prueba ');
});
test('las marcas y el botón cambian al cumplir, corregir y perder los requisitos', () => {
  const dom = new JSDOM('<input id="password" type="password" minlength="8" maxlength="128"><input id="confirm" type="password"><div id="requirements"></div><button id="save">Crear</button>', { runScripts: 'outside-only' });
  try {
    const { window } = dom, document = window.document, password = document.getElementById('password'), confirm = document.getElementById('confirm'), root = document.getElementById('requirements'), submit = document.getElementById('save');
    window.eval(source('public/js/password-requirements.js'));
    window.SACOPPasswordRequirements.mount({ password, confirm, root, submit });
    assert.equal(submit.disabled, true);
    enter(window, password, '1234567'); enter(window, confirm, '1234567'); assert.equal(submit.disabled, true);
    enter(window, password, '12345678'); assert.equal(submit.disabled, true);
    enter(window, confirm, '12345678'); assert.equal(submit.disabled, false);
    assert.equal(root.querySelectorAll('[data-met="true"]').length, 4); assert.match(root.querySelector('[role=status]').textContent, /cumple todos los requisitos/);
    enter(window, confirm, '12345679'); assert.equal(submit.disabled, true); assert.match(confirm.validationMessage, /no coinciden/);
    enter(window, confirm, '12345678'); assert.equal(submit.disabled, false); assert.equal(confirm.validationMessage, '');
    enter(window, password, ' '.repeat(8)); enter(window, confirm, ' '.repeat(8)); assert.equal(submit.disabled, true);
    enter(window, password, 'x'.repeat(129)); enter(window, confirm, 'x'.repeat(129)); assert.equal(submit.disabled, true);
    enter(window, password, 'x'.repeat(128)); enter(window, confirm, 'x'.repeat(128)); assert.equal(submit.disabled, false);
    enter(window, password, ''); enter(window, confirm, ''); assert.equal(submit.disabled, true); assert.equal(root.querySelectorAll('[data-met="true"]').length, 0);
    assert.equal(root.textContent.includes('12345678'), false);
  } finally { dom.window.close(); }
});
async function loginPage(setup) {
  const dom = new JSDOM(source('public/login.html'), { url: 'http://localhost:3000/login/admin', runScripts: 'outside-only' });
  dom.window.fetch = async url => ({ ok: true, json: async () => ({ data: url.endsWith('/session') ? { user: null } : { required: setup } }) });
  dom.window.eval(source('public/js/password-requirements.js')); dom.window.eval(source('public/js/login.js'));
  for (let attempt = 0; attempt < 30 && dom.window.document.getElementById('login-fields').disabled; attempt++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(dom.window.document.getElementById('login-fields').disabled, false); return dom;
}
test('la primera cuenta de administrador usa ocho caracteres y muestra la confirmación en vivo', async () => {
  const dom = await loginPage(true);
  try {
    const { window } = dom, document = window.document, password = document.getElementById('login-password'), confirm = document.getElementById('login-confirm');
    assert.equal(password.minLength, 8); assert.equal(document.getElementById('login-password-requirements').hidden, false);
    enter(window, password, '12345678'); enter(window, confirm, '12345678'); assert.equal(document.getElementById('login-submit').disabled, false);
    enter(window, password, '1234567'); assert.equal(document.getElementById('login-submit').disabled, true);
  } finally { dom.window.close(); }
});
test('el login habitual no muestra requisitos de creación ni exige volver a confirmar', async () => {
  const dom = await loginPage(false);
  try {
    assert.equal(dom.window.document.getElementById('login-password-requirements').hidden, true);
    assert.equal(dom.window.document.getElementById('login-confirm-field').hidden, true);
    assert.equal(dom.window.document.getElementById('login-submit').disabled, false);
  } finally { dom.window.close(); }
});
test('una cuenta con contraseña de ocho caracteres puede crearse e iniciar sesión usando el hash', async t => {
  const repository = require('../src/repositories/auth.repository'), auth = require('../src/services/auth.service'); let saved;
  t.mock.method(repository, 'findUser', async username => saved?.username === username ? saved : null);
  t.mock.method(repository, 'usernameOwner', async username => saved?.username === username ? { id: saved.id, active: saved.active, deletedAt: null } : null);
  t.mock.method(repository, 'createUser', async value => { saved = { ...value, id: '201', active: true }; return saved; });
  t.mock.method(repository, 'createSession', async () => {});
  const created = await auth.createUser(account('12345678'));
  assert.equal(created.username, 'cuenta.prueba'); assert.equal(Object.hasOwn(created, 'password'), false); assert.equal(Object.hasOwn(created, 'passwordHash'), false);
  assert.match(saved.passwordHash, /^scrypt\$/); assert.notEqual(saved.passwordHash, '12345678'); assert.equal(saved.password, undefined);
  const result = await auth.login({ username: 'cuenta.prueba', password: '12345678', role: 'ingenieria' });
  assert.equal(result.user.id, '201');
  await assert.rejects(auth.login({ username: 'cuenta.prueba', password: '87654321', role: 'ingenieria' }), { status: 401 });
});
