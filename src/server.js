require('dotenv').config({ quiet: true });

const app = require('./app');
const { closePool } = require('./config/database');
const {wildcardHost,lanAddresses}=require('./utils/network');

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST?.trim() || '127.0.0.1';
let stopProgress = async () => {};

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT debe ser un entero entre 1 y 65535.');
}

const server = app.listen(port, host, () => {
  stopProgress = require('./services/progress-scheduler').start();
  const local=wildcardHost(host)?'localhost':host.includes(':')?'['+host+']':host;
  console.log(`SACOP: http://${local}:${port}/`);
  if(wildcardHost(host))for(const entry of lanAddresses())console.log(`Red local (${entry.name}): http://${entry.address}:${port}/`);
});

server.on('error', error => {
  console.error(error.code === 'EADDRINUSE'
    ? `El puerto ${port} está ocupado. Configura otro PORT en .env.`
    : 'No fue posible iniciar el servidor de SACOP.');
  process.exitCode = 1;
});

let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  server.close(async error => {
    try { await stopProgress(); await closePool(); process.exitCode = error ? 1 : 0; }
    catch { console.error('No fue posible cerrar la conexión de SQL Server.'); process.exitCode = 1; }
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
