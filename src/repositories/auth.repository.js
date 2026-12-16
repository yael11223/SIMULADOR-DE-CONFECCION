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
async function usernameOwner(username) {
  const req = await request();
  return (await req.input('username', database.getSql().VarChar(80), username).query('SELECT CONVERT(varchar(20),UsuarioId) AS id,Activo AS active,EliminadoEnUTC AS deletedAt FROM dbo.UsuarioSistema WHERE Usuario=@username;')).recordset[0] || null;
}
async function users({ includeDeleted = false } = {}) {
  const req = await request(); req.input('includeDeleted', database.getSql().Bit, includeDeleted);
  return (await req.query(`SELECT CONVERT(varchar(20),u.UsuarioId) AS id,u.Nombre AS name,u.Usuario AS username,
    u.Rol AS role,u.Activo AS active,u.CreadoEn AS createdAt,
    u.EliminadoEnUTC AS deletedAt,
    CONVERT(bit,CASE WHEN u.Activo=1 AND presence.IsOnline=1 THEN 1 ELSE 0 END) AS [online],
    CASE WHEN presence.LastSeenAt IS NULL THEN NULL ELSE CONVERT(varchar(33),presence.LastSeenAt,126)+'Z' END AS lastSeenAt
    FROM dbo.UsuarioSistema u OUTER APPLY(
      SELECT MAX(s.UltimoAccesoEn) AS LastSeenAt,
        MAX(CASE WHEN s.UltimoAccesoEn>=DATEADD(second,-120,SYSUTCDATETIME()) THEN 1 ELSE 0 END) AS IsOnline
      FROM dbo.SesionUsuario s WHERE s.UsuarioId=u.UsuarioId AND s.ExpiraEn>SYSUTCDATETIME()
        AND s.UltimoAccesoEn>DATEADD(minute,-30,SYSUTCDATETIME())
    ) presence WHERE u.EliminadoEnUTC IS NULL OR @includeDeleted=1 ORDER BY u.Nombre,u.UsuarioId;`)).recordset;
}
async function userById(userId, scope, includeDeleted = false) {
  const sql = database.getSql(), req = await request(scope);
  return (await req.input('userId', sql.Int, Number(userId)).input('includeDeleted', sql.Bit, includeDeleted).query('SELECT ' + columns + ',EliminadoEnUTC AS deletedAt FROM dbo.UsuarioSistema WHERE UsuarioId=@userId AND (EliminadoEnUTC IS NULL OR @includeDeleted=1);')).recordset[0] || null;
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
async function restoreUser(userId, scope) {
  const req = await request(scope);
  await req.input('userId', database.getSql().Int, Number(userId)).query('UPDATE dbo.UsuarioSistema SET EliminadoEnUTC=NULL,Activo=0 WHERE UsuarioId=@userId AND EliminadoEnUTC IS NOT NULL;');
}
async function updateUser(userId, user, scope) {
  const sql = database.getSql(), req = await request(scope);
  req.input('userId', sql.Int, Number(userId)).input('name', sql.NVarChar(150), user.name)
    .input('username', sql.VarChar(80), user.username).input('role', sql.VarChar(30), user.role);
  await req.query('UPDATE dbo.UsuarioSistema SET Nombre=@name,Usuario=@username,Rol=@role WHERE UsuarioId=@userId AND EliminadoEnUTC IS NULL;');
}
async function changePassword(userId, passwordHash, scope) {
  const sql = database.getSql(), req = await request(scope);
  await req.input('userId', sql.Int, Number(userId)).input('passwordHash', sql.VarChar(255), passwordHash)
    .query('UPDATE dbo.UsuarioSistema SET ContrasenaHash=@passwordHash WHERE UsuarioId=@userId AND EliminadoEnUTC IS NULL;');
}
async function setActive(userId, active, scope) {
  const sql = database.getSql(), req = await request(scope);
  await req.input('userId', sql.Int, Number(userId)).input('active', sql.Bit, active)
    .query('UPDATE dbo.UsuarioSistema SET Activo=@active WHERE UsuarioId=@userId AND EliminadoEnUTC IS NULL;');
}
async function revokeSessions(userId, scope) {
  await (await request(scope)).input('userId', database.getSql().Int, Number(userId))
    .query('DELETE FROM dbo.SesionUsuario WHERE UsuarioId=@userId;');
}
async function resumeLeader(userId, scope) {
  await (await request(scope)).input('userId', database.getSql().Int, Number(userId)).query(`
    UPDATE dbo.LiderModuloProduccion SET AsignadoEnUTC=SYSUTCDATETIME() WHERE UsuarioId=@userId;
    UPDATE dbo.ResponsablePreparacionExterna SET AsignadoEnUTC=SYSUTCDATETIME() WHERE UsuarioLiderId=@userId;`);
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
async function createSession(userId, tokenHash, scope, expectedUser = null) {
  const sql = database.getSql(), req = await request(scope);
  req.input('userId', sql.Int, Number(userId)).input('hash', sql.Char(64), tokenHash)
    .input('expectedRole', sql.VarChar(30), expectedUser?.role || null)
    .input('expectedUsername', sql.VarChar(80), expectedUser?.username || null)
    .input('expectedPasswordHash', sql.VarChar(255), expectedUser?.passwordHash || null);
  // Session and its notices succeed together. An existing bootstrap transaction owns its commit.
  await req.query(`SET XACT_ABORT ON;
    DECLARE @ownTransaction bit=CASE WHEN @@TRANCOUNT=0 THEN 1 ELSE 0 END;
    IF @ownTransaction=1 BEGIN TRANSACTION;
    BEGIN TRY
      -- Serialize against account changes after password verification and before issuing a session.
      IF NOT EXISTS(SELECT 1 FROM dbo.UsuarioSistema WITH(UPDLOCK,HOLDLOCK)
        WHERE UsuarioId=@userId AND Activo=1 AND EliminadoEnUTC IS NULL
          AND (@expectedRole IS NULL OR Rol=@expectedRole)
          AND (@expectedUsername IS NULL OR Usuario=@expectedUsername)
          AND (@expectedPasswordHash IS NULL OR ContrasenaHash=@expectedPasswordHash))
        THROW 50002,'Los datos de acceso cambiaron.',1;
      DELETE FROM dbo.SesionUsuario WHERE ExpiraEn<=SYSUTCDATETIME() OR UltimoAccesoEn<=DATEADD(minute,-30,SYSUTCDATETIME());
      INSERT dbo.SesionUsuario(TokenHash,UsuarioId,ExpiraEn) VALUES(@hash,@userId,DATEADD(hour,8,SYSUTCDATETIME()));
      INSERT dbo.NotificacionAccesoUsuario(UsuarioDestinoId,UsuarioOrigenId,NombreUsuario,Rol)
      SELECT recipient.UsuarioId,source.UsuarioId,source.Nombre,source.Rol
      FROM dbo.UsuarioSistema recipient CROSS JOIN dbo.UsuarioSistema source
      WHERE source.UsuarioId=@userId AND recipient.UsuarioId<>@userId
        AND recipient.Activo=1 AND recipient.EliminadoEnUTC IS NULL
        AND recipient.Rol IN ('admin','administrativos');
      IF @ownTransaction=1 COMMIT;
    END TRY
    BEGIN CATCH
      IF @ownTransaction=1 AND XACT_STATE()<>0 ROLLBACK;
      THROW;
    END CATCH;`);
}
async function findSession(tokenHash) {
  const sql = database.getSql(), req = await request();
  req.input('hash', sql.Char(64), tokenHash);
  return (await req.query(`DECLARE @matched TABLE(id varchar(20),name nvarchar(150),username varchar(80),role varchar(30),active bit);
    UPDATE s SET UltimoAccesoEn=SYSUTCDATETIME()
    OUTPUT CONVERT(varchar(20),u.UsuarioId) AS id,u.Nombre AS name,u.Usuario AS username,u.Rol AS role,u.Activo AS active
    INTO @matched
    FROM dbo.SesionUsuario s JOIN dbo.UsuarioSistema u ON u.UsuarioId=s.UsuarioId
    WHERE s.TokenHash=@hash AND u.Activo=1 AND u.EliminadoEnUTC IS NULL AND s.ExpiraEn>SYSUTCDATETIME()
    AND s.UltimoAccesoEn>DATEADD(minute,-30,SYSUTCDATETIME());
    SELECT id,name,username,role,active FROM @matched;`)).recordset[0] || null;
}
async function removeSession(tokenHash) {
  const sql = database.getSql(), req = await request();
  await req.input('hash', sql.Char(64), tokenHash).query('DELETE FROM dbo.SesionUsuario WHERE TokenHash=@hash;');
}
module.exports = { hasUsers, findUser, usernameOwner, users, userById, activeAdministrators, userTransaction, removeUser, restoreUser, updateUser, changePassword, setActive, revokeSessions, resumeLeader, createUser, bootstrap, createSession, findSession, removeSession };
