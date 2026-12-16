const { R } = require('../utils/fraction');
const failure = message => Object.assign(new Error(message), { status: 422 });
function object(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !allowed.includes(key))) throw failure('El formulario contiene campos no válidos.');
}
function integer(value, label = 'Identificador', { zero = false, max = 2147483647n } = {}) {
  if (!['string', 'number', 'bigint'].includes(typeof value)) throw failure(label + ' debe ser un entero válido.');
  const text = String(value ?? '');
  if (!/^\d{1,19}$/.test(text) || BigInt(text) < (zero ? 0n : 1n) || BigInt(text) > max) throw failure(label + ' debe ser un entero válido.');
  return String(BigInt(text));
}
function decimal(value, label, { nullable = false, zero = false, scale = 8, max = '9999999999.99999999' } = {}) {
  if (nullable && (value == null || value === '')) return null;
  if (!['string', 'number'].includes(typeof value)) throw failure(label + ' debe ser un decimal válido.');
  const text = String(value ?? '');
  if (!new RegExp('^\\d{1,10}(?:\\.\\d{1,' + scale + '})?$').test(text)) throw failure(label + ' debe ser un decimal de hasta ' + scale + ' posiciones.');
  const number = R(text);
  if (number.compare(0) < (zero ? 0 : 1) || number.compare(max) > 0) throw failure(label + ' está fuera de rango.');
  return number.decimal();
}
function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '0001-01-01' || !Number.isFinite(Date.parse(value + 'T00:00:00Z')) || new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) !== value) throw failure('La fecha de producción no es válida.');
  return value;
}
module.exports = { failure, object, integer, decimal, date };
