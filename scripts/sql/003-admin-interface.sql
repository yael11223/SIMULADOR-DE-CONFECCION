USE [SACOP];
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF COL_LENGTH(N'dbo.Operario',N'AreaId') IS NULL
ALTER TABLE dbo.Operario ADD AreaId int NULL CONSTRAINT FK_Operario_AreaProduccion REFERENCES dbo.AreaProduccion(AreaId);
IF OBJECT_ID(N'dbo.ImportacionDatos',N'U') IS NULL
CREATE TABLE dbo.ImportacionDatos(
 ImportacionId bigint IDENTITY PRIMARY KEY,
 Tipo varchar(30) NOT NULL,
 Huella char(64) NOT NULL UNIQUE,
 ResumenJSON nvarchar(max) NOT NULL CHECK(ISJSON(ResumenJSON)=1),
 CreadaEn datetime2 NOT NULL DEFAULT SYSUTCDATETIME()
);
COMMIT;
GO
USE [SACOP];
UPDATE o SET AreaId=m.AreaId
 FROM dbo.Operario o JOIN dbo.Modulo m ON m.ModuloId=o.ModuloId
 WHERE o.AreaId IS NULL AND m.AreaId IS NOT NULL;
