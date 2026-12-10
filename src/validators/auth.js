const { object, failure } = require('./input');
const { roles } = require('../config/roles');

function username(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._@+-]{2,79}$/.test(value.trim())) {
    throw failure('El usuario debe tener entre 3 y 80 caracteres: letras, números, punto, guion, guion bajo o @.');
  }
  return value.trim().toLowerCase();
}
function password(value, creating = false) {
  if (typeof value !== 'string' || value.length > 128 || value.includes('\0') || value.length < (creating ? 15 : 1) || (creating && !value.trim())) {
    throw failure(creating ? 'La contraseña debe tener entre 15 y 128 caracteres. Puedes utilizar una frase.' : 'Escribe tu usuario y contraseña.');
  }
  return value;
}
function role(value) {
  if (typeof value !== 'string' || !Object.hasOwn(roles, value)) throw failure('Selecciona un rol válido.');
  return value;
}
function account(value, bootstrap = false) {
  object(value, bootstrap ? ['name', 'username', 'password'] : ['name', 'username', 'password', 'role']);
  if (typeof value.name !== 'string' || value.name.trim().length < 3 || value.name.trim().length > 150 || /[\u0000-\u001f\u007f]/.test(value.name)) throw failure('Escribe el nombre de la persona, de 3 a 150 caracteres.');
  return { name: value.name.trim().replace(/\s+/g, ' '), username: username(value.username), password: password(value.password, true), role: bootstrap ? 'admin' : role(value.role) };
}
function login(value) {
  object(value, ['username', 'password', 'role']);
  return { username: username(value.username), password: password(value.password), role: role(value.role) };
}
module.exports = { account, login };
