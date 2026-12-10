const database = require('../config/database');
const request = async scope => scope ? new (database.getSql().Request)(scope) : (await database.getPool()).request();
const columns = 'CONVERT(varchar(20),UsuarioId) AS id,Nombre AS name,Usuario AS username,Rol AS role,Activo AS active,CreadoEn AS createdAt';

async function hasUsers(scope) {
  return Boolean((await (await request(scope)).query('SELECT TOP(1) 1 AS present FROM dbo.UsuarioSistema;')).recordset.length);
}
async function findUser(username) {
  const sql = database.getSql(), req = await request();
  return (await req.input('username', sql.VarChar(80), username).query('SELECT ' + columns + ',ContrasenaHash AS passwordHash FROM dbo.UsuarioSistema WHERE Usuario=@username AND EliminadoEnUTC IS NULL;')).recordset[0] || null;
}
async function users() {
  return (await (await request()).query('SELECT ' + columns + ' FROM dbo.UsuarioSistema WHERE EliminadoEnUTC IS NULL ORDER BY Nombre,UsuarioId;')).recordset;
}
async function userById(userId, scope) {
  const sql = database.getSql(), req = await request(scope);
  return (await req.input('userId', sql.Int, Number(userId)).query('SELECT ' + columns + ' FROM dbo.UsuarioSistema WHERE UsuarioId=@userId AND EliminadoEnUTC IS NULL;')).recordset[0] || null;
}
async function activeAdministrators(scope) {
  return (await (await request(scope)).query("SELECT COUNT(*) AS total FROM dbo.UsuarioSistema WHERE Rol='admin' AND Activo=1 AND EliminadoEnUTC IS NULL;")).recordset[0].total;
}
async function userTransaction(action) {
  const sql = database.getSql(), scope = new sql.Transaction(await database.getPool());
  await scope.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    await new sql.Request(scope).query("DECLARE @r int;EXEC @r=sys.sp_getapplock @Resource=N'SACOP:user-access',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;IF @r<0 THROW 50001,'Acceso ocupado.',1;");
    const result = await action(scope); await scope.commit(); return result;
  } catch (error) { try { await scope.rollback(); } catch {} throw error; }
}
async function removeUser(userId, scope) {
  const sql = database.getSql(), req = await request(scope);
  await req.input('userId', sql.Int, Number(userId)).query(`
    UPDATE dbo.UsuarioSistema SET Activo=0,EliminadoEnUTC=SYSUTCDATETIME() WHERE UsuarioId=@userId AND EliminadoEnUTC IS NULL;
    DELETE FROM dbo.SesionUsuario WHERE UsuarioId=@userId;
    DELETE FROM dbo.LiderModuloProduccion WHERE UsuarioId=@userId;`);
}
async function createUser(user, scope) {
  const sql = database.getSql(), req = await request(scope);
  req.input('name', sql.NVarChar(150), user.name).input('username', sql.VarChar(80), user.username)
    .input('role', sql.VarChar(30), user.role).input('passwordHash', sql.VarChar(255), user.passwordHash);
  return (await req.query('INSERT dbo.UsuarioSistema(Nombre,Usuario,Rol,ContrasenaHash) OUTPUT CONVERT(varchar(20),INSERTED.UsuarioId) AS id,INSERTED.Nombre AS name,INSERTED.Usuario AS username,INSERTED.Rol AS role,INSERTED.Activo AS active,INSERTED.CreadoEn AS createdAt VALUES(@name,@username,@role,@passwordHash);')).recordset[0];
}
async function bootstrap(action) {
  const sql = database.getSql(), scope = new sql.Transaction(await database.getPool());
  await scope.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    await new sql.Request(scope).query("DECLARE @r int;EXEC @r=sys.sp_getapplock @Resource=N'SACOP:first-admin',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;IF @r<0 THROW 50001,'Acceso ocupado.',1;");
    if (await hasUsers(scope)) throw Object.assign(new Error('La cuenta inicial ya fue configurada. Inicia sesión.'), { status: 409 });
    const result = await action(scope); await scope.commit(); return result;
  } catch (error) { try { await scope.rollback(); } catch {} throw error; }
}
async function createSession(userId, tokenHash, scope) {
  const sql = database.getSql(), req = await request(scope);
  req.input('userId', sql.Int, Number(userId)).input('hash', sql.Char(64), tokenHash);
  await req.query('DELETE FROM dbo.SesionUsuario WHERE ExpiraEn<=SYSUTCDATETIME() OR UltimoAccesoEn<=DATEADD(minute,-30,SYSUTCDATETIME());INSERT dbo.SesionUsuario(TokenHash,UsuarioId,ExpiraEn) VALUES(@hash,@userId,DATEADD(hour,8,SYSUTCDATETIME()));');
}
async function findSession(tokenHash) {
  const sql = database.getSql(), req = await request();
  req.input('hash', sql.Char(64), tokenHash);
  return (await req.query(`UPDATE s SET UltimoAccesoEn=SYSUTCDATETIME()
    OUTPUT CONVERT(varchar(20),u.UsuarioId) AS id,u.Nombre AS name,u.Usuario AS username,u.Rol AS role,u.Activo AS active
    FROM dbo.SesionUsuario s JOIN dbo.UsuarioSistema u ON u.UsuarioId=s.UsuarioId
    WHERE s.TokenHash=@hash AND u.Activo=1 AND u.EliminadoEnUTC IS NULL AND s.ExpiraEn>SYSUTCDATETIME()
    AND s.UltimoAccesoEn>DATEADD(minute,-30,SYSUTCDATETIME());`)).recordset[0] || null;
}
async function removeSession(tokenHash) {
  const sql = database.getSql(), req = await request();
  await req.input('hash', sql.Char(64), tokenHash).query('DELETE FROM dbo.SesionUsuario WHERE TokenHash=@hash;');
}
module.exports = { hasUsers, findUser, users, userById, activeAdministrators, userTransaction, removeUser, createUser, bootstrap, createSession, findSession, removeSession };
