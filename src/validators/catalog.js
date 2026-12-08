const { failure, object, integer, decimal } = require('./input');
function values(definition, payload, partial = false) {
  const fields = definition.fields.filter(field => !field.readOnly);
  object(payload, fields.map(field => field.name));
  const result = {};
  for (const field of fields) {
    if (partial && !Object.hasOwn(payload, field.name)) continue;
    let value = payload[field.name] ?? field.defaultValue;
    if (field.nullable && (value == null || value === '')) { result[field.name] = null; continue; }
    if (field.type === 'boolean') { if (typeof value !== 'boolean') throw failure('Revisa ' + field.label + '.'); }
    else if (field.type === 'int' || field.type === 'ref') value = Number(integer(value, field.label));
    else if (field.type === 'decimal') value = decimal(value, field.label, field);
    else if (typeof value !== 'string' || !(value = value.trim()) || value.length > field.max) throw failure('Revisa ' + field.label + ' (máximo ' + field.max + ' caracteres).');
    result[field.name] = value;
  }
  if (!Object.keys(result).length) throw failure('No hay cambios para guardar.');
  return result;
}
function key(definition, payload) {
  object(payload, definition.keys);
  return Object.fromEntries(definition.keys.map(name => [name, Number(integer(payload[name]))]));
}
module.exports = { values, key };
