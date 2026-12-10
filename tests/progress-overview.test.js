const test = require('node:test'), assert = require('node:assert/strict');
const { once } = require('node:events');
const { fixture, capture } = require('./progress-fixture.cjs');
const service = require('../src/services/progress.service');

test('Inicio consulta la fecha del servidor y separa módulos y líneas sin crear cortes, capturas ni análisis', async t => {
  const f = fixture(); f.install(t); f.useTwoLines();
  f.snapshot.operations.find(row => row.id === '12').areaId = '2';
  const before = structuredClone(f.state), input = { dayId: '1', lineId: '1' };
  const result = await service.overview(input, f.actors.admin);
  assert.equal(result.date, '2026-12-09'); assert.equal(result.modules.length, 2);
  assert.deepEqual(result.modules.map(row => row.operationCount), [1, 1]);
  assert.deepEqual(result.lines.map(row => row.operationCount), [2, 2]);
  assert.equal(result.modules[0].series[0].metrics.produced, null);
  assert.equal(result.modules[0].series[0].status, 'SIN_CAPTURA');
  assert.deepEqual(f.state, before);
  assert.deepEqual((await service.overview(input, f.actors.leader)).modules.map(row => row.id), ['1']);
  f.state.mappings = [];
  await assert.rejects(service.overview(input, f.actors.leader), { status: 403 });
  await assert.rejects(service.overview({ ...input, date: '2026-12-07' }, f.actors.admin), { status: 422 });
  await assert.rejects(service.overview({ ...input, lineId: '999' }, f.actors.admin), { status: 422 });
});

test('Los acumulados se restan para calcular cada bihorario y el módulo se expresa en avance de operaciones', async t => {
  const f = fixture(); f.install(t); f.useTwoLines();
  await capture(f, { '1:11': '200', '1:12': '200' });
  await capture(f, { '2:21': '40', '2:22': '80' }, 1, '2');
  f.setTime('2026-12-09T17:00:00.000Z');
  await capture(f, { '1:11': '500', '1:12': '300' }, 2);
  const first = (await service.overview({ dayId: '1', lineId: '1' }, f.actors.engineer)).modules[0];
  assert.equal(first.series[0].metrics.accumulated, '20');
  assert.equal(first.series[1].metrics.accumulated, '40');
  assert.equal(first.series[1].metrics.produced, '20');
  assert.equal(first.operations[0].series[1].metrics.produced, '300');
  assert.equal(first.operations[0].series[1].metrics.rateChangePct, '50');
  assert.equal(first.series[1].metrics.rateChangePct, '0');
  assert.ok(first.series[1].metrics.expectedProduced.startsWith('17.6470588'));
  assert.ok(first.series[1].metrics.gap.startsWith('2.3529411'));
  const second = (await service.overview({ dayId: '1', lineId: '2' }, f.actors.admin)).modules[0];
  assert.equal(second.series[0].metrics.accumulated, '30');
  assert.equal(second.operations[0].series[0].metrics.produced, '40');
  assert.equal(second.series[1].metrics.produced, null);
  assert.equal(second.series[1].status, 'SIN_CAPTURA');
  assert.equal(f.state.captures.length, 6);
});

test('Una captura parcial o un bihorario ausente no se inventa como cero ni se acumula en un periodo posterior', async t => {
  const f = fixture(); f.install(t); f.useTwoLines();
  await capture(f, { '1:11': '0' });
  let module = (await service.overview({ dayId: '1', lineId: '1' }, f.actors.admin)).modules[0];
  assert.equal(module.series[0].status, 'PARCIAL'); assert.equal(module.series[0].metrics.accumulated, null);
  assert.equal(module.operations[0].series[0].metrics.produced, '0');
  f.setTime('2026-12-09T17:00:00.000Z'); await capture(f, { '1:11': '100', '1:12': '100' }, 2);
  module = (await service.overview({ dayId: '1', lineId: '1' }, f.actors.admin)).modules[0];
  assert.equal(module.series[1].metrics.accumulated, '10');
  assert.equal(module.series[1].metrics.produced, null); assert.equal(module.series[1].status, 'SIN_CORTE_ANTERIOR');
  assert.equal(module.operations[0].series[1].metrics.produced, '100');
  assert.equal(module.operations[0].series[1].metrics.rateChangePct, null);
  assert.equal(module.operations[1].series[1].metrics.produced, null);
  f.setTime('2026-12-09T19:00:00.000Z'); await capture(f, { '1:11': '200', '1:12': '200' }, 3);
  module = (await service.overview({ dayId: '1', lineId: '1' }, f.actors.admin)).modules[0];
  assert.equal(module.series[2].metrics.produced, '10'); assert.equal(module.series[2].metrics.rateChangePct, null);
});

test('El cierre de 80 minutos tiene su propia meta y compara el ritmo por minuto con el bihorario previo', async t => {
  const f = fixture(); f.install(t); f.useTwoLines();
  f.setTime('2026-12-09T21:00:00.000Z'); await capture(f, { '1:11': '400', '1:12': '400' }, 4);
  f.setTime('2026-12-09T23:00:00.000Z'); await capture(f, { '1:11': '520', '1:12': '520' }, 5);
  f.setTime('2026-12-10T00:20:00.000Z'); await capture(f, { '1:11': '600', '1:12': '600' }, 6);
  const module = (await service.overview({ dayId: '1', lineId: '1' }, f.actors.admin)).modules[0];
  const final = module.series[5]; assert.equal(final.minutes, '80');
  assert.equal(final.metrics.expectedAccumulated, '100'); assert.ok(final.metrics.expectedProduced.startsWith('11.7647058'));
  assert.equal(final.metrics.produced, '8'); assert.equal(final.metrics.rateChangePct, '0');
  assert.equal(module.operations[0].series[5].metrics.rateChangePct, '0');
});

test('El avance excluye las órdenes concluidas y los reportes del día anterior', async t => {
  const f = fixture(); f.install(t); f.useTwoLines();
  await capture(f, { '1:11': '120', '1:12': '160' });
  f.setTime('2026-12-10T15:00:00.000Z');
  const result = await service.overview({ dayId: '1', lineId: '1' }, f.actors.admin);
  assert.equal(result.date, '2026-12-10'); assert.equal(result.modules[0].series[0].metrics.produced, null);
  f.snapshot.orders[0].active = false;
  assert.equal((await service.overview({ dayId: '1', lineId: '1' }, f.actors.admin)).modules[0].operationCount, 0);
  assert.equal(f.state.captures.length, 2);
});

test('La API de avance en Inicio exige sesión y conserva el alcance del líder', async t => {
  const f = fixture(); f.install(t); f.useTwoLines();
  const actors = new Map(Object.values(f.actors).map(actor => [actor.role + actor.id, actor]));
  t.mock.method(require('../src/services/auth.service'), 'session', async token => actors.has(token) ? { user: actors.get(token), csrfToken: 'a'.repeat(64) } : null);
  const server = require('../src/app').listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = 'http://127.0.0.1:' + server.address().port, url = '/api/progress/overview?dayId=1&lineId=2';
  assert.equal((await fetch(base + url)).status, 401);
  for (const role of ['admin', 'office', 'engineer', 'leader']) {
    const actor = f.actors[role], response = await fetch(base + url, { headers: { Cookie: 'sacop_session=' + actor.role + actor.id } });
    assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
    const { data } = await response.json(); assert.equal(data.lineId, '2');
    assert.equal(data.modules.length, role === 'leader' ? 1 : 2);
  }
  assert.equal(f.state.captures.length, 0); assert.equal(f.state.periods.length, 6); // Existing cuts were not rewritten by the read.
});
