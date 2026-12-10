USE [SACOP];
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.UsuarioSistema', N'U') IS NULL
 CREATE TABLE dbo.UsuarioSistema (
  UsuarioId int IDENTITY(1,1) NOT NULL PRIMARY KEY,
  Nombre nvarchar(150) NOT NULL,
  Usuario varchar(80) COLLATE Latin1_General_100_CI_AS NOT NULL UNIQUE,
  Rol varchar(30) NOT NULL,
  ContrasenaHash varchar(255) NOT NULL,
  Activo bit NOT NULL CONSTRAINT DF_UsuarioSistema_Activo DEFAULT 1,
  CreadoEn datetime2(3) NOT NULL CONSTRAINT DF_UsuarioSistema_Creado DEFAULT SYSUTCDATETIME(),
  CONSTRAINT CK_UsuarioSistema_Rol CHECK (Rol IN ('admin','administrativos','ingenieria','lideres-linea'))
 );
IF OBJECT_ID(N'dbo.SesionUsuario', N'U') IS NULL
BEGIN
 CREATE TABLE dbo.SesionUsuario (
  TokenHash char(64) NOT NULL PRIMARY KEY,
  UsuarioId int NOT NULL REFERENCES dbo.UsuarioSistema(UsuarioId),
  CreadoEn datetime2(3) NOT NULL CONSTRAINT DF_SesionUsuario_Creado DEFAULT SYSUTCDATETIME(),
  UltimoAccesoEn datetime2(3) NOT NULL CONSTRAINT DF_SesionUsuario_Acceso DEFAULT SYSUTCDATETIME(),
  ExpiraEn datetime2(3) NOT NULL
 );
 CREATE INDEX IX_SesionUsuario_Usuario ON dbo.SesionUsuario(UsuarioId);
 CREATE INDEX IX_SesionUsuario_Expira ON dbo.SesionUsuario(ExpiraEn);
END;
-- No default accounts or passwords. The first administrator is configured locally.
COMMIT;
