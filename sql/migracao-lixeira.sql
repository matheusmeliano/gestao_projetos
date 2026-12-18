USE gestao_projetos;
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;
-- Itens (pastas e documentos) excluídos em Arquivos ficam aqui até serem restaurados ou
-- excluídos permanentemente. A tabela é independente das originais: guarda o conteúdo
-- (arquivo) e o contexto necessário para devolver o item ao local de origem.
IF OBJECT_ID(N'dbo.Lixeira',N'U') IS NULL
 CREATE TABLE dbo.Lixeira(
  id bigint IDENTITY PRIMARY KEY,
  grupo uniqueidentifier NOT NULL,
  tipo varchar(10) NOT NULL CHECK(tipo IN ('pasta','documento')),
  raiz bit NOT NULL DEFAULT 0,
  origemId int NOT NULL,
  nome nvarchar(240) NOT NULL,
  caminho nvarchar(1024) NOT NULL DEFAULT N'',
  subgrupoId int NOT NULL,
  paiId int NULL,
  nomeArquivo nvarchar(255) NULL,
  arquivo varbinary(max) NULL CHECK(arquivo IS NULL OR DATALENGTH(arquivo) BETWEEN 1 AND 104857600),
  baseId int NOT NULL,
  excluidoEm datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
  excluidoPor nvarchar(320) NOT NULL
 );
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.Lixeira') AND name=N'IX_Lixeira_Base')
 CREATE INDEX IX_Lixeira_Base ON dbo.Lixeira(baseId,raiz,excluidoEm DESC);
COMMIT;
