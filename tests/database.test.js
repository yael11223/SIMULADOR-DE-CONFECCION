const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../src/config/database.js'), 'utf8');
function isolated(extra = {}, connect = async () => {}) {
  const state = { created: 0, closed: 0 };
  const fake = { ConnectionPool: class { constructor(config) { state.created++; this.config = config; } on() {} async connect() { await connect(); } async close() { state.closed++; } } };
  const context = { module: { exports: {} }, process: { env: { DB_SERVER: 'local-solo-prueba', DB_DATABASE: 'MEMORIA', DB_AUTHENTICATION: 'sql', DB_USER: 'solo-prueba', DB_PASSWORD: 'valor-ficticio-de-prueba', ...extra } }, console: { error() {} }, require: () => fake };
  vm.runInNewContext(source, context);
  return { api: context.module.exports, state };
}
test('El pool se comparte entre solicitudes simultáneas y se cierra una sola vez', async () => {
  const { api, state } = isolated();
  const pools = await Promise.all(Array.from({ length: 8 }, () => api.getPool()));
  assert.equal(state.created, 1); assert.ok(pools.every(pool => pool === pools[0]));
  await Promise.all([api.closePool(), api.closePool()]); assert.equal(state.closed, 1);
});
test('Un fallo de conexión cierra el intento y permite reintentar sin exponer secretos', async () => {
  let fail = true; const { api, state } = isolated({}, async () => { if (fail) throw Error('Detalle privado que no debe salir'); });
  await assert.rejects(api.getPool(), error => error.message === 'No fue posible conectar con SQL Server.');
  fail = false; await api.getPool(); assert.equal(state.created, 2); assert.equal(state.closed, 1); await api.closePool();
});
test('El cierre espera una conexión pendiente y bloquea conexiones nuevas durante el cierre', async () => {
  let resume; const { api } = isolated({}, () => new Promise(resolve => { resume = resolve; }));
  const connecting = api.getPool(), closing = api.closePool();
  await assert.rejects(api.getPool(), /cerrando/); resume(); await connecting; await closing;
});
test('SQL y Windows validan variables sin inventar credenciales', () => {
  assert.throws(() => isolated({ DB_USER: '', DB_PASSWORD: '' }).api.configuration(), /credenciales/);
  const windows = isolated({ DB_AUTHENTICATION: 'windows', DB_USER: '', DB_PASSWORD: '', DB_SERVER: 'lpc:(local)\\PRUEBA' }).api.configuration();
  assert.ok(windows.connectionString.includes('Trusted_Connection=Yes')); assert.equal(windows.user, undefined);
  assert.throws(() => isolated({ DB_PORT: 'abc' }).api.configuration(), /DB_PORT/);
  assert.throws(() => isolated({ DB_AUTHENTICATION: 'otra' }).api.configuration(), /DB_AUTHENTICATION/);
});
test('Producción exige cifrado y validación de certificados', () => {
  for (const settings of [{ DB_ENCRYPT: 'false' }, { DB_TRUST_SERVER_CERTIFICATE: 'true' }]) assert.throws(() => isolated({ NODE_ENV: 'production', ...settings }).api.configuration(), /Producción/);
  const valid = isolated({ NODE_ENV: 'production' }).api.configuration(); assert.equal(valid.options.encrypt, true); assert.equal(valid.options.trustServerCertificate, false);
});
