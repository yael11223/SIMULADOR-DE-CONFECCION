const { test } = require('node:test');
const assert = require('node:assert/strict');
const { moveFixture } = require('./order-queue-move.fixture.cjs');
const queue = require('../src/services/order-queue.service');
const daily = require('../src/services/daily.service');
const repository = require('../src/repositories/daily.repository');

test('una PO imprevista pasa a ser la siguiente y conserva la activa, cantidades, IDs y personal preparado', async t => {
  const f = moveFixture(t), assignments = structuredClone(f.snapshot.assignments), live = structuredClone(f.snapshot.orders.filter(row => row.active));
  const result = await queue.move('7', await f.request(), f.actors.admin);
  assert.equal(result.moved, true); assert.deepEqual(await f.waiting('1'), ['7', '3', '5']);
  assert.deepEqual(await f.waiting('2'), ['4', '6']);
  assert.deepEqual(f.snapshot.orders.filter(row => row.active), live); assert.deepEqual(f.snapshot.assignments, assignments);
  assert.equal(f.snapshot.orders.find(row => row.id === '7').poNumber, 'TEST-0007');
  assert.deepEqual(result.affectedLineIds, ['1']);
  await daily.concludeOrder('1');
  assert.equal(f.snapshot.orders.find(row => row.id === '7').active, true); assert.equal(f.snapshot.orders.find(row => row.id === '2').active, true);
});

test('bajar una PO preserva la secuencia relativa de todas las demás y no duplica posiciones', async t => {
  const f = moveFixture(t); await queue.move('3', await f.request('1', 3), f.actors.office);
  assert.deepEqual(await f.waiting('1'), ['5', '7', '3']); assert.deepEqual(await f.waiting('2'), ['4', '6']);
  const ranks = f.snapshot.orders.map(row => row.sequence || row.id);
  assert.equal(new Set(ranks).size, ranks.length);
});

test('si la nueva prioridad desbloquea una línea libre, arranca la primera PO válida sin interrumpir la otra', async t => {
  const f = moveFixture(t); f.snapshot.orders[0].active = false;
  // The old head cannot start until its other line becomes available.
  f.snapshot.orders.find(row => row.id === '3').moduleIds = ['1', '2'];
  const result = await queue.move('7', await f.request(), f.actors.admin);
  assert.deepEqual(result.activated.map(row => row.id), ['7']);
  assert.equal(f.snapshot.orders.find(row => row.id === '7').active, true);
  assert.equal(f.snapshot.orders.find(row => row.id === '2').active, true);
  assert.equal(f.snapshot.orders.find(row => row.id === '3').waiting, true);
});

test('solo Administrador y Coordinador activos reorganizan; la PO activa y las posiciones inválidas se rechazan', async t => {
  const f = moveFixture(t), input = await f.request(), before = structuredClone(f.snapshot);
  for (const actor of [f.actors.engineer, f.actors.leader]) await assert.rejects(queue.move('7', input, actor), { status: 403 });
  f.actors.admin.active = false; await assert.rejects(queue.move('7', input, f.actors.admin), { status: 403 }); f.actors.admin.active = true;
  await assert.rejects(queue.move('1', input, f.actors.admin), { status: 409 });
  for (const position of [0, -1, 4, 1.5, 100001]) await assert.rejects(queue.move('7', { ...input, position }, f.actors.admin), { status: 422 });
  await assert.rejects(queue.move('7', { ...input, lineId: '2' }, f.actors.admin), { status: 409 });
  await assert.rejects(queue.move('7', { ...input, active: true }, f.actors.admin), { status: 422 });
  assert.deepEqual(f.snapshot, before);
});

test('una revisión vieja o dos movimientos simultáneos no sobrescriben una nueva secuencia', async t => {
  const f = moveFixture(t), input = await f.request();
  const results = await Promise.allSettled([queue.move('7', input, f.actors.admin), queue.move('5', input, f.actors.office)]);
  assert.equal(results.filter(row => row.status === 'fulfilled').length, 1);
  assert.equal(results.find(row => row.status === 'rejected').reason.status, 409);
  const before = structuredClone(f.snapshot);
  await assert.rejects(queue.move('5', input, f.actors.admin), { status: 409 }); assert.deepEqual(f.snapshot, before);
});

test('si una PO inicia mientras se confirma el cambio se conserva su activación y se rechaza el movimiento', async t => {
  const f = moveFixture(t), input = await f.request(); await daily.concludeOrder('1');
  const before = structuredClone(f.snapshot);
  await assert.rejects(queue.move('3', input, f.actors.admin), { status: 409 }); assert.deepEqual(f.snapshot, before);
});

