USE [SACOP];
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.AreaProduccion',N'U') IS NULL
CREATE TABLE dbo.AreaProduccion (AreaId int IDENTITY PRIMARY KEY,Nombre nvarchar(120) NOT NULL UNIQUE,Activo bit NOT NULL DEFAULT 1);
IF COL_LENGTH(N'dbo.Modulo',N'AreaId') IS NULL
ALTER TABLE dbo.Modulo ADD AreaId int NULL CONSTRAINT FK_Modulo_AreaProduccion REFERENCES dbo.AreaProduccion(AreaId);
IF COL_LENGTH(N'dbo.Operacion',N'AreaId') IS NULL
ALTER TABLE dbo.Operacion ADD AreaId int NULL CONSTRAINT FK_Operacion_AreaProduccion REFERENCES dbo.AreaProduccion(AreaId);
COMMIT;
GO
USE [SACOP];
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.JornadaProduccion',N'U') IS NULL
CREATE TABLE dbo.JornadaProduccion (
 JornadaId bigint IDENTITY PRIMARY KEY,Fecha date NOT NULL,Nombre nvarchar(100) NOT NULL,
 MinutosNetos decimal(12,4) NOT NULL CHECK(MinutosNetos>0 AND MinutosNetos<=1440),
 Activa bit NOT NULL DEFAULT 1,UNIQUE(Fecha,Nombre)
);
IF OBJECT_ID(N'dbo.DisponibilidadIndividual',N'U') IS NULL
CREATE TABLE dbo.DisponibilidadIndividual (
 JornadaId bigint NOT NULL REFERENCES dbo.JornadaProduccion(JornadaId),OperarioId int NOT NULL REFERENCES dbo.Operario(OperarioId),
 MinutosDisponibles decimal(12,4) NOT NULL CHECK(MinutosDisponibles>=0 AND MinutosDisponibles<=1440),
 Ausente bit NOT NULL DEFAULT 0,CHECK(Ausente=0 OR MinutosDisponibles=0),PRIMARY KEY(JornadaId,OperarioId)
);
IF OBJECT_ID(N'dbo.OrdenDiaria',N'U') IS NULL
CREATE TABLE dbo.OrdenDiaria (
 OrdenDiariaId bigint IDENTITY PRIMARY KEY,JornadaId bigint NOT NULL REFERENCES dbo.JornadaProduccion(JornadaId),
 EstiloId int NOT NULL REFERENCES dbo.Estilo(EstiloId),CantidadPrendas int NOT NULL CHECK(CantidadPrendas>0),
 Activa bit NOT NULL DEFAULT 1,CreadaEn datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),UNIQUE(OrdenDiariaId,JornadaId)
);
IF OBJECT_ID(N'dbo.OrdenDiariaModulo',N'U') IS NULL
CREATE TABLE dbo.OrdenDiariaModulo (
 OrdenDiariaId bigint NOT NULL REFERENCES dbo.OrdenDiaria(OrdenDiariaId),ModuloId int NOT NULL REFERENCES dbo.Modulo(ModuloId),
 Activa bit NOT NULL DEFAULT 1,PRIMARY KEY(OrdenDiariaId,ModuloId)
);
IF OBJECT_ID(N'dbo.RutaOperacionDiaria',N'U') IS NULL
BEGIN
 CREATE TABLE dbo.RutaOperacionDiaria (
  RutaId bigint IDENTITY PRIMARY KEY,OrdenDiariaId bigint NOT NULL,EstiloOperacionId int NOT NULL,
  OperacionId int NOT NULL,ModuloId int NOT NULL,Activa bit NOT NULL DEFAULT 1,
  FOREIGN KEY(OrdenDiariaId,ModuloId) REFERENCES dbo.OrdenDiariaModulo(OrdenDiariaId,ModuloId),
  FOREIGN KEY(EstiloOperacionId,OperacionId) REFERENCES dbo.EstiloOperacion(EstiloOperacionId,OperacionId),
  UNIQUE(RutaId,OperacionId)
 );
 CREATE UNIQUE INDEX UX_RutaOperacionDiaria_Activa ON dbo.RutaOperacionDiaria(OrdenDiariaId,EstiloOperacionId) WHERE Activa=1;
