require('dotenv').config({ quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const database = require('../src/config/database');

async function migrate() {
  if (process.env.DB_DATABASE?.trim() !== 'SACOP') throw new Error('La migración requiere DB_DATABASE=SACOP.');
  const pool = await database.createPool('master');
  try {
    for (const file of ['001-production-analysis.sql','002-daily-orders.sql','003-admin-interface.sql','004-two-production-modules.sql','005-production-terminology.sql','006-worker-lines.sql','007-line-operation-workers.sql','008-user-access.sql','009-production-progress.sql','010-progress-lines.sql','011-user-removal.sql','012-shifts-and-order-closing.sql','013-leader-line-scope.sql','014-last-modification-and-procedure-docs.sql','015-external-preparations.sql','016-access-notifications.sql','017-order-queue.sql','018-style-brand.sql','019-operation-sam-confirmation.sql','020-late-capture-authorization.sql','021-order-po-number.sql']) {
      const sql = fs.readFileSync(path.join(__dirname, 'sql',file), 'utf8');
      for (const batch of sql.split(/^\s*GO\s*$/gmi).filter(part => part.trim())) await pool.request().batch(batch);
    }
    console.log('SACOP: esquema de análisis preparado. Los datos existentes se conservaron.');
  } finally { await pool.close(); }
}
if (require.main === module) migrate().catch(() => { console.error('No se pudo preparar SACOP. Revisa la conexión, permisos y compatibilidad de las tablas existentes.'); process.exitCode = 1; });
module.exports = { migrate };
