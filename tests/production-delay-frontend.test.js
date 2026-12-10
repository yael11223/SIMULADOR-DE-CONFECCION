const test = require('node:test'), assert = require('node:assert/strict');
const { page, wait } = require('./browser-fixture.cjs');
const { fixture, capture } = require('./progress-fixture.cjs');
const service = require('../src/services/progress.service');

function setup(t, role = 'leader') {
  const f = fixture(); f.install(t); f.useTwoLines();
  const actor = f.actors[role], context = { user: { ...actor, roleName: role === 'office' ? 'Coordinador de área' : 'Líderes de línea' }, csrfToken: 'a'.repeat(64), serverTime: f.now().toISOString() };
  const handler = async (url, method, body) => {
    if (url.pathname === '/api/progress/meta') return service.metadata(actor);
    if (url.pathname === '/api/progress/context') return service.context(Object.fromEntries(url.searchParams), actor);
    if (url.pathname === '/api/progress/overview') return service.overview(Object.fromEntries(url.searchParams), actor);
    if (url.pathname === '/api/progress/captures') return service.save(body, actor);
    if (url.pathname === '/api/styles') return f.snapshot.styles;
    if (url.pathname === '/api/days') return [f.snapshot.day];
    if (url.pathname === '/api/days/1') return structuredClone(f.snapshot);
    if (url.pathname === '/api/admin/worker-loads/preview') return require('../src/services/worker-load.service').build(f.snapshot, f.records, body);
    throw Error('Petición inesperada: ' + url.pathname + ' ' + method);
  };
  return { f, context, handler };
}