test('un error o un número incompleto de filas actualizadas revierte todos los cambios de prioridad', async t => {
  const f = moveFixture(t), input = await f.request(), before = structuredClone(f.snapshot), save = repository.reorderWaiting;
  t.mock.method(repository, 'reorderWaiting', async (...args) => { await save(...args); throw Error('Fallo simulado'); });
  await assert.rejects(queue.move('7', input, f.actors.admin), /Fallo simulado/); assert.deepEqual(f.snapshot, before);
  t.mock.method(repository, 'reorderWaiting', async (...args) => { const count = await save(...args); return count - 1; });
  await assert.rejects(queue.move('7', input, f.actors.admin), { status: 409 }); assert.deepEqual(f.snapshot, before);
});

test('mover una PO de una sola línea por delante de una compartida no cambia la otra línea', async t => {
  const f = moveFixture(t); f.snapshot.orders.find(row => row.id === '3').moduleIds = ['1', '2'];
  const before = await f.waiting('2'), result = await queue.move('7', await f.request(), f.actors.admin);
  assert.deepEqual(await f.waiting('1'), ['7', '3', '5']); assert.deepEqual(await f.waiting('2'), before);
  assert.deepEqual(result.affectedLineIds, ['1']);
});

test('mover una PO compartida requiere confirmarlo y respeta que las dos líneas estén disponibles para arrancar', async t => {
  const f = moveFixture(t); f.snapshot.orders.find(row => row.id === '7').moduleIds = ['1', '2'];
  const input = await f.request(); await assert.rejects(queue.move('7', input, f.actors.admin), { status: 422 });
  const result = await queue.move('7', { ...input, allowShared: true }, f.actors.admin);
  assert.deepEqual(new Set(result.affectedLineIds), new Set(['1', '2']));
  assert.deepEqual(await f.waiting('1'), ['7', '3', '5']); assert.deepEqual(await f.waiting('2'), ['7', '4', '6']);
  await daily.concludeOrder('1'); assert.equal(f.snapshot.orders.find(row => row.id === '7').active, false);
  await daily.concludeOrder('2'); assert.equal(f.snapshot.orders.find(row => row.id === '7').active, true);
});

test('se conservan los enteros bigint y pedir la posición actual no escribe ni consume prioridades', async t => {
  const f = moveFixture(t); f.snapshot.orders.filter(row => row.waiting).forEach(row => { row.sequence = String(9007199254740990n + BigInt(row.id)); });
  const save = repository.reorderWaiting, spy = t.mock.method(repository, 'reorderWaiting', (...args) => save(...args));
  const same = await queue.move('3', await f.request(), f.actors.admin); assert.equal(same.moved, false); assert.equal(spy.mock.callCount(), 0);
  await queue.move('7', await f.request(), f.actors.admin);
  assert.equal(f.snapshot.orders.find(row => row.id === '7').sequence, '9007199254740993');
});

test('la prioridad considera también las PO de otras jornadas', async t => {
  const f = moveFixture(t); f.snapshot.orders.push({ id: '8', dayId: '99', styleId: '1', quantity: '200', moduleIds: ['1'], waiting: true, active: false, sequence: '8' });
  const scheduled = repository.scheduledLineOrders;
  t.mock.method(repository, 'scheduledLineOrders', async scope => (await scheduled(scope)).map(row => row.orderId === '8' ? { ...row, dayId: '99' } : row));
  await queue.move('8', await f.request('1', 1), f.actors.admin);
  assert.deepEqual(await f.waiting('1'), ['8', '3', '5', '7']); assert.deepEqual(await f.waiting('2'), ['4', '6']);
  assert.equal(f.snapshot.orders.find(row => row.id === '8').dayId, '99');
});

test('la API exige sesión, CSRF y rol autorizado para reorganizar', async t => {
  const f = moveFixture(t), auth = require('../src/services/auth.service');
  t.mock.method(auth, 'session', async token => { const actor = ({ A: f.actors.admin, O: f.actors.office, E: f.actors.engineer, L: f.actors.leader })[token?.[0]]; return actor ? { user: actor, csrfToken: 'a'.repeat(64) } : null; });
  const server = require('../src/app').listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); });
  const input = await f.request(), send = (actor, csrf = true) => fetch('http://127.0.0.1:' + server.address().port + '/api/daily-orders/7/queue-position', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(actor ? { Cookie: 'sacop_session=' + actor.repeat(43) } : {}), ...(csrf ? { 'X-CSRF-Token': 'a'.repeat(64) } : {}) }, body: JSON.stringify(input) });
  assert.equal((await send(null)).status, 401); assert.equal((await send('A', false)).status, 403);
  for (const actor of ['E', 'L']) assert.equal((await send(actor)).status, 403);
  assert.equal((await send('O')).status, 200);
});
