const service = require('../services/production.service');
const wrap = handler => (req, res, next) => Promise.resolve().then(() => handler(req, res)).catch(next);
module.exports = {
  styles: wrap(async (_req, res) => res.json({ data: await service.styles() })),
  details: wrap(async (req, res) => res.json({ data: await service.details(req.params.id) })),
  stored: wrap(async (req, res) => res.json({ data: await service.stored(req.params.id) })),
  history: wrap(async (req, res) => res.json({ data: await service.history(req.params.id) })),
};
