const { test } = require('node:test');
const assert = require('node:assert/strict');
const { samFixture } = require('./sam-confirmation.fixture.cjs');
const operationCode = require('../src/services/operation-code.service');
const edit = require('../src/services/operation-edit.service');
const workloads = require('../src/services/worker-load.service');
const values = { Codigo: 'SAM-PRUEBA', Nombre: 'Operación de prueba', SAMPorPieza: '0.5', AreaId: 1, SAMPorConfirmar: true };

test('SAM por confirmar conserva un valor positivo y admite dejarlo sin capturar', () => {
  assert.equal(operationCode.values(values).SAMPorPieza, '0.5'); assert.equal(operationCode.values(values).SAMPorConfirmar, true);
  assert.equal(operationCode.values({ ...values, SAMPorPieza: null }).SAMPorPieza, null);
  const { SAMPorConfirmar, ...withoutFlag } = values; assert.equal(operationCode.values(withoutFlag).SAMPorConfirmar, false);
  for (const changes of [{ SAMPorPieza: '0' }, { SAMPorPieza: '-1' }, { SAMPorConfirmar: 'true' }]) assert.throws(() => operationCode.values({ ...values, ...changes }), { status: 422 });
});
test('crear una operación conserva el SAM provisional y su marca', async t => {
  const f = samFixture(t), repository = require('../src/repositories/admin.repository');
  t.mock.method(repository, 'createOperation', async (_scope, input) => ({ OperacionId: 999, ...input }));
  const result = await require('../src/services/admin.service').createOperation({ values, skills: [] }, f.actors.admin);
  assert.equal(result.operation.SAMPorPieza, '0.5'); assert.equal(result.operation.SAMPorConfirmar, true);
});
test('marcar y confirmar el SAM mantienen su valor y las habilidades existentes', async t => {
  const f = samFixture(t), skills = structuredClone(f.records.habilidades);
  await edit.save('1', { values: { SAMPorConfirmar: true }, previous: f.previous(1) }, f.actors.engineer);
  assert.equal(f.records.operaciones[0].SAMPorPieza, '0.5'); assert.equal(f.records.operaciones[0].SAMPorConfirmar, true);
  await edit.save('1', { values: { SAMPorConfirmar: false }, previous: f.previous(1) }, f.actors.admin);
  assert.equal(f.records.operaciones[0].SAMPorPieza, '0.5'); assert.equal(f.records.operaciones[0].SAMPorConfirmar, false);
  assert.deepEqual(f.records.habilidades, skills);
});
test('confirmar un SAM antiguo no valida un valor que otra persona acaba de cambiar', async t => {
  const f = samFixture(t); f.records.operaciones[0].SAMPorConfirmar = true;
  const previous = f.previous(1); f.records.operaciones[0].SAMPorPieza = '0.7';
  await assert.rejects(edit.save('1', { values: { SAMPorConfirmar: false }, previous }, f.actors.admin), { status: 409 });
  assert.equal(f.records.operaciones[0].SAMPorConfirmar, true); assert.equal(f.records.operaciones[0].SAMPorPieza, '0.7');
});
test('cambiar un SAM desde una edición antigua no sobrescribe una confirmación concurrente', async t => {
  const f = samFixture(t), previous = f.previous(1); f.records.operaciones[0].SAMPorConfirmar = true;
  await assert.rejects(edit.save('1', { values: { SAMPorPieza: '0.7' }, previous }, f.actors.admin), { status: 409 });
  assert.equal(f.records.operaciones[0].SAMPorPieza, '0.5'); assert.equal(f.records.operaciones[0].SAMPorConfirmar, true);
});
test('el SAM provisional conserva exactamente los cálculos y queda identificado en operaciones y operarios', t => {
  const f = samFixture(t), before = workloads.build(f.snapshot, f.records, { dayId: '1' });
  for (const row of f.snapshot.operations.filter(row => row.operationId === '1')) row.samPending = true;
  f.records.operaciones[0].SAMPorConfirmar = true;
  const after = workloads.build(f.snapshot, f.records, { dayId: '1' });
  assert.equal(after.result.provisional, true); assert.equal(after.result.pendingSamOperations, 2);
  assert.equal(after.result.state, before.result.state);
  assert.deepEqual(after.result.summary.metrics, before.result.summary.metrics);
  assert.deepEqual(after.result.workers.map(worker => worker.summary), before.result.workers.map(worker => worker.summary));
  assert.deepEqual(after.operations.map(row => row.metrics), before.operations.map(row => row.metrics));
  assert.ok(after.result.workers[0].operations.filter(row => row.operationId === '1').every(row => row.samPending));
  for (const row of f.snapshot.operations) row.samPending = false;
  assert.equal(workloads.build(f.snapshot, f.records, { dayId: '1' }).result.provisional, false);
});
test('marcar un SAM ausente conserva los cálculos pendientes y nunca inventa un valor', t => {
  const f = samFixture(t);
  for (const row of f.snapshot.operations.filter(row => row.operationId === '1')) { row.samPending = true; row.sam = null; }
  const result = workloads.build(f.snapshot, f.records, { dayId: '1' }).result;
  assert.ok(result.issues.some(issue => issue.code === 'SAM_INVALIDO'));
  assert.ok(result.operations.filter(row => row.operationId === '1').every(row => row.metrics.sam === null));
});
