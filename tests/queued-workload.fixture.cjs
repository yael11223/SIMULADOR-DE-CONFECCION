const { fixture } = require('./external-preparations.fixture.cjs');
function queueFixture(t) {
  const f = fixture(t), order = { id: '3', styleId: '1', quantity: '300', moduleIds: ['1'], active: false, waiting: true, closed: false, sequence: '3' };
  f.snapshot.orders.push(order);
  for(const row of f.snapshot.orders)row.poNumber='TEST-'+row.id.padStart(4,'0');
  Object.assign(f.snapshot.workers[1], { employeeNumber: '00014637', fullName: 'María Fernanda Navarrete' });
  Object.assign(f.records.operarios[1], { NumeroEmpleado: '00014637', Nombre: 'María Fernanda', ApellidoPaterno: 'Navarrete' });
  f.snapshot.skills.push({ workerId: '2', operationId: '1', efficiency: '80', natural: false, active: true });
  f.records.habilidades.push({ OperarioId: 2, OperacionId: 1, EficienciaActual: '80', EsNatural: false, Activa: true });
  f.snapshot.routes.push({ id: 'prepared-3', orderId: '3', styleOperationId: '11', operationId: '1', moduleId: '1', active: true });
  f.snapshot.assignments.push({ routeId: 'prepared-3', workerId: '1', units: '300', assignedMinutes: null, active: true });
  return { ...f, order };
}
const draft = (workerId = '2') => ({ orderId: '3', styleOperationId: '11', moduleId: '1', workers: [{ workerId, units: '300', active: true }] });
module.exports = { queueFixture, draft };
