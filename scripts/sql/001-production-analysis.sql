USE [master];
IF DB_ID(N'SACOP') IS NULL EXEC(N'CREATE DATABASE [SACOP];');
GO
USE [SACOP];
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID(N'dbo.Modulo', N'U') IS NULL
CREATE TABLE dbo.Modulo (
  ModuloId int IDENTITY PRIMARY KEY,
  Nombre nvarchar(120) NOT NULL UNIQUE,
  Activo bit NOT NULL DEFAULT 1
);
IF OBJECT_ID(N'dbo.Estilo', N'U') IS NULL
CREATE TABLE dbo.Estilo (
  EstiloId int IDENTITY PRIMARY KEY,
  Codigo nvarchar(60) NOT NULL UNIQUE,
  Nombre nvarchar(160) NOT NULL,
  Descripcion nvarchar(1000) NULL,
  Activo bit NOT NULL DEFAULT 1
);
IF OBJECT_ID(N'dbo.Operacion', N'U') IS NULL
CREATE TABLE dbo.Operacion (
  OperacionId int IDENTITY PRIMARY KEY,
  Codigo nvarchar(60) NOT NULL UNIQUE,
  Nombre nvarchar(200) NOT NULL,
  Descripcion nvarchar(1000) NULL,
  SAMPorPieza decimal(18,8) NULL CHECK (SAMPorPieza > 0),
  ModuloId int NULL REFERENCES dbo.Modulo(ModuloId),
  Activo bit NOT NULL DEFAULT 1
);
IF OBJECT_ID(N'dbo.EstiloOperacion', N'U') IS NULL
CREATE TABLE dbo.EstiloOperacion (
  EstiloOperacionId int IDENTITY PRIMARY KEY,
  EstiloId int NOT NULL REFERENCES dbo.Estilo(EstiloId),
  OperacionId int NOT NULL REFERENCES dbo.Operacion(OperacionId),
  Secuencia int NOT NULL CHECK (Secuencia > 0),
  EjecucionesPorPrenda int NOT NULL DEFAULT 1 CHECK (EjecucionesPorPrenda > 0),
  Activo bit NOT NULL DEFAULT 1,
  UNIQUE (EstiloId, Secuencia),
  UNIQUE (EstiloId, OperacionId),
  UNIQUE (EstiloOperacionId, OperacionId)
);
IF OBJECT_ID(N'dbo.Operario', N'U') IS NULL
CREATE TABLE dbo.Operario (
  OperarioId int IDENTITY PRIMARY KEY,
  NumeroEmpleado nvarchar(30) NOT NULL UNIQUE,
  Nombre nvarchar(100) NOT NULL,
  ApellidoPaterno nvarchar(100) NOT NULL,
  ApellidoMaterno nvarchar(100) NULL,
  ModuloId int NULL REFERENCES dbo.Modulo(ModuloId),
  Activo bit NOT NULL DEFAULT 1
);
IF OBJECT_ID(N'dbo.HabilidadOperario', N'U') IS NULL
CREATE TABLE dbo.HabilidadOperario (
  OperarioId int NOT NULL REFERENCES dbo.Operario(OperarioId),
  OperacionId int NOT NULL REFERENCES dbo.Operacion(OperacionId),
  EficienciaActual decimal(12,6) NULL CHECK (EficienciaActual >= 0),
  EsNatural bit NOT NULL DEFAULT 0,
  Activa bit NOT NULL DEFAULT 1,
  PRIMARY KEY (OperarioId, OperacionId)
);
IF OBJECT_ID(N'dbo.TareaProduccion', N'U') IS NULL
CREATE TABLE dbo.TareaProduccion (
  TareaId bigint IDENTITY PRIMARY KEY,
  EstiloId int NOT NULL REFERENCES dbo.Estilo(EstiloId),
  ModuloId int NULL REFERENCES dbo.Modulo(ModuloId),
  CantidadPrendas int NOT NULL CHECK (CantidadPrendas > 0),
  MinutosDisponibles decimal(12,4) NOT NULL CHECK (MinutosDisponibles > 0 AND MinutosDisponibles <= 1440),
  FechaProduccion date NOT NULL,
  CreadaEn datetime2 NOT NULL DEFAULT SYSUTCDATETIME()
);
IF OBJECT_ID(N'dbo.AsignacionOperacion', N'U') IS NULL
CREATE TABLE dbo.AsignacionOperacion (
  AsignacionId bigint IDENTITY PRIMARY KEY,
  TareaId bigint NOT NULL REFERENCES dbo.TareaProduccion(TareaId),
  EstiloOperacionId int NOT NULL,
  OperacionId int NOT NULL,
  OperarioId int NOT NULL,
  CantidadUnidades bigint NULL CHECK (CantidadUnidades >= 0),
  FOREIGN KEY (EstiloOperacionId, OperacionId) REFERENCES dbo.EstiloOperacion(EstiloOperacionId, OperacionId),
  FOREIGN KEY (OperarioId, OperacionId) REFERENCES dbo.HabilidadOperario(OperarioId, OperacionId),
  UNIQUE (TareaId, EstiloOperacionId, OperarioId)
);
IF OBJECT_ID(N'dbo.AnalisisProduccion', N'U') IS NULL
CREATE TABLE dbo.AnalisisProduccion (
  AnalisisId bigint IDENTITY PRIMARY KEY,
  TareaId bigint NOT NULL REFERENCES dbo.TareaProduccion(TareaId),
  VersionCalculo varchar(40) NOT NULL,
  HuellaEntrada char(64) NOT NULL UNIQUE,
  Estado varchar(20) NOT NULL CHECK (Estado IN ('COMPLETO','PARCIAL')),
  EntradaJSON nvarchar(max) NOT NULL CHECK (ISJSON(EntradaJSON)=1),
  ResultadoJSON nvarchar(max) NOT NULL CHECK (ISJSON(ResultadoJSON)=1),
  CreadoEn datetime2 NOT NULL DEFAULT SYSUTCDATETIME()
);
IF OBJECT_ID(N'dbo.ResultadoOperario', N'U') IS NULL
CREATE TABLE dbo.ResultadoOperario (
  AnalisisId bigint NOT NULL REFERENCES dbo.AnalisisProduccion(AnalisisId),
  OperarioId int NOT NULL REFERENCES dbo.Operario(OperarioId),
  DatosJSON nvarchar(max) NOT NULL CHECK (ISJSON(DatosJSON)=1),
  PRIMARY KEY (AnalisisId, OperarioId)
);
IF OBJECT_ID(N'dbo.ResultadoOperacion', N'U') IS NULL
CREATE TABLE dbo.ResultadoOperacion (
  AnalisisId bigint NOT NULL REFERENCES dbo.AnalisisProduccion(AnalisisId),
  EstiloOperacionId int NOT NULL REFERENCES dbo.EstiloOperacion(EstiloOperacionId),
  DatosJSON nvarchar(max) NOT NULL CHECK (ISJSON(DatosJSON)=1),
  PRIMARY KEY (AnalisisId, EstiloOperacionId)
);
IF OBJECT_ID(N'dbo.ResultadoModulo', N'U') IS NULL
CREATE TABLE dbo.ResultadoModulo (
  ResultadoModuloId bigint IDENTITY PRIMARY KEY,
  AnalisisId bigint NOT NULL REFERENCES dbo.AnalisisProduccion(AnalisisId),
  ModuloId int NULL REFERENCES dbo.Modulo(ModuloId),
  DatosJSON nvarchar(max) NOT NULL CHECK (ISJSON(DatosJSON)=1),
  UNIQUE (AnalisisId, ModuloId)
);
COMMIT;
