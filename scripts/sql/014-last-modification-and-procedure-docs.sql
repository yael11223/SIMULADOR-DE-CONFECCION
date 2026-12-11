/*
  SACOP: fecha de última modificación y documentación de procedimientos.
  Autor de la modificación y documentación: Yael Aldemar Lila Lara.
  Fecha: 2026-12-10.
  Las fechas se registran en UTC. Los registros anteriores se inicializan con
  la fecha de esta migración; no se reconstruye su historial de modificaciones.
*/
USE [SACOP];
SET XACT_ABORT ON;
SET NOCOUNT ON;

BEGIN TRY
 BEGIN TRANSACTION;

 IF EXISTS (
  SELECT 1 FROM sys.tables t
  WHERE t.is_ms_shipped=0 AND (t.is_memory_optimized=1 OR t.temporal_type<>0
   OR NOT EXISTS (SELECT 1 FROM sys.indexes i WHERE i.object_id=t.object_id AND i.is_primary_key=1))
 ) THROW 50001,'Revisa las tablas sin clave primaria, temporales o en memoria antes de aplicar la fecha de modificacion.',1;

 DECLARE @Schema sysname,@Table sysname,@ObjectId int,@Qualified nvarchar(517),
  @Default sysname,@Trigger sysname,@Join nvarchar(max),@Statement nvarchar(max),
  @ColumnId int,@Description nvarchar(2000),@Author nvarchar(150)=N'Yael Aldemar Lila Lara';

 DECLARE table_cursor CURSOR LOCAL FAST_FORWARD FOR
  SELECT s.name,t.name,t.object_id FROM sys.tables t
  JOIN sys.schemas s ON s.schema_id=t.schema_id
  WHERE t.is_ms_shipped=0 ORDER BY s.name,t.name;
 OPEN table_cursor;
 FETCH NEXT FROM table_cursor INTO @Schema,@Table,@ObjectId;
 WHILE @@FETCH_STATUS=0
 BEGIN
  SET @Qualified=QUOTENAME(@Schema)+N'.'+QUOTENAME(@Table);
  SET @Default=N'DF_'+LEFT(@Table,84)+N'_'+CONVERT(nvarchar(12),@ObjectId)+N'_FechaUltimaModificacion';
  SET @Trigger=N'TR_'+LEFT(@Table,84)+N'_'+CONVERT(nvarchar(12),@ObjectId)+N'_FechaUltimaModificacion';

  IF COL_LENGTH(@Qualified,N'FechaUltimaModificacion') IS NULL
  BEGIN
   SET @Statement=N'ALTER TABLE '+@Qualified+N' ADD FechaUltimaModificacion datetime2(3) NOT NULL CONSTRAINT '
    +QUOTENAME(@Default)+N' DEFAULT (SYSUTCDATETIME()) WITH VALUES;';
   EXEC sys.sp_executesql @Statement;
  END;

  IF NOT EXISTS (
   SELECT 1 FROM sys.columns WHERE object_id=@ObjectId AND name=N'FechaUltimaModificacion'
   AND TYPE_NAME(system_type_id)=N'datetime2' AND scale=3 AND is_nullable=0 AND is_computed=0
  ) THROW 50002,'FechaUltimaModificacion debe ser datetime2(3) NOT NULL.',1;

  IF EXISTS (
   SELECT 1 FROM sys.columns WHERE object_id=@ObjectId AND name=N'FechaUltimaModificacion' AND default_object_id=0
  )
  BEGIN
   SET @Statement=N'ALTER TABLE '+@Qualified+N' ADD CONSTRAINT '+QUOTENAME(@Default)
    +N' DEFAULT (SYSUTCDATETIME()) FOR FechaUltimaModificacion;';
   EXEC sys.sp_executesql @Statement;
  END;

  SELECT @Join=STRING_AGG(CONVERT(nvarchar(max),N'target.'+QUOTENAME(c.name)+N'=changed.'+QUOTENAME(c.name)),N' AND ')
   WITHIN GROUP(ORDER BY ic.key_ordinal)
  FROM sys.indexes i
  JOIN sys.index_columns ic ON ic.object_id=i.object_id AND ic.index_id=i.index_id
  JOIN sys.columns c ON c.object_id=ic.object_id AND c.column_id=ic.column_id
  WHERE i.object_id=@ObjectId AND i.is_primary_key=1;

  IF OBJECT_ID(QUOTENAME(@Schema)+N'.'+QUOTENAME(@Trigger)) IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.triggers WHERE object_id=OBJECT_ID(QUOTENAME(@Schema)+N'.'+QUOTENAME(@Trigger)) AND parent_id=@ObjectId)
   THROW 50003,'Existe otro objeto con el nombre reservado para el trigger de modificacion.',1;

  SET @Statement=N'CREATE OR ALTER TRIGGER '+QUOTENAME(@Schema)+N'.'+QUOTENAME(@Trigger)+N'
  ON '+@Qualified+N' AFTER UPDATE
  AS
  BEGIN
   -- Autor: Yael Aldemar Lila Lara.
   -- Actualiza la fecha UTC de todas las filas modificadas, también en lotes.
   IF ROWCOUNT_BIG()=0 RETURN;
   SET NOCOUNT ON;
   IF TRIGGER_NESTLEVEL(OBJECT_ID(N'''+REPLACE(QUOTENAME(@Schema)+N'.'+QUOTENAME(@Trigger),N'''',N'''''')+N'''),''AFTER'',''DML'')>1 RETURN;
   DECLARE @Now datetime2(3)=SYSUTCDATETIME();
   UPDATE target SET FechaUltimaModificacion=@Now
   FROM '+@Qualified+N' target JOIN inserted changed ON '+@Join+N';
  END;';
  EXEC sys.sp_executesql @Statement;

  SELECT @ColumnId=column_id FROM sys.columns WHERE object_id=@ObjectId AND name=N'FechaUltimaModificacion';
  SET @Description=N'Fecha y hora UTC de la última modificación del registro. Se asigna al insertar y se actualiza automáticamente mediante un trigger AFTER UPDATE. Los registros anteriores se inicializan en la primera aplicación de la migración.';
  IF EXISTS (SELECT 1 FROM sys.extended_properties WHERE class=1 AND major_id=@ObjectId AND minor_id=@ColumnId AND name=N'MS_Description')
   EXEC sys.sp_updateextendedproperty @name=N'MS_Description',@value=@Description,@level0type=N'SCHEMA',@level0name=@Schema,@level1type=N'TABLE',@level1name=@Table,@level2type=N'COLUMN',@level2name=N'FechaUltimaModificacion';
  ELSE
   EXEC sys.sp_addextendedproperty @name=N'MS_Description',@value=@Description,@level0type=N'SCHEMA',@level0name=@Schema,@level1type=N'TABLE',@level1name=@Table,@level2type=N'COLUMN',@level2name=N'FechaUltimaModificacion';

  FETCH NEXT FROM table_cursor INTO @Schema,@Table,@ObjectId;
 END;
 CLOSE table_cursor;
 DEALLOCATE table_cursor;

 -- Estos procedimientos fueron generados por las herramientas de diagramas
 -- de Microsoft. Se documenta su función sin cambiar su código ni su autoría.
 DECLARE @Procedures TABLE (Name sysname PRIMARY KEY,Description nvarchar(2000));
 INSERT @Procedures(Name,Description) VALUES
  (N'sp_alterdiagram',N'Actualiza la definición binaria y la versión de un diagrama existente, validando los permisos de su propietario o de un miembro de db_owner.'),
  (N'sp_creatediagram',N'Crea un diagrama en dbo.sysdiagrams con nombre, propietario, versión y definición binaria; valida duplicados y devuelve el identificador generado.'),
  (N'sp_dropdiagram',N'Elimina un diagrama existente después de comprobar que el usuario es su propietario o pertenece a db_owner.'),
  (N'sp_helpdiagramdefinition',N'Devuelve la versión y la definición binaria de un diagrama al propietario o a un usuario con permisos suficientes.'),
  (N'sp_helpdiagrams',N'Lista los diagramas accesibles al usuario, con sus propietarios e identificadores; permite filtrar por nombre y propietario.'),
  (N'sp_renamediagram',N'Cambia el nombre de un diagrama existente, comprobando permisos y que el nuevo nombre no esté ocupado para ese propietario.'),
  (N'sp_upgraddiagrams',N'Prepara o actualiza el soporte de diagramas: crea dbo.sysdiagrams cuando no existe y, si corresponde, migra los diagramas del formato antiguo dtproperties.');

 DECLARE @Procedure sysname,@Property sysname,@Value nvarchar(2000);
 DECLARE procedure_cursor CURSOR LOCAL FAST_FORWARD FOR
  SELECT p.name,d.Description FROM sys.procedures p
  JOIN sys.schemas s ON s.schema_id=p.schema_id
  JOIN @Procedures d ON d.Name=p.name
  WHERE s.name=N'dbo' AND p.is_ms_shipped=0 ORDER BY p.name;
 OPEN procedure_cursor;
 FETCH NEXT FROM procedure_cursor INTO @Procedure,@Description;
 WHILE @@FETCH_STATUS=0
 BEGIN
  SET @ObjectId=OBJECT_ID(N'dbo.'+QUOTENAME(@Procedure));
  DECLARE property_cursor CURSOR LOCAL FAST_FORWARD FOR
   SELECT Name,Value FROM (VALUES
    (N'MS_Description',@Description),
    (N'AutorOriginal',CONVERT(nvarchar(2000),N'Microsoft / herramientas de diagramas de SQL Server')),
    (N'AutorDocumentacion',CONVERT(nvarchar(2000),@Author))
   ) properties(Name,Value);
  OPEN property_cursor;
  FETCH NEXT FROM property_cursor INTO @Property,@Value;
  WHILE @@FETCH_STATUS=0
  BEGIN
   IF EXISTS (SELECT 1 FROM sys.extended_properties WHERE class=1 AND major_id=@ObjectId AND minor_id=0 AND name=@Property)
    EXEC sys.sp_updateextendedproperty @name=@Property,@value=@Value,@level0type=N'SCHEMA',@level0name=N'dbo',@level1type=N'PROCEDURE',@level1name=@Procedure;
   ELSE
    EXEC sys.sp_addextendedproperty @name=@Property,@value=@Value,@level0type=N'SCHEMA',@level0name=N'dbo',@level1type=N'PROCEDURE',@level1name=@Procedure;
   FETCH NEXT FROM property_cursor INTO @Property,@Value;
  END;
  CLOSE property_cursor;
  DEALLOCATE property_cursor;
  FETCH NEXT FROM procedure_cursor INTO @Procedure,@Description;
 END;
 CLOSE procedure_cursor;
 DEALLOCATE procedure_cursor;

 COMMIT;
END TRY
BEGIN CATCH
 IF @@TRANCOUNT>0 ROLLBACK;
 THROW;
END CATCH;
