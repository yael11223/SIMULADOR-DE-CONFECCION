const test = require('node:test'), assert = require('node:assert/strict');
const { page, wait } = require('./browser-fixture.cjs');
const { fixture, capture } = require('./progress-fixture.cjs');
const service = require('../src/services/progress.service');

function setup(t) {
  const f = fixture(); f.install(t); f.useTwoLines();
  f.snapshot.areas[0].name = 'Preparación delantera'; f.snapshot.areas[1].name = 'Preparación trasera';
  const context = { user: { ...f.actors.engineer, roleName: 'Ingeniería' }, csrfToken: 'a'.repeat(64), serverTime: f.now().toISOString() };
  const handler = async (url, method, body) => {
    if (url.pathname === '/api/styles') return f.snapshot.styles;
    if (url.pathname === '/api/days') return [f.snapshot.day];
    if (url.pathname === '/api/days/1') return structuredClone(f.snapshot);
    if (url.pathname === '/api/progress/overview') return service.overview(Object.fromEntries(url.searchParams), f.actors.engineer);
    if (url.pathname === '/api/admin/worker-loads/preview') return require('../src/services/worker-load.service').build(f.snapshot, f.records, body);
    throw Error('Petición inesperada: ' + url.pathname + ' ' + method);
  };
  return { f, context, handler };
}

test('Inicio muestra el avance de cada módulo por línea y permite ver las prendas de una operación', async t => {
  const { f, context, handler } = setup(t);
  await capture(f, { '1:11': '200', '1:12': '200' }); await capture(f, { '2:21': '40', '2:22': '80' }, 1, '2');
  f.setTime('2026-12-09T17:00:00.000Z'); await capture(f, { '1:11': '500', '1:12': '300' }, 2);
  const count = f.state.captures.length;
  const { document: d, window: w, errors, requests } = await page(t, 'ordenes.html', handler, '', context);
  const root = d.getElementById('production-progress'), select = root.querySelector('[data-overview="operation"]');
  assert.equal(root.querySelectorAll('[data-overview-line]').length, 2); assert.equal(root.querySelectorAll('[data-overview-module]').length, 2);
  assert.match(root.querySelector('[data-overview-module="1"]').textContent, /40 %/);
  assert.match(root.querySelector('[data-overview-period="2"]').textContent, /20 %/);
  assert.equal(d.querySelector('a.nav-item[href="/avances.html"]'), null);
  select.value = '1:11'; select.dispatchEvent(new w.Event('change'));
  assert.match(root.querySelector('[data-overview-period="2"]').textContent, /300 prendas/);
  assert.match(root.querySelector('[data-overview="metrics"]').textContent, /500 prendas/);
  const link = new URL(root.querySelector('[data-overview="captures"]').href);
  assert.equal(link.searchParams.get('lineId'), '1'); assert.equal(link.searchParams.get('moduleId'), '1');
  root.querySelector('[data-overview-line="2"]').click();
  await wait(() => root.getAttribute('aria-busy') === 'false' && root.querySelector('[data-overview="title"]').textContent.includes('Línea 2'));
  assert.equal(root.dataset.linePosition, '1'); assert.match(root.querySelector('[data-overview-module="1"]').textContent, /Sin captura/);
  assert.match(root.querySelector('[data-overview-period="1"]').textContent, /30 %/);
  assert.equal(select.querySelector('option[value="1:11"]'), null); assert.ok(select.querySelector('option[value="2:21"]'));
  root.querySelector('[data-overview-module="2"]').click();
  assert.match(root.querySelector('[data-overview="chart"]').textContent, /no tiene operaciones activas/);
  assert.equal(f.state.captures.length, count); assert.equal(requests.some(row => /captures|analyses|\/save$/.test(row.path)), false);
  assert.deepEqual(errors, []);
});

test('Los cortes sin captura y las cantidades parciales quedan pendientes en la gráfica', async t => {
  const { f, context, handler } = setup(t); await capture(f, { '1:11': '0' });
  const { document: d, errors } = await page(t, 'ordenes.html', handler, '', context);
  const root = d.getElementById('production-progress');
  assert.match(root.querySelector('[data-overview-module="1"]').textContent, /Captura parcial/);
  assert.match(root.querySelector('[data-overview-period="1"]').textContent, /Captura parcial/);
  assert.equal(root.querySelector('[data-overview-period="1"] .production-bar-real').style.width, '0%');
  assert.match(root.querySelector('[data-overview-period="2"]').textContent, /Próximo corte/);
  assert.match(root.querySelector('[data-overview="note"]').textContent, /no se cuenta como cero/);
  assert.deepEqual(errors, []);
});

test('Actualizar Inicio consulta las capturas nuevas sin guardar análisis ni tocar los cambios de asignación', async t => {
  const { f, context, handler } = setup(t);
  const { document: d, errors, requests } = await page(t, 'ordenes.html', handler, '', context);
  const root = d.getElementById('production-progress');
  assert.match(root.querySelector('[data-overview-module="1"]').textContent, /Sin captura/);
  await capture(f, { '1:11': '100', '1:12': '100' });
  root.querySelector('[data-overview="refresh"]').click();
  await wait(() => root.getAttribute('aria-busy') === 'false' && root.querySelector('[data-overview-module="1"]').textContent.includes('10 %'));
  assert.equal(requests.filter(row => row.path === '/api/progress/overview').length, 2);
  root.querySelector('[data-overview="toggle"]').click(); assert.equal(root.querySelector('[data-overview="body"]').hidden, true);
  assert.equal(root.querySelector('[data-overview="toggle"]').getAttribute('aria-expanded'), 'false');
  assert.equal(requests.some(row => /captures|analyses|\/save$/.test(row.path)), false); assert.deepEqual(errors, []);
});

test('Un error al consultar el avance no impide trabajar con las órdenes ni presenta datos de otra línea', async t => {
  const { context, handler } = setup(t);
  const { document: d, errors } = await page(t, 'ordenes.html', (url, ...args) => url.pathname === '/api/progress/overview' ? Response.json({ message: 'No se pudo consultar el avance.' }, { status: 503 }) : handler(url, ...args), '', context);
  assert.match(d.querySelector('[data-overview="message"]').textContent, /No se pudo consultar/);
  assert.equal(d.querySelector('[data-overview="content"]').hidden, true);
  assert.equal(d.querySelectorAll('[data-order-card]').length, 2); assert.equal(d.getElementById('new-order').disabled, false);
  assert.deepEqual(errors, []);
});
