const { definition, metadata } = require('../config/catalogs');
const repository = require('../repositories/catalog.repository');
const validator = require('../validators/catalog');
const { object, failure } = require('../validators/input');
function catalog(name) { const value = definition(name); if (!value) throw Object.assign(new Error('Catálogo no encontrado.'), { status: 404 }); return value; }
async function save(name, payload, update = false) {
  const schema = catalog(name);
  object(payload, update ? ['values', 'key'] : ['values']);
  const key = update ? validator.key(schema, payload.key) : null;
  const values = validator.values(schema, payload.values, update);
  await require('./admin.service').validateSingle(name, values, key);
  if (key && schema.keys.some(name => Object.hasOwn(values, name) && values[name] !== key[name])) throw failure('Las claves del registro no se pueden cambiar.');
  const saved = await repository.save(name, values, key);
  if (!saved) throw Object.assign(new Error('El registro no existe o no contiene cambios editables.'), { status: 404 });
  return { saved: true };
}
module.exports = { metadata, list: name => { catalog(name); return repository.list(name); }, save };
