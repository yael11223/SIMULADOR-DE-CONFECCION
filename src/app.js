const express = require('express');
const healthRoutes = require('./routes/health.routes');
const path = require('node:path');
const catalogRoutes = require('./routes/catalog.routes');
const productionRoutes = require('./routes/production.routes');

const app = express();

app.disable('x-powered-by');
app.get(['/', '/index.html', '/dashboard.html', '/cargas-operarios.html'], (req,res) => {
 const query=new URLSearchParams();for(const key of ['dayId','orderId'])if(typeof req.query[key]==='string'&&/^[1-9]\d*$/.test(req.query[key]))query.set(key,req.query[key]);
 res.redirect('/ordenes.html'+(query.size?'?'+query:''));
});
app.use('/api/imports', express.json({ limit: '4mb' }), require('./routes/import.routes'));
app.use(express.json({ limit: '1mb' }));
app.use('/api/health', healthRoutes);
app.use('/api', catalogRoutes, productionRoutes, require('./routes/daily.routes'), require('./routes/admin.routes'));
app.use('/vendor/bootstrap', express.static(path.join(__dirname, '../node_modules/bootstrap/dist')));
app.use('/vendor/bootstrap-icons', express.static(path.join(__dirname, '../node_modules/bootstrap-icons/font')));
app.use(express.static(path.join(__dirname, '../public')));
app.use((_req, res) => res.status(404).json({ message: 'Ruta no encontrada.' }));
app.use(require('./middlewares/error'));

module.exports = app;
