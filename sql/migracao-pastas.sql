SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.Pastas',N'U') IS NULL
 CREATE TABLE dbo.Pastas(id int IDENTITY PRIMARY KEY,nome nvarchar(160) NOT NULL,subgrupoId int NOT NULL REFERENCES dbo.Subgrupos(id), UNIQUE(subgrupoId,nome), UNIQUE(id,subgrupoId));
IF COL_LENGTH('dbo.Documentos','pastaId') IS NULL
 ALTER TABLE dbo.Documentos ADD pastaId int NULL;
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id=OBJECT_ID('dbo.Documentos') AND name='pastaId' AND is_nullable=1)
 EXEC(N'INSERT dbo.Pastas(nome,subgrupoId)
 SELECT DISTINCT N''Geral'',d.subgrupoId FROM dbo.Documentos d WHERE d.pastaId IS NULL AND NOT EXISTS (SELECT 1 FROM dbo.Pastas p WHERE p.subgrupoId=d.subgrupoId AND p.nome=N''Geral'');
 UPDATE d SET pastaId=p.id FROM dbo.Documentos d JOIN dbo.Pastas p ON p.subgrupoId=d.subgrupoId AND p.nome=N''Geral'' WHERE d.pastaId IS NULL;
 ALTER TABLE dbo.Documentos ALTER COLUMN pastaId int NOT NULL;');
IF OBJECT_ID('dbo.FK_Documentos_Pasta','F') IS NULL
 EXEC(N'ALTER TABLE dbo.Documentos ADD CONSTRAINT FK_Documentos_Pasta FOREIGN KEY(pastaId,subgrupoId) REFERENCES dbo.Pastas(id,subgrupoId)');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.Documentos') AND name='IX_Documentos_Pasta')
 EXEC(N'CREATE INDEX IX_Documentos_Pasta ON dbo.Documentos(pastaId,arquivado)');
COMMIT;
