'use strict';
const sql = require('mssql');
(async () => {
  let pool;
  try {
    const config = process.env.ConnectionStrings__GestaoProjetos;
    if (!config) throw Error('Configuração ausente');
    pool = new sql.ConnectionPool(config);
    await pool.connect();
    const { recordset: [row] } = await pool.request().query('SELECT DB_NAME() AS banco, ORIGINAL_LOGIN() AS login');
    console.table([row]);
    if (row.banco !== 'gestao_projetos') throw Error('Banco inesperado');
  } catch (err) {
    console.error('Teste não concluído:', err.code || err.name);
    process.exitCode = 1;
  } finally { if (pool) await pool.close(); }
})();
