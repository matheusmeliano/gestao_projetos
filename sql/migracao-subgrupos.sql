USE gestao_projetos;
GO
SET XACT_ABORT ON;
BEGIN TRY
 BEGIN TRANSACTION;
 DECLARE @t int=OBJECT_ID(N'dbo.Subgrupos',N'U'), @antiga sysname;
 IF @t IS NULL THROW 50000, 'Tabela Subgrupos ausente.', 1;
 IF COL_LENGTH('dbo.Subgrupos','paiId') IS NULL ALTER TABLE dbo.Subgrupos ADD paiId int NULL;
 IF OBJECT_ID('dbo.UQ_Subgrupo_Grupo','UQ') IS NULL EXEC(N'ALTER TABLE dbo.Subgrupos ADD CONSTRAINT UQ_Subgrupo_Grupo UNIQUE(grupoId,id)');
 IF OBJECT_ID('dbo.FK_Subgrupo_Pai','F') IS NULL EXEC(N'ALTER TABLE dbo.Subgrupos WITH CHECK ADD CONSTRAINT FK_Subgrupo_Pai FOREIGN KEY(grupoId,paiId) REFERENCES dbo.Subgrupos(grupoId,id)');
 IF OBJECT_ID('dbo.CK_Subgrupo_Ordem','C') IS NULL EXEC(N'ALTER TABLE dbo.Subgrupos WITH CHECK ADD CONSTRAINT CK_Subgrupo_Ordem CHECK(paiId < id)');
 IF OBJECT_ID('dbo.UQ_Subgrupo_Irmaos','UQ') IS NULL EXEC(N'ALTER TABLE dbo.Subgrupos ADD CONSTRAINT UQ_Subgrupo_Irmaos UNIQUE(grupoId,paiId,nome)');
 SELECT @antiga=k.name FROM sys.key_constraints k WHERE k.parent_object_id=@t AND k.type='UQ'
 AND INDEX_COL('dbo.Subgrupos',k.unique_index_id,1) IN ('grupoId','nome') AND INDEX_COL('dbo.Subgrupos',k.unique_index_id,2) IN ('grupoId','nome') AND INDEX_COL('dbo.Subgrupos',k.unique_index_id,3) IS NULL;
 IF @antiga IS NOT NULL BEGIN
  DECLARE @ddl nvarchar(512)=N'ALTER TABLE dbo.Subgrupos DROP CONSTRAINT '+QUOTENAME(@antiga);
  EXEC sys.sp_executesql @ddl;
 END;
 COMMIT;
END TRY
BEGIN CATCH
 IF @@TRANCOUNT>0 ROLLBACK;
 THROW;
END CATCH;
