const express = require('express');
const healthRoutes = require('./routes/health.routes');
const path = require('node:path');
const catalogRoutes = require('./routes/catalog.routes');
const productionRoutes = require('./routes/production.routes');
const auth = require('./middlewares/auth');

const app = express();

app.disable('x-powered-by');
app.use((_req, res, next) => { res.set('X-Content-Type-Options', 'nosniff'); res.set('Referrer-Policy', 'same-origin'); next(); });
app.get(['/', '/index.html'], (_req,res) => res.redirect('/login.html'));
app.get(['/login.html', '/login/admin', '/login/administrativos', '/login/ingenieria', '/login/lideres-linea'], (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, '../public/login.html'));
});
app.get(['/dashboard.html', '/cargas-operarios.html'], (req,res) => {
 const query=new URLSearchParams();for(const key of ['dayId','orderId'])if(typeof req.query[key]==='string'&&/^[1-9]\d*$/.test(req.query[key]))query.set(key,req.query[key]);
 res.redirect('/ordenes.html'+(query.size?'?'+query:''));
});
app.use('/api/auth', express.json({ limit: '16kb' }), require('./routes/auth.routes'));
app.get('/api/health', require('./controllers/health.controller').health);
app.use('/api', (req, res, next) => auth.requireSession(req, res, next), auth.restrictLeader, (req, res, next) => auth.verifyCsrf(req, res, next));
app.use('/api/imports', express.json({ limit: '4mb' }), require('./routes/import.routes'));
app.use(express.json({ limit: '1mb' }));
app.use('/api/health', healthRoutes);
app.use('/api/progress', require('./routes/progress.routes'));
app.use('/api/notifications', require('./routes/notification.routes'));
app.use('/api', catalogRoutes, productionRoutes, require('./routes/daily.routes'), require('./routes/admin.routes'));
app.use('/vendor/bootstrap', express.static(path.join(__dirname, '../node_modules/bootstrap/dist')));
app.use('/vendor/bootstrap-icons', express.static(path.join(__dirname, '../node_modules/bootstrap-icons/font')));
for (const directory of ['css', 'js', 'images']) app.use('/' + directory, express.static(path.join(__dirname, '../public', directory)));
app.use((req, res, next) => {
  if (req.path.startsWith('/.')) return res.status(404).json({ message: 'Ruta no encontrada.' });
  return auth.requirePageSession(req, res, next);
});
app.get('/usuarios.html', auth.requireAdmin, (_req, res) => res.sendFile(path.join(__dirname, 'views/usuarios.html')));
app.use((req, res, next) => {
  if (req.auth?.user.role === 'lideres-linea' && req.path.toLowerCase() !== '/avances.html') return res.redirect('/avances.html');
  next();
});
app.use(express.static(path.join(__dirname, '../public'), { index: false }));
app.use((_req, res) => res.status(404).json({ message: 'Ruta no encontrada.' }));
app.use(require('./middlewares/error'));

module.exports = app;
