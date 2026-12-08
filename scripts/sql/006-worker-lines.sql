USE [SACOP];
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.OperarioLinea',N'U') IS NULL
BEGIN
 CREATE TABLE dbo.OperarioLinea (
  OperarioId int NOT NULL REFERENCES dbo.Operario(OperarioId),
  ModuloId int NOT NULL REFERENCES dbo.Modulo(ModuloId),
  Activa bit NOT NULL DEFAULT 1,
  PRIMARY KEY(OperarioId,ModuloId)
 );
 -- Copy a previous single-line reference once. Subsequent migrations must
 -- respect memberships explicitly removed through the new controls.
 INSERT dbo.OperarioLinea(OperarioId,ModuloId,Activa)
 SELECT OperarioId,ModuloId,1 FROM dbo.Operario WHERE ModuloId IS NOT NULL;
END;
COMMIT;
