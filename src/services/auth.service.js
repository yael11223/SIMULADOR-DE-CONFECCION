const { randomBytes, createHash } = require('node:crypto');
const repository = require('../repositories/auth.repository');
const passwords = require('./password.service');
const validate = require('../validators/auth');
const { roles } = require('../config/roles');
const { integer } = require('../validators/input');
const failure = (status, message) => Object.assign(new Error(message), { status });
const fingerprint = token => createHash('sha256').update(token).digest('hex');
const csrf = token => fingerprint('csrf:' + token);
const publicUser = user => ({ id: String(user.id), name: user.name, username: user.username, role: user.role, roleName: roles[user.role], active: Boolean(user.active), ...(user.createdAt ? { createdAt: user.createdAt } : {}) });

async function session(token) {
  if (!token || !/^[a-zA-Z0-9_-]{43}$/.test(token)) return null;
  const user = await repository.findSession(fingerprint(token));
  return user && user.active && Object.hasOwn(roles, user.role) ? { user: publicUser(user), csrfToken: csrf(token) } : null;
}
async function openSession(user, previousToken, scope) {
  const token = randomBytes(32).toString('base64url');
  await repository.createSession(user.id, fingerprint(token), scope);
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
  if (await repository.findUser(value.username)) throw failure(409, 'Ese nombre de usuario ya está registrado.');
  const passwordHash = await passwords.hash(value.password);
  try { return publicUser(await repository.createUser({ ...value, password: undefined, passwordHash })); }
  catch (error) { if ([2601, 2627].includes(error.number)) throw failure(409, 'Ese nombre de usuario ya está registrado.'); throw error; }
}
async function logout(token) {
  if (token && /^[a-zA-Z0-9_-]{43}$/.test(token)) await repository.removeSession(fingerprint(token));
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
module.exports = { session, login, bootstrap, createUser, removeUser, logout, users: async () => (await repository.users()).map(publicUser) };
