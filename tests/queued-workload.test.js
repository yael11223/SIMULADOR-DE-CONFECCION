const { test } = require('node:test');
const assert = require('node:assert/strict');
const { queueFixture, draft } = require('./queued-workload.fixture.cjs');
const workloads = require('../src/services/worker-load.service');
const daily = require('../src/services/daily.service');
const repository = require('../src/repositories/daily.repository');
const actorInput = { dayId: '1', operationsDraft: [draft()] };
const prepare = (f, input = actorInput) => {
  const value = workloads.build(f.snapshot, f.records, input);
  return { input, orderId: '3', revision: value.forecast.revision };
};

test('previsión suma la cola y la carga activa sobre una sola jornada sin activar ni modificar ninguna PO', t => {
  const f = queueFixture(t), before = structuredClone(f.snapshot), value = workloads.build(f.snapshot, f.records, { dayId: '1' });
  const worker = value.result.workers.find(row => row.id === '1');
  assert.equal(worker.summary.adjustedMinutes, '150'); assert.equal(worker.planned.metrics.queuedMinutes, '150');
  assert.equal(worker.planned.metrics.totalMinutes, '300'); assert.equal(worker.planned.metrics.remainingMinutes, '375');
  assert.equal(worker.planned.metrics.availableMinutes, '675');
  assert.equal(value.operations.some(row => row.orderId === '3'), false);
  assert.equal(value.forecast.operations.some(row => row.orderId === '3' && row.planned), true);
  assert.equal(value.forecast.result.orders.find(row => row.id === '3').active, false);
  assert.deepEqual(f.snapshot, before);
});

test('cambiar el operario futuro mueve la previsión y conserva las cargas activas de ambas líneas', t => {
  const f = queueFixture(t), value = workloads.build(f.snapshot, f.records, actorInput);
  const previous = value.result.workers.find(row => row.id === '1'), next = value.result.workers.find(row => row.id === '2');
  assert.equal(previous.summary.adjustedMinutes, '150'); assert.equal(previous.planned, undefined);
  assert.equal(next.summary.adjustedMinutes, '0'); assert.equal(next.planned.metrics.queuedMinutes, '187.5');
  assert.equal(next.planned.metrics.remainingMinutes, '487.5');
  assert.equal(next.planned.operations[0].orderId, '3'); assert.equal(next.planned.operations[0].moduleId, '1');
});

test('la vista de las barras integra ambas cargas, identifica la siguiente PO y se puede enviar como JSON sin alterar la carga activa', t => {
  const f = queueFixture(t), value = workloads.build(f.snapshot, f.records, { dayId: '1' });
  const worker = value.result.workers.find(row => row.id === '1'), view = worker.planned.view;
  assert.equal(worker.summary.adjustedMinutes, '150');
  assert.equal(view.summary.adjustedMinutes, '300');
  assert.equal(view.summary.remainingMinutes, '375');
  assert.equal(view.summary.availableMinutes, '675');
  assert.deepEqual(view.operations.map(row => [row.orderId, row.isNext]), [['1', false], ['2', false], ['3', true]]);
  const line = view.capacity.lines.find(row => row.moduleId === '1');
  assert.equal(line.nextCount, 1); assert.equal(line.nextComplete, true);
  assert.deepEqual(line.operations.map(row => [row.orderId, row.position, row.isNext]), [['1', 1, false], ['3', 3, true]]);
  assert.equal(line.metrics.nextPct, worker.planned.metrics.queuedPct);
  assert.ok(worker.operations.every(row => row.isNext === undefined));
  const sent = JSON.parse(JSON.stringify(value));
  assert.equal(sent.result.workers.find(row => row.id === '1').planned.view.summary.adjustedMinutes, '300');
  assert.equal(sent.forecast.result.workers.find(row => row.id === '1').planned.view.summary.adjustedMinutes, '300');
});

