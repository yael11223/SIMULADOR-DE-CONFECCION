USE [SACOP];
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF COL_LENGTH(N'dbo.LiderModuloProduccion',N'LineaId') IS NULL
 ALTER TABLE dbo.LiderModuloProduccion ADD LineaId int NULL REFERENCES dbo.Modulo(ModuloId);
-- NULL preserves the existing assignment to both lines. No leader is reassigned.
COMMIT;
