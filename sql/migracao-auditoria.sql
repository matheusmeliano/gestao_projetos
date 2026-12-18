USE gestao_projetos;
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.Auditoria', N'U') IS NULL
 CREATE TABLE dbo.Auditoria(id bigint IDENTITY PRIMARY KEY,baseId int NOT NULL REFERENCES dbo.Bases(id),dataHora datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),ator nvarchar(320) NOT NULL,acao nvarchar(100) NOT NULL,alvo nvarchar(320) NOT NULL);
IF OBJECT_ID(N'dbo.CK_Usuarios_EmailReservado', N'C') IS NULL
 ALTER TABLE dbo.Usuarios WITH CHECK ADD CONSTRAINT CK_Usuarios_EmailReservado CHECK (LTRIM(RTRIM(email)) <> N'projetoswaybrasil@gmail.com' OR (perfil='Administrador' AND DATALENGTH(email)=DATALENGTH(N'projetoswaybrasil@gmail.com')));
COMMIT;
