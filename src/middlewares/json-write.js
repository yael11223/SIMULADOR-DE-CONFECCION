const {allowedHosts}=require('../utils/network');

module.exports = function jsonWrite(req, res, next) {
  if (!req.is('application/json')) return res.status(415).json({ message: 'Envía el formulario como JSON.' });
  const origin = req.get('origin');
  if (origin) {
    try {
      const protocol=req.secure?'https:':'http:',parsed = new URL(origin),target=new URL(protocol+'//'+req.get('host')),hosts=allowedHosts();
      if (parsed.protocol !== protocol || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash || !hosts.has(target.hostname) || !hosts.has(parsed.hostname) || parsed.origin !== target.origin || Number(parsed.port || (protocol==='https:'?443:80)) !== req.socket.localPort) throw new Error();
    } catch { return res.status(403).json({ message: 'Origen de solicitud no permitido.' }); }
  }
  if (req.get('sec-fetch-site') === 'cross-site') return res.status(403).json({ message: 'Origen de solicitud no permitido.' });
  next();
};
