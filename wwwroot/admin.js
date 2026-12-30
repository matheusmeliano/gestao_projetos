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
  const acoesAuditoria = {
    'PUT /usuarios/:id/bases': 'Alterou as bases do usuário',
    'PUT /conta/nome-preferido': 'Alterou o nome de exibição',
    'PUT /conta/senha': 'Alterou a senha',
    'POST /conta/foto': 'Alterou a foto',
    'DELETE /conta/foto': 'Removeu a foto',
    'POST /documentos': 'Enviou documento',
    'POST /documentos/:id/arquivar': 'Arquivou documento',
    'POST /documentos/:id/restaurar': 'Restaurou documento',
    login: 'Entrou',
    logout: 'Saiu'
  };
  const verbosAuditoria = {GET: 'Leu', POST: 'Criou', PUT: 'Editou', PATCH: 'Editou', DELETE: 'Excluiu'};
  const alvosAuditoria = {usuarios: 'usuário', setores: 'setor', grupos: 'grupo', subgrupos: 'subgrupo', pastas: 'pasta', documentos: 'documento', conta: 'conta'};
  function acaoAuditoria(texto) {
    if (acoesAuditoria[texto]) return acoesAuditoria[texto];
    const [metodo, rota = ''] = String(texto).split(' ');
    const verbo = verbosAuditoria[metodo];
    if (!verbo) return texto;
    const alvo = alvosAuditoria[rota.split('/')[1]];
    return alvo ? `${verbo} ${alvo}` : verbo;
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
  window.renderAdmin = function (container, {api, notice, report, sessao, onTab, initialTab, onHierarquia, onConta}) {
    if (sessao?.perfil !== 'Administrador') {
      container.replaceChildren(el('p', 'Acesso restrito a administradores.'));
      return;
    }
    const superAdmin = sessao?.superAdmin === true;
    const prefix = 'admin-' + ++sequence;
    const titles = ['Hierarquia', 'Usuários', 'Auditoria'];

    const cabecalho = el('div'), menu = el('div'), panel = el('section'), titulo = el('h2', 'Administração');
    cabecalho.className = 'cabecalho-conta';
    // O botão volta para a página anterior: dentro de uma aba retorna ao menu da Administração;
    // no menu, retorna para Minha conta.
    const voltar = button('Voltar', () => active >= 0 ? showMenu() : onConta());
    voltar.className = 'botao-voltar';
    voltar.setAttribute('aria-label', 'Voltar para Minha conta');
    voltar.prepend(svg('M15 6l-6 6 6 6', 18));
    cabecalho.append(voltar, titulo);
    menu.className = 'cartoes-conta cartoes-admin';
    menu.id = prefix + '-menu';
    panel.id = prefix + '-painel';
    panel.hidden = true;
    container.replaceChildren(cabecalho, menu, panel);
    const mounted = () => !panel.hidden;
    let revision = 0, active = -1, filtroAuditoria = { de: '', ate: '' };
    const limite = (dia, passo = 0) => {
      const d = new Date(dia + 'T00:00:00');
      d.setDate(d.getDate() + passo);
      return d.toISOString().slice(0, 19);
    };
    const expanded = new Set();
    function save(form, path, method, payload, aoSalvar, depois) {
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
          if (version === revision && mounted()) {
            await depois?.();
            if (['setores','grupos','subgrupos'].includes(path.split('/')[0])) onHierarquia?.();
            aoSalvar?.();
            notice('Alterações salvas.');
            await load(active);
          }
        } catch (err) {
          if (version === revision && container.contains(form)) {
            if (err.mensagemNome) {
              const name = form.elements.nome;
              let alert = form.querySelector('[role="alert"]');
              if (!alert) {
                alert = el('p');
                alert.setAttribute('role', 'alert');
                form.append(alert);
                name.addEventListener('input', () => { alert.textContent = ''; });
              }
              alert.textContent = err.mensagemNome;
              name.focus();
            } else report(err);
          }
        } finally { submit.disabled = false; }
      });
    }
    function hierarchy([sectors, groups, subs]) {
      const editor = el('div'), tree = el('ul');
      // O editor guarda o formulário de criar/renomear, sempre no topo e escondido quando vazio.
      editor.className = 'hierarquia-editor';
      editor.hidden = true;
      function fecharEditor() { editor.hidden = true; editor.replaceChildren(); definirIcone(false); }
      function abrirEditor(node) { editor.replaceChildren(node); editor.hidden = false; definirIcone(true); }
      function edit(title, path, parent, row) {
        const form = el('form');
        // Mesmo design do cadastro de usuários.
        form.className = 'form-usuario';
        form.append(el('h3', title));
        const name = field(form, 'Nome', 'nome', 'text', row?.nome);
        name.maxLength = 160;
        save(form, row ? `${path}/${row.id}` : path, row ? 'PUT' : 'POST', () => ({...parent, nome:name.value.trim()}));
        abrirEditor(form);
        name.focus();
      }
      // Nas ações do próprio item o formulário abre em um modal, no mesmo modelo do cadastro de usuários.
      function editModal(title, path, parent, row) {
        const modal = el('dialog');
        modal.className = 'modal-usuario';
        const form = el('form');
        form.className = 'form-usuario';
        form.append(el('h3', title));
        const name = field(form, 'Nome', 'nome', 'text', row?.nome);
        name.maxLength = 160;
        const fechar = button('', () => modal.close());
        fechar.className = 'fechar-modal';
        fechar.setAttribute('aria-label', 'Fechar');
        fechar.title = 'Fechar';
        fechar.innerHTML = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6 18 18M18 6 6 18"/></svg>';
        form.prepend(fechar);
        save(form, row ? `${path}/${row.id}` : path, row ? 'PUT' : 'POST', () => ({...parent, nome:name.value.trim()}), () => modal.close());
        modal.append(form);
        modal.addEventListener('close', () => modal.remove());
        panel.append(modal);
        modal.showModal();
        name.focus();
      }
      tree.className = 'hierarquia-lista';
      const cabecalho = el('div'), intro = el('div');
      cabecalho.className = 'hierarquia-cabecalho';
      intro.className = 'hierarquia-titulo';
      // Botão "+" à esquerda do título, no mesmo estilo do usado em Usuários: abre e fecha o formulário.
      const novo = button('', () => editor.hidden ? edit('Novo setor', 'setores', {}) : fecharEditor());
      novo.className = 'botao-novo-usuario';
      novo.innerHTML = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14"/><path class="traco-mais" d="M12 5v14"/></svg>';
      function definirIcone(aberto) {
        novo.classList.toggle('aberto', aberto);
        const rotulo = aberto ? 'Fechar formulário' : 'Novo setor';
        novo.setAttribute('aria-label', rotulo);
        novo.title = rotulo;
      }
      definirIcone(false);
      intro.append(novo, el('h3', 'Estrutura organizacional'));
      // Campo de busca igual ao de Usuários, para filtrar os setores pelo nome.
      const busca = el('input');
      busca.type = 'search';
      busca.className = 'busca-usuarios';
      busca.placeholder = 'Buscar setor';
      busca.setAttribute('aria-label', 'Buscar setor');
      const campoBusca = el('div');
      campoBusca.className = 'campo-busca-usuarios';
      const lupa = button('', () => busca.focus());
      lupa.className = 'botao-busca-usuarios';
      lupa.setAttribute('aria-label', 'Buscar setor');
      lupa.title = 'Buscar setor';
      lupa.innerHTML = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/></svg>';
      campoBusca.append(busca, lupa);
      cabecalho.append(intro, campoBusca);
      // O formulário abre acima do título, como no cadastro de usuários.
      panel.append(editor, cabecalho, tree);
      if (!sectors.length) panel.append(el('p', 'Nenhum setor cadastrado.'));
      const lists = new Map();
      const rows = {setores:sectors, grupos:groups, subgrupos:subs};
      const byKey = new Map(Object.entries(rows).flatMap(([type, items]) => items.map(item => [`${type}/${item.id}`, item])));
      function ancestry(type, item) {
        const chain = new Map();
        while (item) {
          const key = `${type}/${item.id}`;
          if (chain.has(key)) return null;
          chain.set(key, item.nome);
          if (type === 'setores') return chain;
          const id = type === 'grupos' ? item.setorId : item.paiId ?? item.grupoId;
          type = type === 'grupos' ? 'setores' : item.paiId == null ? 'grupos' : 'subgrupos';
          item = byKey.get(`${type}/${id}`);
        }
        return null;
      }
      const breadcrumb = chain => [...chain.values()].reverse().join(' › ');
      const tipoNome = {setores:'Setor', grupos:'Grupo', subgrupos:'Subgrupo'};
      function add(row, path, parentKey, childPath, childLabel, body) {
        const li = el('li'), details = el('details'), key = `${path}/${row.id}`;
        const children = el('ul');
        children.className = 'hierarquia-filhos';
        lists.set(key, {li, children});
        details.open = expanded.has(key);
        details.addEventListener('toggle', () => {
          if (details.open) expanded.add(key); else expanded.delete(key);
        });
        const tipo = tipoNome[path];
        const alvo = `${tipo}: ${row.nome}`;
        const labels = {grupos:'grupos', usuarios:'usuários', subgrupos:'subgrupos', filhos:'subgrupos filhos', documentos:'documentos (incluindo arquivados)', pastas:'pastas'};
        const resumo = {grupos:'grupos', usuarios:'usuários', subgrupos:'subgrupos', filhos:'subgrupos filhos', documentos:'documentos', pastas:'pastas'};
        const keys = {setores:['grupos','usuarios'], grupos:['subgrupos'], subgrupos:['filhos','documentos','pastas']}[path];
        const chain = ancestry(path, row);
        const blocked = !chain || keys.some(k => !Number.isInteger(row[k]) || row[k] < 0);
        const linked = keys.some(k => row[k] > 0);
        const links = el('p', keys.map(k => `${labels[k]}: ${row[k] ?? 'indisponível'}`).join(' · '));
        const origin = chain ? breadcrumb(chain) : row.nome;
        // O resumo mostra tipo, nome e contagem de vínculos sem precisar expandir o item.
        const summary = el('summary');
        const rotulo = el('span', tipo);
        rotulo.className = 'hierarquia-rotulo';
        const nome = el('span', row.nome);
        nome.className = 'hierarquia-nome';
        // Nome em texto pequeno logo à direita do rótulo, para identificar o setor/grupo/subgrupo
        // sem precisar expandir o item.
        const nomeResumo = el('span', row.nome);
        nomeResumo.className = 'hierarquia-nome-resumo';
        const contagem = el('span', blocked ? 'vínculos indisponíveis' : keys.map(k => `${row[k] ?? 0} ${resumo[k]}`).join(' · '));
        contagem.className = 'hierarquia-contagem';
        summary.append(rotulo, nomeResumo, contagem);
        // Painel de exclusão: fica dentro do item e só aparece ao escolher Excluir.
        const exclusao = el('div');
        exclusao.className = 'hierarquia-exclusao';
        exclusao.hidden = true;
        // Duas linhas no desktop: a primeira resume os vínculos e a instrução; a segunda traz o
        // destino e os botões. No mobile as linhas empilham.
        const resumoExclusao = el('div');
        resumoExclusao.className = 'hierarquia-exclusao-resumo';
        const destinoExclusao = el('div');
        destinoExclusao.className = 'hierarquia-exclusao-destino';
        const destination = el('select');
        let consequence = 'Não há vínculos a transferir: a exclusão é imediata.';
        if (blocked) resumoExclusao.append(el('p', 'Não foi possível verificar a hierarquia ou os vínculos. Exclusão indisponível.'));
        else if (linked) {
          consequence = {setores:'Os grupos e os usuários passarão para o setor de destino antes da exclusão.', grupos:'Os subgrupos passarão para o grupo de destino antes da exclusão.', subgrupos:'Os subgrupos filhos, as pastas e os documentos (inclusive arquivados) passarão para o subgrupo de destino antes da exclusão.'}[path];
          destination.add(new Option('Selecione um destino', ''));
          const filhos = path === 'subgrupos' ? rows.subgrupos.filter(s => s.paiId === row.id) : [];
          for (const candidate of rows[path]) {
            if (path === 'grupos' && candidate.setorId !== row.setorId) continue;
            if (path === 'subgrupos' && (candidate.grupoId !== row.grupoId || filhos.some(f => candidate.id >= f.id))) continue;
            const alvoDestino = ancestry(path, candidate);
            if (alvoDestino && !alvoDestino.has(key)) destination.add(new Option(breadcrumb(alvoDestino), candidate.id));
          }
          const label = el('label', `${tipo} de destino: `);
          // Mesmo design do campo de busca de usuários: borda, cantos arredondados e foco.
          const campoDestino = el('div');
          campoDestino.className = 'campo-busca-usuarios campo-destino';
          campoDestino.append(destination);
          label.append(campoDestino);
          const instrucao = el('p', `Para excluir este ${tipo.toLowerCase()}, mova os vínculos existentes para outro ${tipo.toLowerCase()}.`);
          instrucao.className = 'hierarquia-exclusao-instrucao';
          resumoExclusao.append(instrucao);
          destinoExclusao.append(label);
          if (destination.options.length === 1) {
            destination.disabled = true;
            if (path === 'subgrupos' && Number(row.filhos) > 0) {
              destinoExclusao.append(el('p', 'Não há destino compatível nesta base. Mova ou exclua antes os subgrupos filhos deste subgrupo.'));
            } else {
              // Sem destino pronto: o administrador cria um agora e o conteúdo é transferido para ele.
              destinoExclusao.append(el('p', 'Não há destino compatível nesta base. Crie um novo destino abaixo para transferir o conteúdo e excluir.'));
              const criar = el('div');
              criar.className = 'hierarquia-criar-destino';
              const entrada = el('input');
              entrada.type = 'text';
              entrada.maxLength = 160;
              entrada.placeholder = `Nome do novo ${tipo.toLowerCase()}`;
              const criarBotao = button('Criar destino', async () => {
                const nome = entrada.value.trim();
                if (!nome) { entrada.focus(); return; }
                criarBotao.disabled = true;
                const version = revision;
                try {
                  const corpo = path === 'grupos' ? {nome, setorId: row.setorId} : path === 'subgrupos' ? {nome, grupoId: row.grupoId, paiId: null} : {nome};
                  const novo = await api(path, 'POST', corpo);
                  if (version !== revision || !mounted()) return;
                  destination.add(new Option(nome, novo.id));
                  destination.value = novo.id;
                  destination.disabled = false;
                  remove.disabled = false;
                  criar.hidden = true;
                  notice(`Destino "${nome}" criado. Selecione Excluir para transferir o conteúdo.`);
                } catch (err) { if (version === revision && mounted()) report(err); }
                finally { criarBotao.disabled = false; }
              });
              criar.append(entrada, criarBotao);
              destinoExclusao.append(criar);
            }
          }
          if (Number(row.geraisVazias) > 0) resumoExclusao.append(el('p', 'A pasta Geral vazia será removida junto com o subgrupo, sem perda de documentos.'));
        }
        const remove = button('', async () => {
          if (remove.disabled) return;
          const target = linked ? `\nDestino: ${destination.selectedOptions[0].text}` : '';
          if (!window.confirm(`Excluir ${tipo}: ${origin}?${target}\n${consequence}\nEsta ação não pode ser desfeita.`)) return;
          remove.disabled = true;
          const version = revision;
          try {
            if (linked) destination.disabled = true;
            await api(`${path}/${encodeURIComponent(row.id)}${linked ? '?destinoId='+encodeURIComponent(destination.value) : ''}`, 'DELETE');
            expanded.delete(key);
            if (version === revision && mounted()) { onHierarquia?.(); notice(`${alvo} excluído.`); await load(0); }
          } catch (err) {
            if (version !== revision || !mounted()) return;
            if (err.status === 409) { notice(`Os vínculos de ${alvo} mudaram. Confira as contagens atualizadas.`); await load(0); }
            else report(err);
          } finally { remove.disabled = false; destination.disabled = false; }
        });
        remove.disabled = blocked || (linked && !destination.value);
        destination.addEventListener('change', () => { remove.disabled = !destination.value; });
        remove.className = 'hierarquia-excluir';
        remove.setAttribute('aria-label', `Excluir ${alvo}`);
        remove.title = 'Excluir';
        remove.append(svg('M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3'));
        const cancelarExclusao = button('', () => { exclusao.hidden = true; destination.value = ''; remove.disabled = blocked || linked; });
        cancelarExclusao.setAttribute('aria-label', 'Cancelar exclusão');
        cancelarExclusao.title = 'Cancelar';
        cancelarExclusao.append(svg('M18 6L6 18M6 6l12 12'));
        const rodape = el('div');
        rodape.className = 'hierarquia-exclusao-acoes';
        rodape.append(remove, cancelarExclusao);
        resumoExclusao.prepend(links);
        // Sem destino a escolher, o resumo e os botões ficam na mesma linha.
        if (blocked || !linked) {
          resumoExclusao.append(rodape);
          exclusao.append(resumoExclusao);
        } else {
          destinoExclusao.append(rodape);
          exclusao.append(resumoExclusao, destinoExclusao);
        }
        // Barra de ações do próprio item: renomear, criar subitem e excluir, em botões de ícone
        // alinhados à direita, no mesmo modelo dos botões da lixeira.
        const acoes = el('div');
        acoes.className = 'hierarquia-item-acoes';
        const renomear = button('', () => editModal(`Renomear ${tipo.toLowerCase()} "${row.nome}"`, path, {}, row));
        renomear.setAttribute('aria-label', `Renomear ${alvo}`);
        renomear.title = 'Renomear';
        renomear.append(svg('M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z'));
        acoes.append(renomear);
        if (childPath) {
          const criar = button('', () => editModal(`${childLabel} em ${row.nome}`, childPath, body));
          criar.setAttribute('aria-label', `${childLabel} em ${alvo}`);
          criar.title = childLabel;
          criar.append(svg('M12 5v14M5 12h14'));
          acoes.append(criar);
        }
        const abrir = button('', () => {
          exclusao.hidden = !exclusao.hidden;
          if (!exclusao.hidden) exclusao.scrollIntoView({block:'nearest'});
        });
        abrir.className = 'hierarquia-excluir';
        abrir.setAttribute('aria-label', `Excluir ${alvo}`);
        abrir.title = 'Excluir';
        abrir.append(svg('M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3'));
        acoes.append(abrir);
        // Nome do setor/grupo/subgrupo abaixo do resumo, à esquerda, oposto às ações (à direita).
        const linha = el('div');
        linha.className = 'hierarquia-linha';
        linha.append(nome, acoes);
        const corpo = el('div');
        corpo.className = 'hierarquia-corpo';
        corpo.append(linha, exclusao, children);
        details.append(summary, corpo);
        li.append(details);
        return {parentKey, li};
      }
      // Monta a árvore aplicando o filtro de busca por nome (setor, grupo ou subgrupo).
      function montar(termo = '') {
        const digitado = termo.trim().toLowerCase();
        // Filtra apenas a partir da terceira letra; com menos que isso a árvore fica completa.
        const alvo = digitado.length >= 3 ? digitado : '';
        const bate = nome => String(nome).toLowerCase().includes(alvo);
        const subsDoGrupo = g => subs.filter(x => x.grupoId === g.id);
        const gruposDoSetor = s => groups.filter(g => g.setorId === s.id);
        const grupoVisivel = (g, setorBate) => setorBate || bate(g.nome) || subsDoGrupo(g).some(x => bate(x.nome));
        const setoresVisiveis = sectors.filter(s => bate(s.nome) || gruposDoSetor(s).some(g => grupoVisivel(g, false)));
        const gruposVisiveis = groups.filter(g => {
          const s = sectors.find(x => x.id === g.setorId), setorBate = s ? bate(s.nome) : false;
          return setorBate || grupoVisivel(g, setorBate);
        });
        const subsVisiveis = subs.filter(x => {
          const g = groups.find(y => y.id === x.grupoId);
          const s = g ? sectors.find(z => z.id === g.setorId) : null;
          return Boolean(g) && (bate(s?.nome ?? '') || bate(g.nome) || bate(x.nome));
        });
        lists.clear();
        tree.replaceChildren();
        const nodes = [
          ...setoresVisiveis.map(s => add(s, 'setores', null, 'grupos', 'Novo grupo', {setorId:s.id})),
          ...gruposVisiveis.map(g => add(g, 'grupos', `setores/${g.setorId}`, 'subgrupos', 'Novo subgrupo', {grupoId:g.id, paiId:null})),
          ...subsVisiveis.map(s => add(s, 'subgrupos', `grupos/${s.grupoId}`))
        ];
        for (const {parentKey, li} of nodes) (parentKey === null ? tree : lists.get(parentKey)?.children)?.append(li);
        if (alvo && !setoresVisiveis.length) {
          const vazio = el('li', 'Nenhum setor encontrado.');
          vazio.className = 'hierarquia-vazio';
          tree.append(vazio);
        }
      }
      busca.addEventListener('input', () => montar(busca.value));
      montar('');
    }
    function users([sectors, rows], pagina = 1) {
      const editor = el('div'), list = el('div');
      list.className = 'usuarios-registro';
      const names = new Map(sectors.map(s => [s.id, s.nome]));
      // Só o superadministrador vê o perfil Administrador: o administrador comum cadastra e edita apenas Gestor e Colaborador.
      const perfis = superAdmin ? ['Colaborador', 'Gestor', 'Administrador'] : ['Colaborador', 'Gestor'];
      function edit(row) {
        const form = el('form');
        form.className = 'form-usuario';
        form.append(el('h3', row ? 'Editar usuário' : 'Cadastrar usuário'));
        const email = field(form, 'E-mail', 'email', 'email', row?.email);
        email.maxLength = 254;
        const password = row ? null : field(form, 'Senha', 'senha', 'password');
        if (password) {
          password.minLength = 6;
          password.maxLength = 256;
          password.autocomplete = 'new-password';
        }
        const role = field(form, 'Perfil', 'perfil', 'select');
        for (const p of perfis) role.add(new Option(p, p));
        role.value = row?.perfil ?? 'Colaborador';
        // O setor é obrigatório no cadastro e na edição: não é permitido gravar usuário sem setor.
        const sector = field(form, 'Setor', 'setorId', 'select');
        sector.add(new Option('Selecione o setor', ''));
        for (const s of sectors) sector.add(new Option(s.nome, s.id));
        sector.value = row?.setorId ?? '';
        const syncSetor = () => sector.setCustomValidity(sector.value ? '' : 'Selecione um setor.');
        syncSetor();
        sector.addEventListener('change', syncSetor);
        let selectedBases;
        // Na edicao o formulario abre em um modal; no cadastro ele permanece embutido no painel.
        const modal = row ? el('dialog') : null;
        if (modal) modal.className = 'modal-usuario';
        const destino = modal ?? editor;
        destino.replaceChildren(form);
        // As bases fazem parte do mesmo formulario e do mesmo botao Salvar: no cadastro vao no POST
        // e na edicao numa rota exclusiva do superadministrador (o administrador comum nao as altera).
        if (!row || superAdmin) {
          const group = el('fieldset'), opcoes = el('div');
          group.className = 'campo-bases';
          opcoes.className = 'bases-opcoes';
          group.append(el('legend', row ? 'Bases de ' + row.email : 'Bases (selecione pelo menos uma)'), opcoes);
          for (const base of sessao.bases ?? []) {
            const label = el('label'), input = el('input');
            input.type = 'checkbox'; input.value = base.id;
            input.checked = row?.bases?.some(b => String(b.id) === String(base.id)) ?? false;
            label.append(input, ' ' + base.nome); opcoes.append(label);
          }
          form.append(group);
          selectedBases = () => Array.from(group.querySelectorAll('input:checked'), input => Number(input.value));
          const first = group.querySelector('input');
          if (first) {
            const sync = () => first.setCustomValidity(selectedBases().length ? '' : 'Selecione pelo menos uma base.');
            sync(); group.addEventListener('change', sync);
          }
        }
        // Na edicao do superadministrador as bases sao gravadas logo apos os dados, com o mesmo botao Salvar.
        const salvarBases = row && superAdmin ? () => api(`usuarios/${encodeURIComponent(row.id)}/bases`, 'PUT', {bases:selectedBases()}) : null;
        // Alteracoes nao salvas: guarda o estado inicial do formulario para comparar na hora de sair.
        const estado = () => JSON.stringify([email.value, role.value, sector.value, selectedBases?.() ?? null]);
        const inicial = estado();
        // Libera a saida quando nada mudou ou quando o usuario confirma que quer sair sem salvar.
        const confirmarSaida = () => estado() === inicial || confirm('Há alterações que ainda não foram salvas. Deseja sair sem salvar?');
        save(form, row ? `usuarios/${row.id}` : 'usuarios', row ? 'PUT' : 'POST', () => ({email:email.value.trim(), perfil:role.value,
          setorId:sector.value ? Number(sector.value) : null, ...(password ? {senha:password.value, bases:selectedBases()} : {})}), row ? () => modal.close() : null, salvarBases);
        if (modal) {
          const fechar = button('', () => { if (confirmarSaida()) modal.close(); });
          fechar.className = 'fechar-modal';
          fechar.setAttribute('aria-label', 'Fechar');
          fechar.title = 'Fechar';
          fechar.innerHTML = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6 18 18M18 6 6 18"/></svg>';
          form.prepend(fechar);
          // O Esc dispara cancel antes de fechar: cancelar o evento mantem o modal aberto.
          modal.addEventListener('cancel', event => { if (!confirmarSaida()) event.preventDefault(); });
          modal.addEventListener('close', () => modal.remove());
          panel.append(modal);
          modal.showModal();
        } else {
          alteracoesPendentes = confirmarSaida;
          definirIcone(true);
        }
      }
      const cabecalhoUsuarios = el('div');
      cabecalhoUsuarios.className = 'titulo-usuarios';
      // Busca local: filtra os usuários já carregados por nome, e-mail, perfil, setor ou base.
      const busca = el('input');
      busca.type = 'search';
      busca.className = 'busca-usuarios';
      busca.placeholder = 'Buscar usuário';
      busca.setAttribute('aria-label', 'Buscar usuário');
      // Mesmo campo de busca da Biblioteca: a lupa fica dentro do campo.
      const campoBusca = el('div');
      campoBusca.className = 'campo-busca-usuarios';
      const lupa = button('', () => busca.focus());
      lupa.className = 'botao-busca-usuarios';
      lupa.setAttribute('aria-label', 'Buscar usuário');
      lupa.title = 'Buscar usuário';
      lupa.innerHTML = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/></svg>';
      campoBusca.append(busca, lupa);
      // Preenchido pelo formulario aberto no painel: confirma antes de descartar alteracoes nao salvas.
      let alteracoesPendentes = null;
      const novo = button('', () => {
        if (!editor.childElementCount) return edit();
        if (alteracoesPendentes && !alteracoesPendentes()) return;
        editor.replaceChildren();
        definirIcone(false);
      });
      novo.className = 'botao-novo-usuario';
      novo.innerHTML = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14"/><path class="traco-mais" d="M12 5v14"/></svg>';
      function definirIcone(aberto) {
        novo.classList.toggle('aberto', aberto);
        const rotulo = aberto ? 'Fechar formulário' : 'Cadastrar usuário';
        novo.setAttribute('aria-label', rotulo);
        novo.title = rotulo;
      }
      definirIcone(false);
      cabecalhoUsuarios.append(novo, el('h3', 'Usuários cadastrados'), campoBusca);
      const paginacaoBox = el('div');
      paginacaoBox.className = 'usuarios-paginacao';
      panel.append(editor, cabecalhoUsuarios, list, paginacaoBox);
      let termo = '', paginaAtual = pagina;
      const desenhar = () => {
        const digitado = termo.trim().toLowerCase();
        // Filtra apenas a partir da terceira letra; com menos que isso a lista fica completa.
        const alvo = digitado.length >= 3 ? digitado : '';
        const filtradas = alvo ? rows.filter(row => [row.nomePreferido, row.email, row.perfil, names.get(row.setorId), ...(row.bases ?? []).map(b => b.nome)].filter(Boolean).join(' ').toLowerCase().includes(alvo)) : rows;
        // Mesma paginacao da Lixeira e da Auditoria: 15 linhas por pagina.
        const total = filtradas.length;
        const visiveis = filtradas.slice((paginaAtual - 1) * 15, paginaAtual * 15);
        list.replaceChildren();
        if (!total) {
          const vazio = el('p', alvo ? 'Nenhum usuário encontrado.' : 'Nenhum usuário cadastrado.');
          vazio.className = 'usuarios-vazio';
          list.append(vazio);
        } else {
          const table = el('table');
          const header = table.createTHead().insertRow();
          for (const title of ['Usuário', 'Perfil', 'Setor', 'Bases', 'Ações']) header.append(el('th', title));
          const body = table.createTBody();
          for (const row of visiveis) {
            const line = body.insertRow();
            const identidade = line.insertCell();
            identidade.className = 'usuario-identidade';
            const nome = el('span', row.nomePreferido || 'Nome pendente');
            nome.className = 'usuario-nome';
            const endereco = el('span', row.email);
            endereco.className = 'usuario-email';
            identidade.append(nome, endereco);
            const perfil = el('span', row.perfil);
            perfil.className = 'usuario-tag usuario-tag-perfil';
            line.insertCell().append(perfil);
            const setor = el('span', names.get(row.setorId) ?? 'Sem setor');
            setor.className = 'usuario-tag';
            line.insertCell().append(setor);
            const bases = el('span', row.bases?.length ? row.bases.map(b => b.nome).join(', ') : 'Sem base');
            bases.className = 'usuario-tag';
            line.insertCell().append(bases);
            const celulaAcoes = line.insertCell();
            const acoes = el('div');
            acoes.className = 'usuario-acoes';
            // Contas de administrador ficam sob o superadministrador: o administrador comum não as edita.
            if (superAdmin || row.perfil !== 'Administrador') {
              const editar = button('', () => edit(row));
              const rotuloEditar = 'Editar ' + (row.nomePreferido || row.email);
              const textoEditar = el('span', 'Editar');
              textoEditar.className = 'usuario-acao-rotulo';
              editar.append(svg('m4 16-1 5 5-1L21 7l-4-4Zm10-10 4 4'), textoEditar);
              editar.setAttribute('aria-label', rotuloEditar);
              editar.title = rotuloEditar;
              acoes.append(editar);
            }
            // O administrador comum também exclui gestores e colaboradores; contas de administrador seguem restritas ao superadministrador.
            if ((superAdmin || row.perfil !== 'Administrador') && row.contaProtegida === false && sessao.id != null && row.id != null && String(row.id) !== String(sessao.id)) {
              const remove = button('', async () => {
                const email = row.email?.trim();
                if (!email || window.prompt(`Para excluir ${row.nomePreferido || email}, digite o e-mail ${email}:`)?.trim() !== email) return;
                remove.disabled = true;
                const version = revision;
                try {
                  await api(`usuarios/${encodeURIComponent(row.id)}`, 'DELETE');
                  if (version === revision && mounted()) { notice('Usuário excluído.'); await load(1); }
                } catch (err) { if (version === revision && mounted()) report(err); }
                finally { remove.disabled = false; }
              });
              remove.className = 'usuario-excluir';
              const rotuloExcluir = 'Excluir ' + row.email;
              const textoExcluir = el('span', 'Excluir');
              textoExcluir.className = 'usuario-acao-rotulo';
              remove.append(svg('M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3'), textoExcluir);
              remove.setAttribute('aria-label', rotuloExcluir);
              remove.title = rotuloExcluir;
              acoes.append(remove);
            }
            celulaAcoes.append(acoes);
          }
          list.append(table);
        }
        paginacaoBox.replaceChildren();
        const paginacao = window.criarPaginacao({ pagina: paginaAtual, total, aoIr: n => { paginaAtual = n; desenhar(); } });
        if (paginacao) paginacaoBox.append(paginacao);
      };
      busca.addEventListener('input', () => { termo = busca.value; paginaAtual = 1; desenhar(); });
      desenhar();
    }
    function audit({registros, total, dias}, pagina) {
      const preencher = (campo, filtro) => {
        const atual = campo.value;
        campo.replaceChildren(new Option('Selecione', ''));
        for (const dia of dias ?? []) if (filtro(dia)) campo.add(new Option(dia.split('-').reverse().join('/'), dia));
        campo.value = Array.from(campo.options).some(opcao => opcao.value === atual) ? atual : '';
      };
      const periodo = (form, obrigatorio, valores) => {
        const criar = rotulo => {
          const campo = el('select');
          campo.required = obrigatorio;
          const label = el('label', rotulo + ' ');
          label.append(campo);
          form.append(label);
          return campo;
        };
        const de = criar('De'), ate = criar('Até');
        de.addEventListener('change', () => preencher(ate, dia => !de.value || dia >= de.value));
        ate.addEventListener('change', () => preencher(de, dia => !ate.value || dia <= ate.value));
        preencher(de, () => true);
        preencher(ate, () => true);
        de.value = valores.de;
        ate.value = valores.ate;
        return {de, ate};
      };
      const bloco = (titulo, d, classe) => {
        const form = el('form'), cabeca = el('strong');
        form.className = 'auditoria-bloco ' + classe;
        cabeca.append(svg(d), titulo);
        form.append(cabeca);
        return form;
      };
      const busca = bloco('Filtrar registros', 'M4 5h16l-6.5 8v6l-3 2v-8z', 'filtro');
      const filtro = periodo(busca, false, filtroAuditoria);
      const aplicar = el('button', 'Filtrar');
      aplicar.type = 'submit';
      busca.append(aplicar);
      busca.addEventListener('submit', event => {
        event.preventDefault();
        filtroAuditoria = {de:filtro.de.value, ate:filtro.ate.value};
        load(2, 1);
      });
      const paineis = el('div');
      paineis.className = 'auditoria-paineis';
      paineis.append(busca);
      panel.append(paineis);
      const registro = el('div');
      registro.className = 'auditoria-registro';
      if (!registros.length) {
        const vazio = el('p', filtroAuditoria.de || filtroAuditoria.ate ? 'Nenhum registro de auditoria no período selecionado.' : 'Nenhum registro de auditoria nesta página.');
        vazio.className = 'auditoria-vazio';
        registro.append(vazio);
      } else {
        const table = el('table');
        const header = table.createTHead().insertRow();
        for (const title of ['Data e hora', 'Ator', 'Ação', 'Alvo']) header.append(el('th', title));
        const body = table.createTBody();
        for (const {dataHora, ator, acao, alvo} of registros) {
          const line = body.insertRow(), date = new Date(dataHora);
          for (const value of [dataHora && !Number.isNaN(date.getTime()) ? date.toLocaleString('pt-BR') : null, ator, acaoAuditoria(acao), alvo]) line.insertCell().textContent = value ?? '—';
        }
        registro.append(table);
      }
      panel.append(registro);
      const paginacao = window.criarPaginacao({ pagina, total, aoIr: n => load(2, n) });
      if (paginacao) panel.append(paginacao);
    }
    const sections = {
      Hierarquia: { descricao: 'Setores, grupos e subgrupos', icone: 'M9 3h6v5H9zM12 8v4M5 16v-4h14v4M2 16h6v5H2zM16 16h6v5h-6z' },
      Usuários: { descricao: 'Contas e permissões', icone: 'M16 19v-1.5a4.5 4.5 0 0 0-4.5-4.5h-4A4.5 4.5 0 0 0 3 17.5V19M9.75 10a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5M21 19v-1.5a4.5 4.5 0 0 0-3.4-4.35M15.5 3a3.75 3.75 0 0 1 0 7.2' },
      Auditoria: { descricao: 'Registros de auditoria', icone: 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 2h6a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z' }
    };
    function svg(d, size = 20) {
      const ns = 'http://www.w3.org/2000/svg', node = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
      node.setAttribute('viewBox', '0 0 24 24'); node.setAttribute('width', size); node.setAttribute('height', size);
      node.setAttribute('fill', 'none'); node.setAttribute('stroke', 'currentColor'); node.setAttribute('stroke-width', '2');
      node.setAttribute('stroke-linecap', 'round'); node.setAttribute('stroke-linejoin', 'round'); node.setAttribute('aria-hidden', 'true');
      path.setAttribute('d', d); node.append(path);
      return node;
    }
    function icon(d) {
      const box = el('span'); box.className = 'icone-cartao'; box.append(svg(d, 28));
      return box;
    }
    titles.forEach((title, i) => {
      const card = el('button');
      card.type = 'button';
      card.id = `${prefix}-aba-${i}`;
      card.append(icon(sections[title].icone), el('strong', title), el('small', sections[title].descricao));
      card.addEventListener('click', () => load(i));
      menu.append(card);
    });
    function showMenu() {
      revision++;
      active = -1;
      panel.hidden = true;
      menu.hidden = false;
      titulo.textContent = 'Administração';
      voltar.setAttribute('aria-label', 'Voltar para Minha conta');
      onTab(null);
    }
    async function load(i, pagina = 1) {
      const version = ++revision;
      active = i;
      menu.hidden = true;
      panel.hidden = false;
      titulo.textContent = titles[i];
      voltar.setAttribute('aria-label', 'Voltar para Administração');
      onTab(titles[i]);
      panel.setAttribute('aria-label', titles[i]);
      panel.textContent = 'Carregando…';
      const intervalo = [];
      if (filtroAuditoria.de) intervalo.push('de=' + encodeURIComponent(limite(filtroAuditoria.de)));
      if (filtroAuditoria.ate) intervalo.push('ate=' + encodeURIComponent(limite(filtroAuditoria.ate, 1)));
      try {
        const data = i === 2 ? await api(`auditoria?pagina=${pagina}&tz=${-new Date().getTimezoneOffset()}${intervalo.length ? '&' + intervalo.join('&') : ''}`) : await Promise.all((i ? ['setores','usuarios'] : ['hierarquia/setores','hierarquia/grupos','hierarquia/subgrupos']).map(path => api(path)));
        if (version !== revision || !mounted()) return;
        panel.replaceChildren();
        if (i === 2) audit(data, pagina); else if (i === 1) users(data, pagina); else hierarchy(data);
      } catch (err) {
        if (version !== revision || !mounted()) return;
        panel.replaceChildren(el('p', 'Não foi possível carregar os dados.'), button('Tentar novamente', () => load(i, pagina)));
        report(err);
      }
    }
    return titles.includes(initialTab) ? load(titles.indexOf(initialTab)) : showMenu();
  };
})();
