-- Executar manualmente no SSMS ou sqlcmd em modo que interrompa ao primeiro erro.
IF DB_ID(N'gestao_projetos') IS NULL CREATE DATABASE gestao_projetos;
GO
USE gestao_projetos;
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;
CREATE TABLE dbo.Setores(id int IDENTITY PRIMARY KEY, nome nvarchar(160) NOT NULL UNIQUE);
CREATE TABLE dbo.Grupos(id int IDENTITY PRIMARY KEY, nome nvarchar(160) NOT NULL, setorId int NOT NULL REFERENCES dbo.Setores(id), UNIQUE(setorId,nome));
CREATE TABLE dbo.Subgrupos(id int IDENTITY PRIMARY KEY, nome nvarchar(160) NOT NULL, grupoId int NOT NULL REFERENCES dbo.Grupos(id), paiId int NULL, CONSTRAINT UQ_Subgrupo_Grupo UNIQUE(grupoId,id), CONSTRAINT FK_Subgrupo_Pai FOREIGN KEY(grupoId,paiId) REFERENCES dbo.Subgrupos(grupoId,id), CONSTRAINT CK_Subgrupo_Ordem CHECK(paiId < id), CONSTRAINT UQ_Subgrupo_Irmaos UNIQUE(grupoId,paiId,nome));
CREATE TABLE dbo.Usuarios(id int IDENTITY PRIMARY KEY, nome nvarchar(160) NOT NULL, nomePreferido nvarchar(160) NULL, email nvarchar(254) COLLATE Latin1_General_100_CI_AS NOT NULL UNIQUE, senhaHash varchar(512) NOT NULL, perfil varchar(16) NOT NULL CHECK(perfil IN ('Administrador','Gestor','Colaborador')), setorId int NULL REFERENCES dbo.Setores(id), CHECK(perfil='Administrador' OR setorId IS NOT NULL));
CREATE TABLE dbo.Documentos(id int IDENTITY PRIMARY KEY,titulo nvarchar(240) NOT NULL,subgrupoId int NOT NULL REFERENCES dbo.Subgrupos(id),arquivado bit NOT NULL DEFAULT 0,nomeArquivo nvarchar(255) NOT NULL,arquivo varbinary(max) NOT NULL CHECK(DATALENGTH(arquivo) BETWEEN 1 AND 10485760));
CREATE INDEX IX_Documentos_Subgrupo ON dbo.Documentos(subgrupoId,arquivado);
COMMIT;
