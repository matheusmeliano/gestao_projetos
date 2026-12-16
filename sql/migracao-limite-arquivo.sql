SET XACT_ABORT ON;
BEGIN TRANSACTION;
-- Amplia o limite do anexo por documento de 10 MB para 100 MB.
DECLARE @sql nvarchar(max);
SELECT @sql = N'ALTER TABLE dbo.Documentos DROP CONSTRAINT ' + QUOTENAME(cc.name) + N';'
 FROM sys.check_constraints cc
 WHERE cc.parent_object_id = OBJECT_ID(N'dbo.Documentos')
  AND (EXISTS (SELECT 1 FROM sys.columns c WHERE c.object_id = cc.parent_object_id AND c.column_id = cc.parent_column_id AND c.name = N'arquivo')
    OR cc.definition LIKE N'%DATALENGTH%arquivo%');
IF @sql IS NOT NULL EXEC(@sql);
ALTER TABLE dbo.Documentos ADD CONSTRAINT CK_Documentos_Arquivo CHECK (arquivo IS NULL OR DATALENGTH(arquivo) BETWEEN 1 AND 104857600);
COMMIT;
