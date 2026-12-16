const service = require('../services/daily.service');
const wrap = (action, status = 200) => (req, res, next) => Promise.resolve().then(() => action(req)).then(data => res.status(status).json({ data })).catch(next);
module.exports = {
  days: wrap(() => service.days()),
  day: wrap(req => service.day(req.params.id)),
  createDay: wrap(req => service.saveDay(req.body), 201),
  updateDay: wrap(req => service.saveDay(req.body, req.params.id, req.auth.user)),
  availability: wrap(req => service.availability(req.params.id, req.body)),
  budgets: wrap(req => service.budgets(req.params.id, req.body)),
  authorizations: wrap(req => service.authorizations(req.params.id, req.body)),
  history: wrap(req => service.history(req.params.id)),
  createOrder: wrap(req => service.saveOrder(req.body, null, req.auth.user), 201),
  lineOccupancy: wrap(() => service.lineOccupancy()),
  moveInQueue: wrap(req => require('../services/order-queue.service').move(req.params.id, req.body, req.auth.user)),
  updateOrder: wrap(req => { if(req.body?.active===false&&!['admin','administrativos'].includes(req.auth.user.role))throw Object.assign(Error('Solo el Coordinador de área y el Administrador pueden cerrar o desactivar órdenes.'),{status:403});return service.saveOrder(req.body, req.params.id, req.auth.user); }),
  concludeOrder: wrap(req => service.concludeOrder(req.params.id, req.body, req.auth.user)),
  removeOrder: wrap(req => service.removeOrder(req.params.id)),
  order: wrap(req => service.orderDetails(req.params.id)),
  assignments: wrap(req => service.assignments(req.params.id, req.body)),
  calculate: wrap(req => service.calculate(req.body)),
  stored: wrap(req => service.stored(req.params.id)),
};
