const router = require('express').Router();
const controller = require('../controllers/notification.controller');
const jsonWrite = require('../middlewares/json-write');
router.get('/', controller.list);
router.post('/read', jsonWrite, controller.read);
router.post('/read-all', jsonWrite, controller.readAll);
module.exports = router;
