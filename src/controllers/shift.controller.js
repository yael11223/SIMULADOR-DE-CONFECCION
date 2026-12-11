const calendar = require('../services/shift-calendar.service');
const orders = require('../services/order-lifecycle.service');
const wrap = action => (req, res, next) => Promise.resolve().then(() => action(req)).then(data => res.json({ data })).catch(next);
module.exports = {
  calendar: wrap(req => calendar.settings(req.query, req.auth.user)),
  saveCalendar: wrap(req => calendar.save(req.body, req.auth.user)),
  removeCalendar: wrap(req => calendar.remove(req.body, req.auth.user)),
  orders: wrap(req => orders.list(req.params.id, req.auth.user)),
  deadline: wrap(req => orders.deadline(req.params.id, req.body, req.auth.user)),
  reports: wrap(req => orders.reports(req.query.date, req.auth.user)),
  readReport: wrap(req => orders.readReport(req.params.id, req.auth.user))
};
