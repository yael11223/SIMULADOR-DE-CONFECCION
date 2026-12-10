const router = require('express').Router();
const controller = require('../controllers/auth.controller');
const auth = require('../middlewares/auth');
const jsonWrite = require('../middlewares/json-write');

router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.get('/session', controller.session);
router.get('/bootstrap', auth.localSetup, controller.bootstrapStatus);
router.post('/bootstrap', auth.localSetup, jsonWrite, auth.limiter({ max: 5 }), controller.bootstrap);
router.post('/login', jsonWrite, auth.limiter({ max: 60 }), auth.limiter({ key: req => String(req.body?.username || '').trim().toLowerCase() }), controller.login);
router.post('/logout', auth.requireSession, auth.verifyCsrf, jsonWrite, controller.logout);
router.get('/users', auth.requireSession, auth.requireAdmin, controller.users);
router.post('/users', auth.requireSession, auth.requireAdmin, auth.verifyCsrf, jsonWrite, controller.createUser);
router.delete('/users/:id', auth.requireSession, auth.requireAdmin, auth.verifyCsrf, jsonWrite, controller.removeUser);
router.get('/users/:id/module', auth.requireSession, auth.requireAdmin, require('../controllers/progress.controller').moduleSettings);
router.put('/users/:id/module', auth.requireSession, auth.requireAdmin, auth.verifyCsrf, jsonWrite, require('../controllers/progress.controller').saveModule);
module.exports = router;
