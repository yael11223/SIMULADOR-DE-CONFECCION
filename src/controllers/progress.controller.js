const service = require('../services/progress.service');
const wrap = action => (req, res, next) => Promise.resolve().then(() => action(req)).then(data => res.json({ data })).catch(next);
module.exports = {
  metadata: wrap(req => service.metadata(req.auth.user)),
  context: wrap(req => service.context(req.query, req.auth.user)),
  reminders: wrap(req => service.reminders(req.auth.user)),
  overview: wrap(req => service.overview(req.query, req.auth.user)),
  externalPreparations: wrap(req => require('../services/external-preparations.service').context(req.query, req.auth.user)),
  saveExternalPreparations: wrap(req => require('../services/external-preparations.service').save(req.body, req.auth.user)),
  saveExternalLineLeader: wrap(req => require('../services/external-preparations.service').saveLineLeader(req.body, req.auth.user)),
  save: wrap(req => service.save(req.body, req.auth.user)),
  authorizeLateCapture: wrap(req => service.authorizeLateCapture(req.body, req.auth.user)),
  alerts: wrap(req => service.alerts(req.query.date, req.auth.user)),
  readAlerts: wrap(req => service.readAlerts(req.body, req.auth.user)),
  moduleSettings: wrap(req => service.moduleSettings(req.params.id)),
  saveModule: wrap(req => service.saveModule(req.params.id, req.body, req.auth.user))
};
