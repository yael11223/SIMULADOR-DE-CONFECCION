const test = require('node:test'), assert = require('node:assert/strict');
const { page, wait } = require('./browser-fixture.cjs');
const { fixture } = require('./progress-fixture.cjs');
const service = require('../src/services/progress.service');
function setup(t, role = 'leader') {
  const f = fixture(); f.install(t); const actor = f.actors[role];
  const context = { user: { ...actor, roleName: { leader: 'Líderes de línea', admin: 'Administrador', engineer: 'Ingeniería', office: 'Administrativos' }[role] }, csrfToken: 'a'.repeat(64), serverTime: f.now().toISOString() };
  const handler = async (url, method, body) => {
    if (url.pathname === '/api/progress/meta') return service.metadata(actor);
    if (url.pathname === '/api/progress/context') return service.context(Object.fromEntries(url.searchParams), actor);
    if (url.pathname === '/api/progress/captures') return service.save(body, actor);
    if (url.pathname === '/api/progress/alerts') return service.alerts(url.searchParams.get('date'), actor);
    if (url.pathname === '/api/progress/alerts/read') return service.readAlerts(body, actor);
    throw Error('Petición inesperada: ' + url.pathname);
  };
  return { f, context, handler };
}

test('El líder ve su módulo, cortes diarios y responsables, y guarda solo las cantidades capturadas', async t => {
  const { f, context, handler } = setup(t);
  const { document: d, window: w, requests, errors } = await page(t, 'avances.html', handler, '', context);
  assert.equal(d.querySelectorAll('#progress-module option').length, 1); assert.equal(d.getElementById('progress-module').disabled, true);
  assert.equal(d.querySelectorAll('[data-period]').length, 6); assert.match(d.querySelector('[data-period="6"]').textContent, /18:20/);
  assert.equal(d.querySelectorAll('#progress-operations tbody tr').length, 4); assert.match(d.getElementById('progress-operations').textContent, /Persona de prueba/);
  assert.equal(d.getElementById('capture-fields').disabled, false); assert.equal(d.querySelectorAll('.sidebar .nav-item').length, 1);
  assert.equal(d.querySelector('.sidebar .nav-item').getAttribute('href'), '/avances.html'); assert.equal(d.getElementById('view-alerts').hidden, true);
  const input = d.querySelector('[data-progress-quantity="1:11"]'); input.value = '125'; input.dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.equal(d.getElementById('capture-save').disabled, false);
  d.getElementById('progress-form').dispatchEvent(new w.Event('submit', { cancelable: true }));
  await wait(() => f.state.captures.length === 1 && d.getElementById('capture-save').disabled && d.getElementById('feedback').textContent.includes('Avance guardado'));
  assert.equal(f.state.captures[0].quantity, '125'); assert.equal(d.querySelector('[data-progress-quantity="1:11"]').value, '125');
  const post = requests.find(row => row.method === 'POST'); assert.equal(post.path, '/api/progress/captures'); assert.equal(post.body.operations.length, 1); assert.equal(post.headers['X-CSRF-Token'], context.csrfToken);
  assert.match(d.getElementById('capture-completion').textContent, /1 de 4/); assert.equal(d.querySelector('[data-progress-quantity="1:12"]').value, '');
  assert.deepEqual(errors, []);
});

test('El cierre de ventana conserva la consulta y bloquea la captura en la pantalla', async t => {
  const { f, context, handler } = setup(t), { document: d, window: w, requests, errors } = await page(t, 'avances.html', handler, '', context);
  f.setTime('2026-12-09T15:10:00.000Z'); d.getElementById('progress-refresh').click();
  await wait(() => d.getElementById('capture-timer').textContent === 'Corte cerrado');
  assert.equal(d.getElementById('capture-fields').disabled, true); assert.equal(d.getElementById('capture-save').disabled, true);
  d.getElementById('progress-form').dispatchEvent(new w.Event('submit', { cancelable: true }));
  assert.equal(requests.filter(row => row.path === '/api/progress/captures').length, 0); assert.deepEqual(errors, []);
});

test('Sin módulo asignado el líder recibe una indicación y no obtiene operaciones de otros módulos', async t => {
  const { f, context, handler } = setup(t); f.state.mappings = [];
  const { document: d, requests, errors } = await page(t, 'avances.html', handler, '', context);
  assert.match(d.getElementById('progress-empty').textContent, /no tiene un módulo/);
  assert.equal(d.getElementById('progress-workspace').hidden, true);
  assert.equal(requests.some(row => row.path === '/api/progress/context'), false); assert.deepEqual(errors, []);
});

