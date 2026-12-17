USE gestao_projetos;
GO
IF COL_LENGTH(N'dbo.Documentos', N'dataUltimoAcesso') IS NULL
    ALTER TABLE dbo.Documentos ADD dataUltimoAcesso datetime2(3) NULL;
GO
