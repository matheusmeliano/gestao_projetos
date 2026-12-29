'use strict';
const express=require('express'), sql=require('mssql'), path=require('node:path');
const {randomBytes,X509Certificate}=require('node:crypto'), {readFileSync}=require('node:fs'), {deflateRawSync}=require('node:zlib');
const {hash,verify,readPassword}=require('./identity');
const isEmail=require('validator/lib/isEmail');
const env=process.env, admin='Administrador', gestor='Gestor';
const text=(s,n)=>typeof s==='string' && s.trim().length>0 && s.trim().length<=n;
// Nome de exibição exige nome e sobrenome: a saudação mostra as duas partes, então uma palavra só não basta.
const nomeCompleto=s=>text(s,160)&&s.trim().split(/\s+/).length>1;
const email=s=>text(s,254)&&isEmail(s.trim(),{require_tld:false});
const protectedEmail='projetoswaybrasil@gmail.com';
const password=s=>typeof s==='string' && s.length>=6 && s.length<=256;
const positive=n=>Number.isInteger(n)&&n>0&&n<=2147483647;
// Antecedência, em dias, do aviso de renovação do certificado exibido a superadministrador e administradores.
const avisoCertificadoDias=30;
function fail(status,body){throw Object.assign(new Error(),{status,body});}
// Cabeçalho de nome de arquivo preservando acentos: valor ASCII para compatibilidade e filename* (RFC 5987) em UTF-8.
const anexo=(nome,tipo='attachment')=>{const limpo=String(nome).replace(/["\\\r\n]/g,'_');const ascii=limpo.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^\x20-\x7e]/g,'_');return tipo+'; filename="'+ascii+'"; filename*=UTF-8\'\''+encodeURIComponent(limpo).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());};
let pool;
const reserved=e=>e.trim().toLowerCase()===protectedEmail;
async function connection(){
  if(!env.ConnectionStrings__GestaoProjetos) fail(503);
  if(!pool) pool=new sql.ConnectionPool(env.ConnectionStrings__GestaoProjetos).on('error',()=>{}).connect().catch(e=>{pool=null;throw e;});
  return pool;
}
async function query(statement,params={},tx){
  const request=(tx||await connection()).request();
  for(const [k,v] of Object.entries(params)) request.input(k,k==='file'?sql.VarBinary(sql.MAX):['base','sub','parent','id','s','pai','pastaId','tz','me'].includes(k)?sql.Int:k==='a'?sql.Bit:sql.NVarChar(sql.MAX),v);
  return (await request.query(statement)).recordset;
}
const context=new (require('node:async_hooks').AsyncLocalStorage)();
const audit=(base,ator,acao,alvo,tx)=>query('INSERT dbo.Auditoria(baseId,ator,acao,alvo) VALUES(@base,@ator,@acao,@alvo)',{base,ator,acao,alvo},tx);
async function portalQuery(statement,params={}){
 const r=context.getStore(), route=r.route?.path;
 // The audit trail records data changes only: reads, sign-in and the trail itself are not audited.
 if(!r.actor||statement.startsWith('SELECT')||route==='/auditoria')return query(statement,params);
 const tx=(await connection()).transaction();await tx.begin();
 try{
  const rows=await query(statement,params,tx);
  if(rows.length){
   const id=params.id??rows[0].id, address=params.e??(route.startsWith('/usuarios')||route==='/conta'?rows.length===1?rows[0].email:null:null);
   const target=[route.split('/')[1],id,address].filter(x=>x!=null).join(' ');
   await audit(r.base,r.actor,r.method+' '+route,target,tx);
  }
  await tx.commit();return rows;
 }catch(err){await tx.rollback();throw err;}
}
async function bootstrap(name,address){
  if(process.argv.length!==5||!text(name,160)||!email(address))throw Error('Uso: npm run bootstrap-admin -- "Nome" "email@dominio"');
  const p=await readPassword(); if(!password(p))throw Error('Comprimento inválido.');
  const rows=await query("INSERT dbo.Usuarios(nome,email,senhaHash,perfil) OUTPUT inserted.id SELECT @n,@e,@h,'Administrador' WHERE NOT EXISTS(SELECT 1 FROM dbo.Usuarios WITH(UPDLOCK,HOLDLOCK) WHERE (@reserved=0 AND perfil='Administrador') OR LOWER(LTRIM(RTRIM(email)))=LOWER(@e))",{n:name.trim(),e:address.trim(),reserved:reserved(address)?'1':'0',h:await hash(p)});
  console.log(rows.length?'Administrador criado.':'Administrador já existe; nenhuma alteração.');
}
const subs=' FROM dbo.Subgrupos s JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId';
const docs=' FROM dbo.Documentos d JOIN dbo.Subgrupos s ON s.id=d.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE t.baseId=@base';
// Restrição herdada: devolve true quando a pasta informada (ou qualquer ancestral dela) carrega a restrição indicada. Impede desocultar/destrancar um item preso dentro de uma pasta ainda restrita.
const restricaoAcima=async(pastaId,coluna,base)=>pastaId!=null&&(await query('DECLARE @arvore TABLE(id int PRIMARY KEY);WITH a AS (SELECT @pastaId AS id UNION ALL SELECT p.paiId FROM dbo.Pastas p JOIN a ON p.id=a.id WHERE p.paiId IS NOT NULL) INSERT @arvore SELECT id FROM a;SELECT TOP(1) 1 AS r FROM dbo.Pastas p JOIN dbo.Subgrupos s ON s.id=p.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId JOIN @arvore a ON a.id=p.id WHERE t.baseId=@base AND p.'+coluna+'=1',{pastaId,base})).length>0;
// Pasta imediatamente superior: paiId de uma pasta ou pastaId de um documento, restrita à base.
const paiDaPasta=(id,base)=>query('SELECT TOP(1) p.paiId FROM dbo.Pastas p JOIN dbo.Subgrupos s ON s.id=p.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE p.id=@id AND t.baseId=@base',{id,base});
const pastaDoDocumento=(id,base)=>query('SELECT TOP(1) d.pastaId'+docs+' AND d.id=@id',{base,id});
const PAI_OCULTO='É necessário desarquivar a pasta superior primeiro.', PAI_TRANCADO='É necessário destrancar a pasta superior primeiro.';
const dest='SELECT s.id'+subs+' WHERE s.id=@sub AND t.baseId=@base';
const levels={
 setores:['SELECT id,nome FROM dbo.Setores WHERE baseId=@base','INSERT dbo.Setores(nome,baseId) OUTPUT inserted.id SELECT @n,@base WHERE EXISTS(SELECT 1 FROM dbo.Bases WHERE id=@base)'],
 grupos:['SELECT g.id,g.nome,g.setorId FROM dbo.Grupos g JOIN dbo.Setores t ON t.id=g.setorId WHERE t.baseId=@base','INSERT dbo.Grupos(nome,setorId) OUTPUT inserted.id SELECT @n,t.id FROM dbo.Setores t WHERE t.id=@parent AND t.baseId=@base'],
 subgrupos:['SELECT s.id,s.nome,s.grupoId,s.paiId'+subs+' WHERE t.baseId=@base','INSERT dbo.Subgrupos(nome,grupoId,paiId) OUTPUT inserted.id SELECT @n,g.id,@sub FROM dbo.Grupos g JOIN dbo.Setores t ON t.id=g.setorId WHERE g.id=@parent AND t.baseId=@base AND (@sub IS NULL OR EXISTS(SELECT 1 FROM dbo.Subgrupos p WHERE p.id=@sub AND p.grupoId=g.id))']
};
const rawQuery=query;
// Empacotamento ZIP sem dependências: as pastas entram como diretórios e os arquivos são comprimidos com deflate.
const zipTabela=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
const crc32=b=>{let c=0xffffffff;for(const x of b)c=zipTabela[(c^x)&0xff]^(c>>>8);return (c^0xffffffff)>>>0;};
function zip(itens){
 const partes=[],centro=[];let offset=0;
 for(const it of itens){
  const nome=Buffer.from(it.nome,'utf8'),dados=it.dir?Buffer.alloc(0):it.dados;
  const crc=it.dir?0:crc32(dados),comp=it.dir?Buffer.alloc(0):deflateRawSync(dados),metodo=it.dir?0:8;
  const cab=Buffer.alloc(30);
  cab.writeUInt32LE(0x04034b50,0);cab.writeUInt16LE(20,4);cab.writeUInt16LE(0x0800,6);cab.writeUInt16LE(metodo,8);
  cab.writeUInt32LE(crc,14);cab.writeUInt32LE(comp.length,18);cab.writeUInt32LE(dados.length,22);cab.writeUInt16LE(nome.length,26);
  partes.push(cab,nome,comp);centro.push({nome,crc,comp:comp.length,tam:dados.length,metodo,offset});
  offset+=cab.length+nome.length+comp.length;
 }
 const inicio=offset;
 for(const c of centro){
  const h=Buffer.alloc(46);
  h.writeUInt32LE(0x02014b50,0);h.writeUInt16LE(20,4);h.writeUInt16LE(20,6);h.writeUInt16LE(0x0800,8);h.writeUInt16LE(c.metodo,10);
  h.writeUInt32LE(c.crc,16);h.writeUInt32LE(c.comp,20);h.writeUInt32LE(c.tam,24);h.writeUInt16LE(c.nome.length,28);h.writeUInt32LE(c.offset,42);
  partes.push(h,c.nome);offset+=h.length+c.nome.length;
 }
 const fim=Buffer.alloc(22);
 fim.writeUInt32LE(0x06054b50,0);fim.writeUInt16LE(centro.length,8);fim.writeUInt16LE(centro.length,10);fim.writeUInt32LE(offset-inicio,12);fim.writeUInt32LE(inicio,16);
 partes.push(fim);
 return Buffer.concat(partes);
}
// Certificado que o HTTPS realmente serve: é a fonte da validade usada no aviso de renovação.
// Aceita as mesmas opções do createServer (PEM ou PFX) e devolve null quando não for possível lê-lo.
function certificadoEmUso(opcoes){
 if(!opcoes)return null;
 try{
  const der=require('node:tls').createSecureContext(opcoes).context.getCertificate();
  return der?.length?new X509Certificate(der):null;
 }catch{return null;}
}
function application(secure,certificado){
 const app=express(), api=express.Router(), sessions=new Map(), ttl=4*3600000;
 const cookie=secure?'__Host-gp':'gp-dev', options={httpOnly:true,sameSite:'strict',secure,path:'/'};
 setInterval(()=>{for(const [k,s] of sessions)if(s.until<=Date.now())sessions.delete(k);},60000).unref();
 app.disable('x-powered-by');
 if(!secure)app.use((r,s,next)=>/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(r.headers.host||'')?next():s.sendStatus(400));
 const txQuery=(tx,statement,params)=>rawQuery(statement,params,tx);
 const query=portalQuery;
 app.use('/api',(r,s,next)=>context.run(r,next),api);
 api.use((r,s,next)=>{s.set('Cache-Control','no-store'); if(r.method!=='GET'&&r.get('X-Requested-With')!=='XMLHttpRequest')fail(403);next();});
 const json=[(r,s,next)=>r.is('application/json')?next():s.sendStatus(415),express.json({limit:11*1024*1024,inflate:false}),(r,s,next)=>{if(!r.body||Array.isArray(r.body))fail(400);next();}];
 api.post('/login',...json,async(r,s)=>{const {email:e,senha,baseId}=r.body;if(!email(e)||typeof senha!=='string'||!senha.length||senha.length>256)fail(401);
 const [row]=await query('SELECT id,nome,perfil,setorId,senhaHash,nomePreferido,email,CAST(CASE WHEN DATALENGTH(foto)>0 THEN 1 ELSE 0 END AS bit) AS temFoto FROM dbo.Usuarios WHERE email=@e',{e:e.trim()});if(!row||!await verify(senha,row.senhaHash)){fail(401);}
 const superAdmin=row.perfil===admin&&row.email.toLowerCase()===protectedEmail;
 const bases=superAdmin?await query('SELECT id,nome FROM dbo.Bases ORDER BY id'):await query('SELECT b.id,b.nome FROM dbo.Bases b JOIN dbo.UsuarioBases ub ON ub.baseId=b.id WHERE ub.usuarioId=@id ORDER BY b.id',{id:row.id});
 if(!superAdmin&&!bases.length)return s.status(403).json({erro:'Sua conta não possui base vinculada. Procure o administrador.'});
 let chosen=null;
 if(baseId!==undefined&&baseId!==null&&baseId!==''){
  const alvo=Number(baseId);if(!positive(alvo)||!bases.some(b=>b.id===alvo))return s.status(403).json({erro:'Base não autorizada.'});
  chosen=bases.find(b=>b.id===alvo);
 }else if(bases.length===1)chosen=bases[0];
 else if(bases.length>1)return s.status(400).json({codigo:'SELECIONAR_BASE',bases:bases.map(({id,nome})=>({id,nome}))});
 const me={id:row.id,nome:row.nome,perfil:row.perfil,setorId:row.setorId,nomePreferido:row.nomePreferido??null,temFoto:!!row.temFoto,superAdmin,baseId:chosen?.id??null,baseNome:chosen?.nome??null,bases:bases.map(({id,nome})=>({id,nome}))};
 if(reserved(row.email))me.contaProtegida=true;
 const token=randomBytes(32).toString('hex'),actor=`${row.id} ${row.email}`;sessions.set(token,{id:row.id,actor,me,until:Date.now()+ttl});s.cookie(cookie,token,options).json(me);});
 // Bases do login: filtradas pelo e-mail informado, para o usuário escolher apenas entre as bases vinculadas a ele.
 api.get('/bases',async(r,s)=>{
  const termo=r.query.email;
  if(typeof termo!=='string'||!email(termo))return s.json([]);
  const [row]=await query('SELECT id,perfil,email FROM dbo.Usuarios WHERE email=@e',{e:termo.trim()});
  if(!row)return s.json([]);
  const superAdmin=row.perfil===admin&&row.email.toLowerCase()===protectedEmail;
  s.json(superAdmin?await query('SELECT id,nome FROM dbo.Bases ORDER BY id'):await query('SELECT b.id,b.nome FROM dbo.Bases b JOIN dbo.UsuarioBases ub ON ub.baseId=b.id WHERE ub.usuarioId=@id ORDER BY b.id',{id:row.id}));
 });
 api.use(async(r,s,next)=>{const token=(r.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookie+'='))?.slice(cookie.length+1);const session=sessions.get(token);if(!session||session.until<=Date.now())fail(401);
 const [current]=await query('SELECT id,email,perfil,setorId,(SELECT COUNT(*) FROM dbo.UsuarioBases ub WHERE ub.usuarioId=@id AND ub.baseId=@base) AS baseOk FROM dbo.Usuarios WHERE id=@id',{id:session.id,base:session.me.baseId??0});
 if(!current||`${current.id} ${current.email}`!==session.actor||current.perfil!==session.me.perfil||current.setorId!==session.me.setorId||(!session.me.superAdmin&&current.baseOk<1)||!sessions.has(token)){sessions.delete(token);fail(401);}r.token=token;r.actor=session.actor;r.me=session.me;r.base=r.me.baseId;next();});
 const roles=(...allowed)=>(r,s,next)=>allowed.includes(r.me.perfil)?next():s.sendStatus(403);
 api.get('/me',async(r,s)=>{
  const [row]=await query('SELECT nomePreferido,trocarSenha FROM dbo.Usuarios WHERE id=@id',{id:sessions.get(r.token).id});if(!row)fail(401);
  s.json({...r.me,nomePreferido:row.nomePreferido,trocarSenha:!!row.trocarSenha});
 });
 // Aviso de renovação do certificado: restrito a superadministrador e administradores e devolvido apenas
 // quando a validade está próxima. Não há registro de "ciência": enquanto o certificado não for renovado o aviso reaparece.
 api.get('/aviso-certificado',roles(admin),(r,s)=>{
  const dias=certificado?Math.ceil((certificado.validToDate-Date.now())/86400000):null;
  s.json({aviso:dias!==null&&dias<=avisoCertificadoDias?{venceEm:certificado.validToDate.toISOString(),dias}:null});
 });
 // Foto de perfil: lida por qualquer sessão autenticada e alterável até pela conta protegida.
 const fotoMax=2*1024*1024;
 const fotoTipo=bytes=>{
  const c=bytes.subarray(0,12);
  if(c.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])))return 'image/png';
  if(c[0]===0xff&&c[1]===0xd8&&c[2]===0xff)return 'image/jpeg';
  if(['GIF87a','GIF89a'].includes(c.subarray(0,6).toString('latin1')))return 'image/gif';
  if(c.subarray(0,4).toString('latin1')==='RIFF'&&c.subarray(8,12).toString('latin1')==='WEBP')return 'image/webp';
  return null;
 };
 api.get('/conta/foto',async(r,s)=>{
  const [row]=await query('SELECT foto,fotoTipo FROM dbo.Usuarios WHERE id=@id',{id:sessions.get(r.token).id});
  if(!row?.foto?.length)return s.status(204).end();
  s.set({'Content-Type':row.fotoTipo??'application/octet-stream','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Cache-Control':'private, no-cache'}).send(row.foto);
 });
 api.post('/conta/foto',(r,s,next)=>r.is('multipart/form-data')?next():s.sendStatus(415),express.raw({type:'multipart/form-data',inflate:false,limit:3*1024*1024}),async(r,s)=>{
  let form;try{form=await new Response(r.body,{headers:{'Content-Type':r.get('Content-Type')}}).formData();}catch{fail(400);}
  const f=form.get('foto');
  if(typeof f==='string'||!f?.size||f.size>fotoMax)fail(400);
  const bytes=Buffer.from(await f.arrayBuffer()),tipo=fotoTipo(bytes);
  if(!tipo)fail(415);
  await query('UPDATE dbo.Usuarios SET foto=@file,fotoTipo=@tipo OUTPUT inserted.id WHERE id=@id',{id:sessions.get(r.token).id,file:bytes,tipo});
  r.me.temFoto=true;s.json({temFoto:true});
 });
 api.delete('/conta/foto',async(r,s)=>{
  const [row]=await query('UPDATE dbo.Usuarios SET foto=NULL,fotoTipo=NULL OUTPUT inserted.id WHERE id=@id',{id:sessions.get(r.token).id});
  if(!row)fail(404);
  r.me.temFoto=false;s.status(204).end();
 });
 // A conta protegida (superadministrador) tem a escrita bloqueada, exceto a troca da própria senha.
 api.use('/conta',(r,s,next)=>r.me.contaProtegida&&!['GET','HEAD'].includes(r.method)&&!/^\/senha\/?$/.test(r.path)?s.sendStatus(403):next());
 api.put('/conta/nome-preferido',...json,async(r,s)=>{
  const {nomePreferido}=r.body;if(!nomeCompleto(nomePreferido))return s.status(400).json({erro:'Informe o nome e o sobrenome para exibição.'});
  const [row]=await query('UPDATE dbo.Usuarios SET nomePreferido=@n OUTPUT inserted.nomePreferido WHERE id=@id',{id:sessions.get(r.token).id,n:nomePreferido.trim()});if(!row)fail(404);
  s.json(row);
 });
 api.post('/logout',async(r,s)=>{sessions.delete(r.token);s.clearCookie(cookie,options).status(204).end();});
 api.use(async(r,s,next)=>{
  if(!r.me.contaProtegida&&!nomeCompleto(r.me.nomePreferido)){
   const [row]=await query('SELECT nomePreferido FROM dbo.Usuarios WHERE id=@id',{id:sessions.get(r.token).id});
   if(!nomeCompleto(row?.nomePreferido))return s.status(403).json({erro:'Defina seu nome e sobrenome de exibição para continuar.'});
   r.me.nomePreferido=row.nomePreferido;
  }
  next();
 });
 api.post('/sessao/base',...json,async(r,s)=>{
  const id=Number(r.body.baseId);if(!positive(id))fail(400);
  const [row]=await query(r.me.superAdmin?'SELECT id,nome FROM dbo.Bases WHERE id=@base':'SELECT b.id,b.nome FROM dbo.Bases b JOIN dbo.UsuarioBases ub ON ub.baseId=b.id AND ub.usuarioId=@id WHERE b.id=@base',r.me.superAdmin?{base:id}:{base:id,id:r.me.id});
  if(!row)fail(403);
  r.me.baseId=row.id;r.me.baseNome=row.nome;r.base=row.id;
  s.json({baseId:row.id,baseNome:row.nome});
 });
 api.post('/usuarios',roles(admin),...json,async(r,s)=>{
  const {email:e,senha,perfil,setorId=null,bases}=r.body;
  if(!email(e)||!password(senha)||![admin,gestor,'Colaborador'].includes(perfil))return s.status(400).json({erro:'Verifique o e-mail, a senha e o perfil.'});
  if(perfil===admin&&!r.me.superAdmin)return s.status(403).json({erro:'Somente o superadministrador pode criar administradores.'});
  if(reserved(e))return s.status(403).json({erro:'Este e-mail é reservado.'});
  if(!positive(setorId))return s.status(400).json({erro:'Selecione um setor.'});
  if(!Array.isArray(bases)||!bases.length||bases.some(b=>!positive(b))||new Set(bases).size!==bases.length)return s.status(400).json({erro:'Informe pelo menos uma base válida, sem repetição.'});
  // O superadministrador vincula qualquer base; os demais só podem vincular as bases que já possuem.
  if(!r.me.superAdmin){
   const minhas=await query('SELECT baseId FROM dbo.UsuarioBases WHERE usuarioId=@id',{id:r.me.id});
   const permitidas=new Set(minhas.map(x=>x.baseId));
   if(bases.some(b=>!permitidas.has(b)))return s.status(403).json({erro:'Vincule apenas bases às quais você tem acesso.'});
  }
  const h=await hash(senha),tx=(await connection()).transaction();await tx.begin();
  try{
   const [row]=await txQuery(tx,'INSERT dbo.Usuarios(nome,email,senhaHash,perfil,setorId,trocarSenha) OUTPUT inserted.id SELECT @n,@e,@h,@p,id,1 FROM dbo.Setores WITH(HOLDLOCK) WHERE id=@s',{n:'',e:e.trim(),h,p:perfil,s:setorId});
   if(!row){await tx.rollback();return s.status(400).json({erro:'Setor não encontrado.'});}
   for(const base of bases){if(!(await txQuery(tx,'SELECT id FROM dbo.Bases WHERE id=@base',{base})).length){await tx.rollback();return s.status(400).json({erro:'Base não encontrada.'});}}
   for(const base of bases)await txQuery(tx,'INSERT dbo.UsuarioBases(usuarioId,baseId) VALUES(@id,@base)',{id:row.id,base});
   await audit(r.base,r.actor,'POST /usuarios',`usuarios ${row.id} ${e.trim()}`,tx);await tx.commit();s.status(201).json(row);
  }catch(err){await tx.rollback();if([2601,2627].includes(err.number))return s.status(409).json({erro:'E-mail já cadastrado.'});return s.status(500).json({erro:'Não foi possível criar o usuário.'});}
 });
 const users='SELECT u.id,u.nome,u.nomePreferido,u.email,u.perfil,u.setorId,t.nome AS setorNome FROM dbo.Usuarios u LEFT JOIN dbo.Setores t ON t.id=u.setorId';
 const showUser=async(id,s)=>{const [row]=await query(users+' WHERE u.id=@id',{id});if(!row)fail(404);s.json(row);};
 const revoke=(id,keep)=>{for(const [token,v] of sessions)if(v.id===id&&token!==keep)sessions.delete(token);};
 const superOnly=(r,s,next)=>r.me.superAdmin?next():s.sendStatus(403);
 api.delete('/usuarios/:id',roles(admin),async(r,s)=>{
  const id=+r.params.id;if(id===sessions.get(r.token).id)fail(403);
 // Contas de administrador ficam sob o superadministrador: o administrador comum exclui apenas gestores e colaboradores.
 if(!r.me.superAdmin){
  const [alvo]=await query('SELECT perfil FROM dbo.Usuarios WHERE id=@id',{id});
  if(!alvo)fail(404);
  if(alvo.perfil===admin)return s.status(403).json({erro:'Somente o superadministrador pode excluir contas de administrador.'});
 }
  const rows=await query('DELETE dbo.Usuarios OUTPUT deleted.id,deleted.email WHERE id=@id AND LOWER(LTRIM(RTRIM(email)))<>@protectedEmail',{id,protectedEmail});
  if(!rows.length)fail(404);revoke(id);s.status(204).end();
 });
 const isoData=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/, emailNoAlvo=/[^\s@]+@[^\s@]+\.[^\s@]+/;
 api.get('/auditoria',roles(admin),async(r,s)=>{
  const p=r.query.pagina??'1',tz=Number(r.query.tz??0),de=r.query.de??'',ate=r.query.ate??'';
  if(typeof p!=='string'||!/^[1-9]\d*$/.test(p)||!positive((Number(p)-1)*15+1))fail(400);
  if(!Number.isInteger(tz)||tz<-840||tz>840)fail(400);
  if(typeof de!=='string'||typeof ate!=='string'||(de&&!isoData.test(de))||(ate&&!isoData.test(ate))||(de&&ate&&de>=ate))fail(400);
  const termos=['a.baseId=@base'],periodo={base:r.base};
  if(de){termos.push('a.dataHora>=CONVERT(datetime2,@de,126)');periodo.de=de;}
  if(ate){termos.push('a.dataHora<CONVERT(datetime2,@ate,126)');periodo.ate=ate;}
  const origem=`FROM dbo.Auditoria a LEFT JOIN dbo.Usuarios u ON u.id=TRY_CONVERT(int,LEFT(a.ator,CHARINDEX(' ',a.ator+' ')-1)) WHERE ${termos.join(' AND ')}`;
  const rows=await query(`SELECT a.dataHora,COALESCE(NULLIF(LTRIM(RTRIM(u.nomePreferido)),''),NULLIF(LTRIM(RTRIM(u.nome)),''),a.ator) AS ator,a.acao,a.alvo ${origem} ORDER BY a.id DESC OFFSET @s ROWS FETCH NEXT 16 ROWS ONLY`,{...periodo,s:(Number(p)-1)*15});
  const [{total}]=await query(`SELECT COUNT(*) AS total ${origem}`,periodo);
  const emails=[...new Set(rows.map(l=>(String(l.alvo).match(emailNoAlvo)||[])[0]?.toLowerCase()).filter(Boolean))];
  if(emails.length){
   const nomes=new Map((await query(`SELECT LOWER(email) AS conta,nome,nomePreferido FROM dbo.Usuarios WHERE LOWER(email) IN (${emails.map((_,i)=>'@e'+i).join(',')})`,Object.fromEntries(emails.map((e,i)=>['e'+i,e])))).map(n=>[n.conta,n.nomePreferido?.trim()||n.nome?.trim()||n.conta]));
   for(const linha of rows){const email=(String(linha.alvo).match(emailNoAlvo)||[])[0],nome=email&&nomes.get(email.toLowerCase());if(nome)linha.alvo=String(linha.alvo).replace(email,nome);}
  }
  const dias=await query('SELECT DISTINCT CONVERT(char(10),DATEADD(minute,@tz,dataHora),23) AS dia FROM dbo.Auditoria WHERE baseId=@base ORDER BY dia DESC',{tz,base:r.base});
  s.json({registros:rows.slice(0,15),temMais:rows.length>15,total,dias:dias.map(d=>d.dia)});
 });
 api.get('/conta',(r,s)=>showUser(sessions.get(r.token).id,s));
 api.put('/conta/senha',...json,async(r,s)=>{
  const {novaSenha}=r.body,id=sessions.get(r.token).id;
  if(!password(novaSenha))fail(400);
  const [row]=await query('SELECT senhaHash FROM dbo.Usuarios WHERE id=@id',{id});if(!row)fail(404);
  // A nova senha precisa ser diferente da atual: a repetição da senha em uso é recusada.
  if(await verify(novaSenha,row.senhaHash))return s.status(409).json({codigo:'SENHA_ATUAL',mensagem:'A nova senha deve ser diferente da senha atual.'});
  const rows=await query('UPDATE dbo.Usuarios SET senhaHash=@h,trocarSenha=0 OUTPUT inserted.id WHERE id=@id',{id,h:await hash(novaSenha)});if(!rows.length)fail(404);
  revoke(id,r.token);s.status(204).end();
 });
 api.put('/usuarios/:id/bases',superOnly,...json,async(r,s)=>{
  const id=Number(r.params.id),{bases}=r.body;
  if(!/^[1-9]\d*$/.test(r.params.id)||!positive(id)||!Array.isArray(bases)||!bases.length||bases.some(b=>!positive(b))||new Set(bases).size!==bases.length)fail(400);
  const tx=(await connection()).transaction();await tx.begin();
  try{
   const [alvo]=await txQuery(tx,'SELECT email FROM dbo.Usuarios WITH(UPDLOCK,HOLDLOCK) WHERE id=@id',{id});
   if(!alvo)fail(404);if(reserved(alvo.email))fail(403);
   for(const base of bases)if(!(await txQuery(tx,'SELECT id FROM dbo.Bases WHERE id=@base',{base})).length)fail(400);
   await txQuery(tx,'DELETE dbo.UsuarioBases WHERE usuarioId=@id',{id});
   for(const base of bases)await txQuery(tx,'INSERT dbo.UsuarioBases(usuarioId,baseId) VALUES(@id,@base)',{id,base});
   await audit(r.base,r.actor,'PUT /usuarios/:id/bases',`usuarios ${id} ${alvo.email} [${bases.join(',')}]`,tx);
   await tx.commit();
  }catch(err){await tx.rollback();throw err;}
  s.status(204).end();
 });
 api.get('/usuarios',roles(admin),async(r,s)=>{
  const lista=await query('SELECT u.id,u.nome,u.nomePreferido,u.email,u.perfil,u.setorId,t.nome AS setorNome,b.id AS baseId,b.nome AS baseNome FROM dbo.Usuarios u LEFT JOIN dbo.Setores t ON t.id=u.setorId LEFT JOIN dbo.UsuarioBases ub ON ub.usuarioId=u.id LEFT JOIN dbo.Bases b ON b.id=ub.baseId WHERE LOWER(LTRIM(RTRIM(u.email)))<>@protectedEmail ORDER BY u.nome,u.id,b.nome',{protectedEmail});
  const agrupados=new Map();
  for(const {baseId,baseNome,...row} of lista){
   if(!agrupados.has(row.id))agrupados.set(row.id,{...row,contaProtegida:false,bases:[]});
   if(baseId!=null)agrupados.get(row.id).bases.push({id:baseId,nome:baseNome});
  }
  s.json([...agrupados.values()]);
 });
 api.get('/usuarios/:id',roles(admin),(r,s)=>showUser(+r.params.id,s));
 api.put('/usuarios/:id',roles(admin),...json,async(r,s)=>{
  const {email:e,perfil,setorId}=r.body,id=+r.params.id;
  if(!email(e)||![admin,gestor,'Colaborador'].includes(perfil)||!positive(setorId))fail(400);
  if(reserved(e))fail(403);
  if(id===sessions.get(r.token).id&&perfil!==admin)fail(409);
  // Contas de administrador ficam sob o superadministrador: o administrador comum não promove ninguém a administrador
  // nem altera contas que já são de administrador (a própria conta continua editável).
  if(!r.me.superAdmin){
   const [alvo]=await query('SELECT perfil FROM dbo.Usuarios WHERE id=@id',{id});
   if(!alvo)fail(404);
   if(id!==r.me.id&&(perfil===admin||alvo.perfil===admin))return s.status(403).json({erro:'Somente o superadministrador pode gerenciar contas de administrador.'});
  }
  const rows=await query('UPDATE dbo.Usuarios SET email=@e,perfil=@p,setorId=@s OUTPUT inserted.id WHERE id=@id AND LOWER(LTRIM(RTRIM(email)))<>@protectedEmail',{id,e:e.trim(),p:perfil,s:setorId,protectedEmail});if(!rows.length)fail(404);
  revoke(id);s.status(204).end();
 });
 const rename={setores:' FROM dbo.Setores x WHERE x.id=@id AND x.baseId=@base',grupos:' FROM dbo.Grupos x JOIN dbo.Setores t ON t.id=x.setorId WHERE x.id=@id AND t.baseId=@base',subgrupos:' FROM dbo.Subgrupos x JOIN dbo.Grupos g ON g.id=x.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE x.id=@id AND t.baseId=@base'};
 const tables={setores:'Setores',grupos:'Grupos',subgrupos:'Subgrupos'};
 const geral="nome COLLATE Latin1_General_100_BIN2=N'Geral' AND DATALENGTH(nome)=DATALENGTH(N'Geral')";
