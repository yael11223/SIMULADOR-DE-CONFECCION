const { test } = require('node:test');
const assert = require('node:assert/strict');
const auth = require('../src/services/auth.service');
const database = require('../src/config/database');
const repository = require('../src/repositories/production.repository');

async function browser(t) {
  // No real database access: these checks cover the HTTP compatibility contract.
  t.mock.method(database, 'getPool', async () => { throw Error('SQL real bloqueado en esta prueba'); });
  t.mock.method(auth, 'session', async token => token === 'A'.repeat(43) ? {
    user: { id: '1', name: 'Administrador de prueba', username: 'revision', role: 'admin', active: true }, csrfToken: 'a'.repeat(64)
  } : null);
  const server = require('../src/app').listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const get = (url, options = {}) => fetch(base + url, { redirect: 'manual', headers: { Cookie: 'sacop_session=' + 'A'.repeat(43) }, ...options });
  return { get };
}

test('las direcciones antiguas siguen redirigiendo sin depender de las pantallas retiradas', async t => {
  const { get } = await browser(t);
  for (const [from, to] of [
    ['/', '/login.html'], ['/index.html', '/login.html'],
    ['/dashboard.html?dayId=7&orderId=22&worker=99', '/ordenes.html?dayId=7&orderId=22'],
    ['/cargas-operarios.html?dayId=7&orderId=22', '/ordenes.html?dayId=7&orderId=22']
  ]) {
    const response = await get(from, { headers: {} });
    assert.equal(response.status, 302); assert.equal(response.headers.get('location'), to);
  }
  assert.equal((await get('/ordenes.html')).status, 200);
  assert.equal((await get('/js/worker-loads.js')).status, 200);
});

test('crear análisis con el contrato retirado conserva la orientación a órdenes diarias y las protecciones de acceso', async t => {
  const { get } = await browser(t);
  const post = headers => get('/api/analyses', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: '{}' });
  assert.equal((await post({})).status, 401);
  assert.equal((await post({ Cookie: 'sacop_session=' + 'A'.repeat(43) })).status, 403);
  const response = await post({ Cookie: 'sacop_session=' + 'A'.repeat(43), 'X-CSRF-Token': 'a'.repeat(64) });
  assert.equal(response.status, 409);
  assert.match((await response.json()).message, /\/api\/daily-analyses/);
});

test('los estilos y análisis históricos siguen consultándose después de retirar el cálculo anterior', async t => {
  const { get } = await browser(t);
  const style = { id: '1', code: 'EST-1', name: 'Estilo de prueba', brand: 'Marca', active: true };
  const history = [{ id: '42', quantity: 100, productionDate: '2026-12-01' }];
  const saved = { id: '42', taskId: '8', result: { version: 'natural-load-1', state: 'COMPLETO', workers: [], operations: [], modules: [] } };
  t.mock.method(require('../src/services/production.service'), 'styles', async () => [style]);
  t.mock.method(repository, 'history', async id => { assert.equal(id, '1'); return history; });
  t.mock.method(repository, 'stored', async id => { assert.equal(id, '42'); return saved; });
  t.mock.method(repository, 'snapshot', async id => {
    assert.equal(id, '1'); return { style, operations: [{ operationId: '2', name: 'Operación de prueba' }],
      workers: [{ id: '3', fullName: 'Operario de prueba', active: true }],
      skills: [{ operationId: '2', workerId: '3', natural: true, active: true, efficiency: '80' }] };
  });
  const listed = await get('/api/styles'); assert.equal(listed.status, 200);
  assert.deepEqual((await listed.json()).data, [style]);
  assert.deepEqual((await (await get('/api/styles/1/analyses')).json()).data, history);
  assert.deepEqual((await (await get('/api/analyses/42')).json()).data, saved);
  const details = await get('/api/styles/1'); assert.equal(details.status, 200);
  const data = (await details.json()).data;
  assert.equal(data.style.brand, 'Marca');
  assert.equal(data.operations[0].naturalWorkers[0].efficiency, '80');
});
