const auth = require('../src/middlewares/auth');
const repository = require('../src/repositories/auth.repository');
const session = () => ({ user: { id: '1', name: 'Administradora de prueba', username: 'admin.prueba', role: 'admin', roleName: 'Administrador', active: true }, csrfToken: 'a'.repeat(64), serverTime: new Date().toISOString() });

// Business regression tests provide an authenticated context; auth.test.js
// exercises the real session, CSRF, role and password boundaries separately.
function authorize(t) {
  const pass = (req, _res, next) => { req.auth = session(); next(); };
  t.mock.method(auth, 'requireSession', pass);
  t.mock.method(auth, 'requirePageSession', pass);
  t.mock.method(auth, 'verifyCsrf', (_req, _res, next) => next());
}
function memory() {
  const users = [], sessions = new Map(), leaderModules = new Map(), productionHistory = []; let tail = Promise.resolve();
  const methods = {
    async hasUsers() { return users.length > 0; },
    async findUser(username) { return users.find(user => user.username === username && !user.deletedAt) || null; },
    async users() { return structuredClone(users.filter(user => !user.deletedAt)); },
    async userById(id) { return structuredClone(users.find(user => user.id === String(id) && !user.deletedAt) || null); },
    async activeAdministrators() { return users.filter(user => user.role === 'admin' && user.active && !user.deletedAt).length; },
    userTransaction(action) {
      const work = tail.then(async () => {
        const previous = structuredClone({ users, sessions, leaderModules });
        try { return await action({ memory: true }); }
        catch (error) {
          users.splice(0, users.length, ...previous.users);
          sessions.clear(); for (const [key, value] of previous.sessions) sessions.set(key, value);
          leaderModules.clear(); for (const [key, value] of previous.leaderModules) leaderModules.set(key, value);
          throw error;
        }
      }); tail = work.catch(() => {}); return work;
    },
    async removeUser(id) {
      const user = users.find(user => user.id === id); user.active = false; user.deletedAt = new Date().toISOString();
      for (const [key, session] of sessions) if (session.userId === id) sessions.delete(key);
      leaderModules.delete(id);
    },
    async createUser(value) {
      if (users.some(user => user.username === value.username)) throw Object.assign(Error('Duplicate'), { number: 2627 });
      const user = { id: String(users.length + 1), name: value.name, username: value.username, role: value.role, passwordHash: value.passwordHash, active: true, createdAt: new Date().toISOString() };
      users.push(user); return structuredClone(user);
    },
    async bootstrap(action) {
      const work = tail.then(async () => {
        if (users.length) throw Object.assign(Error('La cuenta inicial ya fue configurada. Inicia sesión.'), { status: 409 });
        return action({ memory: true });
      }); tail = work.catch(() => {}); return work;
    },
    async createSession(userId, hash) { sessions.set(hash, { userId, expires: Date.now() + 8 * 60 * 60 * 1000, lastAccess: Date.now() }); },
    async findSession(hash) {
      const value = sessions.get(hash), user = users.find(user => user.id === value?.userId);
      if (!value || !user?.active || user.deletedAt || value.expires <= Date.now() || value.lastAccess <= Date.now() - 30 * 60 * 1000) return null;
      value.lastAccess = Date.now(); return structuredClone(user);
    },
    async removeSession(hash) { sessions.delete(hash); }
  };
  return { users, sessions, leaderModules, productionHistory, methods, install(t) { for (const [key, method] of Object.entries(methods)) t.mock.method(repository, key, method); } };
}
module.exports = { session, authorize, memory };
