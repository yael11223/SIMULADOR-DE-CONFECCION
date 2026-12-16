/*
 SACOP: marca comercial del estilo.
 Autor: Yael Aldemar Lila Lara. Fecha: 2026-12-16.
 Campo opcional; conserva los estilos y sus relaciones existentes.
*/
USE [SACOP];
SET XACT_ABORT ON;
BEGIN TRY
 BEGIN TRANSACTION;
 IF COL_LENGTH(N'dbo.Estilo',N'Marca') IS NULL
  ALTER TABLE dbo.Estilo ADD Marca nvarchar(100) NULL;
 COMMIT;
END TRY
BEGIN CATCH
 IF @@TRANCOUNT>0 ROLLBACK;
 THROW;
END CATCH;
