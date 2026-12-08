const router = require('express').Router();
const controller = require('../controllers/catalog.controller');
const jsonWrite = require('../middlewares/json-write');
router.get('/catalogs/meta', controller.metadata);
router.get('/catalogs/:name', controller.list);
router.post('/catalogs/:name', jsonWrite, controller.create);
router.put('/catalogs/:name', jsonWrite, controller.update);
module.exports = router;
