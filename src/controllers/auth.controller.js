const service = require('../services/auth.service');
const repository = require('../repositories/auth.repository');
const { cookie } = require('../middlewares/auth');
const cookieOptions = req => ({ httpOnly: true, sameSite: 'strict', secure: req.secure || process.env.NODE_ENV?.trim().toLowerCase() === 'production', path: '/' });
const data = (res, value) => res.json({ data: value });
const wrap = fn => (req, res, next) => Promise.resolve().then(() => fn(req, res)).catch(next);

function signedIn(req, res, result, status = 200, destination) {
  res.cookie('sacop_session', result.token, { ...cookieOptions(req), maxAge: 8 * 60 * 60 * 1000 });
  res.status(status); return data(res, { user: result.user, csrfToken: result.csrfToken, destination: destination || (result.user.role === 'lideres-linea' ? '/avances.html' : '/ordenes.html') });
}
async function accountUpdated(req, res, action) {
  const result = await action(req.params.id, req.body, req.auth.user);
  if (result.reauthenticate) res.clearCookie('sacop_session', cookieOptions(req));
  return data(res, result);
}
module.exports = {
  session: wrap(async (req, res) => data(res, { ...((await service.session(cookie(req))) || { user: null, csrfToken: null }), serverTime: new Date().toISOString() })),
  bootstrapStatus: wrap(async (_req, res) => data(res, { required: !(await repository.hasUsers()) })),
  bootstrap: wrap(async (req, res) => signedIn(req, res, await service.bootstrap(req.body), 201, '/usuarios.html')),
  login: wrap(async (req, res) => signedIn(req, res, await service.login(req.body, cookie(req)))),
  logout: wrap(async (req, res) => { await service.logout(cookie(req)); res.clearCookie('sacop_session', cookieOptions(req)); data(res, { signedOut: true }); }),
  users: wrap(async (req, res) => {
    if (![undefined, 'true', 'false'].includes(req.query.includeDeleted)) throw Object.assign(Error('Revisa el filtro de cuentas eliminadas.'), { status: 422 });
    return data(res, await service.users({ includeDeleted: req.query.includeDeleted === 'true' }));
  }),
  createUser: wrap(async (req, res) => { res.status(201); data(res, await service.createUser(req.body)); }),
  updateUser: wrap((req, res) => accountUpdated(req, res, service.updateUser)),
  changePassword: wrap((req, res) => accountUpdated(req, res, service.changePassword)),
  setActive: wrap((req, res) => accountUpdated(req, res, service.setActive)),
  removeUser: wrap(async (req, res) => data(res, await service.removeUser(req.params.id, req.auth.user))),
  restoreUser: wrap(async (req, res) => { require('../validators/input').object(req.body, []); data(res, await service.restoreUser(req.params.id, req.auth.user)); })
};
