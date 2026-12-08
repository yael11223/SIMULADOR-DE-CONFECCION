let poolPromise = null;
let closing = null;
const flag = (name, fallback) => {
  const value = (process.env[name] ?? String(fallback)).trim().toLowerCase();
  if (!['true', 'false'].includes(value)) throw new Error('Configuración booleana no válida: ' + name);
  return value === 'true';
};
function authentication() {
  const mode = (process.env.DB_AUTHENTICATION || 'sql').trim().toLowerCase();
  if (!['sql', 'windows'].includes(mode)) throw new Error('DB_AUTHENTICATION debe ser sql o windows.');
  return mode;
}
const getSql = () => authentication() === 'windows' ? require('mssql/msnodesqlv8') : require('mssql');
const odbc = value => '{' + String(value).replace(/}/g, '}}') + '}';
function configuration(databaseName = process.env.DB_DATABASE) {
  const mode = authentication();
  if (!process.env.DB_SERVER?.trim() || !databaseName?.trim()) throw new Error('Configura DB_SERVER y DB_DATABASE.');
  if (mode === 'sql' && (!process.env.DB_USER?.trim() || !process.env.DB_PASSWORD)) throw new Error('Configura las credenciales de SQL Server.');
  const port = Number(process.env.DB_PORT || 1433);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('DB_PORT no es válido.');
  const encrypt = flag('DB_ENCRYPT', true), trustServerCertificate = flag('DB_TRUST_SERVER_CERTIFICATE', false);
  if (process.env.NODE_ENV?.trim().toLowerCase() === 'production' && (!encrypt || trustServerCertificate)) throw new Error('Producción requiere cifrado y validación de certificados.');
  const config = { server: process.env.DB_SERVER.trim(), port, database: databaseName.trim(), connectionTimeout: 10000, requestTimeout: 15000, pool: { min: 0, max: 10, idleTimeoutMillis: 30000 }, options: { encrypt, trustServerCertificate } };
  if (mode === 'windows') {
    const server = /\\|^lpc:|^np:/i.test(config.server) ? config.server : config.server + ',' + port;
    config.connectionString = 'Driver=' + odbc(process.env.DB_ODBC_DRIVER || 'ODBC Driver 18 for SQL Server') + ';Server=' + odbc(server) + ';Database=' + odbc(config.database) + ';Trusted_Connection=Yes;Encrypt=' + (encrypt ? 'Yes' : 'No') + ';TrustServerCertificate=' + (trustServerCertificate ? 'Yes' : 'No') + ';';
    config.options.trustedConnection = true;
  } else { config.user = process.env.DB_USER.trim(); config.password = process.env.DB_PASSWORD; }
  return config;
}
async function createPool(databaseName) {
  const pool = new (getSql().ConnectionPool)(configuration(databaseName));
  pool.on('error', () => console.error('SACOP: error en la conexión SQL Server.'));
  try { await pool.connect(); return pool; }
  catch { try { await pool.close(); } catch {} throw new Error('No fue posible conectar con SQL Server.'); }
}
function getPool() {
  if (closing) return Promise.reject(new Error('La conexión se está cerrando.'));
  if (!poolPromise) poolPromise = createPool().catch(error => { poolPromise = null; throw error; });
  return poolPromise;
}
function closePool() {
  if (closing) return closing;
  if (!poolPromise) return Promise.resolve();
  closing = (async () => { let pool; try { pool = await poolPromise; } catch { return; } await pool.close(); })().finally(() => { poolPromise = null; closing = null; });
  return closing;
}
module.exports = { authentication, getSql, configuration, createPool, getPool, closePool };
