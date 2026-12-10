USE [SACOP];
SET XACT_ABORT ON;
BEGIN TRANSACTION;
-- Retain all existing reports, including older reports without a defined line.
-- The same operation/order/cut may have a separate report in each line.
IF COL_LENGTH(N'dbo.CapturaProduccion', N'CapturaId') IS NULL
 ALTER TABLE dbo.CapturaProduccion ADD CapturaId bigint IDENTITY(1,1) NOT NULL;
DECLARE @pk sysname;
SELECT @pk=k.name FROM sys.key_constraints k WHERE k.parent_object_id=OBJECT_ID(N'dbo.CapturaProduccion') AND k.type='PK'
 AND EXISTS(SELECT 1 FROM sys.index_columns ic JOIN sys.columns c ON c.object_id=ic.object_id AND c.column_id=ic.column_id
 WHERE ic.object_id=k.parent_object_id AND ic.index_id=k.unique_index_id AND ic.key_ordinal>0 AND c.name<>N'CapturaId');
IF @pk IS NOT NULL
BEGIN
 DECLARE @drop nvarchar(1000)=N'ALTER TABLE dbo.CapturaProduccion DROP CONSTRAINT '+QUOTENAME(@pk);
 EXEC sys.sp_executesql @drop;
END;
IF NOT EXISTS(SELECT 1 FROM sys.key_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.CapturaProduccion') AND type='PK')
 EXEC(N'ALTER TABLE dbo.CapturaProduccion ADD CONSTRAINT PK_CapturaProduccion_Id PRIMARY KEY(CapturaId)');
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.CapturaProduccion') AND name=N'UX_CapturaProduccion_PorLinea')
 CREATE UNIQUE INDEX UX_CapturaProduccion_PorLinea ON dbo.CapturaProduccion(CorteId,OrdenDiariaId,EstiloOperacionId,LineaId);
COMMIT;
