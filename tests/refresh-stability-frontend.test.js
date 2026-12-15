const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const { fixture } = require('./external-preparations.fixture.cjs');
const progress = require('../src/services/progress.service');
const drain = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };

async function browser(t, { captures = false, mobile = false } = {}) {
  const f = fixture(t), actor = captures ? f.actors.leader : f.actors.engineer;
  const dom = new JSDOM(fs.readFileSync('public/' + (captures ? 'avances' : 'ordenes') + '.html', 'utf8'), {
    url: 'http://localhost:3000/' + (captures ? 'avances' : 'ordenes') + '.html', runScripts: 'outside-only', pretendToBeVisual: true
  });
  t.after(() => dom.window.close());
  const { window } = dom, { document } = window, intervals = [], calls = [];
  window.setInterval = (callback, delay) => { intervals.push({ callback, delay }); return intervals.length; };
  window.matchMedia = () => ({ matches: mobile, addEventListener() {} });
  let gate = null, fail = false;
  window.fetch = async url => {
    const request = new URL(url, window.location.href); calls.push(request.pathname);
    if (fail && request.pathname.startsWith('/api/progress/')) { fail = false; throw Error('Conexión interrumpida durante la prueba'); }
    let value;
    if (request.pathname === '/api/auth/session') value = { user: { ...actor, roleName: 'Perfil de prueba' }, serverTime: '2026-12-10T15:03:00.000Z', csrfToken: 'a'.repeat(64) };
    else if (request.pathname === '/api/progress/meta') value = await progress.metadata(actor);
    else if (request.pathname === '/api/progress/context') value = await progress.context(Object.fromEntries(request.searchParams), actor);
    else if (request.pathname === '/api/progress/overview') value = await progress.overview(Object.fromEntries(request.searchParams), actor);
    else throw Error('Solicitud no prevista: ' + request.pathname);
    if (gate && request.pathname === gate.path) { const current = gate; gate = null; current.started = true; await current.promise; }
    return { ok: true, status: 200, json: async () => ({ data: value }) };
  };
  for (const file of ['common', 'ui', 'shift-tools', 'production-progress', captures ? 'progress' : 'progress-overview']) window.eval(fs.readFileSync('public/js/' + file + '.js', 'utf8'));
  if (captures) await window.SACOP.ready;
  else await window.SACOP.progressOverview.mount(document.getElementById('production-progress')).setDay(f.snapshot);
  await drain();
  const hold = () => {
    const current = { path: '/api/progress/' + (captures ? 'context' : 'overview'), started: false };
    current.promise = new Promise(resolve => { current.release = resolve; }); gate = current; return current;
  };
  const poll = async () => { await Promise.all(intervals.filter(row => row.delay === 30000).map(row => row.callback())); await drain(); };
  return { ...f, dom, window, document, calls, hold, poll, intervals, failNext() { fail = true; } };
}

test('un refresco lento conserva el avance visible y no reemplaza la gráfica si solo cambió la hora', async t => {
  const f = await browser(t), content = f.document.querySelector('[data-overview="content"]');
  const chart = f.document.querySelector('[data-overview="chart"]').firstElementChild, lines = f.document.querySelector('[data-overview="lines"]').firstElementChild;
  f.setTime('2026-12-10T15:04:00.000Z');
  const hold = f.hold(), pending = f.poll(); await drain(); assert.equal(hold.started, true);
  assert.equal(content.hidden, false); assert.equal(f.document.querySelector('[data-overview="chart"]').firstElementChild, chart);
  assert.equal(f.document.querySelector('[data-overview="message"]').hidden, true);
  hold.release(); await pending;
  assert.equal(content.hidden, false); assert.equal(f.document.querySelector('[data-overview="chart"]').firstElementChild, chart);
  assert.equal(f.document.querySelector('[data-overview="lines"]').firstElementChild, lines);
});

test('el avance sigue recibiendo cambios reales y una falla temporal conserva las cifras anteriores', async t => {
  const f = await browser(t), selector = f.document.getElementById('production-operation');
  selector.value = selector.options[1].value; selector.dispatchEvent(new f.window.Event('change')); selector.blur();
  const selected = selector.value, original = f.document.querySelector('[data-overview="chart"]').textContent;
  f.snapshot.orders[0].quantity = '200'; await f.poll();
  const changed = f.document.querySelector('[data-overview="chart"]').textContent;
  assert.notEqual(changed, original); assert.equal(selector.value, selected);
  const chart = f.document.querySelector('[data-overview="chart"]').firstElementChild;
  f.failNext(); await f.poll();
  assert.equal(f.document.querySelector('[data-overview="content"]').hidden, false);
  assert.equal(f.document.querySelector('[data-overview="chart"]').firstElementChild, chart);
  assert.equal(f.document.querySelector('[data-overview="message"]').hidden, true);
  f.snapshot.orders[0].quantity = '300'; await f.poll();
  assert.notEqual(f.document.querySelector('[data-overview="chart"]').textContent, changed);
});