// Pasta "Geral" vazia: criada sozinha no primeiro envio do subgrupo, sem documentos e sem subpastas.
// Não é conteúdo: não impede a exclusão em nenhum nível e é removida junto com o subgrupo.
 const geralVazia=`(p.nome COLLATE Latin1_General_100_BIN2=N'Geral' AND DATALENGTH(p.nome)=DATALENGTH(N'Geral') AND NOT EXISTS(SELECT 1 FROM dbo.Documentos d WHERE d.pastaId=p.id) AND NOT EXISTS(SELECT 1 FROM dbo.Pastas f WHERE f.paiId=p.id))`;
 const counts={
  setores:'(SELECT COUNT(*) FROM dbo.Grupos WHERE setorId=x.id) grupos,(SELECT COUNT(*) FROM dbo.Usuarios WHERE setorId=x.id) usuarios',
  grupos:'(SELECT COUNT(*) FROM dbo.Subgrupos WHERE grupoId=x.id) subgrupos',
  subgrupos:`(SELECT COUNT(*) FROM dbo.Subgrupos WHERE paiId=x.id) filhos,(SELECT COUNT(*) FROM dbo.Documentos WHERE subgrupoId=x.id) documentos,(SELECT COUNT(*) FROM dbo.Pastas p WHERE p.subgrupoId=x.id AND NOT ${geralVazia}) pastas,(SELECT COUNT(*) FROM dbo.Pastas p WHERE p.subgrupoId=x.id AND ${geralVazia}) geraisVazias`
 };
