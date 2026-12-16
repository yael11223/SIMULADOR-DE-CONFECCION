const { test } = require('node:test');
const assert = require('node:assert/strict');
const { orders } = require('./po-number.fixture.cjs');
const daily = require('../src/services/daily.service');
const repository = require('../src/repositories/daily.repository');
const validator = require('../src/validators/daily');
const workloads = require('../src/services/worker-load.service');
const input = { dayId: '1', styleId: '1', quantity: '100', moduleIds: ['1'], active: true, poNumber: '000123-A' };

test('el ID de PO es texto, conserva ceros y admite letras; valida longitud y caracteres de control', () => {
  assert.equal(validator.order({ ...input, poNumber: '  000123-A  ' }).poNumber, '000123-A');
  for (const poNumber of [123, 'x'.repeat(51), 'PO\n123', {}, false]) assert.throws(() => validator.order({ ...input, poNumber }), { status: 422 });
});

test('una PO nueva requiere su ID y conserva la clave interna y la secuencia automática', async t => {
  const f = orders(t), before = structuredClone(f.snapshot.orders);
  await assert.rejects(daily.saveOrder({ ...input, poNumber: '' }, null, f.actors.admin), { status: 422 });
  const missing = { ...input }; delete missing.poNumber;
  await assert.rejects(daily.saveOrder(missing, null, f.actors.admin), { status: 422 });
  assert.deepEqual(f.snapshot.orders, before);
  const result = await daily.saveOrder(input, null, f.actors.admin);
  assert.equal(result.poNumber, '000123-A'); assert.notEqual(result.id, input.poNumber);
  const row = f.snapshot.orders.find(row => row.id === result.id);
  assert.equal(row.poNumber, input.poNumber); assert.equal(row.waiting, true); assert.equal(row.sequence, '3');
});

test('el ID es único en todas las líneas, jornadas y estados, sin distinguir mayúsculas ni extremos en blanco', async t => {
  const f = orders(t); f.snapshot.orders[0].poNumber = '000123-A';
  for (const patch of [{ moduleIds: ['2'] }, { poNumber: '000123-a' }, { poNumber: ' 000123-A ' }]) {
    await assert.rejects(daily.saveOrder({ ...input, ...patch }, null, f.actors.admin), { status: 409 });
  }
  f.snapshot.orders[0].active = false; f.snapshot.orders[0].closed = true;
  await assert.rejects(daily.saveOrder(input, null, f.actors.admin), { status: 409 });
  t.mock.method(repository, 'poNumberOwner', async () => ({ id: '9999' }));
  await assert.rejects(daily.saveOrder(input, null, f.actors.admin), { status: 409 });
  assert.equal(f.snapshot.orders.length, 2);
});

test('dos registros simultáneos con el mismo ID dejan una sola PO sin modificar la activa', async t => {
  const f = orders(t), result = await Promise.allSettled([daily.saveOrder(input), daily.saveOrder(input)]);
  assert.equal(result.filter(row => row.status === 'fulfilled').length, 1);
  assert.equal(result.find(row => row.status === 'rejected').reason.status, 409);
  assert.equal(f.snapshot.orders.filter(row => row.poNumber === input.poNumber).length, 1);
  assert.equal(f.snapshot.orders[0].active, true);
});

test('editar el ID conserva identificadores, asignaciones y lugar en la cola; no permite duplicar ni borrar un ID existente', async t => {
  const f = orders(t), created = await daily.saveOrder(input), before = structuredClone(f.snapshot.assignments);
  const first = f.snapshot.orders.find(row => row.id === created.id), sequence = first.sequence;
  await daily.saveOrder({ ...input, poNumber: '000456-B' }, created.id, f.actors.admin);
  const row = f.snapshot.orders.find(row => row.id === created.id);
  assert.equal(row.id, created.id); assert.equal(row.sequence, sequence); assert.equal(row.poNumber, '000456-B');
  assert.deepEqual(f.snapshot.assignments, before);
  await assert.rejects(daily.saveOrder({ ...input, poNumber: '' }, created.id, f.actors.admin), { status: 422 });
  await assert.rejects(daily.saveOrder({ ...input, poNumber: '000456-b' }, '1', f.actors.admin), { status: 409 });
  const unchanged = { ...input }; delete unchanged.poNumber;
  await daily.saveOrder(unchanged, created.id, f.actors.admin);
  assert.equal(f.snapshot.orders.find(row => row.id === created.id).poNumber, '000456-B');
});

test('las PO anteriores permiten añadir el ID real sin inventar uno ni alterar los cálculos', async t => {
  const f = orders(t), initial = workloads.build(f.snapshot, f.records, { dayId: '1' });
  assert.equal(f.snapshot.orders[0].poNumber, undefined);
  await daily.saveOrder(input, '1', f.actors.admin);
  const actual = workloads.build(f.snapshot, f.records, { dayId: '1' });
  assert.equal(actual.operations.find(row => row.orderId === '1').poNumber, '000123-A');
  assert.equal(actual.result.workers[0].operations.find(row => row.orderId === '1').poNumber, '000123-A');
  assert.deepEqual(actual.result.workers.map(row => row.summary), initial.result.workers.map(row => row.summary));
});
