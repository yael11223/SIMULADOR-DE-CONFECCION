const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const { fixture } = require('./external-preparations.fixture.cjs');
const workloads = require('../src/services/worker-load.service');
const queue = require('../src/services/order-queue.service');
const drain = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve)); };

async function browser(t, role = 'admin') {
  const f = fixture(t), actor = Object.values(f.actors).find(row => row.role === role), requests = [];
  f.snapshot.orders.push({ id: '3', styleId: '1', quantity: '300', moduleIds: ['1'], active: false, waiting: true, sequence: '3' });
  const dom = new JSDOM(fs.readFileSync('public/ordenes.html', 'utf8'), { url: 'http://localhost:3000/ordenes.html', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom, { document } = window; t.after(() => window.close());
  window.setInterval = () => 1; window.matchMedia = () => ({ matches: false, addEventListener() {} });
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new window.Event('close')); };
  window.fetch = async (url, options = {}) => {
    const request = new URL(url, window.location.href), body = options.body ? JSON.parse(options.body) : null;
    requests.push({ path: request.pathname, method: options.method || 'GET', body }); let value;
    if (request.pathname === '/api/auth/session') value = { user: { ...actor, roleName: 'Perfil de prueba' }, serverTime: '2026-12-10T15:03:00.000Z', csrfToken: 'a'.repeat(64) };
    else if (request.pathname === '/api/styles') value = f.snapshot.styles;
    else if (request.pathname === '/api/days') value = [f.snapshot.day];
    else if (request.pathname === '/api/days/1') value = structuredClone(f.snapshot);
    else if (request.pathname === '/api/daily-orders/availability') value = await queue.schedule();
    else if (request.pathname === '/api/days/1/order-status') value = { dayId: '1', canManage: ['admin', 'administrativos'].includes(role), deadlines: [], closures: [] };
    else if (request.pathname === '/api/admin/worker-loads/preview') value = workloads.build(f.snapshot, f.records, body);
    else if (/^\/api\/admin\/styles\/\d+\/operations$/.test(request.pathname)) value = { summary: { operationCount: 2, metrics: { totalSam: '1' } } };
    else if (request.pathname === '/api/daily-orders/3' && options.method === 'PUT') value = { id: '3', waiting: true, active: false, message: 'PO guardada en espera.' };
    else throw Error('Solicitud inesperada: ' + request.pathname);
    return { ok: true, status: 200, json: async () => ({ data: value }) };
  };
  for (const file of ['common', 'ui', 'shift-tools']) window.eval(fs.readFileSync('public/js/' + file + '.js', 'utf8'));
  window.SACOP.progressOverview = { mount: () => ({ setDay: async () => {} }) };
  window.SACOP.externalPreparations = { mount: () => ({ setDay: async () => {}, refresh() {} }) };
  window.eval(fs.readFileSync('public/js/orders.js', 'utf8')); await window.SACOP.ready; await drain();
  assert.equal(document.getElementById('feedback').hidden, true, document.getElementById('feedback').textContent);
  return { ...f, window, document, requests };
}

test('Inicio separa las líneas, conserva visible la PO en espera y no la presenta como concluida', async t => {
  const f = await browser(t), card = f.document.querySelector('[data-order-card="3"]');
  assert.equal(f.document.querySelectorAll('.order-queue-lane').length, 2);
  assert.equal(card.hidden, false); assert.match(card.textContent, /En espera/); assert.match(card.textContent, /Siguiente PO/);
  assert.equal(card.querySelector('[data-conclude-order]'), null); assert.equal(card.querySelector('[data-open-order]'), null);
  assert.ok(card.querySelector('[data-order-deadline]')); assert.equal(f.document.getElementById('past-orders').hidden, true);
  assert.ok(f.document.querySelector('nav a[href="/avances.html"]'));
});
test('una línea ocupada sigue siendo seleccionable y editar una PO pendiente conserva su programación', async t => {
  const f = await browser(t); f.document.getElementById('new-order').click();
  assert.equal(f.document.getElementById('order-save').disabled, false);
  assert.ok([...f.document.querySelectorAll('[name="modules"]')].every(input => !input.disabled));
  assert.match(f.document.getElementById('order-line-note').textContent, /automáticamente/);
  f.document.getElementById('order-cancel').click();
  f.document.querySelector('[data-edit-order="3"]').click(); await drain();
  assert.equal(f.document.getElementById('order-active').checked, true);
  assert.equal(f.document.querySelector('[name="modules"][value="1"]').checked, true);
  f.document.getElementById('order-form').dispatchEvent(new f.window.Event('submit', { bubbles: true, cancelable: true })); await drain();
  const saved = f.requests.find(row => row.path === '/api/daily-orders/3' && row.method === 'PUT');
  assert.equal(saved.body.active, true); assert.deepEqual(saved.body.moduleIds, ['1']);
});
test('Ingeniería puede consultar la secuencia pero no recibe controles para programar o eliminar PO', async t => {
  const f = await browser(t, 'ingenieria');
  assert.equal(f.document.getElementById('new-order').hidden, true);
  assert.equal(f.document.querySelector('[data-delete-order]'), null);
  assert.equal(f.document.querySelector('[data-order-card="3"] [data-edit-order]'), null);
});