// Vínculos que exigem transferência antes da exclusão (a pasta "Geral" vazia fica de fora).
 const vinculos={
  setores:'(SELECT COUNT(*) FROM dbo.Grupos gg WHERE gg.setorId=x.id)+(SELECT COUNT(*) FROM dbo.Usuarios u WHERE u.setorId=x.id)',
  grupos:'(SELECT COUNT(*) FROM dbo.Subgrupos ss WHERE ss.grupoId=x.id)',
  subgrupos:`(SELECT COUNT(*) FROM dbo.Subgrupos ss WHERE ss.paiId=x.id)+(SELECT COUNT(*) FROM dbo.Documentos d WHERE d.subgrupoId=x.id)+(SELECT COUNT(*) FROM dbo.Pastas p WHERE p.subgrupoId=x.id AND NOT ${geralVazia})`
 };
 const motivoVinculo={
  setores:'Este setor tem grupos ou usuários vinculados. Escolha um setor de destino (ou crie um novo) para transferir o conteúdo e concluir a exclusão.',
  grupos:'Este grupo tem subgrupos vinculados. Escolha um grupo de destino (ou crie um novo) para transferir os subgrupos e concluir a exclusão.',
  subgrupos:'Este subgrupo tem subgrupos, documentos ou pastas vinculados. Escolha um subgrupo de destino (ou crie um novo) para transferir o conteúdo e concluir a exclusão.'
 };
 const hier={setores:' FROM dbo.Setores x WHERE x.baseId=@base',grupos:' FROM dbo.Grupos x JOIN dbo.Setores t ON t.id=x.setorId WHERE t.baseId=@base',subgrupos:' FROM dbo.Subgrupos x JOIN dbo.Grupos g ON g.id=x.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE t.baseId=@base'};
 const scoped={setores:' FROM dbo.Setores x WITH(UPDLOCK,HOLDLOCK) WHERE x.id IN (@id,@sub) AND x.baseId=@base',grupos:' FROM dbo.Grupos x WITH(UPDLOCK,HOLDLOCK) JOIN dbo.Setores t ON t.id=x.setorId WHERE x.id IN (@id,@sub) AND t.baseId=@base',subgrupos:' FROM dbo.Subgrupos x WITH(UPDLOCK,HOLDLOCK) JOIN dbo.Grupos g ON g.id=x.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE x.id IN (@id,@sub) AND t.baseId=@base'};
 for(const [level,[select,insert]] of Object.entries(levels)){
 api.get('/hierarquia/'+level,roles(admin),async(r,s)=>s.json(await query(`SELECT x.*,${counts[level]}${hier[level]} ORDER BY x.nome,x.id`,{base:r.base})));
 api.delete('/'+level+'/:id',roles(admin),async(r,s)=>{
  const id=+r.params.id,value=r.query.destinoId;
  if(!positive(id)||r.query.geralId!==undefined||value!==undefined&&(typeof value!=='string'||!/^\d+$/.test(value)||!positive(+value)))fail(400);
  const sub=value===undefined?null:+value;
  if(sub===id)fail(409);
  const tx=(await connection()).transaction(), run=statement=>txQuery(tx,statement,{id,sub,base:r.base});
  await tx.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  let row;
  try{
   const table=`dbo.${tables[level]}`;
   const items=await run(`SELECT x.*,${vinculos[level]} AS vinculos${scoped[level]}`);
   const source=items.find(x=>x.id===id),target=items.find(x=>x.id===sub);
   if(!source||sub!==null&&!target)fail(404);
   // Sem destino a exclusão só pode ocorrer quando não há vínculos (a pasta "Geral" vazia não conta).
   if(sub===null&&source.vinculos>0)fail(409,{codigo:'VINCULOS_PENDENTES',mensagem:motivoVinculo[level]});
   if(target){
    if(level==='grupos'&&source.setorId!==target.setorId||level==='subgrupos'&&source.grupoId!==target.grupoId)fail(409);
    if(level==='setores')await run(`UPDATE dbo.Grupos SET setorId=@sub WHERE setorId=@id;
     UPDATE dbo.Usuarios SET setorId=@sub WHERE setorId=@id`);
    if(level==='grupos')await run('UPDATE dbo.Subgrupos SET grupoId=@sub WHERE grupoId=@id');
    if(level==='subgrupos'){
     // CK_Subgrupo_Ordem exige paiId < id: também impede mover um filho sob seu descendente.
     await run('UPDATE dbo.Subgrupos SET paiId=@sub WHERE paiId=@id');
     // A FK composta de documentos exige criar a pasta de destino antes de mover os documentos.
     await run(`INSERT dbo.Pastas(nome,subgrupoId) SELECT p.nome,@sub FROM dbo.Pastas p WHERE p.subgrupoId=@id
      AND NOT (p.${geral} AND EXISTS(SELECT 1 FROM dbo.Pastas WHERE subgrupoId=@sub AND ${geral}));
      UPDATE d SET subgrupoId=@sub,pastaId=t.id FROM dbo.Documentos d JOIN dbo.Pastas p ON p.id=d.pastaId
      JOIN dbo.Pastas t ON t.subgrupoId=@sub AND t.nome=p.nome WHERE d.subgrupoId=@id;
      DELETE dbo.Pastas WHERE subgrupoId=@id`);
    }
   }else if(level==='subgrupos'){
    // Sem destino e sem vínculos: só a pasta "Geral" vazia pode ainda referenciar o subgrupo.
    await run(`DELETE p FROM dbo.Pastas p WHERE p.subgrupoId=@id AND ${geralVazia}`);
   }
   [row]=await run(`DELETE ${table} OUTPUT deleted.id,deleted.nome WHERE id=@id`);
   await audit(r.base,r.actor,`DELETE /${level}/:id`,`${level} ${id}${target?' -> '+sub:''}`,tx);
   await tx.commit();
  }catch(err){try{await tx.rollback();}catch(rollbackError){if(rollbackError.code!=='EABORT'&&rollbackError.code!=='ENOTBEGUN')throw rollbackError;}if(err.number===1205)fail(409);throw err;}
  if(level==='setores')for(const [token,v] of sessions)if(v.me.setorId===id)sessions.delete(token);
  s.json(row);
 });
 api.put('/'+level+'/:id',roles(admin),...json,async(r,s)=>{const {nome}=r.body;if(!text(nome,160))fail(400);const rows=await query('UPDATE x SET nome=@n OUTPUT inserted.id'+rename[level],{n:nome.trim(),base:r.base,id:+r.params.id});if(!rows.length)fail(404);s.status(204).end();});
 api.get('/'+level,async(r,s)=>s.json(await query(select+(level==='subgrupos'?' ORDER BY s.nome,s.id':' ORDER BY nome,id'),{base:r.base})));
 api.post('/'+level,roles(admin),...json,async(r,s)=>{const {nome,setorId,grupoId,paiId=null}=r.body,parent=level==='grupos'?setorId:grupoId;if(!text(nome,160)||level!=='setores'&&!positive(parent)||level==='subgrupos'&&paiId!==null&&!positive(paiId))fail(400);let rows;
  try { rows=await query(insert,{n:nome.trim(),parent:parent??null,sub:level==='subgrupos'?paiId:null,base:r.base}); }
  catch(err){
   if(![2601,2627].includes(err.number))throw err;
   const mensagem={setores:'Já existe um setor com esse nome.',grupos:'Já existe um grupo com esse nome neste setor.',subgrupos:paiId===null?'Já existe um subgrupo com esse nome na raiz deste grupo.':'Já existe um subgrupo com esse nome dentro deste subgrupo pai.'}[level];
   return s.status(409).json({codigo:'NOME_DUPLICADO',mensagem});
  }
  if(!rows[0])fail(404);s.status(201).json(rows[0]);});}
 api.param('id',(r,s,next,id)=>/^-?\d+$/.test(id)&&Number(id)>=-2147483648&&Number(id)<=2147483647?next():s.sendStatus(404));
 api.get('/pastas',async(r,s)=>s.json(await query('SELECT p.id,p.nome,p.subgrupoId,p.paiId,p.arquivado,p.trancado,(SELECT COUNT(*) FROM dbo.Documentos d WHERE d.pastaId=p.id) AS totalDocumentos,(SELECT COUNT(*) FROM dbo.Pastas f WHERE f.paiId=p.id) AS totalPastas FROM dbo.Pastas p JOIN dbo.Subgrupos s ON s.id=p.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE t.baseId=@base'+foraDoCadeado('p.id')+' ORDER BY p.nome,p.id',{base:r.base,me:r.me.id})));
