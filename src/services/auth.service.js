const { randomBytes, createHash } = require('node:crypto');
const repository = require('../repositories/auth.repository');
const passwords = require('./password.service');
const validate = require('../validators/auth');
const { roles } = require('../config/roles');
const { integer } = require('../validators/input');
const failure = (status, message) => Object.assign(new Error(message), { status });
const fingerprint = token => createHash('sha256').update(token).digest('hex');
const csrf = token => fingerprint('csrf:' + token);
const publicUser = user => ({ id: String(user.id), name: user.name, username: user.username, role: user.role, roleName: roles[user.role], active: Boolean(user.active), ...(user.createdAt ? { createdAt: user.createdAt } : {}), ...(Object.hasOwn(user, 'deletedAt') ? { deletedAt: user.deletedAt || null } : {}) });

async function session(token) {
  if (!token || !/^[a-zA-Z0-9_-]{43}$/.test(token)) return null;
  const user = await repository.findSession(fingerprint(token));
  return user && user.active && Object.hasOwn(roles, user.role) ? { user: publicUser(user), csrfToken: csrf(token) } : null;
}
async function openSession(user, previousToken, scope) {
  const token = randomBytes(32).toString('base64url');
  try { await repository.createSession(user.id, fingerprint(token), scope, { role: user.role, username: user.username, passwordHash: user.passwordHash || null }); }
  catch (error) { if (error.number === 50002) throw failure(401, 'Los datos de acceso cambiaron. Inicia sesión nuevamente.'); throw error; }
  // Rotate an existing browser session after every successful sign-in.
  if (previousToken && !scope && /^[a-zA-Z0-9_-]{43}$/.test(previousToken)) await repository.removeSession(fingerprint(previousToken));
  return { token, user: publicUser(user), csrfToken: csrf(token) };
}
async function login(input, previousToken) {
  const value = validate.login(input), user = await repository.findUser(value.username);
  const valid = await passwords.verify(value.password, user?.passwordHash);
  if (!valid || !user?.active || user.role !== value.role) throw failure(401, 'Usuario, contraseña o perfil incorrectos.');
  return openSession(user, previousToken);
}
async function bootstrap(input) {
  const value = validate.account(input, true);
  if (await repository.hasUsers()) throw failure(409, 'La cuenta inicial ya fue configurada. Inicia sesión.');
  const passwordHash = await passwords.hash(value.password);
  return repository.bootstrap(async scope => {
    const user = await repository.createUser({ ...value, password: undefined, passwordHash }, scope);
    return openSession(user, null, scope);
  });
}
async function createUser(input) {
  const value = validate.account(input);
  const conflict = owner => owner?.deletedAt
    ? failure(409, 'Este usuario pertenece a una cuenta eliminada. En Usuarios y accesos, selecciona Cuentas eliminadas y restaura la cuenta existente; su historial se conservará.')
    : owner && !owner.active
      ? failure(409, 'Este usuario ya tiene una cuenta desactivada. Búscala en Cuentas desactivadas para revisar sus datos y activarla.')
      : failure(409, 'Ese nombre de usuario ya está registrado.');
  const owner = await repository.usernameOwner(value.username);
  if (owner) throw conflict(owner);
  const passwordHash = await passwords.hash(value.password);
  try { return publicUser(await repository.createUser({ ...value, password: undefined, passwordHash })); }
  catch (error) { if ([2601, 2627].includes(error.number)) throw conflict(await repository.usernameOwner(value.username)); throw error; }
}
async function logout(token) {
  if (token && /^[a-zA-Z0-9_-]{43}$/.test(token)) await repository.removeSession(fingerprint(token));
}
function requireAdministrator(actor) {
  if (actor?.role !== 'admin') throw failure(403, 'Solo el Administrador puede modificar las cuentas de acceso.');
}
async function manageUser(userId, actor, action) {
  requireAdministrator(actor); userId = integer(userId, 'Usuario');
  return repository.userTransaction(async scope => {
    const current = await repository.userById(actor.id, scope);
    if (!current?.active || current.role !== 'admin') throw failure(403, 'Tu cuenta ya no tiene permiso para modificar usuarios.');
    const user = await repository.userById(userId, scope);
    if (!user) throw failure(404, 'El usuario ya no existe o fue eliminado.');
    return action(user, scope);
  });
}
async function updateUser(userId, input, actor) {
  requireAdministrator(actor); const value = validate.profile(input);
  try {
    return await manageUser(userId, actor, async (user, scope) => {
      if (user.role !== value.role && user.role === 'admin' && user.active && await repository.activeAdministrators(scope) <= 1) throw failure(409, 'Debe conservarse al menos un administrador activo.');
      if (user.id === String(actor.id) && user.role !== value.role) throw failure(409, 'No puedes cambiar el rol de tu propia cuenta de administrador.');
      const sessionsRevoked = user.username !== value.username || user.role !== value.role;
      await repository.updateUser(user.id, value, scope);
      if (sessionsRevoked) await repository.revokeSessions(user.id, scope);
      if (user.active && value.role === 'lideres-linea' && user.role !== value.role) await repository.resumeLeader(user.id, scope);
      return { user: publicUser({ ...user, ...value }), sessionsRevoked, reauthenticate: sessionsRevoked && user.id === String(actor.id) };
    });
  } catch (error) {
    if ([2601, 2627].includes(error.number)) throw failure(409, 'Ese nombre de usuario ya está registrado o reservado.');
    throw error;
  }
}
async function changePassword(userId, input, actor) {
  requireAdministrator(actor); userId = integer(userId, 'Usuario');
  const value = validate.passwordChange(input), passwordHash = await passwords.hash(value.password);
  return manageUser(userId, actor, async (user, scope) => {
    await repository.changePassword(user.id, passwordHash, scope);
    await repository.revokeSessions(user.id, scope);
    return { user: publicUser(user), sessionsRevoked: true, reauthenticate: user.id === String(actor.id) };
  });
}
async function setActive(userId, input, actor) {
  requireAdministrator(actor); const value = validate.status(input);
  return manageUser(userId, actor, async (user, scope) => {
    if (!value.active && user.active && user.role === 'admin' && await repository.activeAdministrators(scope) <= 1) throw failure(409, 'Debe conservarse al menos un administrador activo.');
    if (!value.active && user.id === String(actor.id)) throw failure(409, 'No puedes desactivar tu propia cuenta de administrador.');
    await repository.setActive(user.id, value.active, scope);
    // Reactivation never restores previous sessions; a new sign-in is required.
    const sessionsRevoked = !value.active || user.active !== value.active;
    if (sessionsRevoked) await repository.revokeSessions(user.id, scope);
    if (value.active && !user.active && user.role === 'lideres-linea') await repository.resumeLeader(user.id, scope);
    return { user: publicUser({ ...user, active: value.active }), sessionsRevoked, reauthenticate: false };
  });
}
async function removeUser(userId, actor) {
  if (actor?.role !== 'admin') throw failure(403, 'Solo el administrador puede eliminar usuarios.');
  userId = integer(userId, 'Usuario');
  if (userId === String(actor.id)) throw failure(409, 'No puedes eliminar tu propia cuenta de administrador.');
  return repository.userTransaction(async scope => {
    const current = await repository.userById(actor.id, scope);
    if (!current?.active || current.role !== 'admin') throw failure(403, 'Tu cuenta ya no tiene permiso para eliminar usuarios.');
    const user = await repository.userById(userId, scope);
    if (!user) throw failure(404, 'El usuario ya no existe o fue eliminado.');
    if (user.role === 'admin' && user.active && await repository.activeAdministrators(scope) <= 1) throw failure(409, 'Debe conservarse al menos un administrador activo.');
    await repository.removeUser(userId, scope);
    return { id: userId, name: user.name, removed: true };
  });
}
async function restoreUser(userId, actor) {
  requireAdministrator(actor); userId = integer(userId, 'Usuario');
  return repository.userTransaction(async scope => {
    const current = await repository.userById(actor.id, scope);
    if (!current?.active || current.role !== 'admin') throw failure(403, 'Tu cuenta ya no tiene permiso para restaurar usuarios.');
    const user = await repository.userById(userId, scope, true);
    if (!user) throw failure(404, 'La cuenta ya no existe.');
    if (!user.deletedAt) throw failure(409, 'Esta cuenta ya está disponible. Actualiza la lista de usuarios.');
    await repository.restoreUser(userId, scope);
    await repository.revokeSessions(userId, scope);
    return { user: publicUser({ ...user, active: false, deletedAt: null }), restored: true, sessionsRevoked: true, reauthenticate: false };
  });
}
module.exports = { session, login, bootstrap, createUser, removeUser, restoreUser, updateUser, changePassword, setActive, logout, users: async (options) => (await repository.users(options)).map(row => ({ ...publicUser(row), online: Boolean(!row.deletedAt && row.active && row.online), lastSeenAt: row.lastSeenAt || null })) };
