const { fixture } = require('./external-preparations.fixture.cjs');
function lineFixture(t) {
  const f = fixture(t);
  f.snapshot.operations.push({ ...f.snapshot.operations.find(row => row.id === '12'), id: '13', operationId: '3', code: 'EXT-3', name: 'Preparación externa adicional', sequence: 3 });
  f.snapshot.skills.push({ workerId: '1', operationId: '3', efficiency: '85', natural: true, active: true });
  f.records.operaciones.push({ OperacionId: 3, AreaId: 9, Activo: true });
  f.records.habilidades.push({ OperarioId: 1, OperacionId: 3, EficienciaActual: '85', EsNatural: true, Activa: true });
  f.records['operaciones-linea'].push(...[2, 3].map(OperacionId => ({ ModuloId: 1, OperacionId, OperarioId: 1, Activa: true })));
  return f;
}
module.exports = { lineFixture };
