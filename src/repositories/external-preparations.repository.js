const database = require('../config/database');
const request = async scope => scope ? new (database.getSql().Request)(scope) : (await database.getPool()).request();
const id = (req, name, value) => req.input(name, database.getSql().VarChar(20), value == null ? null : String(value));
async function leaders(scope) {
  return (await (await request(scope)).query(`SELECT CONVERT(varchar(20),UsuarioId) AS userId,Nombre AS name
    FROM dbo.UsuarioSistema WHERE Activo=1 AND EliminadoEnUTC IS NULL AND Rol='lideres-linea' ORDER BY Nombre,UsuarioId;`)).recordset;
}
async function responsibilities(dayId, scope) {
  const req = await request(scope); id(req, 'day', dayId);
  return (await req.query(`SELECT CONVERT(varchar(20),o.JornadaId) AS dayId,
    CONVERT(varchar(20),r.OrdenDiariaId) AS orderId,CONVERT(varchar(20),r.EstiloOperacionId) AS styleOperationId,
    CONVERT(varchar(20),r.LineaId) AS lineId,CONVERT(varchar(20),p.AreaId) AS moduleId,
    CONVERT(varchar(20),r.UsuarioLiderId) AS leaderId,u.Nombre AS leaderName,
    CONVERT(varchar(33),r.AsignadoEnUTC,126)+'Z' AS assignedAt
    FROM dbo.ResponsablePreparacionExterna r JOIN dbo.OrdenDiaria o ON o.OrdenDiariaId=r.OrdenDiariaId
    JOIN dbo.JornadaProduccion j ON j.JornadaId=o.JornadaId
    JOIN dbo.Estilo e ON e.EstiloId=o.EstiloId
    JOIN dbo.EstiloOperacion eo ON eo.EstiloOperacionId=r.EstiloOperacionId AND eo.EstiloId=o.EstiloId
    JOIN dbo.Operacion p ON p.OperacionId=eo.OperacionId JOIN dbo.AreaProduccion a ON a.AreaId=p.AreaId
    JOIN dbo.Modulo l ON l.ModuloId=r.LineaId
    LEFT JOIN dbo.UsuarioSistema u ON u.UsuarioId=r.UsuarioLiderId AND u.Activo=1 AND u.EliminadoEnUTC IS NULL AND u.Rol='lideres-linea'
    WHERE (@day IS NULL OR o.JornadaId=@day) AND o.Activa=1 AND j.Activa=1 AND e.Activo=1 AND eo.Activo=1
      AND p.Activo=1 AND a.Activo=1 AND a.EsPreparacionExterna=1 AND l.Activo=1
      AND EXISTS(SELECT 1 FROM dbo.OrdenDiariaModulo om WHERE om.OrdenDiariaId=o.OrdenDiariaId AND om.ModuloId=r.LineaId AND om.Activa=1)
      -- A new bulk responsibility may use the habitual worker projection until
      -- its first saved route. Progress still matches its actual order/step/line.
      -- A retired or moved saved route must never regain access by this fallback.
      AND (EXISTS(SELECT 1 FROM dbo.RutaOperacionDiaria rd WHERE rd.OrdenDiariaId=o.OrdenDiariaId AND rd.EstiloOperacionId=r.EstiloOperacionId AND rd.ModuloId=r.LineaId AND rd.Activa=1)
        OR NOT EXISTS(SELECT 1 FROM dbo.RutaOperacionDiaria rd WHERE rd.OrdenDiariaId=o.OrdenDiariaId AND rd.EstiloOperacionId=r.EstiloOperacionId))
    ORDER BY r.OrdenDiariaId,r.EstiloOperacionId,r.LineaId;`)).recordset;
}
async function save(scope, value, actorId) {
  const req = await request(scope);
  for (const [name, number] of Object.entries({ order: value.orderId, step: value.styleOperationId, line: value.lineId, leader: value.leaderId, actor: actorId })) id(req, name, number);
  await req.query(`UPDATE dbo.ResponsablePreparacionExterna SET UsuarioLiderId=@leader,AsignadoPor=@actor,
      AsignadoEnUTC=CASE WHEN ISNULL(UsuarioLiderId,0)<>ISNULL(CONVERT(int,@leader),0) THEN SYSUTCDATETIME() ELSE AsignadoEnUTC END
    WHERE OrdenDiariaId=@order AND EstiloOperacionId=@step AND LineaId=@line;
    IF @@ROWCOUNT=0 INSERT dbo.ResponsablePreparacionExterna(OrdenDiariaId,EstiloOperacionId,LineaId,UsuarioLiderId,AsignadoPor)
      VALUES(@order,@step,@line,@leader,@actor);`);
}
module.exports = { leaders, responsibilities, save };
