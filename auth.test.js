'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict');

test('bootstrap, cadastro administrativo e login imediato',async t=>{
 const senha='segredo-sintetico', rows=new Map();
 const logs=[];let rejectAudit=false;
 class Pool {
  transaction(){let before;return {request:()=>this.request(),begin(){before=structuredClone(rows);},commit(){},rollback(){rows.clear();for(const [k,v] of before)rows.set(k,v);}};}
  on(){return this;} async connect(){return this;}
  request(){const p={};return {input(k,type,v){p[k]=v;},async query(q){
   if(q.startsWith('INSERT dbo.Auditoria')){if(rejectAudit)throw Error();logs.unshift({...p,dataHora:new Date()});return {};}
   if(q.startsWith('SELECT id,email,perfil,setorId'))return {recordset:[...rows.values()].filter(v=>v.id===p.id)};
   if(q.startsWith('SELECT dataHora'))return {recordset:logs.slice(p.s,p.s+51)};
   if(q.startsWith('DELETE dbo.Usuarios')){const u=[...rows.values()].find(v=>v.id===p.id&&v.email.toLowerCase()!==p.protectedEmail);if(u)rows.delete(u.email);return {recordset:u?[{id:u.id,email:u.email}]:[]};}
   if(q.startsWith('SELECT id,nome,perfil,setorId,senhaHash')) return {recordset:rows.has(p.e)?[rows.get(p.e)]:[]};
   if(q.startsWith('SELECT u.id'))return {recordset:[...rows.values()].filter(u=>(p.id===undefined||u.id===p.id)&&(!q.includes('LOWER(LTRIM(RTRIM(u.email)))<>@protectedEmail')||u.email.trim().toLowerCase()!==p.protectedEmail)).map(({senhaHash,...u})=>({...u,setorNome:u.setorId?'Setor':null}))};
   if(q.startsWith('SELECT nomePreferido')||q.startsWith('UPDATE dbo.Usuarios SET nomePreferido')){
    assert.match(q,/ WHERE id=@id$/);const u=[...rows.values()].find(u=>u.id===p.id);
    if(u&&q.startsWith('UPDATE'))u.nomePreferido=p.n;
    return {recordset:u?[{nomePreferido:u.nomePreferido??null}]:[]};
   }
   if(q.startsWith('UPDATE dbo.Usuarios SET email=')){
    assert.doesNotMatch(q,/nome/i);assert.match(q,/AND LOWER\(LTRIM\(RTRIM\(email\)\)\)<>@protectedEmail/);const u=[...rows.values()].find(u=>u.id===p.id&&u.email.trim().toLowerCase()!==p.protectedEmail);
    if(u){rows.delete(u.email);Object.assign(u,{email:p.e,perfil:p.p,setorId:p.s});rows.set(u.email,u);}
    return {recordset:u?[{id:u.id}]:[]};
   }
   if(q.startsWith('SELECT senhaHash'))return {recordset:[...rows.values()].filter(u=>u.id===p.id)};
   if(q.startsWith('UPDATE dbo.Usuarios SET senhaHash')){const u=[...rows.values()].find(v=>v.id===p.id&&v.senhaHash===p.old);if(u)u.senhaHash=p.h;return {recordset:u?[{id:u.id}]:[]};}
   if(q.includes('FROM dbo.Documentos d')){
    assert.match(q,/JOIN dbo\.Subgrupos s ON s\.id=d\.subgrupoId JOIN dbo\.Grupos g ON g\.id=s\.grupoId WHERE \(@scope=0 OR g\.setorId=@scope\)/);
    const visible=[{id:1,setor:7},{id:2,setor:8}].filter(d=>!p.scope||d.setor===p.scope);
    if(q.startsWith('SELECT d.id')){
     assert.match(q,/CAST\(CASE WHEN DATALENGTH\(d\.arquivo\)>0 THEN 1 ELSE 0 END AS bit\) AS temArquivo FROM/);
     return {recordset:visible.map(({id})=>({id,temArquivo:id===1}))};
    }
    assert.match(q,/AND d\.id=@id/);return {recordset:visible.filter(d=>d.id===p.id).map(d=>({...d,nomeArquivo:'teste.txt',arquivo:d.id===1?Buffer.from('teste'):Buffer.alloc(0)}))};
   }
   assert.match(q,/^INSERT dbo\.Usuarios/);
   const inicial=q.includes('WHERE NOT EXISTS');
   if(inicial && [...rows.values()].some(u=>u.perfil==='Administrador')) return {recordset:[]};
   rows.set(p.e,{id:rows.size+1,email:p.e,nome:p.n,perfil:inicial?'Administrador':p.p,setorId:p.s??null,senhaHash:p.h});return {recordset:[{id:rows.size}]};
  }};}
 }
 const driver=require.resolve('mssql'); require.cache[driver]={loaded:true,exports:{ConnectionPool:Pool,NVarChar:()=>0,Int:0,MAX:-1}};
 t.mock.method(require('./identity'),'readPassword',async()=>senha);
 process.env.ConnectionStrings__GestaoProjetos='apenas-mock';
 const {application,bootstrap}=require('./server');
 const argv=process.argv;try{process.argv=['node','server','bootstrap-admin','Inicial','a@example.test'];await bootstrap(...process.argv.slice(3));await bootstrap('Outro','b@example.test');assert.equal(rows.size,1);}finally{process.argv=argv;}
 const server=application(false).listen(0,'127.0.0.1');await require('node:events').once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));
 const api=(path,data,cookie='',method=data?'POST':'GET')=>fetch(`http://127.0.0.1:${server.address().port}/api/${path}`,{method,headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest',cookie},body:data?JSON.stringify(data):undefined});
 const login=(email,pass=senha)=>api('login',{email,senha:pass}); const cookie=r=>r.headers.get('set-cookie').split(';')[0];
 const admin=cookie(await login('a@example.test'));assert.equal((await api('usuarios',{})).status,401);
 assert.equal((await api('usuarios',null,admin)).status,403);
 assert.equal((await api('conta/nome-preferido',{nomePreferido:'Inicial escolhido'},admin,'PUT')).status,200);
 const protegido='ProjetosWayBrasil@gmail.com';
 rows.set(protegido,{...rows.get('a@example.test'),id:2,email:protegido,nomePreferido:null});
 const sessao=cookie(await login(protegido));
 assert.equal((await (await api('me',null,sessao)).json()).contaProtegida,true);
 assert.equal((await api('documentos',null,sessao)).status,200);
 assert.deepEqual((await (await api('usuarios',null,sessao)).json()).map(u=>[u.id,u.contaProtegida]),[[1,false]]);
 assert.equal((await api('conta/nome-preferido',{nomePreferido:'Teste'},sessao,'PUT')).status,403);
 assert.equal((await api('conta/senha',{senhaAtual:senha,novaSenha:senha+'-nova'},sessao,'PUT')).status,403);
 assert.equal((await api('usuarios/2',{email:'outro@example.test',perfil:'Administrador'},admin,'PUT')).status,404);
 for(const perfil of ['Colaborador','Gestor','Administrador']){
  const email=perfil+'@example.test', setorId=perfil==='Administrador'?null:7, data={nome:'Teste',email,senha,perfil,setorId};
  if(setorId) assert.equal((await api('usuarios',{...data,setorId:null},admin)).status,400);
  assert.equal((await api('usuarios',data,admin)).status,201);assert.notEqual(rows.get(email).senhaHash,senha);
  assert.equal((await login(email,'incorreta')).status,401);const r=await login(email);assert.equal(r.status,200);const session=cookie(r);
  assert.deepEqual(await (await api('me',null,session)).json(),{id:rows.get(email).id,nome:'',perfil,setorId,nomePreferido:null,superAdmin:false});
  assert.equal((await api('documentos',null,session)).status,403);
  assert.equal((await api('logout',{},cookie(await login(email)))).status,204);
  const pref='conta/nome-preferido';
  assert.equal((await api(pref,{nomePreferido:'Apelido'},'','PUT')).status,401);
  for(const valor of ['   ','x'.repeat(161)])assert.equal((await api(pref,{nomePreferido:valor},session,'PUT')).status,400);
  assert.deepEqual(await (await api(pref,{id:1,nomePreferido:'  Apelido  '},session,'PUT')).json(),{nomePreferido:'Apelido'});
  assert.equal((await (await api('me',null,admin)).json()).nomePreferido,'Inicial escolhido');
  assert.deepEqual(await (await api('me',null,cookie(await login(email)))).json(),{id:rows.get(email).id,nome:'',perfil,setorId,nomePreferido:'Apelido',superAdmin:false});
  const conta=await (await api('conta',null,session)).json();assert.equal(conta.email,email);assert.equal(conta.setorId,setorId);assert.ok(!('senhaHash' in conta));
  assert.equal((await api('usuarios/'+conta.id,null,session)).status,setorId?403:200);
  assert.equal((await api('usuarios',null,session)).status,setorId?403:200);
  for(const level of ['setores','grupos','subgrupos']){
   assert.equal((await api(level,{},session)).status,setorId?403:400);
   assert.equal((await api(level+'/1',{},session,'PUT')).status,setorId?403:400);
  }
  assert.deepEqual(await (await api('documentos',null,session)).json(),setorId?[{id:1,temArquivo:true}]:[{id:1,temArquivo:true},{id:2,temArquivo:false}]);
  for(const id of [1,2]){
   const visible=id===1||!setorId;
   assert.equal((await api(`documentos/${id}/download`,null,session)).status,!visible?404:id===1?200:204);
   for(const action of ['arquivar','restaurar'])assert.equal((await api(`documentos/${id}/${action}`,{},session)).status,perfil==='Colaborador'?403:visible?204:404);
  }
  const outra=cookie(await login(email)), troca={senhaAtual:senha,novaSenha:senha+'-nova'};
  assert.equal((await api('conta/senha',{...troca,senhaAtual:'errada'},session,'PUT')).status,403);
  assert.equal((await api('conta/senha',troca,session,'PUT')).status,204);assert.equal((await api('me',null,outra)).status,401);assert.equal((await login(email,troca.novaSenha)).status,200);
  if(setorId)assert.equal((await api('usuarios',data,session)).status,403);
  assert.equal((await api('logout',{},session)).status,204);assert.equal((await api('me',null,session)).status,401);
  assert.equal((await api('usuarios/'+conta.id,{email,perfil,setorId,nome:'Outro',nomePreferido:'Outro'},admin,'PUT')).status,204);
  const editado=await (await api('usuarios/'+conta.id,null,admin)).json();
  assert.equal(editado.nome,'');assert.equal(editado.nomePreferido,'Apelido');
 }
 const data={email:'  '+protegido+'  ',perfil:'Administrador',senha};
 assert.equal((await api('usuarios',data,admin)).status,403);
 assert.equal((await api('usuarios/1',data,admin,'PUT')).status,403);
 assert.equal((await api('auditoria',null,admin)).status,403);
 const del=(id,c)=>api('usuarios/'+id,null,c,'DELETE');
 assert.equal((await del(1,admin)).status,403);assert.equal((await del(2,sessao)).status,403);
 rejectAudit=true;assert.equal((await del(1,sessao)).status,500);rejectAudit=false;
 assert.equal((await api('me',null,admin)).status,200);
 assert.equal((await del(1,sessao)).status,204);assert.equal((await api('me',null,admin)).status,401);
 assert.equal((await del(1,sessao)).status,404);
 const page=await (await api('auditoria?pagina=1',null,sessao)).json();assert.equal(page.temMais,true);assert.equal(page.registros.length,50);
 assert.match(page.registros[0].alvo,/1 a@example.test$/);assert.match(page.registros[0].ator,/ProjetosWayBrasil/);
 assert.ok(logs.some(x=>x.acao==='POST /usuarios'&&x.alvo.includes('Gestor@example.test')));assert.ok(!JSON.stringify(logs).includes(senha));
 assert.equal((await api('auditoria?pagina=0',null,sessao)).status,400);
});
