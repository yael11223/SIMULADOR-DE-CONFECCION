const database = require('../config/database');

async function forUser(userId) {
  const req = (await database.getPool()).request();
  req.input('user', database.getSql().Int, Number(userId));
  const result = await req.query(`DECLARE @last bigint=COALESCE((SELECT MAX(NotificacionId) FROM dbo.NotificacionAccesoUsuario WHERE UsuarioDestinoId=@user),0);
    SELECT TOP(50) CONVERT(varchar(20),NotificacionId) AS id,
    NombreUsuario AS name,Rol AS role,CONVERT(varchar(33),CreadoEnUTC,126)+'Z' AS createdAt,
    CONVERT(bit,CASE WHEN LeidoEnUTC IS NULL THEN 0 ELSE 1 END) AS seen
    FROM dbo.NotificacionAccesoUsuario WHERE UsuarioDestinoId=@user AND NotificacionId<=@last
    ORDER BY CASE WHEN LeidoEnUTC IS NULL THEN 0 ELSE 1 END,NotificacionId DESC;
    SELECT COUNT_BIG(CASE WHEN LeidoEnUTC IS NULL THEN 1 END) AS unread,
      CONVERT(varchar(20),@last) AS lastId
    FROM dbo.NotificacionAccesoUsuario WHERE UsuarioDestinoId=@user AND NotificacionId<=@last;`);
  return { rows: result.recordsets[0], unread: Number(result.recordsets[1][0].unread), lastId: result.recordsets[1][0].lastId };
}
async function read(userId, noticeId = null, throughId = null) {
  const sql = database.getSql(), req = (await database.getPool()).request();
  req.input('user', sql.Int, Number(userId)).input('notice', sql.BigInt, noticeId).input('through', sql.BigInt, throughId);
  // Scope every read to its recipient, including the mark-all action.
  const result = await req.query(`UPDATE dbo.NotificacionAccesoUsuario SET LeidoEnUTC=SYSUTCDATETIME()
    WHERE UsuarioDestinoId=@user AND (@notice IS NULL OR NotificacionId=@notice)
      AND (@through IS NULL OR NotificacionId<=@through) AND LeidoEnUTC IS NULL;
    SELECT CONVERT(bit,CASE WHEN @notice IS NULL OR EXISTS(
      SELECT 1 FROM dbo.NotificacionAccesoUsuario WHERE UsuarioDestinoId=@user AND NotificacionId=@notice
    ) THEN 1 ELSE 0 END) AS found;`);
  return Boolean(result.recordset[0].found);
}
module.exports = { forUser, read };
