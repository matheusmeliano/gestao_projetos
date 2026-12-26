'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict');
const {once}=require('node:events');

test('bases: cadastro, login por base, isolamento e sessão', async t=>{
 const senha='segredo-sintetico', rows=new Map(), logs=[];
 let rejectAudit=false, vinculos=[];
 const bases=[{id:1,nome:'112'},{id:2,nome:'153'},{id:3,nome:'262'},{id:4,nome:'306'},{id:5,nome:'364'},{id:6,nome:'CSC'}];
 const nomeBase=id=>bases.find(b=>b.id===id)?.nome;
 const basesDo=id=>vinculos.filter(v=>v.usuarioId===id).map(v=>v.baseId).sort((a,b)=>a-b);
 const userById=id=>[...rows.values()].find(u=>u.id===id);
 let estrutura={
  Setores:[{id:7,baseId:1,nome:'Administrativo'},{id:8,baseId:1,nome:'T.I'},{id:99,baseId:1,nome:'Extra'},{id:50,baseId:2,nome:'T.I'}],
  Grupos:[{id:1,setorId:8,nome:'Sistemas'},{id:99,setorId:8,nome:'Outro'},{id:60,setorId:50,nome:'Sistemas'}],
  Subgrupos:[{id:1,grupoId:1,nome:'S1'},{id:2,grupoId:1,paiId:1,nome:'S1.1'},{id:3,grupoId:1,nome:'S3'},{id:4,grupoId:1,nome:'S4'},{id:99,grupoId:1,nome:'SX'},{id:70,grupoId:60,nome:'S3'}],
  Pastas:[{id:20,nome:'Geral',subgrupoId:3},{id:21,nome:'Geral',subgrupoId:4},{id:80,nome:'Geral',subgrupoId:70}],
  Documentos:[{id:5,subgrupoId:4,pastaId:21,arquivado:true},{id:6,subgrupoId:70,pastaId:80,arquivado:false}]
 };
 const setorDe=id=>estrutura.Setores.find(v=>v.id===id);
 const grupoDe=id=>estrutura.Grupos.find(v=>v.id===id);
 const subDe=id=>estrutura.Subgrupos.find(v=>v.id===id);
 const baseDeSetor=id=>setorDe(id)?.baseId;
 const baseDeGrupo=id=>baseDeSetor(grupoDe(id)?.setorId);
 const baseDeSub=id=>baseDeGrupo(subDe(id)?.grupoId);
 const next=lista=>1+Math.max(0,...lista.map(v=>v.id));
 const nomes=new Set();
 class Pool {
  transaction(){let snap;return {request:()=>this.request(),begin(){snap={rows:structuredClone([...rows.entries()]),estrutura:structuredClone(estrutura),vinculos:structuredClone(vinculos)};},commit(){},rollback(){rows.clear();for(const [k,v] of snap.rows)rows.set(k,v);estrutura=snap.estrutura;vinculos=snap.vinculos;}};}
  on(){return this;} async connect(){return this;}
  request(){const p={};return {input(k,type,v){p[k]=v;},async query(q){
   if(q.startsWith('INSERT dbo.Auditoria')){if(rejectAudit)throw Error('auditoria indisponível');logs.unshift({...p,dataHora:new Date()});return {recordset:[]};}
   if(q.startsWith('SELECT dataHora'))return {recordset:logs.slice(p.s,p.s+51)};
   if(q.startsWith('SELECT id,email,perfil,setorId')){const u=userById(p.id);return {recordset:u?[{id:u.id,email:u.email,perfil:u.perfil,setorId:u.setorId,baseOk:vinculos.some(v=>v.usuarioId===u.id&&v.baseId===p.base)?1:0}]:[]};}
   if(q.startsWith('SELECT id,nome,perfil,setorId,senhaHash')){const u=[...rows.values()].find(v=>v.email===p.e);return {recordset:u?[u]:[]};}
   if(q.startsWith('SELECT id,nome FROM dbo.Bases ORDER BY id'))return {recordset:bases.map(b=>({id:b.id,nome:b.nome}))};
   if(q.startsWith('SELECT b.id,b.nome FROM dbo.Bases b JOIN dbo.UsuarioBases ub ON ub.baseId=b.id WHERE ub.usuarioId=@id'))return {recordset:basesDo(p.id).map(id=>({id,nome:nomeBase(id)}))};
   if(q.startsWith('SELECT id,nome FROM dbo.Bases WHERE id=@base'))return {recordset:bases.filter(b=>b.id===p.base).map(b=>({id:b.id,nome:b.nome}))};
   if(q.startsWith('SELECT b.id,b.nome FROM dbo.Bases b JOIN dbo.UsuarioBases ub ON ub.baseId=b.id AND ub.usuarioId=@id WHERE b.id=@base'))return {recordset:vinculos.some(v=>v.usuarioId===p.id&&v.baseId===p.base)?[{id:p.base,nome:nomeBase(p.base)}]:[]};
   if(q.startsWith('SELECT id FROM dbo.Bases WHERE id=@base'))return {recordset:bases.some(b=>b.id===p.base)?[{id:p.base}]:[]};
   if(q.startsWith('INSERT dbo.UsuarioBases')){if(!vinculos.some(v=>v.usuarioId===p.id&&v.baseId===p.base))vinculos.push({usuarioId:p.id,baseId:p.base});return {recordset:[]};}
   if(q.startsWith('DELETE dbo.UsuarioBases')){vinculos=vinculos.filter(v=>v.usuarioId!==p.id);return {recordset:[]};}
   if(q.startsWith('SELECT email FROM dbo.Usuarios WITH(UPDLOCK,HOLDLOCK) WHERE id=@id')){const u=userById(p.id);return {recordset:u?[{id:u.id,email:u.email}]:[]};}
   if(q.startsWith('SELECT u.id')){
    const list=[...rows.values()].filter(u=>(p.id===undefined||u.id===p.id)&&(!q.includes('@protectedEmail')||u.email.trim().toLowerCase()!==p.protectedEmail));
    if(q.includes('b.id AS baseId'))return {recordset:list.flatMap(u=>{const bs=basesDo(u.id);return (bs.length?bs:[null]).map(id=>({id:u.id,nome:u.nome,nomePreferido:u.nomePreferido??null,email:u.email,perfil:u.perfil,setorId:u.setorId??null,setorNome:u.setorId?'Setor':null,baseId:id,baseNome:id==null?null:nomeBase(id)}));})};
    return {recordset:list.map(u=>({id:u.id,nome:u.nome,nomePreferido:u.nomePreferido??null,email:u.email,perfil:u.perfil,setorId:u.setorId??null,setorNome:u.setorId?'Setor':null}))};
   }
   if(q.startsWith('SELECT nomePreferido')||q.startsWith('UPDATE dbo.Usuarios SET nomePreferido')){const u=userById(p.id);if(q.startsWith('UPDATE')&&u)u.nomePreferido=p.n;return {recordset:u?[{nomePreferido:u.nomePreferido??null}]:[]};}
   if(q.startsWith('UPDATE dbo.Usuarios SET email=')){const u=userById(p.id);if(u){const old=u.email;Object.assign(u,{email:p.e,perfil:p.p,setorId:p.s});rows.delete(old);rows.set(u.email,u);}return {recordset:u?[{id:u.id}]:[]};}
   if(q.startsWith('DELETE dbo.Usuarios OUTPUT')){const u=userById(p.id);if(u&&u.email.trim().toLowerCase()!==p.protectedEmail){rows.delete(u.email);vinculos=vinculos.filter(v=>v.usuarioId!==u.id);return {recordset:[{id:u.id,email:u.email}]};}return {recordset:[]};}
   if(q.startsWith('SELECT senhaHash'))return {recordset:userById(p.id)?[userById(p.id)]:[]};
   if(q.startsWith('UPDATE dbo.Usuarios SET senhaHash')){const u=userById(p.id);if(u&&u.senhaHash===p.old)u.senhaHash=p.h;return {recordset:u&&u.senhaHash===p.h?[{id:u.id}]:[]};}
   if(q.startsWith('SELECT x.*,')){const table=/FROM dbo\.(\w+) x/.exec(q)[1];const scoped=table==='Setores'?estrutura.Setores.filter(v=>v.baseId===p.base):table==='Grupos'?estrutura.Grupos.filter(g=>baseDeSetor(g.setorId)===p.base):estrutura.Subgrupos.filter(s=>baseDeGrupo(s.grupoId)===p.base);return {recordset:scoped.map(x=>({...x,...(table==='Setores'?{grupos:estrutura.Grupos.filter(g=>g.setorId===x.id).length,usuarios:[...rows.values()].filter(u=>u.setorId===x.id).length}:table==='Grupos'?{subgrupos:estrutura.Subgrupos.filter(s=>s.grupoId===x.id).length}:{filhos:estrutura.Subgrupos.filter(s=>s.paiId===x.id).length,documentos:estrutura.Documentos.filter(d=>d.subgrupoId===x.id).length,pastas:estrutura.Pastas.filter(pp=>pp.subgrupoId===x.id).length,geralId:estrutura.Pastas.find(pp=>pp.subgrupoId===x.id&&pp.nome==='Geral')?.id??null})}))};}
   if(q.startsWith('SELECT x.*')&&q.includes('IN (@id,@sub)')){const table=/FROM dbo\.(\w+) x/.exec(q)[1];const base=v=>table==='Setores'?v.baseId:table==='Grupos'?baseDeSetor(v.setorId):baseDeGrupo(v.grupoId);return {recordset:estrutura[table].filter(v=>(v.id===p.id||v.id===p.sub)&&base(v)===p.base)};}
   if(/UPDATE dbo\.(Grupos|Usuarios|Subgrupos) SET (setorId|grupoId|paiId)=@sub WHERE/.test(q)){for(const stmt of q.split(';')){const m=/^UPDATE dbo\.(Grupos|Usuarios|Subgrupos) SET (setorId|grupoId|paiId)=@sub WHERE \2=@id$/.exec(stmt.trim());if(!m)continue;const [,table,key]=m;for(const v of (table==='Usuarios'?rows.values():estrutura[table]))if(v[key]===p.id){if(key==='paiId'&&p.sub>=v.id)throw Object.assign(Error('CK_Subgrupo_Ordem'),{number:547});v[key]=p.sub;}}return {recordset:[]};}
   if(q.startsWith('INSERT dbo.Pastas')&&q.includes('FROM dbo.Pastas p WHERE')){for(const pasta of estrutura.Pastas.filter(v=>v.subgrupoId===p.id)){let dest=estrutura.Pastas.find(v=>v.subgrupoId===p.sub&&v.nome===pasta.nome);if(dest&&dest.nome!=='Geral')throw Object.assign(Error('duplicada'),{number:2627});if(!dest){dest={...pasta,id:next(estrutura.Pastas),subgrupoId:p.sub};estrutura.Pastas.push(dest);}for(const doc of estrutura.Documentos)if(doc.subgrupoId===p.id&&doc.pastaId===pasta.id)Object.assign(doc,{subgrupoId:p.sub,pastaId:dest.id});}estrutura.Pastas=estrutura.Pastas.filter(v=>v.subgrupoId!==p.id);return {recordset:[]};}
   const delLevel=/^DELETE dbo\.(Setores|Grupos|Subgrupos) OUTPUT deleted\.id,deleted\.nome WHERE id=@id$/.exec(q);
   if(delLevel){const table=delLevel[1],items=estrutura[table],index=items.findIndex(v=>v.id===p.id);if(index<0)return {recordset:[]};const refs={Setores:[[rows.values(),'setorId'],[estrutura.Grupos,'setorId']],Grupos:[[estrutura.Subgrupos,'grupoId']],Subgrupos:[[estrutura.Subgrupos,'paiId'],[estrutura.Pastas,'subgrupoId'],[estrutura.Documentos,'subgrupoId']]};if(refs[table].some(([list,key])=>Array.from(list).some(v=>v[key]===p.id)))throw Object.assign(Error('FK'),{number:547});const [item]=items.splice(index,1);return {recordset:[{id:item.id,nome:item.nome??table+' '+item.id}]};}
   if(q.startsWith('SELECT p.id,p.nome,p.subgrupoId'))return {recordset:estrutura.Pastas.filter(pasta=>baseDeSub(pasta.subgrupoId)===p.base).map(pasta=>({id:pasta.id,nome:pasta.nome,subgrupoId:pasta.subgrupoId,totalDocumentos:estrutura.Documentos.filter(d=>d.pastaId===pasta.id).length}))};
   if(q.startsWith('INSERT dbo.Pastas(nome,subgrupoId) OUTPUT inserted.id SELECT @n,@sub')){const sub=subDe(p.sub);if(!sub||baseDeSub(sub.id)!==p.base)return {recordset:[]};const id=next(estrutura.Pastas);estrutura.Pastas.push({id,nome:p.n,subgrupoId:p.sub});return {recordset:[{id}]};}
   if(q.startsWith('DELETE d FROM dbo.Documentos d JOIN dbo.Pastas p')){const pasta=estrutura.Pastas.find(v=>v.id===p.id&&baseDeSub(v.subgrupoId)===p.base);if(!pasta)return {recordset:[]};estrutura.Documentos=estrutura.Documentos.filter(d=>d.pastaId!==pasta.id);estrutura.Pastas=estrutura.Pastas.filter(v=>v.id!==pasta.id);return {recordset:[{id:pasta.id}]};}
   if(q.startsWith('SELECT d.id')){assert.match(q,/WHERE t\.baseId=@base/);return {recordset:estrutura.Documentos.filter(d=>baseDeSub(d.subgrupoId)===p.base).map(d=>({id:d.id,temArquivo:true}))};}
   if(q.startsWith('SELECT d.nomeArquivo')){const d=estrutura.Documentos.find(v=>v.id===p.id&&baseDeSub(v.subgrupoId)===p.base);return {recordset:d?[{nomeArquivo:'teste.txt',arquivo:Buffer.from('teste')}]:[]};}
   if(q.startsWith('UPDATE d SET arquivado')){const d=estrutura.Documentos.find(v=>v.id===p.id&&baseDeSub(v.subgrupoId)===p.base);if(!d)return {recordset:[]};d.arquivado=p.a;return {recordset:[{id:d.id}]};}
   if(q.startsWith('DELETE d OUTPUT')){const d=estrutura.Documentos.find(v=>v.id===p.id&&baseDeSub(v.subgrupoId)===p.base);if(!d)return {recordset:[]};estrutura.Documentos=estrutura.Documentos.filter(v=>v.id!==d.id);return {recordset:[{id:d.id}]};}
   if(q.startsWith('SELECT TOP(1) s.id AS subgrupoId')){const t=estrutura.Setores.find(v=>v.baseId===p.base&&v.nome===p.setor);const g=t&&estrutura.Grupos.find(v=>v.setorId===t.id&&v.nome===p.grupo);const s=g&&estrutura.Subgrupos.find(v=>v.grupoId===g.id&&v.nome===p.subgrupo&&(v.paiId??null)===null);return {recordset:s?[{subgrupoId:s.id}]:[]};}
   if(q.startsWith('INSERT dbo.Documentos')){const sub=subDe(p.sub),pasta=estrutura.Pastas.find(v=>v.id===p.pastaId);if(!sub||!pasta||pasta.subgrupoId!==p.sub)return {recordset:[]};const id=next(estrutura.Documentos);estrutura.Documentos.push({id,subgrupoId:p.sub,pastaId:p.pastaId,titulo:p.t,arquivado:false});return {recordset:[{id}]};}
   if(q.startsWith('SELECT TOP(1) id FROM dbo.Setores WHERE baseId=@base AND nome=@setor'))return {recordset:estrutura.Setores.filter(v=>v.baseId===p.base&&v.nome===p.setor).slice(0,1).map(v=>({id:v.id}))};
   if(q.startsWith('SELECT TOP(1) id FROM dbo.Grupos WHERE setorId=@parent AND nome=@grupo'))return {recordset:estrutura.Grupos.filter(v=>v.setorId===p.parent&&v.nome===p.grupo).slice(0,1).map(v=>({id:v.id}))};
   if(q.startsWith('SELECT TOP(1) id FROM dbo.Subgrupos WHERE grupoId=@parent AND nome=@subgrupo'))return {recordset:estrutura.Subgrupos.filter(v=>v.grupoId===p.parent&&v.nome===p.subgrupo&&(v.paiId??null)===null).slice(0,1).map(v=>({id:v.id}))};
   if(q.startsWith('SELECT TOP(1) id FROM dbo.Pastas WHERE subgrupoId=@sub AND paiId IS NULL AND nome=@nome'))return {recordset:estrutura.Pastas.filter(v=>v.subgrupoId===p.sub&&(v.paiId??null)===null&&v.nome===p.nome).slice(0,1).map(v=>({id:v.id}))};
   if(q.startsWith('SELECT TOP(1) id FROM dbo.Pastas WHERE subgrupoId=@sub AND paiId=@pai AND nome=@nome'))return {recordset:estrutura.Pastas.filter(v=>v.subgrupoId===p.sub&&(v.paiId??null)===p.pai&&v.nome===p.nome).slice(0,1).map(v=>({id:v.id}))};
   if(q.startsWith('INSERT dbo.Setores(nome,baseId) OUTPUT inserted.id VALUES')){const id=next(estrutura.Setores);estrutura.Setores.push({id,baseId:p.base,nome:p.setor});return {recordset:[{id}]};}
   if(q.startsWith('INSERT dbo.Grupos(nome,setorId) OUTPUT inserted.id VALUES')){const id=next(estrutura.Grupos);estrutura.Grupos.push({id,setorId:p.parent,nome:p.grupo});return {recordset:[{id}]};}
   if(q.startsWith('INSERT dbo.Subgrupos(nome,grupoId,paiId) OUTPUT inserted.id VALUES')){const id=next(estrutura.Subgrupos);estrutura.Subgrupos.push({id,grupoId:p.parent,paiId:null,nome:p.subgrupo});return {recordset:[{id}]};}
   if(q.startsWith('INSERT dbo.Pastas(nome,subgrupoId,paiId) OUTPUT inserted.id VALUES')){const id=next(estrutura.Pastas);estrutura.Pastas.push({id,subgrupoId:p.sub,paiId:p.pai??null,nome:p.nome});return {recordset:[{id}]};}
   if(q.startsWith('INSERT dbo.Pastas(nome,subgrupoId) OUTPUT inserted.id VALUES')){const id=next(estrutura.Pastas);estrutura.Pastas.push({id,subgrupoId:p.sub,nome:'Geral'});return {recordset:[{id}]};}
   if(q.startsWith('UPDATE d SET titulo')){const d=estrutura.Documentos.find(v=>v.id===p.id&&baseDeSub(v.subgrupoId)===p.base);return {recordset:d?[{id:d.id}]:[]};}
   const insLevel=/^INSERT dbo\.(Setores|Grupos|Subgrupos)\(/.exec(q);
   if(insLevel){const level=insLevel[1],key=JSON.stringify([level,p.base,p.parent??null,p.sub??null,p.n]);if(nomes.has(key))throw Object.assign(Error('unique'),{number:level==='Setores'?2627:2601});nomes.add(key);
    if(level==='Setores'){const id=next(estrutura.Setores);estrutura.Setores.push({id,baseId:p.base,nome:p.n});return {recordset:[{id}]};}
    if(level==='Grupos'){const setor=estrutura.Setores.find(v=>v.id===p.parent&&v.baseId===p.base);if(!setor)return {recordset:[]};const id=next(estrutura.Grupos);estrutura.Grupos.push({id,setorId:setor.id,nome:p.n});return {recordset:[{id}]};}
    const grupo=estrutura.Grupos.find(v=>v.id===p.parent&&baseDeSetor(v.setorId)===p.base);if(!grupo||(p.sub!=null&&!estrutura.Subgrupos.some(v=>v.id===p.sub&&v.grupoId===grupo.id)))return {recordset:[]};const id=next(estrutura.Subgrupos);estrutura.Subgrupos.push({id,grupoId:grupo.id,paiId:p.sub??null,nome:p.n});return {recordset:[{id}]};}
   if(q.startsWith('SELECT id,nome FROM dbo.Setores WHERE baseId=@base'))return {recordset:estrutura.Setores.filter(v=>v.baseId===p.base).map(v=>({id:v.id,nome:v.nome??('Setor '+v.id)}))};
   if(q.startsWith('SELECT g.id,g.nome,g.setorId'))return {recordset:estrutura.Grupos.filter(g=>baseDeSetor(g.setorId)===p.base)};
   if(q.startsWith('SELECT s.id,s.nome,s.grupoId,s.paiId'))return {recordset:estrutura.Subgrupos.filter(s=>baseDeGrupo(s.grupoId)===p.base)};
   if(q.startsWith('UPDATE x SET nome=@n')){const table=/FROM dbo\.(\w+) x/.exec(q)[1];const base=v=>table==='Setores'?v.baseId:table==='Grupos'?baseDeSetor(v.setorId):baseDeGrupo(v.grupoId);const item=estrutura[table].find(v=>v.id===p.id&&base(v)===p.base);if(!item)return {recordset:[]};item.nome=p.n;return {recordset:[{id:item.id}]};}
   assert.match(q,/^INSERT dbo\.Usuarios/);
   if(q.includes('WHERE NOT EXISTS')){if([...rows.values()].some(u=>u.perfil==='Administrador'))return {recordset:[]};const id=rows.size+1;rows.set(p.e,{id,email:p.e,nome:p.n,perfil:'Administrador',setorId:null,senhaHash:p.h,nomePreferido:null});return {recordset:[{id}]};}
   if(rows.has(p.e))throw Object.assign(Error('duplicado'),{number:2601});
   const setorId=q.includes('FROM dbo.Setores')?(setorDe(p.s)?p.s:null):null;
   if(q.includes('FROM dbo.Setores')&&setorId===null)return {recordset:[]};
   const id=rows.size+1;rows.set(p.e,{id,email:p.e,nome:p.n,perfil:p.p,setorId,senhaHash:p.h,nomePreferido:null});return {recordset:[{id}]};
  }};}
 }
 const driver=require.resolve('mssql'); require.cache[driver]={loaded:true,exports:{ConnectionPool:Pool,ISOLATION_LEVEL:{SERIALIZABLE:'SERIALIZABLE'},NVarChar:()=>0,VarBinary:()=>0,Int:0,Bit:0,MAX:-1}};
 t.mock.method(require('./identity'),'readPassword',async()=>senha);
 process.env.ConnectionStrings__GestaoProjetos='apenas-mock';
 const {application,bootstrap}=require('./server');
 const argv=process.argv;try{process.argv=['node','server','bootstrap-admin','Inicial','a@example.test'];await bootstrap(...process.argv.slice(3));await bootstrap('Outro','b@example.test');assert.equal(rows.size,1);}finally{process.argv=argv;}
 vinculos.push({usuarioId:1,baseId:1});
 const server=application(false).listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origem=`http://127.0.0.1:${server.address().port}`;
 const api=(path,data,cookie='',method=data?'POST':'GET')=>fetch(`${origem}/api/${path}`,{method,headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest',cookie},body:data?JSON.stringify(data):undefined});
 const login=(email,pass=senha,baseId)=>api('login',{email,senha:pass,...(baseId!==undefined?{baseId}:{})});
 const cookie=r=>r.headers.get('set-cookie').split(';')[0];

 const admin=cookie(await login('a@example.test'));
 assert.equal((await api('usuarios',{})).status,401);
 assert.equal((await api('conta/nome-preferido',{nomePreferido:'Inicial escolhido'},admin,'PUT')).status,200);
 const protegido='ProjetosWayBrasil@gmail.com';
 rows.set(protegido,{...rows.get('a@example.test'),id:2,email:protegido,nomePreferido:null});
 const superSess=cookie(await login(protegido,senha,1));

 await t.test('lista de bases pública',async()=>{
  const r=await api('bases');
  assert.equal(r.status,200);
  assert.deepEqual(await r.json(),bases.map(b=>({id:b.id,nome:b.nome})));
 });

 await t.test('login define a base do ambiente',async()=>{
  const me1=await (await api('me',null,admin)).json();
  assert.equal(me1.superAdmin,false);assert.equal(me1.baseId,1);assert.equal(me1.baseNome,'112');
  assert.deepEqual(me1.bases,[{id:1,nome:'112'}]);
  const meSuper=await (await api('me',null,superSess)).json();
  assert.equal(meSuper.superAdmin,true);assert.equal(meSuper.baseId,1);
  assert.deepEqual(meSuper.bases.map(b=>b.nome),['112','153','262','306','364','CSC']);
  const semBase=await login(protegido);
  assert.equal(semBase.status,400);
  const corpoSuper=await semBase.json();
  assert.equal(corpoSuper.codigo,'SELECIONAR_BASE');
  assert.deepEqual(corpoSuper.bases.map(b=>b.nome),['112','153','262','306','364','CSC']);
  vinculos.push({usuarioId:1,baseId:2});
  const multi=await login('a@example.test');
  assert.equal(multi.status,400);
  assert.deepEqual(await multi.json(),{codigo:'SELECIONAR_BASE',bases:[{id:1,nome:'112'},{id:2,nome:'153'}]});
  assert.equal((await login('a@example.test',senha,2)).status,200);
  assert.equal((await login('a@example.test',senha,99)).status,403);
  vinculos=vinculos.filter(v=>v.usuarioId!==1);
  assert.equal((await login('a@example.test')).status,403);
  vinculos.push({usuarioId:1,baseId:1});
 });

 await t.test('troca de base pela sessão',async()=>{
  const s=cookie(await login('a@example.test'));
  vinculos.push({usuarioId:1,baseId:2});
  assert.equal((await api('sessao/base',{baseId:99},s)).status,403);
  const troca=await api('sessao/base',{baseId:2},s);
  assert.equal(troca.status,200);assert.deepEqual(await troca.json(),{baseId:2,baseNome:'153'});
  assert.equal((await (await api('me',null,s)).json()).baseId,2);
  assert.equal((await api('sessao/base',{baseId:5},superSess)).status,200);
  await api('sessao/base',{baseId:1},superSess);
  vinculos=vinculos.filter(v=>!(v.usuarioId===1&&v.baseId===2));
 });

 await t.test('vínculos de base do usuário',async()=>{
  const put=(id,listas,key=superSess)=>api(`usuarios/${id}/bases`,{bases:listas},key,'PUT');
  assert.equal((await put(1,[1,2],'')).status,401);
  assert.equal((await put(1,[1,2],admin)).status,403);
  assert.equal((await put(2,[1])).status,403);
  assert.equal((await put(999,[1])).status,404);
  assert.equal((await put('abc',[1])).status,404);
  for(const bad of [undefined,[],[0],['1'],[1,1],[99]])assert.equal((await put(1,bad)).status,400);
  assert.equal((await put(1,[1,2,3])).status,204);
  assert.deepEqual(basesDo(1),[1,2,3]);
  assert.equal(logs[0].acao,'PUT /usuarios/:id/bases');
  rejectAudit=true;try{assert.equal((await put(1,[1])).status,500);}finally{rejectAudit=false;}
  assert.deepEqual(basesDo(1),[1,2,3]);
  assert.equal((await put(1,[1])).status,204);assert.deepEqual(basesDo(1),[1]);
 });

 await t.test('cadastro de usuários exige base e setor',async()=>{
  const data={email:'novo@example.test',senha,perfil:'Gestor',setorId:8,bases:[1,2]};
  assert.equal((await api('usuarios',data,admin)).status,403);
  for(const bad of [{bases:undefined},{bases:[]},{bases:['1']},{bases:[1,1]},{bases:[99]},{senha:'curta'},{perfil:'X'},{setorId:null},{setorId:999}])assert.equal((await api('usuarios',{...data,...bad},superSess)).status,400);
  rejectAudit=true;try{assert.equal((await api('usuarios',data,superSess)).status,500);}finally{rejectAudit=false;}
  assert.ok(!rows.has('novo@example.test'));
  assert.equal((await api('usuarios',data,superSess)).status,201);
  assert.deepEqual(basesDo(3),[1,2]);
  assert.equal((await api('usuarios',data,superSess)).status,409);
  const lista=await (await api('usuarios',null,superSess)).json();
  assert.deepEqual(lista.find(u=>u.email==='novo@example.test').bases,[{id:1,nome:'112'},{id:2,nome:'153'}]);
  assert.deepEqual(lista.find(u=>u.email==='a@example.test').bases,[{id:1,nome:'112'}]);
  assert.ok(!lista.some(u=>u.email===protegido));
 });

 await t.test('isolamento por base',async()=>{
  const sBase1=cookie(await login('a@example.test'));
  assert.deepEqual((await (await api('hierarquia/setores',null,sBase1)).json()).map(x=>x.id).sort((a,b)=>a-b),[7,8,99]);
  assert.deepEqual((await (await api('documentos',null,sBase1)).json()).map(d=>d.id),[5]);
  const superBase2=cookie(await login(protegido,senha,2));
  assert.deepEqual((await (await api('hierarquia/setores',null,superBase2)).json()).map(x=>x.id),[50]);
  assert.deepEqual((await (await api('documentos',null,superBase2)).json()).map(d=>d.id),[6]);
  const form=(bases,setor,grupo,subgrupo,pasta,criar)=>{const f=new FormData();f.append('titulo','Doc');f.append('bases',bases);f.append('setor',setor);f.append('grupo',grupo);f.append('subgrupo',subgrupo);f.append('pasta',pasta);if(criar!==undefined)f.append('criar',criar);f.append('arquivo',new Blob(['x']),'a.txt');return f;};
  const enviar=(key,body)=>fetch(`${origem}/api/documentos`,{method:'POST',headers:{'X-Requested-With':'XMLHttpRequest',cookie:key},body});
  assert.equal((await enviar(sBase1,form('1,2','T.I','Sistemas','S3','Geral'))).status,403);
  const inicial=estrutura.Documentos.length;
  // caminho ausente em uma base: pede confirmação sem gravar nada
  const confirma=await enviar(superSess,form('1,2','T.I','Sistemas','S4','Geral'));
  assert.equal(confirma.status,200);
  assert.deepEqual(await confirma.json(),{confirmar:[{id:2,nome:'153'}]});
  assert.equal(estrutura.Documentos.length,inicial);
  // "Não": grava apenas nas bases onde o caminho já existe
  const recusa=await enviar(superSess,form('1,2','T.I','Sistemas','S4','Geral','0'));
  assert.equal(recusa.status,201);
  assert.deepEqual(await recusa.json(),{bases:['112'],ignoradas:['153']});
  assert.equal(estrutura.Documentos.length,inicial+1);
  // "Sim": cria a estrutura faltante (subgrupo e pasta) reaproveitando setor e grupo existentes
  const setores2=estrutura.Setores.filter(v=>v.baseId===2).length;
  const cria=await enviar(superSess,form('1,2','T.I','Sistemas','S4','Geral','1'));
  assert.equal(cria.status,201);
  assert.deepEqual(await cria.json(),{bases:['112','153'],ignoradas:[]});
  assert.equal(estrutura.Documentos.length,inicial+3);
  assert.equal(estrutura.Setores.filter(v=>v.baseId===2).length,setores2);
  const sub2=estrutura.Subgrupos.find(v=>v.nome==='S4'&&baseDeSub(v.id)===2), pasta2=estrutura.Pastas.find(v=>v.subgrupoId===sub2?.id&&v.nome==='Geral');
  assert.ok(sub2&&pasta2);
  assert.ok(estrutura.Documentos.some(d=>d.subgrupoId===sub2.id&&d.pastaId===pasta2.id));
  // caminho já existente nas duas bases: grava direto, sem confirmação
  const multi=await enviar(superSess,form('1,2','T.I','Sistemas','S3','Geral'));
  assert.equal(multi.status,201);
  assert.deepEqual(await multi.json(),{bases:['112','153'],ignoradas:[]});
  assert.equal(estrutura.Documentos.length,inicial+5);
  assert.ok(estrutura.Documentos.some(d=>d.subgrupoId===3&&d.pastaId===20));
  assert.ok(estrutura.Documentos.some(d=>d.subgrupoId===70&&d.pastaId===80));
  // base atual sem a pasta escolhida também pede confirmação
  const soBase1=await enviar(sBase1,form('1','T.I','Sistemas','S3','Inexistente'));
  assert.equal(soBase1.status,200);
  assert.deepEqual(await soBase1.json(),{confirmar:[{id:1,nome:'112'}]});
  assert.equal(estrutura.Documentos.length,inicial+5);
  assert.equal((await api('logout',{},sBase1)).status,204);
  assert.equal((await api('me',null,sBase1)).status,401);
 });

 await t.test('nomes duplicados na hierarquia',async()=>{
  for(const [path,parent,mensagem] of [
   ['setores',{},'Já existe um setor com esse nome.'],
   ['grupos',{setorId:7},'Já existe um grupo com esse nome neste setor.'],
   ['subgrupos',{grupoId:1},'Já existe um subgrupo com esse nome na raiz deste grupo.']
  ]){
   const body={...parent,nome:'Operações'};
   assert.equal((await api(path,body,superSess)).status,201);
   const conflito=await api(path,body,superSess);assert.equal(conflito.status,409);
   assert.deepEqual(await conflito.json(),{codigo:'NOME_DUPLICADO',mensagem});
  }
 });

 assert.ok(logs.some(x=>x.acao==='POST /usuarios'&&x.alvo.includes('novo@example.test')));
 assert.ok(!JSON.stringify(logs).includes(senha));
 assert.equal((await api('auditoria?pagina=0',null,superSess)).status,400);
});
