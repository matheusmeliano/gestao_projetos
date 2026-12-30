(() => {
'use strict';
const $ = id => document.getElementById(id), doc = $('doc'), file = doc.elements.arquivo;
// A saudação exibe nome e sobrenome: o nome de exibição só é aceito com pelo menos duas palavras.
const nomeCompleto = v => typeof v === 'string' && v.trim().split(/\s+/).length > 1;
$('ver-senha').addEventListener('click', e => {
  const field = $('senha-login'), show = field.type === 'password';
  field.type = show ? 'text' : 'password';
  e.currentTarget.textContent = show ? 'Ocultar' : 'Mostrar';
  e.currentTarget.setAttribute('aria-label', e.currentTarget.textContent + ' senha');
});
const buttons = [...document.querySelectorAll('#menu [data-view], #conta [data-view]')];
let me, setores = [], grupos = [], subs = [], docs = [], editing, serial = 0, view, nomeEdicao = false, lixeiraPagina = 1;
let avisoTimer;
const notice = text => {
  const el = $('aviso');
  el.hidden = !text;
  $('aviso-texto').textContent = text;
  clearTimeout(avisoTimer);
  if (text) avisoTimer = setTimeout(() => notice(''), 10000);
};
$('aviso-fechar').addEventListener('click', () => notice(''));
// Aviso de renovação do certificado do portal: exclusivo de superadministrador e administradores.
// Fechar esconde apenas nesta visita — nada é gravado, então o aviso volta ao recarregar a página
// (e no dia seguinte) enquanto o certificado não for renovado.
async function alertaCertificado() {
  const caixa = $('aviso-certificado'); caixa.hidden = true;
  if (me?.perfil !== 'Administrador') return;
  let dados; try { dados = await api('aviso-certificado'); } catch { return; }
  const {venceEm, dias} = dados?.aviso ?? {};
  if (!venceEm) return;
  const data = new Date(venceEm).toLocaleDateString('pt-BR');
  const quando = dias > 0 ? `vence em ${data} (${dias} ${dias === 1 ? 'dia' : 'dias'})` : `venceu em ${data}`;
  $('aviso-certificado-texto').textContent = `Certificado de segurança do portal ${quando}. Renove o certificado e redistribua-o antes do vencimento para evitar avisos de segurança aos usuários.`;
  caixa.hidden = false;
}
$('aviso-certificado-fechar').addEventListener('click', () => { $('aviso-certificado').hidden = true; });
// Troca obrigatória da senha no primeiro acesso: o aviso permanece em todas as telas, não pode ser
// dispensado e só desaparece quando a senha é alterada (o backend zera a marca nesse momento).
function avisoTrocarSenha() { $('aviso-senha').hidden = me?.trocarSenha !== true; }
listen($('alterar-senha-aviso'), 'click', () => { if (view !== 'configuracoes') navigate('configuracoes'); $('senha').elements.novaSenha.focus(); });
const messages = new WeakMap();
function uiError(text, status) {
  const err = new Error();
  err.status = status;
  messages.set(err, text);
  return err;
}
const report = err => notice(messages.get(err) ?? 'Não foi possível concluir a operação. Tente novamente.');
document.addEventListener('invalid', ({target}) => {
  const v = target.validity;
  target.setCustomValidity(v.valueMissing ? (target.type === 'file' ? 'Selecione um arquivo.' : target.tagName === 'SELECT' ? 'Selecione uma opção.' : 'Preencha este campo.') :
    v.typeMismatch && target.type === 'email' ? 'Informe um endereço de e-mail válido.' :
    v.tooShort ? `Use pelo menos ${target.minLength} caracteres.` : v.tooLong ? `Use no máximo ${target.maxLength} caracteres.` : 'Confira o valor informado.');
}, true);
for (const event of ['input','change','reset']) document.addEventListener(event, ({target}) => {
  for (const control of target.form?.elements ?? target.elements ?? []) control.setCustomValidity?.('');
});
const anexos=$('envio-anexos'), svgNS='http://www.w3.org/2000/svg', anexoChave='gp:anexo', arquivosEscolhidos=$('arquivos-escolhidos');
const LIMITE=104857600;
let semAnexo=false, selecionados=[], anexoTimer, anexosFixados=false;
const tamanhoArquivo=n => n>=1048576 ? (n/1048576).toLocaleString('pt-BR',{maximumFractionDigits:1})+' MB' : Math.max(1,Math.round(n/1024))+' KB';
const mesmoArquivo=(a,b)=>a.name===b.name&&a.size===b.size&&a.lastModified===b.lastModified;
function anexoGuardar(estado) {
  try { estado && estado.length ? sessionStorage.setItem(anexoChave,JSON.stringify(estado)) : sessionStorage.removeItem(anexoChave); } catch {}
}
function anexoSalvo() {
  try {
    const s=JSON.parse(sessionStorage.getItem(anexoChave)||'null');
    return Array.isArray(s) ? s.filter(x=>x && typeof x.nome==='string' && typeof x.situacao==='string') : null;
  } catch { return null; }
}
// O aviso "Arquivo enviado" só vale enquanto a página está aberta: descarta o que ficou gravado na sessão
// para ele não ressurgir quando o usuário recarrega a página (F5) antes do aviso sumir sozinho.
anexoGuardar(null);
function anexoAtualizar(item,fracao,situacao,ocultar) {
  if (!item) return;
  if (situacao!=null) item.situacao.textContent=situacao;
  item.barra.hidden=item.taxa.hidden=!!ocultar;
  if (ocultar) return;
  const pct=Math.round(Math.min(1,Math.max(0,fracao))*100);
  item.taxa.textContent=pct+'%';
  item.preenchimento.style.width=pct+'%';
  item.barra.setAttribute('aria-valuenow',pct);
}
function anexoNovo(nome,situacao,pct=null,remover=null) {
  const li=node('li',''), icone=node('span',''), desenho=document.createElementNS(svgNS,'svg'), caminho=document.createElementNS(svgNS,'path');
  li.className='anexo'; icone.className='anexo-icone';
  desenho.setAttribute('viewBox','0 0 24 24'); desenho.setAttribute('width','24'); desenho.setAttribute('height','24'); desenho.setAttribute('aria-hidden','true'); desenho.setAttribute('focusable','false');
  caminho.setAttribute('d','M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zm0 0v5h5'); desenho.append(caminho); icone.append(desenho);
  const dados=node('div',''), nomeEl=node('p',nome), situacaoEl=node('p',situacao), barra=node('div',''), preenchimento=node('span',''), taxa=node('span','');
  dados.className='anexo-dados'; nomeEl.className='anexo-nome'; situacaoEl.className='anexo-situacao';
  barra.className='anexo-barra'; barra.setAttribute('role','progressbar'); barra.setAttribute('aria-label',`Progresso de ${nome}`); barra.setAttribute('aria-valuemin','0'); barra.setAttribute('aria-valuemax','100');
  taxa.className='anexo-taxa'; barra.append(preenchimento);
  const fechar=node('button',''), traco=document.createElementNS(svgNS,'svg'), linhas=document.createElementNS(svgNS,'path');
  traco.setAttribute('viewBox','0 0 24 24'); traco.setAttribute('width','20'); traco.setAttribute('height','20'); traco.setAttribute('aria-hidden','true'); traco.setAttribute('focusable','false');
  linhas.setAttribute('d','M6 6 18 18M18 6 6 18'); traco.append(linhas); fechar.append(traco);
  fechar.type='button'; fechar.className='anexo-fechar'; fechar.setAttribute('aria-label','Fechar aviso do arquivo'); fechar.title='Fechar';
  fechar.addEventListener('click',()=>{ clearTimeout(anexoTimer); if (remover) remover(); anexoFechar(li); });
  dados.append(nomeEl,situacaoEl,barra,taxa); li.append(icone,dados,fechar);
  anexos.append(li); anexos.hidden=false;
  const item={situacao:situacaoEl,barra,taxa,preenchimento};
  if (pct==null) { barra.hidden=taxa.hidden=true; }
  else anexoAtualizar(item,pct);
  return item;
}
function anexoLimpar() { anexos.replaceChildren(); anexos.hidden=true; }
function anexoFechar(li) {
  if (!li || li.classList.contains('anexo-saindo')) return;
  li.classList.add('anexo-saindo');
  setTimeout(()=>{ li.remove(); if (!anexos.children.length) anexos.hidden=true; },300);
}
function anexoRemover(nome) { anexoGuardar((anexoSalvo()??[]).filter(s=>s.nome!==nome)); }
function anexoSumir(ms) {
  clearTimeout(anexoTimer);
  anexoTimer=setTimeout(()=>{
    anexoGuardar(null);
    const cartoes=[...anexos.children];
    cartoes.forEach((li,i)=>setTimeout(()=>li.classList.add('anexo-saindo'),i*180));
    setTimeout(()=>{ for (const li of cartoes) li.remove(); if (!anexos.children.length) anexos.hidden=true; },(cartoes.length-1)*180+320);
  },ms);
}
function anexoFecharTodos() {
  const cartoes=[...anexos.children];
  if (!cartoes.length) { anexos.hidden=true; return 0; }
  clearTimeout(anexoTimer);
  cartoes.forEach((li,i)=>setTimeout(()=>li.classList.add('anexo-saindo'),i*140));
  const total=(cartoes.length-1)*140+360;
  setTimeout(()=>{ for (const li of cartoes) li.remove(); if (!anexos.children.length) anexos.hidden=true; },total);
  return total;
}
function larguraAcao(botao) {
  const medida=botao.cloneNode(true);
  medida.removeAttribute('id');
  medida.style.cssText='position:absolute;left:-9999px;top:0;visibility:hidden;width:max-content;max-width:none;min-width:0;flex:0 0 auto;transition:none';
  botao.parentElement.append(medida);
  const largura=Math.ceil(medida.getBoundingClientRect().width);
  medida.remove();
  return largura;
}
function acaoEnvioAtualizar() {
  const b=$('acao-envio');
  if (!b) return;
  const varios=selecionados.length>1;
  b.textContent=anexosFixados ? (varios ? 'Enviar documentos' : 'Enviar documento') : (varios ? 'Salvar documentos' : 'Salvar documento');
  b.style.maxWidth=anexosFixados ? larguraAcao(b)+'px' : '';
}
function fixarAnexos() {
  anexosFixados=true;
  anexoTimer=setTimeout(acaoEnvioAtualizar,anexoFecharTodos());
}
function anexosRender() {
  anexoLimpar();
  if (selecionados.length) { if (!anexosFixados) for (const f of selecionados) anexoNovo(f.name,`Pronto para enviar (${tamanhoArquivo(f.size)} de 100 MB)`,null,()=>limparSelecionado(f)); return; }
  if (view==='enviar' && editing?.temArquivo && !semAnexo) { anexoNovo(editing.nomeArquivo||'Anexo do documento','Arquivo anexado ao documento',1); return; }
  const salvo=anexoSalvo();
  if (salvo) for (const s of salvo) anexoNovo(s.nome,s.situacao,typeof s.pct==='number'?s.pct:null,()=>anexoRemover(s.nome));
}
function linhaAnexo(nome,remover) {
  const div=node('div',''), texto=node('small',nome), x=node('button',''), traco=document.createElementNS(svgNS,'svg'), linhas=document.createElementNS(svgNS,'path');
  div.className='linha-anexo'; texto.className='nome-anexo';
  traco.setAttribute('viewBox','0 0 24 24'); traco.setAttribute('width','16'); traco.setAttribute('height','16'); traco.setAttribute('aria-hidden','true'); traco.setAttribute('focusable','false');
  linhas.setAttribute('d','M6 6 18 18M18 6 6 18'); traco.append(linhas); x.append(traco);
  x.type='button'; x.className='remover-anexo'; x.setAttribute('aria-label',`Remover ${nome}`); x.title='Remover arquivo';
  x.addEventListener('click',e=>{ e.preventDefault(); e.stopPropagation(); remover(); });
  div.append(texto,x);
  return div;
}
function acaoRemoverExistente() {
  semAnexo=true; anexoGuardar(null);
  notice('O anexo será excluído ao salvar o documento.');
  anexosRender(); anexoRotuloRender();
}
function anexoRotuloRender() {
  const linhas=[];
  if (selecionados.length) for (const f of selecionados) linhas.push(linhaAnexo(`${f.name} (${tamanhoArquivo(f.size)})`,()=>removerSelecionado(f)));
  else if (view==='enviar' && editing?.temArquivo && !semAnexo) linhas.push(linhaAnexo(editing.nomeArquivo||'Anexo do documento',acaoRemoverExistente));
  arquivosEscolhidos.replaceChildren(...linhas);
  arquivosEscolhidos.hidden=!linhas.length;
  acaoEnvioAtualizar();
}
function sincronizarInput() {
  try {
    const dt=new DataTransfer();
    for (const f of selecionados) dt.items.add(f);
    file.files=dt.files;
  } catch { /* o navegador pode recusar definir os arquivos; o envio usa a lista em memória */ }
}
function adicionarArquivos(lista,substituir) {
  if (substituir) selecionados=[];
  const ignorados=[];
  for (const f of lista) {
    if (editing && selecionados.length>=1) break;
    if (!f.size || f.size>LIMITE) { ignorados.push(`${f.name} (${!f.size?'vazio':'acima de 100 MB'})`); continue; }
    if (selecionados.some(s=>mesmoArquivo(s,f))) { ignorados.push(`${f.name} (já adicionado)`); continue; }
    selecionados.push(f);
  }
  if (ignorados.length) notice(`Não anexado: ${ignorados.join('; ')}.`);
  clearTimeout(anexoTimer); sincronizarInput(); anexoGuardar(null);
  anexosFixados=false; anexosRender(); anexoRotuloRender();
  rolarEnvioParaBaixo();
}
function limparSelecionado(f) {
  selecionados=selecionados.filter(x=>!mesmoArquivo(x,f));
  sincronizarInput(); anexoGuardar(null);
  anexoRotuloRender();
}
function removerSelecionado(f) { limparSelecionado(f); anexosRender(); }
file.addEventListener('change',()=>adicionarArquivos([...file.files],!!editing));
doc.addEventListener('reset',()=>queueMicrotask(()=>{ selecionados=[]; anexosFixados=false; anexosRender(); anexoRotuloRender(); }));
$('acao-envio').addEventListener('click',()=>{ if (selecionados.length && !anexosFixados) return fixarAnexos(); doc.requestSubmit(); });
function enviarArquivo(path,method,body,arquivo,item) {
  // Envia o nome do arquivo também como campo de texto: o nome no cabeçalho multipart pode chegar corrompido.
  if (body instanceof FormData) body.set('nomeArquivo',arquivo.name);
  const tamanho=tamanhoArquivo(arquivo.size), enviando=`Enviando arquivo (${tamanho} de 100 MB)`, pronto=`Pronto para enviar (${tamanho} de 100 MB)`;
  item=item || anexoNovo(arquivo.name,enviando,0);
  anexoAtualizar(item,0,enviando);
  let recebido=0, animado=0, concluido=false;
  const inicio=performance.now(), duracao=Math.min(2500,900+arquivo.size/2560);
  const passo=()=>{
    if (concluido) return;
    const t=Math.min(1,(performance.now()-inicio)/duracao), suave=t*t*(3-2*t);
    animado=Math.max(animado,suave*0.96);
    anexoAtualizar(item,Math.max(recebido,animado),enviando);
    requestAnimationFrame(passo);
  };
  requestAnimationFrame(passo);
  return apiUpload(path,method,body,fracao=>{ recebido=Math.max(recebido,fracao); })
    .then(async r=>{
      concluido=true;
      anexoAtualizar(item,1,'Arquivo enviado');
      anexoGuardar([{nome:arquivo.name,situacao:'Arquivo enviado',pct:1}]);
      const restante=800-(performance.now()-inicio);
      if (restante>0) await new Promise(res=>setTimeout(res,restante));
      return r;
    })
    .catch(err=>{ concluido=true; anexoAtualizar(item,0,pronto,true); throw err; });
}
const writer = () => ['Administrador','Gestor'].includes(me?.perfil);
const rotuloPerfil = p => me?.superAdmin ? 'Super Administrador' : (p ?? '');
let pastas=[], aberta=null, paginaNo=null, envioTravado=null, q='', qf='q';
const paginasEnvio=['enviar','criar','excluir'];
const secoes=['biblioteca','subgrupo','perfil','configuracoes','arquivos','lixeira','criar','enviar','excluir','conta','admin'];
const allowed = v => !!me && (v === 'admin' ? me.perfil === 'Administrador' : (v === 'arquivos' || v === 'lixeira' || paginasEnvio.includes(v)) ? writer() : ['conta','biblioteca','perfil','subgrupo','configuracoes'].includes(v));
function listen(el,event,fn) {
  el.addEventListener(event,async e => {
    e.preventDefault(); const b = e.submitter; if (b) b.disabled = true;
    try { await fn(e); } catch (err) { report(err); } finally { if (b) b.disabled = false; }
  });
}
function erroResposta(path,method,status,corpo) {
  if (status === 409 && method === 'POST' && ['setores','grupos','subgrupos'].includes(path) && corpo?.codigo === 'NOME_DUPLICADO' && typeof corpo.mensagem === 'string') {
    return Object.assign(uiError(corpo.mensagem, 409), {mensagemNome:corpo.mensagem});
  }
  if (status === 409 && corpo?.codigo === 'ITEM_RESTRITO' && typeof corpo.mensagem === 'string') return uiError(corpo.mensagem, 409);
  if (status === 409 && corpo?.codigo === 'SENHA_ATUAL' && typeof corpo.mensagem === 'string') return uiError(corpo.mensagem, 409);
  if (status === 409 && corpo?.codigo === 'VINCULOS_PENDENTES' && typeof corpo.mensagem === 'string') return Object.assign(uiError(corpo.mensagem, 409), {body:corpo});
  if (status === 401 && me) location.reload();
  const err = uiError(status === 401 ? (path === 'login' ? 'E-mail ou senha incorretos.' : 'Entre novamente.') : status === 403 ? (path === 'login' && corpo?.erro ? corpo.erro : 'Seu perfil não tem permissão para esta ação.') : `Não foi possível concluir a solicitação (HTTP ${status}).`, status);
  err.body = corpo;
  return err;
}
async function api(path,method='GET',body) {
  const headers = method === 'GET' ? {} : {'X-Requested-With':'XMLHttpRequest'};
  if (body != null && !(body instanceof FormData)) { headers['Content-Type']='application/json'; body=JSON.stringify(body); }
  let r;
  try { r = await fetch('/api/'+path,{method,headers,body,credentials:'same-origin'}); }
  catch { throw uiError('Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.'); }
  if (!r.ok) throw erroResposta(path, method, r.status, r.headers.get('content-type')?.includes('json') ? await r.json().catch(() => null) : null);
  if (r.status !== 204 && r.headers.get('content-type')?.includes('json')) {
    try { return await r.json(); }
    catch { throw uiError('O servidor enviou uma resposta inválida. Tente novamente.'); }
  }
}
function apiUpload(path,method,body,progresso) {
  return new Promise((resolve,reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method,'/api/'+path);
    xhr.setRequestHeader('X-Requested-With','XMLHttpRequest');
    xhr.upload.addEventListener('progress',e => { if (e.lengthComputable) progresso(e.loaded/e.total); });
    xhr.addEventListener('error',() => reject(uiError('Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.')));
    xhr.addEventListener('load',() => {
      const enviado = xhr.getResponseHeader('content-type')?.includes('json');
      let corpo = null;
      if (enviado) { try { corpo = JSON.parse(xhr.responseText); } catch { corpo = undefined; } }
      if (xhr.status < 200 || xhr.status >= 300) return reject(erroResposta(path,method,xhr.status,corpo ?? null));
      if (xhr.status === 204) return resolve();
      if (corpo === undefined) return reject(uiError('O servidor enviou uma resposta inválida. Tente novamente.'));
      resolve(corpo);
    });
    xhr.send(body);
  });
}
function node(tag,text) { const e=document.createElement(tag); e.textContent=text; return e; }
function options(el,items,label,name=x=>x.nome) {
  const old=el.value; el.replaceChildren(new Option(label,''));
  for (const x of items) el.add(new Option(name(x),x.id));
  if (items.some(x=>String(x.id)===old)) el.value=old;
}
const find=(items,id)=>items.find(x=>String(x.id)===String(id));
const groupPath=g=>[find(setores,g.setorId)?.nome,g.nome].filter(Boolean).join(' / ');
const subPath=s=>[find(grupos,s.grupoId) && groupPath(find(grupos,s.grupoId)),s.nome].filter(Boolean).join(' / ');
const cadeiaPastas=p=>{ const c=[]; for (let x=p; x; x=find(pastas,x.paiId)) c.unshift(x); return c; };
// Pasta padrão "Geral" criada pelo servidor para guardar arquivos enviados na raiz do subgrupo: é oculta,
// e o seu conteúdo aparece como documento solto no nível do subgrupo.
const ehGeral=p=>!!p && p.nome.trim().toLowerCase()==='geral';
const pastaCaminho=p=>{ const s=p && find(subs,p.subgrupoId); return [s && subPath(s),...cadeiaPastas(p).filter(x=>!ehGeral(x)).map(x=>x.nome)].filter(Boolean).join(' / '); };
const semAcento=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const caminhoSub=s=>{ const p=[]; for (let x=s; x; x=find(subs,x.paiId)) p.unshift(x.nome); return p.join(' / '); };
const rotuloSub=s=>{ const g=find(grupos,s.grupoId); return [g && groupPath(g),caminhoSub(s)].filter(Boolean).join(' / '); };
const applied={situacao:'false',fs:'',fg:'',fu:''}, filterDialog=$('modal-filtros');
const exibirArquivadas=()=>applied.situacao==='true';
// Perfis com permissão de arquivar (Super Administrador, Administrador e Gestor) enxergam também os itens arquivados na visão de ativos.
const incluirArquivados=()=>writer() && !exibirArquivadas();
function filters() {
  const s=$('fs').value, gs=grupos.filter(x=>!s || String(x.setorId)===s);
  options($('fg'),gs,'Todos os grupos',groupPath);
  const g=$('fg').value; options($('fu'),subs.filter(x=>g ? String(x.grupoId)===g : !s || find(gs,x.grupoId)),'Todos os subgrupos',subPath);
}
const gruposDe=fs=>grupos.filter(x=>String(x.setorId)===String(fs));
const subsDe=fg=>fg ? subs.filter(x=>String(x.grupoId)===String(fg)) : subs;
function criarCombo(id,campoId,listaId,cfg) {
  const valor=$(id), campo=$(campoId), lista=$(listaId);
  const c={valor,campo,lista,itens:[],rotulo:cfg.rotulo ?? (x=>x.nome),vazio:cfg.vazio ?? 'Nenhum item encontrado.',onChange:cfg.onChange,origem:cfg.origem};
  const abrir=v=>{ lista.hidden=!v; campo.setAttribute('aria-expanded',String(v)); };
  const fonte=()=>c.origem ? c.origem() : c.itens;
  const pintar=()=>{
    const termo=semAcento(campo.value.trim());
    const itens=fonte().filter(x=>!termo || semAcento(c.rotulo(x)).includes(termo));
    const vazio=node('li',c.vazio); vazio.className='combo-vazio';
    lista.replaceChildren(...(itens.length ? itens.slice(0,50).map(x=>{
      const li=node('li',''), b=node('button',c.rotulo(x));
      b.type='button'; b.setAttribute('role','option');
      b.addEventListener('mousedown',e=>e.preventDefault()); b.addEventListener('click',()=>escolher(x));
      li.append(b); return li;
    }) : [vazio]));
    abrir(true);
  };
  const escolher=x=>{ valor.value=x.id; campo.value=c.rotulo(x); abrir(false); c.onChange?.(x); };
  c.pintar=pintar; c.fechar=()=>abrir(false);
  c.item=()=>fonte().find(i=>String(i.id)===String(valor.value));
  c.definir=x=>{ valor.value=x?String(x.id):''; campo.value=x?c.rotulo(x):''; abrir(false); };
  c.trocar=(itens,rotulo)=>{ c.itens=itens; if (rotulo) c.rotulo=rotulo; c.definir(null); };
  c.ativo=v=>{ campo.disabled=!v; if (!v) { c.itens=[]; c.definir(null); } };
  c.travar=v=>{ campo.disabled=!!v; };
  campo.addEventListener('input',()=>{ valor.value=''; pintar(); });
  campo.addEventListener('click',()=>{ if (lista.hidden) pintar(); });
  campo.addEventListener('keydown',e=>{ if (e.key==='Escape') abrir(false); });
  const label=campo.closest('label');
  label.addEventListener('focusout',e=>{ if (label.contains(e.relatedTarget)) return; const x=c.item(); campo.value=x?c.rotulo(x):''; abrir(false); });
  return c;
}
const comboP=criarCombo('pastaId','pasta-busca','pasta-opcoes',{vazio:'Nenhuma pasta neste subgrupo'});
const comboU=criarCombo('subgrupoId','filtro-subgrupo','opcoes-subgrupo',{
  rotulo:rotuloSub, vazio:'Nenhum subgrupo encontrado.', origem:()=>$('eg').value ? subsDe($('eg').value) : [],
  onChange:s=>{
    const g=find(grupos,s.grupoId), st=g && find(setores,g.setorId);
    if (g) { comboS.definir(st); comboG.trocar(st?gruposDe(st.id):[]); comboG.ativo(true); comboG.definir(g); }
    comboP.trocar(pastas.filter(p=>String(p.subgrupoId)===String(s.id) && !ehGeral(p)),pastaCaminho); comboP.ativo(true);
  }
});
const comboG=criarCombo('eg','eg-busca','eg-opcoes',{
  rotulo:groupPath,
  onChange:g=>{ comboU.trocar(subsDe(g.id)); comboU.ativo(true); comboP.ativo(false); }
});
const comboS=criarCombo('es','es-busca','es-opcoes',{
  onChange:st=>{ comboG.trocar(gruposDe(st.id)); comboG.ativo(true); comboU.ativo(false); comboP.ativo(false); }
});
comboG.ativo(false); comboU.ativo(false); comboP.ativo(false);
async function hierarchy() {
  const antes={setores:new Set(setores.map(x=>x.id)),grupos:new Set(grupos.map(x=>x.id)),subgrupos:new Set(subs.map(x=>x.id))};
  [setores,grupos,subs]=await Promise.all(['setores','grupos','subgrupos'].map(p=>api(p)));
  pastas=await api('pastas').catch(()=>pastas);
  options($('fs'),setores,'Todos os setores'); filters();
  construirSetores();
  for (const s of setores) if (!antes.setores.has(s.id)) expandirCaminho('s:'+s.id);
  for (const g of grupos) if (!antes.grupos.has(g.id)) expandirCaminho('g:'+g.id);
  for (const s of subs) if (!antes.subgrupos.has(s.id)) expandirCaminho('u:'+s.id);
}
function action(text,fn) { const b=node('button',text); b.type='button'; listen(b,'click',fn); return b; }
const actionPaths={
  Baixar:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  Renomear:'m4 16-1 5 5-1L21 7l-4-4Zm10-10 4 4',
  Editar:'m4 16-1 5 5-1L21 7l-4-4Zm10-10 4 4',
  Arquivar:'M3 4h18v5H3zM5 9v12h14V9m-10 4h6',
  Restaurar:'M4 4v6h6M4 10a8 8 0 1 1 0 6',
  Trancar:'M8 10V7a4 4 0 0 1 8 0v3M5 10h14a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1Zm7 3v3',
  Destrancar:'M8 10V7a4 4 0 0 1 7-1.7M5 10h14a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1Zm7 3v3',
  Excluir:'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  'Excluir permanentemente':'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  'Informações':'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 8h.01M12 11.5v5.5',
  'Tela cheia':'M8 3H5a2 2 0 0 0-2 2v3m0 8v3a2 2 0 0 0 2 2h3m8-18h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3'
};
function documentAction(control) {
  const ns='http://www.w3.org/2000/svg', icon=document.createElementNS(ns,'svg'), path=document.createElementNS(ns,'path');
  icon.setAttribute('viewBox','0 0 24 24'); icon.setAttribute('aria-hidden','true'); icon.setAttribute('focusable','false');
  const label=control.textContent;
  path.setAttribute('d',actionPaths[label]); icon.append(path);
  control.replaceChildren(icon,node('span',label));
  control.setAttribute('aria-label',label); control.setAttribute('title',label);
  control.classList.add('acao-documento'); return control;
}
function acaoIcone(label,fn) {
  const b=node('button',''), icon=document.createElementNS(svgNS,'svg'), path=document.createElementNS(svgNS,'path');
  b.type='button';
  icon.setAttribute('viewBox','0 0 24 24'); icon.setAttribute('aria-hidden','true'); icon.setAttribute('focusable','false');
  path.setAttribute('d',actionPaths[label]); icon.append(path);
  b.append(icon); b.setAttribute('aria-label',label); b.setAttribute('title',label);
  listen(b,'click',fn); return b;
}
const pathFor=d=>'documentos/'+encodeURIComponent(d.id);
function downloadLink(d) {
  const link=node('a','Baixar'); link.href='/api/'+pathFor(d)+'/download'; link.download=''; return link;
}
function pastaDownloadLink(p) {
  const link=node('a','Baixar'); link.href='/api/pastas/'+encodeURIComponent(p.id)+'/download'; link.download=''; return link;
}
function fecharMenusAcoes() {
  for (const li of document.querySelectorAll('#lista li.acoes-abertas, #lista-subgrupo li.acoes-abertas, #lista-recentes li.acoes-abertas')) {
    li.classList.remove('acoes-abertas');
    const menu=li.querySelector('.menu-acao');
    if (menu) { menu.setAttribute('aria-expanded','false'); menu.setAttribute('aria-label','Abrir ações'); }
  }
}
document.addEventListener('click',fecharMenusAcoes);
document.addEventListener('keydown',e => { if (e.key==='Escape') fecharMenusAcoes(); });
// O menu de ações abre para baixo; quando não couber acima do rodapé (barra de navegação fixa em telas estreitas) ele sobe e é rolado para a área visível.
function ajustarMenuAcoes(acoes) {
  acoes.classList.remove('acima');
  const barra=document.querySelector('.barra-acoes');
  const limite=barra && getComputedStyle(barra).position==='fixed' ? barra.getBoundingClientRect().top : innerHeight;
  if (acoes.getBoundingClientRect().bottom > limite) acoes.classList.add('acima');
  acoes.scrollIntoView({block:'nearest'});
}
function menuAcoes(row,acoes) {
  const menu=node('button'); menu.type='button'; menu.className='menu-acao';
  menu.setAttribute('aria-label','Abrir ações'); menu.setAttribute('aria-expanded','false');
  menu.append(svgIcone(iconeSetaBaixo));
  menu.addEventListener('click',e => {
    e.stopPropagation();
    const abrir=!row.classList.contains('acoes-abertas');
    fecharMenusAcoes();
    row.classList.toggle('acoes-abertas',abrir);
    menu.setAttribute('aria-expanded',String(abrir));
    menu.setAttribute('aria-label',abrir?'Fechar ações':'Abrir ações');
    if (abrir) ajustarMenuAcoes(acoes);
  });
  return menu;
}
let previewRequest, previewUrl, previewId, adminTab;
const stateKey='gp:navegacao';
window.addEventListener('pagehide',()=>{
  if (me?.id == null || !view) return;
  try { sessionStorage.setItem(stateKey,JSON.stringify({user:me.id,view,adminTab,aberta,
    documento:view==='detalhe'?previewId:editing?.id,q,qf,applied,no:view==='subgrupo'?paginaNo:null})); } catch {}
});
function takeState() {
  try {
    const raw=sessionStorage.getItem(stateKey); sessionStorage.removeItem(stateKey);
    const s=JSON.parse(raw);
    if (me.id!=null && s?.user===me.id && (allowed(s.view)||s.view==='detalhe')) return s;
  } catch {}
}
function closePreview() {
  previewRequest?.abort(); previewRequest=null;
  fecharModalPrevia();
  $('detalhe').hidden=true; $('previa').replaceChildren();
  if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl=null; }
}
// Tela cheia da pré-visualização: move para o modal o conteúdo já carregado e o devolve ao fechar.
const modalPrevia=$('modal-previa'), modalPreviaCorpo=$('modal-previa-corpo'), previaCaixa=$('previa');
function abrirModalPrevia() {
  if (!previaCaixa.children.length) return;
  modalPreviaCorpo.append(...previaCaixa.childNodes);
  if (!modalPrevia.open) modalPrevia.showModal();
}
function fecharModalPrevia() { if (modalPrevia.open) modalPrevia.close(); }
modalPrevia.addEventListener('close',()=>previaCaixa.append(...modalPreviaCorpo.childNodes));
$('fechar-previa').addEventListener('click',fecharModalPrevia);
modalPrevia.addEventListener('click',e=>{ if (e.target===modalPrevia) fecharModalPrevia(); });
function botaoTelaCheia() {
  const b=acaoIcone('Tela cheia',abrirModalPrevia);
  b.classList.add('acao-documento'); return b;
}
const iconePastaNivel='M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z';
const iconeGrupoNivel='m12 3 9 5-9 5-9-5z m-9 10 9 5 9-5';
const iconeSetaEsq='M15 6l-6 6 6 6';
const irBiblioteca=()=>{ aberta=null; return navigate('biblioteca'); };
function pintarVoltar(botao,fn) {
  botao.replaceChildren(svgIcone(iconeSetaEsq),node('span','Voltar'));
  botao.onclick=fn;
}
function renderCartoes(box,itens) {
  box.replaceChildren(...itens.map(({nome,descricao,icone,go})=>{
    const b=node('button',''), marca=node('span','');
    b.type='button'; marca.className='icone-cartao'; marca.setAttribute('aria-hidden','true');
    marca.append(svgIcone(icone));
    b.append(marca,node('strong',nome),node('small',descricao ?? ''));
    b.addEventListener('click',go);
    return b;
  }));
  box.hidden=!itens.length;
}
const iconeDocumento='M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5zM14 3v5h5';
function previaEstado(titulo,texto,acao) {
  const bloco=node('div',''), marca=node('span',''), cabeca=node('p',titulo);
  bloco.className='previa-estado'; marca.className='previa-estado-icone'; cabeca.className='previa-estado-titulo';
  marca.setAttribute('aria-hidden','true'); marca.append(svgIcone(iconeDocumento,'previa-estado-svg'));
  bloco.append(marca,cabeca);
  if (texto) { const t=node('p',texto); t.className='previa-estado-texto'; bloco.append(t); }
  if (acao) bloco.append(acao);
  return bloco;
}
function renderDetalhe(d) {
  $('titulo-detalhe').textContent=d.titulo;
  const pasta=d.pastaId!=null?find(pastas,d.pastaId):null, sub=d.subgrupoId!=null?find(subs,d.subgrupoId):null, g=sub && find(grupos,sub.grupoId);
  // Documento guardado na pasta padrão "Geral" (enviado sem pasta) não é um nível de navegação:
  // o retorno e o caminho apontam para o subgrupo, e não para a pasta oculta.
  const pastaVisivel=pasta && !ehGeral(pasta) ? pasta : null;
  pintarVoltar($('voltar-detalhe'),()=> pastaVisivel ? irParaPasta(pastaVisivel.id) : (sub && g) ? abrirPaginaNo(g.setorId,g.id,sub.id) : irBiblioteca());
  const caminho=pastaVisivel?pastaCaminho(pastaVisivel):(sub?rotuloSub(sub):''), itens=[];
  if (caminho) { const p=node('span',caminho); p.className='detalhe-caminho'; itens.push(p); }
  if (d.temArquivo===false) { const s=node('span','Sem arquivo'); s.className='selo sem-arquivo'; itens.push(s); }
  $('detalhe-meta').replaceChildren(...itens);
  $('detalhe-acoes').replaceChildren();
}
async function openPreview(d) {
  closePreview(); previewId=d.id; view='detalhe'; notice('');
  showOnly('detalhe'); $('detalhe').hidden=false;
  const sItem=find(subs,d.subgrupoId);
  if (sItem) expandirCaminho('u:'+sItem.id);
  marcarSetorAtivo();
  renderDetalhe(d); breadcrumb();
  d.dataUltimoAcesso=new Date().toISOString();
  api('documentos/'+d.id+'/acesso','POST').catch(()=>{});
  renderRecentes();
  const box=$('previa'), link=downloadLink(d), request=previewRequest=new AbortController();
  const avisoBaixar=(titulo,texto)=>{ $('detalhe-acoes').replaceChildren(); return previaEstado(titulo,texto,d.temArquivo===false?null:documentAction(downloadLink(d))); };
  const cabecalhoBaixar=()=>$('detalhe-acoes').replaceChildren(...(d.temArquivo===false?[]:[documentAction(downloadLink(d)),botaoTelaCheia()]));
  box.replaceChildren(previaEstado('Carregando prévia…','Aguarde enquanto o arquivo é preparado.'));
  try {
    const r=await fetch(link.href,{credentials:'same-origin',signal:request.signal,redirect:'error'});
    if (request.signal.aborted) return;
    if (r.status===204) {
      box.replaceChildren(previaEstado('Pasta vazia','Não há arquivo associado a este item.'));
      return;
    }
    if (r.status!==200) throw uiError(`Não foi possível carregar o arquivo (HTTP ${r.status}).`);
    const type=r.headers.get('X-Preview-Type');
    if (type==='application/pdf') {
      request.abort();
      if (navigator.pdfViewerEnabled===false) {
        box.replaceChildren(avisoBaixar('Prévia de PDF indisponível','Seu navegador não exibe PDFs incorporados. Use o botão Baixar para abrir o arquivo.'));
        return;
      }
      const frame=document.createElement('iframe'); frame.title='Prévia PDF: '+d.titulo;
      frame.setAttribute('sandbox','');
      frame.src='/api/'+pathFor(d)+'/pdf'; frame.referrerPolicy='no-referrer';
      box.replaceChildren(frame);
      cabecalhoBaixar();
    } else if (type==='text/plain') {
      const text=await r.text(); if (!request.signal.aborted) { box.replaceChildren(node('pre',text)); cabecalhoBaixar(); }
    } else if (type==='image/png' || type==='image/jpeg') {
      const data=await r.arrayBuffer(); if (request.signal.aborted) return;
      const bytes=new Uint8Array(data), signature=type==='image/png'?[137,80,78,71,13,10,26,10]:[255,216,255];
      if (!signature.every((v,i)=>bytes[i]===v)) throw Error();
      const img=document.createElement('img'); img.alt=d.titulo;
      img.src=previewUrl=URL.createObjectURL(new Blob([data],{type})); await img.decode();
      if (!request.signal.aborted) { box.replaceChildren(img); cabecalhoBaixar(); }
    } else if (type==='none') {
      box.replaceChildren(avisoBaixar('Prévia indisponível para este formato','Baixe o arquivo para visualizá-lo no aplicativo adequado.'));
      request.abort();
    } else throw Error();
  } catch (err) {
    if (!request.signal.aborted) box.replaceChildren(avisoBaixar('Não foi possível carregar a prévia',messages.get(err)??'Tente novamente ou baixe o arquivo.'));
  }
}
function capaSvg(icone,classe) {
  const svg=document.createElementNS(svgNS,'svg'), desenho=document.createElementNS(svgNS,'use');
  svg.setAttribute('class',classe); svg.setAttribute('viewBox','0 0 64 56'); svg.setAttribute('aria-hidden','true'); svg.setAttribute('focusable','false');
  desenho.setAttribute('href',icone);
  svg.append(desenho);
  return svg;
}
function pastaCapa() { return capaSvg('#icone-pasta','pasta-capa'); }
function arquivoCapa() { return capaSvg('#icone-arquivo','arquivo-capa'); }
function pastaEstado() {
  const p=find(pastas,aberta), cabecalho=$('cabecalho-pasta');
  $('biblioteca').classList.toggle('pasta',!!p);
  cabecalho.hidden=!p;
  $('acoes-pasta').hidden=!(writer() && p);
  marcarMenuAtivo();
  if (!p) return;
  const pai=p.paiId!=null?find(pastas,p.paiId):null, s=find(subs,p.subgrupoId), g=s && find(grupos,s.grupoId);
  pintarVoltar($('voltar-pasta'),()=> pai ? openFolder(pai.id) : (s && g) ? abrirPaginaNo(g.setorId,g.id,s.id) : irBiblioteca());
  $('titulo-pasta').textContent=p.nome;
  $('caminho-pasta').textContent=pastaCaminho(p);
}
function openFolder(id) {
  aberta=id; api('pastas/'+id+'/acesso','POST').catch(()=>{}); render();
}
const irParaPasta=id=>{ aberta=id; api('pastas/'+id+'/acesso','POST').catch(()=>{}); return navigate('biblioteca'); };
function render() {
  pastaEstado();
  marcarSetorAtivo();
  if (view==='biblioteca') breadcrumb();
  const list=$('lista'); list.replaceChildren();
  const matches=id=>{ const s=find(subs,id), g=s && find(grupos,s.grupoId); return [['fs',g?.setorId],['fg',s?.grupoId],['fu',id]].every(([k,v])=>!applied[k] || applied[k]===String(v)); };
  const query=q.trim();
  if (aberta && !query) {
    for (const p of pastas.filter(p=>String(p.paiId)===String(aberta) && (incluirArquivados() || !!p.arquivado===exibirArquivadas())).sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'))) list.append(cartaoPasta(p));
  } else if (!aberta && !query) for (const p of [...pastas].filter(p=>p.paiId==null && !ehGeral(p) && (incluirArquivados() || !!p.arquivado===exibirArquivadas()) && matches(p.subgrupoId)).sort((a,b)=>b.id-a.id).slice(0,8)) list.append(cartaoPasta(p));
  for (const d of docs) {
    if (!matches(d.subgrupoId)) continue;
    // Documentos na pasta padrão "Geral" aparecem como soltos, no mesmo nível dos que não têm pasta.
    const naRaiz=d.pastaId==null || ehGeral(find(pastas,d.pastaId));
    if (aberta ? String(d.pastaId)!==String(aberta) : (!query && !naRaiz)) continue;
    if (query && !d.titulo.toLowerCase().includes(query.toLowerCase())) continue;
    list.append(cartaoDocumento(d));
  }
  if (aberta && !query && !list.children.length) { const linha=node('li','Pasta vazia.'); linha.className='pasta-vazia'; list.append(linha); }
  if (!list.children.length) { const vazio=node('li',(!aberta && !query)?'Nenhuma pasta encontrada.':'Nenhum documento encontrado.'); vazio.className='lista-vazio'; list.append(vazio); }
  $('banner-pastas').hidden=aberta!=null || !!query;
  renderRecentes();
}
function cartaoPasta(p,onOpen) {
  const row=node('li',''), title=node('div'), total=p.totalDocumentos??0, subpastas=p.totalPastas??0;
  title.className='item-texto';
  const caminho=pastaCaminho(p)||'Subgrupo não disponível';
  const open=action('',onOpen ?? (()=>openFolder(p.id))); open.className='abrir-pasta'; open.setAttribute('aria-label',`Abrir pasta: ${p.nome}`);
  const resumo=[total?`${total} documento${total===1?'':'s'}`:null,subpastas?`${subpastas} subpasta${subpastas===1?'':'s'}`:null].filter(Boolean).join(' · ')||'Pasta vazia';
  const contagem=node('span',resumo); contagem.className='item-contagem';
  title.append(node('strong',p.nome),node('small',caminho),contagem,open);
  const acoes=node('div'); acoes.className='item-acoes'; acoes.append(pastaDownloadLink(p));
  if (writer()) {
    acoes.append(action('Renomear',()=>{ if(!writer()) return; abrirRenomear({titulo:'Renomear pasta',rotulo:'Nome da pasta',valor:p.nome,maxlength:160,rota:'pastas/'+encodeURIComponent(p.id)+'/nome'}); }));
    const verb=p.arquivado?'Restaurar':'Arquivar';
    acoes.append(action(verb,async()=>{
      if (!writer() || !confirm(`${verb} a pasta “${p.nome}” e todo o seu conteúdo?`)) return;
      await api('pastas/'+encodeURIComponent(p.id)+'/'+verb.toLowerCase(),'POST');
      location.reload();
    }));
    const trancar=p.trancado?'Destrancar':'Trancar';
    acoes.append(action(trancar,async()=>{
      if (!writer() || !confirm(`${trancar} a pasta “${p.nome}” e todo o seu conteúdo?`)) return;
      await api('pastas/'+encodeURIComponent(p.id)+'/'+trancar.toLowerCase(),'POST');
      location.reload();
    }));
  }
  acoes.append(action('Informações',()=>abrirInformacoes('pasta',p)));
  if (writer()) acoes.append(action('Excluir',async()=>{
    if (!writer()) return;
    const n=documentosDaPasta(p.id);
    const aviso=n?`\n\nA pasta contém ${n} documento(s) (incluindo subpastas), que também serão movidos para a Lixeira.`:'';
    if (!confirm(`Mover a pasta “${p.nome}” para a Lixeira?${aviso}\n\nO item poderá ser restaurado depois.`)) return;
    await api('pastas/'+encodeURIComponent(p.id),'DELETE');
    if (String(aberta)===String(p.id)) aberta=null;
    location.reload();
  }));
  for (const control of acoes.querySelectorAll('a,button')) documentAction(control);
  const marcas=marcasItem(p);
  row.append(menuAcoes(row,acoes),pastaCapa(),title,acoes,...(marcas?[marcas]:[]));
  return row;
}
function cartaoDocumento(d) {
  const sub=find(subs,d.subgrupoId), row=node('li',''), title=node('div'), open=action('',()=>openPreview(d));
  title.className='item-texto'; open.className='abrir-previa';
  const caminho=sub ? subPath(sub) : 'Subgrupo não disponível';
  open.setAttribute('aria-label',`Abrir prévia: ${d.titulo}`);
  title.append(node('strong',d.titulo),node('small',d.temArquivo===false?`${caminho} · Sem arquivo`:caminho),open);
  const acoes=node('div'); acoes.className='item-acoes'; acoes.append(downloadLink(d));
  if (writer()) {
    acoes.append(action('Renomear',()=>{ if(!writer()) return; abrirRenomear({titulo:'Renomear documento',rotulo:'Título do documento',valor:d.titulo,maxlength:240,rota:pathFor(d)+'/nome'}); }));
    const verb=d.arquivado?'Restaurar':'Arquivar'; acoes.append(action(verb,async()=>{
      if (!writer() || !confirm(`${verb} o documento “${d.titulo}”?`)) return;
      await api(pathFor(d)+'/'+verb.toLowerCase(),'POST'); location.reload();
    }));
    const trancar=d.trancado?'Destrancar':'Trancar'; acoes.append(action(trancar,async()=>{
      if (!writer() || !confirm(`${trancar} o documento “${d.titulo}”?`)) return;
      await api(pathFor(d)+'/'+trancar.toLowerCase(),'POST'); location.reload();
    }));
  }
  acoes.append(action('Informações',()=>abrirInformacoes('documento',d)));
  if (writer()) acoes.append(action('Excluir',async()=>{
    if (!writer()) return;
    if (!confirm(`Mover o documento “${d.titulo}” para a Lixeira?\n\nO item poderá ser restaurado depois.`)) return;
    await api(pathFor(d),'DELETE');
    location.reload();
  }));
  for (const control of acoes.querySelectorAll('a,button')) documentAction(control);
  const marcas=marcasItem(d);
  row.append(menuAcoes(row,acoes),arquivoCapa(),title,acoes,...(marcas?[marcas]:[]));
  return row;
}
const iconePastaTraco='M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', iconeSetaBaixo='m6 9 6 6 6-6', iconeSetaDiagonal='M7 7h10v10M7 17 17 7';
const iconeOlhoRiscado='M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49M14.084 14.158a3 3 0 0 1-4.242-4.242M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143m2 2 20 20';
// Marca no canto superior esquerdo do cartão: cadeado (trancado) ou olho riscado (oculto). As duas funcionalidades são mutuamente exclusivas, então cada item exibe no máximo uma marca.
const marcaItem=(classe,rotulo,desenho)=>{const s=node('span','');s.className='marca-item '+classe;s.title=rotulo;s.setAttribute('aria-label',rotulo);s.append(svgIcone(desenho));return s;};
const marcaArquivado=()=>marcaItem('marca-arquivado','Arquivado',iconeOlhoRiscado);
const marcaTrancado=()=>marcaItem('marca-trancado','Trancado',actionPaths.Trancar);
const marcasItem=item=>{const marca=item.trancado?marcaTrancado():item.arquivado?marcaArquivado():null;if(!marca)return null;const c=node('div','');c.className='marcas-item';c.append(marca);return c;};
let nosArvore=new Map(), expandidos=new Set(), arvoreIniciada=false;
function svgIcone(d,classe) {
  const svg=document.createElementNS(svgNS,'svg'), path=document.createElementNS(svgNS,'path');
  svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true'); svg.setAttribute('focusable','false');
  if (classe) svg.setAttribute('class',classe);
  path.setAttribute('d',d); svg.append(path); return svg;
}
// Paginação padrão da aplicação, reaproveitada pela Lixeira e pela Auditoria: mesma aparência e
// navegação em qualquer lista paginada. Só aparece quando a lista atinge uma página cheia (15 linhas).
function criarPaginacao({pagina,total,aoIr}) {
  const porPagina=15;
  if (!Number.isFinite(total) || total < porPagina) return null;
  const paginas=Math.max(1,Math.ceil(total/porPagina));
  const barra=node('nav','');
  barra.className='paginacao';
  barra.setAttribute('aria-label','Paginação');
  const nav=(rotulo,destino,anterior)=>{
    const b=node('button',''); b.type='button'; b.className='paginacao-nav';
    b.setAttribute('aria-label',anterior?'Página anterior':'Próxima página');
    const texto=node('span',rotulo); texto.className='paginacao-rotulo';
    b.append(...(anterior?[svgIcone('m15 18-6-6 6-6'),texto]:[texto,svgIcone('m9 18 6-6-6-6')]));
    b.disabled=destino<1||destino>paginas;
    if (!b.disabled) b.addEventListener('click',()=>aoIr(destino));
    return b;
  };
  barra.append(nav('Anterior',pagina-1,true));
  const numeros=[...new Set([1,2,pagina-1,pagina,pagina+1,paginas-1,paginas])].filter(n=>n>=1&&n<=paginas).sort((a,b)=>a-b);
  numeros.forEach((n,i)=>{
    if (i && n-numeros[i-1]>1) { const reticencias=node('span','…'); reticencias.className='paginacao-reticencias'; barra.append(reticencias); }
    const marcador=node('button',n); marcador.type='button'; marcador.className='paginacao-num';
    if (n===pagina) { marcador.disabled=true; marcador.setAttribute('aria-current','page'); }
    else marcador.addEventListener('click',()=>aoIr(n));
    barra.append(marcador);
  });
  barra.append(nav('Próxima',pagina+1,false));
  return barra;
}
window.criarPaginacao=criarPaginacao;
function noArvore(chave,texto,comFilhos) {
  const li=node('li',''), linha=node('div',''), alvo=node('button',''), rotulo=node('span',texto);
  li.className='arvore-no'; linha.className='arvore-item'; alvo.type='button'; alvo.className='arvore-alvo'; rotulo.className='arvore-rotulo';
  alvo.append(svgIcone(iconePastaTraco,'arvore-icone'),rotulo); linha.append(alvo); li.append(linha);
  const dado={li,linha,alvo,lista:null,seta:null}; nosArvore.set(chave,dado);
  if (comFilhos) {
    const lista=node('ul',''), seta=node('button','');
    lista.className='arvore-filhos'; seta.type='button'; seta.className='arvore-seta'; seta.append(svgIcone(iconeSetaBaixo));
    const abrir=v=>{ lista.hidden=!v; seta.setAttribute('aria-expanded',String(v)); seta.setAttribute('aria-label',`${v?'Recolher':'Expandir'} ${texto}`); v?expandidos.add(chave):expandidos.delete(chave); };
    seta.addEventListener('click',()=>alternar(chave));
    linha.append(seta); li.append(lista); dado.lista=lista; dado.seta=seta; dado.abrir=abrir;
    // No primeiro carregamento a árvore abre só até os grupos: o setor abre, o grupo fica
    // recolhido e o subgrupo só aparece quando o usuário expande o grupo.
    if (!arvoreIniciada && chave.startsWith('s:')) expandidos.add(chave);
    abrir(expandidos.has(chave));
  }
  return dado;
}
function construirSetores() {
  nosArvore=new Map();
  const itens=[];
  const todos=noArvore('todos','Todos os setores',false);
  todos.alvo.addEventListener('click',()=>aplicarSetor(null,null,null));
  itens.push(todos.li);
  for (const setor of setores) {
    const gs=grupos.filter(g=>String(g.setorId)===String(setor.id));
    const noS=noArvore('s:'+setor.id,setor.nome,gs.length>0);
    if (gs.length) noS.alvo.addEventListener('click',()=>alternar('s:'+setor.id));
    botaoAbrir(noS,setor.nome,()=>abrirPaginaNo(setor.id,null,null));
    for (const g of gs) {
      const ss=subs.filter(s=>String(s.grupoId)===String(g.id));
      const noG=noArvore('g:'+g.id,g.nome,ss.length>0);
      if (ss.length) noG.alvo.addEventListener('click',()=>alternar('g:'+g.id));
      botaoAbrir(noG,g.nome,()=>abrirPaginaNo(setor.id,g.id,null));
      for (const s of ss) {
        const noU=noArvore('u:'+s.id,s.nome,false);
        botaoAbrir(noU,s.nome,()=>abrirPaginaNo(setor.id,g.id,s.id));
        noG.lista.append(noU.li);
      }
      noS.lista.append(noG.li);
    }
    itens.push(noS.li);
  }
  $('arvore-setores').replaceChildren(...itens);
  arvoreIniciada=true;
  marcarSetorAtivo();
}
function marcarSetorAtivo() {
  for (const n of nosArvore.values()) { n.alvo.classList.remove('ativo'); n.alvo.removeAttribute('aria-current'); }
  const item=view==='detalhe' ? find(docs,previewId) : view==='biblioteca' ? find(pastas,aberta) : null;
  const sItem=item && find(subs,item.subgrupoId);
  const escopo=view==='subgrupo' && paginaNo ? paginaNo : applied;
  const chave=sItem ? 'u:'+sItem.id : !escopo.fs && !escopo.fg && !escopo.fu ? 'todos' : escopo.fu ? 'u:'+escopo.fu : escopo.fg ? 'g:'+escopo.fg : 's:'+escopo.fs;
  const n=nosArvore.get(chave);
  if (n) { n.alvo.classList.add('ativo'); n.alvo.setAttribute('aria-current','true'); }
}
function expandir(chave) {
  const n=nosArvore.get(chave);
  if (!n?.lista || !n.lista.hidden) return;
  n.lista.hidden=false; n.seta.setAttribute('aria-expanded','true'); n.seta.setAttribute('aria-label',`Recolher ${n.alvo.querySelector('.arvore-rotulo').textContent}`); expandidos.add(chave);
}
function expandirCaminho(chave) {
  const [tipo,id]=chave.split(':');
  if (tipo==='g') { const g=find(grupos,id); if (g) expandir('s:'+g.setorId); }
  else if (tipo==='u') {
    const s=find(subs,id);
    if (s) { const g=find(grupos,s.grupoId); if (g) { expandir('s:'+g.setorId); expandir('g:'+g.id); } }
  }
  expandir(chave);
}
function chavesFilhas(chave) {
  const [tipo,id]=chave.split(':');
  if (tipo==='s') return grupos.filter(g=>String(g.setorId)===id).map(g=>'g:'+g.id);
  if (tipo==='g') return subs.filter(s=>String(s.grupoId)===id).map(s=>'u:'+s.id);
  return [];
}
function alternar(chave) {
  const n=nosArvore.get(chave);
  if (!n?.abrir) return;
  if (n.lista.hidden) { n.abrir(true); return; }
  const fechar=c=>{ const m=nosArvore.get(c); if (m?.abrir) m.abrir(false); for (const f of chavesFilhas(c)) fechar(f); };
  fechar(chave);
}
function botaoAbrir(dado,rotulo,fn) {
  const b=node('button',''); b.type='button'; b.className='arvore-abrir'; b.setAttribute('aria-label',`Abrir ${rotulo}`);
  b.append(svgIcone(iconeSetaDiagonal)); b.addEventListener('click',fn); dado.seta ? dado.linha.insertBefore(b,dado.seta) : dado.linha.append(b);
}
function aplicarSetor(fs,fg,fu) {
  applied.fs=fs==null?'':String(fs); applied.fg=fg==null?'':String(fg); applied.fu=fu==null?'':String(fu);
  aberta=null;
  $('fs').value=applied.fs; filters();
  $('fg').value=applied.fg; filters();
  $('fu').value=applied.fu;
  if (applied.fs) expandir('s:'+applied.fs);
  if (applied.fg) expandir('g:'+applied.fg);
  if (view==='biblioteca') render(); else navigate('biblioteca');
}
function abrirPaginaNo(fs,fg,fu) {
  paginaNo={fs:fs==null?'':String(fs),fg:fg==null?'':String(fg),fu:fu==null?'':String(fu)};
  return navigate('subgrupo');
}
const matchPaginaNo=id=>{ const s=find(subs,id), g=s && find(grupos,s.grupoId); return [['fs',g?.setorId],['fg',s?.grupoId],['fu',id]].every(([k,v])=>!paginaNo?.[k] || paginaNo[k]===String(v)); };
function paginaNoCtx() {
  const {fs,fg,fu}=paginaNo ?? {};
  const st=find(setores,fs);
  if (!fs || !st) return null;
  const s=fu?find(subs,fu):null, g=fg?find(grupos,fg):(s?find(grupos,s.grupoId):null);
  return {fs,fg,st,s,g};
}
function renderPaginaNoCapa() {
  const {fs,fg,st,s,g}=paginaNoCtx();
  expandir('s:'+st.id);
  if (g) expandir('g:'+g.id);
  marcarSetorAtivo();
  $('titulo-subgrupo').textContent=(s??g??st).nome;
  $('caminho-subgrupo').textContent=s?rotuloSub(s):g?groupPath(g):'Setor';
  $('acoes-subgrupo').hidden=!(writer() && s);
  pintarVoltar($('voltar-subgrupo'),()=> s ? abrirPaginaNo(fs,fg,null) : g ? abrirPaginaNo(fs,null,null) : aplicarSetor(null,null,null));
  const itens=[];
  if (!g) for (const x of gruposDe(st.id)) itens.push({nome:x.nome,descricao:st.nome,icone:iconeGrupoNivel,go:()=>abrirPaginaNo(st.id,x.id,null)});
  else if (!s) for (const x of subs.filter(u=>String(u.grupoId)===String(g.id))) itens.push({nome:x.nome,descricao:groupPath(g),icone:iconePastaNivel,go:()=>abrirPaginaNo(st.id,g.id,x.id)});
  renderCartoes($('nivel-subgrupo'),itens);
  // Aviso do nivel vazio: no setor sem grupos ou no grupo sem subgrupos. Some sozinho quando o nivel ganha conteudo.
  const vazioNivel=$('nivel-subgrupo-vazio');
  vazioNivel.hidden=!!s || itens.length>0;
  vazioNivel.textContent=vazioNivel.hidden ? '' : g ? 'Nenhum subgrupo criado para este grupo.' : 'Nenhum grupo criado para este setor.';
}
function renderPaginaNo() {
  const ctx=paginaNoCtx();
  if (!ctx) return void navigate('biblioteca');
  renderPaginaNoCapa();
  const lista=$('lista-subgrupo'); lista.replaceChildren();
  if (!ctx.s) return;
  // Nível de conteúdo: pastas e documentos deste subgrupo. A pasta padrão "Geral" é oculta e os seus
  // documentos aparecem soltos na raiz do subgrupo.
  for (const p of pastas.filter(p=>p.paiId==null && !ehGeral(p) && matchPaginaNo(p.subgrupoId)).sort((a,b)=>b.id-a.id)) lista.append(cartaoPasta(p,()=>irParaPasta(p.id)));
  for (const d of docs) { if (!matchPaginaNo(d.subgrupoId)) continue; if (d.pastaId!=null && !ehGeral(find(pastas,d.pastaId))) continue; lista.append(cartaoDocumento(d)); }
  if (!lista.children.length) { const vazio=node('li','Nenhuma pasta ou documento disponível.'); vazio.className='lista-vazio'; lista.append(vazio); }
}
function renderRecentes() {
  const caixa=$('recentes'), lista=$('lista-recentes');
  const itens=docs.filter(d=>d.dataUltimoAcesso).sort((a,b)=>new Date(b.dataUltimoAcesso)-new Date(a.dataUltimoAcesso)).slice(0,8);
  const mostrar=!aberta && !q.trim();
  caixa.hidden=!mostrar;
  const vazio=node('li','Nenhum documento encontrado.'); vazio.className='lista-vazio';
  lista.replaceChildren(...(itens.length?itens.map(cartaoDocumento):[vazio]));
}
async function search() {
  const seq=++serial, rows=await api('documentos?'+new URLSearchParams({q:q.trim(),arquivados:applied.situacao}));
  if (seq===serial) { docs=rows; render(); }
}
function documentosDaPasta(id) {
  return (find(pastas,id)?.totalDocumentos ?? 0) + pastas.filter(p=>String(p.paiId)===String(id)).reduce((n,p)=>n+documentosDaPasta(p.id),0);
}
function fillDeleteTargets() {
  const sel=$('alvo'); sel.replaceChildren(new Option('Selecione um item para excluir',''));
  for (const p of pastas) {
    if (ehGeral(p)) continue;
    const s=find(subs,p.subgrupoId), n=documentosDaPasta(p.id); sel.add(new Option(`Pasta: ${p.nome}${s?' — '+subPath(s):''}${n?` (${n} documento(s) — irão para a Lixeira)`:''}`,'pasta:'+p.id)); }
  for (const d of docs) { if (d.arquivado) continue; const s=find(subs,d.subgrupoId), p=find(pastas,d.pastaId), pastaVisivel=p&&!ehGeral(p)?p:null; sel.add(new Option(`Documento: ${d.titulo}${s?' — '+subPath(s):''}${pastaVisivel?' — Pasta: '+pastaVisivel.nome:''}`,'documento:'+d.id)); }
}
async function carregarLixeira(pagina=1) {
  const dados=await api('lixeira?pagina='+pagina);
  if (view!=='lixeira') return;
  if (!dados.registros.length && dados.total>0 && pagina>1) return carregarLixeira(pagina-1);
  lixeiraPagina=pagina;
  const itens=dados.registros, lista=$('lixeira-lista'), vazio=$('lixeira-vazio'), paginacao=$('lixeira-paginacao');
  lista.replaceChildren();
  paginacao.replaceChildren();
  vazio.hidden=itens.length>0;
  lista.hidden=!itens.length;
  if (!itens.length) return;
  const table=node('table',''), head=table.createTHead().insertRow();
  for (const titulo of ['Item','Caminho original','Data e hora','Usuário','Ações']) head.append(node('th',titulo));
  const body=table.createTBody();
  for (const item of itens) {
    const linha=body.insertRow();
    const nome=node('span',item.nome);
    if (item.tipo==='pasta' && item.itens>0) { const extra=node('small',` (${item.itens} ${item.itens===1?'item':'itens'})`); extra.className='lixeira-contagem'; nome.append(extra); }
    const data=new Date(item.excluidoEm);
    const acoes=node('div'); acoes.className='lixeira-acoes';
    const restaurar=acaoIcone('Restaurar',()=>restaurarItem(item));
    const apagar=acaoIcone('Excluir permanentemente',()=>excluirItem(item)); apagar.classList.add('acao-permanente');
    acoes.append(restaurar,apagar);
    for (const valor of [nome,item.caminho||'—',!Number.isNaN(data.getTime())?data.toLocaleString('pt-BR'):'—',item.usuario||'—',acoes]) {
      const td=linha.insertCell(); if (valor instanceof Node) td.append(valor); else td.textContent=valor;
    }
  }
  lista.append(table);
  const controles=criarPaginacao({pagina,total:dados.total,aoIr:p=>carregarLixeira(p)});
  if (controles) paginacao.append(controles);
}
async function atualizarIndicadorLixeira() {
  const indicador=$('lixeira-indicador');
  if (!indicador || !allowed('lixeira')) { if (indicador) indicador.hidden=true; return; }
  try {
    const dados=await api('lixeira');
    const total=dados.itensTotal??0;
    indicador.textContent=String(total);
    indicador.hidden=total===0;
  } catch { indicador.hidden=true; }
}
async function restaurarItem(item) {
  if (!writer()) return;
  if (!confirm(`Restaurar “${item.nome}” para o local de origem?`)) return;
  await api('lixeira/'+item.id+'/restaurar','POST');
  await carregarLixeira(lixeiraPagina); notice('Item restaurado.');
}
async function excluirItem(item) {
  if (!writer()) return;
  if (!confirm('Tem certeza de que deseja excluir permanentemente este item? Esta ação é irreversível e não será possível recuperar os dados excluídos.')) return;
  await api('lixeira/'+item.id,'DELETE');
  await carregarLixeira(lixeiraPagina); notice('Item excluído permanentemente.');
}
function breadcrumb(tab) {
  const path=[['Biblioteca',irBiblioteca]];
  const page=id=>{const s=$(id); path.push([s.querySelector('h2')?.textContent ?? s.getAttribute('aria-label') ?? id,()=>navigate(id)]);};
  if (view==='biblioteca' || view==='detalhe') {
    const folder=find(pastas,aberta);
    const item=view==='detalhe' ? find(docs,previewId) : folder;
    const s=item && find(subs,item.subgrupoId);
    if (s) {
      const g=find(grupos,s.grupoId), st=g && find(setores,g.setorId);
      if (st) path.push([st.nome,()=>abrirPaginaNo(st.id,null,null)]);
      if (g) path.push([g.nome,()=>abrirPaginaNo(st?.id ?? g.setorId,g.id,null)]);
      path.push([s.nome,()=>abrirPaginaNo(st?.id ?? g?.setorId,g?.id,s.id)]);
    }
    const atual=view==='detalhe' ? (item ? find(pastas,item.pastaId) : folder) : folder;
    for (const p of cadeiaPastas(atual).filter(p=>!ehGeral(p))) path.push([p.nome,()=>irParaPasta(p.id)]);
    if (view==='detalhe') path.push([$('titulo-detalhe').textContent]);
  } else if (view==='subgrupo') {
    const {fs,fg,fu}=paginaNo ?? {};
    if (fs) { const st=find(setores,fs); if (st) path.push([st.nome,()=>abrirPaginaNo(st.id,null,null)]); }
    if (fg) { const g=find(grupos,fg); if (g) path.push([g.nome,()=>abrirPaginaNo(fs || g.setorId,g.id,null)]); }
    if (fu) { const s=find(subs,fu); if (s) path.push([s.nome,()=>abrirPaginaNo(fs || find(grupos,s.grupoId)?.setorId,s.grupoId,s.id)]); }
  } else if (view==='perfil' || view==='configuracoes' || view==='arquivos' || view==='lixeira') {
    page('conta'); page(view);
  } else if (view==='criar' || view==='excluir') {
    page('conta'); page('arquivos'); page(view);
  } else if (paginasEnvio.includes(view)) {
    page(view);
  } else {
    page('conta');
    if (view==='admin') {
      path.push([$('admin').getAttribute('aria-label'),()=>navigate('admin')]);
      if (tab) path.push([tab]);
    }
  }
  $('trilha').parentElement.hidden=view==='biblioteca' && !find(pastas,aberta);
  $('trilha').replaceChildren(...path.map(([label,go],i)=>{
    const li=node('li','');
    if (i===path.length-1 || !go) { li.textContent=label; if (i===path.length-1) li.setAttribute('aria-current','page'); }
    else li.append(action(label,go));
    return li;
  }));
}
function marcarMenuAtivo() {
  for (const b of buttons) {
    const ativo=b.dataset.view==='biblioteca' ? view==='biblioteca' && aberta==null : b.dataset.view===view || (['perfil','configuracoes','arquivos','lixeira','criar','excluir','admin'].includes(view) && b.dataset.view==='conta');
    b.setAttribute('aria-current',ativo?'page':'false');
  }
}
function showOnly(v) {
  for (const id of secoes) $(id).hidden=id!==v;
  marcarMenuAtivo();
}
async function navigate(v,d=null,initialTab) {
  if (!allowed(v)) return;
  if (v!=='enviar') envioTravado=null;
  if (view==='admin') $('admin').replaceChildren();
  closePreview(); view=v; notice(''); $('senha').reset(); doc.reset(); editing=null; semAnexo=false; anexosFixados=false;
  if (v==='enviar') { $('editor').textContent=d?'Editar documento':'Enviar documento'; $('enviar').classList.toggle('editando',!!d); }
  if (v==='subgrupo' && paginaNoCtx()) { renderPaginaNoCapa(); $('lista-subgrupo').replaceChildren(); }
  if (v==='biblioteca') { pastaEstado(); $('lista').replaceChildren(); }
  showOnly(v); breadcrumb();
  await hierarchy();
  if (v==='biblioteca') { await search(); }
  if (v==='subgrupo') { docs=await api('documentos?'+new URLSearchParams({q:'',arquivados:applied.situacao})); if (view===v) renderPaginaNo(); }
  if (v==='criar') { options($('destino-pasta'),subs,'Selecione um subgrupo',subPath); }
  if (v==='excluir') { await search(); if (view===v) fillDeleteTargets(); }
  if (v==='lixeira') { await carregarLixeira(); }
  if (v==='conta') { await atualizarIndicadorLixeira(); }
  if (v==='enviar') {
    editing=d; file.required=!d; $('legenda').textContent=d?'Substituir arquivo (opcional)':'Arquivo';
    const alvo=!d ? envioTravado : null; envioTravado=null;
    const travado=!!alvo;
    fillBasesDestino($('bases-doc-opcoes'),!!d || travado);
    comboS.trocar(setores); comboS.ativo(true); comboG.ativo(false); comboU.ativo(false); comboP.ativo(false);
    if (d) {
      const s=find(subs,d.subgrupoId), g=s && find(grupos,s.grupoId), st=g && find(setores,g.setorId);
      if (g) {
        comboS.definir(st); comboG.trocar(st?gruposDe(st.id):[]); comboG.ativo(true); comboG.definir(g);
        comboU.trocar(subsDe(g.id)); comboU.ativo(true); comboU.definir(s);
        comboP.trocar(pastas.filter(p=>String(p.subgrupoId)===String(s.id) && !ehGeral(p)),pastaCaminho); comboP.ativo(true);
        const atual=find(pastas,d.pastaId); if (atual && !ehGeral(atual)) comboP.definir(atual);
      }
    } else if (travado) {
      const s=find(subs,alvo.subgrupoId), g=s && find(grupos,s.grupoId), st=g && find(setores,g.setorId);
      if (s && g) {
        comboS.definir(st); comboG.trocar(st?gruposDe(st.id):[]); comboG.ativo(true); comboG.definir(g);
        comboU.trocar(subsDe(g.id)); comboU.ativo(true); comboU.definir(s);
        comboP.trocar(pastas.filter(p=>String(p.subgrupoId)===String(s.id) && !ehGeral(p)),pastaCaminho); comboP.ativo(true);
        const p=alvo.paiId!=null?find(pastas,alvo.paiId):null;
        if (p) comboP.definir(p);
        comboS.travar(true); comboG.travar(true); comboU.travar(true); comboP.travar(true);
      }
    }
    anexosRender(); anexoRotuloRender();
  }
  if (v==='perfil') {
    const a=await api('conta'); if (view!==v) return;
    $('perfil-nome').textContent=me.nomePreferido?.trim() || a.nome || '';
    $('perfil-papel-texto').textContent=rotuloPerfil(a.perfil); $('perfil-papel').hidden=!a.perfil;
    for (const [id,valor] of [['dado-email',a.email],['dado-perfil',rotuloPerfil(a.perfil)],['dado-base',me.baseNome ?? 'Sem base'],['dado-bases',basesProprias() || 'Sem atribuição'],['dado-setor',a.setorNome ?? find(setores,a.setorId)?.nome]]) {
      const dd=$(id); dd.textContent=valor || ''; dd.closest('.linha-dados').hidden=!valor;
    }
  }
  if (v==='admin') {
    const container=$('admin');
    if (typeof window.renderAdmin==='function') await window.renderAdmin(container,{api,notice,report,sessao:me,initialTab,onHierarquia:()=>hierarchy(),onTab:tab=>{adminTab=tab; breadcrumb(tab);},onConta:()=>navigate('conta')}); else notice('Módulo administrativo indisponível.');
  }
  anexosRender();
}
function basesProprias() { return (me.bases ?? []).map(b => b.nome).join(', '); }
function fillBases(sel) {
  const lista=me.bases ?? [];
  sel.replaceChildren();
  for (const b of lista) sel.add(new Option(b.nome, b.id));
  if (me.baseId != null) sel.value=String(me.baseId);
  sel.disabled=lista.length<2;
}
function fillBasesDestino(container,travado) {
  const lista=me.bases ?? [];
  container.replaceChildren();
  for (const b of lista) {
    const label=document.createElement('label'), input=document.createElement('input');
    input.type='checkbox'; input.value=b.id; input.checked=b.id===me.baseId; input.disabled=!!travado;
    label.append(input,' '+b.nome); container.append(label);
  }
}
const basesDestino=container=>Array.from(container.querySelectorAll('input:checked'),i=>Number(i.value));
const nomeOpcao=(el,lista)=>lista.find(x=>String(x.id)===el.value)?.nome ?? '';
async function switchBase(id) {
  const r=await api('sessao/base','POST',{baseId:id});
  me.baseId=r.baseId; me.baseNome=r.baseNome;
  // Troca de base: nada é herdado da unidade anterior (navegação, filtros, busca e prévia).
  aberta=null; paginaNo=null; closePreview();
  applied.situacao='false'; applied.fs=applied.fg=applied.fu='';
  q=''; qf='q'; $('q').value=''; $('termo-topo').value='';
  $('situacao').value=applied.situacao; $('fs').value=''; $('fg').value=''; $('fu').value='';
  fillBases($('base-topo'));
  const destino=(view && view!=='detalhe' && view!=='subgrupo') ? view : 'biblioteca';
  await navigate(destino);
  return r;
}
function renderIdentity() {
  fillBases($('base-topo'));
  $('base-seletor').hidden=!(me.bases ?? []).length;
  const partes=(me.nomePreferido?.trim() || me.nome?.trim() || '').split(/\s+/).filter(Boolean);
  const exibicao=partes.length>1 ? `${partes[0]} ${partes[partes.length-1]}` : (partes[0] ?? '');
  $('saudacao').textContent=exibicao ? `Olá! Seja bem-vindo(a), ${exibicao}.` : 'Olá! Seja bem-vindo(a).';
  const rotulo=`Minha conta${me.nomePreferido ? ' · '+me.nomePreferido : ''} (${rotuloPerfil(me.perfil)})`;
  $('identidade').title=rotulo; $('identidade').setAttribute('aria-label',rotulo);
  renderAvatar();
}
function renderAvatar() {
  const tem=!!me?.temFoto, v=Date.now();
  for (const id of ['perfil-foto','identidade-foto']) { const img=$(id); img.hidden=!tem; if (tem) img.src=`/api/conta/foto?v=${v}`; }
  $('perfil-foto-vazio').toggleAttribute('hidden',tem); $('identidade-icone').toggleAttribute('hidden',tem);
  const rotulo=tem?'Alterar foto':'Adicionar foto';
  $('foto-rotulo').textContent=rotulo;
  $('foto-acao').setAttribute('aria-label',`${rotulo} de perfil`);
  $('foto-acao').setAttribute('title',`${rotulo} de perfil`);
  $('foto-acoes').hidden=!tem;
}
const modal=$('modal-nome'), campoNome=$('preferencia').elements.nomePreferido, erroNome=$('erro-nome'), cancelarNome=$('cancelar-nome');
modal.addEventListener('cancel',e=>{ if (!nomeEdicao) e.preventDefault(); });
modal.addEventListener('close',()=>{ erroNome.textContent=''; campoNome.removeAttribute('aria-invalid'); campoNome.readOnly=false; nomeEdicao=false; cancelarNome.hidden=true; });
campoNome.addEventListener('input',()=>{ campoNome.removeAttribute('aria-invalid'); erroNome.textContent=''; });
$('editar-nome').addEventListener('click',()=>{
  nomeEdicao=true; cancelarNome.hidden=false;
  campoNome.value=me?.nomePreferido?.trim() || ''; erroNome.textContent=''; campoNome.removeAttribute('aria-invalid');
  if (!modal.open) modal.showModal();
});
cancelarNome.addEventListener('click',()=>{ nomeEdicao=false; modal.close(); });
listen($('preferencia'),'submit',async()=>{
  if (!modal.open || campoNome.readOnly) return;
  const nomePreferido=campoNome.value.trim();
  if (!nomePreferido) {
    campoNome.setAttribute('aria-invalid','true'); erroNome.textContent='Informe um nome para exibição.'; campoNome.focus(); return;
  }
  if (!nomeCompleto(nomePreferido)) {
    campoNome.setAttribute('aria-invalid','true'); erroNome.textContent='Informe o nome e o sobrenome para exibição.'; campoNome.focus(); return;
  }
  campoNome.readOnly=true; erroNome.textContent='';
  try {
    const saved=await api('conta/nome-preferido','PUT',{nomePreferido});
    if (!saved?.nomePreferido?.trim()) throw uiError('O servidor não confirmou o nome. Tente novamente.');
    me.nomePreferido=saved.nomePreferido;
  } catch (err) {
    erroNome.textContent=messages.get(err) ?? 'Não foi possível salvar o nome. Tente novamente.'; campoNome.focus(); return;
  } finally { campoNome.readOnly=false; }
  const edicao=nomeEdicao;
  modal.close();
  if (edicao) { renderIdentity(); $('perfil-nome').textContent=me.nomePreferido?.trim() || ''; }
  else await enterPortal();
});
// As bases do login vêm do e-mail informado: o seletor mostra apenas as bases vinculadas ao usuário.
// O contador de chamadas descarta respostas de consultas antigas: sem ele, quando duas consultas
// ficavam em voo (input + change do mesmo campo), as duas anexavam itens ao mesmo seletor e as
// bases apareciam duplicadas.
// O seletor de base só fica habilitado quando o e-mail é válido, cadastrado e tem ao menos uma base:
// enquanto a consulta está em voo, ou quando não há e-mail, e-mail inválido/não cadastrado ou usuário
// sem base atribuída, ele permanece desabilitado. Assim o usuário não escolhe base antes de o e-mail
// ser reconhecido, e a lista exibe exclusivamente as bases vinculadas ao usuário.
async function carregarBasesLogin() {
  const sel=$('base-login'), termo=$('login').elements.email.value.trim(), chamada=++basesLoginChamada;
  sel.replaceChildren(new Option('Selecione a base',''));
  sel.disabled=true;
  if (!termo) return;
  const bases=await api('bases?email='+encodeURIComponent(termo)) ?? [];
  if (chamada!==basesLoginChamada) return;
  for (const b of bases) sel.add(new Option(b.nome, b.id));
  sel.disabled=!bases.length;
}
async function openPortal() {
  me=await api('me');
  $('validacao').hidden=true;
  document.querySelector('main').hidden=document.querySelector('header').hidden=false;
  if (!me.contaProtegida && !nomeCompleto(me.nomePreferido)) {
    $('acesso').hidden=true; if (!modal.open) modal.showModal(); return;
  }
  await enterPortal();
}
async function enterPortal() {
  renderIdentity();
  alertaCertificado();
  avisoTrocarSenha();
  for (const b of buttons) b.hidden=!allowed(b.dataset.view);
  $('acesso').hidden=true; $('busca-topo').hidden=$('menu').hidden=$('portal').hidden=false;
  const s=takeState();
  if (!s) return navigate('biblioteca');
  q=typeof s.q==='string'?s.q:''; qf=s.qf==='termo-topo'?'termo-topo':'q'; $(qf).value=q;
  applied.situacao=s.applied?.situacao==='true'?'true':'false';
  await hierarchy();
  for (const key of ['fs','fg','fu']) {
    $(key).value=s.applied?.[key]??''; applied[key]=$(key).value; filters();
  }
  aberta=find(pastas,s.aberta)?.id??null;
  if (s.view==='subgrupo' && s.no) { paginaNo={fs:s.no.fs??'',fg:s.no.fg??'',fu:s.no.fu??''}; return navigate('subgrupo'); }
  if (s.view==='detalhe' || (s.view==='enviar' && s.documento!=null)) {
    await navigate('biblioteca');
    if (view!=='biblioteca') return;
    const d=find(docs,s.documento);
    if (d && s.view==='detalhe') return openPreview(d);
    if (d && !d.arquivado) return navigate('enviar',d);
    return;
  }
  await navigate(s.view,null,s.adminTab);
}
listen($('marca-inicio'),'click',()=>{ aberta=null; return navigate('biblioteca'); });
for (const b of buttons) listen(b,'click',()=>{ if (b.dataset.view==='biblioteca') aberta=null; return navigate(b.dataset.view); });
listen($('base-topo'),'change',async e=>{
  const id=Number(e.currentTarget.value);
  if(!Number.isInteger(id) || id<=0 || id===me.baseId) return;
  const r=await switchBase(id);
  notice(`Base ${r.baseNome} selecionada.`);
});
const campoEmailLogin=$('login').elements.email;
let basesLoginTimer, basesLoginChamada=0;
const agendarBasesLogin=()=>{ clearTimeout(basesLoginTimer); basesLoginTimer=setTimeout(()=>carregarBasesLogin().catch(()=>{}),250); };
campoEmailLogin.addEventListener('input',agendarBasesLogin);
campoEmailLogin.addEventListener('change',agendarBasesLogin);
listen($('login'),'submit',async()=>{
  await api('login','POST',Object.fromEntries(new FormData($('login'))));
  $('login').reset();
  await openPortal();
});
listen($('sair'),'click',async()=>{ await api('logout','POST'); me=null; location.reload(); });
// Tema claro/escuro: a escolha fica guardada no navegador e vale para as próximas visitas.
const temaChave='gp:tema', temaSwitch=$('tema-escuro');
function aplicarTema(escuro) {
  document.documentElement.dataset.tema = escuro ? 'escuro' : 'claro';
  temaSwitch.checked = escuro;
  try { localStorage.setItem(temaChave, escuro ? 'escuro' : 'claro'); } catch {}
}
aplicarTema(document.documentElement.dataset.tema === 'escuro');
temaSwitch.addEventListener('change', () => aplicarTema(temaSwitch.checked));
listen($('busca-topo'),'submit',async()=>{
  qf='termo-topo'; q=$('termo-topo').value.trim();
  if (view==='biblioteca') await search(); else await navigate('biblioteca');
});
listen($('busca'),'submit',async()=>{ qf='q'; q=$('q').value.trim(); await search(); });
for (const el of [$('q'),$('termo-topo')]) el.addEventListener('input',()=>{
  if (el.value.trim() || qf!==el.id || !q) return;
  q=''; if (view==='biblioteca') search();
});
// No mobile a barra inferior e estreita demais para digitar: tocar no campo de busca do topo abre a
// janela #modal-busca. No desktop nada muda — o campo continua sendo editado no proprio topo.
const telaEstreita=matchMedia('(max-width:720px)');
const modalBusca=$('modal-busca'), termoMobile=$('termo-mobile');
const ajustarTermoTopo=()=>{ $('termo-topo').readOnly=telaEstreita.matches; };
ajustarTermoTopo();
telaEstreita.addEventListener('change',ajustarTermoTopo);
// Aqui nao vale o helper listen: ele sempre cancela o evento, o que impediria a busca de enviar no desktop.
$('busca-topo').addEventListener('click',event=>{
  if (!telaEstreita.matches) return;
  event.preventDefault();
  if (modalBusca.open) return;
  termoMobile.value=$('termo-topo').value;
  modalBusca.showModal();
  termoMobile.focus();
  termoMobile.select();
});
listen($('fechar-busca'),'click',()=>modalBusca.close());
listen($('busca-mobile'),'submit',async()=>{
  modalBusca.close();
  $('termo-topo').value=termoMobile.value.trim();
  qf='termo-topo'; q=$('termo-topo').value;
  if (view==='biblioteca') await search(); else await navigate('biblioteca');
});
listen($('abrir-filtros'),'click',()=>{
  $('situacao').value=applied.situacao;
  $('fs').value=applied.fs; filters();
  $('fg').value=applied.fg; filters();
  $('fu').value=applied.fu;
  filterDialog.showModal();
});
for (const key of ['fs','fg']) listen($(key),'change',filters);
listen($('limpar-filtros'),'click',async()=>{
  $('situacao').value=applied.situacao='false';
  $('fs').value=applied.fs=''; filters();
  $('fg').value=applied.fg=''; filters();
  $('fu').value=applied.fu='';
  await search();
});
listen($('fechar-filtros'),'click',()=>filterDialog.close());
listen($('form-filtros'),'submit',async()=>{
  for (const key of Object.keys(applied)) applied[key]=$(key).value;
  filterDialog.close(); await search();
});
for (const b of document.querySelectorAll('[data-page]')) listen(b,'click',()=>{
  // O atalho "Criar pasta" fica no campo Pasta do formulário de envio (na página cheia e no modal).
  // Ele abre o modal de criar pasta em vez de navegar para a página "Criar pasta": assim a pasta é
  // criada sem sair do envio (e, no modal, sem deixar o formulário escondido sob o top layer).
  if (b.classList.contains('atalho-criar-pasta')) {
    const subgrupoId=+$('subgrupoId').value;
    if (!subgrupoId) return notice('Selecione um subgrupo para criar a pasta.');
    return abrirModalPasta({subgrupoId,paiId:null,envio:true});
  }
  navigate(b.dataset.page);
});
listen($('nova-pasta'),'submit',async()=>{
  if (!writer() || view!=='criar') return;
  const subgrupoId=$('destino-pasta').value, nome=$('nome-pasta').value.trim();
  if (!subgrupoId) return notice('Selecione um subgrupo.');
  if (!nome) return notice('Informe o nome da pasta.');
  await api('pastas','POST',{nome,subgrupoId:+subgrupoId});
  $('nova-pasta').reset();
  const s=find(subs,subgrupoId), g=s && find(grupos,s.grupoId);
  if (s) await abrirPaginaNo(g?.setorId ?? null,g?.id ?? null,s.id); else await navigate('biblioteca');
  notice('Pasta criada.');
});
listen($('remocao'),'submit',async()=>{
  if (!writer() || view!=='excluir') return;
  const valor=$('alvo').value;
  if (!valor) return notice('Selecione um item para excluir.');
  const [tipo,id]=valor.split(':');
  const item=tipo==='pasta'?find(pastas,id):find(docs,id);
  if (tipo==='pasta') {
    const nome=item?.nome ?? '', n=documentosDaPasta(id);
    const aviso=n?`\n\nA pasta contém ${n} documento(s) (incluindo subpastas), que também serão movidos para a Lixeira.`:'';
    if (!confirm(`Mover a pasta “${nome}” para a Lixeira?${aviso}\n\nO item poderá ser restaurado depois.`)) return;
  } else {
    const titulo=item?.titulo ?? '';
    if (!confirm(`Mover o documento “${titulo}” para a Lixeira?\n\nO item poderá ser restaurado depois.`)) return;
  }
  const subgrupoId=item?.subgrupoId;
  await api((tipo==='pasta'?'pastas':'documentos')+'/'+id,'DELETE');
  if (String(aberta)===String(id)) aberta=null;
  const s=subgrupoId!=null?find(subs,subgrupoId):null, g=s && find(grupos,s.grupoId);
  if (s) await abrirPaginaNo(g?.setorId ?? null,g?.id ?? null,s.id); else await navigate('biblioteca');
  notice('Item movido para a Lixeira.');
});
const drop=$('rotuloArquivo'), pagina=document.querySelector('main');
const envioAtivo=()=>view==='enviar'||!!envioModal;
function prepararArraste(alvo) {
  alvo.addEventListener('dragover',e=>{
    if (!envioAtivo() || !e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    drop.classList.add('over');
  });
  alvo.addEventListener('dragleave',e=>{ if (!e.relatedTarget || !alvo.contains(e.relatedTarget)) drop.classList.remove('over'); });
  alvo.addEventListener('drop',e=>{
    e.preventDefault();
    drop.classList.remove('over');
    if (!envioAtivo()) return;
    const arquivos=[...(e.dataTransfer?.files ?? [])];
    if (!arquivos.length) return;
    adicionarArquivos(arquivos,!!editing);
    notice('');
  });
}
prepararArraste(pagina);
listen(doc,'submit',async()=>{
  if (!writer() || (view!=='enviar' && !envioModal)) return;
  if (selecionados.length && !anexosFixados) return fixarAnexos();
  if (!doc.elements.subgrupoId.value) return notice('Selecione a hierarquia completa.');
  // A pasta é opcional: sem pasta escolhida, o arquivo é enviado para a raiz do subgrupo.
  const arquivos=editing ? selecionados.slice(0,1) : selecionados.slice();
  const invalido=arquivos.find(a=>!a.size || a.size>LIMITE);
  if (invalido) return notice(`"${invalido.name}" está vazio ou passa de 100 MB.`);
  if (editing) {
    const data=new FormData(doc); if (!arquivos.length) data.delete('arquivo'); if (semAnexo && !arquivos.length) data.set('removerArquivo','1');
    if (arquivos.length) anexoLimpar();
    await (arquivos.length ? enviarArquivo(pathFor(editing),'PUT',data,arquivos[0]) : api(pathFor(editing),'PUT',data));
    if (arquivos.length) anexoSumir(10000);
    await navigate('biblioteca'); return notice('Documento salvo.');
  }
  const bases=basesDestino($('bases-doc-opcoes'));
  if (!bases.length) return notice('Selecione pelo menos uma base de destino.');
  const lista=arquivos.length ? arquivos : [null];
  const cards=lista.map(a=>a ? anexoNovo(a.name,`Enviando arquivo (${tamanhoArquivo(a.size)} de 100 MB)`,0) : null);
  anexoLimpar();
  const montar=()=>{
    const data=new FormData(doc);
    data.set('bases',bases.join(','));
    data.set('setor',nomeOpcao($('es'),setores));
    data.set('grupo',nomeOpcao($('eg'),grupos));
    data.set('subgrupo',nomeOpcao(doc.elements.subgrupoId,subs));
    const pastaDestino=find(pastas,doc.elements.pastaId.value);
    data.set('pasta',pastaDestino?.nome ?? '');
    data.set('caminhoPasta',JSON.stringify(pastaDestino?cadeiaPastas(pastaDestino).map(x=>x.nome):[]));
    data.delete('arquivo');
    return data;
  };
  let decisoes=null, r=null, cancelado=false;
  for (let i=0;i<lista.length;i++){
    const arq=lista[i], data=montar();
    if (arq) data.set('arquivo',arq,arq.name);
    if (decisoes) data.set('decisoes',decisoes);
    r=arq ? await enviarArquivo('documentos','POST',data,arq,cards[i]) : await api('documentos','POST',data);
    // Caminho ausente nas bases selecionadas: o servidor nada gravou e devolveu os destinos de cada base.
    // O usuário decide por base (destino existente, replicar o caminho ou não publicar); a decisão vale para
    // todos os arquivos deste envio, então não é preciso perguntar de novo na próxima volta.
    while (r?.confirmar?.length) {
      const escolha=await escolherDestinos(r.confirmar);
      if (!escolha) { cancelado=true; break; }
      decisoes=JSON.stringify({...(decisoes?JSON.parse(decisoes):{}),...escolha});
      data.set('decisoes',decisoes);
      r=arq ? await enviarArquivo('documentos','POST',data,arq,cards[i]) : await api('documentos','POST',data);
    }
    if (cancelado) break;
  }
  if (cancelado) return notice('Envio cancelado.');
  if (arquivos.length) { anexoGuardar(arquivos.map(a=>({nome:a.name,situacao:'Arquivo enviado',pct:1}))); anexoSumir(10000); }
  if (envioModal) await atualizarLocalEnvio(); else await navigate('biblioteca');
  const salvas=r?.bases ?? [];
  let aviso=arquivos.length>1 ? `${arquivos.length} documentos enviados.` : salvas.length ? `Documento salvo em ${salvas.join(', ')}.` : 'Documento salvo.';
  if (r?.ignoradas?.length) aviso+=` Não publicado em: ${r.ignoradas.join(', ')}.`;
  notice(aviso);
});
const menuCtx=$('menu-contexto');
let menuArea=null;
function areaGerenciamento() {
  if (view==='subgrupo' && paginaNo?.fu) return {secao:'subgrupo', subgrupoId:String(paginaNo.fu), paiId:null};
  if (view==='biblioteca' && aberta!=null) { const p=find(pastas,aberta); if (p) return {secao:'biblioteca', subgrupoId:String(p.subgrupoId), paiId:String(p.id)}; }
  return null;
}
function fecharMenuCtx() {
  if (menuCtx.hidden) return;
  menuCtx.hidden=true; menuArea=null; menuCtx.style.left=menuCtx.style.top='';
  for (const id of ['acoes-subgrupo','acoes-pasta']) $(id).setAttribute('aria-expanded','false');
}
function abrirMenuCtx(x,y,area) {
  menuArea=area; menuCtx.hidden=false;
  menuCtx.style.left='0px'; menuCtx.style.top='0px';
  const r=menuCtx.getBoundingClientRect();
  menuCtx.style.left=Math.max(8,Math.min(x,window.innerWidth-r.width-8))+'px';
  menuCtx.style.top=Math.max(8,Math.min(y,window.innerHeight-r.height-8))+'px';
  menuCtx.querySelector('button[data-acao]')?.focus();
}
pagina.addEventListener('contextmenu',e=>{
  if (!writer() || !me) return;
  const area=areaGerenciamento();
  if (!area || !$(area.secao).contains(e.target)) return;
  if (e.target.closest('li')?.querySelector('.item-texto')) return;
  e.preventDefault();
  abrirMenuCtx(e.clientX,e.clientY,area);
});
function ligarBotaoAcoes(id,secao) {
  $(id).addEventListener('click',e=>{
    e.stopPropagation();
    if (!menuCtx.hidden) return void fecharMenuCtx();
    if (!writer() || !me) return;
    const area=areaGerenciamento();
    if (!area || area.secao!==secao) return;
    const r=e.currentTarget.getBoundingClientRect();
    abrirMenuCtx(r.right,r.bottom+6,area);
    e.currentTarget.setAttribute('aria-expanded','true');
  });
}
ligarBotaoAcoes('acoes-subgrupo','subgrupo');
ligarBotaoAcoes('acoes-pasta','biblioteca');
document.addEventListener('pointerdown',e=>{ if (!menuCtx.hidden && !menuCtx.contains(e.target) && !e.target.closest?.('#acoes-subgrupo,#acoes-pasta')) fecharMenuCtx(); },true);
document.addEventListener('scroll',fecharMenuCtx,true);
window.addEventListener('resize',fecharMenuCtx);
document.addEventListener('keydown',e=>{
  if (menuCtx.hidden) return;
  if (e.key==='Escape') { fecharMenuCtx(); return; }
  if (e.key!=='ArrowDown' && e.key!=='ArrowUp') return;
  e.preventDefault();
  const itens=[...menuCtx.querySelectorAll('button[data-acao]')];
  const i=itens.indexOf(document.activeElement);
  const passo=e.key==='ArrowDown'?1:itens.length-1;
  itens[(i+passo)%itens.length].focus();
});
menuCtx.addEventListener('click',e=>{
  const b=e.target.closest('button[data-acao]'); if (!b || !menuArea) return;
  const acao=b.dataset.acao, {subgrupoId,paiId}=menuArea;
  fecharMenuCtx();
  if (acao==='criar') abrirModalPasta({subgrupoId,paiId});
  else if (acao==='enviar') abrirModalEnvio({subgrupoId,paiId});
});
const modalPasta=$('modal-pasta'), formPasta=$('form-pasta'), localPasta=$('local-pasta'), erroPasta=$('erro-pasta'), campoPasta=formPasta.elements.nome;
let pastaDestino=null;
function abrirModalPasta(destino) {
  pastaDestino=destino;
  const p=destino.paiId!=null?find(pastas,destino.paiId):null, s=find(subs,destino.subgrupoId);
  localPasta.textContent=p?`Em: ${pastaCaminho(p)}`:s?`Em: ${rotuloSub(s)}`:'';
  formPasta.reset(); erroPasta.textContent=''; campoPasta.removeAttribute('aria-invalid');
  if (!modalPasta.open) modalPasta.showModal();
}
$('cancelar-pasta').addEventListener('click',()=>modalPasta.close());
modalPasta.addEventListener('close',()=>{ pastaDestino=null; erroPasta.textContent=''; campoPasta.removeAttribute('aria-invalid'); });
campoPasta.addEventListener('input',()=>{ campoPasta.removeAttribute('aria-invalid'); erroPasta.textContent=''; });
listen(formPasta,'submit',async()=>{
  if (!modalPasta.open || !pastaDestino || !writer()) return;
  const destino=pastaDestino;
  const nome=campoPasta.value.trim();
  if (!nome) { campoPasta.setAttribute('aria-invalid','true'); erroPasta.textContent='Informe o nome da pasta.'; campoPasta.focus(); return; }
  let nova;
  try {
    nova=await api('pastas','POST',{nome, subgrupoId:+destino.subgrupoId, paiId:destino.paiId==null?null:+destino.paiId});
  } catch (err) { erroPasta.textContent=messages.get(err) ?? 'Não foi possível criar a pasta.'; campoPasta.focus(); return; }
  modalPasta.close();
  await hierarchy();
  if (view==='subgrupo') renderPaginaNo(); else if (view==='biblioteca') render();
  // Criada pelo atalho do formulário de envio (página cheia ou modal): a pasta nova entra na
  // lista do subgrupo e já fica selecionada no envio, que permanece aberto.
  if (destino.envio) {
    comboP.trocar(pastas.filter(x=>String(x.subgrupoId)===String(destino.subgrupoId) && !ehGeral(x)),pastaCaminho);
    comboP.ativo(true); comboP.travar(false);
    comboP.definir(find(pastas,nova?.id));
  }
  notice('Pasta criada.');
});
const modalRenomear=$('modal-renomear'), formRenomear=$('form-renomear'), tituloRenomear=$('titulo-renomear'), rotuloRenomear=$('rotulo-renomear'), erroRenomear=$('erro-renomear'), campoRenomear=formRenomear.elements.nome;
let renomearRota=null;
function abrirRenomear(cfg) {
  renomearRota=cfg.rota;
  tituloRenomear.textContent=cfg.titulo; rotuloRenomear.textContent=cfg.rotulo;
  campoRenomear.maxLength=cfg.maxlength; campoRenomear.value=cfg.valor;
  erroRenomear.textContent=''; campoRenomear.removeAttribute('aria-invalid');
  if (!modalRenomear.open) modalRenomear.showModal();
  campoRenomear.focus(); campoRenomear.select();
}
$('cancelar-renomear').addEventListener('click',()=>modalRenomear.close());
modalRenomear.addEventListener('close',()=>{ renomearRota=null; erroRenomear.textContent=''; campoRenomear.removeAttribute('aria-invalid'); });
campoRenomear.addEventListener('input',()=>{ campoRenomear.removeAttribute('aria-invalid'); erroRenomear.textContent=''; });
listen(formRenomear,'submit',async()=>{
  if (!modalRenomear.open || !renomearRota || !writer()) return;
  const nome=campoRenomear.value.trim();
  if (!nome) { campoRenomear.setAttribute('aria-invalid','true'); erroRenomear.textContent='Informe um nome.'; campoRenomear.focus(); return; }
  try { await api(renomearRota,'PUT',{nome}); }
  catch (err) { erroRenomear.textContent=messages.get(err) ?? 'Não foi possível renomear. Tente novamente.'; campoRenomear.focus(); return; }
  modalRenomear.close();
  location.reload();
});
// Modal de envio: reaproveita o formulário de Enviar documento, aberto sobre a pasta/subpasta em que a ação foi iniciada.
const modalEnvio=$('modal-envio'), modalEnvioCorpo=$('modal-envio-corpo'), localEnvio=$('local-envio');
let envioModal=null;
function montarEnvioModal(destino) {
  const {subgrupoId,paiId}=destino;
  const p=paiId!=null?find(pastas,paiId):null, s=find(subs,subgrupoId), g=s && find(grupos,s.grupoId), st=g && find(setores,g.setorId);
  doc.reset(); editing=null; semAnexo=false; anexosFixados=false; selecionados=[];
  file.required=true; $('legenda').textContent='Arquivo';
  $('editor').textContent='Enviar arquivo(s)';
  localEnvio.textContent=p?`Em: ${pastaCaminho(p)}`:s?`Em: ${rotuloSub(s)}`:'';
  // As bases ficam selecionáveis no modal: a base atual já vem marcada e é possível acrescentar
  // outras, de modo que o mesmo arquivo também seja enviado para elas (o caminho é replicado).
  fillBasesDestino($('bases-doc-opcoes'),false);
  comboS.trocar(setores); comboS.ativo(true);
  comboG.ativo(false); comboU.ativo(false); comboP.ativo(false);
  comboS.travar(false); comboG.travar(false); comboU.travar(false); comboP.travar(false);
  if (s && g) {
    comboS.definir(st); comboG.trocar(st?gruposDe(st.id):[]); comboG.ativo(true); comboG.definir(g);
    comboU.trocar(subsDe(g.id)); comboU.ativo(true); comboU.definir(s);
    comboP.trocar(pastas.filter(x=>String(x.subgrupoId)===String(s.id) && !ehGeral(x)),pastaCaminho); comboP.ativo(true);
    if (p) comboP.definir(p);
    // O caminho já foi definido pela pasta/subpasta atual: setor, grupo e subgrupo ficam travados e a pasta é opcional quando a ação parte do próprio subgrupo (sem pasta, o arquivo fica na raiz do subgrupo).
    comboS.travar(true); comboG.travar(true); comboU.travar(true); comboP.travar(!!p);
  }
  anexosRender(); anexoRotuloRender();
}
function abrirModalEnvio(destino) {
  if (!writer()) return;
  envioModal=destino;
  montarEnvioModal(destino);
  modalEnvioCorpo.append($('enviar'),anexos);
  $('enviar').hidden=false;
  if (!modalEnvio.open) modalEnvio.showModal();
  file.focus();
}
// No modal o arquivo escolhido aparece abaixo do campo: rola o corpo até o fim para mostrar o item e o botão de envio.
function rolarEnvioParaBaixo() {
  if (!envioModal) return;
  requestAnimationFrame(()=>{ modalEnvioCorpo.scrollTop=modalEnvioCorpo.scrollHeight; });
}
function fecharModalEnvio() { if (modalEnvio.open) modalEnvio.close(); }
modalEnvio.addEventListener('close',()=>{
  if (!envioModal) return;
  envioModal=null;
  $('conta').before($('enviar'));
  pagina.append(anexos);
  $('enviar').hidden=view!=='enviar';
  localEnvio.textContent='';
  doc.reset(); selecionados=[]; anexosFixados=false; anexosRender(); anexoRotuloRender();
});
$('fechar-envio').addEventListener('click',fecharModalEnvio);
modalEnvio.addEventListener('click',e=>{ if (e.target===modalEnvio) fecharModalEnvio(); });
prepararArraste(modalEnvio);
// Modal de destino por base (2ª etapa do envio): quando o caminho da base atual não existe na base
// selecionada, o servidor devolve os destinos possíveis dela e nada é gravado. Aqui o usuário escolhe,
// base por base, entre um destino existente, replicar o mesmo caminho da base atual ou não publicar —
// o que evita criar estruturas repetidas (ex.: um subgrupo de mesmo nome aninhado em outro grupo).
const modalDestino=$('modal-destino'), destinoBases=$('destino-bases'), erroDestino=$('erro-destino');
let resolverDestino=null;
const caminhoEnvio=()=>{
  const p=find(pastas,doc.elements.pastaId.value);
  return [nomeOpcao($('es'),setores),nomeOpcao($('eg'),grupos),nomeOpcao(doc.elements.subgrupoId,subs),
    ...(p?cadeiaPastas(p).filter(x=>!ehGeral(x)).map(x=>x.nome):[])].filter(Boolean);
};
// Quanto maior a pontuação, mais parecido o destino é com o caminho da base atual. O nome final
// (subgrupo ou pasta) pesa mais: é ele que costuma se repetir em níveis diferentes.
const semelhancaDestino=(alvo,caminho)=>{
  const a=alvo.map(semAcento).filter(Boolean), d=String(caminho).split(' / ').map(semAcento).filter(Boolean);
  let pontos=0;
  for(const seg of new Set(a)) if(d.includes(seg)) pontos+=2;
  if(a[0]&&d[0]===a[0]) pontos+=1;
  if(a.length&&a[a.length-1]===d[d.length-1]) pontos+=3;
  return pontos;
};
function blocoDestino(base,alvo){
  const sec=node('section',''); sec.className='destino-base'; sec.dataset.base=String(base.id);
  const ref=node('p','Caminho na base atual: '); ref.className='destino-referencia';
  ref.append(node('strong',alvo.join(' / ')));
  const opcoes=node('div',''); opcoes.className='destino-opcoes';
  const grupo=`destino-${base.id}`;
  const linha=(valor,texto)=>{
    const label=node('label',''), input=document.createElement('input'), span=node('span',texto);
    input.type='radio'; input.name=grupo; input.value=valor; span.className='destino-caminho';
    label.append(input,span); return {label,input,span};
  };
  const criar=linha('criar','Criar o mesmo caminho da base atual (');
  criar.span.append(node('strong',alvo.join(' / ')),')');
  criar.input.checked=true;
  opcoes.append(criar.label,linha('ignorar','Não publicar nesta base').label);
  // Só entram os destinos que compartilham algum trecho com o caminho da base atual (setor, grupo,
  // subgrupo ou pasta), do mais parecido ao menos parecido.
  const destinos=base.destinos.map(d=>({...d,pontos:semelhancaDestino(alvo,d.caminho)})).filter(d=>d.pontos>0).sort((a,b)=>b.pontos-a.pontos);
  if(destinos.length){
    const subtitulo=node('p','Destinos semelhantes encontrados nesta base.');
    subtitulo.className='destino-subtitulo';
    const lista=node('div',''); lista.className='destino-lista';
    for(const d of destinos)lista.append(linha(`${d.subgrupoId}:${d.pastaId??''}`,d.caminho).label);
    opcoes.append(subtitulo,lista);
  }
  sec.append(node('h3',`Base: ${base.nome}`),ref,opcoes);
  return sec;
}
function escolherDestinos(confirmar){
  return new Promise(resolve=>{
    resolverDestino=resolve;
    const alvo=caminhoEnvio();
    // Título e descrição acompanham a quantidade de bases em análise: com uma só base, o texto vai para o singular.
    const plural=confirmar.length>1;
    $('titulo-destino').textContent=plural?'Escolha um destino para as bases selecionadas':'Escolha um destino para a base selecionada';
    modalDestino.querySelector('.local-destino').textContent=plural?'Exatamente o mesmo caminho não existe nas bases selecionadas. O que deseja fazer?':'Exatamente o mesmo caminho não existe na base selecionada. O que deseja fazer?';
    destinoBases.replaceChildren(...confirmar.map(b=>blocoDestino(b,alvo)));
    erroDestino.hidden=true; erroDestino.textContent='';
    if(!modalDestino.open) modalDestino.showModal();
    destinoBases.scrollTop=0;
  });
}
const encerrarDestino=r=>{ const f=resolverDestino; resolverDestino=null; if(modalDestino.open) modalDestino.close(); f?.(r); };
modalDestino.addEventListener('close',()=>{ const f=resolverDestino; resolverDestino=null; f?.(null); });
$('fechar-destino').addEventListener('click',()=>encerrarDestino(null));
$('cancelar-destino').addEventListener('click',()=>encerrarDestino(null));
$('confirmar-destino').addEventListener('click',()=>{
  const decisoes={};
  for(const sec of destinoBases.querySelectorAll('.destino-base')){
    const base=sec.dataset.base, sel=sec.querySelector(`input[name="destino-${base}"]:checked`), v=sel?.value??'criar';
    if(v==='criar') decisoes[base]={criar:true};
    else if(v==='ignorar') decisoes[base]={ignorar:true};
    else { const [sub,pasta]=v.split(':'); decisoes[base]={subgrupoId:+sub,pastaId:pasta?+pasta:null}; }
  }
  encerrarDestino(decisoes);
});
// Modal "Informações": reúne situação, caminho e a trilha de auditoria do item (publicação).
const modalInfo=$('modal-informacoes'), tituloInfo=$('titulo-informacoes'), localInfo=$('local-informacoes'), dadosInfo=$('dados-informacoes'), erroInfo=$('erro-informacoes');
let infoSerial=0;
const dataHoraBR=v=>{ const d=new Date(v); return v && !Number.isNaN(d.getTime()) ? d.toLocaleString('pt-BR') : null; };
function linhaInfo(rotulo,valor) {
  const linha=node('div',''); linha.className='linha-info';
  linha.append(node('dt',rotulo),node('dd',valor||'-'));
  dadosInfo.append(linha);
}
function abrirInformacoes(tipo,item) {
  const pasta=tipo==='pasta'?item:find(pastas,item.pastaId), sub=find(subs,item.subgrupoId);
  const serial=++infoSerial;
  tituloInfo.textContent=tipo==='pasta'?item.nome:item.titulo;
  localInfo.textContent=pastaCaminho(pasta)||(sub?subPath(sub):'')||'Local não disponível';
  dadosInfo.replaceChildren(); erroInfo.hidden=true; erroInfo.textContent='';
  linhaInfo('Tipo',tipo==='pasta'?'Pasta':'Documento');
  // Pasta e documento exibem as mesmas linhas, na mesma ordem: só o valor de "Conteúdo" muda com o tipo.
  if (tipo==='pasta') {
    const total=item.totalDocumentos??0, subpastas=item.totalPastas??0;
    linhaInfo('Conteúdo',`${total} documento${total===1?'':'s'} · ${subpastas} subpasta${subpastas===1?'':'s'}`);
  } else linhaInfo('Conteúdo',item.nomeArquivo);
  linhaInfo('Situação',[item.arquivado?'Arquivado':'Ativo',item.trancado?'Trancado':null].filter(Boolean).join(' · '));
  if (!modalInfo.open) modalInfo.showModal();
  api('informacoes?'+new URLSearchParams({tipo,id:item.id})).then(info=>{
    if (serial!==infoSerial) return;
    linhaInfo('Tamanho',info.tamanho==null?null:info.tamanho?tamanhoArquivo(info.tamanho):'0 KB');
    linhaInfo('Data de publicação',dataHoraBR(info.publicacao?.dataHora));
    linhaInfo('Postado por',info.publicacao?.ator);
  }).catch(err=>{
    if (serial!==infoSerial) return;
    erroInfo.textContent=messages.get(err)??'Não foi possível carregar as informações.';
    erroInfo.hidden=false;
  });
}
const fecharInformacoes=()=>{ if (modalInfo.open) modalInfo.close(); };
$('fechar-informacoes').addEventListener('click',fecharInformacoes);
modalInfo.addEventListener('close',()=>{ infoSerial++; erroInfo.textContent=''; erroInfo.hidden=true; });
modalInfo.addEventListener('click',e=>{ if (e.target===modalInfo) fecharInformacoes(); });
// Concluído o envio, atualiza a pasta/subpasta atual sem sair da tela.
async function atualizarLocalEnvio() {
  fecharModalEnvio();
  await hierarchy();
  if (view==='subgrupo') {
    docs=await api('documentos?'+new URLSearchParams({q:'',arquivados:applied.situacao}));
    if (view==='subgrupo') renderPaginaNo();
  } else await search();
}
const fotoMax=2*1024*1024;
listen($('foto-acao'),'click',()=>$('foto-arquivo').click());
listen($('foto-arquivo'),'change',async e=>{
  const f=e.currentTarget.files[0]; e.currentTarget.value='';
  if (!f) return;
  if (!f.size || f.size>fotoMax) return notice('Selecione uma imagem de até 2 MB.');
  const data=new FormData(); data.append('foto',f);
  await api('conta/foto','POST',data);
  me.temFoto=true; renderAvatar(); notice('Foto de perfil atualizada.');
});
listen($('foto-remover'),'click',async()=>{
  if (!confirm('Remover a foto de perfil?')) return;
  await api('conta/foto','DELETE');
  me.temFoto=false; renderAvatar(); notice('Foto de perfil removida.');
});
listen($('senha'),'submit',async()=>{ if (view!=='configuracoes') return; await api('conta/senha','PUT',Object.fromEntries(new FormData($('senha')))); $('senha').reset(); me.trocarSenha=false; avisoTrocarSenha(); notice('Senha alterada.'); });
$('revalidar').addEventListener('click',()=>location.reload());
openPortal().catch(err=>{
  if (me) return report(err);
  if (err?.status===401) {
    $('validacao').hidden=true;
    $('acesso').hidden=document.querySelector('main').hidden=false;
    carregarBasesLogin().catch(()=>{});
    return;
  }
  $('validacao').querySelector('[role=status]').textContent='Não foi possível verificar sua sessão.';
  $('revalidar').hidden=false;
});
})();
