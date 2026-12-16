/*
  SACOP: secuencia independiente de PO por línea.
  Autor: Yael Aldemar Lila Lara. Fecha: 2026-12-16.
  Conserva las órdenes y capturas existentes. Una PO en espera no es activa.
*/
USE [SACOP];
SET XACT_ABORT ON;
SET NOCOUNT ON;
BEGIN TRY
 BEGIN TRANSACTION;
 IF OBJECT_ID(N'dbo.SecuenciaPO',N'SO') IS NULL
 BEGIN
  DECLARE @Next bigint=(SELECT ISNULL(MAX(OrdenDiariaId),0)+1 FROM dbo.OrdenDiaria);
  DECLARE @Create nvarchar(300)=N'CREATE SEQUENCE dbo.SecuenciaPO AS bigint START WITH '+CONVERT(nvarchar(20),@Next)+N' INCREMENT BY 1 NO CYCLE;';
  EXEC sys.sp_executesql @Create;
 END;
 IF COL_LENGTH(N'dbo.OrdenDiaria',N'EnEspera') IS NULL
  ALTER TABLE dbo.OrdenDiaria ADD EnEspera bit NOT NULL CONSTRAINT DF_OrdenDiaria_EnEspera DEFAULT (0);
 IF COL_LENGTH(N'dbo.OrdenDiaria',N'SecuenciaProduccion') IS NULL
 BEGIN
  EXEC sys.sp_executesql N'ALTER TABLE dbo.OrdenDiaria ADD SecuenciaProduccion bigint NULL;';
  EXEC sys.sp_executesql N'UPDATE dbo.OrdenDiaria SET SecuenciaProduccion=OrdenDiariaId;';
  EXEC sys.sp_executesql N'ALTER TABLE dbo.OrdenDiaria ALTER COLUMN SecuenciaProduccion bigint NOT NULL;';
  EXEC sys.sp_executesql N'ALTER TABLE dbo.OrdenDiaria ADD CONSTRAINT DF_OrdenDiaria_SecuenciaProduccion DEFAULT (NEXT VALUE FOR dbo.SecuenciaPO) FOR SecuenciaProduccion;';
 END;
 IF COL_LENGTH(N'dbo.OrdenDiaria',N'IniciadaEnUTC') IS NULL
  ALTER TABLE dbo.OrdenDiaria ADD IniciadaEnUTC datetime2(3) NULL;
 IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.OrdenDiaria') AND name=N'CK_OrdenDiaria_SecuenciaEstado')
  EXEC sys.sp_executesql N'ALTER TABLE dbo.OrdenDiaria ADD CONSTRAINT CK_OrdenDiaria_SecuenciaEstado CHECK (Activa=0 OR EnEspera=0);';
 IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.OrdenDiaria') AND name=N'UX_OrdenDiaria_SecuenciaProduccion')
  EXEC sys.sp_executesql N'CREATE UNIQUE INDEX UX_OrdenDiaria_SecuenciaProduccion ON dbo.OrdenDiaria(SecuenciaProduccion);';
 COMMIT;
END TRY
BEGIN CATCH
 IF @@TRANCOUNT>0 ROLLBACK;
 THROW;
END CATCH;
