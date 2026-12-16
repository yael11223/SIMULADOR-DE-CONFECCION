const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const { moveFixture } = require('./order-queue-move.fixture.cjs');
const queue = require('../src/services/order-queue.service');
const workloads = require('../src/services/worker-load.service');
const repository = require('../src/repositories/daily.repository');
const drain = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve)); };
async function browser(t, { role = 'admin', shared = false, otherDay = false, idle = false } = {}) {
  const f = moveFixture(t), calls = [], actor = f.actors[role]; let failPreview = false;
  if (shared) f.snapshot.orders.find(row => row.id === '7').moduleIds = ['1', '2'];
  if(idle){f.snapshot.orders[0].active=false;f.snapshot.orders.find(row=>row.id==='3').moduleIds=['1','2'];}
  if (otherDay) {
    const scheduled = repository.scheduledLineOrders;
    t.mock.method(repository, 'scheduledLineOrders', async scope => [...await scheduled(scope), { orderId: '9', poNumber: 'OTRA-JORNADA', dayId: '99', dayName: 'Jornada siguiente', moduleId: '1', lineName: 'Línea 1', sequence: '9', waiting: true, active: false, dayActive: true, styleActive: true, lineActive: true }]);
  }
  const dom = new JSDOM(fs.readFileSync('public/ordenes.html', 'utf8'), { url: 'http://localhost:3000/ordenes.html', runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(() => dom.window.close()); const { window } = dom, { document } = window;
  window.setInterval = () => 1; window.matchMedia = () => ({ matches: false, addEventListener() {} });
  window.fetch = async (url, options = {}) => {
    const request = new URL(url, window.location.href), input = options.body ? JSON.parse(options.body) : null;
    calls.push({ path: request.pathname, method: options.method || 'GET', input });
    try {
      let data;
      if (request.pathname === '/api/auth/session') data = { user: { ...actor, roleName: role }, serverTime: '2026-12-10T15:03:00.000Z', csrfToken: 'a'.repeat(64) };
      else if (request.pathname === '/api/notifications') data = { feeds: {}, unavailable: [] };
      else if (request.pathname === '/api/styles') data = f.snapshot.styles;
      else if (request.pathname === '/api/days') data = [f.snapshot.day];
      else if (request.pathname === '/api/days/1') data = structuredClone(f.snapshot);
      else if (request.pathname === '/api/daily-orders/availability') data = await queue.schedule();
      else if (request.pathname === '/api/days/1/order-status') data = { dayId: '1', canManage: ['admin', 'administrativos'].includes(actor.role), deadlines: [], closures: [] };
      else if (request.pathname === '/api/admin/worker-loads/preview') { if (failPreview) { failPreview = false; throw Error('Fallo temporal de cálculo'); } data = workloads.build(f.snapshot, f.records, input); }
      else if (/^\/api\/daily-orders\/\d+\/queue-position$/.test(request.pathname)) data = await queue.move(request.pathname.split('/')[3], input, actor);
      else throw Error('Solicitud no prevista: ' + request.pathname);
      return { ok: true, status: 200, json: async () => ({ data }) };
    } catch (error) { return { ok: false, status: error.status || 503, json: async () => ({ message: error.message }) }; }
  };
  for (const file of ['common', 'ui', 'shift-tools', 'worker-loads', 'order-worker-picker']) window.eval(fs.readFileSync('public/js/' + file + '.js', 'utf8'));
  window.SACOP.progressOverview = { mount: () => ({ setDay: async () => {} }) }; window.SACOP.externalPreparations = { mount: () => ({ setDay: async () => {}, refresh() {} }) };
  window.eval(fs.readFileSync('public/js/orders.js', 'utf8')); await window.SACOP.ready; await drain();
  assert.equal(document.getElementById('feedback').hidden, true, document.getElementById('feedback').textContent);
  const button = (id = '7', command = 'first', lineId = '1') => document.querySelector('[data-queue-order="' + id + '"][data-queue-command="' + command + '"][data-queue-line="' + lineId + '"]');
  const open = async (id = '7', command = 'first') => { button(id, command).click(); await drain(); };
  const submit = async () => { document.getElementById('modal-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); await drain(); };
  const lineOrders = index => [...document.querySelectorAll('.order-queue-lane')[index].querySelectorAll('[data-order-card]')].map(node => node.dataset.orderCard);
  return { ...f, window, document, calls, button, open, submit, lineOrders, failNextPreview() { failPreview = true; } };
}

test('los controles solo aparecen en espera y cancelar conserva el orden y las asignaciones', async t => {
  const f = await browser(t), before = structuredClone(f.snapshot);
  assert.equal(f.document.querySelector('[data-order-card="1"] .queue-move-controls'), null);
  assert.equal(f.button('3').disabled, true); assert.equal(f.button('7', 'down').disabled, true);
  await f.open(); assert.match(f.document.querySelector('.queue-move-summary').textContent, /PO TEST-0007.*Posición 3 → 1/);
  assert.match(f.document.querySelector('dialog.sacop-dialog[open]').textContent, /al concluir la que está en producción/);
  f.document.querySelector('[data-modal-close]').click(); assert.deepEqual(f.snapshot, before);
  assert.equal(f.calls.some(row => row.path.endsWith('/queue-position')), false);
});

test('hacer siguiente actualiza las tarjetas y posiciones, conservando la otra línea y el trabajo preparado', async t => {
  const f = await browser(t), assignments = structuredClone(f.snapshot.assignments); await f.open(); await f.submit();
  assert.equal(f.document.querySelector('dialog.sacop-dialog[open]'), null);
  assert.deepEqual(f.lineOrders(0), ['1', '7', '3', '5']); assert.deepEqual(f.lineOrders(1), ['2', '4', '6']);
  assert.equal(f.button('7').disabled, true); assert.equal(f.button('3', 'up').disabled, false);
  assert.deepEqual(f.snapshot.assignments, assignments); assert.equal(f.snapshot.orders[0].active, true);
  const call = f.calls.find(row => row.path.endsWith('/queue-position')); assert.equal(call.input.position, 1); assert.equal(call.input.lineId, '1'); assert.match(call.input.revision, /^[a-f0-9]{64}$/);
});

test('mover la cola conserva las unidades que todavía no se guardaron en la preparación de otra PO', async t => {
  const f = await browser(t); f.document.querySelector('[data-prepare-order="3"]').click(); await drain();
  const input = f.document.querySelector('[data-units="1"][data-step="11"]'); input.value = '290'; input.dispatchEvent(new f.window.Event('input', { bubbles: true }));
  await f.open(); await f.submit();
  assert.equal(f.document.querySelector('[data-units="1"][data-step="11"]').value, '290');
  assert.equal(f.snapshot.assignments.find(row => row.routeId === 'prepared-3' && row.workerId === '1').units, '300');
  assert.equal(f.calls.some(row => /\/(preparation|save)$/.test(row.path)), false);
});

test('un cambio concurrente conserva la confirmación y requiere volver a elegir con la secuencia actual', async t => {
  const f = await browser(t); await f.open(); await queue.move('5', await f.request(), f.actors.office);
  const before = structuredClone(f.snapshot); await f.submit();
  assert.ok(f.document.querySelector('dialog.sacop-dialog[open]')); assert.match(f.document.getElementById('modal-feedback').textContent, /cola de PO cambió/); assert.deepEqual(f.snapshot, before);
  f.document.querySelector('[data-modal-close]').click(); await f.open(); await f.submit(); assert.deepEqual(await f.waiting('1'), ['7', '5', '3']);
});

test('si falla el cálculo después de guardar, el movimiento se confirma y no se vuelve a aplicar', async t => {
  const f = await browser(t); await f.open(); f.failNextPreview(); await f.submit();
  assert.equal(f.document.querySelector('dialog.sacop-dialog[open]'), null); assert.deepEqual(await f.waiting('1'), ['7', '3', '5']);
  assert.match(f.document.getElementById('feedback').textContent, /PO colocada como siguiente.*No se pudo actualizar/);
  assert.equal(f.calls.filter(row => row.path.endsWith('/queue-position')).length, 1);
});

test('Ingeniería conserva la consulta y preparación, sin controles para reorganizar la cola', async t => {
  const f = await browser(t, { role: 'engineer' });
  assert.equal(f.document.querySelector('.queue-move-controls'), null); assert.ok(f.document.querySelector('[data-prepare-order="3"]'));
});

test('la confirmación informa la prioridad compartida y envía el consentimiento para ambas líneas', async t => {
  const f = await browser(t, { shared: true }); await f.open();
  assert.match(f.document.querySelector('dialog.sacop-dialog[open]').textContent, /comparte Línea 1 y Línea 2/); await f.submit();
  assert.equal(f.calls.find(row => row.path.endsWith('/queue-position')).input.allowShared, true);
  assert.deepEqual(f.lineOrders(1), ['2', '7', '4', '6']);
});

test('la confirmación muestra si la posición de referencia pertenece a otra jornada', async t => {
  const f = await browser(t, { otherDay: true }); await f.open('7', 'down');
  assert.match(f.document.querySelector('dialog.sacop-dialog[open]').textContent, /otras jornadas/);
  assert.match(f.document.querySelector('dialog.sacop-dialog[open]').textContent, /PO OTRA-JORNADA/);
});

test('si la línea libre arranca la nueva prioridad, la vista cambia de preparación a producción', async t => {
  const f = await browser(t, { idle: true });
  f.document.querySelector('[data-prepare-order="7"]').click(); await drain();
  assert.match(f.document.getElementById('workspace-title').textContent, /Preparar/);
  await f.open(); assert.match(f.document.querySelector('dialog.sacop-dialog[open]').textContent, /podrá iniciar automáticamente/);
  await f.submit();
  assert.equal(f.document.querySelector('[data-order-card="7"] .order-state').textContent, 'En producción');
  assert.equal(f.document.querySelector('[data-order-card="7"] .queue-move-controls'), null);
  assert.equal(f.document.getElementById('queue-preparation-toolbar').hidden, true);
  assert.equal(f.document.getElementById('workspace-title').textContent.startsWith('Preparar'), false);
});
