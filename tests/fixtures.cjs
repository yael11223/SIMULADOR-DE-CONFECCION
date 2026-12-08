const { analysisInput } = require('../src/validators/input');
function fixture({ shared = false, count = 2 } = {}) {
  const snapshot = {
    style: { id: '1', code: 'SOLO-PRUEBA', name: 'Estilo de prueba en memoria', active: true },
    operations: Array.from({ length: count }, (_, i) => ({ id: String(i + 1), operationId: String(i + 1), code: 'OP-' + (i + 1), name: 'Operación de prueba ' + (i + 1), sequence: i + 1, repeats: 1, sam: i ? '0.2380' : '0.2508', active: true, moduleId: '1', moduleName: 'Módulo de prueba', moduleActive: true })),
    workers: [1, 2].map(id => ({ id: String(id), employeeNumber: '000' + id, fullName: 'Persona de prueba ' + id, moduleId: '1', moduleName: 'Módulo de prueba', active: true })),
    skills: Array.from({ length: count }, (_, i) => ({ workerId: '1', operationId: String(i + 1), efficiency: '80', natural: true, active: true })),
  };
  if (shared) snapshot.skills.push({ workerId: '2', operationId: '1', efficiency: '80', natural: true, active: true });
  const request = analysisInput({ styleId: '1', moduleId: null, quantity: '1000', minutes: '680', productionDate: '2026-12-07', allocations: [] });
  return { snapshot, request };
}
module.exports = { fixture };
