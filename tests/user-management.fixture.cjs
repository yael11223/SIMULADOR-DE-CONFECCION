const { createHash } = require('node:crypto');
const repository = require('../src/repositories/auth.repository');
const { roles } = require('../src/config/roles');
const fingerprint = value => createHash('sha256').update(value).digest('hex');
function fixture(t) {
  const rows = [
    ['101', 'Administración de prueba', 'admin.prueba', 'admin', 'A'],
    ['102', 'Ingeniería de prueba', 'ingenieria.prueba', 'ingenieria', 'E'],
    ['103', 'Coordinación de prueba', 'coordinacion.prueba', 'administrativos', 'O'],
    ['104', 'Líder de prueba', 'lider.prueba', 'lideres-linea', 'L'],
    ['105', 'Segundo administrador', 'admin.segundo', 'admin', 'B']
  ];
  const users = new Map(rows.map(([id, name, username, role]) => [id, { id, name, username, role, active: true, passwordHash: 'test-hash-private', createdAt: '2026-12-01T14:00:00.000Z' }]));
  const sessions = new Map(rows.map(([id, , , , letter]) => [fingerprint(letter.repeat(43)), id]));
  const actors = Object.fromEntries(rows.map(([id, , , , letter]) => [letter, { ...users.get(id), roleName: roles[users.get(id).role] }]));
  const events = [], assignments = new Map([['104', { moduleId: '1', lineId: '2' }]]);
  let pending = Promise.resolve();
  t.mock.method(repository, 'userTransaction', action => {
    const next = pending.then(async () => {
      const backup = structuredClone([...users]), oldSessions = structuredClone([...sessions]), length = events.length;
      try { return await action({ testTransaction: true }); }
      catch (error) {
        users.clear(); for (const row of backup) users.set(...row);
        sessions.clear(); for (const row of oldSessions) sessions.set(...row);
        events.length = length; throw error;
      }
    });
    pending = next.catch(() => {}); return next;
  });
  t.mock.method(repository, 'hasUsers', async () => true);
  t.mock.method(repository, 'userById', async (id, _scope, includeDeleted = false) => { const row = users.get(String(id)); return row && (!row.deleted || includeDeleted) ? { ...row, deletedAt: row.deleted ? row.deletedAt || '2026-12-11T16:30:00.000Z' : null } : null; });
  t.mock.method(repository, 'activeAdministrators', async () => [...users.values()].filter(row => row.role === 'admin' && row.active && !row.deleted).length);
  t.mock.method(repository, 'findUser', async username => { const row = [...users.values()].find(row => row.username === username && !row.deleted); return row ? { ...row } : null; });
  t.mock.method(repository, 'usernameOwner', async username => { const row = [...users.values()].find(row => row.username.toLowerCase() === username.toLowerCase()); return row ? { id: row.id, active: row.active, deletedAt: row.deleted ? row.deletedAt || '2026-12-11T16:30:00.000Z' : null } : null; });
  t.mock.method(repository, 'users', async ({ includeDeleted = false } = {}) => [...users.values()].filter(row => !row.deleted || includeDeleted).map(row => ({ ...row, deletedAt: row.deleted ? row.deletedAt || '2026-12-11T16:30:00.000Z' : null, online: !row.deleted && row.active && [...sessions.values()].includes(row.id), lastSeenAt: [...sessions.values()].includes(row.id) ? '2026-12-11T15:00:00.000Z' : null })));
  t.mock.method(repository, 'restoreUser', async id => { Object.assign(users.get(id), { deleted: false, deletedAt: null, active: false }); events.push({ type: 'restore', id }); });
  t.mock.method(repository, 'createUser', async value => {
    if ([...users.values()].some(row => row.username === value.username)) throw Object.assign(Error('unique constraint'), { number: 2627 });
    const row = { ...value, id: String(Math.max(...[...users.keys()].map(Number)) + 1), active: true };
    users.set(row.id, row); events.push({ type: 'create', id: row.id }); return { ...row };
  });
  t.mock.method(repository, 'updateUser', async (id, value) => {
    if ([...users.values()].some(row => row.id !== id && row.username === value.username)) throw Object.assign(Error('unique constraint'), { number: 2627 });
    Object.assign(users.get(id), value); events.push({ type: 'edit', id });
  });
  t.mock.method(repository, 'changePassword', async (id, passwordHash) => { users.get(id).passwordHash = passwordHash; events.push({ type: 'password', id }); });
  t.mock.method(repository, 'setActive', async (id, active) => { users.get(id).active = active; events.push({ type: 'status', id, active }); });
  t.mock.method(repository, 'revokeSessions', async id => { for (const [hash, owner] of sessions) if (owner === id) sessions.delete(hash); events.push({ type: 'revoke', id }); });
  t.mock.method(repository, 'resumeLeader', async id => { events.push({ type: 'resume', id }); });
  t.mock.method(repository, 'createSession', async (id, hash, _scope, expected) => {
    const row = users.get(id);
    if (!row?.active || row.deleted || expected?.role && row.role !== expected.role || expected?.username && row.username !== expected.username || expected?.passwordHash && row.passwordHash !== expected.passwordHash) throw Object.assign(Error('Access changed'), { number: 50002 });
    sessions.set(hash, id); events.push({ type: 'login', id });
  });
  t.mock.method(repository, 'findSession', async hash => { const row = users.get(sessions.get(hash)); return row?.active && !row.deleted ? { ...row } : null; });
  t.mock.method(repository, 'removeSession', async hash => { sessions.delete(hash); });
  return { users, sessions, events, assignments, actors };
}
module.exports = { fixture };
