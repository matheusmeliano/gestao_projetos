-- Executar manualmente no SSMS ou sqlcmd em modo que interrompa ao primeiro erro.
IF DB_ID(N'gestao_projetos') IS NULL CREATE DATABASE gestao_projetos;
GO
USE gestao_projetos;
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;
CREATE TABLE dbo.Bases(id int IDENTITY PRIMARY KEY, nome nvarchar(160) NOT NULL UNIQUE);
CREATE TABLE dbo.Setores(id int IDENTITY PRIMARY KEY, nome nvarchar(160) NOT NULL, baseId int NOT NULL REFERENCES dbo.Bases(id), UNIQUE(baseId,nome));
CREATE TABLE dbo.Grupos(id int IDENTITY PRIMARY KEY, nome nvarchar(160) NOT NULL, setorId int NOT NULL REFERENCES dbo.Setores(id), UNIQUE(setorId,nome));
CREATE TABLE dbo.Subgrupos(id int IDENTITY PRIMARY KEY, nome nvarchar(160) NOT NULL, grupoId int NOT NULL REFERENCES dbo.Grupos(id), paiId int NULL, CONSTRAINT UQ_Subgrupo_Grupo UNIQUE(grupoId,id), CONSTRAINT FK_Subgrupo_Pai FOREIGN KEY(grupoId,paiId) REFERENCES dbo.Subgrupos(grupoId,id), CONSTRAINT CK_Subgrupo_Ordem CHECK(paiId < id), CONSTRAINT UQ_Subgrupo_Irmaos UNIQUE(grupoId,paiId,nome));
CREATE TABLE dbo.Usuarios(id int IDENTITY PRIMARY KEY, nome nvarchar(160) NOT NULL, nomePreferido nvarchar(160) NULL, email nvarchar(254) COLLATE Latin1_General_100_CI_AS NOT NULL UNIQUE, senhaHash varchar(512) NOT NULL, perfil varchar(16) NOT NULL CHECK(perfil IN ('Administrador','Gestor','Colaborador')), setorId int NULL REFERENCES dbo.Setores(id), foto varbinary(max) NULL, fotoTipo nvarchar(60) NULL);
CREATE TABLE dbo.Documentos(id int IDENTITY PRIMARY KEY,titulo nvarchar(240) NOT NULL,subgrupoId int NOT NULL REFERENCES dbo.Subgrupos(id),arquivado bit NOT NULL DEFAULT 0,nomeArquivo nvarchar(255) NOT NULL,arquivo varbinary(max) NOT NULL CHECK(DATALENGTH(arquivo) BETWEEN 1 AND 104857600));
CREATE TABLE dbo.Pastas(id int IDENTITY PRIMARY KEY,nome nvarchar(160) NOT NULL,subgrupoId int NOT NULL REFERENCES dbo.Subgrupos(id),paiId int NULL, CONSTRAINT UQ_Pasta_Id UNIQUE(id,subgrupoId), CONSTRAINT UQ_Pasta_Subgrupo UNIQUE(subgrupoId,id), CONSTRAINT FK_Pasta_Pai FOREIGN KEY(subgrupoId,paiId) REFERENCES dbo.Pastas(subgrupoId,id), CONSTRAINT CK_Pasta_Ordem CHECK(paiId < id), CONSTRAINT UQ_Pasta_Irmas UNIQUE(subgrupoId,paiId,nome));
ALTER TABLE dbo.Documentos ADD pastaId int NOT NULL;
ALTER TABLE dbo.Documentos ADD CONSTRAINT FK_Documentos_Pasta FOREIGN KEY(pastaId,subgrupoId) REFERENCES dbo.Pastas(id,subgrupoId);
CREATE INDEX IX_Documentos_Pasta ON dbo.Documentos(pastaId,arquivado);
CREATE INDEX IX_Documentos_Subgrupo ON dbo.Documentos(subgrupoId,arquivado);
CREATE TABLE dbo.Auditoria(id bigint IDENTITY PRIMARY KEY,baseId int NOT NULL REFERENCES dbo.Bases(id),dataHora datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),ator nvarchar(320) NOT NULL,acao nvarchar(100) NOT NULL,alvo nvarchar(320) NOT NULL);
CREATE INDEX IX_Auditoria_Base_Hora ON dbo.Auditoria(baseId,dataHora DESC);
ALTER TABLE dbo.Usuarios ADD CONSTRAINT CK_Usuarios_EmailReservado CHECK (LTRIM(RTRIM(email)) <> N'projetoswaybrasil@gmail.com' OR (perfil='Administrador' AND DATALENGTH(email)=DATALENGTH(N'projetoswaybrasil@gmail.com')));
ALTER TABLE dbo.Usuarios ADD CONSTRAINT CK_Usuarios_Foto CHECK (foto IS NULL OR DATALENGTH(foto) BETWEEN 1 AND 2097152);
CREATE TABLE dbo.UsuarioBases(
 usuarioId int NOT NULL REFERENCES dbo.Usuarios(id) ON DELETE CASCADE,
 baseId int NOT NULL REFERENCES dbo.Bases(id),
 PRIMARY KEY(usuarioId,baseId)
);
INSERT dbo.Bases(nome) VALUES(N'112'),(N'153'),(N'262'),(N'306'),(N'364'),(N'CSC');
COMMIT;
