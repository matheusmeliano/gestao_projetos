-- Migração: isolamento por base (multibase).
-- Executar manualmente no SSMS ou sqlcmd, interrompendo no primeiro erro.
-- ATENÇÃO: esta migração começa do zero na hierarquia e nos documentos.
-- Apaga documentos, pastas, subgrupos, grupos e setores atuais e cria as bases.
USE gestao_projetos;
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;

-- 1. Catálogo de bases.
IF OBJECT_ID(N'dbo.Bases',N'U') IS NULL
 CREATE TABLE dbo.Bases(id int IDENTITY PRIMARY KEY, nome nvarchar(160) NOT NULL UNIQUE);
INSERT dbo.Bases(nome)
 SELECT v.nome FROM (VALUES(N'112'),(N'153'),(N'262'),(N'306'),(N'364'),(N'CSC')) v(nome)
 WHERE NOT EXISTS(SELECT 1 FROM dbo.Bases b WHERE b.nome=v.nome);

-- 2. Setores passam a pertencer a uma base.
IF COL_LENGTH('dbo.Setores','baseId') IS NULL
 ALTER TABLE dbo.Setores ADD baseId int NULL;

-- 3. Começar do zero: apagar hierarquia e documentos atuais.
DELETE FROM dbo.Documentos;
DELETE FROM dbo.Pastas;
DELETE FROM dbo.Subgrupos;
DELETE FROM dbo.Grupos;
UPDATE dbo.Usuarios SET setorId=NULL;
DELETE FROM dbo.Setores;

-- 4. baseId passa a ser obrigatório (tabela vazia).
ALTER TABLE dbo.Setores ALTER COLUMN baseId int NOT NULL;
IF OBJECT_ID(N'dbo.FK_Setores_Bases',N'F') IS NULL
 ALTER TABLE dbo.Setores ADD CONSTRAINT FK_Setores_Bases FOREIGN KEY(baseId) REFERENCES dbo.Bases(id);

-- 5. Nome do setor único por base (antes era único global).
DECLARE @uqNome SYSNAME=(SELECT TOP 1 kc.name FROM sys.key_constraints kc
 JOIN sys.index_columns ic ON ic.object_id=kc.parent_object_id AND ic.index_id=kc.unique_index_id
 JOIN sys.columns c ON c.object_id=ic.object_id AND c.column_id=ic.column_id
 WHERE kc.parent_object_id=OBJECT_ID(N'dbo.Setores') AND kc.type='UQ' AND c.name=N'nome');
IF @uqNome IS NOT NULL EXEC(N'ALTER TABLE dbo.Setores DROP CONSTRAINT ['+@uqNome+N']');
IF NOT EXISTS(SELECT 1 FROM sys.key_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.Setores') AND name=N'UQ_Setores_Base_Nome')
 ALTER TABLE dbo.Setores ADD CONSTRAINT UQ_Setores_Base_Nome UNIQUE(baseId,nome);

-- 6. Setor do usuário passa a ser opcional (a base define o ambiente).
DECLARE @ckSetor SYSNAME=(SELECT TOP 1 name FROM sys.check_constraints
 WHERE parent_object_id=OBJECT_ID(N'dbo.Usuarios') AND definition LIKE N'%setorId IS NOT NULL%');
IF @ckSetor IS NOT NULL EXEC(N'ALTER TABLE dbo.Usuarios DROP CONSTRAINT ['+@ckSetor+N']');

-- 7. Vínculo usuário <-> base.
IF OBJECT_ID(N'dbo.UsuarioBases',N'U') IS NULL
 CREATE TABLE dbo.UsuarioBases(
  usuarioId int NOT NULL REFERENCES dbo.Usuarios(id) ON DELETE CASCADE,
  baseId int NOT NULL REFERENCES dbo.Bases(id),
  PRIMARY KEY(usuarioId,baseId));

-- 8. Unidades passam a ser bases.
IF OBJECT_ID(N'dbo.UsuarioUnidades',N'U') IS NOT NULL DROP TABLE dbo.UsuarioUnidades;

COMMIT;
