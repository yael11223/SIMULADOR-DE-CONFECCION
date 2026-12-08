module.exports = function jsonWrite(req, res, next) {
  if (!req.is('application/json')) return res.status(415).json({ message: 'Envía el formulario como JSON.' });
  const origin = req.get('origin');
  if (origin) {
    try {
      const parsed = new URL(origin);
      const hosts = ['localhost', '127.0.0.1', '[::1]', process.env.HOST].filter(Boolean);
      if (parsed.protocol !== 'http:' || !hosts.includes(parsed.hostname) || Number(parsed.port || 80) !== req.socket.localPort) throw new Error();
    } catch { return res.status(403).json({ message: 'Origen de solicitud no permitido.' }); }
  }
  if (req.get('sec-fetch-site') === 'cross-site') return res.status(403).json({ message: 'Origen de solicitud no permitido.' });
  next();
};
