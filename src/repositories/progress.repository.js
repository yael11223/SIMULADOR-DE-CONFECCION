const database = require('../config/database');
const request = async scope => scope ? new (database.getSql().Request)(scope) : (await database.getPool()).request();
const id = (req, name, value) => req.input(name, database.getSql().VarChar(20), value == null ? null : String(value));
const utc = value => new Date(value).toISOString().slice(0, -1);
async function lock(scope, resource) {
  await new (database.getSql().Request)(scope).input('resource', database.getSql().NVarChar(255), resource)
    .query("DECLARE @r int;EXEC @r=sys.sp_getapplock @Resource=@resource,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;IF @r<0 THROW 50001,'Captura ocupada.',1;");
}
async function transaction(dayId, action) {
  const sql = database.getSql(), scope = new sql.Transaction(await database.getPool());
  await scope.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    await lock(scope, 'SACOP:production-progress');
    if (dayId) await lock(scope, 'SACOP:day:' + dayId);
    const result = await action(scope); await scope.commit(); return result;
  } catch (error) { try { await scope.rollback(); } catch {} throw error; }
}
async function days(scope) {
  return (await (await request(scope)).query(`SELECT CONVERT(varchar(20),j.JornadaId) AS id,j.Nombre AS name,
    CONVERT(char(10),j.Fecha,23) AS planningDate,CONVERT(varchar(80),j.MinutosNetos) AS minutes
    FROM dbo.JornadaProduccion j WHERE j.Activa=1 AND EXISTS(SELECT 1 FROM dbo.OrdenDiaria o WHERE o.JornadaId=j.JornadaId AND o.Activa=1)
    ORDER BY j.JornadaId DESC;`)).recordset;
}
async function modules(scope) {
  return (await (await request(scope)).query('SELECT CONVERT(varchar(20),AreaId) AS id,Nombre AS name,Activo AS active,EsPreparacionExterna AS [external] FROM dbo.AreaProduccion ORDER BY AreaId;')).recordset;
}
async function lines(scope) {
  return (await (await request(scope)).query('SELECT CONVERT(varchar(20),ModuloId) AS id,Nombre AS name,Activo AS active FROM dbo.Modulo WHERE Activo=1 ORDER BY ModuloId;')).recordset;
}
async function leaders(scope) {
  return (await (await request(scope)).query(`SELECT CONVERT(varchar(20),u.UsuarioId) AS userId,u.Nombre AS name,
    CONVERT(varchar(20),l.AreaId) AS moduleId,a.Nombre AS moduleName,CONVERT(varchar(20),l.LineaId) AS lineId,m.Nombre AS lineName,CONVERT(varchar(33),l.AsignadoEnUTC,126)+'Z' AS assignedAt
    FROM dbo.LiderModuloProduccion l JOIN dbo.UsuarioSistema u ON u.UsuarioId=l.UsuarioId
    JOIN dbo.AreaProduccion a ON a.AreaId=l.AreaId LEFT JOIN dbo.Modulo m ON m.ModuloId=l.LineaId WHERE u.Activo=1 AND u.Rol='lideres-linea' AND a.Activo=1 AND (l.LineaId IS NULL OR m.Activo=1);`)).recordset;
}
async function user(userId, scope) {
  const req = await request(scope); id(req, 'user', userId);
  return (await req.query(`SELECT CONVERT(varchar(20),u.UsuarioId) AS id,u.Nombre AS name,u.Rol AS role,u.Activo AS active,
    CONVERT(varchar(20),l.AreaId) AS moduleId,CONVERT(varchar(20),l.LineaId) AS lineId FROM dbo.UsuarioSistema u LEFT JOIN dbo.LiderModuloProduccion l ON l.UsuarioId=u.UsuarioId WHERE u.UsuarioId=@user;`)).recordset[0] || null;
}
async function saveModule(scope, userId, moduleId, actorId, lineId=null) {
  const req = await request(scope); id(req, 'user', userId); id(req, 'module', moduleId); id(req, 'actor', actorId);id(req,'line',lineId);
  await req.query(`IF @module IS NULL DELETE FROM dbo.LiderModuloProduccion WHERE UsuarioId=@user;
    ELSE IF EXISTS(SELECT 1 FROM dbo.LiderModuloProduccion WHERE UsuarioId=@user)
      UPDATE dbo.LiderModuloProduccion SET AreaId=@module,LineaId=@line,AsignadoPor=@actor,AsignadoEnUTC=SYSUTCDATETIME() WHERE UsuarioId=@user AND (AreaId<>@module OR ISNULL(LineaId,0)<>ISNULL(CONVERT(int,@line),0));
    ELSE INSERT dbo.LiderModuloProduccion(UsuarioId,AreaId,LineaId,AsignadoPor) VALUES(@user,@module,@line,@actor);`);
}
async function periods(dayId, date, scope) {
  const req = await request(scope); id(req, 'day', dayId); req.input('date', database.getSql().Date, date);
  return (await req.query(`SELECT CONVERT(varchar(20),CorteId) AS id,Numero AS number,
    CONVERT(varchar(33),AperturaUTC,126)+'Z' AS opensAt,CONVERT(varchar(33),CierreUTC,126)+'Z' AS closesAt,
    CONVERT(varchar(80),MinutosJornada) AS duration,EsCierre AS final
    FROM dbo.CorteProduccion WHERE JornadaId=@day AND FechaCaptura=@date ORDER BY Numero;`)).recordset;
}
async function createPeriods(scope, dayId, date, periods) {
  const sql = database.getSql();
  for (const row of periods) {
    const req = await request(scope); id(req, 'day', dayId);
    req.input('date', sql.Date, date).input('number', sql.SmallInt, row.number).input('open', sql.VarChar(30), utc(row.opensAt))
      .input('close', sql.VarChar(30), utc(row.closesAt)).input('minutes', sql.VarChar(80), row.duration).input('final', sql.Bit, row.final);
    await req.query(`INSERT dbo.CorteProduccion(JornadaId,FechaCaptura,Numero,AperturaUTC,CierreUTC,MinutosJornada,EsCierre)
      VALUES(@day,@date,@number,CONVERT(datetime2(3),@open,126),CONVERT(datetime2(3),@close,126),CONVERT(decimal(12,4),@minutes),@final);`);
  }
}
async function captures(dayId, date, scope) {
  const req = await request(scope); id(req, 'day', dayId); req.input('date', database.getSql().Date, date);
  return (await req.query(`SELECT CONVERT(varchar(20),c.CorteId) AS periodId,p.Numero AS periodNumber,
    CONVERT(varchar(20),c.OrdenDiariaId) AS orderId,CONVERT(varchar(20),c.EstiloOperacionId) AS styleOperationId,
    CONVERT(varchar(20),c.AreaId) AS moduleId,CONVERT(varchar(20),c.LineaId) AS lineId,
    CONVERT(varchar(20),c.CantidadPrendas) AS quantity,CONVERT(varchar(20),c.Version) AS version,
    CONVERT(varchar(20),c.UsuarioId) AS userId,u.Nombre AS capturedBy,c.OperariosJSON AS workersJSON,
    CONVERT(varchar(33),c.ActualizadoEnUTC,126)+'Z' AS updatedAt,c.CapturadaEnVentana AS onTime,
    CONVERT(varchar(20),c.AutorizacionId) AS authorizationId,a.Motivo AS authorizationReason,au.Nombre AS authorizedBy,
    CONVERT(varchar(33),a.AutorizadoEnUTC,126)+'Z' AS authorizedAt,CONVERT(varchar(33),a.VenceEnUTC,126)+'Z' AS authorizationExpiresAt
    FROM dbo.CapturaProduccion c JOIN dbo.CorteProduccion p ON p.CorteId=c.CorteId JOIN dbo.UsuarioSistema u ON u.UsuarioId=c.UsuarioId
    LEFT JOIN dbo.AutorizacionCapturaExtemporanea a ON a.AutorizacionId=c.AutorizacionId LEFT JOIN dbo.UsuarioSistema au ON au.UsuarioId=a.AutorizadoPor
    WHERE p.JornadaId=@day AND p.FechaCaptura=@date ORDER BY p.Numero,c.LineaId,c.OrdenDiariaId,c.EstiloOperacionId;`)).recordset;
}
async function saveCapture(scope, periodId, row, actorId) {
  const sql = database.getSql(), req = await request(scope);
  for (const [name, value] of Object.entries({ period: periodId, order: row.orderId, operation: row.styleOperationId, module: row.moduleId, line: row.lineId, user: actorId, version: row.version, quantity: row.quantity, authorization: row.authorizationId })) id(req, name, value);
  req.input('workers', sql.NVarChar(sql.MAX), JSON.stringify(row.workers));
  if (row.version == null) {
    await req.query(`INSERT dbo.CapturaProduccion(CorteId,OrdenDiariaId,EstiloOperacionId,AreaId,LineaId,UsuarioId,CantidadPrendas,OperariosJSON,AutorizacionId,CapturadaEnVentana)
      VALUES(@period,@order,@operation,@module,@line,@user,@quantity,@workers,@authorization,CASE WHEN @authorization IS NULL THEN 1 ELSE 0 END);`);
  } else {
    const result = await req.query(`UPDATE dbo.CapturaProduccion SET AreaId=@module,LineaId=@line,UsuarioId=@user,
      CantidadPrendas=@quantity,OperariosJSON=@workers,AutorizacionId=@authorization,Version=Version+1,ActualizadoEnUTC=SYSUTCDATETIME()
      WHERE CorteId=@period AND OrdenDiariaId=@order AND EstiloOperacionId=@operation AND LineaId=@line AND Version=@version;SELECT @@ROWCOUNT AS changed;`);
    if (!result.recordset[0].changed) throw Object.assign(new Error('La captura cambió en otra ventana. Actualiza antes de guardar.'), { status: 409 });
  }
}
async function lateAuthorizations(dayId, date, scope) {
  const req = await request(scope); id(req, 'day', dayId); req.input('date', database.getSql().Date, date);
  return (await req.query(`SELECT CONVERT(varchar(20),a.AutorizacionId) AS id,CONVERT(varchar(20),a.CorteId) AS periodId,
    CONVERT(varchar(20),a.AreaId) AS moduleId,CONVERT(varchar(20),a.LineaId) AS lineId,
    CONVERT(varchar(20),a.AutorizadoPor) AS authorizedById,u.Nombre AS authorizedBy,a.Motivo AS reason,
    CONVERT(varchar(33),a.AutorizadoEnUTC,126)+'Z' AS authorizedAt,CONVERT(varchar(33),a.VenceEnUTC,126)+'Z' AS expiresAt
    FROM dbo.AutorizacionCapturaExtemporanea a JOIN dbo.CorteProduccion p ON p.CorteId=a.CorteId JOIN dbo.UsuarioSistema u ON u.UsuarioId=a.AutorizadoPor
    WHERE p.JornadaId=@day AND p.FechaCaptura=@date ORDER BY a.AutorizacionId DESC;`)).recordset;
}
async function saveLateAuthorization(scope, value, actorId) {
  const req = await request(scope), sql = database.getSql();
  for (const [name, item] of Object.entries({ period: value.periodId, module: value.moduleId, line: value.lineId, actor: actorId })) id(req, name, item);
  req.input('reason', sql.NVarChar(500), value.reason).input('authorized', sql.VarChar(30), utc(value.authorizedAt)).input('expires', sql.VarChar(30), utc(value.expiresAt));
  await req.query(`INSERT dbo.AutorizacionCapturaExtemporanea(CorteId,AreaId,LineaId,AutorizadoPor,Motivo,AutorizadoEnUTC,VenceEnUTC)
    VALUES(@period,@module,@line,@actor,@reason,CONVERT(datetime2(3),@authorized,126),CONVERT(datetime2(3),@expires,126));`);
}
async function findAlert(scope, date, userId, opensAt) {
  const sql = database.getSql(), req = await request(scope); id(req, 'user', userId);
  req.input('date', sql.Date, date).input('open', sql.VarChar(30), utc(opensAt));
  return (await req.query(`SELECT CONVERT(varchar(20),AlertaId) AS id FROM dbo.AlertaCorteProduccion
    WHERE UsuarioLiderId=@user AND FechaCaptura=@date AND AperturaUTC=CONVERT(datetime2(3),@open,126);`)).recordset[0] || null;
}
async function alertCount(scope, date, userId) {
  const req = await request(scope); id(req, 'user', userId); req.input('date', database.getSql().Date, date);
  return (await req.query('SELECT COUNT(*) AS total FROM dbo.AlertaCorteProduccion WHERE UsuarioLiderId=@user AND FechaCaptura=@date;')).recordset[0].total;
}
async function insertAlert(scope, value) {
  const sql = database.getSql(), req = await request(scope);
  for (const [name, number] of Object.entries({ period: value.periodId, user: value.userId, module: value.moduleId })) id(req, name, number);
  req.input('date', sql.Date, value.date).input('open', sql.VarChar(30), utc(value.opensAt)).input('number', sql.Int, value.ordinal)
    .input('escalated', sql.Bit, value.ordinal >= 3).input('missing', sql.NVarChar(sql.MAX), JSON.stringify(value.missing));
  await req.query(`INSERT dbo.AlertaCorteProduccion(CorteId,FechaCaptura,AperturaUTC,UsuarioLiderId,AreaId,NumeroFaltaDia,Escalada,FaltantesJSON)
    VALUES(@period,@date,CONVERT(datetime2(3),@open,126),@user,@module,@number,@escalated,@missing);`);
}
async function alerts(date, actor, scope) {
  const sql = database.getSql(), req = await request(scope); id(req, 'actor', actor.id);
  req.input('date', sql.Date, date).input('admin', sql.Bit, actor.role === 'admin');
  return (await req.query(`SELECT CONVERT(varchar(20),a.AlertaId) AS id,CONVERT(varchar(20),p.JornadaId) AS dayId,
    CONVERT(char(10),a.FechaCaptura,23) AS date,CONVERT(varchar(20),a.UsuarioLiderId) AS leaderId,u.Nombre AS leaderName,
    CONVERT(varchar(20),a.AreaId) AS moduleId,m.Nombre AS moduleName,p.Numero AS periodNumber,p.EsCierre AS final,
    CONVERT(varchar(33),p.AperturaUTC,126)+'Z' AS opensAt,CONVERT(varchar(33),p.CierreUTC,126)+'Z' AS closesAt,
    a.NumeroFaltaDia AS ordinal,a.Escalada AS escalated,a.FaltantesJSON AS missingJSON,
    CASE WHEN l.AlertaId IS NULL THEN 0 ELSE 1 END AS seen
    FROM dbo.AlertaCorteProduccion a JOIN dbo.CorteProduccion p ON p.CorteId=a.CorteId
    JOIN dbo.UsuarioSistema u ON u.UsuarioId=a.UsuarioLiderId JOIN dbo.AreaProduccion m ON m.AreaId=a.AreaId
    LEFT JOIN dbo.LecturaAlertaCorteProduccion l ON l.AlertaId=a.AlertaId AND l.UsuarioId=@actor
    WHERE a.FechaCaptura=@date AND (@admin=0 OR a.Escalada=1) ORDER BY p.AperturaUTC DESC,a.AlertaId DESC;`)).recordset;
}
async function alertById(alertId, scope) {
  const req = await request(scope); id(req, 'alert', alertId);
  return (await req.query('SELECT Escalada AS escalated FROM dbo.AlertaCorteProduccion WHERE AlertaId=@alert;')).recordset[0] || null;
}
async function readAlert(scope, alertId, userId) {
  const req = await request(scope); id(req, 'alert', alertId); id(req, 'user', userId);
  await req.query(`IF NOT EXISTS(SELECT 1 FROM dbo.LecturaAlertaCorteProduccion WHERE AlertaId=@alert AND UsuarioId=@user)
    INSERT dbo.LecturaAlertaCorteProduccion(AlertaId,UsuarioId) VALUES(@alert,@user);`);
}
module.exports = { transaction, lockDay: (scope, dayId) => lock(scope, 'SACOP:day:' + dayId), days, modules, lines, leaders, user, saveModule, periods, createPeriods, captures, saveCapture, lateAuthorizations, saveLateAuthorization, findAlert, alertCount, insertAlert, alerts, alertById, readAlert };
