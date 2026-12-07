(() => {
'use strict';
const $ = id => document.getElementById(id), doc = $('doc'), file = doc.elements.arquivo;
$('ver-senha').addEventListener('click', e => {
  const field = $('senha-login'), show = field.type === 'password';
  field.type = show ? 'text' : 'password';
  e.currentTarget.textContent = show ? 'Ocultar' : 'Mostrar';
  e.currentTarget.setAttribute('aria-label', e.currentTarget.textContent + ' senha');
});
const buttons = [...document.querySelectorAll('#menu [data-view], #conta [data-view]')];
let me, setores = [], grupos = [], subs = [], docs = [], editing, serial = 0, view;
const notice = text => { $('aviso').textContent = text; };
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
const fileStatus = () => { $('nomeArquivo').textContent = file.files[0]?.name ?? 'Nenhum arquivo selecionado.'; };
file.addEventListener('change', fileStatus);
doc.addEventListener('reset', () => queueMicrotask(fileStatus));
const writer = () => ['Administrador','Gestor'].includes(me?.perfil);
const allowed = v => !!me && (v === 'admin' ? me.perfil === 'Administrador' : v === 'envio' ? writer() : ['conta','biblioteca'].includes(v));
function listen(el,event,fn) {
  el.addEventListener(event,async e => {
    e.preventDefault(); const b = e.submitter; if (b) b.disabled = true;
    try { await fn(e); } catch (err) { report(err); } finally { if (b) b.disabled = false; }
  });
}
async function api(path,method='GET',body) {
  const headers = method === 'GET' ? {} : {'X-Requested-With':'XMLHttpRequest'};
  if (body != null && !(body instanceof FormData)) { headers['Content-Type']='application/json'; body=JSON.stringify(body); }
  let r;
  try { r = await fetch('/api/'+path,{method,headers,body,credentials:'same-origin'}); }
  catch { throw uiError('Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.'); }
  if (!r.ok) {
    if (r.status === 401 && me) location.reload();
    if (r.status === 403 && path === 'conta/senha') throw uiError('Senha atual incorreta.', r.status);
    throw uiError(r.status === 401 ? (path === 'login' ? 'E-mail ou senha incorretos.' : path === 'conta/senha' ? 'Confira a senha atual e sua sessão.' : 'Entre novamente.') : r.status === 403 ? 'Seu perfil não tem permissão para esta ação.' : `Não foi possível concluir a solicitação (HTTP ${r.status}).`, r.status);
  }
  if (r.status !== 204 && r.headers.get('content-type')?.includes('json')) {
    try { return await r.json(); }
    catch { throw uiError('O servidor enviou uma resposta inválida. Tente novamente.'); }
  }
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
function filters() {
  const s=$('fs').value, gs=grupos.filter(x=>!s || String(x.setorId)===s);
  options($('fg'),gs,'Todos os grupos',groupPath);
  const g=$('fg').value; options($('fu'),subs.filter(x=>g ? String(x.grupoId)===g : !s || find(gs,x.grupoId)),'Todos os subgrupos',subPath); render();
}
function destinations() {
  options($('eg'),grupos.filter(x=>String(x.setorId)===$('es').value),'Selecione um grupo');
  options(doc.elements.subgrupoId,subs.filter(x=>String(x.grupoId)===$('eg').value),'Selecione um subgrupo');
  $('eg').disabled=!$('es').value; doc.elements.subgrupoId.disabled=!$('eg').value;
}
async function hierarchy() {
  [setores,grupos,subs]=await Promise.all(['setores','grupos','subgrupos'].map(p=>api(p)));
  options($('fs'),setores,'Todos os setores'); filters();
}
function action(text,fn) { const b=node('button',text); b.type='button'; listen(b,'click',fn); return b; }
const pathFor=d=>'documentos/'+encodeURIComponent(d.id);
function render() {
  const list=$('lista'); list.replaceChildren();
  for (const d of docs) {
    const sub=find(subs,d.subgrupoId), g=sub && find(grupos,sub.grupoId);
    if ([['fs',g?.setorId],['fg',sub?.grupoId],['fu',d.subgrupoId]].some(([key,id])=>$(key).value && $(key).value!==String(id))) continue;
    const row=node('li',''), title=node('div',''), link=node('a','Baixar'); link.href='/api/'+pathFor(d)+'/download'; link.download='';
    title.append(node('strong',d.titulo),node('small',sub ? subPath(sub) : 'Subgrupo não disponível')); row.append(title,link);
    if (writer()) {
      if (!d.arquivado) row.append(action('Editar',()=>navigate('envio',d)));
      const verb=d.arquivado?'Restaurar':'Arquivar'; row.append(action(verb,async()=>{
        if (!writer() || !confirm(`${verb} o documento “${d.titulo}”?`)) return;
        await api(pathFor(d)+'/'+verb.toLowerCase(),'POST'); await search(); notice('Situação do documento atualizada.');
      }));
    }
    list.append(row);
  }
  if (!list.children.length) list.append(node('li','Nenhum documento encontrado.'));
}
async function search() {
  const seq=++serial, rows=await api('documentos?'+new URLSearchParams({q:$('q').value.trim(),arquivados:$('situacao').value}));
  if (seq===serial) { docs=rows; render(); }
}
async function navigate(v,d=null) {
  if (!allowed(v)) return;
  view=v; notice(''); $('senha').reset(); doc.reset(); editing=null;
  for (const b of buttons) { const active=b.dataset.view===v; $(b.dataset.view).hidden=!active; b.setAttribute('aria-current',active?'page':'false'); }
  if (v==='biblioteca') { await hierarchy(); await search(); }
  if (v==='envio') {
    editing=d; $('editor').textContent=d?'Editar documento':'Enviar documento'; file.required=!d; $('legenda').textContent=d?'Substituir arquivo (opcional)':'Arquivo';
    options($('es'),setores,'Selecione um setor'); $('es').value=''; destinations();
    if (d) { const s=find(subs,d.subgrupoId), g=s && find(grupos,s.grupoId); doc.elements.titulo.value=d.titulo; if (g) { $('es').value=g.setorId; destinations(); $('eg').value=g.id; destinations(); doc.elements.subgrupoId.value=s.id; } }
  }
  if (v==='conta') {
    $('dados').replaceChildren(); const a=await api('conta'); if (view!==v) return;
    for (const [label,value] of [['Nome',a.nome],['E-mail',a.email],['Perfil',a.perfil],['Setor',a.setorNome ?? find(setores,a.setorId)?.nome]]) if (value) $('dados').append(node('dt',label),node('dd',value));
  }
  if (v==='admin') {
    const container=node('div',''); $('admin').replaceChildren(container);
    if (typeof window.renderAdmin==='function') await window.renderAdmin(container,{api,notice,report}); else notice('Módulo administrativo indisponível.');
  }
}
function renderIdentity() {
  const [primeiroNome]=me.nomePreferido.trim().split(/\s+/, 1);
  $('saudacao').textContent=`Olá! Seja bem-vindo(a), ${primeiroNome}.`;
  const rotulo=`Minha conta${me.nomePreferido ? ' · '+me.nomePreferido : ''} (${me.perfil})`;
  $('identidade').title=rotulo; $('identidade').setAttribute('aria-label',rotulo);
}
const modal=$('modal-nome'), campoNome=$('preferencia').elements.nomePreferido, erroNome=$('erro-nome');
modal.addEventListener('cancel',e=>e.preventDefault());
campoNome.addEventListener('input',()=>{ campoNome.removeAttribute('aria-invalid'); erroNome.textContent=''; });
listen($('preferencia'),'submit',async()=>{
  if (!modal.open || campoNome.readOnly || me.nomePreferido?.trim()) return;
  const nomePreferido=campoNome.value.trim();
  if (!nomePreferido) {
    campoNome.setAttribute('aria-invalid','true'); erroNome.textContent='Informe um nome para exibição.'; campoNome.focus(); return;
  }
  campoNome.readOnly=true; erroNome.textContent='';
  try {
    const saved=await api('conta/nome-preferido','PUT',{nomePreferido});
    if (!saved?.nomePreferido?.trim()) throw uiError('O servidor não confirmou o nome. Tente novamente.');
    me.nomePreferido=saved.nomePreferido;
  } catch (err) {
    erroNome.textContent=messages.get(err) ?? 'Não foi possível salvar o nome. Tente novamente.'; campoNome.focus(); return;
  } finally { campoNome.readOnly=false; }
  modal.close(); await enterPortal();
});
async function openPortal() {
  me=await api('me');
  $('validacao').hidden=true;
  document.querySelector('main').hidden=document.querySelector('header').hidden=false;
  if (!me.nomePreferido?.trim()) {
    $('acesso').hidden=true; if (!modal.open) modal.showModal(); return;
  }
  await enterPortal();
}
async function enterPortal() {
  renderIdentity();
  for (const b of buttons) b.hidden=!allowed(b.dataset.view);
  $('acesso').hidden=true; $('busca-topo').hidden=$('menu').hidden=$('portal').hidden=false; $('q').focus(); await navigate('biblioteca');
}
for (const b of buttons) listen(b,'click',()=>navigate(b.dataset.view));
listen($('login'),'submit',async()=>{ await api('login','POST',Object.fromEntries(new FormData($('login')))); $('login').reset(); await openPortal(); });
listen($('sair'),'click',async()=>{ await api('logout','POST'); location.reload(); });
listen($('busca-topo'),'submit',async()=>{
  $('q').value=$('termo-topo').value.trim();
  if (view==='biblioteca') await search(); else await navigate('biblioteca');
});
listen($('busca'),'submit',async()=>{ $('termo-topo').value=$('q').value.trim(); await search(); }); listen($('situacao'),'change',search);
for (const key of ['fs','fg','fu']) listen($(key),'change',filters);
for (const key of ['es','eg']) listen($(key),'change',destinations);
listen($('cancelar'),'click',()=>navigate('biblioteca'));
const drop=$('rotuloArquivo'); listen(drop,'dragover',()=>drop.classList.add('over')); listen(drop,'dragleave',()=>drop.classList.remove('over'));
listen(drop,'drop',e=>{ drop.classList.remove('over'); if (e.dataTransfer.files.length!==1) return notice('Selecione apenas um arquivo.'); file.files=e.dataTransfer.files; file.dispatchEvent(new Event('change', {bubbles:true})); notice(''); });
listen(doc,'submit',async()=>{
  if (!writer() || view!=='envio') return;
  if (!doc.elements.subgrupoId.value) return notice('Selecione a hierarquia completa.');
  const data=new FormData(doc), f=file.files[0]; if (!f) data.delete('arquivo'); else if (!f.size || f.size>10485760) return notice('Selecione um arquivo não vazio de até 10 MB.');
  await api(editing ? pathFor(editing) : 'documentos',editing?'PUT':'POST',data); await navigate('biblioteca'); notice('Documento salvo.');
});
listen($('senha'),'submit',async()=>{ if (view!=='conta') return; await api('conta/senha','PUT',Object.fromEntries(new FormData($('senha')))); $('senha').reset(); notice('Senha alterada.'); });
$('revalidar').addEventListener('click',()=>location.reload());
openPortal().catch(err=>{
  if (me) return report(err);
  if (err?.status===401) {
    $('validacao').hidden=true;
    $('acesso').hidden=document.querySelector('main').hidden=false;
    return;
  }
  $('validacao').querySelector('[role=status]').textContent='Não foi possível verificar sua sessão.';
  $('revalidar').hidden=false;
});
})();
