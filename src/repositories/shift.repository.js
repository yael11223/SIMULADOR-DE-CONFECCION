const database = require('../config/database');
const request = async scope => scope ? new (database.getSql().Request)(scope) : (await database.getPool()).request();
const id = (req, name, value) => req.input(name, database.getSql().VarChar(20), String(value));
const dated = async (dayId, date, scope) => { const req = await request(scope); id(req, 'day', dayId); return req.input('date', database.getSql().Date, date); };
const utc = value => value.toISOString().slice(0, -1);

async function calendar(dayId, date, scope) {
  const row = (await (await dated(dayId, date, scope)).query('SELECT Version AS version,ConfiguracionJSON AS config FROM dbo.CalendarioProduccion WHERE JornadaId=@day AND Fecha=@date;')).recordset[0];
  return row ? { version: row.version, config: JSON.parse(row.config) } : null;
}
async function hasCalendar(dayId, scope) {
  const req=await request(scope);id(req,'day',dayId);
  return (await req.query('SELECT TOP(1) 1 AS present FROM dbo.CalendarioProduccion WHERE JornadaId=@day;')).recordset.length>0;
}
async function calendarUsage(dayId, date, scope) {
  const result = await (await dated(dayId, date, scope)).query(`SELECT CONVERT(varchar(20),p.CorteId) AS id,p.Numero AS number,
    CONVERT(varchar(33),p.AperturaUTC,126)+'Z' AS opensAt,CONVERT(varchar(33),p.CierreUTC,126)+'Z' AS closesAt,
    (SELECT COUNT(*) FROM dbo.CapturaProduccion c WHERE c.CorteId=p.CorteId) AS captures,
    (SELECT COUNT(*) FROM dbo.AlertaCorteProduccion a WHERE a.CorteId=p.CorteId) AS alerts,
    (SELECT COUNT(*) FROM dbo.AutorizacionCapturaExtemporanea a WHERE a.CorteId=p.CorteId) AS authorizations
    FROM dbo.CorteProduccion p WHERE p.JornadaId=@day AND p.FechaCaptura=@date ORDER BY p.Numero;
    SELECT COUNT(*) AS reports FROM dbo.ResumenFinJornada WHERE JornadaId=@day AND Fecha=@date;`);
  return { periods: result.recordsets[0], reports: Number(result.recordsets[1][0].reports) };
}
async function deleteCalendar(dayId, date, scope) {
  await (await dated(dayId, date, scope)).query(`DELETE FROM dbo.CorteProduccion WHERE JornadaId=@day AND FechaCaptura=@date;
    DELETE FROM dbo.CalendarioProduccion WHERE JornadaId=@day AND Fecha=@date;`);
}
async function saveCalendar(dayId, date, config, userId, scope) {
  const req = await dated(dayId, date, scope); id(req, 'user', userId); req.input('json', database.getSql().NVarChar(database.getSql().MAX), JSON.stringify(config));
  await req.query(`UPDATE dbo.CalendarioProduccion SET ConfiguracionJSON=@json,Version=Version+1,UsuarioId=@user,ActualizadoEnUTC=SYSUTCDATETIME() WHERE JornadaId=@day AND Fecha=@date;
    IF @@ROWCOUNT=0 INSERT dbo.CalendarioProduccion(JornadaId,Fecha,ConfiguracionJSON,UsuarioId) VALUES(@day,@date,@json,@user);`);
}
async function replacePeriods(dayId, date, periods, scope) {
  const req = await dated(dayId, date, scope); req.input('count', database.getSql().Int, periods.length);
  await req.query('DELETE FROM dbo.CorteProduccion WHERE JornadaId=@day AND FechaCaptura=@date AND Numero>@count;');
  for (const period of periods) {
    const next = await dated(dayId, date, scope), sql = database.getSql();
    next.input('number', sql.Int, period.number).input('open', sql.VarChar(30), period.opensAt.slice(0, -1)).input('close', sql.VarChar(30), period.closesAt.slice(0, -1)).input('final', sql.Bit, period.final);
    await next.query(`UPDATE dbo.CorteProduccion SET AperturaUTC=CONVERT(datetime2(3),@open,126),CierreUTC=CONVERT(datetime2(3),@close,126),EsCierre=@final,MinutosJornada=675 WHERE JornadaId=@day AND FechaCaptura=@date AND Numero=@number;
      IF @@ROWCOUNT=0 INSERT dbo.CorteProduccion(JornadaId,FechaCaptura,Numero,AperturaUTC,CierreUTC,MinutosJornada,EsCierre) VALUES(@day,@date,@number,CONVERT(datetime2(3),@open,126),CONVERT(datetime2(3),@close,126),675,@final);`);
  }
}
async function normalizeLabor(dayId, scope) {
  const req = await request(scope); id(req, 'day', dayId);
  await req.query('UPDATE dbo.JornadaProduccion SET MinutosNetos=675 WHERE JornadaId=@day;UPDATE dbo.DisponibilidadIndividual SET MinutosDisponibles=675 WHERE JornadaId=@day AND Ausente=0 AND MinutosDisponibles>=675;');
}
async function deadlines(dayId, scope) {
  const req = await request(scope); id(req, 'day', dayId);
  return (await req.query('SELECT CONVERT(varchar(20),c.OrdenDiariaId) AS orderId,CONVERT(char(10),c.FechaCompromiso,23) AS date FROM dbo.CompromisoOrdenProduccion c JOIN dbo.OrdenDiaria o ON o.OrdenDiariaId=c.OrdenDiariaId WHERE o.JornadaId=@day;')).recordset;
}
async function saveDeadline(orderId, date, userId, scope) {
  const req = await request(scope); id(req, 'order', orderId); id(req, 'user', userId); req.input('date', database.getSql().Date, date);
  await req.query(`UPDATE dbo.CompromisoOrdenProduccion SET FechaCompromiso=@date,UsuarioId=@user,ActualizadoEnUTC=SYSUTCDATETIME() WHERE OrdenDiariaId=@order;
    IF @@ROWCOUNT=0 INSERT dbo.CompromisoOrdenProduccion(OrdenDiariaId,FechaCompromiso,UsuarioId) VALUES(@order,@date,@user);`);
}
async function closures(dayId, scope) {
  const req = await request(scope); id(req, 'day', dayId);
  return (await req.query(`SELECT CONVERT(varchar(20),c.CierreId) AS id,CONVERT(varchar(20),c.OrdenDiariaId) AS orderId,c.Estado AS state,
    CONVERT(char(10),c.FechaCompromiso,23) AS deadline,CONVERT(varchar(33),c.ConcluidaEnUTC,126)+'Z' AS closedAt,u.Nombre AS closedBy,c.ResumenJSON AS json
    FROM dbo.CierreOrdenProduccion c JOIN dbo.OrdenDiaria o ON o.OrdenDiariaId=c.OrdenDiariaId JOIN dbo.UsuarioSistema u ON u.UsuarioId=c.UsuarioId WHERE o.JornadaId=@day ORDER BY c.ConcluidaEnUTC DESC,c.CierreId DESC;`)).recordset.map(row => ({ ...row, summary: JSON.parse(row.json), json: undefined }));
}
async function closeOrder(orderId, deadline, state, summary, userId, now, scope) {
  const req = await request(scope), sql = database.getSql(); id(req, 'order', orderId); id(req, 'user', userId);
  req.input('date', sql.Date, deadline).input('state', sql.VarChar(30), state).input('json', sql.NVarChar(sql.MAX), JSON.stringify(summary)).input('now', sql.VarChar(30), utc(now));
  await req.query(`INSERT dbo.CierreOrdenProduccion(OrdenDiariaId,FechaCompromiso,Estado,ResumenJSON,UsuarioId,ConcluidaEnUTC) VALUES(@order,@date,@state,@json,@user,CONVERT(datetime2(3),@now,126));UPDATE dbo.OrdenDiaria SET Activa=0,EnEspera=0 WHERE OrdenDiariaId=@order;`);
}
async function dayReport(dayId, date, scope) {
  return (await (await dated(dayId, date, scope)).query('SELECT CONVERT(varchar(20),ResumenId) AS id FROM dbo.ResumenFinJornada WHERE JornadaId=@day AND Fecha=@date;')).recordset[0] || null;
}
async function saveDayReport(dayId, date, summary, now, scope) {
  const req = await dated(dayId, date, scope), sql = database.getSql();
  req.input('json', sql.NVarChar(sql.MAX), JSON.stringify(summary)).input('now', sql.VarChar(30), utc(now));
  await req.query('INSERT dbo.ResumenFinJornada(JornadaId,Fecha,ResumenJSON,GeneradoEnUTC) VALUES(@day,@date,@json,CONVERT(datetime2(3),@now,126));');
}
async function dayReports(date, userId) {
  const req = await request(); id(req, 'user', userId); req.input('date', database.getSql().Date, date || null);
  return (await req.query(`SELECT CONVERT(varchar(20),r.ResumenId) AS id,CONVERT(varchar(20),r.JornadaId) AS dayId,j.Nombre AS dayName,CONVERT(char(10),r.Fecha,23) AS date,r.ResumenJSON AS json,
    CASE WHEN l.ResumenId IS NULL THEN 0 ELSE 1 END AS seen FROM dbo.ResumenFinJornada r JOIN dbo.JornadaProduccion j ON j.JornadaId=r.JornadaId LEFT JOIN dbo.LecturaResumenFinJornada l ON l.ResumenId=r.ResumenId AND l.UsuarioId=@user
    WHERE (@date IS NULL AND l.ResumenId IS NULL OR r.Fecha=@date) ORDER BY r.Fecha DESC,r.ResumenId DESC;`)).recordset.map(row => ({ ...row, seen: Boolean(row.seen), summary: JSON.parse(row.json), json: undefined }));
}
async function readDayReport(reportId, userId, scope) {
  const req = await request(scope); id(req, 'report', reportId); id(req, 'user', userId);
  await req.query('IF EXISTS(SELECT 1 FROM dbo.ResumenFinJornada WHERE ResumenId=@report) AND NOT EXISTS(SELECT 1 FROM dbo.LecturaResumenFinJornada WHERE ResumenId=@report AND UsuarioId=@user) INSERT dbo.LecturaResumenFinJornada(ResumenId,UsuarioId) VALUES(@report,@user);');
}
module.exports = { calendar, hasCalendar, calendarUsage, deleteCalendar, saveCalendar, replacePeriods, normalizeLabor, deadlines, saveDeadline, closures, closeOrder, dayReport, saveDayReport, dayReports, readDayReport };
