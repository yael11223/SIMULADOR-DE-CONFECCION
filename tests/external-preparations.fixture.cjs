const progress = require('../src/repositories/progress.repository');
const daily = require('../src/repositories/daily.repository');
const external = require('../src/repositories/external-preparations.repository');
const shift = require('../src/repositories/shift.repository');
const admin = require('../src/services/admin.service');
const clock = require('../src/utils/production-clock');
function fixture(t) {
  const actors = { admin: { id: '101', name: 'Administración de prueba', role: 'admin' }, engineer: { id: '102', name: 'Ingeniería de prueba', role: 'ingenieria' }, office: { id: '103', name: 'Coordinación de prueba', role: 'administrativos' }, leader: { id: '104', name: 'Líder uno', role: 'lideres-linea' }, other: { id: '105', name: 'Líder dos', role: 'lideres-linea' }, extra: { id: '106', name: 'Líder externo', role: 'lideres-linea' } };
  const snapshot = { day: { id: '1', name: 'Jornada de prueba', date: '2026-12-10', minutes: '675', active: true },
    areas: [{ id: '1', name: 'Ensamble', active: true, external: false }, { id: '9', name: 'Preparaciones externas', active: true, external: true }],
    modules: [{ id: '1', name: 'Línea 1', areaId: null, active: true }, { id: '2', name: 'Línea 2', areaId: null, active: true }],
    styles: [{ id: '1', code: 'A', name: 'Estilo A', active: true }, { id: '2', code: 'B', name: 'Estilo B', active: true }],
    orders: [{ id: '1', styleId: '1', quantity: '100', moduleIds: ['1'], active: true }, { id: '2', styleId: '2', quantity: '200', moduleIds: ['2'], active: true }],
    workers: [{ id: '1', employeeNumber: 'PR-1', fullName: 'Operaria natural', moduleId: null, active: true }, { id: '2', employeeNumber: 'PR-2', fullName: 'Operario adicional', moduleId: null, active: true }, { id: '3', employeeNumber: 'PR-3', fullName: 'Sin habilidad', moduleId: null, active: true }],
    availability: ['1', '2', '3'].map(workerId => ({ workerId, minutes: '675', absent: false })),
    skills: [{ workerId: '1', operationId: '1', efficiency: '100', natural: true, active: true }, { workerId: '1', operationId: '2', efficiency: '80', natural: true, active: true }, { workerId: '2', operationId: '2', efficiency: '90', natural: false, active: true }],
    operations: [], routes: [], assignments: [], budgets: [], authorizations: [] };
  for (const order of snapshot.orders) for (const index of [1, 2]) {
    const id = order.id + index;
    snapshot.operations.push({ id, styleId: order.styleId, operationId: String(index), code: 'OP-' + index, name: index === 1 ? 'Operación regular' : 'Preparación externa de prueba', sequence: index, repeats: 1, sam: '0.5', areaId: index === 1 ? '1' : '9', active: true });
    if (index === 1) { snapshot.routes.push({ id, orderId: order.id, styleOperationId: id, operationId: '1', moduleId: order.moduleIds[0], active: true }); snapshot.assignments.push({ routeId: id, workerId: '1', units: order.quantity, assignedMinutes: null, active: true }); }
  }
  const records = { areas: snapshot.areas.map(row => ({ AreaId: Number(row.id), Nombre: row.name, Activo: true, EsPreparacionExterna: row.external })), modulos: snapshot.modules.map(row => ({ ModuloId: Number(row.id), Nombre: row.name, AreaId: null, Activo: true })), operaciones: [{ OperacionId: 1, AreaId: 1, Activo: true }, { OperacionId: 2, AreaId: 9, Activo: true }], operarios: snapshot.workers.map(worker => ({ OperarioId: Number(worker.id), NumeroEmpleado: worker.employeeNumber, Nombre: worker.fullName, Activo: true })), habilidades: snapshot.skills.map(row => ({ OperarioId: Number(row.workerId), OperacionId: Number(row.operationId), EficienciaActual: row.efficiency, EsNatural: row.natural, Activa: true })), 'operarios-lineas': snapshot.workers.flatMap(worker => [1, 2].map(ModuloId => ({ OperarioId: Number(worker.id), ModuloId, Activa: true }))), 'operaciones-linea': [] };
  const state = { responsibilities: [], captures: [], periods: [], alerts: [],
    mappings: [{ userId: '104', name: actors.leader.name, moduleId: '1', lineId: '1', assignedAt: '2026-12-09T12:00:00.000Z' }, { userId: '105', name: actors.other.name, moduleId: '1', lineId: '2', assignedAt: '2026-12-09T12:00:00.000Z' }],
    calendar: { version: 1, config: { breakTime: '17:30', meals: [{ moduleId: '1', time: '13:00' }, { moduleId: '9', time: '14:00' }], cuts: ['09:00', '11:00', '13:00', '15:00', '17:00', '19:00'] } } };
  let time = new Date('2026-12-10T15:03:00.000Z'), tail = Promise.resolve();
  const transaction = (_id, action) => { const next = tail.then(async () => { const before = structuredClone({ snapshot, state }); try { return await action({ memory: true }); } catch (error) { Object.assign(snapshot, before.snapshot); Object.assign(state, before.state); throw error; } }); tail = next.catch(() => {}); return next; };
  t.mock.method(progress, 'transaction', transaction); t.mock.method(daily, 'transaction', transaction);
  t.mock.method(daily, 'snapshot', async id => id === '1' ? structuredClone(snapshot) : null);
  t.mock.method(daily, 'lockOrderRegistration', async () => {});
  t.mock.method(daily, 'activeLineOrders', async () => snapshot.orders.filter(order => order.active).flatMap(order => order.moduleIds.map(moduleId => ({ orderId: order.id, dayId: snapshot.day.id, moduleId, lineName: snapshot.modules.find(line => line.id === moduleId)?.name }))));
  t.mock.method(admin, 'data', async () => structuredClone(records));
  t.mock.method(daily, 'saveAnalysis', async () => { throw Error('Asignar responsables no debe guardar un análisis.'); });
  t.mock.method(progress, 'days', async () => snapshot.day.active && snapshot.orders.some(row => row.active) ? [snapshot.day] : []);
  t.mock.method(progress, 'modules', async () => structuredClone(snapshot.areas));
  t.mock.method(progress, 'lines', async () => structuredClone(snapshot.modules));
  t.mock.method(progress, 'leaders', async () => structuredClone(state.mappings));
  t.mock.method(external, 'leaders', async () => Object.values(actors).filter(actor => actor.role === 'lideres-linea' && actor.active !== false).map(actor => ({ userId: actor.id, name: actor.name })));
  t.mock.method(external, 'responsibilities', async dayId => dayId && dayId !== '1' ? [] : state.responsibilities.filter(row => snapshot.day.active && snapshot.orders.some(order => order.active && order.id === row.orderId && order.moduleIds.includes(row.lineId)) && snapshot.operations.some(step => step.id === row.styleOperationId && step.active && step.areaId === '9' && snapshot.styles.some(style => style.id === step.styleId && style.active)) && snapshot.areas.find(area => area.id === '9').active && snapshot.routes.some(route => route.active && route.orderId === row.orderId && route.styleOperationId === row.styleOperationId && route.moduleId === row.lineId)).map(row => ({ ...row, dayId: '1', moduleId: '9', leaderName: Object.values(actors).find(actor => actor.id === row.leaderId && actor.active !== false)?.name || null })));
  t.mock.method(external, 'save', async (_scope, value) => { const previous = state.responsibilities.find(row => row.orderId === value.orderId && row.styleOperationId === value.styleOperationId && row.lineId === value.lineId); const next = { ...value, assignedAt: previous?.leaderId === value.leaderId ? previous.assignedAt : time.toISOString() }; if (previous) Object.assign(previous, next); else state.responsibilities.push(next); });
  t.mock.method(daily, 'saveAssignments', async (_scope, orderId, rows) => { for (const row of rows) { let route = row.newRoute ? null : snapshot.routes.find(value => value.id === row.routeId); if (!route) { snapshot.routes.filter(value => value.orderId === orderId && value.styleOperationId === row.styleOperationId).forEach(value => { value.active = false; }); route = { id: 'route-' + orderId + '-' + row.styleOperationId + '-' + snapshot.routes.length, orderId, styleOperationId: row.styleOperationId, operationId: row.operationId, moduleId: row.moduleId, active: true }; snapshot.routes.push(route); } for (const person of row.workers) { const previous = snapshot.assignments.find(value => value.routeId === route.id && value.workerId === person.workerId); if (previous) Object.assign(previous, person); else if (person.active) snapshot.assignments.push({ routeId: route.id, ...person }); } } });
  t.mock.method(shift, 'calendar', async () => structuredClone(state.calendar));
  t.mock.method(shift, 'calendarUsage', async (_dayId, date) => ({ periods: state.periods.filter(row => row.date === date).map(row => ({ ...row, captures: state.captures.filter(value => value.periodId === row.id).length, alerts: state.alerts.filter(value => value.periodId === row.id).length })), reports: state.reports?.length || 0 }));
  t.mock.method(progress, 'periods', async (_dayId, date) => structuredClone(state.periods.filter(row => row.date === date)));
  t.mock.method(progress, 'createPeriods', async (_scope, _dayId, date, rows) => { for (const row of rows) state.periods.push({ ...row, id: String(state.periods.length + 1), date }); });
  t.mock.method(progress, 'captures', async () => structuredClone(state.captures));
  t.mock.method(progress, 'saveCapture', async (_scope, periodId, value, userId) => { const record = { ...value, periodId, periodNumber: state.periods.find(row => row.id === periodId).number, version: String(Number(value.version || 0) + 1), userId, capturedBy: Object.values(actors).find(actor => actor.id === userId).name, workersJSON: JSON.stringify(value.workers), updatedAt: time.toISOString() }; const old = state.captures.find(row => row.periodId === periodId && row.orderId === value.orderId && row.styleOperationId === value.styleOperationId && row.lineId === value.lineId); if (old) Object.assign(old, record); else state.captures.push(record); });
  t.mock.method(progress, 'lockDay', async () => {});
  t.mock.method(progress, 'findAlert', async (_scope, date, userId, opensAt) => state.alerts.find(row => row.date === date && row.userId === userId && row.opensAt === opensAt));
  t.mock.method(progress, 'alertCount', async (_scope, date, userId) => state.alerts.filter(row => row.date === date && row.userId === userId).length);
  t.mock.method(progress, 'insertAlert', async (_scope, value) => { state.alerts.push(structuredClone(value)); });
  t.mock.method(clock, 'now', () => new Date(time));
  function assign(orderId = '1', leaderId = '104', at = '2026-12-09T12:00:00.000Z') {
    const step = snapshot.operations.find(row => row.styleId === snapshot.orders.find(order => order.id === orderId).styleId && row.areaId === '9'), lineId = snapshot.orders.find(order => order.id === orderId).moduleIds[0];
    if (!snapshot.routes.some(row => row.active && row.orderId === orderId && row.styleOperationId === step.id)) snapshot.routes.push({ id: 'external-' + orderId, orderId, styleOperationId: step.id, operationId: '2', moduleId: lineId, active: true });
    state.responsibilities.push({ orderId, styleOperationId: step.id, lineId, leaderId, assignedAt: at });
  }
  return { actors, snapshot, records, state, assign, setTime(value) { time = new Date(value); } };
}
module.exports = { fixture };
