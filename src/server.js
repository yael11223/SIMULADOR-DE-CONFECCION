require('dotenv').config({ quiet: true });

const app = require('./app');
const { closePool } = require('./config/database');

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT debe ser un entero entre 1 y 65535.');
}

const server = app.listen(port, host, () => {
  console.log(`SACOP escuchando en http://${host}:${port}/api/health`);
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
    try { await closePool(); process.exitCode = error ? 1 : 0; }
    catch { console.error('No fue posible cerrar la conexión de SQL Server.'); process.exitCode = 1; }
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
