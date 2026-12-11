const service = require('../services/notification.service');
const wrap = action => (req, res, next) => Promise.resolve().then(() => action(req)).then(data => res.json({ data })).catch(next);
module.exports = {
  list: wrap(req => service.list(req.auth.user)),
  read: wrap(req => service.read(req.body, req.auth.user)),
  readAll: wrap(req => service.readAll(req.body, req.auth.user))
};