test('los tramos siguientes respetan una cola reordenada sin duplicar minutos ni disponibilidad', t => {
  const f = queueFixture(t);
  f.order.sequence = '20';
  f.snapshot.orders.push({ ...f.order, id: '4', poNumber: 'URGENTE-4', quantity: '100', sequence: '10' });
  f.snapshot.routes.push({ id: 'prepared-4', orderId: '4', styleOperationId: '11', operationId: '1', moduleId: '1', active: true });
  f.snapshot.assignments.push({ routeId: 'prepared-4', workerId: '1', units: '100', assignedMinutes: null, active: true });
  const worker = () => workloads.build(f.snapshot, f.records, { dayId: '1' }).result.workers.find(row => row.id === '1');
  const before = structuredClone(f.snapshot), first = worker();
  assert.deepEqual(first.planned.operations.map(row => row.orderId), ['4', '3']);
  assert.deepEqual(first.planned.view.capacity.lines[0].operations.map(row => row.orderId), ['1', '4', '3']);
  assert.equal(first.planned.metrics.totalMinutes, '350'); assert.equal(first.planned.metrics.remainingMinutes, '325');
  assert.deepEqual(f.snapshot, before);
  f.order.sequence = '5';
  const moved = worker();
  assert.deepEqual(moved.planned.operations.map(row => row.orderId), ['3', '4']);
  assert.equal(moved.planned.metrics.totalMinutes, '350'); assert.equal(moved.planned.view.summary.availableMinutes, '675');
});

test('la cola no vuelve a equilibrar un reparto habitual que ya se propone para la PO activa', t => {
  const f = queueFixture(t); f.snapshot.orders[1].active = false;
  f.snapshot.routes = f.snapshot.routes.filter(row => row.orderId !== '1');
  f.snapshot.assignments = f.snapshot.assignments.filter(row => row.routeId !== '11');
  f.snapshot.operations.filter(row => row.operationId === '1').forEach(row => { row.sam = '10'; });
  f.records['operaciones-linea'].push(...[1, 2].map(OperarioId => ({ ModuloId: 1, OperacionId: 1, OperarioId, Activa: true })));
  const value = workloads.build(f.snapshot, f.records, { dayId: '1' });
  const original = value.operations.find(row => row.orderId === '1' && row.styleOperationId === '11');
  const forecast = value.forecast.operations.find(row => row.orderId === '1' && row.styleOperationId === '11');
  assert.deepEqual(forecast.assigned.map(row => [row.workerId, row.units]), original.assigned.map(row => [row.workerId, row.units]));
});

test('eficiencia o SAM pendiente conserva una previsión parcial sin inventar 100 % ni un saldo libre', t => {
  const f = queueFixture(t); f.snapshot.skills.find(row => row.workerId === '2' && row.operationId === '1').efficiency = null;
  const value = workloads.build(f.snapshot, f.records, actorInput), worker = value.result.workers.find(row => row.id === '2');
  assert.equal(worker.planned.complete, false); assert.equal(worker.planned.metrics.queuedMinutes, null);
  assert.equal(worker.planned.metrics.remainingMinutes, null); assert.equal(worker.planned.operations[0].efficiency, null);
  assert.equal(worker.planned.view.summary.remainingMinutes, null);
  assert.equal(worker.planned.view.improvement.metrics.unassignedPct, null);
  assert.equal(worker.planned.view.capacity.lines.find(row => row.moduleId === '1').nextComplete, false);
});

test('guardar preparación escribe solo asignaciones futuras, conserva la secuencia y no guarda un análisis', async t => {
  const f = queueFixture(t), orders = structuredClone(f.snapshot.orders), captures = structuredClone(f.state.captures), current = structuredClone(f.snapshot.assignments.filter(row => row.routeId !== 'prepared-3'));
  const analysis = t.mock.method(repository, 'saveAnalysis', async () => { throw Error('No debe guardar análisis'); });
  await workloads.savePreparation(prepare(f), f.actors.engineer);
  assert.deepEqual(f.snapshot.orders, orders); assert.deepEqual(f.state.captures, captures);
  assert.deepEqual(f.snapshot.assignments.filter(row => row.routeId === '11' || row.routeId === '21'), current);
  assert.equal(f.snapshot.assignments.find(row => row.routeId === 'prepared-3' && row.workerId === '2').units, '300');
  assert.equal(analysis.mock.callCount(), 0);
  await daily.concludeOrder('1');
  assert.equal(f.snapshot.orders.find(row => row.id === '3').active, true);
  const next = workloads.build(f.snapshot, f.records, { dayId: '1' });
  assert.equal(next.operations.find(row => row.orderId === '3' && row.styleOperationId === '11').assigned[0].workerId, '2');
});

