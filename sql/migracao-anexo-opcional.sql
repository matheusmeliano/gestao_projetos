SET XACT_ABORT ON;
BEGIN TRANSACTION;
-- Permite documento sem anexo: nomeArquivo e arquivo passam a aceitar NULL e o CHECK de tamanho ignora NULL.
DECLARE @sql nvarchar(max);
SELECT @sql = N'ALTER TABLE dbo.Documentos DROP CONSTRAINT ' + QUOTENAME(cc.name) + N';'
 FROM sys.check_constraints cc
 WHERE cc.parent_object_id = OBJECT_ID(N'dbo.Documentos')
  AND (EXISTS (SELECT 1 FROM sys.columns c WHERE c.object_id = cc.parent_object_id AND c.column_id = cc.parent_column_id AND c.name = N'arquivo')
    OR cc.definition LIKE N'%DATALENGTH%arquivo%');
IF @sql IS NOT NULL EXEC(@sql);
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Documentos') AND name = N'nomeArquivo' AND is_nullable = 0)
 ALTER TABLE dbo.Documentos ALTER COLUMN nomeArquivo nvarchar(255) NULL;
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Documentos') AND name = N'arquivo' AND is_nullable = 0)
 ALTER TABLE dbo.Documentos ALTER COLUMN arquivo varbinary(max) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id = OBJECT_ID(N'dbo.Documentos') AND name = N'CK_Documentos_Arquivo')
 ALTER TABLE dbo.Documentos ADD CONSTRAINT CK_Documentos_Arquivo CHECK (arquivo IS NULL OR DATALENGTH(arquivo) BETWEEN 1 AND 104857600);
COMMIT;
