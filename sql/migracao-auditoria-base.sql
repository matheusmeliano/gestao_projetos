-- Migração: isolamento dos registros de auditoria por base.
-- A partir desta versão, cada registro de Auditoria pertence à base em que a ação foi
-- realizada e a consulta/limpeza passa a filtrar pela base da sessão (inclusive o
-- superadministrador, que enxerga apenas a base atualmente selecionada).
--
-- Registros anteriores não possuíam base associada. No momento desta migração a base
-- 112 é a única com hierarquia e conteúdo, portanto todas as ações registradas
-- ocorreram nela: os registros históricos são atribuídos à base 112, preservando o
-- histórico.
USE gestao_projetos;
GO

-- Lote 1: cria a coluna (opcional) antes de qualquer referência a ela.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF COL_LENGTH('dbo.Auditoria','baseId') IS NULL
 ALTER TABLE dbo.Auditoria ADD baseId int NULL;
COMMIT;
GO

-- Lote 2: preenche os registros existentes e consolida a regra na coluna.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

UPDATE dbo.Auditoria
 SET baseId=(SELECT TOP(1) id FROM dbo.Bases WHERE nome=N'112')
 WHERE baseId IS NULL;

DECLARE @semBase int=(SELECT COUNT(*) FROM dbo.Auditoria WHERE baseId IS NULL);
IF @semBase>0 RAISERROR(N'Não foi possível atribuir uma base a todos os registros de auditoria.',16,1);

ALTER TABLE dbo.Auditoria ALTER COLUMN baseId int NOT NULL;

IF OBJECT_ID(N'dbo.FK_Auditoria_Bases',N'F') IS NULL
 ALTER TABLE dbo.Auditoria ADD CONSTRAINT FK_Auditoria_Bases FOREIGN KEY(baseId) REFERENCES dbo.Bases(id);

IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.Auditoria') AND name=N'IX_Auditoria_Base_Hora')
 CREATE INDEX IX_Auditoria_Base_Hora ON dbo.Auditoria(baseId,dataHora DESC);

COMMIT;
GO
