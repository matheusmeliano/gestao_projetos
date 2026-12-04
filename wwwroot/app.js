'use strict';
const $ = id => document.getElementById(id);
const field = (form, name) => form.elements.namedItem(name);
const doc = $('doc');
let setores = [], grupos = [], subgrupos = [], documentos = [], editando = null, consulta = 0;
const notice = text => { $('aviso').textContent = text; };
function listen(el, event, fn) {
  el.addEventListener(event, async e => {
    e.preventDefault();
    const button = e.submitter;
    if (button) button.disabled = true;
    try { await fn(); } catch (err) { notice(err.message); }
    finally { if (button) button.disabled = false; }
  });
}
async function api(path, method = 'GET', data) {
  const headers = method === 'GET' ? {} : {'X-Requested-With':'XMLHttpRequest'};
  let body = data;
  if (data && !(data instanceof FormData)) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(data); }
  const r = await fetch('/api/' + path, {method, headers, body, credentials:'same-origin'});
  if (!r.ok) {
    if (r.status === 401 && !$('portal').hidden) location.reload();
    const err = new Error(r.status === 401 ? 'Autenticação necessária. Confira seu e-mail e senha.' : r.status === 403 ? 'Seu perfil não tem permissão para esta ação.' : `Não foi possível concluir a solicitação (HTTP ${r.status}).`);
    err.status = r.status; throw err;
  }
  if (method === 'GET') return r.json();
}
function node(tag, text) { const el = document.createElement(tag); el.textContent = text; return el; }
function options(select, items, placeholder, label = x => x.nome) {
  const previous = select.value;
  select.replaceChildren(new Option(placeholder, ''));
  for (const item of items) select.add(new Option(label(item), item.id));
  if (items.some(x => String(x.id) === previous)) select.value = previous;
}
const lookup = (items, id) => items.find(x => String(x.id) === String(id));
function groupPath(g) { return [lookup(setores,g.setorId)?.nome,g.nome].filter(Boolean).join(' / '); }
function subPath(s) { const g = lookup(grupos,s.grupoId); return g ? groupPath(g) + ' / ' + s.nome : s.nome; }
function filters() {
  const s = $('fs').value, g = $('fg');
  const available = grupos.filter(x => !s || String(x.setorId) === s);
  options(g, available, 'Todos os grupos', groupPath);
  options($('fu'), subgrupos.filter(x => g.value ? String(x.grupoId) === g.value : !s || lookup(available,x.grupoId)), 'Todos os subgrupos', subPath);
  render();
}
async function hierarchy() {
  [setores, grupos, subgrupos] = await Promise.all(['setores','grupos','subgrupos'].map(x => api(x)));
  options($('fs'), setores, 'Todos os setores'); filters();
  options(field(doc,'subgrupoId'), subgrupos, 'Selecione', subPath);
  document.querySelectorAll('#admin select[name=setorId]').forEach(s => options(s,setores,'Selecione'));
  document.querySelectorAll('#admin select[name=grupoId]').forEach(s => options(s,grupos,'Selecione',groupPath));
}
function editor(d = null) {
  editando = d; doc.reset(); $('cancelar').hidden = !d;
  $('editor').textContent = d ? 'Atualizar documento' : 'Enviar documento';
  field(doc,'arquivo').required = !d;
  $('rotuloArquivo').firstChild.textContent = d ? 'Novo arquivo (opcional)' : 'Arquivo';
  if (d) { field(doc,'titulo').value = d.titulo; field(doc,'subgrupoId').value = d.subgrupoId; field(doc,'titulo').focus(); }
}
const pathFor = d => 'documentos/' + encodeURIComponent(d.id);
function action(text, fn) { const b = node('button',text); b.type = 'button'; listen(b,'click',fn); return b; }
function render() {
  const list = $('lista'); list.replaceChildren();
  for (const d of documentos) {
    const sub = lookup(subgrupos,d.subgrupoId), group = sub && lookup(grupos,sub.grupoId);
    if ([['fs',group?.setorId],['fg',sub?.grupoId],['fu',d.subgrupoId]].some(([key,id]) => $(key).value && $(key).value !== String(id))) continue;
    const li = document.createElement('li'), link = node('a','Baixar');
    link.href = '/api/' + pathFor(d) + '/download'; link.download = '';
    li.append(node('strong',d.titulo),node('small',sub ? subPath(sub) : 'Subgrupo não disponível'), link);
    if (!d.arquivado) li.append(action('Editar',() => editor(d)));
    const verb = d.arquivado ? 'Restaurar' : 'Arquivar';
    li.append(action(verb,async () => {
      if (!confirm(`${verb} o documento “${d.titulo}”?`)) return;
      await api(pathFor(d) + '/' + verb.toLowerCase(),'POST'); if (editando?.id === d.id) editor(); await search(); notice('Situação do documento atualizada.');
    })); list.append(li);
  }
  if (!list.children.length) list.append(node('li','Nenhum documento encontrado.'));
}
async function search() {
  const serial = ++consulta;
  const rows = await api('documentos?' + new URLSearchParams({q:$('q').value.trim(),arquivados:$('situacao').value}));
  if (serial === consulta) { documentos = rows; render(); }
}
async function openPortal() {
  const me = await api('me');
  $('identidade').textContent = `${me.nome} · ${me.perfil}`;
  $('admin').hidden = me.perfil !== 'Administrador'; $('acesso').hidden = true; $('portal').hidden = false;
  await hierarchy(); await search();
}
listen($('login'),'submit',async () => { await api('login','POST',Object.fromEntries(new FormData($('login')))); $('login').reset(); notice(''); await openPortal(); });
listen($('sair'),'click',async () => { await api('logout','POST'); location.reload(); });
listen($('busca'),'submit',search); listen($('situacao'),'change',search);
for (const key of ['fs','fg','fu']) listen($(key),'change',filters);
listen($('cancelar'),'click',() => editor());
listen(doc,'submit',async () => {
  const data = new FormData(doc); if (!field(doc,'arquivo').files.length) data.delete('arquivo');
  await api(editando ? pathFor(editando) : 'documentos', editando ? 'PUT' : 'POST',data);
  editor(); await search(); notice('Documento salvo.');
});
function payload(form) {
  const data = Object.fromEntries(new FormData(form));
  for (const key of ['setorId','grupoId']) if (key in data) data[key] = lookup(key === 'setorId' ? setores : grupos,data[key]).id;
  return data;
}
for (const [resource, title, parent, caption] of [['setores','setor'],['grupos','grupo','setorId','Setor'],['subgrupos','subgrupo','grupoId','Grupo']]) {
  const form = document.createElement('form'), input = document.createElement('input'), label = node('label','Nome do ' + title);
  input.name = 'nome'; input.required = true; label.append(input); form.append(label);
  if (parent) { const s = document.createElement('select'), l = node('label',caption); s.name = parent; s.required = true; l.append(s); form.append(l); }
  form.append(node('button','Cadastrar ' + title)); $('cadastros').append(form);
  listen(form,'submit',async () => { await api(resource,'POST',payload(form)); form.reset(); await hierarchy(); notice('Hierarquia atualizada.'); });
}
listen($('usuario'),'submit',async () => { await api('usuarios','POST',payload($('usuario'))); $('usuario').reset(); notice('Usuário cadastrado.'); });
openPortal().catch(err => { if (err.status !== 401) notice(err.message); });
