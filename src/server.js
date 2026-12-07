require('dotenv').config({ quiet: true });

const app = require('./app');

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

function shutdown() {
  server.close(() => { process.exitCode = 0; });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
