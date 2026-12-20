USE gestao_projetos;
GO
-- Arquivamento de pastas: a pasta passa a ter a mesma situacao (ativa/arquivada) dos documentos.
IF COL_LENGTH(N'dbo.Pastas', N'arquivado') IS NULL
    ALTER TABLE dbo.Pastas ADD arquivado bit NOT NULL CONSTRAINT DF_Pastas_Arquivado DEFAULT 0;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Pastas_Subgrupo_Arquivado' AND object_id = OBJECT_ID(N'dbo.Pastas'))
    CREATE INDEX IX_Pastas_Subgrupo_Arquivado ON dbo.Pastas(subgrupoId, arquivado);
GO
