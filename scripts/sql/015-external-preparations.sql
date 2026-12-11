/*
 SACOP: Preparaciones externas y responsables de captura por orden y línea.
 Autor: Yael Aldemar Lila Lara.
 Conserva operaciones, SAM, estilos, habilidades y capturas existentes.
*/
USE [SACOP];
SET XACT_ABORT ON;
SET NOCOUNT ON;
BEGIN TRANSACTION;
IF COL_LENGTH(N'dbo.AreaProduccion',N'EsPreparacionExterna') IS NULL
 ALTER TABLE dbo.AreaProduccion ADD EsPreparacionExterna bit NOT NULL
 CONSTRAINT DF_AreaProduccion_EsPreparacionExterna DEFAULT(0) WITH VALUES;
COMMIT;
GO
SET XACT_ABORT ON;
SET NOCOUNT ON;
BEGIN TRANSACTION;
DECLARE @ExternalId int;
SELECT @ExternalId=AreaId FROM dbo.AreaProduccion WHERE EsPreparacionExterna=1;
IF @ExternalId IS NULL
BEGIN
 SELECT @ExternalId=MIN(AreaId) FROM dbo.AreaProduccion WHERE Nombre=N'Preparaciones externas';
 IF @ExternalId IS NULL
 BEGIN
  INSERT dbo.AreaProduccion(Nombre,Activo,EsPreparacionExterna) VALUES(N'Preparaciones externas',1,1);
  SET @ExternalId=CONVERT(int,SCOPE_IDENTITY());
 END
 ELSE UPDATE dbo.AreaProduccion SET EsPreparacionExterna=1,Activo=1 WHERE AreaId=@ExternalId;
END;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.AreaProduccion') AND name=N'UX_AreaProduccion_PreparacionExterna')
 CREATE UNIQUE INDEX UX_AreaProduccion_PreparacionExterna ON dbo.AreaProduccion(EsPreparacionExterna) WHERE EsPreparacionExterna=1;
-- Only the previously unclassified operations move to the named module.
UPDATE dbo.Operacion SET AreaId=@ExternalId WHERE AreaId IS NULL;
IF OBJECT_ID(N'dbo.ResponsablePreparacionExterna',N'U') IS NULL
 CREATE TABLE dbo.ResponsablePreparacionExterna(
  OrdenDiariaId bigint NOT NULL REFERENCES dbo.OrdenDiaria(OrdenDiariaId),
  EstiloOperacionId int NOT NULL REFERENCES dbo.EstiloOperacion(EstiloOperacionId),
  LineaId int NOT NULL REFERENCES dbo.Modulo(ModuloId),
  UsuarioLiderId int NULL REFERENCES dbo.UsuarioSistema(UsuarioId),
  AsignadoPor int NOT NULL REFERENCES dbo.UsuarioSistema(UsuarioId),
  AsignadoEnUTC datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
  FechaUltimaModificacion datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
  PRIMARY KEY(OrdenDiariaId,EstiloOperacionId,LineaId)
 );
COMMIT;
GO
DECLARE @Trigger sysname=N'TR_ResponsablePreparacionExterna_'+CONVERT(nvarchar(12),OBJECT_ID(N'dbo.ResponsablePreparacionExterna'))+N'_FechaUltimaModificacion';
DECLARE @Statement nvarchar(max)=N'CREATE OR ALTER TRIGGER dbo.'+QUOTENAME(@Trigger)+N'
ON dbo.ResponsablePreparacionExterna AFTER UPDATE AS
BEGIN
 -- Autor: Yael Aldemar Lila Lara. Mantiene la fecha UTC de las filas modificadas.
 IF ROWCOUNT_BIG()=0 RETURN;
 SET NOCOUNT ON;
 IF TRIGGER_NESTLEVEL(OBJECT_ID(N''dbo.'+@Trigger+N'''),''AFTER'',''DML'')>1 RETURN;
 UPDATE target SET FechaUltimaModificacion=SYSUTCDATETIME()
 FROM dbo.ResponsablePreparacionExterna target JOIN inserted changed
 ON changed.OrdenDiariaId=target.OrdenDiariaId AND changed.EstiloOperacionId=target.EstiloOperacionId AND changed.LineaId=target.LineaId;
END;';
EXEC sys.sp_executesql @Statement;
