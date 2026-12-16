const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const { lineFixture } = require('./external-line-leader.fixture.cjs');
const { queueFixture } = require('./queued-workload.fixture.cjs');
const external = require('../src/services/external-preparations.service');
const workloads = require('../src/services/worker-load.service');
const drain = async () => { for (let index = 0; index < 10; index++) await new Promise(resolve => setImmediate(resolve)); };
async function browser(t, { noLeaders = false, role = 'admin', queued = false } = {}) {
  const f = queued ? queueFixture(t) : lineFixture(t), actor = f.actors[role], calls = [];
  if (noLeaders) for (const account of Object.values(f.actors)) if (account.role === 'lideres-linea') account.active = false;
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
      else if (request.pathname === '/api/progress/external-preparations/leader') data = await external.saveLineLeader(input, actor);
      else if (request.pathname === '/api/progress/external-preparations') data = await external.context(Object.fromEntries(request.searchParams), actor);
      else throw Error('Solicitud inesperada: '+request.pathname);
      return { ok: true, status: 200, json: async () => ({ data }) };
    } catch (error) { return { ok: false, status: error.status || 503, json: async () => ({ message: error.message }) }; }
  };
  for (const script of ['common', 'ui', 'external-preparations']) window.eval(fs.readFileSync('public/js/'+script+'.js', 'utf8'));
  let plan = workloads.build(f.snapshot, f.records, { dayId: '1' }), saved = 0;
  const root = document.getElementById('external-preparations');
  const mounted = window.SACOP.externalPreparations.mount(root, { plan: () => plan, onSaved: async () => { saved++; plan = workloads.build(f.snapshot, f.records, { dayId: '1' }); await mounted.setDay(f.snapshot); } });
  await window.SACOP.sessionReady; await mounted.setDay(f.snapshot); await drain();
  const submit = async leaderId => {
    const select = document.getElementById('external-line-leader'); select.value = leaderId;
    document.getElementById('modal-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); await drain();
  };
  return { ...f, window, document, root, calls, submit, saved: () => saved };
}
test('asigna todas las externas de la línea aunque una búsqueda oculte parte de ellas', async t => {
  const f = await browser(t), routes = structuredClone(f.snapshot.routes), assignments = structuredClone(f.snapshot.assignments);
  const search = f.document.getElementById('external-search'); search.value = 'adicional'; search.dispatchEvent(new f.window.Event('input', { bubbles: true }));
  assert.equal(f.root.querySelectorAll('[data-external-operation]').length, 1);
  f.root.querySelector('[data-external-line-leader="1"]').click();
  assert.match(f.document.querySelector('dialog.external-line-leader-dialog').textContent, /2 operaciones externas activas/);
  assert.equal(f.document.querySelector('[data-external-units]'), null);
  await f.submit('105');
  assert.equal(f.document.querySelector('dialog.external-line-leader-dialog'), null); assert.equal(f.saved(), 1);
  const request = f.calls.find(row => row.path.endsWith('/leader')); assert.equal(request.method, 'PUT'); assert.equal(request.input.lineId, '1'); assert.equal(Object.hasOwn(request.input, 'workers'), false);
  assert.equal(f.state.responsibilities.length, 2); assert.ok(f.state.responsibilities.every(row => row.lineId === '1' && row.leaderId === '105'));
  assert.deepEqual(f.snapshot.routes, routes); assert.deepEqual(f.snapshot.assignments, assignments);
  assert.match(f.root.querySelector('.external-line-assignment').textContent, /Responsable: Líder dos/);
});
test('cambiar a Línea 2 limita la asignación a sus operaciones', async t => {
  const f = await browser(t); f.root.querySelector('[data-external-line="2"]').click();
  f.root.querySelector('[data-external-line-leader="2"]').click();
  assert.match(f.document.querySelector('dialog.external-line-leader-dialog').textContent, /1 operación externa activa/);
  await f.submit('104');
  assert.equal(f.state.responsibilities.length, 1); assert.equal(f.state.responsibilities[0].lineId, '2'); assert.equal(f.state.responsibilities[0].orderId, '2');
});

test('la barra de Preparaciones externas incluye la misma carga siguiente y saldo que las demás asignaciones', async t => {
  const f = await browser(t, { queued: true });
  f.root.querySelector('[data-external-assign="1:12"]').click(); await drain();
  const candidate = f.document.querySelector('[data-external-worker="1"]').closest('.external-candidate');
  assert.equal(candidate.querySelectorAll('.external-load').length, 1);
  assert.equal(candidate.querySelectorAll('.external-load-operation:not(.is-next)').length, 2);
  assert.equal(candidate.querySelectorAll('.external-load-operation.is-next').length, 1);
  assert.match(candidate.querySelector('.external-load-operation.is-next').title, /Siguiente · PO TEST-0003/);
  assert.match(candidate.textContent, /Tiempo restante previsto: 375 min 00 s/);
  assert.match(candidate.querySelector('.next-work').textContent, /Carga total prevista: 44\.44 %/);
  assert.equal(f.calls.some(row => row.method !== 'GET'), false);
});
for (const role of ['admin', 'engineer']) test('sin líderes activos '+role+' recibe el motivo y la acción permitida', async t => {
  const f = await browser(t, { noLeaders: true, role }); f.root.querySelector('[data-external-line-leader="1"]').click();
  assert.equal(f.document.getElementById('modal-submit').disabled, true); assert.equal(f.document.getElementById('external-line-leader').disabled, true);
  const node = f.document.querySelector('dialog.external-line-leader-dialog'); assert.match(node.textContent, /No hay cuentas activas/); assert.match(node.textContent, /activar, restaurar o crear/);
  assert.equal(Boolean(node.querySelector('a[href="/usuarios.html"]')), role === 'admin');
  assert.equal(f.calls.some(row => row.method === 'PUT'), false);
});
test('un cambio concurrente conserva el selector y muestra el rechazo sin asignar parcialmente', async t => {
  const f = await browser(t); f.root.querySelector('[data-external-line-leader="1"]').click(); f.snapshot.orders[0].quantity = '120';
  await f.submit('105');
  assert.ok(f.document.querySelector('dialog.external-line-leader-dialog')); assert.match(f.document.getElementById('modal-feedback').textContent, /cambiaron/);
  assert.equal(f.document.getElementById('external-line-leader').value, '105'); assert.equal(f.document.getElementById('modal-submit').disabled, false);
  assert.deepEqual(f.state.responsibilities, []);
});
