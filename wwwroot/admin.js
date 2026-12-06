'use strict';
(() => {
  let sequence = 0;
  function el(tag, text) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    return node;
  }
  function button(text, action) {
    const b = el('button', text);
    b.type = 'button';
    b.addEventListener('click', action);
    return b;
  }
  function field(form, title, name, type, value = '') {
    const label = el('label', title + ' ');
    const input = el(type === 'select' ? 'select' : 'input');
    if (type !== 'select') input.type = type;
    input.name = name;
    input.value = value;
    input.required = true;
    label.append(input);
    form.append(label);
    return input;
  }
  window.renderAdmin = function (container, {api, notice}) {
    const prefix = 'admin-' + ++sequence;
    const root = el('section'), back = el('a', 'Voltar à biblioteca');
    back.href = '#biblioteca';
    back.addEventListener('click', event => { event.preventDefault(); document.querySelector('#menu [data-view="biblioteca"]').click(); });
    const bar = el('div'), panel = el('section');
    bar.setAttribute('role', 'tablist');
    bar.setAttribute('aria-label', 'Administração');
    panel.id = prefix + '-painel';
    panel.setAttribute('role', 'tabpanel');
    panel.tabIndex = 0;
    root.append(el('h1', 'Administração'), back, bar, panel);
    container.replaceChildren(root);
    let revision = 0, active = 0;
    const expanded = new Set();
    function save(form, path, method, payload) {
      const submit = el('button', 'Salvar');
      submit.type = 'submit';
      form.append(submit);
      form.addEventListener('submit', async event => {
        event.preventDefault();
        if (submit.disabled) return;
        submit.disabled = true;
        const version = revision;
        try {
          await api(path, method, payload());
          if (version === revision && container.contains(root)) {
            notice('Alterações salvas.');
            await load(active);
          }
        } catch (err) { if (version === revision && container.contains(root)) notice(err.message); }
        finally { submit.disabled = false; }
      });
    }
    function hierarchy([sectors, groups, subs]) {
      const editor = el('div'), tree = el('ul');
      function edit(title, path, parent, row) {
        const form = el('form');
        form.append(el('h3', title));
        const name = field(form, 'Nome', 'nome', 'text', row?.nome);
        name.maxLength = 160;
        save(form, row ? `${path}/${row.id}` : path, row ? 'PUT' : 'POST', () => ({...parent, nome:name.value.trim()}));
        editor.replaceChildren(form);
        name.focus();
      }
      panel.append(button('Novo setor', () => edit('Novo setor', 'setores', {})), editor, tree);
      if (!sectors.length) panel.append(el('p', 'Nenhum setor cadastrado.'));
      const lists = new Map();
      function add(row, path, parentKey, childPath, childLabel, body) {
        const li = el('li'), details = el('details'), key = `${path}/${row.id}`;
        const children = el('ul');
        lists.set(key, {li, children});
        details.open = expanded.has(key);
        details.addEventListener('toggle', () => {
          if (details.open) expanded.add(key); else expanded.delete(key);
        });
        details.append(el('summary', row.nome), button('Renomear ' + row.nome, () => edit('Renomear ' + row.nome, path, {}, row)),
          button(childLabel + ' em ' + row.nome, () => edit(childLabel + ' em ' + row.nome, childPath, body)), children);
        li.append(details);
        return {parentKey, li};
      }
      const nodes = [
        ...sectors.map(s => add(s, 'setores', null, 'grupos', 'Novo grupo', {setorId:s.id})),
        ...groups.map(g => add(g, 'grupos', `setores/${g.setorId}`, 'subgrupos', 'Novo subgrupo', {grupoId:g.id, paiId:null})),
        ...subs.map(s => add(s, 'subgrupos', s.paiId == null ? `grupos/${s.grupoId}` : `subgrupos/${s.paiId}`, 'subgrupos', 'Novo subgrupo', {grupoId:s.grupoId, paiId:s.id}))
      ];
      for (const {parentKey, li} of nodes) (parentKey === null ? tree : lists.get(parentKey)?.children)?.append(li);
    }
    function users([sectors, rows]) {
      const editor = el('div'), list = el('ul');
      const names = new Map(sectors.map(s => [s.id, s.nome]));
      function edit(row) {
        const form = el('form');
        form.append(el('h3', row ? 'Editar usuário' : 'Cadastrar usuário'));
        const name = field(form, 'Nome', 'nome', 'text', row?.nome);
        name.maxLength = 160;
        const email = field(form, 'E-mail', 'email', 'email', row?.email);
        email.maxLength = 254;
        const password = row ? null : field(form, 'Senha', 'senha', 'password');
        if (password) {
          password.minLength = 12;
          password.maxLength = 256;
          password.autocomplete = 'new-password';
        }
        const role = field(form, 'Perfil', 'perfil', 'select');
        for (const p of ['Colaborador','Gestor','Administrador']) role.add(new Option(p, p));
        role.value = row?.perfil ?? 'Colaborador';
        const sector = field(form, 'Setor', 'setorId', 'select');
        sector.add(new Option('Sem setor', ''));
        for (const s of sectors) sector.add(new Option(s.nome, s.id));
        sector.value = row?.setorId ?? '';
        const sync = () => { sector.required = role.value !== 'Administrador'; };
        sync(); role.addEventListener('change', sync);
        save(form, row ? `usuarios/${row.id}` : 'usuarios', row ? 'PUT' : 'POST', () => ({nome:name.value.trim(), email:email.value.trim(), perfil:role.value,
          setorId:sector.value ? Number(sector.value) : null, ...(password ? {senha:password.value} : {})}));
        editor.replaceChildren(form);
        name.focus();
      }
      panel.append(button('Cadastrar usuário', () => edit()), editor, el('h3', 'Usuários cadastrados'), list);
      for (const row of rows) {
        const li = el('li', [row.nome,row.email,row.perfil,names.get(row.setorId) ?? 'Sem setor'].join(' — ') + ' ');
        li.append(button('Editar ' + row.nome, () => edit(row)));
        list.append(li);
      }
      if (!rows.length) panel.append(el('p', 'Nenhum usuário cadastrado.'));
    }
    const tabs = ['Hierarquia', 'Usuários'].map((title, i) => {
      const tab = button(title, () => load(i));
      tab.id = `${prefix}-aba-${i}`;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', panel.id);
      tab.addEventListener('keydown', e => {
        const next = {ArrowRight:1-i, ArrowLeft:1-i, Home:0, End:1}[e.key];
        if (next === undefined) return;
        e.preventDefault(); tabs[next].focus(); load(next);
      });
      bar.append(tab);
      return tab;
    });
    async function load(i) {
      const version = ++revision;
      active = i;
      tabs.forEach((tab, j) => {
        tab.tabIndex = i === j ? 0 : -1;
        tab.setAttribute('aria-selected', String(i === j));
      });
      panel.setAttribute('aria-labelledby', tabs[i].id);
      panel.textContent = 'Carregando…';
      try {
        const data = await Promise.all((i ? ['setores','usuarios'] : ['setores','grupos','subgrupos']).map(path => api(path)));
        if (version !== revision || !container.contains(root)) return;
        panel.replaceChildren();
        if (i) users(data); else hierarchy(data);
      } catch (err) {
        if (version !== revision || !container.contains(root)) return;
        panel.replaceChildren(button('Tentar novamente', () => load(i)));
        notice(err.message);
      }
    }
    return load(0);
  };
})();
