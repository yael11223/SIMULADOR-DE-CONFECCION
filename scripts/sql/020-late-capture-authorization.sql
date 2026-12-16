/*
 SACOP: autorizaciones de captura fuera de horario por bihorario, modulo y linea.
 Autor: Yael Aldemar Lila Lara. Fecha: 2026-12-16.
 Conserva los horarios, las capturas y las alertas existentes.
 Las capturas anteriores se realizaron dentro de la ventana original obligatoria.
*/
USE [SACOP];
SET XACT_ABORT ON;
BEGIN TRY
 BEGIN TRANSACTION;
 IF OBJECT_ID(N'dbo.AutorizacionCapturaExtemporanea',N'U') IS NULL
 BEGIN
  CREATE TABLE dbo.AutorizacionCapturaExtemporanea (
   AutorizacionId bigint IDENTITY NOT NULL CONSTRAINT PK_AutorizacionCapturaExtemporanea PRIMARY KEY,
   CorteId bigint NOT NULL REFERENCES dbo.CorteProduccion(CorteId),
   AreaId int NOT NULL REFERENCES dbo.AreaProduccion(AreaId),
   LineaId int NOT NULL REFERENCES dbo.Modulo(ModuloId),
   AutorizadoPor int NOT NULL REFERENCES dbo.UsuarioSistema(UsuarioId),
   Motivo nvarchar(500) NOT NULL CHECK(LEN(LTRIM(RTRIM(Motivo)))>=3),
   AutorizadoEnUTC datetime2(3) NOT NULL,
   VenceEnUTC datetime2(3) NOT NULL,
   FechaUltimaModificacion datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
   CONSTRAINT CK_AutorizacionCapturaExtemporanea_Duracion CHECK(VenceEnUTC=DATEADD(minute,10,AutorizadoEnUTC))
  );
  CREATE INDEX IX_AutorizacionCapturaExtemporanea_Corte
   ON dbo.AutorizacionCapturaExtemporanea(CorteId,AreaId,LineaId,AutorizacionId DESC);
 END;
 IF COL_LENGTH(N'dbo.CapturaProduccion',N'AutorizacionId') IS NULL
  ALTER TABLE dbo.CapturaProduccion ADD AutorizacionId bigint NULL
   CONSTRAINT FK_CapturaProduccion_Autorizacion REFERENCES dbo.AutorizacionCapturaExtemporanea(AutorizacionId);
 IF COL_LENGTH(N'dbo.CapturaProduccion',N'CapturadaEnVentana') IS NULL
  ALTER TABLE dbo.CapturaProduccion ADD CapturadaEnVentana bit NOT NULL
   CONSTRAINT DF_CapturaProduccion_CapturadaEnVentana DEFAULT (1) WITH VALUES;

 EXEC sys.sp_executesql N'CREATE OR ALTER TRIGGER dbo.TR_AutorizacionCapturaExtemporanea_FechaUltimaModificacion
 ON dbo.AutorizacionCapturaExtemporanea AFTER UPDATE AS
 BEGIN
  -- Autor: Yael Aldemar Lila Lara. Actualiza la fecha UTC de las filas modificadas.
  IF ROWCOUNT_BIG()=0 RETURN;
  SET NOCOUNT ON;
  IF TRIGGER_NESTLEVEL(OBJECT_ID(N''dbo.TR_AutorizacionCapturaExtemporanea_FechaUltimaModificacion''),''AFTER'',''DML'')>1 RETURN;
  UPDATE target SET FechaUltimaModificacion=SYSUTCDATETIME()
  FROM dbo.AutorizacionCapturaExtemporanea target JOIN inserted changed ON changed.AutorizacionId=target.AutorizacionId;
 END;';
 COMMIT;
END TRY
BEGIN CATCH
 IF @@TRANCOUNT>0 ROLLBACK;
 THROW;
END CATCH;
