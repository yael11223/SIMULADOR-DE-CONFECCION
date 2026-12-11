const { object, failure } = require('./input');
const { roles } = require('../config/roles');

function username(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._@+-]{2,79}$/.test(value.trim())) {
    throw failure('El usuario debe tener entre 3 y 80 caracteres: letras, números, punto, guion, guion bajo o @.');
  }
  return value.trim().toLowerCase();
}
function password(value, creating = false) {
  if (typeof value !== 'string' || value.length > 128 || value.includes('\0') || value.length < (creating ? 8 : 1) || (creating && !value.trim())) {
    throw failure(creating ? 'La contraseña debe tener entre 8 y 128 caracteres y no puede contener solo espacios.' : 'Escribe tu usuario y contraseña.');
  }
  return value;
}
function role(value) {
  if (typeof value !== 'string' || !Object.hasOwn(roles, value)) throw failure('Selecciona un rol válido.');
  return value;
}
function name(value) {
  if (typeof value !== 'string' || value.trim().length < 3 || value.trim().length > 150 || /[\u0000-\u001f\u007f]/.test(value)) throw failure('Escribe el nombre de la persona, de 3 a 150 caracteres.');
  return value.trim().replace(/\s+/g, ' ');
}
function account(value, bootstrap = false) {
  object(value, bootstrap ? ['name', 'username', 'password'] : ['name', 'username', 'password', 'role']);
  return { name: name(value.name), username: username(value.username), password: password(value.password, true), role: bootstrap ? 'admin' : role(value.role) };
}
function profile(value) {
  object(value, ['name', 'username', 'role']);
  return { name: name(value.name), username: username(value.username), role: role(value.role) };
}
function passwordChange(value) {
  object(value, ['password']);
  return { password: password(value.password, true) };
}
function status(value) {
  object(value, ['active']);
  if (typeof value.active !== 'boolean') throw failure('Indica si la cuenta estará activa o desactivada.');
  return { active: value.active };
}
function login(value) {
  object(value, ['username', 'password', 'role']);
  return { username: username(value.username), password: password(value.password), role: role(value.role) };
}
module.exports = { account, login, profile, passwordChange, status };
