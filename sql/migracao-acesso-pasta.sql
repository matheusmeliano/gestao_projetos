USE gestao_projetos;
GO
IF COL_LENGTH(N'dbo.Pastas', N'dataUltimoAcesso') IS NULL
    ALTER TABLE dbo.Pastas ADD dataUltimoAcesso datetime2(3) NULL;
GO
