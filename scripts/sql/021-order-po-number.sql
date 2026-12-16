/*
 SACOP: ID de PO capturado por el usuario, unico en todo el sistema.
 Autor: Yael Aldemar Lila Lara. Fecha: 2026-12-16.
 Conserva claves internas, secuencias, asignaciones e historial. No inventa folios.
*/
USE [SACOP];
SET XACT_ABORT ON;
BEGIN TRY
 BEGIN TRANSACTION;
 IF COL_LENGTH(N'dbo.OrdenDiaria',N'FolioPO') IS NULL
  ALTER TABLE dbo.OrdenDiaria ADD FolioPO nvarchar(50) COLLATE Latin1_General_100_CI_AS NULL;
 IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.OrdenDiaria') AND name=N'UX_OrdenDiaria_FolioPO')
  EXEC sys.sp_executesql N'CREATE UNIQUE INDEX UX_OrdenDiaria_FolioPO ON dbo.OrdenDiaria(FolioPO) WHERE FolioPO IS NOT NULL;';
 COMMIT;
END TRY
BEGIN CATCH
 IF @@TRANCOUNT>0 ROLLBACK;
 THROW;
END CATCH;
