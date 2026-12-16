USE gestao_projetos;
GO
IF COL_LENGTH(N'dbo.Usuarios', N'foto') IS NULL
    ALTER TABLE dbo.Usuarios ADD foto varbinary(max) NULL;
GO
IF COL_LENGTH(N'dbo.Usuarios', N'fotoTipo') IS NULL
    ALTER TABLE dbo.Usuarios ADD fotoTipo nvarchar(60) NULL;
GO
IF OBJECT_ID(N'dbo.CK_Usuarios_Foto', N'C') IS NULL
    ALTER TABLE dbo.Usuarios ADD CONSTRAINT CK_Usuarios_Foto CHECK (foto IS NULL OR DATALENGTH(foto) BETWEEN 1 AND 2097152);
GO