test('Administrativos ve todas las faltas y el Administrador únicamente las escaladas; cada quien marca sus lecturas', async t => {
  const { f, context, handler } = setup(t, 'office'); f.setTime('2026-12-09T19:10:00.000Z'); await service.scanAlerts();
  const { document: d, requests, errors } = await page(t, 'avances.html', handler, '?view=alerts', context);
  assert.equal(d.getElementById('captures-view').hidden, true); assert.equal(d.getElementById('alerts-view').hidden, false);
  assert.equal(d.querySelectorAll('#progress-alerts tbody tr').length, 3); assert.match(d.getElementById('alerts-explanation').textContent, /cada falta/);
  d.querySelector('[data-alert-details]').click(); assert.equal(d.querySelectorAll('dialog .progress-alert-details li').length, 4); d.querySelector('dialog [data-modal-close]').click();
  d.getElementById('alerts-read').click(); await wait(() => d.getElementById('alerts-read').disabled && d.querySelectorAll('.progress-alert-new').length === 0);
  assert.equal(requests.filter(row => row.path === '/api/progress/alerts/read').length, 1); assert.deepEqual(errors, []);
  assert.equal((await service.alerts('2026-12-09', f.actors.admin)).unread, 1);
});

test('Ingeniería consulta avances sin botones para capturar y conserva el resto del sistema', async t => {
  const { context, handler } = setup(t, 'engineer');
  const { document: d, errors } = await page(t, 'avances.html', handler, '', context);
  assert.equal(d.getElementById('capture-save').hidden, true); assert.equal(d.getElementById('capture-fields').disabled, true);
  assert.equal(d.querySelector('a[href="/usuarios.html"]'), null); assert.ok(d.querySelector('a.nav-item[href="/ordenes.html"]')); assert.deepEqual(errors, []);
});

test('Las pestañas de las dos líneas mantienen sus borradores y guardan únicamente la línea elegida', async t => {
  const { f, context, handler } = setup(t); f.useTwoLines();
  const { document: d, window: w, requests, errors } = await page(t, 'avances.html', handler, '', context);
  assert.equal(d.querySelectorAll('[data-progress-line]').length, 2); assert.match(d.getElementById('progress-lines').textContent, /Línea 1.*Línea 2/);
  const enter = (selector, value) => { const input = d.querySelector(selector); input.value = value; input.dispatchEvent(new w.Event('input', { bubbles: true })); };
  enter('[data-progress-quantity="1:11"]', '90');
  d.querySelector('[data-progress-line="2"]').click(); await wait(() => d.querySelector('[data-progress-quantity="2:21"]') && !d.getElementById('capture-fields').disabled);
  assert.equal(d.querySelector('[data-progress-quantity="1:11"]'), null); assert.equal(d.querySelector('[data-progress-quantity="2:21"]').value, '');
  assert.equal(d.querySelector('[data-progress-line="1"] .progress-line-draft').hidden, false); assert.equal(d.getElementById('capture-save').disabled, true);
  enter('[data-progress-quantity="2:21"]', '40'); d.getElementById('progress-form').dispatchEvent(new w.Event('submit', { cancelable: true }));
  await wait(() => f.state.captures.length === 1 && d.getElementById('feedback').textContent.includes('Línea 2') && !d.getElementById('capture-fields').disabled);
  d.querySelector('[data-progress-line="1"]').click(); await wait(() => d.querySelector('[data-progress-quantity="1:11"]') && !d.getElementById('capture-fields').disabled);
  assert.equal(d.querySelector('[data-progress-quantity="1:11"]').value, '90'); assert.match(d.getElementById('capture-completion').textContent, /Línea 1.*0 de 2/);
  d.getElementById('progress-form').dispatchEvent(new w.Event('submit', { cancelable: true })); await wait(() => f.state.captures.length === 2 && d.getElementById('feedback').textContent.includes('Línea 1'));
  assert.deepEqual(requests.filter(row => row.path === '/api/progress/captures').map(row => row.body.lineId), ['2', '1']);
  assert.deepEqual(f.state.captures.map(row => [row.lineId, row.quantity]), [['2', '40'], ['1', '90']]); assert.deepEqual(errors, []);
});

