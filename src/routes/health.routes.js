const express = require('express');
const { health } = require('../controllers/health.controller');

const router = express.Router();

router.get('/', health);
router.get('/database', async (_req, res, next) => {
  try {
    const pool = await require('../config/database').getPool();
    const result = await pool.request().query('SELECT DB_NAME() AS DatabaseName;');
    res.json({ status: 'ok', database: result.recordset[0].DatabaseName });
  } catch (error) { next(error); }
});

module.exports = router;
