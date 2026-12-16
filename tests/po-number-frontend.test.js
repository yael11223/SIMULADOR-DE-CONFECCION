const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const { orders } = require('./po-number.fixture.cjs');
const daily = require('../src/services/daily.service');
const workloads = require('../src/services/worker-load.service');
const queue = require('../src/services/order-queue.service');
const drain = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve)); };
async function browser(t, { duplicate = false } = {}) {
  const f = orders(t), calls = [];
  if (duplicate) f.snapshot.orders[0].poNumber = '000123-A';
  const dom = new JSDOM(fs.readFileSync('public/ordenes.html', 'utf8'), { url: 'http://localhost:3000/ordenes.html', runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(() => dom.window.close()); const { window } = dom, { document } = window;
  window.setInterval = () => 1; window.matchMedia = () => ({ matches: false, addEventListener() {} });
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new window.Event('close')); };
  window.fetch = async (url, options = {}) => {
    const request = new URL(url, window.location.href), input = options.body ? JSON.parse(options.body) : null;
    calls.push({ path: request.pathname, method: options.method || 'GET', input });
    try {
      let data;
      if (request.pathname === '/api/auth/session') data = { user: { ...f.actors.admin, roleName: 'Administrador' }, serverTime: '2026-12-10T15:03:00.000Z', csrfToken: 'a'.repeat(64) };
      else if (request.pathname === '/api/notifications') data = { feeds: {}, unavailable: [] };
      else if (request.pathname === '/api/styles') data = f.snapshot.styles;
      else if (request.pathname === '/api/days') data = [f.snapshot.day];
      else if (request.pathname === '/api/days/1') data = structuredClone(f.snapshot);
      else if (request.pathname === '/api/daily-orders/availability') data = await queue.schedule();
      else if (request.pathname === '/api/days/1/order-status') data = { dayId: '1', canManage: true, deadlines: [], closures: [] };
      else if (request.pathname === '/api/admin/worker-loads/preview') data = workloads.build(f.snapshot, f.records, input);
      else if (/^\/api\/admin\/styles\/\d+\/operations$/.test(request.pathname)) data = { summary: { operationCount: 2, metrics: { totalSam: '1' } } };
      else if (request.pathname === '/api/daily-orders' && options.method === 'POST') data = await daily.saveOrder(input, null, f.actors.admin);
      else if (/^\/api\/daily-orders\/\d+$/.test(request.pathname) && options.method === 'PUT') data = await daily.saveOrder(input, request.pathname.split('/').at(-1), f.actors.admin);
      else throw Error('Solicitud no prevista: ' + request.pathname);
      return { ok: true, status: 200, json: async () => ({ data }) };
    } catch (error) { return { ok: false, status: error.status || 503, json: async () => ({ message: error.message }) }; }
  };
  for (const file of ['common', 'ui', 'shift-tools', 'worker-loads', 'order-worker-picker']) window.eval(fs.readFileSync('public/js/' + file + '.js', 'utf8'));
  window.SACOP.progressOverview = { mount: () => ({ setDay: async () => {} }) }; window.SACOP.externalPreparations = { mount: () => ({ setDay: async () => {}, refresh() {} }) };
  window.eval(fs.readFileSync('public/js/orders.js', 'utf8')); await window.SACOP.ready; await drain();
  assert.equal(document.getElementById('feedback').hidden, true, document.getElementById('feedback').textContent);
  const fill = (id, value) => { const control = document.getElementById(id); control.value = value; control.dispatchEvent(new window.Event('change', { bubbles: true })); };
  const submit = async () => { document.getElementById('order-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); await drain(); };
  const newOrder = () => { document.getElementById('new-order').click(); fill('order-style', '1'); fill('order-quantity', '75'); document.querySelector('[name="modules"][value="1"]').checked = true; };
  return { ...f, window, document, calls, fill, submit, newOrder };
}

test('crear pide el ID manual, conserva ceros y lo muestra en la PO en espera y su carga prevista', async t => {
  const f = await browser(t); f.newOrder();
  assert.equal(f.document.getElementById('order-po-number').type, 'text'); assert.equal(f.document.getElementById('order-po-number').required, true);
  await f.submit(); assert.equal(f.calls.some(row => row.method === 'POST' && row.path === '/api/daily-orders'), false);
  f.fill('order-po-number', '000123-A'); await f.submit();
  const saved = f.snapshot.orders.find(row => row.poNumber === '000123-A'); assert.ok(saved); assert.equal(saved.waiting, true);
  assert.match(f.document.querySelector('[data-order-card="' + saved.id + '"] h3').textContent, /^PO 000123-A$/);
  const request = f.calls.find(row => row.method === 'POST' && row.path === '/api/daily-orders'); assert.equal(request.input.poNumber, '000123-A');
  f.document.querySelector('[data-prepare-order="' + saved.id + '"]').click(); await drain();
  assert.match(f.document.getElementById('workspace-title').textContent, /PO 000123-A/);
});

test('un ID repetido conserva el formulario, el valor y las cantidades para poder corregirlo', async t => {
  const f = await browser(t, { duplicate: true }); f.newOrder(); f.fill('order-po-number', '000123-a'); await f.submit();
  assert.equal(f.document.getElementById('order-editor').open, true); assert.match(f.document.getElementById('order-feedback').textContent, /ya está registrado/);
  assert.equal(f.document.getElementById('order-po-number').value, '000123-a'); assert.equal(f.document.getElementById('order-quantity').value, '75');
  assert.equal(f.snapshot.orders.length, 2);
  f.fill('order-po-number', '000124-A'); await f.submit(); assert.equal(f.document.getElementById('order-editor').open, false);
});

test('una PO anterior muestra referencia interna hasta capturar su ID y conserva asignaciones y URLs internas', async t => {
  const f = await browser(t), assignments = structuredClone(f.snapshot.assignments);
  assert.match(f.document.querySelector('[data-order-card="1"] h3').textContent, /ref. interna #1/);
  f.document.querySelector('[data-edit-order="1"]').click(); await drain();
  assert.equal(f.document.getElementById('order-po-number').value, '');
  f.fill('order-po-number', '000987-X'); await f.submit();
  assert.equal(f.document.querySelector('[data-order-card="1"] h3').textContent, 'PO 000987-X');
  assert.equal(f.snapshot.orders[0].id, '1'); assert.deepEqual(f.snapshot.assignments, assignments);
  assert.ok(f.calls.find(row => row.method === 'PUT' && row.path === '/api/daily-orders/1'));
  f.document.querySelector('[data-edit-order="1"]').click(); await drain();
  assert.equal(f.document.getElementById('order-po-number').value, '000987-X'); assert.equal(f.document.getElementById('order-po-number').required, true);
});
