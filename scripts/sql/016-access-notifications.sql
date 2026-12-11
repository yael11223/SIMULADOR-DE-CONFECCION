/*
 SACOP: avisos de inicio de sesión y lectura independiente por destinatario.
 Autor: Yael Aldemar Lila Lara.
 No almacena contraseñas, tokens ni direcciones de red.
*/
USE [SACOP];
SET XACT_ABORT ON;
SET NOCOUNT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.NotificacionAccesoUsuario',N'U') IS NULL
BEGIN
 CREATE TABLE dbo.NotificacionAccesoUsuario(
  NotificacionId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
  UsuarioDestinoId int NOT NULL REFERENCES dbo.UsuarioSistema(UsuarioId),
  UsuarioOrigenId int NOT NULL REFERENCES dbo.UsuarioSistema(UsuarioId),
  NombreUsuario nvarchar(150) NOT NULL,
  Rol varchar(30) NOT NULL,
  CreadoEnUTC datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
  LeidoEnUTC datetime2(3) NULL,
  FechaUltimaModificacion datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT CK_NotificacionAcceso_Destino CHECK(UsuarioDestinoId<>UsuarioOrigenId)
 );
 CREATE INDEX IX_NotificacionAcceso_Destino ON dbo.NotificacionAccesoUsuario(UsuarioDestinoId,LeidoEnUTC,NotificacionId DESC);
END;
COMMIT;
GO
DECLARE @Trigger sysname=N'TR_NotificacionAccesoUsuario_'+CONVERT(nvarchar(12),OBJECT_ID(N'dbo.NotificacionAccesoUsuario'))+N'_FechaUltimaModificacion';
DECLARE @Statement nvarchar(max)=N'CREATE OR ALTER TRIGGER dbo.'+QUOTENAME(@Trigger)+N'
ON dbo.NotificacionAccesoUsuario AFTER UPDATE AS
BEGIN
 -- Autor: Yael Aldemar Lila Lara. Actualiza la fecha UTC de los avisos modificados.
 IF ROWCOUNT_BIG()=0 RETURN;
 SET NOCOUNT ON;
 IF TRIGGER_NESTLEVEL(OBJECT_ID(N''dbo.'+@Trigger+N'''),''AFTER'',''DML'')>1 RETURN;
 UPDATE target SET FechaUltimaModificacion=SYSUTCDATETIME()
 FROM dbo.NotificacionAccesoUsuario target JOIN inserted changed ON changed.NotificacionId=target.NotificacionId;
END;';
EXEC sys.sp_executesql @Statement;
