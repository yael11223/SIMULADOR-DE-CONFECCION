const database = require('../config/database');
const { definition } = require('../config/catalogs');
const select = catalog => catalog.fields.map(field => field.type === 'decimal' ? 'CONVERT(varchar(80),[' + field.name + ']) AS [' + field.name + ']' : '[' + field.name + ']').join(',');
const expression = field => field.type === 'decimal' ? 'CONVERT(decimal(' + (field.name === 'SAMPorPieza' ? '18,8' : '12,6') + '),@v_' + field.name + ')' : '@v_' + field.name;
function parameter(request, field, value, prefix = 'v_') {
  const sql = database.getSql();
  const type = ['id', 'int', 'ref'].includes(field.type) ? sql.Int : field.type === 'boolean' ? sql.Bit : sql.NVarChar(field.type === 'decimal' ? 80 : field.max);
  return request.input(prefix + field.name, type, value);
}
async function list(name, scope = null) {
  const catalog = definition(name), request = scope ? new (database.getSql().Request)(scope) : (await database.getPool()).request();
  return (await request.query('SELECT ' + select(catalog) + ' FROM dbo.[' + catalog.table + '] ORDER BY ' + catalog.keys.map(key => '[' + key + ']').join(',') + ';')).recordset;
}
async function save(name, values, key = null, scope = null) {
  const catalog = definition(name), request = scope ? new (database.getSql().Request)(scope) : (await database.getPool()).request();
  const fields = catalog.fields.filter(field => Object.hasOwn(values, field.name) && !field.readOnly && (!key || !catalog.keys.includes(field.name)));
  for (const field of fields) parameter(request, field, values[field.name]);
  let query;
  if (key) {
    for (const name of catalog.keys) parameter(request, catalog.fields.find(field => field.name === name), key[name], 'key_');
    const where = catalog.keys.map(name => '[' + name + ']=@key_' + name).join(' AND ');
    query = 'UPDATE dbo.[' + catalog.table + '] SET ' + fields.map(field => '[' + field.name + ']=' + expression(field)).join(',') + ' WHERE ' + where + '; SELECT @@ROWCOUNT AS Changed;';
  } else query = 'INSERT INTO dbo.[' + catalog.table + '] (' + fields.map(field => '[' + field.name + ']').join(',') + ') VALUES (' + fields.map(expression).join(',') + '); SELECT 1 AS Changed;';
  if (!fields.length) return false;
  return Number((await request.query(query)).recordset[0].Changed) > 0;
}
module.exports = { list, save };
