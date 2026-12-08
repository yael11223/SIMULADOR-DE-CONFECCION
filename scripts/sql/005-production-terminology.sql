USE [SACOP];
SET XACT_ABORT ON;
BEGIN TRANSACTION;
-- Display terminology only. IDs, relationships and historical results remain.
UPDATE dbo.Modulo SET Nombre=N'Línea 1'
 WHERE Nombre=N'Módulo 1' AND NOT EXISTS(SELECT 1 FROM dbo.Modulo WHERE Nombre=N'Línea 1');
UPDATE dbo.Modulo SET Nombre=N'Línea 2'
 WHERE Nombre=N'Módulo 2' AND NOT EXISTS(SELECT 1 FROM dbo.Modulo WHERE Nombre=N'Línea 2');
COMMIT;