test('el refresco no interrumpe un selector abierto ni aplica un resultado mientras hay una ventana abierta', async t => {
  const f = await browser(t), selector = f.document.getElementById('production-operation');
  selector.focus(); const requests = f.calls.length; await f.poll(); assert.equal(f.calls.length, requests); selector.blur();
  const chart = f.document.querySelector('[data-overview="chart"]').firstElementChild;
  f.snapshot.orders[0].quantity = '200';
  const hold = f.hold(), pending = f.poll(); await drain();
  const modal = f.document.createElement('dialog'); modal.setAttribute('open', ''); f.document.body.append(modal);
  hold.release(); await pending; assert.equal(f.document.querySelector('[data-overview="chart"]').firstElementChild, chart);
  modal.remove(); await f.poll(); assert.notEqual(f.document.querySelector('[data-overview="chart"]').firstElementChild, chart);
});

test('captura conserva campos habilitados, nodos y desplazamiento durante un refresco sin cambios', async t => {
  const f = await browser(t, { captures: true, mobile: true }), input = f.document.querySelector('[data-progress-quantity]');
  const summary = f.document.getElementById('capture-production').firstElementChild, schedule = f.document.getElementById('progress-schedule');
  schedule.scrollLeft = 140; f.setTime('2026-12-10T15:04:00.000Z');
  const hold = f.hold(), pending = f.poll(); await drain(); assert.equal(hold.started, true);
  assert.equal(f.document.getElementById('capture-fields').disabled, false);
  assert.equal(f.document.querySelector('[data-progress-quantity]'), input);
  hold.release(); await pending;
  assert.equal(f.document.querySelector('[data-progress-quantity]'), input);
  assert.equal(f.document.getElementById('capture-production').firstElementChild, summary); assert.equal(schedule.scrollLeft, 140);
});

test('las cantidades escritas durante una consulta pendiente no se pierden ni se deshabilitan', async t => {
  const f = await browser(t, { captures: true }), input = f.document.querySelector('[data-progress-quantity]');
  f.snapshot.orders[0].quantity = '200'; const hold = f.hold(), pending = f.poll(); await drain();
  input.focus(); input.value = '37'; input.dispatchEvent(new f.window.Event('input', { bubbles: true }));
  hold.release(); await pending;
  assert.equal(f.document.querySelector('[data-progress-quantity]'), input); assert.equal(input.value, '37');
  assert.equal(f.document.activeElement, input); assert.equal(f.document.getElementById('capture-save').disabled, false);
  input.blur(); const requests = f.calls.length; await f.poll(); assert.equal(f.calls.length, requests);
});

test('captura actualiza datos reales conservando el desplazamiento y sigue cerrando a la hora del corte', async t => {
  const f = await browser(t, { captures: true, mobile: true }), schedule = f.document.getElementById('progress-schedule');
  schedule.scrollLeft = 125; f.snapshot.orders[0].quantity = '200'; await f.poll();
  assert.match(f.document.getElementById('progress-operations').textContent, /200/); assert.equal(schedule.scrollLeft, 125);
  f.setTime('2026-12-10T15:10:00.000Z'); await f.poll();
  assert.equal(f.document.getElementById('capture-fields').disabled, true);
  assert.equal(f.document.getElementById('capture-timer').textContent, 'Corte cerrado');
});

test('las tablas conservan página, tamaño, foco y desplazamiento al refrescar sin cambios', async t => {
  const f = await browser(t), container = f.document.createElement('div'); container.id = 'stability-grid'; f.document.querySelector('main').append(container);
  const rows = Array.from({ length: 80 }, (_, index) => ({ id: index + 1, name: 'Operación ' + (index + 1) }));
  const columns = [{ label: 'Nombre', render: row => row.name }, { label: 'Acción', render: row => '<button disabled data-row="' + row.id + '">Consultar</button>' }];
  const render = () => f.window.SACOP.ui.grid(container, { rows, columns, caption: 'Operaciones de prueba', preservePage: true });
  render(); const selector = container.querySelector('[data-grid-size]'); selector.value = '30'; selector.dispatchEvent(new f.window.Event('change', { bubbles: true }));
  container.querySelector('[data-grid-page="1"]').click();
  const table = container.querySelector('table'), scroller = container.querySelector('.table-responsive'); scroller.scrollLeft = 120; scroller.focus();
  render(); assert.equal(container.querySelector('table'), table); assert.equal(f.document.activeElement, scroller); assert.equal(scroller.scrollLeft, 120);
  assert.equal(container.dataset.gridPage, '2'); assert.equal(selector.value, '30'); assert.match(container.querySelector('tbody').textContent, /Operación 31/);
  rows[30].name = 'Operación actualizada'; render();
  assert.match(container.textContent, /Operación actualizada/); assert.equal(container.dataset.gridPage, '2'); assert.equal(container.querySelector('[data-grid-size]'), selector);
  assert.equal(container.querySelector('.table-responsive').scrollLeft, 120); assert.equal(f.document.activeElement, container.querySelector('.table-responsive'));
});
