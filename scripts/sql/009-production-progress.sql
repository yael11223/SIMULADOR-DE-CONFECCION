USE [SACOP];
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.LiderModuloProduccion', N'U') IS NULL
 CREATE TABLE dbo.LiderModuloProduccion (
  UsuarioId int NOT NULL PRIMARY KEY REFERENCES dbo.UsuarioSistema(UsuarioId),
  AreaId int NOT NULL REFERENCES dbo.AreaProduccion(AreaId),
  AsignadoPor int NOT NULL REFERENCES dbo.UsuarioSistema(UsuarioId),
  AsignadoEnUTC datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()
 );
IF OBJECT_ID(N'dbo.CorteProduccion', N'U') IS NULL
BEGIN
 CREATE TABLE dbo.CorteProduccion (
  CorteId bigint IDENTITY NOT NULL PRIMARY KEY,
  JornadaId bigint NOT NULL REFERENCES dbo.JornadaProduccion(JornadaId),
  FechaCaptura date NOT NULL,
  Numero smallint NOT NULL CHECK(Numero>0),
  AperturaUTC datetime2(3) NOT NULL,
  CierreUTC datetime2(3) NOT NULL,
  MinutosJornada decimal(12,4) NOT NULL CHECK(MinutosJornada>0 AND MinutosJornada<=1440),
  EsCierre bit NOT NULL,
  UNIQUE(JornadaId,FechaCaptura,Numero),
  CHECK(CierreUTC=DATEADD(minute,10,AperturaUTC))
 );
 CREATE INDEX IX_CorteProduccion_Fecha ON dbo.CorteProduccion(FechaCaptura,AperturaUTC);
END;
IF OBJECT_ID(N'dbo.CapturaProduccion', N'U') IS NULL
 CREATE TABLE dbo.CapturaProduccion (
  CorteId bigint NOT NULL REFERENCES dbo.CorteProduccion(CorteId),
  OrdenDiariaId bigint NOT NULL REFERENCES dbo.OrdenDiaria(OrdenDiariaId),
  EstiloOperacionId int NOT NULL REFERENCES dbo.EstiloOperacion(EstiloOperacionId),
  AreaId int NOT NULL REFERENCES dbo.AreaProduccion(AreaId),
  LineaId int NULL REFERENCES dbo.Modulo(ModuloId),
  UsuarioId int NOT NULL REFERENCES dbo.UsuarioSistema(UsuarioId),
  CantidadPrendas int NOT NULL CHECK(CantidadPrendas>=0),
  Version int NOT NULL DEFAULT 1 CHECK(Version>0),
  OperariosJSON nvarchar(max) NOT NULL CHECK(ISJSON(OperariosJSON)=1),
  ActualizadoEnUTC datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
  PRIMARY KEY(CorteId,OrdenDiariaId,EstiloOperacionId)
 );
IF OBJECT_ID(N'dbo.AlertaCorteProduccion', N'U') IS NULL
BEGIN
 CREATE TABLE dbo.AlertaCorteProduccion (
  AlertaId bigint IDENTITY NOT NULL PRIMARY KEY,
  CorteId bigint NOT NULL REFERENCES dbo.CorteProduccion(CorteId),
  FechaCaptura date NOT NULL,
  AperturaUTC datetime2(3) NOT NULL,
  UsuarioLiderId int NOT NULL REFERENCES dbo.UsuarioSistema(UsuarioId),
  AreaId int NOT NULL REFERENCES dbo.AreaProduccion(AreaId),
  NumeroFaltaDia int NOT NULL CHECK(NumeroFaltaDia>0),
  Escalada bit NOT NULL,
  FaltantesJSON nvarchar(max) NOT NULL CHECK(ISJSON(FaltantesJSON)=1),
  GeneradaEnUTC datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
  UNIQUE(UsuarioLiderId,FechaCaptura,AperturaUTC)
 );
 CREATE INDEX IX_AlertaCorteProduccion_Fecha ON dbo.AlertaCorteProduccion(FechaCaptura,Escalada);
END;
IF OBJECT_ID(N'dbo.LecturaAlertaCorteProduccion', N'U') IS NULL
 CREATE TABLE dbo.LecturaAlertaCorteProduccion (
  AlertaId bigint NOT NULL REFERENCES dbo.AlertaCorteProduccion(AlertaId),
  UsuarioId int NOT NULL REFERENCES dbo.UsuarioSistema(UsuarioId),
  LeidaEnUTC datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
  PRIMARY KEY(AlertaId,UsuarioId)
 );
-- No leaders, module assignments, production counts or alerts are fabricated.
COMMIT;
