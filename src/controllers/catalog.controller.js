const service = require('../services/catalog.service');
const wrap = handler => (req, res, next) => Promise.resolve().then(() => handler(req, res)).catch(next);
module.exports = {
  metadata: (_req, res) => res.json({ data: service.metadata() }),
  list: wrap(async (req, res) => res.json({ data: await service.list(req.params.name) })),
  create: wrap(async (req, res) => res.status(201).json({ data: await service.save(req.params.name, req.body) })),
  update: wrap(async (req, res) => res.json({ data: await service.save(req.params.name, req.body, true, req.auth.user) })),
};
