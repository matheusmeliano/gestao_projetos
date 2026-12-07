'use strict';
const express=require('express'), sql=require('mssql'), path=require('node:path');
const {randomBytes}=require('node:crypto'), {readFileSync}=require('node:fs');
const {hash,verify,readPassword}=require('./identity');
const disposition=require('content-disposition'), isEmail=require('validator/lib/isEmail');
const env=process.env, admin='Administrador', gestor='Gestor';
const text=(s,n)=>typeof s==='string' && s.trim().length>0 && s.trim().length<=n;
const email=s=>text(s,254)&&isEmail(s.trim(),{require_tld:false});
const password=s=>typeof s==='string' && s.length>=12 && s.length<=256;
const positive=n=>Number.isInteger(n)&&n>0&&n<=2147483647;
function fail(status){throw Object.assign(new Error(),{status});}
let pool;
async function query(statement,params={}) {
  if(!env.ConnectionStrings__GestaoProjetos) fail(503);
  if(!pool) pool=new sql.ConnectionPool(env.ConnectionStrings__GestaoProjetos).on('error',()=>{}).connect().catch(e=>{pool=null;throw e;});
  const request=(await pool).request();
  for(const [k,v] of Object.entries(params)) request.input(k,k==='file'?sql.VarBinary(sql.MAX):['scope','sub','parent','id','s'].includes(k)?sql.Int:k==='a'?sql.Bit:sql.NVarChar(sql.MAX),v);
  return (await request.query(statement)).recordset;
}
async function bootstrap(name,address){
  if(process.argv.length!==5||!text(name,160)||!email(address))throw Error('Uso: npm run bootstrap-admin -- "Nome" "email@dominio"');
  const p=await readPassword(); if(!password(p))throw Error('Comprimento inválido.');
  const rows=await query("INSERT dbo.Usuarios(nome,email,senhaHash,perfil) OUTPUT inserted.id SELECT @n,@e,@h,'Administrador' WHERE NOT EXISTS(SELECT 1 FROM dbo.Usuarios WITH(UPDLOCK,HOLDLOCK) WHERE perfil='Administrador')",{n:name.trim(),e:address.trim(),h:await hash(p)});
  console.log(rows.length?'Administrador criado.':'Administrador já existe; nenhuma alteração.');
}
const subs=' FROM dbo.Subgrupos s JOIN dbo.Grupos g ON g.id=s.grupoId';
const docs=' FROM dbo.Documentos d JOIN dbo.Subgrupos s ON s.id=d.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId WHERE (@scope=0 OR g.setorId=@scope)';
const dest='SELECT s.id'+subs+' WHERE s.id=@sub AND (@scope=0 OR g.setorId=@scope)';
const levels={
 setores:['SELECT id,nome FROM dbo.Setores WHERE @scope=0 OR id=@scope','INSERT dbo.Setores(nome) OUTPUT inserted.id SELECT @n WHERE @scope=0'],
 grupos:['SELECT id,nome,setorId FROM dbo.Grupos WHERE @scope=0 OR setorId=@scope','INSERT dbo.Grupos(nome,setorId) OUTPUT inserted.id SELECT @n,id FROM dbo.Setores WHERE id=@parent AND (@scope=0 OR id=@scope)'],
 subgrupos:['SELECT s.id,s.nome,s.grupoId,s.paiId'+subs+' WHERE @scope=0 OR g.setorId=@scope','INSERT dbo.Subgrupos(nome,grupoId,paiId) OUTPUT inserted.id SELECT @n,g.id,@sub FROM dbo.Grupos g WHERE g.id=@parent AND (@scope=0 OR g.setorId=@scope) AND (@sub IS NULL OR EXISTS(SELECT 1 FROM dbo.Subgrupos p WHERE p.id=@sub AND p.grupoId=g.id))']
};
function application(secure){
 const app=express(), api=express.Router(), sessions=new Map(), ttl=4*3600000;
 const cookie=secure?'__Host-gp':'gp-dev', options={httpOnly:true,sameSite:'strict',secure,path:'/'};
 setInterval(()=>{for(const [k,s] of sessions)if(s.until<=Date.now())sessions.delete(k);},60000).unref();
 app.disable('x-powered-by');
 if(!secure)app.use((r,s,next)=>/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(r.headers.host||'')?next():s.sendStatus(400));
 app.use('/api',api);
 api.use((r,s,next)=>{s.set('Cache-Control','no-store'); if(r.method!=='GET'&&r.get('X-Requested-With')!=='XMLHttpRequest')fail(403);next();});
 const json=[(r,s,next)=>r.is('application/json')?next():s.sendStatus(415),express.json({limit:11*1024*1024,inflate:false}),(r,s,next)=>{if(!r.body||Array.isArray(r.body))fail(400);next();}];
 api.post('/login',...json,async(r,s)=>{const {email:e,senha}=r.body;if(!email(e)||typeof senha!=='string'||!senha.length||senha.length>256)fail(401);
 const [row]=await query('SELECT id,nome,perfil,setorId,senhaHash,nomePreferido FROM dbo.Usuarios WHERE email=@e',{e:e.trim()});if(!row||!await verify(senha,row.senhaHash))fail(401);
 const {nome,perfil,setorId}=row, me={nome,perfil,setorId,nomePreferido:row.nomePreferido??null}, token=randomBytes(32).toString('hex');sessions.set(token,{id:row.id,me,until:Date.now()+ttl});s.cookie(cookie,token,options).json(me);});
 api.use((r,s,next)=>{const token=(r.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookie+'='))?.slice(cookie.length+1);const session=sessions.get(token);if(!session||session.until<=Date.now())fail(401);r.token=token;r.me=session.me;r.scope=r.me.perfil===admin?0:r.me.setorId??-1;next();});
 const roles=(...allowed)=>(r,s,next)=>allowed.includes(r.me.perfil)?next():s.sendStatus(403);
 api.get('/me',async(r,s)=>{
  const [row]=await query('SELECT nomePreferido FROM dbo.Usuarios WHERE id=@id',{id:sessions.get(r.token).id});if(!row)fail(401);
  s.json({...r.me,nomePreferido:row.nomePreferido});
 });
 api.put('/conta/nome-preferido',...json,async(r,s)=>{
  const {nomePreferido}=r.body;if(!text(nomePreferido,160))fail(400);
  const [row]=await query('UPDATE dbo.Usuarios SET nomePreferido=@n OUTPUT inserted.nomePreferido WHERE id=@id',{id:sessions.get(r.token).id,n:nomePreferido.trim()});if(!row)fail(404);
  s.json(row);
 });
 api.post('/logout',(r,s)=>{sessions.delete(r.token);s.clearCookie(cookie,options).status(204).end();});
 api.use(async(r,s,next)=>{
  if(!r.me.nomePreferido?.trim()){
   const [row]=await query('SELECT nomePreferido FROM dbo.Usuarios WHERE id=@id',{id:sessions.get(r.token).id});
   if(!row?.nomePreferido?.trim())return s.status(403).json({erro:'Defina seu nome de exibição para continuar.'});
   r.me.nomePreferido=row.nomePreferido;
  }
  next();
 });
 api.post('/usuarios',roles(admin),...json,async(r,s)=>{const {email:e,senha,perfil,setorId=null}=r.body;if(!email(e)||!password(senha)||![admin,gestor,'Colaborador'].includes(perfil)||!(perfil===admin&&setorId===null||positive(setorId)))fail(400);
 s.status(201).json((await query('INSERT dbo.Usuarios(nome,email,senhaHash,perfil,setorId) OUTPUT inserted.id VALUES(@n,@e,@h,@p,@s)',{n:'',e:e.trim(),h:await hash(senha),p:perfil,s:setorId}))[0]);});
 const users='SELECT u.id,u.nome,u.nomePreferido,u.email,u.perfil,u.setorId,t.nome AS setorNome FROM dbo.Usuarios u LEFT JOIN dbo.Setores t ON t.id=u.setorId';
 const showUser=async(id,s)=>{const [row]=await query(users+' WHERE u.id=@id',{id});if(!row)fail(404);s.json(row);};
 const revoke=(id,keep)=>{for(const [token,v] of sessions)if(v.id===id&&token!==keep)sessions.delete(token);};
 api.get('/conta',(r,s)=>showUser(sessions.get(r.token).id,s));
 api.put('/conta/senha',...json,async(r,s)=>{
  const {senhaAtual,novaSenha}=r.body,id=sessions.get(r.token).id;
  if(typeof senhaAtual!=='string'||!senhaAtual.length||senhaAtual.length>256||!password(novaSenha))fail(400);
  const [u]=await query('SELECT senhaHash FROM dbo.Usuarios WHERE id=@id',{id});if(!u||!await verify(senhaAtual,u.senhaHash))fail(403);
  const rows=await query('UPDATE dbo.Usuarios SET senhaHash=@h OUTPUT inserted.id WHERE id=@id AND senhaHash COLLATE Latin1_General_100_BIN2=@old',{id,h:await hash(novaSenha),old:u.senhaHash});if(!rows.length)fail(409);
  revoke(id,r.token);s.status(204).end();
 });
 api.get('/usuarios',roles(admin),async(r,s)=>s.json(await query(users+' ORDER BY u.nome,u.id')));
 api.get('/usuarios/:id',roles(admin),(r,s)=>showUser(+r.params.id,s));
 api.put('/usuarios/:id',roles(admin),...json,async(r,s)=>{
  const {email:e,perfil,setorId=null}=r.body,id=+r.params.id;
  if(!email(e)||![admin,gestor,'Colaborador'].includes(perfil)||!(perfil===admin&&setorId===null||positive(setorId)))fail(400);
  if(id===sessions.get(r.token).id&&perfil!==admin)fail(409);
  const rows=await query('UPDATE dbo.Usuarios SET email=@e,perfil=@p,setorId=@s OUTPUT inserted.id WHERE id=@id',{id,e:e.trim(),p:perfil,s:setorId});if(!rows.length)fail(404);
  revoke(id);s.status(204).end();
 });
 const rename={setores:' FROM dbo.Setores x WHERE x.id=@id AND @scope=0',grupos:' FROM dbo.Grupos x WHERE x.id=@id AND (@scope=0 OR x.setorId=@scope)',subgrupos:' FROM dbo.Subgrupos x JOIN dbo.Grupos g ON g.id=x.grupoId WHERE x.id=@id AND (@scope=0 OR g.setorId=@scope)'};
 for(const [level,[select,insert]] of Object.entries(levels)){
 api.put('/'+level+'/:id',roles(admin),...json,async(r,s)=>{const {nome}=r.body;if(!text(nome,160))fail(400);const rows=await query('UPDATE x SET nome=@n OUTPUT inserted.id'+rename[level],{n:nome.trim(),scope:r.scope,id:+r.params.id});if(!rows.length)fail(404);s.status(204).end();});
 api.get('/'+level,async(r,s)=>s.json(await query(select+(level==='subgrupos'?' ORDER BY s.nome,s.id':' ORDER BY nome,id'),{scope:r.scope})));
 api.post('/'+level,roles(admin),...json,async(r,s)=>{const {nome,setorId,grupoId,paiId=null}=r.body,parent=level==='grupos'?setorId:grupoId;if(!text(nome,160)||level!=='setores'&&!positive(parent)||level==='subgrupos'&&paiId!==null&&!positive(paiId))fail(400);const [row]=await query(insert,{n:nome.trim(),parent:parent??null,sub:level==='subgrupos'?paiId:null,scope:r.scope});if(!row)fail(404);s.status(201).json(row);});}
 api.param('id',(r,s,next,id)=>/^-?\d+$/.test(id)&&Number(id)>=-2147483648&&Number(id)<=2147483647?next():s.sendStatus(404));
 api.get('/documentos',async(r,s)=>{const {q='',arquivados='false'}=r.query;if(typeof q!=='string'||q.length>240||typeof arquivados!=='string'||!/^(true|false)$/i.test(arquivados))fail(400);s.json(await query("SELECT d.id,d.titulo,d.subgrupoId,d.arquivado"+docs+" AND d.arquivado=@a AND (@q='' OR CHARINDEX(@q,d.titulo)>0) ORDER BY d.titulo,d.id",{scope:r.scope,q,a:arquivados.toLowerCase()==='true'}));});
 api.get('/documentos/:id/download',async(r,s)=>{const [row]=await query('SELECT d.nomeArquivo,d.arquivo'+docs+' AND d.id=@id',{scope:r.scope,id:+r.params.id});if(!row)fail(404);s.set({'X-Content-Type-Options':'nosniff','Content-Disposition':disposition(row.nomeArquivo),'Content-Type':'application/octet-stream'}).send(row.arquivo);});
 api.use('/documentos',roles(admin,gestor));
 for(const [action,a] of [['arquivar',true],['restaurar',false]]) api.post('/documentos/:id/'+action,async(r,s)=>{if(!(await query('UPDATE d SET arquivado=@a OUTPUT inserted.id'+docs+' AND d.id=@id',{scope:r.scope,id:+r.params.id,a})).length)fail(404);s.status(204).end();});
 const save=[(r,s,next)=>r.is('multipart/form-data')?next():s.sendStatus(415),express.raw({type:'multipart/form-data',inflate:false,limit:11*1024*1024}),async(r,s)=>{
 let form;try{form=await new Response(r.body,{headers:{'Content-Type':r.get('Content-Type')}}).formData();}catch{fail(400);}
 const t=form.get('titulo'),value=form.get('subgrupoId'),sub=Number(value),f=form.get('arquivo'),id=r.params.id===undefined?null:+r.params.id;
 if(!text(t,240)||typeof value!=='string'||!/^\+?\d+$/.test(value.trim())||!positive(sub)||id===null&&!f)fail(400);
 let n=null,file=null;if(f!==null){if(typeof f==='string'||!f.size||f.size>10485760)fail(400);n=path.win32.basename(f.name);if(!text(n,255)||/\p{Cc}/u.test(n))fail(400);file=Buffer.from(await f.arrayBuffer());}
 const statement=id===null?'INSERT dbo.Documentos(titulo,subgrupoId,nomeArquivo,arquivo) OUTPUT inserted.id SELECT @t,@sub,@n,@file WHERE EXISTS('+dest+')':'UPDATE d SET titulo=@t,subgrupoId=@sub,nomeArquivo=COALESCE(@n,d.nomeArquivo),arquivo=COALESCE(@file,d.arquivo) OUTPUT inserted.id'+docs+' AND d.id=@id AND EXISTS('+dest+')';
 const [row]=await query(statement,{t:t.trim(),sub,n,file,id,scope:r.scope});if(!row)fail(404);s.status(id===null?201:200).json(row);}];
 api.post('/documentos',...save);api.put('/documentos/:id',...save);
 app.use(express.static(path.join(__dirname,'wwwroot')));app.use((err,r,s,next)=>{const code=[2601,2627,547].includes(err.number)?409:err.status||500;s.status(code).end();});return app;
}
async function main(){if(process.argv[2]==='bootstrap-admin'){try{await bootstrap(...process.argv.slice(3));}finally{if(pool)await (await pool).close();}return;}
 const host=env.GP_HOST||'127.0.0.1',port=Number(env.GP_PORT||3000),secure=Boolean(env.GP_TLS_CERT&&env.GP_TLS_KEY);
 if(!secure&&(env.GP_TLS_CERT||env.GP_TLS_KEY||env.NODE_ENV==='production'||!['127.0.0.1','::1'].includes(host)))throw Error('HTTPS obrigatório para implantação.');
 const app=application(secure),server=secure?require('node:https').createServer({cert:readFileSync(env.GP_TLS_CERT),key:readFileSync(env.GP_TLS_KEY)},app):require('node:http').createServer(app);
 server.listen(port,host,()=>console.log(`Portal: ${secure?'https':'http'}://${host.includes(':')?'['+host+']':host}:${server.address().port}/`));}
module.exports={application,bootstrap};
if(require.main===module)main().catch(()=>{console.error('Não foi possível iniciar ou executar o comando. Verifique argumentos, terminal e configuração.');process.exitCode=1;});