test('guardar la preparación de una PO conserva los borradores y las asignaciones de las otras PO', async t => {
  const f = queueFixture(t);
  f.snapshot.orders.push({ ...f.order, id: '4', sequence: '4' });
  f.snapshot.routes.push({ id: 'prepared-4', orderId: '4', styleOperationId: '11', operationId: '1', moduleId: '1', active: true });
  f.snapshot.assignments.push({ routeId: 'prepared-4', workerId: '1', units: '300', assignedMinutes: null, active: true });
  const input = { dayId: '1', operationsDraft: [draft(), { ...draft(), orderId: '4' }] };
  const before = structuredClone(f.snapshot.assignments.filter(row => row.routeId === 'prepared-4'));
  await workloads.savePreparation(prepare(f, input), f.actors.admin);
  assert.deepEqual(f.snapshot.assignments.filter(row => row.routeId === 'prepared-4'), before);
  assert.equal(f.snapshot.orders.find(row => row.id === '4').waiting, true);
});

test('los permisos vigentes, el cambio de estado y las revisiones concurrentes protegen la preparación', async t => {
  const f = queueFixture(t), payload = prepare(f);
  await assert.rejects(workloads.savePreparation(payload, f.actors.leader), { status: 403 });
  f.actors.admin.active = false; await assert.rejects(workloads.savePreparation(payload, f.actors.admin), { status: 403 }); f.actors.admin.active = true;
  f.snapshot.orders[0].quantity = '101'; await assert.rejects(workloads.savePreparation(payload, f.actors.admin), { status: 409 });
  f.snapshot.orders.find(row => row.id === '3').waiting = false; f.snapshot.orders.find(row => row.id === '3').active = true;
  await assert.rejects(workloads.savePreparation(payload, f.actors.admin), { status: 409 });
});

test('la previsión rechaza personas sin habilidad, líneas ajenas y repartos superiores a la meta', t => {
  const f = queueFixture(t);
  for (const operation of [draft('3'), { ...draft(), moduleId: '2' }, { ...draft(), workers: [{ workerId: '2', units: '301', active: true }] }]) {
    assert.throws(() => workloads.build(f.snapshot, f.records, { dayId: '1', operationsDraft: [operation] }), { status: 422 });
  }
});

test('se puede preparar una cola sin PO activas; los análisis de producción siguen requiriendo una PO activa', async t => {
  const f = queueFixture(t); f.snapshot.orders.filter(row => row.active).forEach(row => { row.active = false; });
  const value = workloads.build(f.snapshot, f.records, actorInput);
  assert.equal(value.result.orders.length, 0); assert.equal(value.result.workers.find(row => row.id === '2').planned.metrics.activeMinutes, '0');
  await workloads.savePreparation(prepare(f), f.actors.office);
  await assert.rejects(workloads.save({ input: { dayId: '1' }, revision: value.revision, confirmed: true }), { status: 422 });
  assert.throws(() => require('../src/services/daily-engine').analyze(f.snapshot, { dayId: '1' }), { status: 422 });
});

test('una preparación fallida revierte todas sus operaciones y no altera el estado de la cola', async t => {
  const f = queueFixture(t), payload = prepare(f), before = structuredClone(f.snapshot), save = repository.saveAssignments; let count = 0;
  t.mock.method(repository, 'saveAssignments', async (...args) => { if (++count > 1) throw Error('Fallo simulado'); return save(...args); });
  await assert.rejects(workloads.savePreparation(payload, f.actors.admin), /Fallo simulado/);
  assert.deepEqual(f.snapshot, before);
});

test('la API de preparación requiere sesión, CSRF y un rol autorizado', async t => {
  const f = queueFixture(t), auth = require('../src/services/auth.service');
  t.mock.method(auth, 'session', async token => { const actor = ({ A: f.actors.admin, E: f.actors.engineer, L: f.actors.leader })[token?.[0]]; return actor ? { user: actor, csrfToken: 'a'.repeat(64) } : null; });
  const server = require('../src/app').listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); });
  const payload = prepare(f), send = (actor, csrf = true) => fetch('http://127.0.0.1:' + server.address().port + '/api/admin/worker-loads/preparation', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(actor ? { Cookie: 'sacop_session=' + actor.repeat(43) } : {}), ...(csrf ? { 'X-CSRF-Token': 'a'.repeat(64) } : {}) }, body: JSON.stringify(payload)
  });
  assert.equal((await send(null)).status, 401); assert.equal((await send('A', false)).status, 403);
  assert.equal((await send('L')).status, 403); assert.equal((await send('E')).status, 200);
});