test('Una línea sin operaciones aparece vacía y no copia las operaciones de la otra', async t => {
  const { context, handler } = setup(t), { document: d, errors } = await page(t, 'avances.html', handler, '', context);
  d.querySelector('[data-progress-line="2"]').click(); await wait(() => d.getElementById('capture-module').textContent.includes('Línea 2') && !d.getElementById('progress-workspace').hidden);
  assert.equal(d.querySelectorAll('[data-progress-quantity]').length, 0);
  assert.match(d.getElementById('progress-operations').textContent, /No hay operaciones activas/);
  assert.match(d.querySelector('[data-period="1"]').textContent, /Sin operaciones/); assert.deepEqual(errors, []);
});

test('El día de captura se fija al día del servidor aunque el enlace o el formulario indiquen otra fecha', async t => {
  const { f, context, handler } = setup(t), dates = [];
  const { document: d, window: w, errors } = await page(t, 'avances.html', (url, ...args) => {
    if (url.pathname === '/api/progress/context') dates.push(url.searchParams.get('date'));
    return handler(url, ...args);
  }, '?date=2026-12-07', context);
  const input = d.getElementById('progress-date');
  assert.equal(input.value, '2026-12-09'); assert.equal(input.readOnly, true);
  input.value = '2026-12-07'; input.dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.equal(input.value, '2026-12-09'); assert.deepEqual(dates, ['2026-12-09']);
  f.setTime('2026-12-10T15:00:00.000Z'); d.getElementById('progress-refresh').click();
  await wait(() => dates.includes('2026-12-10') && !d.getElementById('capture-fields').disabled);
  assert.equal(input.value, '2026-12-10'); assert.equal(input.readOnly, true); assert.deepEqual(errors, []);
});

test('Al cambiar de día la pantalla carga automáticamente los cortes nuevos sin arrastrar los borradores de ninguna línea', async t => {
  const { f, context, handler } = setup(t); f.useTwoLines(); const dates = [];
  const { document: d, window: w, requests, errors } = await page(t, 'avances.html', (url, ...args) => {
    if (url.pathname === '/api/progress/context') dates.push(url.searchParams.get('date'));
    return handler(url, ...args);
  }, '', context);
  const input = d.querySelector('[data-progress-quantity="1:11"]'); input.value = '80'; input.dispatchEvent(new w.Event('input', { bubbles: true }));
  const delta = Date.parse('2026-12-10T06:01:00.000Z') - f.now().getTime(), clientNow = w.Date.now();
  f.setTime('2026-12-10T06:01:00.000Z'); t.mock.method(w.Date, 'now', () => clientNow + delta);
  await wait(() => dates.includes('2026-12-10') && d.querySelector('[data-progress-quantity="1:11"]')?.value === '' && d.getElementById('capture-timer').textContent === 'Aún no abre');
  assert.equal(d.getElementById('progress-date').value, '2026-12-10');
  assert.equal(d.getElementById('capture-fields').disabled, true); assert.equal(d.querySelectorAll('.progress-line-draft:not([hidden])').length, 0);
  assert.equal(requests.some(row => row.path === '/api/progress/captures'), false); assert.equal(f.state.captures.length, 0); assert.deepEqual(errors, []);
});

test('Las alertas permiten consultar otra fecha y volver a capturas restablece automáticamente el día actual', async t => {
  const { context, handler } = setup(t, 'office'), dates = [];
  const { document: d, window: w, errors } = await page(t, 'avances.html', async (url, ...args) => {
    const result = await handler(url, ...args);
    if (url.pathname === '/api/progress/alerts') dates.push(url.searchParams.get('date'));
    return result;
  }, '?view=alerts&date=2026-12-08', context);
  const input = d.getElementById('progress-date'); assert.equal(input.value, '2026-12-08'); assert.equal(input.readOnly, false);
  input.value = '2026-12-07'; input.dispatchEvent(new w.Event('change', { bubbles: true }));
  await wait(() => dates.includes('2026-12-07'));
  d.getElementById('view-captures').click();
  await wait(() => !d.getElementById('progress-workspace').hidden);
  assert.equal(input.value, '2026-12-09'); assert.equal(input.readOnly, true); assert.deepEqual(errors, []);
});
