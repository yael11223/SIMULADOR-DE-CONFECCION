const { fixture } = require('./external-preparations.fixture.cjs');
const catalogs = require('../src/config/catalogs');
const catalogRepository = require('../src/repositories/catalog.repository');
const adminRepository = require('../src/repositories/admin.repository');
function samFixture(t) {
  const f = fixture(t);
  for (const schema of catalogs.metadata()) f.records[schema.key] ||= [];
  for (const operation of f.records.operaciones) Object.assign(operation, {
    Codigo: 'OP-'+operation.OperacionId, Nombre: 'Operación '+operation.OperacionId, Descripcion: null,
    SAMPorPieza: '0.5', SAMPorConfirmar: false, ModuloId: null
  });
  t.mock.method(adminRepository, 'transaction', action => action({ memory: true }));
  t.mock.method(catalogRepository, 'list', async entity => structuredClone(f.records[entity] || []));
  t.mock.method(catalogRepository, 'save', async (entity, values, key) => {
    const schema = catalogs.definition(entity);
    if (key) { const row = f.records[entity].find(row => schema.keys.every(field => String(row[field]) === String(key[field]))); if (!row) return false; Object.assign(row, values); }
    else f.records[entity].push({ ...values });
    return true;
  });
  const previous = id => ({ operation: structuredClone(f.records.operaciones.find(row => row.OperacionId === id)), skills: structuredClone(f.records.habilidades.filter(row => row.OperacionId === id)) });
  return { ...f, previous };
}
module.exports = { samFixture };