test('El líder ve el retraso en el bihorario, el módulo y la operación con su barra y brecha de prendas', async t => {
  const { f, context, handler } = setup(t);
  await capture(f, { '1:11': '120', '1:12': '240' }); f.setTime('2026-12-09T15:10:00.000Z');
  const { document: d, errors } = await page(t, 'avances.html', handler, '', context);
  const summary = d.getElementById('capture-production');
  assert.match(summary.textContent, /Producción con retraso/); assert.match(summary.textContent, /18 %/);
  assert.match(summary.textContent, /Orden #1 · Operación 1/);
  assert.equal(summary.querySelectorAll('.production-delay-details li').length, 1);
  assert.equal(summary.querySelector('.production-progress-fill').style.width, '18%');
  assert.equal(d.querySelector('[data-cut-production="1"] [data-production-status]').dataset.productionStatus, 'CON_RETRASO');
  const delayed = d.querySelector('[data-production-operation="1:11"]');
  assert.match(delayed.textContent, /Producción con retraso/); assert.match(delayed.textContent, /Brecha de producción/);
  assert.equal(delayed.querySelector('.production-progress-fill').style.width, '12%');
  assert.equal(d.querySelector('[data-production-operation="1:12"] [data-production-status]').dataset.productionStatus, 'EN_META');
  assert.equal(d.getElementById('capture-fields').disabled, true); assert.deepEqual(errors, []);
});

test('La barra usa capturas guardadas y el estado se recupera al guardar cantidades suficientes', async t => {
  const { f, context, handler } = setup(t);
  const { document: d, window: w, requests, errors } = await page(t, 'avances.html', handler, '', context);
  const enter = (key, value) => { const input = d.querySelector('[data-progress-quantity="' + key + '"]'); input.value = value; input.dispatchEvent(new w.Event('input', { bubbles: true })); };
  enter('1:11', '100'); enter('1:12', '100');
  assert.equal(d.querySelector('#capture-production [data-production-status]').dataset.productionStatus, 'SIN_CAPTURA');
  d.getElementById('progress-form').dispatchEvent(new w.Event('submit', { cancelable: true }));
  await wait(() => !d.getElementById('capture-fields').disabled && d.querySelector('#capture-production [data-production-status]').dataset.productionStatus === 'CON_RETRASO');
  assert.match(d.getElementById('capture-production').textContent, /10 %/);
  enter('1:11', '200'); enter('1:12', '200');
  d.getElementById('progress-form').dispatchEvent(new w.Event('submit', { cancelable: true }));
  await wait(() => d.querySelector('#capture-production [data-production-status]').dataset.productionStatus === 'EN_META');
  assert.equal(d.querySelector('#capture-production .production-delay-details'), null);
  assert.equal(d.querySelector('[data-cut-production="1"] [data-production-status]').dataset.productionStatus, 'EN_META');
  assert.equal(requests.filter(row => row.path === '/api/progress/captures').length, 2);
  assert.equal(f.state.captures.length, 2); assert.deepEqual(errors, []);
});

test('El coordinador ve el mismo estado en Inicio y Capturas; la gráfica conserva el retraso por cada bihorario', async t => {
  const { f, context, handler } = setup(t, 'office');
  await capture(f, { '1:11': '120', '1:12': '240' }); f.setTime('2026-12-09T15:10:00.000Z');
  const captures = await page(t, 'avances.html', handler, '', context);
  const home = await page(t, 'ordenes.html', handler, '', context), root = home.document.getElementById('production-progress');
  assert.equal(captures.document.getElementById('capture-save').hidden, true);
  assert.equal(root.querySelector('[data-overview-module="1"] [data-production-status]').dataset.productionStatus, 'CON_RETRASO');
  assert.equal(root.querySelector('[data-overview-period="1"]').dataset.production, 'CON_RETRASO');
  assert.equal(root.querySelector('[data-overview="production"]').textContent, captures.document.getElementById('capture-production').textContent);
  const select = root.querySelector('[data-overview="operation"]'); select.value = '1:12'; select.dispatchEvent(new home.window.Event('change'));
  assert.equal(root.querySelector('[data-overview="production"] [data-production-status]').dataset.productionStatus, 'EN_META');
  assert.match(root.querySelector('[data-overview="production"]').textContent, /Avance de la operación/);
  select.value = '1:11'; select.dispatchEvent(new home.window.Event('change'));
  assert.equal(root.querySelector('[data-overview="production"] [data-production-status]').dataset.productionStatus, 'CON_RETRASO');
  assert.match(root.querySelector('[data-overview="production"]').textContent, /Operación 1/);
  root.querySelector('[data-overview-line="2"]').click();
  await wait(() => root.getAttribute('aria-busy') === 'false' && root.querySelector('[data-overview="title"]').textContent.includes('Línea 2'));
  assert.equal(root.querySelector('[data-overview="production"] [data-production-status]').dataset.productionStatus, 'SIN_CAPTURA');
  assert.equal(root.querySelector('.production-delay-details'), null);
  assert.deepEqual(captures.errors, []); assert.deepEqual(home.errors, []);
});

test('Un nuevo bihorario sin datos no reutiliza el avance anterior como si fuera el avance actual', async t => {
  const { f, context, handler } = setup(t, 'office');
  await capture(f, { '1:11': '100', '1:12': '100' }); f.setTime('2026-12-09T17:10:00.000Z');
  const captures = await page(t, 'avances.html', handler, '', context);
  assert.equal(captures.document.querySelector('#capture-production [data-production-status]').dataset.productionStatus, 'SIN_CAPTURA');
  assert.match(captures.document.getElementById('capture-production').textContent, /La ventana de captura terminó/);
  assert.equal(captures.document.querySelector('#capture-production .production-progress-meter').dataset.progressKnown, 'false');
  const home = await page(t, 'ordenes.html', handler, '', context), root = home.document.getElementById('production-progress');
  assert.match(root.querySelector('[data-overview-module="1"]').textContent, /Sin captura/);
  assert.equal(root.querySelector('[data-overview="production"] [data-production-status]').dataset.productionStatus, 'SIN_CAPTURA');
  assert.equal(root.querySelector('[data-overview-period="1"]').dataset.production, 'CON_RETRASO');
  assert.deepEqual(captures.errors, []); assert.deepEqual(home.errors, []);
});

test('Recuperar producción en otro bihorario no quita el retraso del bihorario que ya cerró', async t => {
  const { f, context, handler } = setup(t, 'office');
  await capture(f, { '1:11': '100', '1:12': '100' });
  f.setTime('2026-12-09T17:00:00.000Z'); await capture(f, { '1:11': '400', '1:12': '400' }, 2);
  f.setTime('2026-12-09T17:10:00.000Z');
  const captures = await page(t, 'avances.html', handler, '', context), d = captures.document;
  assert.equal(d.querySelector('#capture-production [data-production-status]').dataset.productionStatus, 'EN_META');
  assert.equal(d.querySelector('[data-cut-production="1"] [data-production-status]').dataset.productionStatus, 'CON_RETRASO');
  assert.equal(d.querySelector('[data-cut-production="2"] [data-production-status]').dataset.productionStatus, 'EN_META');
  d.querySelector('[data-period="1"]').click();
  assert.equal(d.querySelector('#capture-production [data-production-status]').dataset.productionStatus, 'CON_RETRASO');
  assert.match(d.getElementById('capture-production').textContent, /10 %/);
  assert.equal(d.getElementById('capture-fields').disabled, true);
  const home = await page(t, 'ordenes.html', handler, '', context), root = home.document.getElementById('production-progress');
  assert.equal(root.querySelector('[data-overview="production"] [data-production-status]').dataset.productionStatus, 'EN_META');
  assert.equal(root.querySelector('[data-overview-period="1"]').dataset.production, 'CON_RETRASO');
  assert.equal(root.querySelector('[data-overview-period="2"]').dataset.production, 'EN_META');
  assert.deepEqual(captures.errors, []); assert.deepEqual(home.errors, []);
});

test('Al cerrar la ventana se actualiza el aviso sin borrar el borrador ni guardar cantidades automáticamente', async t => {
  const { f, context, handler } = setup(t); f.setTime('2026-12-09T15:09:58.000Z');
  const { document: d, window: w, requests, errors } = await page(t, 'avances.html', handler, '', context);
  const input = d.querySelector('[data-progress-quantity="1:11"]'); input.value = '125'; input.dispatchEvent(new w.Event('input', { bubbles: true }));
  const clientNow = w.Date.now(); t.mock.method(w.Date, 'now', () => clientNow + 3000);
  await wait(() => d.getElementById('capture-fields').disabled && d.getElementById('capture-production').textContent.includes('La ventana de captura terminó'));
  assert.equal(input.value, '125'); assert.equal(d.querySelector('[data-progress-quantity="1:11"]'), input);
  assert.equal(d.querySelector('#capture-production [data-production-status]').dataset.productionStatus, 'SIN_CAPTURA');
  assert.equal(requests.some(row => row.path === '/api/progress/captures'), false); assert.equal(f.state.captures.length, 0); assert.deepEqual(errors, []);
});
