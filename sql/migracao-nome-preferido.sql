USE gestao_projetos;
GO
IF COL_LENGTH(N'dbo.Usuarios', N'nomePreferido') IS NULL
    ALTER TABLE dbo.Usuarios ADD nomePreferido nvarchar(160) NULL;
GO