// Baixa a pasta e todo o conteúdo em um ZIP, preservando a estrutura de subpastas.
// Quem tem permissão de arquivar recebe também os itens ocultos (documentos e subpastas arquivadas).
api.get('/pastas/:id/download',async(r,s)=>{
 const id=+r.params.id, ocultos=[admin,gestor].includes(r.me?.perfil);
 const pastas=await query('SELECT p.id,p.nome,p.paiId,p.arquivado FROM dbo.Pastas p JOIN dbo.Subgrupos s ON s.id=p.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE t.baseId=@base'+foraDoCadeado('p.id'),{base:r.base,me:r.me.id});
 const raiz=pastas.find(p=>p.id===id);
 if(!raiz||!ocultos&&raiz.arquivado)fail(404);
 const filhos=new Map();
 for(const p of pastas){const k=p.paiId??null;if(!filhos.has(k))filhos.set(k,[]);filhos.get(k).push(p);}
 const limpa=t=>t.replace(/[\\/:*?"<>|\x00-\x1f]+/g,'_').trim()||'Pasta';
 const caminhos=new Map(),itens=[];
 (function visitar(p,caminho){
  const rel=caminho?caminho+'/'+limpa(p.nome):limpa(p.nome);
  caminhos.set(p.id,rel);
  itens.push({nome:rel+'/',dir:true});
  for(const f of (filhos.get(p.id)||[]).filter(f=>ocultos||!f.arquivado).sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR')))visitar(f,rel);
 })(raiz,'');
 const arquivos=await query('SELECT d.nomeArquivo,d.titulo,d.arquivo,d.pastaId'+docs+(ocultos?'':' AND d.arquivado=0')+foraDoCadeado('d.pastaId')+' AND (d.trancado=0 OR d.trancadoPor=@me)',{base:r.base,me:r.me.id});
 const usados=new Map();
 for(const d of arquivos){
  if(!d.arquivo?.length)continue;
  const rel=caminhos.get(d.pastaId);if(rel===undefined)continue;
  let nome=path.win32.basename(limpa(d.nomeArquivo||d.titulo||'arquivo'));
  const chave=rel+'/'+nome,n=usados.get(chave)||0;usados.set(chave,n+1);
  if(n){const e=path.extname(nome);nome=nome.slice(0,nome.length-e.length)+` (${n})`+e;}
  itens.push({nome:rel+'/'+nome,dados:d.arquivo});
 }
 s.set({'Content-Type':'application/zip','X-Content-Type-Options':'nosniff','Content-Disposition':anexo(limpa(raiz.nome)+'.zip')}).send(zip(itens));
});
 // Arquivamento de pasta: aplica em cascata na pasta, nas subpastas e nos documentos contidos nelas.
 // Arquivar (ocultar) e trancar (cadeado) são mutuamente exclusivos: ao arquivar, o trancamento da árvore é removido.
 const limpaCadeado=()=>' ,trancado=CASE WHEN @a=1 THEN 0 ELSE trancado END,trancadoPor=CASE WHEN @a=1 THEN NULL ELSE trancadoPor END';
 const arquivarPasta='DECLARE @arvore TABLE(id int PRIMARY KEY);WITH a AS (SELECT p.id,p.subgrupoId FROM dbo.Pastas p JOIN dbo.Subgrupos s ON s.id=p.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE p.id=@id AND t.baseId=@base UNION ALL SELECT f.id,f.subgrupoId FROM dbo.Pastas f JOIN a ON f.paiId=a.id AND f.subgrupoId=a.subgrupoId) INSERT @arvore SELECT id FROM a;UPDATE d SET arquivado=@a'+limpaCadeado()+docs+' AND d.pastaId IN (SELECT id FROM @arvore);UPDATE dbo.Pastas SET arquivado=@a'+limpaCadeado()+' OUTPUT inserted.id WHERE id IN (SELECT id FROM @arvore);';
 for(const [action,a] of [['arquivar',true],['restaurar',false]]) api.post('/pastas/:id/'+action,roles(admin,gestor),async(r,s)=>{const id=+r.params.id;
  // Arquivar exige pasta superior sem cadeado; restaurar exige pasta superior visível. Nos dois casos a restrição pode estar em qualquer ancestral.
  const [pai]=await paiDaPasta(id,r.base);if(!pai)fail(404);
  if(await restricaoAcima(pai.paiId,a?'trancado':'arquivado',r.base))return s.status(409).json({codigo:'ITEM_RESTRITO',mensagem:a?PAI_TRANCADO:PAI_OCULTO});
  const rows=await query(arquivarPasta,{id,base:r.base,a});if(!rows.length)fail(404);s.status(204).end();});
 // Cadeado de pasta em cascata: a pasta, as subpastas e os documentos dentro dela ficam trancados, exibindo o cadeado. Trancar exige pasta visível para quem tranca e remove o oculto (são exclusivos). Destrancar exige ser o autor do trancamento.
 const arvoreTrancar='DECLARE @arvore TABLE(id int PRIMARY KEY);WITH a AS (SELECT p.id,p.subgrupoId FROM dbo.Pastas p JOIN dbo.Subgrupos s ON s.id=p.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE p.id=@id AND t.baseId=@base';
 api.post('/pastas/:id/trancar',roles(admin,gestor),async(r,s)=>{const id=+r.params.id;const [pai]=await paiDaPasta(id,r.base);if(!pai)fail(404);if(await restricaoAcima(pai.paiId,'arquivado',r.base))return s.status(409).json({codigo:'ITEM_RESTRITO',mensagem:PAI_OCULTO});const arvore=arvoreTrancar+foraDoCadeado('p.id')+' UNION ALL SELECT f.id,f.subgrupoId FROM dbo.Pastas f JOIN a ON f.paiId=a.id AND f.subgrupoId=a.subgrupoId) INSERT @arvore SELECT id FROM a;';const rows=await query(arvore+'UPDATE d SET trancado=1,trancadoPor=@me,arquivado=0'+docs+' AND d.pastaId IN (SELECT id FROM @arvore);UPDATE dbo.Pastas SET trancado=1,trancadoPor=@me,arquivado=0 OUTPUT inserted.id WHERE id IN (SELECT id FROM @arvore);',{id,base:r.base,me:r.me.id});if(!rows.length)fail(404);s.status(204).end();});
 api.post('/pastas/:id/destrancar',roles(admin,gestor),async(r,s)=>{const id=+r.params.id;const [pai]=await paiDaPasta(id,r.base);if(!pai)fail(404);if(await restricaoAcima(pai.paiId,'trancado',r.base))return s.status(409).json({codigo:'ITEM_RESTRITO',mensagem:PAI_TRANCADO});const arvore='DECLARE @arvore TABLE(id int PRIMARY KEY);WITH a AS (SELECT p.id,p.subgrupoId FROM dbo.Pastas p JOIN dbo.Subgrupos s ON s.id=p.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE p.id=@id AND t.baseId=@base AND p.trancado=1 AND p.trancadoPor=@me UNION ALL SELECT f.id,f.subgrupoId FROM dbo.Pastas f JOIN a ON f.paiId=a.id AND f.subgrupoId=a.subgrupoId) INSERT @arvore SELECT id FROM a;';const rows=await query(arvore+'UPDATE d SET trancado=0,trancadoPor=NULL'+docs+' AND d.pastaId IN (SELECT id FROM @arvore) AND d.trancado=1 AND d.trancadoPor=@me;UPDATE dbo.Pastas SET trancado=0,trancadoPor=NULL OUTPUT inserted.id WHERE id IN (SELECT id FROM @arvore) AND trancado=1 AND trancadoPor=@me;',{id,base:r.base,me:r.me.id});if(!rows.length)fail(404);s.status(204).end();});
 api.post('/pastas',roles(admin,gestor),...json,async(r,s)=>{const {nome,subgrupoId,paiId=null}=r.body;if(!text(nome,160)||!positive(subgrupoId)||paiId!==null&&!positive(paiId))fail(400);
  const [row]=await query('INSERT dbo.Pastas(nome,subgrupoId,paiId) OUTPUT inserted.id,inserted.nome,inserted.subgrupoId,inserted.paiId SELECT @n,@sub,@pai WHERE EXISTS('+dest+') AND (@pai IS NULL OR EXISTS(SELECT 1 FROM dbo.Pastas x JOIN dbo.Subgrupos sx ON sx.id=x.subgrupoId JOIN dbo.Grupos gx ON gx.id=sx.grupoId JOIN dbo.Setores tx ON tx.id=gx.setorId WHERE x.id=@pai AND x.subgrupoId=@sub AND tx.baseId=@base))',{n:nome.trim(),sub:+subgrupoId,pai:paiId,base:r.base});
  if(!row)fail(404);s.status(201).json(row);});
 // Renomear pasta: altera apenas o nome; a posição na hierarquia e o conteúdo permanecem.
 api.put('/pastas/:id/nome',roles(admin,gestor),...json,async(r,s)=>{const {nome}=r.body;if(!text(nome,160))fail(400);
  const rows=await query('UPDATE p SET nome=@n OUTPUT inserted.id,inserted.nome,inserted.subgrupoId,inserted.paiId FROM dbo.Pastas p JOIN dbo.Subgrupos s ON s.id=p.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE p.id=@id AND t.baseId=@base'+foraDoCadeado('p.id'),{n:nome.trim(),id:+r.params.id,base:r.base,me:r.me.id});
  if(!rows.length)fail(404);s.json(rows[0]);});
 // Exclusão de pasta passa a ser temporária: a pasta e todo o conteúdo vão para a Lixeira.
 api.delete('/pastas/:id',roles(admin,gestor),async(r,s)=>{const id=+r.params.id;
  const lixeira=`DECLARE @g uniqueidentifier=NEWID(),@caminho nvarchar(1024),@subcaminho nvarchar(1024),@setorNome nvarchar(160),@grupoNome nvarchar(160),@subNome nvarchar(160);
   DECLARE @arvore TABLE(id int PRIMARY KEY);
   ;WITH a AS (SELECT p.id FROM dbo.Pastas p JOIN dbo.Subgrupos s ON s.id=p.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE p.id=@id AND t.baseId=@base UNION ALL SELECT f.id FROM dbo.Pastas f JOIN a ON f.paiId=a.id)
   INSERT @arvore(id) SELECT id FROM a;
   SELECT @setorNome=t.nome,@grupoNome=g.nome,@subNome=s.nome FROM dbo.Pastas x JOIN dbo.Subgrupos s ON s.id=x.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE x.id=@id AND t.baseId=@base;
   ;WITH c AS (SELECT p.id,p.paiId,CAST(p.nome AS nvarchar(1024)) AS caminho FROM dbo.Pastas p WHERE p.id=(SELECT paiId FROM dbo.Pastas WHERE id=@id) UNION ALL SELECT p.id,p.paiId,CAST(p.nome+N' / '+c.caminho AS nvarchar(1024)) FROM dbo.Pastas p JOIN c ON c.paiId=p.id)
   SELECT @subcaminho=(SELECT TOP(1) caminho FROM c WHERE paiId IS NULL);
   IF @setorNome IS NOT NULL SET @caminho=CONCAT(@setorNome,N' / ',@grupoNome,N' / ',@subNome,CASE WHEN @subcaminho IS NULL THEN N'' ELSE N' / '+@subcaminho END);
   INSERT dbo.Lixeira(grupo,tipo,raiz,origemId,nome,caminho,subgrupoId,paiId,nomeArquivo,arquivo,baseId,excluidoPor)
   OUTPUT inserted.id
   SELECT @g,'pasta',CASE WHEN p.id=@id THEN 1 ELSE 0 END,p.id,p.nome,CASE WHEN p.id=@id THEN @caminho ELSE N'' END,p.subgrupoId,p.paiId,NULL,NULL,@base,@ator FROM dbo.Pastas p WHERE p.id IN (SELECT id FROM @arvore);
   INSERT dbo.Lixeira(grupo,tipo,raiz,origemId,nome,caminho,subgrupoId,paiId,nomeArquivo,arquivo,baseId,excluidoPor)
   SELECT @g,'documento',0,d.id,d.titulo,N'',d.subgrupoId,d.pastaId,d.nomeArquivo,d.arquivo,@base,@ator FROM dbo.Documentos d WHERE d.pastaId IN (SELECT id FROM @arvore);
   DELETE d FROM dbo.Documentos d WHERE d.pastaId IN (SELECT id FROM @arvore);
   DELETE p FROM dbo.Pastas p WHERE p.id IN (SELECT id FROM @arvore)`;
  const [row]=await query(lixeira,{id,base:r.base,ator:r.actor});
  if(!row)fail(404);s.json(row);});
 // Documentos guardados em pasta arquivada herdam a visibilidade da pasta, sem mudar o próprio status: somem para quem não pode arquivar (Colaborador) e permanecem para quem pode (Super Administrador, Administrador e Gestor).
const herancaDePasta=podeArquivar=>podeArquivar?'':" AND NOT EXISTS(SELECT 1 FROM dbo.Pastas pf WHERE pf.id=d.pastaId AND pf.arquivado=1)";
// Cadeado: uma pasta trancada e todo o conteúdo dentro dela ficam visíveis apenas para quem trancou. A função dbo.PastasBloqueadas devolve as pastas escondidas do usuário atual (trancadas por outro, incluindo subpastas por herança).
const foraDoCadeado=coluna=>' AND '+coluna+' NOT IN (SELECT id FROM dbo.PastasBloqueadas(@base,@me))';
 api.get('/documentos',async(r,s)=>{const {q='',arquivados='false'}=r.query;if(typeof q!=='string'||q.length>240||typeof arquivados!=='string'||!/^(true|false)$/i.test(arquivados))fail(400);
  // Quem tem permissão de arquivar recebe também os documentos arquivados na visão de ativos; a visão de arquivados lista apenas os arquivados.
  const visaoArquivados=arquivados.toLowerCase()==='true', podeArquivar=[admin,gestor].includes(r.me?.perfil), ocultos=!visaoArquivados&&podeArquivar;
  s.json(await query("SELECT d.id,d.titulo,d.subgrupoId,d.pastaId,d.arquivado,d.trancado,d.nomeArquivo,d.dataUltimoAcesso,CAST(CASE WHEN DATALENGTH(d.arquivo)>0 THEN 1 ELSE 0 END AS bit) AS temArquivo"+docs+(ocultos?'':' AND d.arquivado=@a')+(visaoArquivados?'':herancaDePasta(podeArquivar))+foraDoCadeado('d.pastaId')+" AND (d.trancado=0 OR d.trancadoPor=@me) AND (@q='' OR CHARINDEX(@q,d.titulo)>0) ORDER BY d.titulo,d.id",{base:r.base,q,a:visaoArquivados,me:r.me.id}));});
// Modal "Informações": situação atual do item e trilha de auditoria (publicação, última alteração e último acesso).
// O alvo da auditoria segue o formato "<coleção> <id>" (ex.: "pastas 11", "documentos 1025, 1026").
// Descarta o nome da coleção ("documentos ", "pastas ") e procura o id como item da lista "1025" ou "1025, 1026".
const alvoAuditoria="CHARINDEX(','+CONVERT(nvarchar(20),@id)+',', ','+REPLACE(LTRIM(SUBSTRING(a.alvo,CHARINDEX(' ',a.alvo+' '),8000)),' ','')+',')>0";
const atorAuditoria="COALESCE(NULLIF(LTRIM(RTRIM(u.nomePreferido)),''),NULLIF(LTRIM(RTRIM(u.nome)),''),a.ator) AS ator";
const trilhaAuditoria=" FROM dbo.Auditoria a LEFT JOIN dbo.Usuarios u ON u.id=TRY_CONVERT(int,LEFT(a.ator,CHARINDEX(' ',a.ator+' ')-1)) WHERE a.baseId=@base AND ";
api.get('/informacoes',async(r,s)=>{
 const tipo=r.query.tipo, id=Number(r.query.id);
 if(typeof tipo!=='string'||!['pasta','documento'].includes(tipo)||!positive(id))fail(400);
 const [item]=tipo==='pasta'
  ?await query('SELECT p.nome AS titulo,NULL AS nomeArquivo,p.arquivado,p.trancado,p.dataUltimoAcesso FROM dbo.Pastas p JOIN dbo.Subgrupos s ON s.id=p.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE p.id=@id AND t.baseId=@base'+foraDoCadeado('p.id'),{id,base:r.base,me:r.me.id})
  :await query('SELECT d.titulo,d.nomeArquivo,DATALENGTH(d.arquivo) AS tamanho,d.arquivado,d.trancado,d.dataUltimoAcesso'+docs+' AND d.id=@id AND (d.trancado=0 OR d.trancadoPor=@me)'+foraDoCadeado('d.pastaId'),{id,base:r.base,me:r.me.id});
 if(!item)fail(404);
 if(tipo==='pasta'){
  // O tamanho da pasta é a soma dos arquivos dela e de todas as subpastas: a árvore é montada no servidor para não depender de recursão em cada consulta.
  const pastasBase=await query('SELECT p.id,p.paiId FROM dbo.Pastas p JOIN dbo.Subgrupos s ON s.id=p.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE t.baseId=@base',{base:r.base});
  const arvore=[id];
  for(let i=0;i<arvore.length;i++)for(const p of pastasBase)if(p.paiId===arvore[i])arvore.push(p.id);
  const [total]=await query('SELECT COALESCE(SUM(CAST(DATALENGTH(d.arquivo) AS bigint)),0) AS tamanho'+docs+' AND d.pastaId IN ('+arvore.join(',')+')',{base:r.base});
  item.tamanho=Number(total.tamanho);
 }
 const [publicacao]=await query('SELECT TOP(1) a.dataHora,'+atorAuditoria+trilhaAuditoria+'a.acao=@acao AND '+alvoAuditoria+' ORDER BY a.id',{id,base:r.base,acao:tipo==='pasta'?'POST /pastas':'POST /documentos'});
 // Última alteração: qualquer ação registrada no item que não seja abertura/leitura da prévia.
 const [alteracao]=await query('SELECT TOP(1) a.dataHora,'+atorAuditoria+',a.acao'+trilhaAuditoria+alvoAuditoria+" AND a.acao NOT LIKE '%/acesso' ORDER BY a.id DESC",{id,base:r.base});
 s.json({tipo,id,publicacao:publicacao??null,alteracao:alteracao??null,...item});
});
 for(const inline of [false,true]) api.get('/documentos/:id/'+(inline?'pdf':'download'),async(r,s)=>{
 const [row]=await query('SELECT d.nomeArquivo,d.arquivo'+docs+herancaDePasta([admin,gestor].includes(r.me?.perfil))+' AND d.id=@id'+foraDoCadeado('d.pastaId')+' AND (d.trancado=0 OR d.trancadoPor=@me)',{base:r.base,id:+r.params.id,me:r.me.id});
 if(!row)fail(404);
 if(!row.arquivo?.length)return s.status(204).end();
 const ext=path.extname(row.nomeArquivo??'').toLowerCase();
 const pdf=ext==='.pdf'&&row.arquivo.subarray(0,5).equals(Buffer.from('%PDF-'));
 if(inline&&!pdf)fail(415);
 if(inline)s.set({'Content-Security-Policy':"default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",'X-Frame-Options':'SAMEORIGIN','Cross-Origin-Resource-Policy':'same-origin'});
 s.set({'X-Preview-Type':pdf?'application/pdf':({'.txt':'text/plain','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg'})[ext]??'none','X-Content-Type-Options':'nosniff','Content-Disposition':anexo(row.nomeArquivo||'arquivo',inline?'inline':'attachment'),'Content-Type':inline?'application/pdf':'application/octet-stream'}).send(row.arquivo);
});
 api.post('/documentos/:id/acesso',async(r,s)=>{if(!(await query('UPDATE d SET dataUltimoAcesso=SYSUTCDATETIME() OUTPUT inserted.id'+docs+' AND d.id=@id',{base:r.base,id:+r.params.id})).length)fail(404);s.status(204).end();});
 // Abrir a pasta carimba o último acesso dela: é o valor exibido no modal de Informações.
 api.post('/pastas/:id/acesso',async(r,s)=>{if(!(await query('UPDATE p SET dataUltimoAcesso=SYSUTCDATETIME() OUTPUT inserted.id FROM dbo.Pastas p JOIN dbo.Subgrupos s ON s.id=p.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE p.id=@id AND t.baseId=@base',{base:r.base,id:+r.params.id})).length)fail(404);s.status(204).end();});
 api.use('/documentos',roles(admin,gestor));
 for(const [action,a] of [['arquivar',true],['restaurar',false]]) api.post('/documentos/:id/'+action,async(r,s)=>{const id=+r.params.id;
 // Arquivar exige pasta sem cadeado; restaurar exige pasta visível. A restrição pode estar na pasta ou em qualquer ancestral dela.
 const [d]=await pastaDoDocumento(id,r.base);if(!d)fail(404);
 if(await restricaoAcima(d.pastaId,a?'trancado':'arquivado',r.base))return s.status(409).json({codigo:'ITEM_RESTRITO',mensagem:a?PAI_TRANCADO:PAI_OCULTO});
  if(!(await query('UPDATE d SET arquivado=@a'+(a?',trancado=0,trancadoPor=NULL':'')+' OUTPUT inserted.id'+docs+' AND d.id=@id',{base:r.base,id,a})).length)fail(404);s.status(204).end();});
 // Cadeado de documento: trancar exige documento visível para quem tranca; destrancar exige ser o autor do trancamento. Trancar remove o oculto (são exclusivos).
 api.post('/documentos/:id/trancar',async(r,s)=>{const id=+r.params.id;const [d]=await pastaDoDocumento(id,r.base);if(!d)fail(404);if(await restricaoAcima(d.pastaId,'arquivado',r.base))return s.status(409).json({codigo:'ITEM_RESTRITO',mensagem:PAI_OCULTO});const rows=await query('UPDATE d SET trancado=1,trancadoPor=@me,arquivado=0 OUTPUT inserted.id'+docs+' AND d.id=@id'+foraDoCadeado('d.pastaId')+' AND (d.trancado=0 OR d.trancadoPor=@me)',{base:r.base,id,me:r.me.id});if(!rows.length)fail(404);s.status(204).end();});
 api.post('/documentos/:id/destrancar',async(r,s)=>{const id=+r.params.id;const [d]=await pastaDoDocumento(id,r.base);if(!d)fail(404);if(await restricaoAcima(d.pastaId,'trancado',r.base))return s.status(409).json({codigo:'ITEM_RESTRITO',mensagem:PAI_TRANCADO});if(!(await query('UPDATE d SET trancado=0,trancadoPor=NULL OUTPUT inserted.id'+docs+' AND d.id=@id AND d.trancado=1 AND d.trancadoPor=@me',{base:r.base,id,me:r.me.id})).length)fail(404);s.status(204).end();});
  // Renomear documento: altera apenas o título; pasta, subgrupo e arquivo permanecem.
 api.put('/documentos/:id/nome',...json,async(r,s)=>{const {nome}=r.body;if(!text(nome,240))fail(400);
  const rows=await query('UPDATE d SET titulo=@t OUTPUT inserted.id,inserted.titulo,inserted.pastaId'+docs+' AND d.id=@id'+foraDoCadeado('d.pastaId'),{t:nome.trim(),id:+r.params.id,base:r.base,me:r.me.id});
  if(!rows.length)fail(404);s.json(rows[0]);});
const pathSub='SELECT TOP(1) s.id AS subgrupoId FROM dbo.Setores t JOIN dbo.Grupos g ON g.setorId=t.id JOIN dbo.Subgrupos s ON s.grupoId=g.id WHERE t.baseId=@base AND t.nome=@setor AND g.nome=@grupo AND s.nome=@subgrupo AND s.paiId IS NULL ORDER BY s.id';
 const baseName=(me,id)=>(me.bases??[]).find(b=>b.id===id)?.nome??String(id);
 const first=async(tx,statement,params)=>(await txQuery(tx,statement,params))[0];
 // A pasta é resolvida pelo caminho completo (cadeia de nomes a partir do subgrupo), para não confundir
// pastas de mesmo nome em níveis diferentes.
const pastaNoNivel=pai=>pai==null?'SELECT TOP(1) id FROM dbo.Pastas WHERE subgrupoId=@sub AND paiId IS NULL AND nome=@nome ORDER BY id':'SELECT TOP(1) id FROM dbo.Pastas WHERE subgrupoId=@sub AND paiId=@pai AND nome=@nome ORDER BY id';
const paramsPasta=(sub,nome,pai)=>pai==null?{sub,nome}:{sub,nome,pai};
async function resolverPasta(tx,subgrupoId,nomes){
 let pai=null;
 for(const nome of nomes){
  const [p]=await txQuery(tx,pastaNoNivel(pai),paramsPasta(subgrupoId,nome,pai));
  if(!p)return null;
  pai=p.id;
 }
 return pai;
}
async function garantirPasta(tx,subgrupoId,nomes){
 let pai=null;
 for(const nome of nomes){
  let [p]=await txQuery(tx,pastaNoNivel(pai),paramsPasta(subgrupoId,nome,pai));
  if(!p)p=await first(tx,'INSERT dbo.Pastas(nome,subgrupoId,paiId) OUTPUT inserted.id VALUES(@nome,@sub,@pai)',{nome,sub:subgrupoId,pai});
  pai=p.id;
 }
 return pai;
}
// Pasta padrão "Geral" do subgrupo: guarda os documentos enviados sem pasta escolhida. É criada sob demanda
// e oculta na interface — os arquivos aparecem na raiz do subgrupo, sem exigir criar uma pasta antes.
async function pastaGeral(tx,subgrupoId){
 const [g]=await txQuery(tx,'SELECT TOP(1) id FROM dbo.Pastas WHERE subgrupoId=@sub AND '+geral+' ORDER BY id',{sub:subgrupoId});
 if(g)return g.id;
 const n=await first(tx,"INSERT dbo.Pastas(nome,subgrupoId) OUTPUT inserted.id VALUES(N'Geral',@sub)",{sub:subgrupoId});
 return n.id;
}
async function resolverDestino(tx,base,nomes,semPasta){
 const [u]=await txQuery(tx,pathSub,{base,setor:nomes.setor,grupo:nomes.grupo,subgrupo:nomes.subgrupo});
 if(!u)return null;
 if(semPasta)return {subgrupoId:u.subgrupoId,pastaId:await pastaGeral(tx,u.subgrupoId)};
 const pastaId=await resolverPasta(tx,u.subgrupoId,nomes.pastaCaminho);
 return pastaId==null?null:{subgrupoId:u.subgrupoId,pastaId};
}
// Cria apenas o que falta (aproveita setores, grupos, subgrupos e pastas existentes) na base de destino.
 async function ensurePath(tx,base,{setor,grupo,subgrupo,pastaCaminho},semPasta){
  let [s]=await txQuery(tx,'SELECT TOP(1) id FROM dbo.Setores WHERE baseId=@base AND nome=@setor ORDER BY id',{base,setor});
  if(!s)s=await first(tx,'INSERT dbo.Setores(nome,baseId) OUTPUT inserted.id VALUES(@setor,@base)',{base,setor});
  let [g]=await txQuery(tx,'SELECT TOP(1) id FROM dbo.Grupos WHERE setorId=@parent AND nome=@grupo ORDER BY id',{parent:s.id,grupo});
  if(!g)g=await first(tx,'INSERT dbo.Grupos(nome,setorId) OUTPUT inserted.id VALUES(@grupo,@parent)',{parent:s.id,grupo});
  let [u]=await txQuery(tx,'SELECT TOP(1) id FROM dbo.Subgrupos WHERE grupoId=@parent AND nome=@subgrupo AND paiId IS NULL ORDER BY id',{parent:g.id,subgrupo});
  if(!u)u=await first(tx,'INSERT dbo.Subgrupos(nome,grupoId,paiId) OUTPUT inserted.id VALUES(@subgrupo,@parent,NULL)',{parent:g.id,subgrupo});
  const pastaId=semPasta?await pastaGeral(tx,u.id):await garantirPasta(tx,u.id,pastaCaminho);
  return {subgrupoId:u.id,pastaId};
 }
 // Destinos possíveis numa base: cada subgrupo (nível em que o documento pode ficar) e cada pasta dele,
 // com o caminho completo. É o que permite escolher o destino sem exigir nomes idênticos aos da base atual
 // e sem criar estruturas repetidas.
 async function listarDestinos(tx,base){
  const subs=await txQuery(tx,'SELECT s.id,s.nome,s.paiId,g.nome AS grupo,t.nome AS setor FROM dbo.Subgrupos s JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE t.baseId=@base ORDER BY s.id',{base});
  const pastas=await txQuery(tx,'SELECT p.id,p.nome,p.paiId,p.subgrupoId FROM dbo.Pastas p JOIN dbo.Subgrupos s ON s.id=p.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE t.baseId=@base ORDER BY p.id',{base});
  const subPorId=new Map(subs.map(x=>[x.id,x])),pastaPorId=new Map(pastas.map(x=>[x.id,x]));
  const caminhoSub=s=>{const c=[];for(let x=s;x;x=subPorId.get(x.paiId))c.unshift(x.nome);return c.join(' / ');};
  const caminhoPasta=p=>{const c=[];for(let x=p;x;x=pastaPorId.get(x.paiId))c.unshift(x.nome);return c.join(' / ');};
  const lista=[];
  for(const s of subs)lista.push({subgrupoId:s.id,pastaId:null,caminho:`${s.setor} / ${s.grupo} / ${caminhoSub(s)}`});
  for(const p of pastas){
   const s=subPorId.get(p.subgrupoId);
   // A pasta "Geral" é a própria raiz do subgrupo (já oferecida acima), então não aparece como destino.
   if(!s||/^geral$/i.test(p.nome.trim()))continue;
   lista.push({subgrupoId:s.id,pastaId:p.id,caminho:`${s.setor} / ${s.grupo} / ${caminhoSub(s)} / ${caminhoPasta(p)}`});
  }
  return lista;
 }
 // Destino escolhido pelo usuário: confirma que o subgrupo (e a pasta, quando informada) pertencem mesmo à base.
 async function destinoEscolhido(tx,base,subgrupoId,pastaId){
  const sub=Number(subgrupoId);if(!positive(sub))return null;
  const [u]=await txQuery(tx,'SELECT TOP(1) s.id AS subgrupoId FROM dbo.Subgrupos s JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE t.baseId=@base AND s.id=@sub',{base,sub});
  if(!u)return null;
  const pasta=Number(pastaId);if(!positive(pasta))return {subgrupoId:u.subgrupoId,pastaId:await pastaGeral(tx,u.subgrupoId)};
  const [p]=await txQuery(tx,'SELECT TOP(1) id FROM dbo.Pastas WHERE subgrupoId=@sub AND id=@pastaId',{sub:u.subgrupoId,pastaId:pasta});
  return p?{subgrupoId:u.subgrupoId,pastaId:p.id}:null;
 }
 const save=[(r,s,next)=>r.is('multipart/form-data')?next():s.sendStatus(415),express.raw({type:'multipart/form-data',inflate:false,limit:105*1024*1024}),async(r,s)=>{
 let form;try{form=await new Response(r.body,{headers:{'Content-Type':r.get('Content-Type')}}).formData();}catch{fail(400);}
 const f=form.get('arquivo'),id=r.params.id===undefined?null:+r.params.id,remover=form.get('removerArquivo')==='1';
 if(id===null&&!f)fail(400);
 // O nome do arquivo vem também como campo de texto (UTF-8); o mesmo valor no cabeçalho multipart
 // pode chegar corrompido em certos ambientes (acentos trocados). Preferimos o campo de texto.
 let n=null,file=null;if(f!==null){if(typeof f==='string'||!f.size||f.size>104857600)fail(400);const nome=form.get('nomeArquivo');n=path.win32.basename(typeof nome==='string'&&nome?nome:f.name);if(!text(n,255)||/\p{Cc}/u.test(n))fail(400);file=Buffer.from(await f.arrayBuffer());}
 // O título deixou de ser digitado no envio: o documento novo assume o nome original do arquivo (a coluna aceita 240 caracteres) e, na edição, o título atual é mantido.
 if(id!==null){
  const value=form.get('subgrupoId'),sub=Number(value),pastaValue=form.get('pastaId');
  if(typeof value!=='string'||!/^\+?\d+$/.test(value.trim())||!positive(sub))fail(400);
  // Sem pasta escolhida na edição: o documento fica na raiz do subgrupo (pasta padrão "Geral").
  const semPastaEdicao=!(typeof pastaValue==='string'&&/^\d+$/.test(pastaValue.trim())&&positive(Number(pastaValue)));
  const pastaId=semPastaEdicao?await pastaGeral(null,sub):Number(pastaValue);
  const [row]=await query('UPDATE d SET subgrupoId=@sub,pastaId=@pastaId,nomeArquivo=CASE WHEN @n IS NOT NULL THEN @n WHEN @remover=1 THEN NULL ELSE d.nomeArquivo END,arquivo=CASE WHEN @file IS NOT NULL THEN @file WHEN @remover=1 THEN NULL ELSE d.arquivo END OUTPUT inserted.id'+docs+' AND d.id=@id AND EXISTS('+dest+') AND EXISTS(SELECT 1 FROM dbo.Pastas p WHERE p.id=@pastaId AND p.subgrupoId=@sub)',{sub,pastaId,n,file,remover:remover?1:0,id,base:r.base});
  if(!row)fail(404);
  return s.status(200).json(row);
 }
 const setor=form.get('setor'),grupo=form.get('grupo'),subgrupo=form.get('subgrupo'),pasta=form.get('pasta');
 if(!text(setor,160)||!text(grupo,160)||!text(subgrupo,160))fail(400);
 // Sem pasta escolhida: o arquivo vai para a raiz do subgrupo (pasta padrão "Geral"), sem exigir criar uma pasta antes.
 const semPasta=!text(pasta,160);
 // Cadeia de pastas (do subgrupo até a pasta escolhida): resolve o destino sem ambiguidade de nomes repetidos.
 let pastaCaminho=null;try{pastaCaminho=JSON.parse(form.get('caminhoPasta')??'null');}catch{}
 if(semPasta)pastaCaminho=[];
 else if(!Array.isArray(pastaCaminho)||!pastaCaminho.length||!pastaCaminho.every(n=>text(n,160)))pastaCaminho=[pasta.trim()];
 const bases=String(form.get('bases')??'').split(',').map(Number).filter(positive);
 if(!bases.length||new Set(bases).size!==bases.length)fail(400);
 const permitidas=new Set((r.me.bases??[]).map(b=>b.id));
 if(bases.some(b=>!permitidas.has(b)))fail(403);
 const nomes={setor:setor.trim(),grupo:grupo.trim(),subgrupo:subgrupo.trim(),pastaCaminho:pastaCaminho.map(n=>n.trim())};
 // Decisão do usuário por base de destino (2ª etapa): { "<baseId>": {criar:true} | {ignorar:true} | {subgrupoId,pastaId} }.
 const decisoesBruto=form.get('decisoes');
 let decisoes=null;
 if(typeof decisoesBruto==='string'&&decisoesBruto){try{decisoes=JSON.parse(decisoesBruto);}catch{fail(400);}if(!decisoes||typeof decisoes!=='object'||Array.isArray(decisoes))fail(400);}
 // Destino exato (IDs) quando o envio parte de um local conhecido (menu de contexto): a base atual usa os IDs
 // informados; as demais bases continuam sendo resolvidas/criadas pelo caminho de nomes.
 const idSub=form.get('subgrupoId'),idPasta=form.get('pastaId');
 const usarIds=typeof idSub==='string'&&/^\d+$/.test(idSub.trim())&&positive(+idSub)&&(semPasta||typeof idPasta==='string'&&/^\d+$/.test(idPasta.trim())&&positive(+idPasta));
 const exato=async base=>{
  if(!usarIds||base!==r.base)return null;
  if(semPasta){
   const [u]=await txQuery(tx,'SELECT TOP(1) s.id AS subgrupoId FROM dbo.Subgrupos s JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE t.baseId=@base AND s.id=@sub',{base,sub:+idSub});
   return u?{subgrupoId:u.subgrupoId,pastaId:await pastaGeral(tx,u.subgrupoId)}:null;
  }
  return (await txQuery(tx,'SELECT TOP(1) s.id AS subgrupoId,p.id AS pastaId FROM dbo.Pastas p JOIN dbo.Subgrupos s ON s.id=p.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE t.baseId=@base AND s.id=@sub AND p.id=@pastaId',{base,sub:+idSub,pastaId:+idPasta}))[0]??null;
 };
 const tx=(await connection()).transaction();await tx.begin();
 try{
  const presentes=[],faltantes=[];
  for(const base of bases){
   const destino=await exato(base)??await resolverDestino(tx,base,nomes,semPasta);
   if(destino)presentes.push({base,...destino});else faltantes.push(base);
  }
  // Sem decisão do usuário: devolve as bases faltantes com os destinos possíveis de cada uma e não grava nada.
  // O cliente escolhe, base por base, entre os destinos existentes, criar o mesmo caminho ou não publicar.
  const semDecisao=async lista=>{
   const confirmar=[];
   for(const base of lista)confirmar.push({id:base,nome:baseName(r.me,base),destinos:await listarDestinos(tx,base)});
   await tx.rollback();
   return s.status(200).json({confirmar});
  };
  if(faltantes.length&&!decisoes)return semDecisao(faltantes);
  const alvos=presentes.slice(),ignoradasBases=[],pendentes=[];
  for(const base of faltantes){
   const d=decisoes[String(base)];
   if(!d)pendentes.push(base);
   else if(d.criar===true)alvos.push({base,...await ensurePath(tx,base,nomes,semPasta)});
   else if(d.ignorar===true)ignoradasBases.push(base);
   else{
    const destino=await destinoEscolhido(tx,base,d.subgrupoId,d.pastaId);
    if(destino)alvos.push({base,...destino});else pendentes.push(base);
   }
  }
  if(pendentes.length)return semDecisao(pendentes);
  if(!alvos.length){await tx.rollback();return s.status(404).json({erro:'O caminho escolhido não existe nas bases selecionadas.'});}
  const gravadas=[],criadasPorBase=new Map();
  for(const alvo of alvos){
   const [novo]=await txQuery(tx,'INSERT dbo.Documentos(titulo,subgrupoId,pastaId,nomeArquivo,arquivo) OUTPUT inserted.id VALUES(@t,@sub,@pastaId,@n,@file)',{t:n.slice(0,240),sub:alvo.subgrupoId,pastaId:alvo.pastaId,n,file});
   const lista=criadasPorBase.get(alvo.base)??[];
   lista.push(novo.id); criadasPorBase.set(alvo.base,lista); gravadas.push(baseName(r.me,alvo.base));
  }
  const ignoradas=ignoradasBases.map(b=>baseName(r.me,b));
  // A publicação é auditada na base onde cada documento foi criado (e não na base da sessão): o alvo guarda os
  // IDs daquela base e é o que permite recuperar depois a data de publicação e o autor do documento na própria base.
  for(const [base,ids] of criadasPorBase)await audit(base,r.actor,'POST /documentos',`documentos ${ids.join(', ')}`,tx);
  await tx.commit();
  s.status(201).json({bases:gravadas,ignoradas});
 }catch(err){await tx.rollback();throw err;}
}];
 api.post('/documentos',...save);api.put('/documentos/:id',...save);
 // Exclusão de documento passa a ser temporária: o documento (e o arquivo) vão para a Lixeira.
 api.delete('/documentos/:id',async(r,s)=>{const id=+r.params.id;
  const lixeira=`DECLARE @caminho nvarchar(1024),@subcaminho nvarchar(1024),@setorNome nvarchar(160),@grupoNome nvarchar(160),@subNome nvarchar(160);
   SELECT @setorNome=t.nome,@grupoNome=g.nome,@subNome=s.nome FROM dbo.Documentos d JOIN dbo.Subgrupos s ON s.id=d.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE d.id=@id AND t.baseId=@base;
   ;WITH c AS (SELECT p.id,p.paiId,CAST(p.nome AS nvarchar(1024)) AS caminho FROM dbo.Pastas p JOIN dbo.Documentos d ON d.pastaId=p.id AND d.id=@id UNION ALL SELECT p.id,p.paiId,CAST(p.nome+N' / '+c.caminho AS nvarchar(1024)) FROM dbo.Pastas p JOIN c ON c.paiId=p.id)
   SELECT @subcaminho=(SELECT TOP(1) caminho FROM c WHERE paiId IS NULL);
   IF @setorNome IS NOT NULL SET @caminho=CONCAT(@setorNome,N' / ',@grupoNome,N' / ',@subNome,CASE WHEN @subcaminho IS NULL THEN N'' ELSE N' / '+@subcaminho END);
   INSERT dbo.Lixeira(grupo,tipo,raiz,origemId,nome,caminho,subgrupoId,paiId,nomeArquivo,arquivo,baseId,excluidoPor)
   OUTPUT inserted.id
   SELECT NEWID(),'documento',1,d.id,d.titulo,@caminho,d.subgrupoId,d.pastaId,d.nomeArquivo,d.arquivo,@base,@ator FROM dbo.Documentos d JOIN dbo.Subgrupos s ON s.id=d.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE d.id=@id AND t.baseId=@base;
   DELETE d FROM dbo.Documentos d JOIN dbo.Subgrupos s ON s.id=d.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE d.id=@id AND t.baseId=@base`;
  const [row]=await query(lixeira,{id,base:r.base,ator:r.actor});
  if(!row)fail(404);s.json(row);});
 // Isolamento da Lixeira por usuário: cada um vê, restaura e exclui definitivamente apenas o que ele próprio excluiu,
 // mesmo dividindo a mesma base com outros usuários. O ator é gravado como "<id> <email>"; comparar pelo id
 // mantém o vínculo caso o e-mail mude depois.
 const donoNaLixeira=coluna=>`TRY_CONVERT(int,LEFT(${coluna},CHARINDEX(' ',${coluna}+' ')-1))=@me`;
 api.get('/lixeira',roles(admin,gestor),async(r,s)=>{
 const p=r.query.pagina??'1';
 if(typeof p!=='string'||!/^[1-9]\d*$/.test(p)||!positive((Number(p)-1)*15+1))fail(400);
 const raiz=`l.baseId=@base AND l.raiz=1 AND ${donoNaLixeira('l.excluidoPor')}`,todos=`l.baseId=@base AND ${donoNaLixeira('l.excluidoPor')}`;
 const rows=await query(`SELECT l.id,l.tipo,l.nome,l.caminho,l.excluidoEm,(SELECT COUNT(*) FROM dbo.Lixeira x WHERE x.grupo=l.grupo AND x.raiz=0) AS itens,COALESCE(NULLIF(LTRIM(RTRIM(u.nomePreferido)),''),NULLIF(LTRIM(RTRIM(u.nome)),''),l.excluidoPor) AS usuario FROM dbo.Lixeira l LEFT JOIN dbo.Usuarios u ON u.id=TRY_CONVERT(int,LEFT(l.excluidoPor,CHARINDEX(' ',l.excluidoPor+' ')-1)) WHERE ${raiz} ORDER BY l.excluidoEm DESC,l.id DESC OFFSET @s ROWS FETCH NEXT 16 ROWS ONLY`,{base:r.base,me:r.me.id,s:(Number(p)-1)*15});
 const [conta]=await query(`SELECT (SELECT COUNT(*) FROM dbo.Lixeira l WHERE ${raiz}) AS total,(SELECT COUNT(*) FROM dbo.Lixeira l WHERE ${todos}) AS itensTotal`,{base:r.base,me:r.me.id});
 s.json({registros:rows.slice(0,15),temMais:rows.length>15,total:conta.total,itensTotal:conta.itensTotal});
});
 const pastaNaBase=(tx,sub,pastaId,base)=>txQuery(tx,'SELECT TOP(1) p.id FROM dbo.Pastas p JOIN dbo.Subgrupos s ON s.id=p.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE p.id=@pastaId AND p.subgrupoId=@sub AND t.baseId=@base',{pastaId,sub,base});
 const pastaDestino=async(tx,sub,pastaId,base)=>{
  const [p]=await pastaNaBase(tx,sub,pastaId,base); if(p)return p.id;
  return pastaGeral(tx,sub);
 };
 // Restaura o item ao local de origem. Pasta = item único (devolve a pasta e todo o conteúdo).
 api.post('/lixeira/:id/restaurar',roles(admin,gestor),async(r,s)=>{
  const id=+r.params.id,base=r.base;
  const tx=(await connection()).transaction();await tx.begin();
  try{
   const [item]=await txQuery(tx,`SELECT tipo,grupo,subgrupoId,paiId,nome,nomeArquivo,arquivo FROM dbo.Lixeira WITH(UPDLOCK) WHERE id=@id AND raiz=1 AND baseId=@base AND ${donoNaLixeira('excluidoPor')}`,{id,base,me:r.me.id});
   if(!item)fail(404);
   if(!(await txQuery(tx,'SELECT 1 AS ok FROM dbo.Subgrupos s JOIN dbo.Grupos g ON g.id=s.grupoId JOIN dbo.Setores t ON t.id=g.setorId WHERE s.id=@sub AND t.baseId=@base',{sub:item.subgrupoId,base})).length)fail(409);
   if(item.tipo==='documento'){
    const pastaId=await pastaDestino(tx,item.subgrupoId,item.paiId,base);
    await txQuery(tx,'INSERT dbo.Documentos(titulo,subgrupoId,pastaId,nomeArquivo,arquivo) OUTPUT inserted.id VALUES(@t,@sub,@pastaId,@n,@file)',{t:item.nome,sub:item.subgrupoId,pastaId,n:item.nomeArquivo,file:item.arquivo});
    await txQuery(tx,'DELETE dbo.Lixeira WHERE id=@id',{id});
   }else{
    const [paiRaiz]=item.paiId==null?[]:await txQuery(tx,'SELECT TOP(1) id FROM dbo.Pastas WHERE id=@pai AND subgrupoId=@sub',{pai:item.paiId,sub:item.subgrupoId});
    const map=new Map();
    for(const p of await txQuery(tx,'SELECT raiz,origemId,paiId,nome,subgrupoId FROM dbo.Lixeira WITH(UPDLOCK) WHERE grupo=@grupo AND tipo=@tipo ORDER BY origemId',{grupo:item.grupo,tipo:'pasta'})){
     const pai=p.raiz?(paiRaiz?.id??null):(map.get(p.paiId)??null);
     const [nova]=await txQuery(tx,'INSERT dbo.Pastas(nome,subgrupoId,paiId) OUTPUT inserted.id VALUES(@n,@sub,@pai)',{n:p.nome,sub:p.subgrupoId,pai});
     map.set(p.origemId,nova.id);
    }
    for(const d of await txQuery(tx,'SELECT paiId,nome,subgrupoId,nomeArquivo,arquivo FROM dbo.Lixeira WITH(UPDLOCK) WHERE grupo=@grupo AND tipo=@tipo ORDER BY origemId',{grupo:item.grupo,tipo:'documento'})){
     const pastaId=map.get(d.paiId); if(pastaId==null)continue;
     await txQuery(tx,'INSERT dbo.Documentos(titulo,subgrupoId,pastaId,nomeArquivo,arquivo) OUTPUT inserted.id VALUES(@t,@sub,@pastaId,@n,@file)',{t:d.nome,sub:d.subgrupoId,pastaId,n:d.nomeArquivo,file:d.arquivo});
    }
    await txQuery(tx,'DELETE dbo.Lixeira WHERE grupo=@grupo',{grupo:item.grupo});
   }
   await audit(r.base,r.actor,'POST /lixeira/:id/restaurar',`lixeira ${id}`,tx);
   await tx.commit();
   s.status(204).end();
  }catch(err){await tx.rollback();throw err;}
 });
 api.delete('/lixeira/:id',roles(admin,gestor),async(r,s)=>{const rows=await query(`DELETE dbo.Lixeira OUTPUT deleted.id WHERE baseId=@base AND grupo=(SELECT x.grupo FROM dbo.Lixeira x WHERE x.id=@id AND x.raiz=1 AND x.baseId=@base AND ${donoNaLixeira('x.excluidoPor')})`,{id:+r.params.id,base:r.base,me:r.me.id});if(!rows.length)fail(404);s.json({excluidos:rows.length});});
 api.delete('/lixeira',roles(admin,gestor),async(r,s)=>{const rows=await query(`DELETE dbo.Lixeira OUTPUT deleted.id WHERE baseId=@base AND ${donoNaLixeira('excluidoPor')}`,{base:r.base,me:r.me.id});s.json({excluidos:rows.length});});
 app.use(express.static(path.join(__dirname,'wwwroot')));app.use((err,r,s,next)=>{const code=[2601,2627,547,50001].includes(err.number)?409:err.status||500;err.body?s.status(code).json(err.body):s.status(code).end();});return app;
}
async function main(){if(process.argv[2]==='bootstrap-admin'){try{await bootstrap(...process.argv.slice(3));}finally{if(pool)await (await pool).close();}return;}
 // TLS aceita certificado no formato PEM (GP_TLS_CERT + GP_TLS_KEY) ou no formato PFX do Windows (GP_TLS_PFX + GP_TLS_PFX_PASS).
 const host=env.GP_HOST||'127.0.0.1',port=Number(env.GP_PORT||3000),pfx=env.GP_TLS_PFX,cert=env.GP_TLS_CERT,key=env.GP_TLS_KEY,secure=Boolean(pfx||(cert&&key));
 if(!secure&&(pfx||cert||key||env.NODE_ENV==='production'||!['127.0.0.1','::1'].includes(host)))throw Error('HTTPS obrigatório para implantação.');
 const tlsOpts=secure?(pfx?{pfx:readFileSync(pfx),passphrase:env.GP_TLS_PFX_PASS||''}:{cert:readFileSync(cert),key:readFileSync(key)}):null;
 const app=application(secure,certificadoEmUso(tlsOpts)),server=secure?require('node:https').createServer(tlsOpts,app):require('node:http').createServer(app);
 server.listen(port,host,()=>console.log(`Portal: ${secure?'https':'http'}://${host.includes(':')?'['+host+']':host}:${server.address().port}/`));}
module.exports={application,bootstrap};
if(require.main===module)main().catch(()=>{console.error('Não foi possível iniciar ou executar o comando. Verifique argumentos, terminal e configuração.');process.exitCode=1;});