END;
IF OBJECT_ID(N'dbo.AsignacionDiaria',N'U') IS NULL
CREATE TABLE dbo.AsignacionDiaria (
 AsignacionDiariaId bigint IDENTITY PRIMARY KEY,RutaId bigint NOT NULL,OperacionId int NOT NULL,
 OperarioId int NOT NULL,CantidadUnidades bigint NULL CHECK(CantidadUnidades>=0),
 MinutosAsignados decimal(12,4) NULL CHECK(MinutosAsignados>=0 AND MinutosAsignados<=1440),Activa bit NOT NULL DEFAULT 1,
 FOREIGN KEY(RutaId,OperacionId) REFERENCES dbo.RutaOperacionDiaria(RutaId,OperacionId),
 FOREIGN KEY(OperarioId,OperacionId) REFERENCES dbo.HabilidadOperario(OperarioId,OperacionId),UNIQUE(RutaId,OperarioId)
);
IF OBJECT_ID(N'dbo.DistribucionManoObra',N'U') IS NULL
CREATE TABLE dbo.DistribucionManoObra (
 JornadaId bigint NOT NULL,OrdenDiariaId bigint NOT NULL,ModuloId int NOT NULL,OperarioId int NOT NULL,
 MinutosConsiderados decimal(12,4) NOT NULL CHECK(MinutosConsiderados>=0 AND MinutosConsiderados<=1440),
 FOREIGN KEY(OrdenDiariaId,JornadaId) REFERENCES dbo.OrdenDiaria(OrdenDiariaId,JornadaId),
 FOREIGN KEY(OrdenDiariaId,ModuloId) REFERENCES dbo.OrdenDiariaModulo(OrdenDiariaId,ModuloId),
 FOREIGN KEY(JornadaId,OperarioId) REFERENCES dbo.DisponibilidadIndividual(JornadaId,OperarioId),
 PRIMARY KEY(OrdenDiariaId,ModuloId,OperarioId)
);
IF OBJECT_ID(N'dbo.AutorizacionApoyo',N'U') IS NULL
CREATE TABLE dbo.AutorizacionApoyo (
 JornadaId bigint NOT NULL REFERENCES dbo.JornadaProduccion(JornadaId),OperarioId int NOT NULL REFERENCES dbo.Operario(OperarioId),
 ModuloId int NOT NULL REFERENCES dbo.Modulo(ModuloId),Autorizado bit NOT NULL DEFAULT 0,
 PRIMARY KEY(JornadaId,OperarioId,ModuloId)
);
IF OBJECT_ID(N'dbo.AnalisisJornada',N'U') IS NULL
CREATE TABLE dbo.AnalisisJornada (
 AnalisisJornadaId bigint IDENTITY PRIMARY KEY,JornadaId bigint NOT NULL REFERENCES dbo.JornadaProduccion(JornadaId),
 VersionCalculo varchar(40) NOT NULL,HuellaEntrada char(64) NOT NULL UNIQUE,
 Tipo varchar(20) NOT NULL CHECK(Tipo IN('BASE','ESCENARIO')),NombreEscenario nvarchar(120) NULL,
 Estado varchar(20) NOT NULL CHECK(Estado IN('COMPLETO','PARCIAL')),
 EntradaJSON nvarchar(max) NOT NULL CHECK(ISJSON(EntradaJSON)=1),ResultadoJSON nvarchar(max) NOT NULL CHECK(ISJSON(ResultadoJSON)=1),
 CreadoEn datetime2 NOT NULL DEFAULT SYSUTCDATETIME()
);
IF OBJECT_ID(N'dbo.AnalisisJornadaOrden',N'U') IS NULL
CREATE TABLE dbo.AnalisisJornadaOrden (
 AnalisisJornadaId bigint NOT NULL REFERENCES dbo.AnalisisJornada(AnalisisJornadaId),
 OrdenDiariaId bigint NOT NULL REFERENCES dbo.OrdenDiaria(OrdenDiariaId),PRIMARY KEY(AnalisisJornadaId,OrdenDiariaId)
);
IF OBJECT_ID(N'dbo.ResultadoJornadaOperario',N'U') IS NULL
CREATE TABLE dbo.ResultadoJornadaOperario (
 AnalisisJornadaId bigint NOT NULL REFERENCES dbo.AnalisisJornada(AnalisisJornadaId),OperarioId int NOT NULL REFERENCES dbo.Operario(OperarioId),
 DatosJSON nvarchar(max) NOT NULL CHECK(ISJSON(DatosJSON)=1),PRIMARY KEY(AnalisisJornadaId,OperarioId)
);
IF OBJECT_ID(N'dbo.ResultadoJornadaOperacion',N'U') IS NULL
CREATE TABLE dbo.ResultadoJornadaOperacion (
 ResultadoJornadaOperacionId bigint IDENTITY PRIMARY KEY,AnalisisJornadaId bigint NOT NULL REFERENCES dbo.AnalisisJornada(AnalisisJornadaId),
 OrdenDiariaId bigint NOT NULL REFERENCES dbo.OrdenDiaria(OrdenDiariaId),EstiloOperacionId int NOT NULL REFERENCES dbo.EstiloOperacion(EstiloOperacionId),
 ModuloId int NULL REFERENCES dbo.Modulo(ModuloId),DatosJSON nvarchar(max) NOT NULL CHECK(ISJSON(DatosJSON)=1),
 UNIQUE(AnalisisJornadaId,OrdenDiariaId,EstiloOperacionId)
);
IF OBJECT_ID(N'dbo.ResultadoJornadaModulo',N'U') IS NULL
CREATE TABLE dbo.ResultadoJornadaModulo (
 AnalisisJornadaId bigint NOT NULL REFERENCES dbo.AnalisisJornada(AnalisisJornadaId),ModuloId int NOT NULL REFERENCES dbo.Modulo(ModuloId),
 DatosJSON nvarchar(max) NOT NULL CHECK(ISJSON(DatosJSON)=1),PRIMARY KEY(AnalisisJornadaId,ModuloId)
);
COMMIT;
GO
USE [SACOP];
SET XACT_ABORT ON;
BEGIN TRANSACTION;
-- Initial production structure requested by the project; no people, styles,
-- efficiencies, daily orders or example production are inserted.
IF NOT EXISTS(SELECT 1 FROM dbo.AreaProduccion WHERE Nombre=N'Preparación delantero') INSERT dbo.AreaProduccion(Nombre) VALUES(N'Preparación delantero');
IF NOT EXISTS(SELECT 1 FROM dbo.AreaProduccion WHERE Nombre=N'Preparación trasero') INSERT dbo.AreaProduccion(Nombre) VALUES(N'Preparación trasero');
IF NOT EXISTS(SELECT 1 FROM dbo.AreaProduccion WHERE Nombre=N'Ensamble') INSERT dbo.AreaProduccion(Nombre) VALUES(N'Ensamble');
-- Production modules are configured independently in migration 004.

UPDATE o SET AreaId=m.AreaId FROM dbo.Operacion o JOIN dbo.Modulo m ON m.ModuloId=o.ModuloId WHERE o.AreaId IS NULL AND m.AreaId IS NOT NULL;
COMMIT;
