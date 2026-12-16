const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const { queueFixture } = require('./queued-workload.fixture.cjs');
const workloads = require('../src/services/worker-load.service');
const queue = require('../src/services/order-queue.service');
const drain = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve)); };
async function browser(t, setup = () => {}) {
  const f = queueFixture(t), calls = []; let fail = false;
  setup(f);
  const dom = new JSDOM(fs.readFileSync('public/ordenes.html', 'utf8'), { url: 'http://localhost:3000/ordenes.html', runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(() => dom.window.close()); const { window } = dom, { document } = window;
  window.setInterval = () => 1; window.matchMedia = () => ({ matches: false, addEventListener() {} });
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
      else if (request.pathname === '/api/admin/worker-loads/preview') { if (fail) { fail = false; throw Error('No se pudo actualizar la previsión'); } data = workloads.build(f.snapshot, f.records, input); }
      else if (request.pathname === '/api/admin/worker-loads/preparation') data = await workloads.savePreparation(input, f.actors.admin);
      else if (request.pathname === '/api/admin/worker-loads/save') data = await workloads.save(input);
      else throw Error('Solicitud no prevista: ' + request.pathname);
      return { ok: true, status: 200, json: async () => ({ data }) };
    } catch (error) { return { ok: false, status: error.status || 503, json: async () => ({ message: error.message }) }; }
  };
  for (const file of ['common', 'ui', 'shift-tools', 'worker-loads', 'order-worker-picker']) window.eval(fs.readFileSync('public/js/' + file + '.js', 'utf8'));
  window.SACOP.progressOverview = { mount: () => ({ setDay: async () => {} }) };
  window.SACOP.externalPreparations = { mount: () => ({ setDay: async () => {}, refresh() {} }) };
  window.eval(fs.readFileSync('public/js/orders.js', 'utf8')); await window.SACOP.ready; await drain();
  assert.equal(document.getElementById('feedback').hidden, true, document.getElementById('feedback').textContent);
  const open = async (id = '1') => { document.querySelector('[data-' + (id === '3' ? 'prepare' : 'open') + '-order="' + id + '"]').click(); await drain(); };
  const choose = id => { const radio = document.querySelector('[name="order-worker-choice"][value="' + id + '"]'); radio.checked = true; radio.dispatchEvent(new window.Event('change', { bubbles: true })); };
  const search = text => { const control = document.getElementById('order-worker-search'); control.value = text; control.dispatchEvent(new window.Event('input', { bubbles: true })); };
  const submit = async () => { document.getElementById('modal-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); await drain(); };
  return { ...f, window, document, calls, open, choose, search, submit, failNextPreview() { fail = true; } };
}

test('asignar abre una ventana con contexto y oscurece el fondo; buscar respeta las habilidades y los empleados', async t => {
  const f = await browser(t); await f.open();
  f.document.querySelector('[data-show-candidates="11"]').click(); await drain();
  assert.ok(f.document.querySelector('dialog.order-worker-picker')); assert.equal(f.document.body.classList.contains('worker-picker-open'), true);
  assert.match(f.document.querySelector('.picker-operation-context').textContent, /PO TEST-0001 · Línea 1/);
  assert.match(f.document.querySelector('.picker-operation-context').textContent, /Operación regular/);
  f.search('navarrete maria'); assert.equal(f.document.querySelectorAll('[data-picker-worker]').length, 1);
  assert.ok(f.document.querySelector('[data-picker-worker="2"]')); assert.equal(f.document.querySelector('[data-picker-worker="3"]'), null);
  f.search('00014637'); assert.ok(f.document.querySelector('[data-picker-worker="2"]'));
  f.search('inexistente'); assert.match(f.document.querySelector('.picker-candidates').textContent, /No hay coincidencias/);
  f.document.querySelector('[data-modal-close]').click(); assert.equal(f.document.body.classList.contains('worker-picker-open'), false);
  assert.equal(f.calls.some(row => row.path.endsWith('/preparation') || row.path.endsWith('/save')), false);
});

test('cambiar sustituye solo a la persona elegida, conserva sus unidades y mantiene el cambio pendiente', async t => {
  const f = await browser(t), before = structuredClone(f.snapshot); await f.open();
  f.document.querySelector('[data-replace-worker="1"]').click(); await drain();
  assert.match(f.document.querySelector('.picker-operation-context').textContent, /sustituir a Operaria natural/);
  f.choose('2'); await f.submit();
  assert.equal(f.document.querySelector('dialog.order-worker-picker'), null, f.document.getElementById('modal-feedback')?.textContent);
  assert.ok(f.document.querySelector('[data-units="2"][data-step="11"]'));
  assert.equal(f.document.querySelector('[data-units="2"]').value, '100');
  assert.equal(f.document.querySelector('[data-units="1"]'), null);
  const request = f.calls.filter(row => row.path.endsWith('/preview')).at(-1);
  assert.deepEqual(request.input.operationsDraft, [{ orderId: '1', styleOperationId: '11', moduleId: '1', workers: [{ workerId: '2', units: '100', active: true }] }]);
  assert.deepEqual(f.snapshot, before, 'editar no guarda ni activa las PO');
});

test('consultar las operaciones de una persona vuelve al selector conservando búsqueda y elección', async t => {
  const f = await browser(t); await f.open(); f.document.querySelector('[data-replace-worker="1"]').click(); await drain();
  f.search('maria'); f.choose('2'); f.document.querySelector('[data-picker-inspect="2"]').click(); await drain();
  assert.ok(f.document.querySelector('dialog.worker-inspector'));
  f.document.querySelector('[data-modal-close]').click(); await drain();
  assert.ok(f.document.querySelector('dialog.order-worker-picker')); assert.equal(f.document.getElementById('order-worker-search').value, 'maria');
  assert.equal(f.document.querySelector('[name="order-worker-choice"][value="2"]').checked, true);
});

test('cancelar o una falla de cálculo conserva la asignación original y la elección para corregirla', async t => {
  const f = await browser(t); await f.open(); f.document.querySelector('[data-replace-worker="1"]').click(); await drain();
  f.choose('2'); f.failNextPreview(); await f.submit();
  assert.ok(f.document.querySelector('dialog.order-worker-picker')); assert.match(f.document.getElementById('modal-feedback').textContent, /No se pudo actualizar/);
  assert.equal(f.document.querySelector('[name="order-worker-choice"][value="2"]').checked, true);
  f.document.querySelector('[data-modal-close]').click(); assert.ok(f.document.querySelector('[data-units="1"]'));
  assert.equal(f.document.querySelector('[data-units="2"]'), null);
});

test('la próxima carga aparece al operario y se puede preparar y guardar sin iniciar la PO ni guardar análisis', async t => {
  const f = await browser(t); await f.open();
  assert.match(f.document.querySelector('[data-planned-worker="1"]').textContent, /PO TEST-0003/);
  await f.open('3'); assert.equal(f.document.getElementById('queue-preparation-toolbar').hidden, false);
  assert.match(f.document.getElementById('workspace-title').textContent, /Preparar PO TEST-0003/);
  f.document.querySelector('[data-replace-worker="1"]').click(); await drain(); f.search('maria'); f.choose('2'); await f.submit();
  assert.equal(f.document.querySelector('[data-units="2"]').value, '300');
  assert.match(f.document.querySelector('[data-planned-worker="2"]').textContent, /187.5/);
  f.document.getElementById('save-order-preparation').click(); await drain();
  assert.equal(f.calls.filter(row => row.path.endsWith('/preparation')).length, 1);
  assert.equal(f.calls.some(row => row.path.endsWith('/save')), false);
  assert.equal(f.snapshot.orders.find(row => row.id === '3').waiting, true);
  assert.equal(f.snapshot.orders.find(row => row.id === '3').active, false);
  assert.equal(f.document.querySelector('[data-units="2"]').value, '300');
  assert.equal(f.document.getElementById('save-order-preparation').disabled, false);
});

test('las dos barras existentes incluyen la carga siguiente y el mismo saldo aparece en la ventana del operario', async t => {
  const f = await browser(t); await f.open();
  const row = f.document.querySelector('[data-plan-step="11"] .assigned-person'), bars = row.querySelector('.worker-capacity');
  assert.equal(bars.querySelectorAll('.capacity-meter').length, 1);
  assert.equal(bars.querySelectorAll('.improvement-meter').length, 1);
  assert.equal(f.document.querySelector('.planned-work-meter'), null, 'no se agrega una tercera gráfica');
  assert.equal(bars.querySelectorAll('.capacity-operation:not(.is-next)').length, 2);
  const next = bars.querySelector('.capacity-operation.is-next');
  assert.ok(next); assert.match(next.title, /Siguiente · Línea 1 · PO TEST-0003/);
  assert.equal(next.textContent, '3');
  assert.equal(bars.querySelectorAll('.improvement-operation.is-next').length, 1);
  assert.match(bars.querySelector('.operation-percent-label.is-next').textContent, /Siguiente.*Op\. 3.*22\.22 %/);
  assert.match(bars.querySelector('[data-line-operation-count="1"]').textContent, /2 operaciones/);
  assert.match(bars.querySelector('.capacity-time').textContent, /Tiempo restante previsto: 375 min 00 s/);
  assert.match(bars.querySelector('.next-work').textContent, /Carga total prevista: 44\.44 %/);
  assert.match(bars.querySelector('.capacity-free').textContent, /55\.56 %/);
  next.click(); await drain();
  const inspector = f.document.querySelector('dialog.worker-inspector');
  assert.ok(inspector); assert.match(inspector.textContent, /Tiempo restante previsto375 min 00 s/);
  assert.match(inspector.textContent, /Carga total prevista44\.4444 %/);
  const futureRow = [...inspector.querySelectorAll('tbody tr')].find(node => node.textContent.includes('TEST-0003'));
  assert.ok(futureRow); assert.match(futureRow.textContent, /Siguiente/);
  assert.equal(futureRow.querySelector('.operation-position').textContent, '3');
  assert.equal(inspector.querySelectorAll('svg circle.is-next').length, 1);
  assert.equal(inspector.querySelectorAll('figure').length, 1, 'se conserva únicamente la gráfica circular existente');
  assert.equal(f.calls.some(call => call.method !== 'GET' && !call.path.endsWith('/preview')), false);
});

test('una persona preparada solo para la siguiente PO muestra sus minutos futuros dentro de las barras', async t => {
  const f = await browser(t, f => { f.snapshot.assignments.find(row => row.routeId === 'prepared-3').workerId = '2'; });
  await f.open('3');
  const bars = f.document.querySelector('[data-plan-step="11"] .assigned-person .worker-capacity');
  assert.equal(bars.querySelectorAll('.capacity-operation.is-next').length, 1);
  assert.equal(bars.querySelectorAll('.capacity-operation:not(.is-next)').length, 0);
  assert.match(bars.querySelector('.capacity-time').textContent, /Tiempo restante previsto: 487 min 30 s/);
  assert.match(bars.querySelector('.next-work').textContent, /187\.5 min/);
  assert.match(bars.querySelector('.next-work').textContent, /Actual 0 %/);
  assert.match(bars.querySelector('.capacity-heading').textContent, /675 min = 100 %/);
});

test('la carga siguiente que rebasa la jornada muestra el exceso y conserva todos los tramos', async t => {
  const f = await browser(t, f => {
    f.order.quantity = '1500'; f.snapshot.assignments.find(row => row.routeId === 'prepared-3').units = '1500';
  });
  await f.open();
  const bars = f.document.querySelector('[data-plan-step="11"] .assigned-person .worker-capacity');
  assert.match(bars.querySelector('.capacity-time').textContent, /Tiempo excedido previsto: 225 min 00 s/);
  assert.match(bars.querySelector('.next-work').textContent, /Carga total prevista: 133\.33 %/);
  assert.match(bars.querySelector('.capacity-free').textContent, /0 %/);
  assert.equal(bars.querySelectorAll('.capacity-operation').length, 3);
  assert.ok(bars.querySelector('.capacity-meter.danger .capacity-limit'));
  const widths = [...bars.querySelectorAll('.capacity-line-group')].map(node => parseFloat(node.style.width));
  assert.ok(Math.abs(widths.reduce((sum, value) => sum + value, 0) - 100) < 0.00001);
  assert.match(bars.querySelector('.task-shortfall').textContent, /Previsión conjunta de la carga actual y siguiente/);
});

test('sin eficiencia futura no se muestra un falso saldo disponible', async t => {
  const f = await browser(t, f => {
    f.snapshot.assignments.find(row => row.routeId === 'prepared-3').workerId = '2';
    f.snapshot.skills.find(row => row.workerId === '2' && row.operationId === '1').efficiency = null;
  });
  await f.open('3');
  const bars = f.document.querySelector('[data-plan-step="11"] .assigned-person .worker-capacity');
  assert.match(bars.querySelector('.capacity-time').textContent, /Tiempo restante previsto: Por definir/);
  assert.match(bars.querySelector('.capacity-free').textContent, /Saldo por definir/);
  assert.match(bars.querySelector('.next-work').textContent, /Previsión parcial/);
  assert.equal(bars.querySelectorAll('.capacity-operation.is-next').length, 0, 'no inventa un tramo sin minutos calculables');
});

test('un cambio de estado concurrente no guarda una preparación sobre una PO que acaba de activarse', async t => {
  const f = await browser(t); await f.open('3');
  f.snapshot.orders[0].active = false; Object.assign(f.snapshot.orders.find(row => row.id === '3'), { active: true, waiting: false });
  f.document.getElementById('save-order-preparation').click(); await drain();
  assert.match(f.document.getElementById('feedback').textContent, /cambió de estado/);
  assert.equal(f.calls.some(row => row.path.endsWith('/preparation')), false);
});

test('preparar una PO incluye también sus operaciones externas sin mostrar pasos de otros estilos', async t => {
  const f = await browser(t); await f.open('3');
  assert.ok(f.document.querySelector('[data-plan-step="11"]')); assert.ok(f.document.querySelector('[data-plan-step="12"]'));
  assert.equal(f.document.querySelector('[data-plan-step="21"]'), null);
  f.document.querySelector('[data-show-candidates="12"]').click(); await drain();
  assert.match(f.document.querySelector('.picker-operation-context').textContent, /Preparaciones externas/);
  f.search('maria'); f.choose('2'); await f.submit();
  assert.equal(f.document.querySelector('[data-units="2"][data-step="12"]').value, '300');
  f.document.getElementById('save-order-preparation').click(); await drain();
  const route = f.snapshot.routes.find(row => row.active && row.orderId === '3' && row.styleOperationId === '12');
  assert.equal(f.snapshot.assignments.find(row => row.active && row.routeId === route.id && row.workerId === '2').units, '300');
});

test('guardar un análisis activo conserva los cambios todavía sin guardar de la PO en espera', async t => {
  const f = await browser(t), repository = require('../src/repositories/daily.repository');
  t.mock.method(repository, 'existing', async () => null);
  t.mock.method(repository, 'saveAnalysis', async () => ({ id: '999' }));
  await f.open('3'); f.document.querySelector('[data-replace-worker="1"]').click(); await drain(); f.choose('2'); await f.submit();
  await f.open('1'); f.document.getElementById('save-analysis').click(); await drain();
  assert.equal(f.document.getElementById('feedback').classList.contains('alert-danger'), false, f.document.getElementById('feedback').textContent);
  const saved = f.calls.find(row => row.path.endsWith('/save'));
  assert.ok(saved); assert.equal(saved.input.input.operationsDraft.some(row => row.orderId === '3'), false);
  await f.open('3'); assert.equal(f.document.querySelector('[data-units="2"][data-step="11"]').value, '300');
  assert.equal(f.snapshot.assignments.find(row => row.routeId === 'prepared-3' && row.workerId === '1').active, true);
});
