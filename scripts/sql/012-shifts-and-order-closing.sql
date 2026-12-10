USE [SACOP];
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.CalendarioProduccion',N'U') IS NULL
 CREATE TABLE dbo.CalendarioProduccion (
  JornadaId bigint NOT NULL REFERENCES dbo.JornadaProduccion(JornadaId),Fecha date NOT NULL,
  ConfiguracionJSON nvarchar(max) NOT NULL CHECK(ISJSON(ConfiguracionJSON)=1),Version int NOT NULL DEFAULT 1,
  UsuarioId int NOT NULL REFERENCES dbo.UsuarioSistema(UsuarioId),ActualizadoEnUTC datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
  PRIMARY KEY(JornadaId,Fecha)
 );
IF OBJECT_ID(N'dbo.CompromisoOrdenProduccion',N'U') IS NULL
 CREATE TABLE dbo.CompromisoOrdenProduccion (
  OrdenDiariaId bigint NOT NULL PRIMARY KEY REFERENCES dbo.OrdenDiaria(OrdenDiariaId),FechaCompromiso date NOT NULL,
  UsuarioId int NOT NULL REFERENCES dbo.UsuarioSistema(UsuarioId),ActualizadoEnUTC datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()
 );
IF OBJECT_ID(N'dbo.CierreOrdenProduccion',N'U') IS NULL
BEGIN
 CREATE TABLE dbo.CierreOrdenProduccion (
  CierreId bigint IDENTITY PRIMARY KEY,OrdenDiariaId bigint NOT NULL REFERENCES dbo.OrdenDiaria(OrdenDiariaId),
  FechaCompromiso date NULL,Estado varchar(30) NOT NULL CHECK(Estado IN ('CONCLUIDO','CON_RETRASO','SIN_COMPROMISO')),
  ResumenJSON nvarchar(max) NOT NULL CHECK(ISJSON(ResumenJSON)=1),UsuarioId int NOT NULL REFERENCES dbo.UsuarioSistema(UsuarioId),
  ConcluidaEnUTC datetime2(3) NOT NULL
 );
 CREATE INDEX IX_CierreOrdenProduccion_Orden ON dbo.CierreOrdenProduccion(OrdenDiariaId,ConcluidaEnUTC);
END;
IF OBJECT_ID(N'dbo.ResumenFinJornada',N'U') IS NULL
 CREATE TABLE dbo.ResumenFinJornada (
  ResumenId bigint IDENTITY PRIMARY KEY,JornadaId bigint NOT NULL REFERENCES dbo.JornadaProduccion(JornadaId),Fecha date NOT NULL,
  ResumenJSON nvarchar(max) NOT NULL CHECK(ISJSON(ResumenJSON)=1),GeneradoEnUTC datetime2(3) NOT NULL,
  UNIQUE(JornadaId,Fecha)
 );
IF OBJECT_ID(N'dbo.LecturaResumenFinJornada',N'U') IS NULL
 CREATE TABLE dbo.LecturaResumenFinJornada (
  ResumenId bigint NOT NULL REFERENCES dbo.ResumenFinJornada(ResumenId),UsuarioId int NOT NULL REFERENCES dbo.UsuarioSistema(UsuarioId),
  LeidaEnUTC datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),PRIMARY KEY(ResumenId,UsuarioId)
 );
-- All configuration, deadlines and closure records are supplied by authorized users.
COMMIT;
