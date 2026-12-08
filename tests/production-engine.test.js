const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze } = require('../src/services/production-engine');
const { analysisInput } = require('../src/validators/input');
const { Fraction, R } = require('../src/utils/fraction');
const { fixture } = require('./fixtures.cjs');
const four = value => Number(value).toFixed(4);

test('Las once fórmulas reproducen las cargas y la capacidad del documento', () => {
  const { snapshot, request } = fixture(), result = analyze(snapshot, request), person = result.workers[0];
  const a = person.operations[0].metrics, b = person.operations[1].metrics, totals = person.summary;
  assert.equal(four(a.standardTask), '2711.3238');
  assert.equal(a.standardMinutes, '250.8'); assert.equal(four(a.standardPct), '36.8824');
  assert.equal(b.standardPct, '35'); assert.equal(a.adjustedSam, '0.3135');
  assert.equal(a.estimatedMinutes, '313.5'); assert.equal(four(a.adjustedPct), '46.1029');
  assert.equal(four(totals.standardLoad), '71.8824'); assert.equal(four(totals.adjustedLoad), '89.8529');
  assert.equal(four(totals.availablePct), '10.1471'); assert.equal(totals.overloadPct, '0');
  assert.equal(a.efficiencyGap, '20'); assert.equal(person.state, 'CAPACIDAD_DISPONIBLE');
  assert.equal(result.summary.metrics.availableMinutes, '680'); assert.equal(result.complete, true);
  assert.equal(R(a.estimatedTask).compare(0) > 0, true);
});
test('Tres o más actividades se suman una sola vez y no duplican los minutos', () => {
  const { snapshot, request } = fixture({ count: 3 }), result = analyze(snapshot, request);
  assert.equal(result.workers[0].operations.length, 3); assert.equal(result.workers[0].summary.availableMinutes, '680');
  assert.equal(result.summary.metrics.availableMinutes, '680'); assert.equal(result.workers[0].state, 'SOBRECARGA');
  assert.ok(Number(result.workers[0].summary.overloadPct) > 0); assert.equal(result.workers[0].summary.availablePct, '0');
  assert.equal(result.workers[0].summary.remainingMinutes, '0'); assert.equal(result.bottlenecks[0].type, 'SOBRECARGA');
});
test('La comparación del 100 % es exacta incluso con tres tercios periódicos', () => {
  const { snapshot, request } = fixture({ count: 3 }); request.quantity = '1'; request.minutes = '100';
  snapshot.operations.forEach(op => { op.sam = '1'; }); snapshot.skills.forEach(skill => { skill.efficiency = '3'; });
  const person = analyze(snapshot, request).workers[0];
  assert.equal(person.summary.adjustedLoad, '100'); assert.equal(person.summary.availablePct, '0');
  assert.equal(person.state, 'JORNADA_COMPLETA'); assert.deepEqual(person.summary.exact.adjustedLoad, { numerator: '100', denominator: '1' });
});
test('Compartir una operación exige distribución y conserva la cantidad requerida', () => {
  const { snapshot, request } = fixture({ shared: true });
  let result = analyze(snapshot, request);
  assert.equal(result.operations[0].coverage, 'DISTRIBUCION_PENDIENTE'); assert.equal(result.workers[0].summary.availablePct, null);
  request.allocations = [{ styleOperationId: '1', workerId: '1', units: '400' }, { styleOperationId: '1', workerId: '2', units: '600' }];
  result = analyze(snapshot, request);
  assert.equal(result.complete, true); assert.equal(result.operations[0].metrics.requiredUnits, '1000');
  assert.equal(result.operations[0].metrics.assignedUnits, '1000'); assert.equal(result.summary.metrics.availableMinutes, '1360');
  assert.equal(result.workers[0].operations.find(op => op.operationId === '1').metrics.quantity, '400');
  assert.equal(result.workers[1].operations[0].metrics.quantity, '600');
});
test('No se acepta una distribución duplicada o superior a la cantidad requerida', () => {
  const { snapshot, request } = fixture({ shared: true });
  request.allocations = [{ styleOperationId: '1', workerId: '1', units: '1000' }, { styleOperationId: '1', workerId: '2', units: '1' }];
  assert.throws(() => analyze(snapshot, request), /excede/);
  assert.throws(() => analysisInput({ ...request, allocations: [request.allocations[0], request.allocations[0]] }), /repite/);
});
test('Solo las actividades naturales del estilo y módulo elegidos se incluyen', () => {
  const { snapshot, request } = fixture();
  snapshot.skills[0].natural = false; snapshot.operations[1].moduleId = '2'; request.moduleId = '1';
  const result = analyze(snapshot, request);
  assert.equal(result.operations.length, 1); assert.equal(result.workers.length, 0);
  assert.equal(result.operations[0].coverage, 'SIN_COBERTURA'); assert.equal(result.state, 'PARCIAL');
  request.allocations = [{ styleOperationId: '1', workerId: '1', units: '1000' }];
  assert.throws(() => analyze(snapshot, request), /operarios naturales/);
});
test('El SAM faltante, cero o negativo impide inventar una carga', () => {
  for (const invalid of [null, '0', '-1', 'invalido']) {
    const { snapshot, request } = fixture(); snapshot.operations[0].sam = invalid;
    const result = analyze(snapshot, request);
    assert.equal(result.complete, false); assert.equal(result.operations[0].metrics.sam, null);
    assert.equal(result.workers[0].summary.adjustedLoad, null); assert.ok(result.issues.some(issue => issue.code === 'SAM_INVALIDO'));
  }
});
test('Una eficiencia faltante no se sustituye por 100 % y conserva el cálculo estándar', () => {
  const { snapshot, request } = fixture(); snapshot.skills[0].efficiency = null;
  const result = analyze(snapshot, request), person = result.workers[0];
  assert.equal(person.operations[0].metrics.adjustedSam, null); assert.equal(person.summary.adjustedLoad, null);
  assert.equal(person.summary.availablePct, null); assert.equal(four(person.summary.standardLoad), '71.8824');
  assert.equal(person.state, 'DATOS_INCOMPLETOS'); assert.ok(result.issues.some(issue => issue.code === 'EFICIENCIA_FALTANTE'));
});
test('La eficiencia cero es capacidad cero conocida y no causa división entre cero', () => {
  const { snapshot, request } = fixture(); snapshot.skills[0].efficiency = '0';
  const person = analyze(snapshot, request).workers[0];
  assert.equal(person.state, 'SIN_CAPACIDAD'); assert.equal(person.summary.availablePct, '0');
  assert.equal(person.operations[0].metrics.estimatedTask, '0'); assert.equal(person.operations[0].metrics.efficiencyGap, '100');
  assert.equal(person.operations[0].metrics.adjustedSam, null); assert.equal(person.summary.overloadPct, null);
});
test('Eficiencias superiores a 100 % conservan brecha cero y tiempo ajustado válido', () => {
  const { snapshot, request } = fixture(); snapshot.skills.forEach(skill => { skill.efficiency = '200'; });
  const person = analyze(snapshot, request).workers[0];
  assert.equal(person.operations[0].metrics.efficiencyGap, '0'); assert.equal(person.operations[0].metrics.adjustedSam, '0.1254');
  assert.equal(person.state, 'CAPACIDAD_DISPONIBLE');
});
test('Las ejecuciones por prenda multiplican las unidades, sin duplicar la jornada', () => {
  const { snapshot, request } = fixture(); snapshot.operations[0].repeats = 2;
  const result = analyze(snapshot, request);
  assert.equal(result.operations[0].metrics.requiredUnits, '2000'); assert.equal(result.workers[0].operations[0].metrics.standardMinutes, '501.6');
  assert.equal(result.summary.metrics.availableMinutes, '680');
});
test('Cambiar cantidad o jornada recalcula las cargas sin modificar SAM ni habilidades', () => {
  const { snapshot, request } = fixture(), original = JSON.stringify(snapshot);
  const first = analyze(snapshot, request); request.quantity = '2000'; request.minutes = '1360'; const second = analyze(snapshot, request);
  assert.equal(first.workers[0].summary.adjustedLoad, second.workers[0].summary.adjustedLoad);
  assert.equal(JSON.stringify(snapshot), original); assert.equal(second.workers[0].operations[0].metrics.sam, '0.2508');
});
test('Un trabajador compartido entre módulos conserva una sola disponibilidad global', () => {
  const { snapshot, request } = fixture(); snapshot.operations[1].moduleId = '2'; snapshot.operations[1].moduleName = 'Segundo módulo';
  const result = analyze(snapshot, request);
  assert.equal(result.modules.length, 2); assert.equal(result.workers.length, 1); assert.equal(result.summary.metrics.availableMinutes, '680');
  assert.equal(four(result.workers[0].summary.adjustedLoad), '89.8529');
});
test('Una cantidad cero explícita en una operación compartida no crea trabajo ficticio', () => {
  const { snapshot, request } = fixture({ shared: true }); snapshot.skills.find(skill => skill.workerId === '2').efficiency = '0';
  request.allocations = [{ styleOperationId: '1', workerId: '1', units: '1000' }, { styleOperationId: '1', workerId: '2', units: '0' }];
  const result = analyze(snapshot, request), person = result.workers.find(worker => worker.id === '2');
  assert.equal(person.summary.adjustedLoad, '0'); assert.equal(person.state, 'CAPACIDAD_DISPONIBLE'); assert.equal(result.complete, true);
});
test('El estado inactivo y el módulo faltante se señalan sin omitir operaciones requeridas', () => {
  const { snapshot, request } = fixture(); snapshot.operations[0].moduleId = null;
  const result = analyze(snapshot, request); assert.equal(result.operations.length, 2); assert.equal(result.complete, false);
  assert.ok(result.issues.some(issue => issue.code === 'OPERACION_INCOMPLETA'));
});
test('Los datos no válidos se rechazan antes de usar la base de datos', () => {
  const base = fixture().request;
  for (const change of [{ minutes: '0' }, { quantity: '-1' }, { quantity: '1.5' }, { productionDate: '2026-02-30' }, { unexpected: 'SQL' }, { minutes: '1441' }, { minutes: [680] }, { styleId: [1] }]) assert.throws(() => analysisInput({ ...base, ...change }), error => error.status === 422);
});
test('Las fracciones guardan resultados exactos y rechazan entradas no finitas', () => {
  assert.equal(R('0.1').add('0.2').decimal(), '0.3'); assert.equal(R('1e-8').decimal(), '0.00000001');
  assert.equal(new Fraction(1n, 3n).mul(3).compare(1), 0);
  for (const value of [null, Infinity, NaN, '1e500']) assert.throws(() => R(value));
  assert.throws(() => R(1).div(0), /cero/);
});
