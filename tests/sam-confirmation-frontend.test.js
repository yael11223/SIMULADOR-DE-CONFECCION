const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const { samFixture } = require('./sam-confirmation.fixture.cjs');
const catalogs = require('../src/config/catalogs');
const drain = async () => { for (let index = 0; index < 10; index++) await new Promise(resolve => setImmediate(resolve)); };
async function browser(t) {
  const f = samFixture(t), calls = [];
  f.records.operaciones[0].SAMPorConfirmar = true;
  f.records.operaciones[1].SAMPorPieza = null;
  f.records.operaciones.push({ ...f.records.operaciones[0], OperacionId: 3, Codigo: 'OP-3', Nombre: 'Operación confirmada', SAMPorPieza: '1.2', SAMPorConfirmar: false });
  const dom = new JSDOM(fs.readFileSync('public/operaciones.html', 'utf8'), { url: 'http://localhost:3000/operaciones.html', runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(() => dom.window.close()); const { window } = dom, { document } = window;
  window.setInterval = () => 1; window.matchMedia = () => ({ matches: false, addEventListener() {} });
  window.fetch = async (url, options = {}) => {
    const request = new URL(url, window.location.href), body = options.body ? JSON.parse(options.body) : null;
    calls.push({ path: request.pathname, method: options.method || 'GET', body });
    try {
      let data;
      if (request.pathname === '/api/auth/session') data = { user: { ...f.actors.admin, roleName: 'Administrador' }, serverTime: '2026-12-10T15:03:00.000Z', csrfToken: 'a'.repeat(64) };
      else if (request.pathname === '/api/notifications') data = { feeds: {}, unavailable: [] };
      else if (request.pathname === '/api/catalogs/meta') data = catalogs.metadata();
      else if (request.pathname === '/api/admin/data') data = structuredClone(f.records);
      else if (request.pathname === '/api/catalogs/operaciones') data = await require('../src/services/catalog.service').save('operaciones', body, options.method === 'PUT', f.actors.admin);
      else throw Error('Solicitud inesperada: '+request.pathname);
      return { ok: true, status: 200, json: async () => ({ data }) };
    } catch (error) { return { ok: false, status: error.status || 503, json: async () => ({ message: error.message }) }; }
  };
  for (const script of ['common', 'ui', 'operation-personnel', 'operation-code', 'admin']) window.eval(fs.readFileSync('public/js/'+script+'.js', 'utf8'));
  await window.SACOP.ready; await drain();
  assert.equal(document.getElementById('feedback').hidden, true, document.getElementById('feedback').textContent);
  const submit = async () => { document.getElementById('modal-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); await drain(); };
  return { ...f, window, document, calls, submit };
}
test('crear y editar muestran la casilla; confirmar conserva el valor y actualiza la etiqueta', async t => {
  const f = await browser(t); assert.equal(f.document.querySelectorAll('#admin-list .sam-pending-badge').length, 1);
  f.document.getElementById('new-record').click(); assert.ok(f.document.getElementById('edit-SAMPorConfirmar')); assert.equal(f.document.getElementById('edit-SAMPorConfirmar').checked, false);
  f.document.querySelector('[data-modal-close]').click();
  f.document.querySelector('[data-edit="1"]').click();
  assert.equal(f.document.getElementById('edit-SAMPorConfirmar').checked, true); assert.equal(f.document.getElementById('edit-SAMPorPieza').value, '0.5');
  f.document.getElementById('edit-SAMPorConfirmar').checked = false; await f.submit();
  assert.equal(f.document.querySelector('dialog'), null); assert.equal(f.records.operaciones[0].SAMPorPieza, '0.5'); assert.equal(f.records.operaciones[0].SAMPorConfirmar, false);
  const request = f.calls.find(row => row.method === 'PUT'); assert.equal(request.body.values.SAMPorConfirmar, false); assert.equal(Object.hasOwn(request.body.values, 'SAMPorPieza'), false);
  assert.equal(f.document.querySelectorAll('#admin-list .sam-pending-badge').length, 0);
});
test('el filtro distingue los SAM por confirmar, los ausentes y los confirmados', async t => {
  const f = await browser(t), filter = f.document.getElementById('sam-filter');
  for (const [value, code] of [['pending', 'OP-1'], ['missing', 'OP-2'], ['confirmed', 'OP-3']]) {
    filter.value = value; filter.dispatchEvent(new f.window.Event('change'));
    assert.equal(f.document.querySelectorAll('#admin-list tbody tr').length, 1); assert.match(f.document.getElementById('admin-list').textContent, new RegExp(code));
  }
});
test('el aviso provisional acompaña las estimaciones y un cambio concurrente impide confirmar un SAM distinto', async t => {
  const f = await browser(t);
  const notice = f.window.SACOP.samNotice({ operations: [{ samPending: true, metrics: { quantity: '20', sam: '0.5' } }] });
  assert.match(notice, /Estimación provisional/); assert.match(notice, /SAM por confirmar/);
  f.document.querySelector('[data-edit="1"]').click(); f.records.operaciones[0].SAMPorPieza = '0.7'; f.document.getElementById('edit-SAMPorConfirmar').checked = false;
  await f.submit(); assert.ok(f.document.querySelector('dialog')); assert.match(f.document.getElementById('modal-feedback').textContent, /Otro usuario cambió/);
  assert.equal(f.records.operaciones[0].SAMPorConfirmar, true); assert.equal(f.records.operaciones[0].SAMPorPieza, '0.7');
});
