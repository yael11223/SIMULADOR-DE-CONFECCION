const { scrypt, randomBytes, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const derive = promisify(scrypt);
const parameters = { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const dummy = 'scrypt$131072$8$1$' + '0'.repeat(32) + '$' + '0'.repeat(128);
let running = 0;

async function digest(password, salt) {
  if (running >= 2) throw Object.assign(new Error('El acceso está ocupado. Intenta nuevamente en unos segundos.'), { status: 429 });
  running++;
  try { return await derive(password, salt, 64, parameters); }
  finally { running--; }
}
async function hash(password) {
  const salt = randomBytes(16).toString('hex');
  return 'scrypt$131072$8$1$' + salt + '$' + (await digest(password, salt)).toString('hex');
}
async function verify(password, encoded = dummy) {
  const match = /^scrypt\$131072\$8\$1\$([a-f0-9]{32})\$([a-f0-9]{128})$/.exec(encoded || dummy);
  if (!match) throw new Error('Formato de contraseña no disponible.');
  return timingSafeEqual(await digest(password, match[1]), Buffer.from(match[2], 'hex'));
}
module.exports = { hash, verify };
