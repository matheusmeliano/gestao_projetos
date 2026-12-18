USE gestao_projetos;
GO
SET XACT_ABORT ON;
BEGIN TRY
 BEGIN TRANSACTION;
 DECLARE @t int=OBJECT_ID(N'dbo.Pastas',N'U'), @antiga sysname;
 IF @t IS NULL THROW 50000, 'Tabela Pastas ausente.', 1;
 IF COL_LENGTH('dbo.Pastas','paiId') IS NULL ALTER TABLE dbo.Pastas ADD paiId int NULL;
 IF OBJECT_ID('dbo.UQ_Pasta_Subgrupo','UQ') IS NULL EXEC(N'ALTER TABLE dbo.Pastas ADD CONSTRAINT UQ_Pasta_Subgrupo UNIQUE(subgrupoId,id)');
 IF OBJECT_ID('dbo.FK_Pasta_Pai','F') IS NULL EXEC(N'ALTER TABLE dbo.Pastas WITH CHECK ADD CONSTRAINT FK_Pasta_Pai FOREIGN KEY(subgrupoId,paiId) REFERENCES dbo.Pastas(subgrupoId,id)');
 IF OBJECT_ID('dbo.CK_Pasta_Ordem','C') IS NULL EXEC(N'ALTER TABLE dbo.Pastas WITH CHECK ADD CONSTRAINT CK_Pasta_Ordem CHECK(paiId < id)');
 IF OBJECT_ID('dbo.UQ_Pasta_Irmas','UQ') IS NULL EXEC(N'ALTER TABLE dbo.Pastas ADD CONSTRAINT UQ_Pasta_Irmas UNIQUE(subgrupoId,paiId,nome)');
 SELECT @antiga=k.name FROM sys.key_constraints k WHERE k.parent_object_id=@t AND k.type='UQ'
 AND INDEX_COL('dbo.Pastas',k.unique_index_id,1) IN ('subgrupoId','nome') AND INDEX_COL('dbo.Pastas',k.unique_index_id,2) IN ('subgrupoId','nome') AND INDEX_COL('dbo.Pastas',k.unique_index_id,3) IS NULL;
 IF @antiga IS NOT NULL BEGIN
  DECLARE @ddl nvarchar(512)=N'ALTER TABLE dbo.Pastas DROP CONSTRAINT '+QUOTENAME(@antiga);
  EXEC sys.sp_executesql @ddl;
 END;
 COMMIT;
END TRY
BEGIN CATCH
 IF @@TRANCOUNT>0 ROLLBACK;
 THROW;
END CATCH;
