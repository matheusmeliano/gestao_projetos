USE gestao_projetos;
GO
-- Troca obrigatória de senha no primeiro acesso: usuários criados por administrador ou
-- superadministrador entram com trocarSenha = 1 e só saem desse estado ao alterar a senha.
IF COL_LENGTH(N'dbo.Usuarios', N'trocarSenha') IS NULL
    ALTER TABLE dbo.Usuarios ADD trocarSenha bit NOT NULL CONSTRAINT DF_Usuarios_TrocarSenha DEFAULT 0;
GO
