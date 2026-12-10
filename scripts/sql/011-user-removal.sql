USE [SACOP];
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF COL_LENGTH(N'dbo.UsuarioSistema', N'EliminadoEnUTC') IS NULL
 ALTER TABLE dbo.UsuarioSistema ADD EliminadoEnUTC datetime2(3) NULL;
-- Retain identities referenced by production reports; no account is removed here.
COMMIT;
