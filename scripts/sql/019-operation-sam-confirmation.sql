/*
 SACOP: identificacion de SAM provisionales pendientes de confirmacion.
 Autor: Yael Aldemar Lila Lara. Fecha: 2026-12-16.
 Conserva los valores SAM existentes y permite usarlos como estimaciones.
*/
USE [SACOP];
SET XACT_ABORT ON;
BEGIN TRY
 BEGIN TRANSACTION;
 IF COL_LENGTH(N'dbo.Operacion',N'SAMPorConfirmar') IS NULL
  ALTER TABLE dbo.Operacion ADD SAMPorConfirmar bit NOT NULL
   CONSTRAINT DF_Operacion_SAMPorConfirmar DEFAULT (0) WITH VALUES;
 COMMIT;
END TRY
BEGIN CATCH
 IF @@TRANCOUNT>0 ROLLBACK;
 THROW;
END CATCH;
