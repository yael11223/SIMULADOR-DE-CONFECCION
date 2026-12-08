USE [SACOP];
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.OperacionLineaOperario',N'U') IS NULL
 CREATE TABLE dbo.OperacionLineaOperario (
  ModuloId int NOT NULL,
  OperacionId int NOT NULL,
  OperarioId int NOT NULL,
  Activa bit NOT NULL DEFAULT 1,
  PRIMARY KEY(ModuloId,OperacionId,OperarioId),
  FOREIGN KEY(OperarioId,ModuloId) REFERENCES dbo.OperarioLinea(OperarioId,ModuloId),
  FOREIGN KEY(OperarioId,OperacionId) REFERENCES dbo.HabilidadOperario(OperarioId,OperacionId)
 );
-- No automatic assignments: a natural skill or a line membership does not
-- select the same worker for an operation in another line.
COMMIT;
