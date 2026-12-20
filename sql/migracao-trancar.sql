USE gestao_projetos;
GO
-- Trancamento (cadeado) de pastas e documentos: funcionalidade independente do arquivamento (ocultar).
-- trancadoPor guarda o id do usuário que trancou; somente ele enxerga e destranca o item.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF COL_LENGTH(N'dbo.Pastas', N'trancado') IS NULL
    ALTER TABLE dbo.Pastas ADD trancado bit NOT NULL CONSTRAINT DF_Pastas_Trancado DEFAULT 0;
IF COL_LENGTH(N'dbo.Pastas', N'trancadoPor') IS NULL
    ALTER TABLE dbo.Pastas ADD trancadoPor int NULL;
IF COL_LENGTH(N'dbo.Documentos', N'trancado') IS NULL
    ALTER TABLE dbo.Documentos ADD trancado bit NOT NULL CONSTRAINT DF_Documentos_Trancado DEFAULT 0;
IF COL_LENGTH(N'dbo.Documentos', N'trancadoPor') IS NULL
    ALTER TABLE dbo.Documentos ADD trancadoPor int NULL;
COMMIT;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Pastas_Trancado' AND object_id = OBJECT_ID(N'dbo.Pastas'))
    CREATE INDEX IX_Pastas_Trancado ON dbo.Pastas(paiId, trancado);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Documentos_Trancado' AND object_id = OBJECT_ID(N'dbo.Documentos'))
    CREATE INDEX IX_Documentos_Trancado ON dbo.Documentos(pastaId, trancado);
GO
-- Pastas trancadas por outro usuário (mais suas subpastas, por herança). O item fica escondido quando pertence a este conjunto.
IF OBJECT_ID(N'dbo.PastasBloqueadas', N'TF') IS NOT NULL
    DROP FUNCTION dbo.PastasBloqueadas;
GO
CREATE FUNCTION dbo.PastasBloqueadas(@base int, @me int)
RETURNS @r TABLE(id int PRIMARY KEY)
AS
BEGIN
    ;WITH bloqueadas AS (
        SELECT p.id FROM dbo.Pastas p
        JOIN dbo.Subgrupos s ON s.id = p.subgrupoId
        JOIN dbo.Grupos g ON g.id = s.grupoId
        JOIN dbo.Setores t ON t.id = g.setorId
        WHERE t.baseId = @base AND p.trancado = 1 AND (p.trancadoPor IS NULL OR p.trancadoPor <> @me)
        UNION ALL
        SELECT f.id FROM dbo.Pastas f JOIN bloqueadas b ON f.paiId = b.id
    )
    INSERT @r(id) SELECT id FROM bloqueadas;
    RETURN;
END
GO

