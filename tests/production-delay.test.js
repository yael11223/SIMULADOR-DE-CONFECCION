const test = require('node:test'), assert = require('node:assert/strict');
const { fixture, capture } = require('./progress-fixture.cjs');
const service = require('../src/services/progress.service');
const selection = { dayId: '1', date: '2026-12-09', moduleId: '1', lineId: '1' };

test('Una operación adelantada no oculta otra atrasada y el líder y el coordinador reciben el mismo avance', async t => {
  const f = fixture(); f.install(t); f.useTwoLines();
  await capture(f, { '1:11': '120', '1:12': '240' }); f.setTime('2026-12-09T15:10:00.000Z');
  const before = structuredClone(f.state), leader = await service.context(selection, f.actors.leader);
  const module = (await service.overview({ dayId: '1', lineId: '1' }, f.actors.office)).modules[0];
  assert.deepEqual(leader.progress, { operationCount: module.operationCount, series: module.series, operations: module.operations });
  const cut = module.series[0];
  assert.equal(cut.metrics.progressPct, '18'); assert.ok(Number(cut.metrics.accumulatedGap) > 0);
  assert.equal(cut.production.status, 'CON_RETRASO'); assert.equal(cut.production.lateOperations, 1);
  assert.equal(module.operations[0].series[0].production.status, 'CON_RETRASO');
  assert.equal(module.operations[1].series[0].production.status, 'EN_META');
  assert.equal(module.series[1].production.status, 'PENDIENTE');
  assert.deepEqual(f.state, before);
});

test('El retraso se evalúa al acumulado de cada bihorario y se retira cuando la operación recupera su meta', async t => {
  const f = fixture(); f.install(t); f.useTwoLines();
  await capture(f, { '1:11': '100', '1:12': '100' });
  f.setTime('2026-12-09T17:00:00.000Z'); await capture(f, { '1:11': '400', '1:12': '400' }, 2);
  const report = (await service.context(selection, f.actors.leader)).progress;
  assert.equal(report.series[0].production.status, 'CON_RETRASO');
  assert.equal(report.series[1].production.status, 'EN_META');
  assert.equal(report.series[1].production.lateOperations, 0);
  assert.equal(report.series[1].metrics.progressPct, '40');
});

test('Sin captura no se inventa producción cero; una captura parcial muestra solo los retrasos comprobados', async t => {
  const f = fixture(); f.install(t); f.useTwoLines();
  let result = await service.context(selection, f.actors.leader);
  assert.equal(result.progress.series[0].production.status, 'SIN_CAPTURA');
  assert.equal(result.progress.series[0].metrics.progressPct, null);
  await capture(f, { '1:11': '0' });
  result = await service.context(selection, f.actors.leader);
  assert.equal(result.progress.series[0].production.status, 'CON_RETRASO');
  assert.equal(result.progress.series[0].reported, 1);
  assert.equal(result.progress.series[0].metrics.progressPct, null);
  assert.equal(result.progress.operations[0].series[0].metrics.progressPct, '0');
  assert.equal(result.progress.operations[1].series[0].production.status, 'SIN_CAPTURA');
  f.setTime('2026-12-09T17:10:00.000Z');
  result = await service.context(selection, f.actors.leader);
  assert.equal(result.progress.series[1].production.status, 'SIN_CAPTURA');
  assert.equal(result.progress.series[1].metrics.progressPct, null);
});

test('Una operación con reporte actual puede evaluarse aunque falte un bihorario anterior', async t => {
  const f = fixture(); f.install(t); f.useTwoLines();
  f.setTime('2026-12-09T17:00:00.000Z'); await capture(f, { '1:11': '100', '1:12': '400' }, 2);
  const report = (await service.context(selection, f.actors.leader)).progress;
  assert.equal(report.series[1].metrics.produced, null);
  assert.equal(report.series[1].production.status, 'CON_RETRASO');
  assert.equal(report.operations[0].series[1].production.status, 'CON_RETRASO');
  assert.equal(report.operations[1].series[1].production.status, 'EN_META');
});

test('La meta respeta la comida de cada módulo y la jornada neta de 675 minutos', async t => {
  const f = fixture(); f.install(t); f.useTwoLines();
  f.snapshot.operations.find(row => row.id === '12').areaId = '2';
  f.state.calendars.get('1:2026-12-10').config.meals[0].time = '12:00';
  f.setTime('2026-12-10T19:00:00.000Z');
  async function save(moduleId, actor, styleOperationId, quantity, final = false) {
    const input = { ...selection, date: '2026-12-10', moduleId };
    const data = await service.context(input, actor), period = data.periods.find(row => final ? row.final : row.number === 3);
    return service.save({ ...input, periodId: period.id, revision: data.revision, operations: [{ orderId: '1', styleOperationId, quantity, version: null }] }, actor);
  }
  await save('1', f.actors.leader, '11', '500'); await save('2', f.actors.other, '12', '500');
  let data = await service.overview({ dayId: '1', lineId: '1' }, f.actors.office);
  assert.ok(data.modules[0].series[2].metrics.expectedAccumulated.startsWith('48.888888'));
  assert.ok(data.modules[1].series[2].metrics.expectedAccumulated.startsWith('53.333333'));
  assert.equal(data.modules[0].series[2].production.status, 'EN_META');
  assert.equal(data.modules[1].series[2].production.status, 'CON_RETRASO');
  f.setTime('2026-12-11T01:00:00.000Z');
  await save('1', f.actors.leader, '11', '1000', true); await save('2', f.actors.other, '12', '1000', true);
  data = await service.overview({ dayId: '1', lineId: '1' }, f.actors.office);
  for (const module of data.modules) {
    assert.equal(module.series.at(-1).metrics.expectedProgressPct, '100');
    assert.equal(module.series.at(-1).production.status, 'META_CUMPLIDA');
  }
});

test('Los límites se comparan sin redondear y las líneas conservan su producción independiente', async t => {
  const f = fixture(); f.install(t); f.useTwoLines();
  f.snapshot.orders[0].quantity = '680';
  await capture(f, { '1:11': '119', '1:12': '120' });
  const data = await service.context(selection, f.actors.leader);
  assert.equal(data.progress.operations[0].series[0].metrics.expectedAccumulated, '120');
  assert.equal(data.progress.operations[0].series[0].production.status, 'CON_RETRASO');
  assert.equal(data.progress.operations[1].series[0].production.status, 'EN_META');
  const other = await service.context({ ...selection, lineId: '2' }, f.actors.leader);
  assert.equal(other.progress.series[0].production.status, 'SIN_CAPTURA');
  assert.ok(other.progress.operations.every(row => row.orderId === '2'));
});

test('Un horario sin publicar no genera metas ni retrasos supuestos y un módulo vacío conserva su estado', async t => {
  const f = fixture(); f.install(t); f.useTwoLines(); f.state.calendars.clear();
  f.setTime('2026-12-10T15:10:00.000Z');
  const data = await service.context({ ...selection, date: '2026-12-10' }, f.actors.leader);
  assert.equal(data.scheduleReady, false);
  assert.equal(data.progress.series[0].production.status, 'SIN_REFERENCIA');
  assert.equal(data.progress.series[0].metrics.expectedAccumulated, null);
  const overview = await service.overview({ dayId: '1', lineId: '1' }, f.actors.office);
  assert.equal(overview.modules[0].series[0].production.status, 'SIN_REFERENCIA');
  assert.equal(overview.modules[1].series[0].production.status, 'SIN_OPERACIONES');
});
