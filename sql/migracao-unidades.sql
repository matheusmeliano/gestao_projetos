USE gestao_projetos;
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.UsuarioUnidades',N'U') IS NULL
 CREATE TABLE dbo.UsuarioUnidades(
  usuarioId int NOT NULL REFERENCES dbo.Usuarios(id) ON DELETE CASCADE,
  unidade varchar(3) COLLATE Latin1_General_100_BIN2 NOT NULL CHECK(unidade IN ('112','153','262','306','364','CSC')),
  PRIMARY KEY(usuarioId,unidade)
 );
COMMIT;
