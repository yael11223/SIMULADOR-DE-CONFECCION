const { timingSafeEqual, createHash } = require('node:crypto');
const service = require('../services/auth.service');

function cookie(req) {
  const values = String(req.headers.cookie || '').split(';').map(part => part.trim()).filter(part => part.startsWith('sacop_session='));
  return values.length === 1 ? values[0].slice('sacop_session='.length) : null;
}
async function requireSession(req, res, next) {
  res.set('Cache-Control', 'no-store');
  try {
    req.auth = await service.session(cookie(req));
    if (!req.auth) return res.status(401).json({ message: 'Inicia sesión para continuar.' });
    next();
  } catch (error) { next(error); }
}
async function requirePageSession(req, res, next) {
  res.set('Cache-Control', 'no-store');
  try {
    req.auth = await service.session(cookie(req));
    if (!req.auth) return res.redirect('/login.html');
    next();
  } catch (error) { next(error); }
}
function requireAdmin(req, res, next) {
  if (req.auth?.user.role !== 'admin') return res.status(403).json({ message: 'Esta función está disponible únicamente para el administrador.' });
  next();
}
function requireOrderCreator(req, res, next) {
  if (!['admin', 'administrativos'].includes(req.auth?.user.role)) return res.status(403).json({ message: 'Solo el Administrador y el Coordinador de área pueden crear órdenes.' });
  next();
}
function requireOrderDeletion(req, res, next) {
  if (!['admin', 'administrativos'].includes(req.auth?.user.role)) return res.status(403).json({ message: 'Solo el Administrador y el Coordinador de área pueden eliminar órdenes.' });
  next();
}
function restrictLeader(req, res, next) {
  if (req.auth?.user.role === 'lideres-linea' && !/^\/progress(?:\/|$)/.test(req.path)) return res.status(403).json({ message: 'El líder registra la producción desde la captura del módulo que tiene asignado.' });
  next();
}
function verifyCsrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const token = req.get('X-CSRF-Token') || '', expected = req.auth?.csrfToken || '';
  if (!expected || !/^[a-f0-9]{64}$/.test(token) || !timingSafeEqual(Buffer.from(token), Buffer.from(expected))) return res.status(403).json({ message: 'La sesión cambió. Recarga la página antes de continuar.' });
  next();
}
function localSetup(req, res, next) {
  const remote = req.socket.remoteAddress;
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)) return res.status(403).json({ message: 'Configura la primera cuenta desde el login de Administrador usando localhost en la computadora del servidor.' });
  next();
}
function limiter({ max = 10, windowMs = 15 * 60 * 1000, key = req => req.ip, now = Date.now } = {}) {
  const entries = new Map();
  return (req, res, next) => {
    const time = now();
    for (const [id, value] of entries) if (value.until <= time) entries.delete(id);
    const id = createHash('sha256').update(String(key(req))).digest('hex');
    let entry = entries.get(id);
    if (!entry) {
      if (entries.size >= 5000) return res.status(429).json({ message: 'Demasiados intentos. Intenta más tarde.' });
      entry = { count: 0, until: time + windowMs }; entries.set(id, entry);
    }
    if (++entry.count > max) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((entry.until - time) / 1000))));
      return res.status(429).json({ message: 'Demasiados intentos de acceso. Intenta nuevamente en unos minutos.' });
    }
    next();
  };
}
module.exports = { cookie, requireSession, requirePageSession, requireAdmin, requireOrderCreator, requireOrderDeletion, restrictLeader, verifyCsrf, localSetup, limiter };
