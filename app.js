/* global io, pdfjsLib */
(function () {
  'use strict';

  pdfjsLib.GlobalWorkerOptions.workerSrc =
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

  const STAFF_ROLES = ['estagiaria', 'professora_regente', 'professora_auxiliar', 'cozinha', 'diretora', 'coordenadora_pedagogica', 'secretaria', 'gestor'];
  const CARDAPIO_ROLES = ['cozinha', 'professora_regente', 'professora_auxiliar', 'estagiaria', 'diretora', 'coordenadora_pedagogica', 'gestor'];
  const CARDAPIO_ADMIN_ROLES = ['diretora', 'coordenadora_pedagogica', 'gestor'];
  const CARDAPIO_EDIT_ROLES = ['cozinha', 'secretaria', 'coordenadora_pedagogica', 'gestor'];
  const FIN_MANAGE_ROLES = ['diretora', 'gestor', 'secretaria'];
  const FIN_DELETE_ROLES = ['diretora', 'gestor'];
  const DIRECAO_ROLES = ['diretora', 'coordenadora_pedagogica', 'secretaria', 'gestor'];
  const CALENDARIO_EDIT_ROLES = ['coordenadora_pedagogica', 'gestor'];
  const FORWARD_TARGET_ROLES = ['professora_regente', 'secretaria', 'coordenadora_pedagogica', 'diretora', 'gestor'];
  // Quem pode editar a propria mensagem no chat da turma (nunca responsavel,
  // nunca cozinha).
  const EDIT_MENSAGEM_ROLES = ['professora_regente', 'professora_auxiliar', 'estagiaria', 'diretora', 'coordenadora_pedagogica', 'secretaria', 'gestor'];
  // Quem pode criar enquete DENTRO do chat da turma (a professora que ja esta
  // ali dentro, sem escolher turma nenhuma).
  const POLL_CREATE_ROLES = ['professora_regente', 'professora_auxiliar', 'estagiaria', 'diretora', 'coordenadora_pedagogica', 'secretaria', 'gestor'];
  // Quem pode criar a enquete AVULSA (aba "Enquetes", estilo recado, com
  // escolha de audiencia entre "todo mundo" ou "uma turma especifica") -
  // restrita a Direcao/Gestor porque exige acesso a lista de todas as turmas.
  const ENQUETE_CREATE_ROLES = DIRECAO_ROLES;
  const TURMA_MANAGE_ROLES = DIRECAO_ROLES; // criar, editar (renomear) ou excluir turma
  const AUDIT_DM_ROLES = DIRECAO_ROLES; // consultar qualquer conversa privada (auditoria)
  const RECADO_CREATE_ROLES = DIRECAO_ROLES; // criar recado com ciencia obrigatoria
  // Quem pode confirmar/rejeitar/cancelar reserva da sala da Colonia Z-13
  // (a solicitacao em si e publica, na tela de login, sem precisar de conta).
  const SALA_RESERVA_ROLES = DIRECAO_ROLES;

  const NAV_VIEWS = ['turmas', 'mensagens', 'cardapio', 'financeiro', 'calendario', 'usuarios', 'auditoria', 'recados', 'sala-reservas', 'uniformes', 'familias'];

  const state = {
    user: null,
    turmas: [],
    conversations: [],
    chat: null, // { type: 'turma'|'conversation', id, name, roleBadgeHtml }
    socket: null,
    inviteCode: null,
    inviteTurmaName: null,
    calMonth: new Date(), // mes atualmente exibido no calendario (dia nao importa)
    replyingTo: null, // { id, authorName, snippet } - mensagem da turma que estou respondendo
    myPollVotes: {}, // pollId -> optionId que eu escolhi (cache local pra nao perder o "selecionado" em updates ao vivo)
    recadoQueue: [], // recados pendentes de ciencia, mostrados um de cada vez
    deferOverlays: false, forceOverlay: false, // 'Responder depois' / abrir um item pela aba Recados
    uniformeQueue: [], // criancas com levantamento de uniforme pendente
    enqueteQueue: [], // enquetes pendentes de voto, mostradas um de cada vez (depois dos recados)
    auditoriaConversations: []
  };

  // ------------------------------------------------------------------
  // Helpers
  // ------------------------------------------------------------------
  async function api(url, options) {
    const opts = Object.assign({ headers: {} }, options || {});
    if (opts.body && !(opts.body instanceof FormData)) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    const res = await fetch(url, opts);
    let data = {};
    try { data = await res.json(); } catch (e) { /* no body */ }
    if (!res.ok) throw new Error(data.error || 'Erro inesperado');
    return data;
  }

  function el(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  function fmtBRL(v) {
    return (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  function fmtDateTime(iso) {
    const d = new Date(iso.replace(' ', 'T') + 'Z');
    return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  function todayStr() {
    const d = new Date();
    return d.toISOString().slice(0, 10);
  }

  function roleBadge(role, label) {
    return `<span class="role-badge role-${role}">${label}</span>`;
  }

  // Retorna a foto de perfil (se tiver) ou um circulo com a inicial do nome
  function avatarHtml(user, sizeClass) {
    const cls = sizeClass ? ` ${sizeClass}` : '';
    if (user && user.avatarUrl) {
      return `<img class="avatar-img${cls}" src="${user.avatarUrl}" alt="" />`;
    }
    const letter = user && user.name ? user.name.trim().charAt(0).toUpperCase() : '?';
    return `<div class="avatar-fallback${cls}">${escapeHtml(letter)}</div>`;
  }

  function escapeHtml(s) {
    return (s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ------------------------------------------------------------------
  // Modal / Viewer
  // ------------------------------------------------------------------
  function openModal(innerHtml) {
    closeModal();
    const backdrop = el(`<div class="modal-backdrop"><div class="modal">${innerHtml}</div></div>`);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeModal(); });
    document.getElementById('modal-root').appendChild(backdrop);
    return backdrop;
  }
  function closeModal() {
    document.getElementById('modal-root').innerHTML = '';
  }

  // ------------------------------------------------------------------
  // Botao de "mostrar/ocultar senha" (olhinho) em qualquer campo de senha,
  // inclusive os criados dentro de modais (delegacao de evento no
  // document, assim funciona sem precisar religar o clique toda vez que
  // um modal novo com campo de senha e aberto).
  // ------------------------------------------------------------------
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.toggle-password-btn');
    if (!btn) return;
    const input = document.getElementById(btn.dataset.toggleFor);
    if (!input) return;
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    btn.textContent = showing ? '👁️' : '🙈';
    btn.title = showing ? 'Mostrar senha' : 'Ocultar senha';
  });

  function openViewer(innerHtml) {
    closeViewer();
    const v = el(`<div class="viewer-backdrop">
      <div class="viewer-topbar"><button id="viewer-close">Fechar ✕</button></div>
      <div class="viewer-body">${innerHtml}</div>
      <div class="viewer-note">Conteudo apenas para visualizacao dentro do aplicativo.</div>
    </div>`);
    v.addEventListener('contextmenu', (e) => e.preventDefault());
    v.querySelector('#viewer-close').addEventListener('click', closeViewer);
    document.getElementById('viewer-root').appendChild(v);
  }
  function closeViewer() {
    document.getElementById('viewer-root').innerHTML = '';
  }

  function openImageViewer(url) {
    openViewer(`<img src="${url}" oncontextmenu="return false" draggable="false" />`);
  }

  async function openPdfViewer(url) {
    openViewer(`<div id="pdf-pages" style="display:flex;flex-direction:column;gap:14px;align-items:center;"></div>`);
    const container = document.getElementById('pdf-pages');
    try {
      const res = await fetch(url, { credentials: 'same-origin' });
      const buf = await res.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const viewport = page.getViewport({ scale: 1.3 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.oncontextmenu = () => false;
        container.appendChild(canvas);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      }
    } catch (err) {
      container.innerHTML = '<p style="color:#fff">Nao foi possivel abrir o PDF.</p>';
    }
  }

  // ------------------------------------------------------------------
  // Auth screen
  // ------------------------------------------------------------------
  const authScreen = document.getElementById('auth-screen');
  const appScreen = document.getElementById('app-screen');
  const tabLogin = document.getElementById('tab-login');
  const tabRegister = document.getElementById('tab-register');
  const formLogin = document.getElementById('form-login');
  const formRegister = document.getElementById('form-register');

  tabLogin.addEventListener('click', () => switchAuthTab('login'));
  tabRegister.addEventListener('click', () => switchAuthTab('register'));

  function switchAuthTab(which) {
    tabLogin.classList.toggle('active', which === 'login');
    tabRegister.classList.toggle('active', which === 'register');
    formLogin.classList.toggle('hidden', which !== 'login');
    formRegister.classList.toggle('hidden', which !== 'register');
  }

  const regRole = document.getElementById('reg-role');
  regRole.addEventListener('change', updateRegisterFieldsVisibility);
  function updateRegisterFieldsVisibility() {
    const role = regRole.value;
    document.getElementById('reg-staffcode-field').classList.toggle('hidden', role === 'pai');
    document.getElementById('reg-childname-field').classList.toggle('hidden', role !== 'pai');
  }
  updateRegisterFieldsVisibility();

  document.getElementById('btn-forgot-password').addEventListener('click', () => {
    openModal(`
      <h3>Esqueceu sua senha?</h3>
      <p style="font-size:14px;color:#444;line-height:1.5">
        Por enquanto a redefinicao nao e automatica. Peca para a <b>Diretora</b>,
        <b>Coordenadora Pedagogica</b>, <b>Secretaria</b> ou o <b>Gestor</b> da creche
        redefinir sua senha para voce: eles conseguem fazer isso dentro do app,
        na aba <b>"Usuarios"</b>, e depois te avisam a senha nova.
      </p>
      <div class="modal-actions"><button class="btn" id="close-forgot-pw">Entendi</button></div>
    `);
    document.getElementById('close-forgot-pw').addEventListener('click', closeModal);
  });

  // ------------------------------------------------------------------
  // Reserva da sala - Colonia de Pescadores Z-13 (tela publica, sem login)
  // ------------------------------------------------------------------
  const salaPublicaScreen = document.getElementById('sala-publica-screen');
  document.getElementById('btn-colonia-z13').addEventListener('click', () => {
    authScreen.classList.add('hidden');
    salaPublicaScreen.classList.remove('hidden');
    loadSalaReservasPublicas();
  });
  document.getElementById('btn-sala-publica-voltar').addEventListener('click', () => {
    salaPublicaScreen.classList.add('hidden');
    authScreen.classList.remove('hidden');
  });
  document.getElementById('btn-sala-publica-solicitar').addEventListener('click', openSalaReservaSolicitarModal);

  function salaReservaTipoLabel(tipo) { return tipo === 'aluguel' ? 'Aluguel' : 'Empréstimo'; }

  function salaReservaPeriodoLabel(r) {
    const data = r.startDate === r.endDate
      ? fmtDateBRShort(r.startDate)
      : `${fmtDateBRShort(r.startDate)} a ${fmtDateBRShort(r.endDate)}`;
    return `${data}, ${r.startTime} às ${r.endTime}`;
  }

  // Data de hoje (AAAA-MM-DD) no relogio do aparelho
  function salaHojeStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function fmtDateBRShort(iso) {
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }

  function mesLabelFromDateStr(iso) {
    const [y, m] = iso.split('-').map(Number);
    const nomes = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
    return `${nomes[m - 1]} de ${y}`;
  }

  // Agrupa uma lista de reservas por "AAAA-MM" do start_date, mantendo a
  // ordem cronologica dos grupos e das reservas dentro de cada grupo.
  function agruparSalaReservasPorMes(reservas) {
    const grupos = new Map();
    reservas.forEach((r) => {
      const key = r.startDate.slice(0, 7);
      if (!grupos.has(key)) grupos.set(key, []);
      grupos.get(key).push(r);
    });
    return [...grupos.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }

  // ------------------------------------------------------------------
  // Agenda mensal da sala (grade de dias/semanas) - usada na tela publica e na gestao
  // ------------------------------------------------------------------
  const salaAgendaState = {};
  function isoFromDate(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function renderSalaAgenda(containerId, reservas, adminMode) {
    const box = document.getElementById(containerId);
    if (!box) return;
    const hojeStr = salaHojeStr();
    let st = salaAgendaState[containerId];
    if (!st) {
      const now = new Date();
      st = salaAgendaState[containerId] = { y: now.getFullYear(), m: now.getMonth(), sel: hojeStr };
    }
    st.reservas = reservas; st.admin = !!adminMode;

    // dia -> reservas daquele dia (cobre reservas de varios dias)
    const byDay = new Map();
    reservas.forEach((r) => {
      const d = new Date(r.startDate + 'T12:00:00'); const end = new Date(r.endDate + 'T12:00:00');
      for (let n = 0; d <= end && n < 62; n++, d.setDate(d.getDate() + 1)) {
        const k = isoFromDate(d);
        if (!byDay.has(k)) byDay.set(k, []);
        byDay.get(k).push(r);
      }
    });

    const nomesMes = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
    const primeiro = new Date(st.y, st.m, 1);
    const diasNoMes = new Date(st.y, st.m + 1, 0).getDate();
    const offset = primeiro.getDay();
    let cells = '';
    for (let i = 0; i < offset; i++) cells += '<div class="sala-ag-cell sala-ag-empty"></div>';
    for (let d = 1; d <= diasNoMes; d++) {
      const iso = `${st.y}-${String(st.m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const rs = (byDay.get(iso) || []).slice().sort((a, b) => a.startTime.localeCompare(b.startTime));
      const passado = iso < hojeStr;
      const conf = rs.filter(r => r.status === 'confirmado').length;
      const pend = rs.filter(r => r.status === 'pendente').length;
      let cls = 'sala-ag-cell';
      if (passado) cls += ' passado';
      else if (conf) cls += ' ocupado';
      else if (pend) cls += ' pendente';
      else cls += ' livre';
      if (iso === hojeStr) cls += ' hoje';
      if (iso === st.sel) cls += ' sel';
      const chips = rs.slice(0, 2).map(r => `<span class="sala-ag-chip ${r.status === 'pendente' ? 'pend' : 'conf'}">${escapeHtml(r.startTime)}</span>`).join('');
      const mais = rs.length > 2 ? `<span class="sala-ag-mais">+${rs.length - 2}</span>` : '';
      cells += `<div class="${cls}" data-iso="${iso}"><span class="sala-ag-num">${d}</span>${chips}${mais}</div>`;
    }
    const dow = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(s => `<div class="sala-ag-dow">${s}</div>`).join('');

    // detalhe do dia escolhido
    let detalhe = '';
    if (st.sel) {
      const rs = (byDay.get(st.sel) || []).slice().sort((a, b) => a.startTime.localeCompare(b.startTime));
      const dt = new Date(st.sel + 'T12:00:00');
      const nomeDia = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'][dt.getDay()];
      let corpo;
      if (!rs.length) {
        corpo = st.sel < hojeStr ? '<div class="sala-ag-livre-msg" style="color:#888">Sem reservas neste dia.</div>' : '<div class="sala-ag-livre-msg">✔ Dia livre - nenhuma reserva.</div>';
      } else {
        corpo = rs.map(r => `<div class="sala-ag-item ${r.status === 'pendente' ? 'pend' : 'conf'}">
          <b>${escapeHtml(r.entityName)}</b> <span class="sala-reserva-tipo-badge tipo-${r.tipo}">${salaReservaTipoLabel(r.tipo)}</span>
          ${r.status === 'pendente' ? '<span class="sala-ag-pend-tag">aguardando confirmação</span>' : ''}
          <div class="sala-reserva-periodo">${r.startTime} às ${r.endTime}${r.startDate !== r.endDate ? ' · ' + salaReservaPeriodoLabel(r).split(',')[0] : ''}</div>
        </div>`).join('');
      }
      detalhe = `<div class="sala-ag-detalhe"><h4>${nomeDia}, ${fmtDateBRShort(st.sel)}</h4>${corpo}</div>`;
    }

    box.innerHTML = `<div class="sala-ag">
      <div class="sala-ag-head">
        <button type="button" class="btn ghost" data-nav="-1">‹</button>
        <b>${nomesMes[st.m]} de ${st.y}</b>
        <button type="button" class="btn ghost" data-nav="1">›</button>
      </div>
      <div class="sala-ag-grid">${dow}${cells}</div>
      <div class="sala-ag-legenda">
        <span><i class="lg livre"></i>Livre</span>
        <span><i class="lg ocupado"></i>Ocupado</span>
        ${adminMode ? '<span><i class="lg pendente"></i>Pendente</span>' : ''}
        <span><i class="lg passado"></i>Já passou</span>
      </div>
      ${detalhe}
    </div>`;
    box.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => {
      st.m += Number(b.dataset.nav);
      if (st.m < 0) { st.m = 11; st.y -= 1; } else if (st.m > 11) { st.m = 0; st.y += 1; }
      renderSalaAgenda(containerId, st.reservas, st.admin);
    }));
    box.querySelectorAll('[data-iso]').forEach((c) => c.addEventListener('click', () => {
      st.sel = c.dataset.iso;
      renderSalaAgenda(containerId, st.reservas, st.admin);
    }));
  }

  async function loadSalaReservasPublicas() {
    const list = document.getElementById('sala-publica-list');
    list.innerHTML = '<div class="empty-state">Carregando...</div>';
    try {
      const data = await api('/api/sala-reservas/public');
      data.reservas = data.reservas.filter(r => r.endDate >= salaHojeStr()); // datas passadas nao aparecem mais
      renderSalaAgenda('sala-publica-agenda', data.reservas, false);
      if (!data.reservas.length) {
        list.innerHTML = '<div class="empty-state">Nenhuma reserva confirmada por enquanto.</div>';
        return;
      }
      const grupos = agruparSalaReservasPorMes(data.reservas);
      list.innerHTML = '';
      grupos.forEach(([mesKey, reservas]) => {
        const bloco = el(`<div class="sala-reserva-mes-bloco">
          <h4>${mesLabelFromDateStr(mesKey + '-01')}</h4>
          <div class="sala-reserva-rows"></div>
        </div>`);
        const rowsWrap = bloco.querySelector('.sala-reserva-rows');
        reservas.forEach((r) => {
          rowsWrap.appendChild(el(`
            <div class="sala-reserva-row">
              <div>
                <b>${escapeHtml(r.entityName)}</b>
                <span class="sala-reserva-tipo-badge tipo-${r.tipo}">${salaReservaTipoLabel(r.tipo)}</span>
              </div>
              <div class="sala-reserva-periodo">${salaReservaPeriodoLabel(r)}</div>
            </div>
          `));
        });
        list.appendChild(bloco);
      });
    } catch (err) {
      list.innerHTML = `<div class="empty-state">Erro ao carregar: ${escapeHtml(err.message)}</div>`;
    }
  }

  function openSalaReservaSolicitarModal() {
    const modal = openModal(`
      <h3>Solicitar reserva da sala</h3>
      <p style="font-size:13px;color:#666;margin:-4px 0 12px">
        O pedido so fica confirmado depois que alguem da Direcao da creche autorizar. Voce pode conferir mais tarde nesta mesma tela se ja foi confirmado.
      </p>
      <div class="field"><label>Seu nome</label><input type="text" id="sala-req-nome" maxlength="150" /></div>
      <div class="field"><label>Telefone para contato (opcional)</label><input type="tel" id="sala-req-telefone" placeholder="(11) 91234-5678" /></div>
      <div class="field"><label>Para qual entidade/grupo é a reserva</label><input type="text" id="sala-req-entidade" maxlength="150" placeholder="Ex: Colônia de Pescadores Z-13, AABB, etc." /></div>
      <div class="field">
        <label>É empréstimo ou aluguel?</label>
        <select id="sala-req-tipo">
          <option value="emprestimo">Empréstimo (sem custo)</option>
          <option value="aluguel">Aluguel</option>
        </select>
      </div>
      <div class="field-row">
        <div class="field"><label>Data início</label><input type="date" id="sala-req-data-inicio" /></div>
        <div class="field"><label>Data fim</label><input type="date" id="sala-req-data-fim" /></div>
      </div>
      <div class="field-row">
        <div class="field"><label>Horário início</label><input type="time" id="sala-req-hora-inicio" /></div>
        <div class="field"><label>Horário fim</label><input type="time" id="sala-req-hora-fim" /></div>
      </div>
      <div class="field" style="display:flex;align-items:center;gap:8px;flex-direction:row">
        <input type="checkbox" id="sala-req-repetir" style="width:auto" />
        <label style="margin:0" for="sala-req-repetir">Repetir semanalmente (ex: todos os sábados)</label>
      </div>
      <div class="field hidden" id="sala-req-repetir-ate-field">
        <label>Repetir até esta data (inclusive)</label>
        <input type="date" id="sala-req-repetir-ate" />
      </div>
      <div class="error-msg" id="sala-req-error"></div>
      <div class="modal-actions">
        <button class="btn" id="sala-req-cancelar">Cancelar</button>
        <button class="btn primary" id="sala-req-enviar">Enviar solicitação</button>
      </div>
    `);
    const hoje = todayStr();
    modal.querySelector('#sala-req-data-inicio').value = hoje;
    modal.querySelector('#sala-req-data-fim').value = hoje;
    modal.querySelector('#sala-req-repetir').addEventListener('change', (e) => {
      modal.querySelector('#sala-req-repetir-ate-field').classList.toggle('hidden', !e.target.checked);
    });
    modal.querySelector('#sala-req-cancelar').addEventListener('click', closeModal);
    modal.querySelector('#sala-req-enviar').addEventListener('click', async () => {
      const errorEl = modal.querySelector('#sala-req-error');
      errorEl.textContent = '';
      const repetirAtivo = modal.querySelector('#sala-req-repetir').checked;
      const body = {
        requesterName: modal.querySelector('#sala-req-nome').value.trim(),
        requesterPhone: modal.querySelector('#sala-req-telefone').value.trim(),
        entityName: modal.querySelector('#sala-req-entidade').value.trim(),
        tipo: modal.querySelector('#sala-req-tipo').value,
        startDate: modal.querySelector('#sala-req-data-inicio').value,
        endDate: modal.querySelector('#sala-req-data-fim').value,
        startTime: modal.querySelector('#sala-req-hora-inicio').value,
        endTime: modal.querySelector('#sala-req-hora-fim').value,
        repeat: repetirAtivo ? { enabled: true, until: modal.querySelector('#sala-req-repetir-ate').value } : { enabled: false }
      };
      try {
        const resultado = await api('/api/sala-reservas', { method: 'POST', body });
        closeModal();
        openModal(`
          <h3>Solicitação enviada!</h3>
          <p style="font-size:14px;color:#444;line-height:1.5">
            ${resultado.count > 1 ? `Foram enviadas ${resultado.count} datas de uma vez (repetição semanal).` : 'Sua solicitação foi enviada.'}
            Assim que alguém da Direção da creche autorizar, a reserva aparece na lista de "Datas já reservadas" aqui nesta mesma tela.
          </p>
          <div class="modal-actions"><button class="btn" id="sala-req-ok">Entendi</button></div>
        `);
        document.getElementById('sala-req-ok').addEventListener('click', () => { closeModal(); loadSalaReservasPublicas(); });
      } catch (err) {
        errorEl.textContent = err.message;
      }
    });
  }

  formLogin.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('login-error');
    errBox.textContent = '';
    try {
      const data = await api('/api/login', {
        method: 'POST',
        body: {
          phone: document.getElementById('login-phone').value,
          password: document.getElementById('login-password').value
        }
      });
      await onAuthSuccess(data.user);
    } catch (err) {
      errBox.textContent = err.message;
    }
  });

  formRegister.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('register-error');
    errBox.textContent = '';
    try {
      const data = await api('/api/register', {
        method: 'POST',
        body: {
          name: document.getElementById('reg-name').value,
          phone: document.getElementById('reg-phone').value,
          password: document.getElementById('reg-password').value,
          role: regRole.value,
          staffCode: document.getElementById('reg-staffcode').value
        }
      });
      await onAuthSuccess(data.user, document.getElementById('reg-childname').value);
    } catch (err) {
      errBox.textContent = err.message;
    }
  });

  async function onAuthSuccess(user, childNameForInvite) {
    state.user = user;
    state.prefillChildName = childNameForInvite || null;
    startApp();
  }

  document.getElementById('btn-logout').addEventListener('click', async () => {
    await api('/api/logout', { method: 'POST' });
    location.href = '/';
  });

  // ------------------------------------------------------------------
  // Perfil / foto de perfil
  // ------------------------------------------------------------------
  function updateTopbarAvatar() {
    const img = document.getElementById('user-avatar-img');
    const fallback = document.getElementById('user-avatar-fallback');
    if (state.user.avatarUrl) {
      img.src = state.user.avatarUrl;
      img.classList.remove('hidden');
      fallback.classList.add('hidden');
    } else {
      img.classList.add('hidden');
      fallback.classList.remove('hidden');
      fallback.textContent = state.user.name ? state.user.name.trim().charAt(0).toUpperCase() : '?';
    }
  }

  document.getElementById('btn-profile').addEventListener('click', () => {
    const modal = openModal(`
      <h3>Meu perfil</h3>
      <div class="avatar-upload-wrap">
        ${avatarHtml(state.user)}
        <div>
          <input type="file" id="avatar-input" accept="image/png,image/jpeg,image/webp" class="hidden" />
          <button class="btn secondary" id="btn-change-avatar">Trocar foto</button>
        </div>
      </div>
      <p style="font-size:13px;color:#666;text-align:center">
        <b>${escapeHtml(state.user.name)}</b><br/>
        ${roleBadge(state.user.role, state.user.roleLabel)}<br/>
        Telefone: ${escapeHtml(state.user.phone || '')}
      </p>
      <div class="error-msg" id="avatar-error"></div>
      <div class="modal-actions"><button class="btn" id="close-profile">Fechar</button></div>
    `);
    document.getElementById('close-profile').addEventListener('click', closeModal);
    const avatarInput = document.getElementById('avatar-input');
    document.getElementById('btn-change-avatar').addEventListener('click', () => avatarInput.click());
    avatarInput.addEventListener('change', async () => {
      const file = avatarInput.files[0];
      if (!file) return;
      try {
        const fd = new FormData();
        fd.append('avatar', file);
        const data = await api('/api/me/avatar', { method: 'POST', body: fd });
        state.user.avatarUrl = data.avatarUrl;
        updateTopbarAvatar();
        closeModal();
      } catch (err) {
        document.getElementById('avatar-error').textContent = err.message;
      }
    });
  });

  // ------------------------------------------------------------------
  // Boot / invite detection
  // ------------------------------------------------------------------
  async function boot() {
    const params = new URLSearchParams(location.search);
    const invite = params.get('invite');
    if (invite) {
      state.inviteCode = invite;
      try {
        const data = await api('/api/turmas/invite/' + invite);
        state.inviteTurmaName = data.turma.name;
        const banner = document.getElementById('invite-banner');
        banner.textContent = `Voce foi convidado(a) para a turma "${data.turma.name}". Entre ou cadastre-se como responsavel para participar.`;
        banner.classList.remove('hidden');
        document.getElementById('join-hint').textContent = 'Apos entrar/cadastrar, voce sera adicionado(a) automaticamente a turma.';
        regRole.value = 'pai';
        updateRegisterFieldsVisibility();
        switchAuthTab('register');
      } catch (err) {
        document.getElementById('invite-banner').textContent = 'Este link de convite nao e valido.';
        document.getElementById('invite-banner').classList.remove('hidden');
      }
    }

    try {
      const data = await api('/api/me');
      state.user = data.user;
      startApp();
    } catch (err) {
      authScreen.classList.remove('hidden');
      appScreen.classList.add('hidden');
    }
  }

  // ------------------------------------------------------------------
  // App shell
  // ------------------------------------------------------------------
  async function startApp() {
    authScreen.classList.add('hidden');
    appScreen.classList.remove('hidden');
    document.getElementById('user-name').textContent = state.user.name;
    const badge = document.getElementById('user-role-badge');
    badge.textContent = state.user.roleLabel;
    badge.className = 'role-badge role-' + state.user.role;
    updateTopbarAvatar();
    document.getElementById('btn-new-turma').classList.toggle('hidden', !TURMA_MANAGE_ROLES.includes(state.user.role));
    document.getElementById('btn-new-meal').classList.toggle('hidden', !CARDAPIO_ROLES.includes(state.user.role));
    document.getElementById('btn-new-lancamento').classList.toggle('hidden', !FIN_MANAGE_ROLES.includes(state.user.role));
    document.getElementById('btn-new-evento').classList.toggle('hidden', !CALENDARIO_EDIT_ROLES.includes(state.user.role));
    document.getElementById('nav-usuarios').classList.toggle('hidden', !DIRECAO_ROLES.includes(state.user.role));
    document.getElementById('nav-auditoria').classList.toggle('hidden', !AUDIT_DM_ROLES.includes(state.user.role));
    document.getElementById('recados-admin').classList.toggle('hidden', !RECADO_CREATE_ROLES.includes(state.user.role));
    document.getElementById('nav-sala-reservas').classList.toggle('hidden', !SALA_RESERVA_ROLES.includes(state.user.role));
    document.getElementById('nav-uniformes').classList.toggle('hidden', !DIRECAO_ROLES.includes(state.user.role));
    document.getElementById('nav-familias').classList.toggle('hidden', !DIRECAO_ROLES.includes(state.user.role));
    if (state.user.mustChangePassword) openForcePasswordModal();

    connectSocket();
    setupNav();
    setupPushNotifications();
    document.getElementById('cardapio-date').value = todayStr();
    showView('turmas');
    await handlePendingInvite();
    await loadTurmas();
    await openDeepLinkFromUrl(location.href);
    checkPendingRecados().then(updateUnreadNavBadges);
    refreshNavBadges();
    // confere novidades de tempos em tempos e quando a pessoa volta pro app
    if (!state.navBadgeTimer) {
      state.navBadgeTimer = setInterval(refreshNavBadges, 60000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshNavBadges(); });
    }

    // limpa o parametro ?invite=/?openTurma=/?openConversation= da URL para
    // nao repetir o fluxo em um refresh
    if (history.replaceState) {
      history.replaceState({}, '', location.pathname);
    }
  }

  // Abre a turma ou conversa certa a partir de um link com ?openTurma=ID ou
  // ?openConversation=ID - usado ao clicar numa notificacao push.
  async function openDeepLinkFromUrl(urlStr) {
    let params;
    try { params = new URL(urlStr, location.origin).searchParams; } catch (e) { return; }
    const openTurmaId = params.get('openTurma');
    const openConversationId = params.get('openConversation');
    const openSalaReservas = params.get('openSalaReservas');
    if (openTurmaId) {
      let turma = state.turmas.find(t => String(t.id) === String(openTurmaId));
      if (!turma) { await loadTurmas(); turma = state.turmas.find(t => String(t.id) === String(openTurmaId)); }
      if (turma) openChat(turma);
    } else if (openConversationId) {
      await loadConversations();
      const conv = state.conversations.find(c => String(c.id) === String(openConversationId));
      if (conv) openConversation(conv);
    } else if (openSalaReservas && SALA_RESERVA_ROLES.includes(state.user.role)) {
      showView('sala-reservas');
    }
  }

  async function handlePendingInvite() {
    if (!state.inviteCode) return;
    try {
      const data = await api('/api/turmas');
      const already = data.turmas.some(t => t.invite_code === state.inviteCode);
      if (already) { state.inviteCode = null; return; }
    } catch (e) { /* ignore, tenta entrar mesmo assim */ }

    if (state.user.role === 'pai') {
      if (state.prefillChildName && state.prefillChildName.trim()) {
        try {
          await api('/api/turmas/join', { method: 'POST', body: { code: state.inviteCode, childName: state.prefillChildName.trim() } });
        } catch (err) {
          alert('Nao foi possivel entrar na turma: ' + err.message);
        }
        state.inviteCode = null;
        state.prefillChildName = null;
      } else {
        await promptChildNameAndJoin();
      }
    } else {
      if (confirm('Voce e mae/pai/responsavel de um aluno desta turma?\n\nOK = informar o nome da crianca (voce aparece como Responsavel nesta turma).\nCancelar = entrar so como equipe.')) {
        await promptChildNameAndJoin();
        return;
      }
      try {
        await api('/api/turmas/join', { method: 'POST', body: { code: state.inviteCode, childName: '' } });
      } catch (err) { /* usuario da equipe pode nao precisar/conseguir entrar */ }
      state.inviteCode = null;
    }
  }

  function promptChildNameAndJoin() {
    return new Promise((resolve) => {
      openModal(`
        <h3>Nome da crianca</h3>
        <p style="font-size:13px;color:#666">Para entrar na turma${state.inviteTurmaName ? ' "' + escapeHtml(state.inviteTurmaName) + '"' : ''}, informe o nome da crianca que voce representa.</p>
        <div class="field"><input id="join-child-name" placeholder="Nome da crianca" /></div>
        <div class="error-msg" id="join-child-error"></div>
        <div class="modal-actions"><button class="btn" id="confirm-join-child">Entrar na turma</button></div>
      `);
      document.getElementById('confirm-join-child').addEventListener('click', async () => {
        const name = document.getElementById('join-child-name').value.trim();
        if (!name) { document.getElementById('join-child-error').textContent = 'Informe o nome da crianca'; return; }
        try {
          await api('/api/turmas/join', { method: 'POST', body: { code: state.inviteCode, childName: name } });
          state.inviteCode = null;
          closeModal();
          loadTurmas();
          resolve();
        } catch (err) {
          document.getElementById('join-child-error').textContent = err.message;
        }
      });
    });
  }

  function connectSocket() {
    state.socket = io();
    state.socket.on('new_message', (msg) => {
      if (state.chat && state.chat.type === 'turma' && msg.turmaId === state.chat.id) {
        appendMessage(msg);
        scrollChatToBottom();
        markTurmaAsRead(msg.turmaId); // ja esta vendo a mensagem chegar ao vivo
      }
    });
    state.socket.on('message_deleted', (info) => {
      if (state.chat && state.chat.type === 'turma' && info.turmaId === state.chat.id) {
        markMessageDeleted(info.id, info.deletedByName);
      }
    });
    state.socket.on('new_dm_message', (msg) => {
      if (state.chat && state.chat.type === 'conversation' && msg.conversationId === state.chat.id) {
        appendMessage(msg);
        scrollChatToBottom();
        markConversationAsRead(msg.conversationId);
      }
    });
    state.socket.on('dm_message_deleted', (info) => {
      if (state.chat && state.chat.type === 'conversation' && info.conversationId === state.chat.id) {
        markMessageDeleted(info.id, null);
      }
    });
    // Numerinho de nao lidas mudou em alguma turma/conversa que nao esta aberta agora
    state.socket.on('unread_bump', ({ kind }) => {
      if (kind === 'turma') loadTurmas().catch(() => {});
      else if (kind === 'conversation') loadConversations().catch(() => {});
    });
    // Alguem leu mensagens da turma que esta aberta na minha tela agora - atualiza "visto por"
    state.socket.on('turma_read_update', (info) => {
      if (state.chat && state.chat.type === 'turma' && info.turmaId === state.chat.id) {
        applyTurmaReadUpdate(info);
      }
    });
    // A outra pessoa da conversa aberta leu as minhas mensagens - atualiza "Visto"
    state.socket.on('conversation_read_update', (info) => {
      if (state.chat && state.chat.type === 'conversation' && info.conversationId === state.chat.id) {
        applyConversationReadUpdate(info);
      }
    });
    // Alguem votou (ou trocou o voto) numa enquete da turma aberta - atualiza ao vivo
    state.socket.on('poll_vote_update', (info) => {
      applyPollVoteUpdate(info);
    });
    // Alguem reagiu (ou removeu a reacao) numa mensagem da turma aberta
    state.socket.on('message_reaction_update', (info) => {
      applyReactionUpdate(info);
    });
    // Uma mensagem da turma aberta foi editada por quem enviou
    state.socket.on('message_edited', (info) => {
      if (state.chat && state.chat.type === 'turma' && info.turmaId === state.chat.id) {
        applyMessageEdited(info.id, info.content, info.editedAt);
      }
    });
    // Uma mensagem da turma aberta foi fixada/desafixada
    state.socket.on('message_pin_update', (info) => {
      applyMessagePinUpdate(info);
    });
    // Mensagem de turma completou 5 dias e foi apagada de vez (limpeza
    // automatica) - some da tela sem deixar "mensagem removida", pois nem
    // existe mais no banco.
    state.socket.on('message_purged', (info) => {
      if (state.chat && state.chat.type === 'turma' && info.turmaId === state.chat.id) {
        const wrap = document.querySelector(`#chat-messages [data-msg-id="${info.id}"]`);
        if (wrap) wrap.remove();
      }
    });
    // Chegou um recado novo enquanto eu ja estava com o app aberto - entra na fila.
    state.socket.on('new_recado', (r) => {
      if (!state.recadoQueue.some(q => q.id === r.id)) {
        state.recadoQueue.push(r);
        showNextRecado();
      }
    });
    // Alguem deu ciencia num recado que eu criei - atualiza a lista se estiver aberta.
    state.socket.on('recado_ack_update', () => {
      const modal = document.querySelector('#modal-root .modal-backdrop[data-recado-id]');
      if (modal) openRecadoAcksModal(Number(modal.dataset.recadoId));
      if (document.getElementById('view-recados') && !document.getElementById('view-recados').classList.contains('hidden')) {
        loadRecadosScreen();
      }
    });
    // Um recado foi apagado - tira da fila e da tela de gestao.
    state.socket.on('recado_canceled', ({ announcementId }) => {
      state.recadoQueue = state.recadoQueue.filter(q => q.id !== announcementId);
      showNextRecado();
      const v = document.getElementById('view-recados');
      if (v && !v.classList.contains('hidden')) loadRecadosScreen();
    });
    // Chegou uma enquete nova enquanto eu ja estava com o app aberto - busca
    // os dados completos e entra na fila (depois dos recados pendentes).
    state.socket.on('new_enquete', () => {
      checkPendingEnquetes().then(updateUnreadNavBadges);
    });
    // Evento novo no calendario ou item novo no cardapio - atualiza os numerinhos das abas.
    // Se a pessoa esta olhando aquela aba agora, recarrega a tela tambem.
    state.socket.on('nav_refresh', ({ what }) => {
      const active = document.querySelector('.nav-tabs button.active');
      const view = active ? active.dataset.view : null;
      if (what === 'calendario' && view === 'calendario') loadCalendario().catch(() => {});
      if (what === 'cardapio' && view === 'cardapio') loadCardapio().catch(() => {});
      refreshNavBadges();
    });
    // Alguem votou numa enquete que eu criei - atualiza a tela de gestao se estiver aberta.
    state.socket.on('enquete_vote_update', () => {
      const modal = document.querySelector('#modal-root .modal-backdrop[data-enquete-id]');
      if (modal) openEnqueteResultsModal(Number(modal.dataset.enqueteId));
      if (document.getElementById('view-recados') && !document.getElementById('view-recados').classList.contains('hidden')) {
        loadEnquetesScreen();
      }
    });
    // Uma enquete foi apagada - some da fila e da tela de gestao.
    state.socket.on('enquete_canceled', ({ enqueteId }) => {
      state.enqueteQueue = state.enqueteQueue.filter(q => q.id !== enqueteId);
      showNextEnquete();
      const v = document.getElementById('view-recados');
      if (v && !v.classList.contains('hidden')) loadEnquetesScreen();
    });
    // Chegou um pedido novo de reserva da sala (Colonia Z-13) - atualiza a
    // tela de gestao se ela estiver aberta agora.
    state.socket.on('sala_reserva_nova', () => {
      refreshNavBadges();
      if (document.getElementById('view-sala-reservas') && !document.getElementById('view-sala-reservas').classList.contains('hidden')) {
        loadSalaReservasAdmin();
      }
    });
    // Uma turma foi renomeada - atualiza o titulo se essa turma estiver aberta agora
    state.socket.on('turma_renamed', (info) => {
      if (state.chat && state.chat.type === 'turma' && state.chat.id === info.turmaId) {
        state.chat.name = info.name;
        document.getElementById('chat-turma-name').innerHTML = escapeHtml(info.name);
      }
      loadTurmas().catch(() => {});
    });
    // Uma turma foi excluida - se for a que esta aberta, volta pra lista
    state.socket.on('turma_deleted', (info) => {
      if (state.chat && state.chat.type === 'turma' && state.chat.id === info.turmaId) {
        alert('Esta turma foi excluida.');
        showView('turmas');
      }
      loadTurmas().catch(() => {});
    });
  }

  function applyTurmaReadUpdate({ userId, userName }) {
    if (userId === state.user.id) return; // nao precisa mostrar "visto por mim mesmo"
    document.querySelectorAll('#chat-messages .msg.mine .msg-seen').forEach((seenEl) => {
      const names = seenEl.dataset.names ? seenEl.dataset.names.split('|') : [];
      if (!names.includes(userName)) {
        names.push(userName);
        seenEl.dataset.names = names.join('|');
        seenEl.textContent = 'Visto por ' + names.join(', ');
      }
    });
  }

  function applyConversationReadUpdate({ userId }) {
    if (userId === state.user.id) return;
    document.querySelectorAll('#chat-messages .msg.mine .msg-seen').forEach((seenEl) => {
      seenEl.textContent = 'Visto';
    });
  }

  function setupNav() {
    document.querySelectorAll('.nav-tabs button[data-view]').forEach(btn => {
      btn.addEventListener('click', () => { closeNavSheet(); showView(btn.dataset.view); });
    });
    const mais = document.getElementById('nav-mais');
    if (mais && !mais.dataset.bound) {
      mais.dataset.bound = '1';
      mais.addEventListener('click', (e) => { e.stopPropagation(); document.getElementById('nav-sheet').classList.toggle('hidden'); });
      document.addEventListener('click', (e) => { if (!e.target.closest('#nav-sheet')) closeNavSheet(); });
    }
  }

  const TURMA_CORES = ['#d13b2e', '#3fa845', '#2f6fed', '#e08a1e', '#7b4fd1', '#2fb8a6', '#c2469a'];
  function closeNavSheet() { const s = document.getElementById('nav-sheet'); if (s) s.classList.add('hidden'); }

  function showView(name) {
    leaveChatSocketIfNeeded();
    document.querySelectorAll('.nav-tabs button').forEach(b => b.classList.toggle('active', b.dataset.view === name));
    NAV_VIEWS.forEach(v => {
      document.getElementById('view-' + v).classList.toggle('hidden', v !== name);
    });
    document.getElementById('view-chat').classList.add('hidden');
    document.querySelector('.nav-tabs').classList.remove('hidden');
    const maisBtn = document.getElementById('nav-mais');
    if (maisBtn) maisBtn.classList.toggle('active', !!document.querySelector('#nav-sheet button.active'));
    if (name === 'turmas') loadTurmas();
    if (name === 'mensagens') loadConversations();
    if (name === 'cardapio') loadCardapio();
    if (name === 'financeiro') loadFinanceiro();
    if (name === 'calendario') loadCalendario();
    if (name === 'usuarios') loadUsuarios();
    if (name === 'auditoria') loadAuditoria();
    if (name === 'recados') { renderPendenciasRecados(); checkPendingRecados(); if (RECADO_CREATE_ROLES.includes(state.user.role)) loadRecadosScreen(); }
    if (name === 'sala-reservas') loadSalaReservasAdmin();
    if (name === 'uniformes') loadUniformesAdmin();
    if (name === 'familias') loadFamiliasScreen();
    // abriu a aba = viu as novidades dela
    if (name === 'calendario') { markSeen('cal'); setNavBadge('calendario', 0); }
    if (name === 'cardapio') { markSeen('card'); setNavBadge('cardapio', 0); }
  }

  function leaveChatSocketIfNeeded() {
    if (state.chat) {
      if (state.chat.type === 'turma') state.socket.emit('leave_turma', state.chat.id);
      else state.socket.emit('leave_conversation', state.chat.id);
      state.chat = null;
    }
  }

  // ------------------------------------------------------------------
  // Turmas
  // ------------------------------------------------------------------
  async function loadTurmas() {
    const data = await api('/api/turmas');
    state.turmas = data.turmas;
    updateUnreadNavBadges();
    const grid = document.getElementById('turma-grid');
    grid.innerHTML = '';
    if (!data.turmas.length) {
      grid.innerHTML = `<div class="empty-state">Nenhuma turma ainda.${TURMA_MANAGE_ROLES.includes(state.user.role) ? ' Clique em "Criar turma" para comecar.' : ' Peca a professora o link de convite da turma.'}</div>`;
      return;
    }
    const canManageTurma = TURMA_MANAGE_ROLES.includes(state.user.role);
    data.turmas.forEach(t => {
      const card = el(`<div class="turma-card">
        ${canManageTurma ? `
          <div class="turma-card-admin-actions">
            <button class="icon-btn-sm btn-edit-turma" title="Renomear turma">✏️</button>
            <button class="icon-btn-sm btn-delete-turma" title="Excluir turma">🗑</button>
          </div>` : ''}
        <div class="tc-row"><div class="tc-icon" style="background:${TURMA_CORES[t.id % TURMA_CORES.length]}"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></div>
        <div class="tc-body"><h3>${escapeHtml(t.name)} ${t.unread_count > 0 ? `<span class="unread-badge">${t.unread_count}</span>` : ''}</h3>
        <p>${t.member_count} participante(s)</p></div></div>
      </div>`);
      card.addEventListener('click', () => openChat(t));
      const editBtn = card.querySelector('.btn-edit-turma');
      if (editBtn) editBtn.addEventListener('click', (e) => { e.stopPropagation(); openEditTurmaModal(t); });
      const delBtn = card.querySelector('.btn-delete-turma');
      if (delBtn) delBtn.addEventListener('click', (e) => { e.stopPropagation(); confirmDeleteTurma(t); });
      grid.appendChild(card);
    });
  }

  function openEditTurmaModal(turma) {
    openModal(`
      <h3>Renomear turma</h3>
      <div class="field"><label>Nome da turma</label><input id="edit-turma-name" value="${escapeHtml(turma.name)}" /></div>
      <div class="error-msg" id="edit-turma-error"></div>
      <div class="modal-actions">
        <button class="btn secondary" id="cancel-edit-turma">Cancelar</button>
        <button class="btn" id="confirm-edit-turma">Salvar</button>
      </div>
    `);
    document.getElementById('cancel-edit-turma').addEventListener('click', closeModal);
    document.getElementById('confirm-edit-turma').addEventListener('click', async () => {
      const name = document.getElementById('edit-turma-name').value.trim();
      if (!name) return;
      try {
        await api(`/api/turmas/${turma.id}`, { method: 'PUT', body: { name } });
        closeModal();
        loadTurmas();
      } catch (err) {
        document.getElementById('edit-turma-error').textContent = err.message;
      }
    });
  }

  async function confirmDeleteTurma(turma) {
    const sure = confirm(
      `Excluir a turma "${turma.name}" para sempre?\n\nIsso apaga DEFINITIVAMENTE todas as mensagens, fotos/PDFs e a lista de participantes dessa turma. Nao tem como desfazer.`
    );
    if (!sure) return;
    try {
      await api(`/api/turmas/${turma.id}`, { method: 'DELETE' });
      loadTurmas();
    } catch (err) {
      alert('Erro ao excluir turma: ' + err.message);
    }
  }

  document.getElementById('btn-new-turma').addEventListener('click', () => {
    openModal(`
      <h3>Criar nova turma</h3>
      <div class="field"><label>Nome da turma</label><input id="new-turma-name" placeholder="Ex: Turma do Jardim II" /></div>
      <div class="error-msg" id="new-turma-error"></div>
      <div class="modal-actions">
        <button class="btn secondary" id="cancel-new-turma">Cancelar</button>
        <button class="btn" id="confirm-new-turma">Criar</button>
      </div>
    `);
    document.getElementById('cancel-new-turma').addEventListener('click', closeModal);
    document.getElementById('confirm-new-turma').addEventListener('click', async () => {
      const name = document.getElementById('new-turma-name').value.trim();
      if (!name) return;
      try {
        const data = await api('/api/turmas', { method: 'POST', body: { name } });
        closeModal();
        await loadTurmas();
        showInviteModal(data.turma);
      } catch (err) {
        document.getElementById('new-turma-error').textContent = err.message;
      }
    });
  });

  function showInviteModal(turma) {
    const link = location.origin + '/?invite=' + turma.invite_code;
    openModal(`
      <h3>Turma "${escapeHtml(turma.name)}" criada!</h3>
      <p style="font-size:13px;color:#666">Envie este link para os responsaveis entrarem na sala de bate-papo da turma:</p>
      <div class="invite-link-box"><span id="invite-link-text">${link}</span></div>
      <div class="modal-actions">
        <button class="btn secondary" id="copy-invite">Copiar link</button>
        <button class="btn" id="close-invite">Fechar</button>
      </div>
    `);
    document.getElementById('copy-invite').addEventListener('click', () => {
      navigator.clipboard.writeText(link).then(() => {
        document.getElementById('copy-invite').textContent = 'Copiado!';
      });
    });
    document.getElementById('close-invite').addEventListener('click', closeModal);
  }

  // ------------------------------------------------------------------
  // Chat (turma em grupo)
  // ------------------------------------------------------------------
  async function openChat(turma) {
    state.chat = { type: 'turma', id: turma.id, name: turma.name, inviteCode: turma.invite_code };
    state.replyingTo = null;
    hideReplyPreview();
    document.getElementById('view-chat').classList.remove('hidden');
    NAV_VIEWS.forEach(v => document.getElementById('view-' + v).classList.add('hidden'));
    document.querySelector('.nav-tabs').classList.add('hidden');
    document.getElementById('chat-turma-name').innerHTML = escapeHtml(turma.name);
    document.getElementById('btn-invite').classList.remove('hidden');
    document.getElementById('btn-poll').classList.toggle('hidden', !POLL_CREATE_ROLES.includes(state.user.role));
    document.getElementById('btn-members').classList.remove('hidden');
    document.getElementById('chat-input-bar').classList.remove('hidden');
    document.getElementById('audit-note').classList.add('hidden');
    document.getElementById('chat-messages').innerHTML = '';

    state.socket.emit('join_turma', turma.id);
    const data = await api(`/api/turmas/${turma.id}/messages`);
    data.messages.forEach(appendMessage);
    scrollChatToBottom();
    markTurmaAsRead(turma.id);
  }

  function markTurmaAsRead(turmaId) {
    const t = state.turmas.find(x => x.id === turmaId);
    if (t) t.unread_count = 0;
    updateUnreadNavBadges();
    api(`/api/turmas/${turmaId}/read`, { method: 'POST' }).catch(() => {});
  }

  document.getElementById('btn-back-turmas').addEventListener('click', () => {
    if (state.chat && state.chat.type === 'conversation') return showView('mensagens');
    if (state.chat && state.chat.type === 'audit') return showView('auditoria');
    showView('turmas');
  });

  document.getElementById('btn-invite').addEventListener('click', () => {
    if (state.chat && state.chat.type === 'turma') showInviteModal({ name: state.chat.name, invite_code: state.chat.inviteCode });
  });

  document.getElementById('btn-poll').addEventListener('click', () => {
    if (state.chat && state.chat.type === 'turma') openPollModal();
  });

  function openPollModal() {
    const modal = openModal(`
      <h3>Nova enquete na turma</h3>
      <div class="field">
        <label>Pergunta</label>
        <input type="text" id="poll-question" maxlength="200" placeholder="Ex: Qual dia da festa?">
      </div>
      <div class="field" id="poll-options-wrap">
        <label>Opcoes</label>
        <input type="text" class="poll-option-input" maxlength="100" placeholder="Opcao 1">
        <input type="text" class="poll-option-input" maxlength="100" placeholder="Opcao 2">
      </div>
      <button class="btn secondary" id="poll-add-option" type="button">+ Adicionar opcao</button>
      <p class="error-msg hidden" id="poll-error"></p>
      <div class="modal-actions">
        <button class="btn" id="poll-cancel">Cancelar</button>
        <button class="btn primary" id="poll-submit">Criar enquete</button>
      </div>
    `);
    modal.querySelector('#poll-add-option').addEventListener('click', () => {
      const wrap = modal.querySelector('#poll-options-wrap');
      const count = wrap.querySelectorAll('.poll-option-input').length;
      if (count >= 8) return;
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'poll-option-input';
      input.maxLength = 100;
      input.placeholder = `Opcao ${count + 1}`;
      wrap.appendChild(input);
    });
    modal.querySelector('#poll-cancel').addEventListener('click', () => closeModal());
    modal.querySelector('#poll-submit').addEventListener('click', async () => {
      const question = modal.querySelector('#poll-question').value.trim();
      const options = Array.from(modal.querySelectorAll('.poll-option-input')).map(i => i.value.trim()).filter(Boolean);
      const errorEl = modal.querySelector('#poll-error');
      errorEl.classList.add('hidden');
      if (!question) { errorEl.textContent = 'Informe a pergunta da enquete'; errorEl.classList.remove('hidden'); return; }
      if (options.length < 2) { errorEl.textContent = 'Informe pelo menos 2 opcoes'; errorEl.classList.remove('hidden'); return; }
      try {
        await api(`/api/turmas/${state.chat.id}/polls`, { method: 'POST', body: { question, options } });
        closeModal();
      } catch (err) {
        errorEl.textContent = err.message || 'Erro ao criar enquete';
        errorEl.classList.remove('hidden');
      }
    });
  }

  async function renderMembersModal() {
    const turmaId = state.chat.id;
    const data = await api(`/api/turmas/${turmaId}/members`);
    const rows = data.members.map(m => `
      <div class="member-row">
        ${avatarHtml(m)}
        ${roleBadge(m.role, m.roleLabel)}
        <div>
          <div class="name">${escapeHtml(m.name)}</div>
          ${m.child_name ? `<div class="child">Responsavel por: ${escapeHtml(m.child_name)}</div>` : ''}
        </div>
        <div class="spacer"></div>
        ${data.canManage && m.staff ? `<button class="remove-member" style="color:var(--blue)" data-child-user="${m.id}" data-child-cur="${escapeHtml(m.child_name || '')}">${m.child_name ? 'editar aluno' : '+ aluno'}</button>` : ''}
        ${data.canManage && m.id !== state.user.id ? `<button class="remove-member" data-remove-user="${m.id}">remover</button>` : ''}
      </div>`).join('');
    const modal = openModal(`
      <h3>Participantes</h3>
      <div>${rows || '<p>Nenhum participante ainda.</p>'}</div>
      <div class="modal-actions">
        ${data.canManage ? '<button class="btn secondary" id="btn-add-member">+ Adicionar pessoa</button>' : ''}
        <button class="btn" id="close-members">Fechar</button>
      </div>
    `);
    document.getElementById('close-members').addEventListener('click', closeModal);
    modal.querySelectorAll('[data-remove-user]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Remover esta pessoa da turma?')) return;
        try {
          await api(`/api/turmas/${turmaId}/members/${btn.dataset.removeUser}`, { method: 'DELETE' });
          renderMembersModal();
        } catch (err) {
          alert('Erro ao remover: ' + err.message);
        }
      });
    });
    modal.querySelectorAll('[data-child-user]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const nome = prompt('Esta pessoa tambem e responsavel por um aluno DESTA turma?\nDigite o nome da crianca (deixe em branco para remover):', btn.dataset.childCur || '');
        if (nome === null) return;
        try {
          await api(`/api/turmas/${turmaId}/members/${btn.dataset.childUser}/child`, { method: 'PUT', body: { childName: nome } });
          renderMembersModal();
        } catch (err) { alert('Erro: ' + err.message); }
      });
    });
    const addBtn = document.getElementById('btn-add-member');
    if (addBtn) addBtn.addEventListener('click', () => openAddMemberModal(turmaId));
  }

  async function openAddMemberModal(turmaId) {
    let users = [];
    try {
      const data = await api(`/api/turmas/${turmaId}/addable-users`);
      users = data.users;
    } catch (err) {
      alert('Erro ao carregar pessoas: ' + err.message);
      return;
    }
    const rows = users.map(u => `
      <div class="member-row contact-row" data-add-user="${u.id}" data-role="${u.role}" style="cursor:pointer">
        ${roleBadge(u.role, u.roleLabel)}
        <div><div class="name">${escapeHtml(u.name)}</div></div>
      </div>`).join('');
    const modal = openModal(`
      <h3>Adicionar pessoa a turma</h3>
      <div>${rows || '<p>Nao ha ninguem disponivel para adicionar no momento.</p>'}</div>
      <div class="modal-actions"><button class="btn secondary" id="cancel-add-member">Voltar</button></div>
    `);
    document.getElementById('cancel-add-member').addEventListener('click', () => renderMembersModal());
    modal.querySelectorAll('[data-add-user]').forEach(row => {
      row.addEventListener('click', async () => {
        const userId = Number(row.dataset.addUser);
        let childName = '';
        if (row.dataset.role === 'pai') {
          childName = prompt('Nome da crianca que essa pessoa representa:') || '';
          if (!childName.trim()) return;
        } else {
          const r = prompt('Se esta pessoa tambem e mae/pai/responsavel de um aluno desta turma, digite o nome da crianca.\nDeixe em branco se ela entra so como equipe (professora/auxiliar).');
          if (r === null) return;
          childName = r;
        }
        try {
          await api(`/api/turmas/${turmaId}/members`, { method: 'POST', body: { userId, childName } });
          await loadTurmas();
          renderMembersModal();
        } catch (err) {
          alert('Erro ao adicionar: ' + err.message);
        }
      });
    });
  }

  document.getElementById('btn-members').addEventListener('click', () => {
    if (!state.chat || state.chat.type !== 'turma') return;
    renderMembersModal();
  });

  function appendMessage(msg) {
    const mine = msg.user.id === state.user.id;
    const isTurma = state.chat && state.chat.type === 'turma';
    const wrap = el(`<div class="msg ${mine ? 'mine' : ''}" data-msg-id="${msg.id}"></div>`);
    const meta = el(`<div class="meta"></div>`);
    meta.innerHTML = `${avatarHtml(msg.user, 'small')} <b>${escapeHtml(msg.user.name)}</b> ${roleBadge(msg.user.role, msg.user.roleLabel)} <span>${fmtDateTime(msg.createdAt)}</span>${msg.editedAt ? ' <span class="edited-badge">(editado)</span>' : ''}`;
    if (isTurma && !msg.deleted) {
      const replyBtn = el(`<button class="msg-del" title="Responder">↩️</button>`);
      replyBtn.addEventListener('click', () => startReplyTo(msg));
      meta.appendChild(replyBtn);
      if (msg.content && FORWARD_TARGET_ROLES.includes(state.user.role)) {
        const fwdBtn = el(`<button class="msg-del" title="Encaminhar para outras turmas">↪️</button>`);
        fwdBtn.addEventListener('click', () => openForwardModal(msg));
        meta.appendChild(fwdBtn);
      }
      if (msg.canEdit) {
        const editBtn = el(`<button class="msg-del" title="Editar mensagem">✏️</button>`);
        editBtn.addEventListener('click', () => startEditMessage(msg));
        meta.appendChild(editBtn);
      }
      if (msg.canPin) {
        const pinBtn = el(`<button class="msg-del msg-pin-btn" title="${msg.pinned ? 'Desafixar mensagem' : 'Fixar mensagem'}">${msg.pinned ? '📍' : '📌'}</button>`);
        pinBtn.addEventListener('click', () => togglePinMessage(msg.id));
        meta.appendChild(pinBtn);
      }
    }
    if (msg.canDelete) {
      const delBtn = el(`<button class="msg-del" title="Apagar mensagem para todos">🗑</button>`);
      delBtn.addEventListener('click', () => deleteMessage(msg.id));
      meta.appendChild(delBtn);
    }
    // Nas conversas privadas, qualquer participante pode apagar qualquer
    // mensagem so para si mesmo (a outra pessoa continua vendo normalmente).
    if (state.chat && state.chat.type === 'conversation') {
      const hideBtn = el(`<button class="msg-del" title="Apagar somente para mim">🙈</button>`);
      hideBtn.addEventListener('click', () => hideMessageForMe(msg.id));
      meta.appendChild(hideBtn);
    }
    const bubble = el(`<div class="bubble"></div>`);
    if (msg.deleted) {
      bubble.classList.add('deleted');
      bubble.textContent = msg.deletedByName ? `Mensagem removida por ${msg.deletedByName}` : 'Mensagem removida';
    } else {
      if (msg.pinned) {
        const pinnedNote = el(`<div class="pinned-note">${pinNoteText(msg.pinnedByName, msg.pinnedUntil)}</div>`);
        bubble.appendChild(pinnedNote);
      }
      if (msg.replyTo) {
        const quote = el(`<div class="reply-quote"></div>`);
        quote.innerHTML = `<b>${escapeHtml(msg.replyTo.authorName || '')}</b><span>${escapeHtml(msg.replyTo.snippet || '')}</span>`;
        bubble.appendChild(quote);
      }
      if (msg.poll) {
        if (msg.poll.myOptionId != null) state.myPollVotes[msg.poll.id] = msg.poll.myOptionId;
        bubble.appendChild(renderPollWidget(msg.poll));
      }
      if (msg.content) {
        const p = document.createElement('div');
        p.className = 'msg-text';
        p.textContent = msg.content;
        bubble.appendChild(p);
      }
      if (msg.attachment) {
        if (msg.attachment.kind === 'imagem') {
          const img = el(`<img class="chat-thumb" src="/api/attachments/${msg.attachment.id}" oncontextmenu="return false" draggable="false" />`);
          img.addEventListener('click', () => openImageViewer(`/api/attachments/${msg.attachment.id}`));
          bubble.appendChild(img);
        } else {
          const chip = el(`<div class="pdf-chip">📄 ${escapeHtml(msg.attachment.name || 'Documento PDF')}</div>`);
          chip.addEventListener('click', () => openPdfViewer(`/api/attachments/${msg.attachment.id}`));
          bubble.appendChild(chip);
        }
      }
    }
    wrap.appendChild(meta);
    wrap.appendChild(bubble);

    // Reacoes (joinha/coracao): so faz sentido no chat da turma e em mensagens
    // que ainda existem (nao apagadas).
    if (isTurma && !msg.deleted) {
      wrap.appendChild(renderReactionsBar(msg.id, msg.reactions));
    }

    // "Visto por" / "Visto": so mostra embaixo das minhas proprias mensagens
    if (mine && !msg.deleted) {
      const seenEl = document.createElement('div');
      seenEl.className = 'msg-seen';
      if (Array.isArray(msg.readBy)) {
        seenEl.dataset.names = msg.readBy.join('|');
        seenEl.textContent = msg.readBy.length ? 'Visto por ' + msg.readBy.join(', ') : '';
      } else if (msg.seenByOther) {
        seenEl.textContent = 'Visto';
      }
      wrap.appendChild(seenEl);
    }

    document.getElementById('chat-messages').appendChild(wrap);
  }

  // ------------------------------------------------------------------
  // Editar mensagem enviada na turma (so professora regente/auxiliar,
  // estagiaria e direcao/gestor, e so a propria mensagem)
  // ------------------------------------------------------------------
  function startEditMessage(msg) {
    const wrap = document.querySelector(`#chat-messages [data-msg-id="${msg.id}"]`);
    if (!wrap) return;
    const bubble = wrap.querySelector('.bubble');
    if (bubble.querySelector('.edit-box')) return; // ja esta editando
    const textEl = bubble.querySelector('.msg-text');
    if (textEl) textEl.classList.add('hidden');
    const box = el(`<div class="edit-box">
      <textarea class="edit-textarea" rows="2"></textarea>
      <div class="edit-box-actions">
        <button type="button" class="btn ghost" data-cancel-edit>Cancelar</button>
        <button type="button" class="btn" data-save-edit>Salvar</button>
      </div>
      <div class="error-msg" data-edit-error></div>
    </div>`);
    bubble.appendChild(box);
    const textarea = box.querySelector('.edit-textarea');
    textarea.value = msg.content || '';
    textarea.focus();
    box.querySelector('[data-cancel-edit]').addEventListener('click', () => {
      box.remove();
      if (textEl) textEl.classList.remove('hidden');
    });
    box.querySelector('[data-save-edit]').addEventListener('click', async () => {
      const newContent = textarea.value.trim();
      try {
        const data = await api(`/api/messages/${msg.id}`, { method: 'PUT', body: { content: newContent } });
        box.remove();
        applyMessageEdited(msg.id, data.content, data.editedAt);
      } catch (err) {
        box.querySelector('[data-edit-error]').textContent = err.message;
      }
    });
  }

  function applyMessageEdited(id, content, editedAt) {
    const wrap = document.querySelector(`#chat-messages [data-msg-id="${id}"]`);
    if (!wrap) return;
    const bubble = wrap.querySelector('.bubble');
    let textEl = bubble.querySelector('.msg-text');
    if (content) {
      if (!textEl) {
        textEl = document.createElement('div');
        textEl.className = 'msg-text';
        const anchor = bubble.querySelector('.chat-thumb, .pdf-chip');
        if (anchor) bubble.insertBefore(textEl, anchor); else bubble.appendChild(textEl);
      }
      textEl.textContent = content;
      textEl.classList.remove('hidden');
    } else if (textEl) {
      textEl.remove();
    }
    const meta = wrap.querySelector('.meta');
    if (editedAt && !meta.querySelector('.edited-badge')) {
      const badge = document.createElement('span');
      badge.className = 'edited-badge';
      badge.textContent = '(editado)';
      meta.appendChild(badge);
    }
  }

  // ------------------------------------------------------------------
  // Fixar/desafixar mensagem da turma (so professora regente ou direcao)
  // ------------------------------------------------------------------
  // Texto do aviso "Fixado por fulano ate 25/10" (o prazo vem do servidor em UTC)
  function pinNoteText(byName, until) {
    let txt = '📌 Fixado' + (byName ? ' por ' + escapeHtml(byName) : '');
    if (until) {
      const d = new Date(until.replace(' ', 'T') + 'Z');
      if (!isNaN(d)) txt += ' até ' + d.toLocaleDateString('pt-BR');
    }
    return txt;
  }

  async function sendPinRequest(msgId, days) {
    try {
      const data = await api(`/api/messages/${msgId}/pin`, { method: 'POST', body: days ? { days } : {} });
      applyMessagePinUpdate({
        id: msgId, turmaId: state.chat.id, pinned: data.pinned,
        pinnedByName: data.pinned ? state.user.name : null,
        pinnedUntil: data.pinnedUntil || null
      });
    } catch (err) {
      alert('Erro ao fixar/desafixar mensagem: ' + err.message);
    }
  }

  async function togglePinMessage(msgId) {
    const wrap = document.querySelector(`#chat-messages [data-msg-id="${msgId}"]`);
    const alreadyPinned = !!(wrap && wrap.querySelector('.pinned-note'));
    if (alreadyPinned) { sendPinRequest(msgId, null); return; } // desafixar direto
    // Fixar: pergunta por quantos dias fica fixada (sem isso some em 5 dias)
    openModal(`
      <h3>Fixar mensagem</h3>
      <p style="font-size:13px;color:#666">Mensagens comuns somem sozinhas depois de 5 dias. Escolha por quantos dias esta mensagem (texto, imagem ou PDF) fica fixada.</p>
      <div class="field"><label>Fixar por</label>
        <select id="pin-days">
          <option value="1">1 dia</option>
          <option value="3">3 dias</option>
          <option value="7" selected>7 dias</option>
          <option value="15">15 dias</option>
          <option value="30">30 dias</option>
          <option value="60">60 dias</option>
          <option value="90">90 dias</option>
          <option value="custom">Outro número de dias...</option>
          <option value="">Sem prazo (até eu desafixar)</option>
        </select>
      </div>
      <div class="field hidden" id="pin-custom-field"><label>Quantos dias (1 a 365)</label><input type="number" id="pin-custom-days" min="1" max="365" value="10" /></div>
      <div class="modal-actions">
        <button class="btn secondary" id="pin-cancel">Cancelar</button>
        <button class="btn" id="pin-confirm">Fixar</button>
      </div>
    `);
    const sel = document.getElementById('pin-days');
    sel.addEventListener('change', () => {
      document.getElementById('pin-custom-field').classList.toggle('hidden', sel.value !== 'custom');
    });
    document.getElementById('pin-cancel').addEventListener('click', closeModal);
    document.getElementById('pin-confirm').addEventListener('click', () => {
      let days = sel.value;
      if (days === 'custom') days = document.getElementById('pin-custom-days').value;
      days = days ? Math.floor(Number(days)) : null;
      if (days !== null && (!days || days < 1 || days > 365)) { alert('Escolha de 1 a 365 dias'); return; }
      closeModal();
      sendPinRequest(msgId, days);
    });
  }

  function applyMessagePinUpdate(data) {
    if (!state.chat || state.chat.type !== 'turma' || state.chat.id !== data.turmaId) return;
    const wrap = document.querySelector(`#chat-messages [data-msg-id="${data.id}"]`);
    if (!wrap) return;
    const bubble = wrap.querySelector('.bubble');
    const existingNote = bubble.querySelector('.pinned-note');
    if (data.pinned) {
      const note = el(`<div class="pinned-note">${pinNoteText(data.pinnedByName, data.pinnedUntil)}</div>`);
      if (existingNote) existingNote.replaceWith(note);
      else bubble.insertBefore(note, bubble.firstChild);
    } else if (existingNote) {
      existingNote.remove();
    }
    const pinBtn = wrap.querySelector('.msg-pin-btn');
    if (pinBtn) {
      pinBtn.textContent = data.pinned ? '📍' : '📌';
      pinBtn.title = data.pinned ? 'Desafixar mensagem' : 'Fixar mensagem';
    }
  }

  // ------------------------------------------------------------------
  // Responder mensagem (reply)
  // ------------------------------------------------------------------
  function startReplyTo(msg) {
    let snippet = msg.content ? msg.content : (msg.attachment ? '📎 Anexo' : (msg.poll ? '📊 Enquete: ' + msg.poll.question : ''));
    if (snippet.length > 120) snippet = snippet.slice(0, 120) + '…';
    state.replyingTo = { id: msg.id, authorName: msg.user.name, snippet };
    document.getElementById('reply-preview-name').textContent = msg.user.name;
    document.getElementById('reply-preview-snippet').textContent = snippet;
    document.getElementById('reply-preview').classList.remove('hidden');
    document.getElementById('chat-text').focus();
  }

  function hideReplyPreview() {
    const el2 = document.getElementById('reply-preview');
    if (el2) el2.classList.add('hidden');
  }

  document.getElementById('btn-cancel-reply').addEventListener('click', () => {
    state.replyingTo = null;
    hideReplyPreview();
  });

  // ------------------------------------------------------------------
  // Encaminhar mensagem da turma
  // ------------------------------------------------------------------
  async function openForwardModal(msg) {
    let targets = [];
    try {
      const data = await api(`/api/turmas/${state.chat.id}/forward-targets`);
      targets = data.targets;
    } catch (err) {
      alert('Erro ao carregar lista de turmas: ' + err.message);
      return;
    }
    const rows = targets.map(t => `
      <div class="member-row" style="cursor:pointer">
        <label style="display:flex;align-items:center;gap:10px;width:100%;cursor:pointer">
          <input type="checkbox" class="fwd-turma-check" value="${t.id}" style="width:18px;height:18px" />
          <span class="name">${escapeHtml(t.name)}</span>
        </label>
      </div>`).join('');
    const modal = openModal(`
      <h3>Encaminhar recado para outras turmas</h3>
      <p style="font-size:13px;color:#666">Escolha para quais turmas encaminhar este recado. Ele aparece no chat de cada turma selecionada, avisando de qual turma veio.</p>
      ${targets.length ? '<button type="button" class="btn ghost" id="btn-fwd-select-all" style="font-size:12px;padding:4px 10px;margin-bottom:8px">Selecionar todas</button>' : ''}
      <div id="fwd-turma-rows">${rows || '<p>Nao ha outras turmas para encaminhar no momento.</p>'}</div>
      <div class="error-msg" id="forward-error"></div>
      <div class="modal-actions">
        <button class="btn secondary" id="cancel-forward">Cancelar</button>
        ${targets.length ? '<button class="btn" id="confirm-forward">Encaminhar</button>' : ''}
      </div>
    `);
    document.getElementById('cancel-forward').addEventListener('click', closeModal);
    const selectAllBtn = document.getElementById('btn-fwd-select-all');
    if (selectAllBtn) {
      selectAllBtn.addEventListener('click', () => {
        const boxes = modal.querySelectorAll('.fwd-turma-check');
        const allChecked = Array.from(boxes).every(b => b.checked);
        boxes.forEach(b => { b.checked = !allChecked; });
        selectAllBtn.textContent = allChecked ? 'Selecionar todas' : 'Desmarcar todas';
      });
    }
    const confirmBtn = document.getElementById('confirm-forward');
    if (confirmBtn) {
      confirmBtn.addEventListener('click', async () => {
        const toTurmaIds = Array.from(modal.querySelectorAll('.fwd-turma-check:checked')).map(b => Number(b.value));
        if (!toTurmaIds.length) {
          document.getElementById('forward-error').textContent = 'Escolha pelo menos uma turma';
          return;
        }
        try {
          const data = await api(`/api/turmas/${state.chat.id}/messages/${msg.id}/forward`, { method: 'POST', body: { toTurmaIds } });
          closeModal();
          const names = (data.sent || []).map(s => s.turmaName).join(', ');
          if (names) alert('Recado encaminhado para: ' + names);
        } catch (err) {
          document.getElementById('forward-error').textContent = err.message;
        }
      });
    }
  }

  // ------------------------------------------------------------------
  // Enquetes de chat (legado): a criacao de enquete direto no chat foi
  // removida - agora enquete e feita como recado (ver secao propria mais
  // abaixo). Mantemos so a exibicao/voto, para qualquer enquete antiga que
  // ainda apareca no chat de alguma turma nos proximos dias (ela some sozinha
  // junto com a mensagem, na limpeza automatica de 5 dias).
  // ------------------------------------------------------------------
  function renderPollWidget(poll) {
    const myOptionId = state.myPollVotes.hasOwnProperty(poll.id) ? state.myPollVotes[poll.id] : poll.myOptionId;
    const box = el(`<div class="poll-box" data-poll-id="${poll.id}"></div>`);
    const q = el(`<div class="poll-question"></div>`);
    q.textContent = '📊 ' + poll.question;
    box.appendChild(q);
    poll.options.forEach(opt => {
      const pct = poll.totalVotes ? Math.round((opt.count / poll.totalVotes) * 100) : 0;
      const optBtn = el(`<button type="button" class="poll-option${opt.id === myOptionId ? ' selected' : ''}" data-option-id="${opt.id}"></button>`);
      optBtn.innerHTML = `
        <div class="poll-option-row"><span class="poll-option-text">${escapeHtml(opt.text)}</span><span class="poll-option-count">${opt.count}</span></div>
        <div class="poll-bar"><div class="poll-bar-fill" style="width:${pct}%"></div></div>
        ${opt.voters && opt.voters.length ? `<div class="poll-voters">${opt.voters.map(escapeHtml).join(', ')}</div>` : ''}
      `;
      optBtn.addEventListener('click', () => voteInPoll(poll.id, opt.id));
      box.appendChild(optBtn);
    });
    const total = el(`<div class="poll-total"></div>`);
    total.textContent = poll.totalVotes + (poll.totalVotes === 1 ? ' voto' : ' votos');
    box.appendChild(total);
    return box;
  }

  // Mesma barra de resultados, mas sem clique pra votar - usado na tela de
  // gestao de enquetes (quem criou/direcao so acompanha, nao vota ali).
  function renderPollResultsWidget(poll) {
    const box = el(`<div class="poll-box"></div>`);
    const q = el(`<div class="poll-question"></div>`);
    q.textContent = '📊 ' + poll.question;
    box.appendChild(q);
    poll.options.forEach(opt => {
      const pct = poll.totalVotes ? Math.round((opt.count / poll.totalVotes) * 100) : 0;
      const row = el(`<div class="poll-option" style="cursor:default"></div>`);
      row.innerHTML = `
        <div class="poll-option-row"><span class="poll-option-text">${escapeHtml(opt.text)}</span><span class="poll-option-count">${opt.count}</span></div>
        <div class="poll-bar"><div class="poll-bar-fill" style="width:${pct}%"></div></div>
        ${opt.voters && opt.voters.length ? `<div class="poll-voters">${opt.voters.map(escapeHtml).join(', ')}</div>` : ''}
      `;
      box.appendChild(row);
    });
    const total = el(`<div class="poll-total"></div>`);
    total.textContent = poll.totalVotes + (poll.totalVotes === 1 ? ' voto' : ' votos');
    box.appendChild(total);
    return box;
  }

  async function voteInPoll(pollId, optionId) {
    if (!state.chat || state.chat.type !== 'turma') return;
    try {
      const data = await api(`/api/turmas/${state.chat.id}/polls/${pollId}/vote`, { method: 'POST', body: { optionId } });
      state.myPollVotes[pollId] = optionId;
      const box = document.querySelector(`.poll-box[data-poll-id="${pollId}"]`);
      if (box && data.poll) box.replaceWith(renderPollWidget(data.poll));
    } catch (err) {
      alert('Erro ao votar: ' + err.message);
    }
  }

  function applyPollVoteUpdate(data) {
    if (!state.chat || state.chat.type !== 'turma' || state.chat.id !== data.turmaId) return;
    const box = document.querySelector(`.poll-box[data-poll-id="${data.pollId}"]`);
    if (!box) return;
    const fresh = renderPollWidget(data.poll);
    box.replaceWith(fresh);
  }

  // ------------------------------------------------------------------
  // Reacoes nas mensagens da turma (joinha e coracao)
  // ------------------------------------------------------------------
  const REACTION_EMOJIS = ['👍', '❤️'];

  function renderReactionsBar(msgId, reactions) {
    const bar = el(`<div class="reactions-bar" data-msg-id="${msgId}"></div>`);
    REACTION_EMOJIS.forEach((emoji) => {
      const r = (reactions || []).find(x => x.emoji === emoji) || { emoji, count: 0, userIds: [], names: [] };
      const mine = Array.isArray(r.userIds) && r.userIds.includes(state.user.id);
      const btn = el(`<button type="button" class="reaction-btn ${mine ? 'mine' : ''}"><span>${emoji}</span>${r.count ? `<span class="reaction-count">${r.count}</span>` : ''}</button>`);
      if (r.count && r.names && r.names.length) btn.title = r.names.join(', ');
      btn.addEventListener('click', () => reactToMessage(msgId, emoji));
      bar.appendChild(btn);
    });
    return bar;
  }

  async function reactToMessage(msgId, emoji) {
    if (!state.chat || state.chat.type !== 'turma') return;
    try {
      const data = await api(`/api/turmas/${state.chat.id}/messages/${msgId}/react`, { method: 'POST', body: { emoji } });
      applyReactionUpdate({ turmaId: state.chat.id, messageId: msgId, reactions: data.reactions });
    } catch (err) {
      alert('Erro ao reagir: ' + err.message);
    }
  }

  function applyReactionUpdate(data) {
    if (!state.chat || state.chat.type !== 'turma' || state.chat.id !== data.turmaId) return;
    const oldBar = document.querySelector(`#chat-messages .reactions-bar[data-msg-id="${data.messageId}"]`);
    if (!oldBar) return;
    oldBar.replaceWith(renderReactionsBar(data.messageId, data.reactions));
  }

  function markMessageDeleted(id, deletedByName) {
    const wrap = document.querySelector(`#chat-messages [data-msg-id="${id}"]`);
    if (!wrap) return;
    const bubble = wrap.querySelector('.bubble');
    bubble.classList.add('deleted');
    bubble.textContent = deletedByName ? `Mensagem removida por ${deletedByName}` : 'Mensagem removida';
    const delBtn = wrap.querySelector('.msg-del');
    if (delBtn) delBtn.remove();
  }

  async function deleteMessage(id) {
    if (!confirm('Apagar esta mensagem para todos?')) return;
    try {
      const endpoint = state.chat.type === 'turma' ? `/api/messages/${id}` : `/api/dm-messages/${id}`;
      await api(endpoint, { method: 'DELETE' });
      markMessageDeleted(id, state.user.name);
    } catch (err) {
      alert('Erro ao apagar: ' + err.message);
    }
  }

  // Apaga so para mim (a outra pessoa da conversa continua vendo normalmente).
  async function hideMessageForMe(id) {
    if (!confirm('Apagar esta mensagem somente para voce? A outra pessoa continua vendo normalmente.')) return;
    try {
      await api(`/api/dm-messages/${id}/hide-for-me`, { method: 'POST' });
      const wrap = document.querySelector(`#chat-messages [data-msg-id="${id}"]`);
      if (wrap) wrap.remove();
    } catch (err) {
      alert('Erro ao apagar mensagem: ' + err.message);
    }
  }

  function scrollChatToBottom() {
    const box = document.getElementById('chat-messages');
    box.scrollTop = box.scrollHeight;
  }

  const chatText = document.getElementById('chat-text');
  const fileInput = document.getElementById('file-input');
  let pendingFile = null;

  document.getElementById('btn-attach').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    pendingFile = fileInput.files[0] || null;
    document.getElementById('btn-attach').textContent = pendingFile ? '✅' : '📎';
  });

  chatText.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  document.getElementById('btn-send').addEventListener('click', sendMessage);

  async function sendMessage() {
    if (!state.chat) return;
    const text = chatText.value.trim();
    if (!text && !pendingFile) return;
    let attachmentId = null;
    const base = state.chat.type === 'turma' ? `/api/turmas/${state.chat.id}` : `/api/conversations/${state.chat.id}`;
    try {
      if (pendingFile) {
        const fd = new FormData();
        fd.append('file', pendingFile);
        const up = await api(`${base}/attachments`, { method: 'POST', body: fd });
        attachmentId = up.attachmentId;
      }
      const body = { content: text, attachmentId };
      if (state.chat.type === 'turma' && state.replyingTo) {
        body.replyToMessageId = state.replyingTo.id;
      }
      await api(`${base}/messages`, { method: 'POST', body });
      chatText.value = '';
      pendingFile = null;
      fileInput.value = '';
      document.getElementById('btn-attach').textContent = '📎';
      state.replyingTo = null;
      hideReplyPreview();
    } catch (err) {
      alert('Erro ao enviar: ' + err.message);
    }
  }

  // ------------------------------------------------------------------
  // Mensagens privadas (conversas 1:1)
  // ------------------------------------------------------------------
  async function loadConversations() {
    const data = await api('/api/conversations');
    state.conversations = data.conversations;
    updateUnreadNavBadges();
    const grid = document.getElementById('conversa-grid');
    grid.innerHTML = '';
    if (!data.conversations.length) {
      grid.innerHTML = '<div class="empty-state">Nenhuma conversa ainda. Clique em "Nova conversa" para falar com a equipe.</div>';
      return;
    }
    data.conversations.forEach(c => {
      const card = el(`<div class="turma-card conversa-card">
        <button class="btn-delete-conversa" title="Excluir conversa (so para voce)">🗑</button>
        <h3>${avatarHtml(c.other, 'small')} ${escapeHtml(c.other.name)} ${roleBadge(c.other.role, c.other.roleLabel)} ${c.unread_count > 0 ? `<span class="unread-badge">${c.unread_count}</span>` : ''}</h3>
        <p>${c.lastMessagePreview ? escapeHtml(c.lastMessagePreview) : 'Nenhuma mensagem ainda'}</p>
      </div>`);
      card.addEventListener('click', () => openConversation(c));
      card.querySelector('.btn-delete-conversa').addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!confirm(`Excluir a conversa com ${c.other.name}? Ela some so da sua lista - ${c.other.name} continua vendo as mensagens normalmente.`)) return;
        try {
          await api(`/api/conversations/${c.id}`, { method: 'DELETE' });
          loadConversations();
        } catch (err) {
          alert('Erro ao excluir conversa: ' + err.message);
        }
      });
      grid.appendChild(card);
    });
  }

  document.getElementById('btn-new-conversa').addEventListener('click', async () => {
    let contacts = [];
    try {
      const data = await api('/api/conversations/contacts');
      contacts = data.contacts;
    } catch (err) {
      alert('Erro ao carregar contatos: ' + err.message);
      return;
    }
    function contactRowHtml(c) {
      return `
      <div class="member-row contact-row" data-user-id="${c.id}" style="cursor:pointer">
        ${avatarHtml(c)}
        ${roleBadge(c.role, c.roleLabel)}
        <div><div class="name">${escapeHtml(c.name)}</div></div>
      </div>`;
    }
    const modal = openModal(`
      <h3>Nova conversa</h3>
      <p style="font-size:13px;color:#666">Responsaveis so podem falar com a equipe (nunca com outros responsaveis).</p>
      <input type="text" id="contact-search" class="search-input" placeholder="Buscar por nome..." style="margin-bottom:10px" />
      <div id="contact-rows">${contacts.map(contactRowHtml).join('') || '<p>Nenhum contato disponivel no momento.</p>'}</div>
      <div class="modal-actions"><button class="btn secondary" id="cancel-conversa">Fechar</button></div>
    `);
    function wireContactRows() {
      modal.querySelectorAll('.contact-row').forEach(row => {
        row.addEventListener('click', async () => {
          const userId = Number(row.dataset.userId);
          try {
            const data = await api('/api/conversations', { method: 'POST', body: { userId } });
            closeModal();
            await loadConversations();
            openConversation(data.conversation);
          } catch (err) {
            alert('Erro ao iniciar conversa: ' + err.message);
          }
        });
      });
    }
    wireContactRows();
    const searchInput = document.getElementById('contact-search');
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        const q = searchInput.value.trim().toLowerCase();
        const filtered = q ? contacts.filter(c => c.name.toLowerCase().includes(q)) : contacts;
        document.getElementById('contact-rows').innerHTML =
          filtered.map(contactRowHtml).join('') || '<p>Nenhum contato encontrado.</p>';
        wireContactRows();
      });
      searchInput.focus();
    }
    document.getElementById('cancel-conversa').addEventListener('click', closeModal);
  });

  async function openConversation(conv) {
    state.chat = { type: 'conversation', id: conv.id, name: conv.other.name };
    state.replyingTo = null;
    hideReplyPreview();
    document.getElementById('view-chat').classList.remove('hidden');
    NAV_VIEWS.forEach(v => document.getElementById('view-' + v).classList.add('hidden'));
    document.querySelector('.nav-tabs').classList.add('hidden');
    document.getElementById('chat-turma-name').innerHTML =
      `${avatarHtml(conv.other, 'small')} ${escapeHtml(conv.other.name)} ${roleBadge(conv.other.role, conv.other.roleLabel)}`;
    document.getElementById('btn-invite').classList.add('hidden');
    document.getElementById('btn-poll').classList.add('hidden');
    document.getElementById('btn-members').classList.add('hidden');
    document.getElementById('chat-input-bar').classList.remove('hidden');
    document.getElementById('audit-note').classList.add('hidden');
    document.getElementById('chat-messages').innerHTML = '';

    state.socket.emit('join_conversation', conv.id);
    const data = await api(`/api/conversations/${conv.id}/messages`);
    data.messages.forEach(appendMessage);
    scrollChatToBottom();
    markConversationAsRead(conv.id);
  }

  // ------------------------------------------------------------------
  // Auditoria de conversas privadas (Direcao) - visualizacao somente leitura
  // ------------------------------------------------------------------
  async function loadAuditoria() {
    let conversations = [];
    try {
      const data = await api('/api/admin/conversations');
      conversations = data.conversations;
    } catch (err) {
      document.getElementById('auditoria-list').innerHTML = `<div class="empty-state">Erro ao carregar: ${escapeHtml(err.message)}</div>`;
      return;
    }
    state.auditoriaConversations = conversations;
    renderAuditoriaList(conversations);
    document.getElementById('auditoria-search').oninput = () => {
      const q = document.getElementById('auditoria-search').value.trim().toLowerCase();
      const filtered = !q ? conversations : conversations.filter(c =>
        (c.userA && c.userA.name.toLowerCase().includes(q)) || (c.userB && c.userB.name.toLowerCase().includes(q))
      );
      renderAuditoriaList(filtered);
    };
  }

  function renderAuditoriaList(conversations) {
    const list = document.getElementById('auditoria-list');
    list.innerHTML = '';
    if (!conversations.length) {
      list.innerHTML = '<div class="empty-state">Nenhuma conversa encontrada.</div>';
      return;
    }
    conversations.forEach(c => {
      const nameA = c.userA ? c.userA.name : '?';
      const nameB = c.userB ? c.userB.name : '?';
      const card = el(`<div class="turma-card conversa-card">
        <h3>${escapeHtml(nameA)} ↔ ${escapeHtml(nameB)}</h3>
        <p>${c.lastMessagePreview ? escapeHtml(c.lastMessagePreview) : 'Nenhuma mensagem ainda'} · ${c.messageCount} mensagem(ns)</p>
      </div>`);
      card.addEventListener('click', () => openAuditConversation(c));
      list.appendChild(card);
    });
  }

  async function openAuditConversation(conv) {
    const nameA = conv.userA ? conv.userA.name : '?';
    const nameB = conv.userB ? conv.userB.name : '?';
    state.chat = { type: 'audit', id: conv.id, name: `${nameA} ↔ ${nameB}` };
    document.getElementById('view-chat').classList.remove('hidden');
    NAV_VIEWS.forEach(v => document.getElementById('view-' + v).classList.add('hidden'));
    document.querySelector('.nav-tabs').classList.add('hidden');
    document.getElementById('chat-turma-name').textContent = `${nameA} ↔ ${nameB}`;
    document.getElementById('btn-invite').classList.add('hidden');
    document.getElementById('btn-poll').classList.add('hidden');
    document.getElementById('btn-members').classList.add('hidden');
    document.getElementById('chat-input-bar').classList.add('hidden');
    document.getElementById('audit-note').classList.remove('hidden');
    document.getElementById('chat-messages').innerHTML = '';

    try {
      const data = await api(`/api/admin/conversations/${conv.id}/messages`);
      data.messages.forEach(appendMessage);
      scrollChatToBottom();
    } catch (err) {
      alert('Erro ao carregar conversa: ' + err.message);
    }
  }

  function markConversationAsRead(conversationId) {
    const c = state.conversations.find(x => x.id === conversationId);
    if (c) c.unread_count = 0;
    updateUnreadNavBadges();
    api(`/api/conversations/${conversationId}/read`, { method: 'POST' }).catch(() => {});
  }

  // ------------------------------------------------------------------
  // Cardapio
  // ------------------------------------------------------------------
  const MEAL_TYPES = ['Café da Manhã', 'Almoço', 'Café da Tarde', 'Lanche Final'];

  document.getElementById('cardapio-date').addEventListener('change', loadCardapio);

  async function loadCardapio() {
    const date = document.getElementById('cardapio-date').value || todayStr();
    const data = await api('/api/cardapio?date=' + date);
    const list = document.getElementById('cardapio-list');
    list.innerHTML = '';
    if (!data.cardapio.length) {
      list.innerHTML = '<div class="empty-state">Nenhuma refeicao registrada para este dia.</div>';
      return;
    }
    data.cardapio.forEach(item => {
      const canDelete = item.created_by === state.user.id || CARDAPIO_ADMIN_ROLES.includes(state.user.role);
      const canEdit = CARDAPIO_EDIT_ROLES.includes(state.user.role);
      const card = el(`<div class="meal-card">
        <div class="meal-type">${escapeHtml(item.meal_type)}</div>
        <div class="meal-desc">${escapeHtml(item.description)}</div>
        <div class="meal-foot">
          <span>Publicado por ${escapeHtml(item.author_name)}</span>
          <span>
            ${canEdit ? '<button class="btn ghost" style="padding:2px 8px;font-size:11px" data-edit="' + item.id + '">editar</button>' : ''}
            ${canDelete ? '<button class="btn ghost" style="padding:2px 8px;font-size:11px" data-del="' + item.id + '">remover</button>' : ''}
          </span>
        </div>
      </div>`);
      const delBtn = card.querySelector('[data-del]');
      if (delBtn) delBtn.addEventListener('click', async () => {
        try { await api('/api/cardapio/' + item.id, { method: 'DELETE' }); loadCardapio(); }
        catch (err) { alert(err.message); }
      });
      const editBtn = card.querySelector('[data-edit]');
      if (editBtn) editBtn.addEventListener('click', () => openMealModal(item));
      list.appendChild(card);
    });
  }

  document.getElementById('btn-new-meal').addEventListener('click', () => openMealModal(null));

  function openMealModal(existingItem) {
    const isEdit = !!existingItem;
    const date = isEdit ? existingItem.date : (document.getElementById('cardapio-date').value || todayStr());
    openModal(`
      <h3>${isEdit ? 'Editar refeicao' : 'Adicionar refeicao'}</h3>
      <div class="field"><label>Data</label><input type="date" id="meal-date" value="${date}" /></div>
      <div class="field"><label>Refeicao</label>
        <select id="meal-type">${MEAL_TYPES.map(m => `<option${isEdit && m === existingItem.meal_type ? ' selected' : ''}>${m}</option>`).join('')}</select>
      </div>
      <div class="field"><label>O que foi oferecido</label><textarea id="meal-desc" rows="3" placeholder="Ex: Arroz, feijao, frango grelhado, salada e suco de laranja">${isEdit ? escapeHtml(existingItem.description) : ''}</textarea></div>
      <div class="error-msg" id="meal-error"></div>
      <div class="modal-actions">
        <button class="btn secondary" id="cancel-meal">Cancelar</button>
        <button class="btn" id="confirm-meal">Salvar</button>
      </div>
    `);
    document.getElementById('cancel-meal').addEventListener('click', closeModal);
    document.getElementById('confirm-meal').addEventListener('click', async () => {
      try {
        const body = {
          date: document.getElementById('meal-date').value,
          mealType: document.getElementById('meal-type').value,
          description: document.getElementById('meal-desc').value
        };
        if (isEdit) {
          await api('/api/cardapio/' + existingItem.id, { method: 'PUT', body });
        } else {
          await api('/api/cardapio', { method: 'POST', body });
        }
        closeModal();
        document.getElementById('cardapio-date').value = body.date;
        loadCardapio();
      } catch (err) {
        document.getElementById('meal-error').textContent = err.message;
      }
    });
  }

  // ------------------------------------------------------------------
  // Financeiro
  // ------------------------------------------------------------------
  const FIN_MONTH_NAMES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  function finMonthLabel(monthStr) {
    const [y, m] = monthStr.split('-');
    return `${FIN_MONTH_NAMES[Number(m) - 1]}/${y}`;
  }

  document.getElementById('btn-fin-close-detail').addEventListener('click', () => {
    document.getElementById('fin-month-detail').classList.add('hidden');
  });

  // So mostra o saldo geral por padrao; os meses ficam listados embaixo e so
  // ao clicar num deles e que aparecem os recebimentos/gastos detalhados.
  async function loadFinanceiro() {
    document.getElementById('fin-month-detail').classList.add('hidden');
    await refreshFinSummary();
  }

  // Atualiza saldo geral, lista de meses e parcelas pendentes, sem mexer na
  // visibilidade do painel de detalhe do mes (usado tambem apos apagar um
  // lancamento de dentro do detalhe, pra nao fechar o painel).
  async function refreshFinSummary() {
    const [all, resumo, pendentes] = await Promise.all([
      api('/api/financeiro'),
      api('/api/financeiro/resumo-mensal'),
      api('/api/financeiro/parcelas-pendentes')
    ]);
    document.getElementById('fin-saldo-geral').textContent = fmtBRL(all.totals.saldo);

    const monthsList = document.getElementById('fin-months-list');
    monthsList.innerHTML = '';
    if (!resumo.meses.length) {
      monthsList.innerHTML = '<div class="empty-state">Nenhum lançamento ainda.</div>';
    } else {
      resumo.meses.forEach((m) => {
        const row = el(`<div class="member-row" style="cursor:pointer" data-month="${m.month}">
          <div><div class="name">${finMonthLabel(m.month)}</div></div>
          <div class="spacer"></div>
          <div class="amount-${m.saldo >= 0 ? 'receita' : 'despesa'}" style="font-weight:600">${fmtBRL(m.saldo)}</div>
        </div>`);
        row.addEventListener('click', () => openFinMonthDetail(m.month));
        monthsList.appendChild(row);
      });
    }

    const pendWrap = document.getElementById('fin-parcelas-pendentes-wrap');
    const pendList = document.getElementById('fin-parcelas-pendentes-list');
    pendList.innerHTML = '';
    if (pendentes.pendentes.length) {
      pendWrap.classList.remove('hidden');
      pendentes.pendentes.forEach((item) => {
        const row = el(`<div class="member-row">
          <div>
            <div class="name">${escapeHtml(item.description)}</div>
            <div class="child">Vence em ${item.date.split('-').reverse().join('/')} · lançado por ${escapeHtml(item.author_name)}</div>
          </div>
          <div class="spacer"></div>
          <div class="amount-despesa" style="font-weight:600">${fmtBRL(item.amount)}</div>
          ${FIN_MANAGE_ROLES.includes(state.user.role) ? `<button class="btn ghost" style="padding:2px 8px;font-size:11px;margin-left:8px" data-quitar="${item.id}">quitar agora</button>` : ''}
          ${FIN_DELETE_ROLES.includes(state.user.role) ? `<button class="btn ghost" style="padding:2px 8px;font-size:11px;margin-left:4px" data-del-parcela="${item.id}">x</button>` : ''}
        </div>`);
        const quitarBtn = row.querySelector('[data-quitar]');
        if (quitarBtn) quitarBtn.addEventListener('click', async () => {
          try {
            await api(`/api/financeiro/${item.id}/quitar`, { method: 'POST' });
            loadFinanceiro();
          } catch (err) {
            alert('Erro ao quitar: ' + err.message);
          }
        });
        const delBtn = row.querySelector('[data-del-parcela]');
        if (delBtn) delBtn.addEventListener('click', async () => {
          if (!confirm('Remover esta parcela?')) return;
          await api('/api/financeiro/' + item.id, { method: 'DELETE' });
          loadFinanceiro();
        });
        pendList.appendChild(row);
      });
    } else {
      pendWrap.classList.add('hidden');
    }
  }

  async function openFinMonthDetail(month) {
    const data = await api('/api/financeiro?month=' + month);
    document.getElementById('fin-detail-title').textContent = finMonthLabel(month);
    document.getElementById('fin-receitas').textContent = fmtBRL(data.totals.receitas);
    document.getElementById('fin-despesas').textContent = fmtBRL(data.totals.despesas);
    document.getElementById('fin-saldo').textContent = fmtBRL(data.totals.saldo);
    const tbody = document.getElementById('fin-tbody');
    tbody.innerHTML = '';
    data.lancamentos.forEach(item => {
      const tr = el(`<tr>
        <td>${item.date.split('-').reverse().join('/')}</td>
        <td>${item.type === 'receita' ? 'Receita' : 'Despesa'}</td>
        <td>${escapeHtml(item.description)}</td>
        <td class="amount-${item.type}">${fmtBRL(item.amount)}</td>
        <td>${escapeHtml(item.author_name)}</td>
        <td>${FIN_DELETE_ROLES.includes(state.user.role) ? '<button class="btn ghost" style="padding:2px 8px;font-size:11px" data-del="' + item.id + '">x</button>' : ''}</td>
      </tr>`);
      const delBtn = tr.querySelector('[data-del]');
      if (delBtn) delBtn.addEventListener('click', async () => {
        if (!confirm('Remover este lancamento?')) return;
        await api('/api/financeiro/' + item.id, { method: 'DELETE' });
        await refreshFinSummary();
        openFinMonthDetail(month);
      });
      tbody.appendChild(tr);
    });
    document.getElementById('fin-month-detail').classList.remove('hidden');
  }

  // ------------------------------------------------------------------
  // Recados com ciencia obrigatoria
  // ------------------------------------------------------------------

  // Busca recados pendentes e comeca a mostrar um de cada vez, em tela cheia.
  // Enquetes pendentes so comecam a aparecer depois que os recados acabarem.
  async function checkPendingRecados() {
    try {
      const data = await api('/api/recados/pending');
      data.pending.forEach((r) => {
        if (!state.recadoQueue.some(q => q.id === r.id)) state.recadoQueue.push(r);
      });
      showNextRecado();
    } catch (err) {
      // silencioso: nao trava o app se essa checagem falhar
    }
    checkPendingEnquetes();
  }

  function showNextRecado() {
    const overlay = document.getElementById('recado-overlay');
    updateUnreadNavBadges();
    const forced = state.forceOverlay; state.forceOverlay = false;
    if (state.deferOverlays && !forced) { overlay.classList.add('hidden'); return; }
    if (!state.recadoQueue.length) {
      overlay.classList.add('hidden');
      showNextEnquete();
      return;
    }
    const r = state.recadoQueue[0];
    document.getElementById('recado-author').textContent = r.createdByName ? `Enviado por ${r.createdByName}` : '';
    const box = document.getElementById('recado-message');
    box.innerHTML = '';
    if (r.message) {
      const p = document.createElement('div');
      p.textContent = r.message;
      p.style.whiteSpace = 'pre-wrap';
      box.appendChild(p);
    }
    if (r.attachment) {
      renderRecadoAttachmentAuto(box, r.id, r.attachment);
    }
    overlay.classList.remove('hidden');
  }

  // Monta a foto/PDF anexado a um recado pra usar em listas (ex: tela de
  // gestao de recados) - imagem aparece direto, PDF vira um "chip" clicavel
  // que abre o visualizador do app.
  function renderRecadoAttachment(recadoId, attachment) {
    const url = `/api/recados/${recadoId}/attachment`;
    if (attachment.kind === 'imagem') {
      const img = el(`<img class="chat-thumb" style="max-width:100%;margin-top:8px" src="${url}" oncontextmenu="return false" draggable="false" />`);
      img.addEventListener('click', () => openImageViewer(url));
      return img;
    }
    const chip = el(`<div class="pdf-chip" style="margin-top:8px">📄 ${escapeHtml(attachment.name || 'Documento PDF')}</div>`);
    chip.addEventListener('click', () => openPdfViewer(url));
    return chip;
  }

  // Igual acima, mas para o popup de ciencia obrigatoria: aqui a imagem OU o
  // PDF aparecem prontos na tela, sem precisar clicar em nada pra abrir.
  function renderRecadoAttachmentAuto(container, recadoId, attachment) {
    const url = `/api/recados/${recadoId}/attachment`;
    if (attachment.kind === 'imagem') {
      const img = el(`<img class="chat-thumb" style="max-width:100%;max-height:none;margin-top:8px" src="${url}" oncontextmenu="return false" draggable="false" />`);
      img.addEventListener('click', () => openImageViewer(url));
      container.appendChild(img);
      return;
    }
    // PDF: renderiza as paginas direto dentro do card, igual ao visualizador
    // do chat, mas sem precisar abrir nada separado.
    const wrap = document.createElement('div');
    wrap.style.marginTop = '8px';
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '10px';
    container.appendChild(wrap);
    (async () => {
      try {
        const res = await fetch(url, { credentials: 'same-origin' });
        const buf = await res.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const viewport = page.getViewport({ scale: 1.1 });
          const canvas = document.createElement('canvas');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          canvas.style.maxWidth = '100%';
          canvas.style.borderRadius = '8px';
          canvas.oncontextmenu = () => false;
          wrap.appendChild(canvas);
          await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        }
      } catch (err) {
        const chip = el(`<div class="pdf-chip">📄 ${escapeHtml(attachment.name || 'Documento PDF')} (toque para abrir)</div>`);
        chip.addEventListener('click', () => openPdfViewer(url));
        wrap.appendChild(chip);
      }
    })();
  }

  document.getElementById('btn-recado-ack').addEventListener('click', async () => {
    if (!state.recadoQueue.length) return;
    const r = state.recadoQueue[0];
    const btn = document.getElementById('btn-recado-ack');
    btn.disabled = true;
    try {
      await api(`/api/recados/${r.id}/ack`, { method: 'POST' });
      state.recadoQueue.shift();
      showNextRecado();
    } catch (err) {
      alert('Erro ao confirmar: ' + err.message);
    } finally {
      btn.disabled = false;
    }
  });

  // "Responder depois": fecha as telas obrigatorias; o que falta responder
  // fica na aba Recados ate a pessoa responder.
  function adiarOverlays() {
    state.deferOverlays = true;
    ['recado-overlay', 'enquete-overlay', 'uniforme-overlay'].forEach(id => document.getElementById(id).classList.add('hidden'));
    updateUnreadNavBadges();
    showView('recados');
  }
  document.querySelectorAll('#recado-overlay [data-later], #enquete-overlay [data-later]').forEach(b => b.addEventListener('click', adiarOverlays));

  // Lista, na aba Recados, tudo que ainda espera resposta (recados, enquetes, uniforme).
  function renderPendenciasRecados() {
    const box = document.getElementById('recados-pendencias');
    if (!box || !state.user) return;
    const itens = [];
    state.recadoQueue.forEach((r) => itens.push({
      tipo: 'recado', id: r.id, icone: '📢', titulo: 'Recado' + (r.createdByName ? ' de ' + r.createdByName : ''),
      texto: r.message ? (r.message.length > 160 ? r.message.slice(0, 160) + '…' : r.message) : (r.attachment ? 'Anexo (foto ou PDF)' : ''),
      botao: 'Ler e dar ciência'
    }));
    state.enqueteQueue.forEach((e) => itens.push({ tipo: 'enquete', id: e.id, icone: '📊', titulo: 'Enquete', texto: e.question, botao: 'Responder' }));
    state.uniformeQueue.forEach((c) => itens.push({
      tipo: 'uniforme', id: c.memberId, icone: '👕', titulo: 'Uniforme escolar - ' + c.childName,
      texto: 'Informe o tamanho e se tem interesse em tênis e mochila.', botao: 'Responder'
    }));
    if (!itens.length) {
      box.innerHTML = '<div class="pend-vazio"><div class="pend-vazio-icone">✔</div>Tudo em dia! Nenhum recado esperando resposta.</div>';
      return;
    }
    box.innerHTML = '';
    itens.forEach((it) => {
      const card = el(`<div class="pend-card">
        <div class="pend-icone">${it.icone}</div>
        <div class="pend-corpo"><b>${escapeHtml(it.titulo)}</b><p>${escapeHtml(it.texto)}</p></div>
        <button class="btn">${it.botao}</button>
      </div>`);
      card.querySelector('button').addEventListener('click', () => {
        state.forceOverlay = true;
        if (it.tipo === 'recado') {
          const i = state.recadoQueue.findIndex(q => q.id === it.id);
          if (i > 0) state.recadoQueue.unshift(state.recadoQueue.splice(i, 1)[0]);
          showNextRecado();
        } else if (it.tipo === 'enquete') {
          const i = state.enqueteQueue.findIndex(q => q.id === it.id);
          if (i > 0) state.enqueteQueue.unshift(state.enqueteQueue.splice(i, 1)[0]);
          document.getElementById('recado-overlay').classList.add('hidden');
          showNextEnquete();
        } else {
          const i = state.uniformeQueue.findIndex(q => q.memberId === it.id);
          if (i > 0) state.uniformeQueue.unshift(state.uniformeQueue.splice(i, 1)[0]);
          showNextUniforme();
        }
      });
      box.appendChild(card);
    });
  }

  async function loadRecadosScreen() {
    if (!RECADO_CREATE_ROLES.includes(state.user.role)) return;
    loadEnquetesScreen(); // a tela "Recados" mostra tambem as enquetes
    let announcements = [];
    try {
      const data = await api('/api/recados');
      announcements = data.announcements;
    } catch (err) {
      document.getElementById('recados-list').innerHTML = `<div class="empty-state">Erro ao carregar: ${escapeHtml(err.message)}</div>`;
      return;
    }
    const list = document.getElementById('recados-list');
    list.innerHTML = '';
    if (!announcements.length) {
      list.innerHTML = '<div class="empty-state">Nenhum recado enviado ainda.</div>';
      return;
    }
    announcements.forEach((a) => {
      const audience = a.audienceType === 'turma' ? `Turma: ${escapeHtml(a.turmaName || '?')}` : 'Todo mundo';
      const card = el(`<div class="recado-card-admin${a.canceled ? ' canceled' : ''}">
        ${a.message ? `<div class="recado-admin-msg">${escapeHtml(a.message)}</div>` : ''}
        <div class="recado-admin-meta">
          <span>${a.attachment ? (a.attachment.kind === 'imagem' ? '🖼️' : '📄') + ' anexo · ' : ''}${audience} · por ${escapeHtml(a.createdByName)} · ${fmtDateTime(a.createdAt)}${a.canceled ? ' · <b>cancelado</b>' : ''}</span>
          <span>
            <span class="recado-admin-progress">${a.ackedCount}/${a.total} confirmaram</span>
            <button class="btn ghost" style="padding:2px 8px;font-size:11px;margin-left:8px" data-view-acks="${a.id}">ver lista</button>
            ${a.canCancel ? `<button class="btn ghost" style="padding:2px 8px;font-size:11px;margin-left:4px;color:#c0392b" data-cancel="${a.id}">🗑 apagar</button>` : ''}
          </span>
        </div>
      </div>`);
      if (a.attachment) card.insertBefore(renderRecadoAttachment(a.id, a.attachment), card.querySelector('.recado-admin-meta'));
      card.querySelector('[data-view-acks]').addEventListener('click', () => openRecadoAcksModal(a.id));
      const cancelBtn = card.querySelector('[data-cancel]');
      if (cancelBtn) cancelBtn.addEventListener('click', async () => {
        if (!confirm('Apagar este recado de vez? Ele some para todo mundo (pais e gestao), junto com a lista de confirmacoes e o anexo. Nao da para desfazer.')) return;
        try {
          await api(`/api/recados/${a.id}`, { method: 'DELETE' });
          loadRecadosScreen();
        } catch (err) {
          alert('Erro ao apagar: ' + err.message);
        }
      });
      list.appendChild(card);
    });
  }

  async function openRecadoAcksModal(recadoId) {
    let acks;
    try {
      acks = await api(`/api/recados/${recadoId}/acks`);
    } catch (err) {
      alert('Erro ao carregar confirmacoes: ' + err.message);
      return;
    }
    renderRecadoAcksModal(recadoId, acks);
  }

  function renderRecadoAcksModal(recadoId, acks) {
    const rows = acks.people.map(p => `
      <div class="acks-row">
        <span>${escapeHtml(p.name)}</span>
        <span class="${p.acked ? 'ack-yes' : 'ack-no'}">${p.acked ? '✔ confirmou' : 'aguardando'}</span>
      </div>`).join('');
    const modal = openModal(`
      <h3>Confirmações (${acks.ackedCount}/${acks.total})</h3>
      <div class="acks-list">${rows || '<p>Ninguem na audiencia deste recado.</p>'}</div>
      <div class="modal-actions"><button class="btn secondary" id="close-acks">Fechar</button></div>
    `);
    document.getElementById('close-acks').addEventListener('click', closeModal);
    modal.dataset.recadoId = recadoId;
  }

  // Lista de turmas com caixinhas (marcar mais de uma) + botao "Selecionar todas".
  // Usado nos recados e no calendario. Os botoes sao ligados por clique
  // delegado no document, entao funciona em qualquer modal.
  function turmaCheckboxListHtml(id, turmas, selectedIds) {
    const sel = new Set((selectedIds || []).map(Number));
    if (!turmas.length) return '<p style="font-size:13px;color:#999">Nenhuma turma encontrada.</p>';
    return `<div class="turma-check-list" id="${id}">
      <button type="button" class="btn ghost turma-check-all" data-list="${id}" style="padding:2px 10px;font-size:12px;margin-bottom:6px">Selecionar todas</button>
      ${turmas.map(t => `<label class="turma-check-row"><input type="checkbox" value="${t.id}" ${sel.has(Number(t.id)) ? 'checked' : ''} /> <span>${escapeHtml(t.name)}</span></label>`).join('')}
    </div>`;
  }
  function getCheckedTurmaIds(id) {
    const box = document.getElementById(id);
    if (!box) return [];
    return Array.from(box.querySelectorAll('input[type="checkbox"]:checked')).map(i => Number(i.value));
  }
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.turma-check-all');
    if (!btn) return;
    const box = document.getElementById(btn.dataset.list);
    if (!box) return;
    const boxes = Array.from(box.querySelectorAll('input[type="checkbox"]'));
    const allChecked = boxes.every(b => b.checked);
    boxes.forEach(b => { b.checked = !allChecked; });
    btn.textContent = allChecked ? 'Selecionar todas' : 'Limpar seleção';
  });

  document.getElementById('btn-new-recado').addEventListener('click', async () => {
    let turmas = [];
    try {
      const data = await api('/api/turmas/all');
      turmas = data.turmas;
    } catch (err) { /* segue sem a lista de turmas se falhar */ }
    openModal(`
      <h3>Novo recado</h3>
      <p style="font-size:13px;color:#666">Aparece em tela cheia assim que a pessoa abrir o app, e so some depois que ela der ciencia.</p>
      <div class="field"><label>Mensagem (opcional se anexar uma imagem/PDF)</label><textarea id="recado-text" rows="4" placeholder="Escreva o recado..."></textarea></div>
      <div class="field"><label>Anexar imagem ou PDF (opcional - pode ser um banner, cartaz, comunicado escaneado etc.)</label>
        <input type="file" id="recado-file" accept="image/*,application/pdf" />
        <div id="recado-file-preview" style="margin-top:8px"></div>
      </div>
      <div class="field"><label>Para quem</label>
        <select id="recado-audience">
          <option value="all">Todo mundo</option>
          <option value="turma">Turmas especificas (pode marcar mais de uma)</option>
        </select>
      </div>
      <div class="field hidden" id="recado-turma-field"><label>Turmas</label>
        ${turmaCheckboxListHtml('recado-turmas', turmas, [])}
      </div>
      <div class="error-msg" id="recado-error"></div>
      <div class="modal-actions">
        <button class="btn secondary" id="cancel-recado">Cancelar</button>
        <button class="btn" id="confirm-recado">Enviar</button>
      </div>
    `);
    document.getElementById('recado-audience').addEventListener('change', (e) => {
      document.getElementById('recado-turma-field').classList.toggle('hidden', e.target.value !== 'turma');
    });
    document.getElementById('recado-file').addEventListener('change', (e) => {
      const file = e.target.files[0];
      const preview = document.getElementById('recado-file-preview');
      preview.innerHTML = '';
      if (file) {
        preview.textContent = `📎 ${file.name}`;
      }
    });
    document.getElementById('cancel-recado').addEventListener('click', closeModal);
    document.getElementById('confirm-recado').addEventListener('click', async () => {
      const message = document.getElementById('recado-text').value.trim();
      const file = document.getElementById('recado-file').files[0] || null;
      const audienceType = document.getElementById('recado-audience').value;
      const turmaIds = audienceType === 'turma' ? getCheckedTurmaIds('recado-turmas') : [];
      if (!message && !file) {
        document.getElementById('recado-error').textContent = 'Escreva o recado ou anexe uma imagem/PDF';
        return;
      }
      if (audienceType === 'turma' && !turmaIds.length) {
        document.getElementById('recado-error').textContent = 'Marque pelo menos uma turma';
        return;
      }
      const fd = new FormData();
      fd.append('message', message);
      fd.append('audienceType', audienceType);
      if (turmaIds.length) fd.append('turmaIds', JSON.stringify(turmaIds));
      if (file) fd.append('file', file);
      try {
        await api('/api/recados', { method: 'POST', body: fd });
        closeModal();
        loadRecadosScreen();
      } catch (err) {
        document.getElementById('recado-error').textContent = err.message;
      }
    });
  });

  // ------------------------------------------------------------------
  // Enquetes avulsas - mesma logica dos recados: tela cheia obrigatoria ate
  // votar, mostrada so depois que os recados pendentes acabarem.
  // ------------------------------------------------------------------
  async function checkPendingEnquetes() {
    try {
      const data = await api('/api/enquetes/pending');
      data.pending.forEach((e) => {
        if (!state.enqueteQueue.some(q => q.id === e.id)) state.enqueteQueue.push(e);
      });
      // So mostra a enquete se nao tiver recado pendente travando a tela agora.
      if (document.getElementById('recado-overlay').classList.contains('hidden')) {
        showNextEnquete();
      }
    } catch (err) {
      // silencioso: nao trava o app se essa checagem falhar
    }
    checkPendingUniforme();
  }

  function showNextEnquete() {
    const overlay = document.getElementById('enquete-overlay');
    updateUnreadNavBadges();
    const forced = state.forceOverlay; state.forceOverlay = false;
    if (state.deferOverlays && !forced) { overlay.classList.add('hidden'); return; }
    if (!state.enqueteQueue.length) {
      overlay.classList.add('hidden');
      showNextUniforme();
      return;
    }
    const e = state.enqueteQueue[0];
    document.getElementById('enquete-author').textContent = e.createdByName ? `Enviado por ${e.createdByName}` : '';
    document.getElementById('enquete-question').textContent = e.question;
    const wrap = document.getElementById('enquete-options-wrap');
    wrap.innerHTML = '';
    const voteBtn = document.getElementById('btn-enquete-vote');
    voteBtn.disabled = true;
    let selectedId = null;
    e.options.forEach((opt) => {
      const optBtn = el(`<button type="button" class="poll-option" data-option-id="${opt.id}"><div class="poll-option-row"><span class="poll-option-text">${escapeHtml(opt.text)}</span></div></button>`);
      optBtn.addEventListener('click', () => {
        selectedId = opt.id;
        wrap.querySelectorAll('.poll-option').forEach(b => b.classList.remove('selected'));
        optBtn.classList.add('selected');
        voteBtn.disabled = false;
      });
      wrap.appendChild(optBtn);
    });
    voteBtn.onclick = async () => {
      if (selectedId == null) return;
      voteBtn.disabled = true;
      try {
        await api(`/api/enquetes/${e.id}/vote`, { method: 'POST', body: { optionId: selectedId } });
        state.enqueteQueue.shift();
        showNextEnquete();
      } catch (err) {
        alert('Erro ao votar: ' + err.message);
        voteBtn.disabled = false;
      }
    };
    overlay.classList.remove('hidden');
  }

  // ------------------------------------------------------------------
  // Levantamento de uniforme / tenis / mochila (tela cheia para responsaveis,
  // uma crianca por vez, depois de recados e enquetes pendentes)
  // ------------------------------------------------------------------
  async function checkPendingUniforme() {
    if (!state.user) return;
    try {
      const data = await api('/api/uniforme/pending');
      data.pending.forEach((c) => {
        if (!state.uniformeQueue.some(q => q.memberId === c.memberId)) state.uniformeQueue.push(c);
      });
      showNextUniforme();
    } catch (err) { /* silencioso */ }
  }

  function showNextUniforme() {
    const overlay = document.getElementById('uniforme-overlay');
    if (!overlay) return;
    const bloqueado = !document.getElementById('recado-overlay').classList.contains('hidden') ||
      !document.getElementById('enquete-overlay').classList.contains('hidden');
    if (bloqueado) return;
    const forced = state.forceOverlay; state.forceOverlay = false;
    if (state.deferOverlays && !forced) { overlay.classList.add('hidden'); return; }
    if (!state.uniformeQueue.length) { overlay.classList.add('hidden'); return; }
    const c = state.uniformeQueue[0];
    const step = c.tamanho == null ? 'tamanho' : c.tenisQuer == null || (c.tenisQuer && !c.tenisNumero) ? 'tenis' : 'mochila';
    overlay.classList.remove('hidden');
    renderUniformeStep(c, step);
  }

  function renderUniformeStep(c, step) {
    const card = document.getElementById('uniforme-card');
    const head = `<div class="recado-icon">👕</div><h3>Uniforme escolar</h3>
      <p class="recado-author">${escapeHtml(c.childName)} · ${escapeHtml(c.turmaName)}</p>`;
    const msg = (t) => `<div class="recado-message" style="text-align:left">${t}</div>`;
    const err = '<div class="uniforme-erro" style="color:var(--red);font-size:13px;min-height:18px"></div>';
    const call = async (path, body) => {
      try { await api(`/api/uniforme/${c.memberId}/${path}`, { method: 'POST', body }); return true; }
      catch (e) { card.querySelector('.uniforme-erro').textContent = e.message; return false; }
    };
    const next = () => { state.uniformeQueue.shift(); showNextUniforme(); };
    const later = () => {
      const b = el('<button type="button" class="btn-later">Responder depois</button>');
      b.addEventListener('click', adiarOverlays);
      card.appendChild(b);
    };
    setTimeout(later, 0);

    if (step === 'tamanho') {
      card.innerHTML = head + msg('A prefeitura vai entregar o <b>uniforme para todas as crianças</b>. Para encomendar, precisamos saber o <b>número do tamanho</b> da criança.<br><br>Informe o número (somente o número, ex.: 6).') +
        `<input type="number" inputmode="numeric" min="1" max="99" id="uni-tam" placeholder="Número do tamanho" style="width:100%;font-size:18px;text-align:center;margin-bottom:6px">${err}
        <button class="btn" id="uni-ok" style="width:100%">Enviar tamanho</button>`;
      card.querySelector('#uni-ok').onclick = async () => {
        if (await call('tamanho', { tamanho: card.querySelector('#uni-tam').value })) {
          c.tamanho = card.querySelector('#uni-tam').value; renderUniformeStep(c, 'tamanho_ok');
        }
      };
    } else if (step === 'tamanho_ok') {
      card.innerHTML = head + msg(`✅ Tamanho <b>${escapeHtml(c.tamanho)}</b> registrado!<br><br>Assim que a prefeitura entregar os uniformes na creche, nós entregaremos para vocês.`) +
        '<button class="btn" id="uni-ok" style="width:100%">Continuar</button>';
      card.querySelector('#uni-ok').onclick = () => renderUniformeStep(c, 'tenis');
    } else if (step === 'tenis') {
      card.innerHTML = head + msg('A prefeitura também vai disponibilizar <b>tênis</b>, mas somente para quem tiver interesse.<br><br>Você tem interesse no tênis para ' + escapeHtml(c.childName) + '?') +
        `<div id="uni-num-wrap" class="hidden"><input type="number" inputmode="numeric" min="10" max="45" id="uni-tenis-num" placeholder="Número do tênis" style="width:100%;font-size:18px;text-align:center;margin-bottom:6px"></div>${err}
        <div style="display:flex;gap:8px"><button class="btn ghost" id="uni-nao" style="flex:1">Não</button><button class="btn" id="uni-sim" style="flex:1">Sim</button></div>`;
      card.querySelector('#uni-nao').onclick = async () => {
        if (await call('tenis', { quer: false })) { c.tenisQuer = false; renderUniformeStep(c, 'mochila'); }
      };
      card.querySelector('#uni-sim').onclick = async () => {
        const wrap = card.querySelector('#uni-num-wrap');
        if (wrap.classList.contains('hidden')) { wrap.classList.remove('hidden'); card.querySelector('#uni-tenis-num').focus(); return; }
        const n = card.querySelector('#uni-tenis-num').value;
        if (await call('tenis', { quer: true, numero: n })) { c.tenisQuer = true; c.tenisNumero = n; renderUniformeStep(c, 'tenis_aviso'); }
      };
    } else if (step === 'tenis_aviso') {
      card.innerHTML = head + msg(`✅ Interesse no tênis número <b>${escapeHtml(c.tenisNumero)}</b> registrado.<br><br>⚠️ <b>Para receber o tênis, é necessário passar na secretaria da creche para assinar o pedido.</b>`) +
        '<button class="btn" id="uni-ok" style="width:100%">Entendi</button>';
      card.querySelector('#uni-ok').onclick = () => renderUniformeStep(c, 'mochila');
    } else if (step === 'mochila') {
      card.innerHTML = head + msg('A prefeitura também vai disponibilizar <b>mochila</b>, somente para quem tiver interesse.<br><br>Você tem interesse na mochila para ' + escapeHtml(c.childName) + '?') + err +
        '<div style="display:flex;gap:8px"><button class="btn ghost" id="uni-nao" style="flex:1">Não</button><button class="btn" id="uni-sim" style="flex:1">Sim</button></div>';
      card.querySelector('#uni-nao').onclick = async () => { if (await call('mochila', { quer: false })) next(); };
      card.querySelector('#uni-sim').onclick = async () => { if (await call('mochila', { quer: true })) renderUniformeStep(c, 'mochila_aviso'); };
    } else if (step === 'mochila_aviso') {
      card.innerHTML = head + msg('✅ Interesse na mochila registrado.<br><br>⚠️ <b>Para receber a mochila, é necessário passar na secretaria da creche para assinar o termo.</b>') +
        '<button class="btn" id="uni-ok" style="width:100%">Entendi</button>';
      card.querySelector('#uni-ok').onclick = next;
    }
  }

  // ------------------------------------------------------------------
  // Primeiro acesso: troca obrigatoria da senha (contas criadas pela creche)
  // ------------------------------------------------------------------
  function openForcePasswordModal() {
    if (document.getElementById('force-pass')) return;
    const bd = el(`<div class="modal-backdrop" id="force-pass"><div class="modal">
      <h3>Crie sua senha</h3>
      <p style="font-size:13px;color:#666">Por segurança, troque a senha inicial por uma senha só sua (mínimo 6 caracteres).</p>
      <div class="field"><label>Nova senha</label><input type="password" id="fp-1" autocomplete="new-password" /></div>
      <div class="field"><label>Repita a nova senha</label><input type="password" id="fp-2" autocomplete="new-password" /></div>
      <div class="error-msg" id="fp-err"></div>
      <div class="modal-actions"><button class="btn" id="fp-ok" style="width:100%">Salvar senha</button></div>
    </div></div>`);
    document.body.appendChild(bd);
    bd.querySelector('#fp-ok').addEventListener('click', async () => {
      const p1 = bd.querySelector('#fp-1').value, p2 = bd.querySelector('#fp-2').value;
      const err = bd.querySelector('#fp-err');
      if (p1.length < 6) { err.textContent = 'A senha precisa ter pelo menos 6 caracteres'; return; }
      if (p1 !== p2) { err.textContent = 'As senhas não são iguais'; return; }
      try {
        await api('/api/me/change-password', { method: 'POST', body: { newPassword: p1 } });
        state.user.mustChangePassword = false;
        bd.remove();
      } catch (e) { err.textContent = e.message; }
    });
  }

  // ------------------------------------------------------------------
  // Cadastro em lote de familias + mensagem de WhatsApp com instrucoes
  // ------------------------------------------------------------------
  function mensagemBoasVindas(telefone, senha) {
    const tel = telefone.length === 11 ? `(${telefone.slice(0, 2)}) ${telefone.slice(2, 7)}-${telefone.slice(7)}` : telefone;
    return `Olá! Aqui é a CEI Ângela Amin. Já cadastramos você no nosso aplicativo, onde vamos enviar recados, avisos, cardápio e calendário.\n\n` +
      `Acesse: ${location.origin}\n` +
      `Telefone: ${tel}\n` +
      `Senha inicial: ${senha} (data de nascimento da criança, só números). No primeiro acesso o aplicativo pede para você criar uma senha nova.\n\n` +
      `ANDROID: abra o link no Chrome, toque nos 3 pontinhos (canto superior) e em "Instalar aplicativo" ou "Adicionar à tela inicial". Permita as notificações quando o aplicativo pedir.\n\n` +
      `IPHONE: abra o link no Safari, toque no botão Compartilhar (quadrado com seta para cima), role e toque em "Adicionar à Tela de Início", depois em "Adicionar". Abra o aplicativo pelo ícone novo e permita as notificações.\n\n` +
      `Qualquer dúvida, é só falar com a secretaria. Obrigada!`;
  }

  function parseFamiliasTexto(txt) {
    const linhas = txt.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!linhas.length) return [];
    const delim = linhas[0].includes('\t') ? '\t' : (linhas[0].split(';').length >= linhas[0].split(',').length ? ';' : ',');
    const rows = linhas.map(l => l.split(delim).map(c => c.trim().replace(/^"|"$/g, '')));
    if (/crian/i.test(rows[0][0]) || /nasc/i.test(rows[0][1] || '')) rows.shift();
    return rows.map(c => ({ crianca: c[0] || '', nascimento: c[1] || '', telefone: c[2] || '', responsavel: c[3] || '' }));
  }

  async function loadFamiliasScreen() {
    const sel = document.getElementById('fam-turma');
    if (!sel.options.length) {
      try {
        const data = await api('/api/turmas');
        sel.innerHTML = data.turmas.map(t => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('');
      } catch (e) { sel.innerHTML = ''; }
    }
    if (document.getElementById('fam-cadastrar').dataset.bound) return;
    document.getElementById('fam-cadastrar').dataset.bound = '1';
    document.getElementById('fam-arquivo').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (f) document.getElementById('fam-texto').value = await f.text();
    });
    document.getElementById('fam-modelo').addEventListener('click', () => {
      const csv = '﻿Criança;Nascimento;Telefone;Responsável\r\nMaria Silva;15/03/2025;(48) 99999-1111;Ana Silva\r\n';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      a.download = 'modelo_cadastro_familias.csv';
      a.click();
    });
    document.getElementById('fam-cadastrar').addEventListener('click', async () => {
      const rows = parseFamiliasTexto(document.getElementById('fam-texto').value);
      const out = document.getElementById('fam-resultado');
      if (!rows.length) { out.innerHTML = '<div class="empty-state">Cole as linhas ou anexe o arquivo primeiro.</div>'; return; }
      const turmaId = Number(sel.value);
      const turmaNome = sel.options[sel.selectedIndex].text;
      if (!confirm(`Cadastrar ${rows.length} criança(s) na turma "${turmaNome}"?`)) return;
      out.innerHTML = '<div class="empty-state">Cadastrando…</div>';
      try {
        const data = await api('/api/admin/importar-familias', { method: 'POST', body: { turmaId, rows } });
        const ok = data.results.filter(r => r.status !== 'erro').length;
        out.innerHTML = `<p><b>${ok}</b> de ${data.results.length} cadastradas.</p><div id="fam-lista"></div>`;
        const lista = out.querySelector('#fam-lista');
        data.results.forEach((r) => {
          const linha = el(`<div class="pend-card" style="border-left-color:${r.status === 'erro' ? '#d13b2e' : '#3fa845'}">
            <div class="pend-corpo"><b>${escapeHtml(r.crianca || '(sem nome)')}</b>
            <p>${r.status === 'criado' ? 'Conta criada · ' + escapeHtml(r.telefone) : r.status === 'ja_existia' ? 'Já tinha conta, só colocado na turma · ' + escapeHtml(r.telefone) : escapeHtml(r.motivo)}</p></div>
          </div>`);
          if (r.status === 'criado') {
            const msg = mensagemBoasVindas(r.telefone, r.senha);
            const b = el('<button class="btn">WhatsApp</button>');
            b.addEventListener('click', () => window.open(`https://wa.me/55${r.telefone}?text=${encodeURIComponent(msg)}`, '_blank'));
            linha.appendChild(b);
          }
          lista.appendChild(linha);
        });
      } catch (e) { out.innerHTML = `<div class="empty-state">Erro: ${escapeHtml(e.message)}</div>`; }
    });
  }

  async function loadUniformesAdmin() {
    const tot = document.getElementById('uniforme-totais');
    const lista = document.getElementById('uniforme-lista');
    let d;
    try { d = await api('/api/uniforme/resumo'); }
    catch (e) { lista.innerHTML = `<div class="empty-state">Erro: ${escapeHtml(e.message)}</div>`; return; }
    const t = d.totais;
    const tgl = document.getElementById('btn-uniforme-toggle');
    tgl.textContent = d.ativo ? 'Encerrar levantamento' : 'Reabrir levantamento';
    tgl.onclick = async () => { await api('/api/uniforme/config', { method: 'POST', body: { ativo: !d.ativo } }); loadUniformesAdmin(); };
    document.getElementById('btn-uniforme-csv').onclick = () => { window.location.href = '/api/uniforme/export.csv'; };
    const falta = t.criancas - t.responderamTamanho;
    tot.innerHTML = `<div class="sala-ag" style="margin-bottom:14px;font-size:14px;line-height:1.7">
      <b>${t.responderamTamanho}</b> de <b>${t.criancas}</b> crianças com tamanho informado (faltam ${falta}).<br>
      Tênis: <b>${t.tenisSim}</b> querem · ${t.tenisNao} não querem · Mochila: <b>${t.mochilaSim}</b> querem · ${t.mochilaNao} não querem.
      ${d.ativo ? '' : '<br><b>Levantamento encerrado</b> (pais não veem mais a tela).'}</div>`;
    const sn = (v) => v === true ? 'Sim' : v === false ? 'Não' : '—';
    const porTurma = {};
    d.criancas.forEach(c => { (porTurma[c.turmaName] = porTurma[c.turmaName] || []).push(c); });
    lista.innerHTML = Object.keys(porTurma).map((turma) => `<h3 style="margin:14px 0 6px">${escapeHtml(turma)}</h3>
      <div style="overflow-x:auto"><table class="uni-tab"><tr><th>Criança</th><th>Responsável</th><th>Tam.</th><th>Tênis</th><th>Nº</th><th>Mochila</th></tr>
      ${porTurma[turma].map(c => `<tr><td>${escapeHtml(c.childName)}</td><td>${escapeHtml(c.parentName)}</td><td>${c.tamanho ? escapeHtml(c.tamanho) : '<i>pendente</i>'}</td><td>${sn(c.tenisQuer)}</td><td>${c.tenisNumero ? escapeHtml(c.tenisNumero) : '—'}</td><td>${sn(c.mochilaQuer)}</td></tr>`).join('')}
      </table></div>`).join('') || '<div class="empty-state">Nenhuma criança cadastrada.</div>';
  }

  async function loadEnquetesScreen() {
    if (!RECADO_CREATE_ROLES.includes(state.user.role)) return;
    let enquetes = [];
    try {
      const data = await api('/api/enquetes');
      enquetes = data.enquetes;
    } catch (err) {
      document.getElementById('enquetes-list').innerHTML = `<div class="empty-state">Erro ao carregar: ${escapeHtml(err.message)}</div>`;
      return;
    }
    const list = document.getElementById('enquetes-list');
    list.innerHTML = '';
    if (!enquetes.length) {
      list.innerHTML = '<div class="empty-state">Nenhuma enquete criada ainda.</div>';
      return;
    }
    enquetes.forEach((e) => {
      const audience = e.audienceType === 'turma' ? `Turma: ${escapeHtml(e.turmaName || '?')}` : 'Todo mundo';
      const card = el(`<div class="recado-card-admin${e.canceled ? ' canceled' : ''}"></div>`);
      const questionEl = el(`<div class="recado-admin-msg">📊 ${escapeHtml(e.question)}</div>`);
      card.appendChild(questionEl);
      if (e.poll) card.appendChild(renderPollResultsWidget(e.poll));
      const metaEl = el(`<div class="recado-admin-meta">
        <span>${audience} · por ${escapeHtml(e.createdByName)} · ${fmtDateTime(e.createdAt)}${e.canceled ? ' · <b>cancelado</b>' : ''}</span>
        <span>
          <span class="recado-admin-progress">${e.votedCount}/${e.total} votaram</span>
          <button class="btn ghost" style="padding:2px 8px;font-size:11px;margin-left:8px" data-view-results="${e.id}">ver lista</button>
          ${e.canCancel ? `<button class="btn ghost" style="padding:2px 8px;font-size:11px;margin-left:4px;color:#c0392b" data-cancel-enquete="${e.id}">🗑 apagar</button>` : ''}
        </span>
      </div>`);
      card.appendChild(metaEl);
      card.querySelector('[data-view-results]').addEventListener('click', () => openEnqueteResultsModal(e.id));
      const cancelBtn = card.querySelector('[data-cancel-enquete]');
      if (cancelBtn) cancelBtn.addEventListener('click', async () => {
        if (!confirm('Apagar esta enquete de vez? Ela some para todo mundo (pais e gestao), junto com os votos. Nao da para desfazer.')) return;
        try {
          await api(`/api/enquetes/${e.id}`, { method: 'DELETE' });
          loadEnquetesScreen();
        } catch (err) {
          alert('Erro ao apagar: ' + err.message);
        }
      });
      list.appendChild(card);
    });
  }

  async function openEnqueteResultsModal(enqueteId) {
    let data;
    try {
      data = await api(`/api/enquetes/${enqueteId}/resultados`);
    } catch (err) {
      alert('Erro ao carregar resultados: ' + err.message);
      return;
    }
    const rows = data.voters.people.map(p => `
      <div class="acks-row">
        <span>${escapeHtml(p.name)}</span>
        <span class="${p.voted ? 'ack-yes' : 'ack-no'}">${p.voted ? '✔ votou' : 'aguardando'}</span>
      </div>`).join('');
    const modal = openModal(`
      <h3>Resultado (${data.voters.votedCount}/${data.voters.total})</h3>
      <div id="enquete-results-widget" style="margin-bottom:12px"></div>
      <div class="acks-list">${rows || '<p>Ninguem na audiencia desta enquete.</p>'}</div>
      <div class="modal-actions"><button class="btn secondary" id="close-enquete-results">Fechar</button></div>
    `);
    if (data.poll) document.getElementById('enquete-results-widget').appendChild(renderPollResultsWidget(data.poll));
    document.getElementById('close-enquete-results').addEventListener('click', closeModal);
    modal.dataset.enqueteId = enqueteId;
  }

  document.getElementById('btn-new-enquete').addEventListener('click', async () => {
    let turmas = [];
    try {
      const data = await api('/api/turmas/all');
      turmas = data.turmas;
    } catch (err) { /* segue sem a lista de turmas se falhar */ }
    openModal(`
      <h3>Nova enquete</h3>
      <p style="font-size:13px;color:#666">Aparece em tela cheia assim que a pessoa abrir o app, e so some depois que ela votar.</p>
      <div class="field"><label>Pergunta</label><input type="text" id="enquete-question-input" placeholder="Ex: Qual dia da excursao?" /></div>
      <div class="field"><label>Opcoes</label>
        <div id="enquete-options-input-wrap">
          <input type="text" class="enquete-option-input" placeholder="Opcao 1" style="margin-bottom:6px" />
          <input type="text" class="enquete-option-input" placeholder="Opcao 2" style="margin-bottom:6px" />
        </div>
        <button type="button" class="btn ghost" id="btn-add-enquete-option" style="font-size:12px;padding:4px 10px">+ Adicionar opcao</button>
      </div>
      <div class="field"><label>Para quem</label>
        <select id="enquete-audience">
          <option value="all">Todo mundo</option>
          <option value="turma">Uma turma especifica</option>
        </select>
      </div>
      <div class="field hidden" id="enquete-turma-field"><label>Turma</label>
        <select id="enquete-turma">${turmas.map(t => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('')}</select>
      </div>
      <div class="error-msg" id="enquete-create-error"></div>
      <div class="modal-actions">
        <button class="btn secondary" id="cancel-enquete-create">Cancelar</button>
        <button class="btn" id="confirm-enquete-create">Enviar</button>
      </div>
    `);
    document.getElementById('enquete-audience').addEventListener('change', (e2) => {
      document.getElementById('enquete-turma-field').classList.toggle('hidden', e2.target.value !== 'turma');
    });
    document.getElementById('btn-add-enquete-option').addEventListener('click', () => {
      const wrap = document.getElementById('enquete-options-input-wrap');
      if (wrap.querySelectorAll('.enquete-option-input').length >= 8) return;
      const input = el(`<input type="text" class="enquete-option-input" placeholder="Opcao ${wrap.querySelectorAll('.enquete-option-input').length + 1}" style="margin-bottom:6px" />`);
      wrap.appendChild(input);
    });
    document.getElementById('cancel-enquete-create').addEventListener('click', closeModal);
    document.getElementById('confirm-enquete-create').addEventListener('click', async () => {
      const question = document.getElementById('enquete-question-input').value.trim();
      const options = Array.from(document.querySelectorAll('.enquete-option-input')).map(i => i.value.trim()).filter(Boolean);
      const audienceType = document.getElementById('enquete-audience').value;
      const turmaId = audienceType === 'turma' ? Number(document.getElementById('enquete-turma').value) : null;
      if (audienceType === 'turma' && !turmaId) {
        document.getElementById('enquete-create-error').textContent = 'Escolha uma turma';
        return;
      }
      try {
        await api('/api/enquetes', { method: 'POST', body: { question, options, audienceType, turmaId } });
        closeModal();
        loadEnquetesScreen();
      } catch (err) {
        document.getElementById('enquete-create-error').textContent = err.message;
      }
    });
  });

  // ------------------------------------------------------------------
  // Usuarios / redefinir senha (para direcao e gestor)
  // ------------------------------------------------------------------
  let usuariosCache = [];

  async function loadUsuarios() {
    const data = await api('/api/admin/users');
    usuariosCache = data.users;
    document.getElementById('usuarios-search').value = '';
    renderUsuarios(usuariosCache);
  }

  function renderUsuarios(list) {
    const box = document.getElementById('usuarios-list');
    box.innerHTML = '';
    if (!list.length) {
      box.innerHTML = '<p style="color:#999;font-size:13px">Nenhum usuario encontrado.</p>';
      return;
    }
    list.forEach(u => {
      const row = el(`<div class="member-row">
        ${avatarHtml(u, 'small')}
        <div>
          <div class="name">${escapeHtml(u.name)}</div>
          <div class="phone">${escapeHtml(formatPhoneDisplay(u.phone))}</div>
        </div>
        ${roleBadge(u.role, u.roleLabel)}
        <div class="spacer"></div>
        ${u.id === state.user.id ? '<span style="font-size:11px;color:#999">(voce)</span>' : `
          <button class="btn secondary" style="padding:5px 10px;font-size:12px" data-reset="${u.id}">Redefinir senha</button>
          <button class="btn secondary" style="padding:5px 10px;font-size:12px" data-role="${u.id}">Alterar papel</button>
          <button class="btn ghost" style="padding:5px 10px;font-size:12px;color:var(--red)" data-del="${u.id}">Excluir</button>
        `}
      </div>`);
      const resetBtn = row.querySelector('[data-reset]');
      if (resetBtn) resetBtn.addEventListener('click', () => openResetPasswordModal(u));
      const roleBtn = row.querySelector('[data-role]');
      if (roleBtn) roleBtn.addEventListener('click', () => openChangeRoleModal(u));
      const delBtn = row.querySelector('[data-del]');
      if (delBtn) delBtn.addEventListener('click', () => confirmDeleteUsuario(u));
      box.appendChild(row);
    });
  }

  function formatPhoneDisplay(phone) {
    if (!phone) return '';
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10) return phone;
    const ddd = digits.slice(0, 2);
    const rest = digits.slice(2);
    return rest.length === 9
      ? `(${ddd}) ${rest.slice(0, 5)}-${rest.slice(5)}`
      : `(${ddd}) ${rest.slice(0, 4)}-${rest.slice(4)}`;
  }

  document.getElementById('usuarios-search').addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    if (!q) return renderUsuarios(usuariosCache);
    renderUsuarios(usuariosCache.filter(u =>
      u.name.toLowerCase().includes(q) || (u.phone || '').includes(q.replace(/\D/g, ''))
    ));
  });

  function openResetPasswordModal(user) {
    openModal(`
      <h3>Redefinir senha</h3>
      <p style="font-size:13px;color:#666">
        Definindo uma nova senha para <b>${escapeHtml(user.name)}</b> (${roleBadge(user.role, user.roleLabel)}).
        Depois de salvar, avise essa senha diretamente para a pessoa.
      </p>
      <div class="field"><label>Nova senha</label>
        <div class="password-field-wrap">
          <input type="password" id="reset-pw" minlength="6" placeholder="Minimo 6 caracteres" />
          <button type="button" class="toggle-password-btn" data-toggle-for="reset-pw" title="Mostrar senha">👁️</button>
        </div>
      </div>
      <div class="field"><label>Confirmar nova senha</label>
        <div class="password-field-wrap">
          <input type="password" id="reset-pw-confirm" minlength="6" />
          <button type="button" class="toggle-password-btn" data-toggle-for="reset-pw-confirm" title="Mostrar senha">👁️</button>
        </div>
      </div>
      <div class="error-msg" id="reset-pw-error"></div>
      <div class="modal-actions">
        <button class="btn secondary" id="cancel-reset-pw">Cancelar</button>
        <button class="btn" id="confirm-reset-pw">Salvar nova senha</button>
      </div>
    `);
    document.getElementById('cancel-reset-pw').addEventListener('click', closeModal);
    document.getElementById('confirm-reset-pw').addEventListener('click', async () => {
      const errBox = document.getElementById('reset-pw-error');
      const pw = document.getElementById('reset-pw').value;
      const pwConfirm = document.getElementById('reset-pw-confirm').value;
      if (pw.length < 6) { errBox.textContent = 'A senha precisa ter pelo menos 6 caracteres'; return; }
      if (pw !== pwConfirm) { errBox.textContent = 'As senhas nao coincidem'; return; }
      try {
        await api('/api/admin/users/' + user.id + '/reset-password', { method: 'POST', body: { newPassword: pw } });
        closeModal();
        alert(`Senha de ${user.name} redefinida. Avise a nova senha para essa pessoa.`);
      } catch (err) {
        errBox.textContent = err.message;
      }
    });
  }

  const ROLE_OPTIONS_HTML = `
    <optgroup label="Familia"><option value="pai">Responsavel (pai/mae)</option></optgroup>
    <optgroup label="Sala">
      <option value="professora_regente">Professora Regente</option>
      <option value="professora_auxiliar">Professora Auxiliar</option>
      <option value="estagiaria">Estagiaria</option>
    </optgroup>
    <optgroup label="Cozinha"><option value="cozinha">Cozinha</option></optgroup>
    <optgroup label="Direcao">
      <option value="diretora">Diretora</option>
      <option value="coordenadora_pedagogica">Coordenadora Pedagogica</option>
      <option value="secretaria">Secretaria</option>
      <option value="gestor">Gestor</option>
    </optgroup>`;

  function openChangeRoleModal(user) {
    openModal(`
      <h3>Alterar papel</h3>
      <p style="font-size:13px;color:#666">
        Corrigindo o papel de <b>${escapeHtml(user.name)}</b>. Papel atual: ${roleBadge(user.role, user.roleLabel)}
      </p>
      <div class="field">
        <label>Novo papel</label>
        <select id="change-role-select">${ROLE_OPTIONS_HTML}</select>
      </div>
      <div class="error-msg" id="change-role-error"></div>
      <div class="modal-actions">
        <button class="btn secondary" id="cancel-change-role">Cancelar</button>
        <button class="btn" id="confirm-change-role">Salvar</button>
      </div>
    `);
    document.getElementById('change-role-select').value = user.role;
    document.getElementById('cancel-change-role').addEventListener('click', closeModal);
    document.getElementById('confirm-change-role').addEventListener('click', async () => {
      const errBox = document.getElementById('change-role-error');
      const newRole = document.getElementById('change-role-select').value;
      try {
        await api('/api/admin/users/' + user.id + '/role', { method: 'PUT', body: { role: newRole } });
        closeModal();
        loadUsuarios();
      } catch (err) {
        errBox.textContent = err.message;
      }
    });
  }

  function confirmDeleteUsuario(user) {
    openModal(`
      <h3>Excluir usuario</h3>
      <p style="font-size:14px;color:#444;line-height:1.5">
        Tem certeza que quer excluir <b>${escapeHtml(user.name)}</b> (${roleBadge(user.role, user.roleLabel)})?
        A pessoa vai sair de todas as turmas e nao vai mais conseguir entrar no app.
        O historico de mensagens, cardapio e financeiro que ela ja registrou continua visivel normalmente.
      </p>
      <div class="error-msg" id="del-usuario-error"></div>
      <div class="modal-actions">
        <button class="btn secondary" id="cancel-del-usuario">Cancelar</button>
        <button class="btn danger" id="confirm-del-usuario">Excluir</button>
      </div>
    `);
    document.getElementById('cancel-del-usuario').addEventListener('click', closeModal);
    document.getElementById('confirm-del-usuario').addEventListener('click', async () => {
      try {
        await api('/api/admin/users/' + user.id, { method: 'DELETE' });
        closeModal();
        loadUsuarios();
      } catch (err) {
        document.getElementById('del-usuario-error').textContent = err.message;
      }
    });
  }

  document.getElementById('btn-new-lancamento').addEventListener('click', () => {
    openModal(`
      <h3>Novo lancamento</h3>
      <div class="field"><label>Tipo</label>
        <select id="fin-type"><option value="receita">Receita</option><option value="despesa">Despesa</option></select>
      </div>
      <div class="field hidden" id="fin-parcelado-field" style="display:flex;align-items:center;gap:8px">
        <input type="checkbox" id="fin-is-parcelado" style="width:18px;height:18px" />
        <label for="fin-is-parcelado" style="margin:0">Despesa parcelada (crediário)</label>
      </div>

      <div id="fin-simples-fields">
        <div class="field"><label>Data</label><input type="date" id="fin-date" value="${todayStr()}" /></div>
        <div class="field"><label>Descricao</label><input id="fin-desc" placeholder="Ex: Mensalidade / Compra de material de limpeza" /></div>
        <div class="field"><label>Valor (R$)</label><input type="number" id="fin-amount" min="0" step="0.01" /></div>
      </div>

      <div id="fin-parcelado-fields" class="hidden">
        <div class="field"><label>Descricao da compra</label><input id="fin-parc-desc" placeholder="Ex: Compra de berços - Loja X" /></div>
        <div class="field"><label>Valor total (R$)</label><input type="number" id="fin-parc-total" min="0" step="0.01" /></div>
        <div class="field"><label>Numero de parcelas</label><input type="number" id="fin-parc-num" min="2" max="48" value="2" /></div>
        <div class="field"><label>Vencimento da 1ª parcela</label><input type="date" id="fin-parc-primeira" value="${todayStr()}" /></div>
        <p style="font-size:12px;color:#666;margin:-4px 0 0">As demais parcelas vencem um mes depois da anterior. Cada parcela so entra no saldo quando vencer (ou se alguem marcar como paga antes).</p>
      </div>

      <div class="error-msg" id="fin-error"></div>
      <div class="modal-actions">
        <button class="btn secondary" id="cancel-fin">Cancelar</button>
        <button class="btn" id="confirm-fin">Salvar</button>
      </div>
    `);
    const typeSelect = document.getElementById('fin-type');
    const parceladoField = document.getElementById('fin-parcelado-field');
    const parceladoCheck = document.getElementById('fin-is-parcelado');
    const simplesFields = document.getElementById('fin-simples-fields');
    const parceladoFields = document.getElementById('fin-parcelado-fields');
    function syncFinFieldsVisibility() {
      const isDespesa = typeSelect.value === 'despesa';
      parceladoField.classList.toggle('hidden', !isDespesa);
      const isParcelado = isDespesa && parceladoCheck.checked;
      simplesFields.classList.toggle('hidden', isParcelado);
      parceladoFields.classList.toggle('hidden', !isParcelado);
    }
    typeSelect.addEventListener('change', () => {
      if (typeSelect.value !== 'despesa') parceladoCheck.checked = false;
      syncFinFieldsVisibility();
    });
    parceladoCheck.addEventListener('change', syncFinFieldsVisibility);

    document.getElementById('cancel-fin').addEventListener('click', closeModal);
    document.getElementById('confirm-fin').addEventListener('click', async () => {
      const isParcelado = typeSelect.value === 'despesa' && parceladoCheck.checked;
      try {
        if (isParcelado) {
          await api('/api/financeiro/parcelado', {
            method: 'POST',
            body: {
              description: document.getElementById('fin-parc-desc').value,
              totalAmount: document.getElementById('fin-parc-total').value,
              numParcelas: document.getElementById('fin-parc-num').value,
              firstDueDate: document.getElementById('fin-parc-primeira').value
            }
          });
        } else {
          await api('/api/financeiro', {
            method: 'POST',
            body: {
              date: document.getElementById('fin-date').value,
              type: typeSelect.value,
              description: document.getElementById('fin-desc').value,
              amount: document.getElementById('fin-amount').value
            }
          });
        }
        closeModal();
        loadFinanceiro();
      } catch (err) {
        document.getElementById('fin-error').textContent = err.message;
      }
    });
  });

  // ------------------------------------------------------------------
  // Calendario escolar
  // ------------------------------------------------------------------
  const MONTH_NAMES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  const WEEKDAY_ABBR = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

  // Calcula a data da Pascoa (algoritmo de Meeus/Jones/Butcher) - a partir
  // dela da pra calcular Carnaval, Sexta-feira Santa e Corpus Christi, que
  // mudam de data todo ano.
  function computeEaster(year) {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(year, month - 1, day);
  }

  function addDays(date, days) {
    const d = new Date(date);
    d.setDate(d.getDate() + days);
    return d;
  }

  function ymd(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  // Feriados nacionais do Brasil + o feriado municipal de Imbituba/SC
  // (Nossa Senhora da Conceicao, padroeira da cidade, 8 de dezembro).
  function getBrazilianHolidays(year) {
    const easter = computeEaster(year);
    const map = {};
    map[`${year}-01-01`] = 'Confraternização Universal';
    map[ymd(addDays(easter, -48))] = 'Carnaval';
    map[ymd(addDays(easter, -47))] = 'Carnaval';
    map[ymd(addDays(easter, -2))] = 'Sexta-feira Santa';
    map[`${year}-04-21`] = 'Tiradentes';
    map[`${year}-05-01`] = 'Dia do Trabalho';
    map[ymd(addDays(easter, 60))] = 'Corpus Christi';
    map[`${year}-09-07`] = 'Independência do Brasil';
    map[`${year}-10-12`] = 'Nossa Senhora Aparecida';
    map[`${year}-11-02`] = 'Finados';
    map[`${year}-11-15`] = 'Proclamação da República';
    map[`${year}-11-20`] = 'Dia da Consciência Negra';
    map[`${year}-12-08`] = 'Nossa Sra. da Conceição - padroeira de Imbituba';
    map[`${year}-12-25`] = 'Natal';
    return map;
  }

  async function loadCalendario() {
    const y = state.calMonth.getFullYear();
    const m = String(state.calMonth.getMonth() + 1).padStart(2, '0');
    document.getElementById('cal-month-label').textContent = `${MONTH_NAMES[state.calMonth.getMonth()]} de ${y}`;
    let events = [];
    try {
      const data = await api(`/api/calendario?month=${y}-${m}`);
      events = data.events;
    } catch (err) { /* mostra o mes vazio se der erro */ }
    renderCalendarGrid(state.calMonth.getFullYear(), state.calMonth.getMonth(), events);
    renderCalendarAgenda(state.calMonth.getFullYear(), state.calMonth.getMonth(), events);
  }

  // Legenda do mes embaixo do calendario: "21/10 - Não haverá aula", feriados e eventos.
  function renderCalendarAgenda(year, monthIndex, events) {
    const box = document.getElementById('cal-agenda');
    box.innerHTML = '';
    const holidays = getBrazilianHolidays(year);
    const items = [];
    Object.entries(holidays).forEach(([d, name]) => {
      const [yy, mm] = d.split('-').map(Number);
      if (yy === year && mm - 1 === monthIndex) items.push({ date: d, kind: 'holiday', text: name });
    });
    events.forEach(ev => {
      if (ev.noClass) {
        items.push({
          date: ev.date, kind: 'noclass',
          text: 'Não haverá aula',
          sub: [ev.turmaName ? `Turma: ${ev.turmaName}` : 'Todas as turmas', ev.title, ev.description].filter(Boolean).join(' · ')
        });
      } else {
        items.push({ date: ev.date, kind: 'event', text: ev.title, sub: ev.description || '' });
      }
    });
    items.sort((a, b) => a.date.localeCompare(b.date));
    if (!items.length) {
      box.innerHTML = '<div class="empty-state" style="padding:12px 0">Nada marcado neste mês.</div>';
      return;
    }
    items.forEach(it => {
      const [yy, mm, dd] = it.date.split('-');
      const dotClass = it.kind === 'noclass' ? 'noclass' : it.kind === 'holiday' ? 'holiday' : 'event';
      box.appendChild(el(`<div class="cal-agenda-row${it.kind === 'noclass' ? ' noclass' : ''}">
        <i class="cal-dot ${dotClass}"></i>
        <span class="cal-agenda-date">${dd}/${mm}</span>
        <span>- ${escapeHtml(it.text)}${it.sub ? `<div class="cal-agenda-sub">${escapeHtml(it.sub)}</div>` : ''}</span>
      </div>`));
    });
  }

  function renderCalendarGrid(year, monthIndex, events) {
    const grid = document.getElementById('cal-grid');
    grid.innerHTML = '';
    const holidays = Object.assign({}, getBrazilianHolidays(year), getBrazilianHolidays(year + 1), getBrazilianHolidays(year - 1));

    const eventsByDay = {};
    events.forEach(e => {
      (eventsByDay[e.date] = eventsByDay[e.date] || []).push(e);
    });

    const firstOfMonth = new Date(year, monthIndex, 1);
    const startWeekday = firstOfMonth.getDay(); // 0=domingo
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const todayStr2 = todayStr();

    for (let i = 0; i < startWeekday; i++) {
      grid.appendChild(el('<div class="cal-day other-month"></div>'));
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const date = new Date(year, monthIndex, day);
      const dateStr = ymd(date);
      const weekday = date.getDay();
      const isWeekend = weekday === 0 || weekday === 6;
      const holidayName = holidays[dateStr];
      const dayEvents = eventsByDay[dateStr] || [];

      const hasNoClass = dayEvents.some(ev => ev.noClass);
      const cell = el(`<div class="cal-day${isWeekend ? ' weekend' : ''}${holidayName ? ' holiday' : ''}${hasNoClass ? ' noclass' : ''}${dateStr === todayStr2 ? ' today' : ''}"></div>`);
      cell.appendChild(el(`<div class="cal-day-num">${day}</div>`));
      if (holidayName) {
        cell.appendChild(el(`<div class="cal-holiday-label" title="${escapeHtml(holidayName)}">${escapeHtml(holidayName)}</div>`));
      }
      dayEvents.forEach(ev => {
        const chipLabel = ev.noClass ? `Sem aula${ev.turmaName ? ' - ' + ev.turmaName : ''}` : ev.title;
        const chip = el(`<div class="cal-event-chip${ev.noClass ? ' noclass' : ''}" title="${escapeHtml(chipLabel)}">${escapeHtml(chipLabel)}</div>`);
        chip.addEventListener('click', (e) => { e.stopPropagation(); openEventoModal(ev); });
        cell.appendChild(chip);
      });
      if (CALENDARIO_EDIT_ROLES.includes(state.user.role)) {
        cell.style.cursor = 'pointer';
        cell.addEventListener('click', () => openEventoModal(null, dateStr));
      }
      grid.appendChild(cell);
    }
  }

  document.getElementById('cal-prev').addEventListener('click', () => {
    state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth() - 1, 1);
    loadCalendario();
  });
  document.getElementById('cal-next').addEventListener('click', () => {
    state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth() + 1, 1);
    loadCalendario();
  });
  document.getElementById('btn-new-evento').addEventListener('click', () => openEventoModal(null, todayStr()));

  // ev = evento existente (editar) ou null (criar novo); defaultDate usado so na criacao
  function openEventoModal(ev, defaultDate) {
    const canEdit = CALENDARIO_EDIT_ROLES.includes(state.user.role);
    if (ev && !canEdit) {
      openModal(`
        <h3>${escapeHtml(ev.title)}</h3>
        <p style="font-size:13px;color:#666">${ev.date.split('-').reverse().join('/')}</p>
        ${ev.noClass ? `<p style="font-size:13px;color:#c27b00;font-weight:700">Não haverá aula — ${ev.turmaName ? escapeHtml(ev.turmaName) : 'todas as turmas'}</p>` : ''}
        ${ev.description ? `<p style="font-size:14px;white-space:pre-wrap">${escapeHtml(ev.description)}</p>` : ''}
        <p style="font-size:12px;color:#999">Adicionado por ${escapeHtml(ev.authorName)}</p>
        <div class="modal-actions"><button class="btn" id="close-evento">Fechar</button></div>
      `);
      document.getElementById('close-evento').addEventListener('click', closeModal);
      return;
    }
    openModal(`
      <h3>${ev ? 'Editar evento' : 'Novo evento'}</h3>
      <div class="field"><label>Data</label><input type="date" id="evento-date" value="${ev ? ev.date : defaultDate}" /></div>
      <div class="field"><label>Título</label><input id="evento-title" placeholder="Ex: Reunião de pais, Festa da família, Arraiá cultural..." value="${ev ? escapeHtml(ev.title) : ''}" /></div>
      <div class="field"><label>Descrição (opcional)</label><textarea id="evento-desc" rows="3">${ev ? escapeHtml(ev.description || '') : ''}</textarea></div>
      <div class="field" style="display:flex;align-items:center;gap:8px;flex-direction:row">
        <input type="checkbox" id="evento-noclass" style="width:auto" ${ev && ev.noClass ? 'checked' : ''} />
        <label style="margin:0" for="evento-noclass">Dia sem aula (aparece em laranja no calendário)</label>
      </div>
      <div class="field">
        <label>Vale para quais turmas? (pode marcar mais de uma; nenhuma marcada = todas as turmas)</label>
        <div id="evento-turma-box"><p style="font-size:13px;color:#999">Carregando turmas...</p></div>
      </div>
      <div class="error-msg" id="evento-error"></div>
      <div class="modal-actions">
        ${ev ? '<button class="btn ghost" id="delete-evento" style="color:var(--red)">Excluir</button>' : ''}
        <button class="btn secondary" id="cancel-evento">Cancelar</button>
        <button class="btn" id="confirm-evento">Salvar</button>
      </div>
    `);
    document.getElementById('cancel-evento').addEventListener('click', closeModal);
    // Lista de turmas pro "Vale para qual turma?" (so Direcao/Gestor chegam aqui)
    const confirmBtn = document.getElementById('confirm-evento');
    confirmBtn.disabled = true; // so libera depois de carregar as turmas (evita perder a selecao ao editar)
    api('/api/turmas/all').then((data) => {
      const box = document.getElementById('evento-turma-box');
      if (box) box.innerHTML = turmaCheckboxListHtml('evento-turmas', data.turmas, ev ? (ev.turmaIds || (ev.turmaId ? [ev.turmaId] : [])) : []);
    }).catch(() => {
      const box = document.getElementById('evento-turma-box');
      if (box) box.innerHTML = '<p style="font-size:13px;color:#999">Nao foi possivel carregar as turmas (vale para todas).</p>';
    }).finally(() => { confirmBtn.disabled = false; });
    const delBtn = document.getElementById('delete-evento');
    if (delBtn) delBtn.addEventListener('click', async () => {
      if (!confirm('Excluir este evento do calendário?')) return;
      try {
        await api('/api/calendario/' + ev.id, { method: 'DELETE' });
        closeModal();
        loadCalendario();
      } catch (err) {
        document.getElementById('evento-error').textContent = err.message;
      }
    });
    document.getElementById('confirm-evento').addEventListener('click', async () => {
      const errBox = document.getElementById('evento-error');
      const body = {
        date: document.getElementById('evento-date').value,
        title: document.getElementById('evento-title').value.trim(),
        description: document.getElementById('evento-desc').value.trim(),
        noClass: document.getElementById('evento-noclass').checked,
        turmaIds: getCheckedTurmaIds('evento-turmas')
      };
      if (!body.title && body.noClass) body.title = 'Não haverá aula';
      if (!body.title) { errBox.textContent = 'Informe um título para o evento'; return; }
      try {
        if (ev) {
          await api('/api/calendario/' + ev.id, { method: 'PUT', body });
        } else {
          await api('/api/calendario', { method: 'POST', body });
        }
        closeModal();
        loadCalendario();
      } catch (err) {
        errBox.textContent = err.message;
      }
    });
  }

  // ------------------------------------------------------------------
  // PWA: registrar service worker + botao "Instalar app"
  // ------------------------------------------------------------------
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // se falhar (ex: navegador antigo), o app continua funcionando normalmente pelo navegador
      });
    });
  }

  function isStandaloneDisplay() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }

  function setupInstallPrompt() {
    const installButtons = Array.from(document.querySelectorAll('.btn-install-app'));
    if (isStandaloneDisplay() || !installButtons.length) return;

    let deferredPrompt = null;

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      installButtons.forEach((btn) => btn.classList.remove('hidden'));
    });

    installButtons.forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
        deferredPrompt = null;
        installButtons.forEach((b) => b.classList.add('hidden'));
      });
    });

    window.addEventListener('appinstalled', () => {
      installButtons.forEach((btn) => btn.classList.add('hidden'));
      const hint = document.getElementById('ios-install-hint');
      if (hint) hint.classList.add('hidden');
    });

    // iOS Safari nao dispara "beforeinstallprompt" - mostra instrucao manual em vez do botao
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    if (isIOS) {
      const hint = document.getElementById('ios-install-hint');
      if (hint) hint.classList.remove('hidden');
    }
  }

  // ------------------------------------------------------------------
  // Notificacoes push (aviso de mensagem recebida mesmo com o app fechado)
  // ------------------------------------------------------------------
  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i);
    return outputArray;
  }

  async function setupPushNotifications() {
    const btn = document.getElementById('btn-enable-push');
    if (!btn) return;
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || typeof Notification === 'undefined') return;
    if (Notification.permission === 'denied') return; // usuario ja negou no navegador, nao insiste

    try {
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      if (existing) return; // ja esta inscrito, nao precisa mostrar o botao

      btn.classList.remove('hidden');
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const { publicKey } = await api('/api/push/vapid-public-key');
          if (!publicKey) {
            alert('As notificacoes push ainda nao foram configuradas neste servidor. Fale com quem administra o app.');
            return;
          }
          const sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(publicKey)
          });
          await api('/api/push/subscribe', { method: 'POST', body: sub.toJSON() });
          btn.classList.add('hidden');
        } catch (err) {
          if (Notification.permission === 'denied') {
            alert('As notificacoes foram bloqueadas no navegador. Para ativar, mude a permissao de notificacao desse site nas configuracoes do navegador.');
          } else {
            alert('Nao foi possivel ativar as notificacoes: ' + err.message);
          }
        } finally {
          btn.disabled = false;
        }
      });
    } catch (err) { /* service worker ainda nao pronto - o botao so nao aparece */ }
  }

  // Quando a pessoa clica numa notificacao push com o app ja aberto em alguma
  // aba, o service worker manda essa mensagem pra gente abrir a conversa certa
  // sem precisar recarregar a pagina inteira.
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data && event.data.type === 'notification-click' && event.data.url && state.user) {
        openDeepLinkFromUrl(event.data.url);
      }
    });
  }

  // ------------------------------------------------------------------
  // Numerinhos de notificacao nas abas do topo (Turmas, Mensagens, Cardapio,
  // Calendario, Recados, Enquetes, Sala Colonia) - o pai ve que tem novidade
  // sem precisar abrir cada aba. Cardapio e Calendario contam o que foi
  // criado por outra pessoa desde a ultima vez que essa aba foi aberta
  // (guardado neste navegador); as demais usam nao lidas / pendencias.
  // ------------------------------------------------------------------
  function seenKey(name) { return `cei_seen_${name}_${state.user ? state.user.id : 0}`; }
  function getSeen(name) {
    let v = null;
    try { v = localStorage.getItem(seenKey(name)); } catch (e) { /* ignora */ }
    if (!v) { v = new Date().toISOString(); markSeen(name, v); }
    return v;
  }
  function markSeen(name, value) {
    try { localStorage.setItem(seenKey(name), value || new Date().toISOString()); } catch (e) { /* ignora */ }
  }

  function setNavBadge(view, count) {
    const btn = document.querySelector(`.nav-tabs button[data-view="${view}"]`);
    if (!btn) return;
    let badge = btn.querySelector('.nav-badge');
    if (!count || count <= 0) { if (badge) badge.remove(); updateMaisBadge(); return; }
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'nav-badge';
      btn.appendChild(badge);
    }
    badge.textContent = count > 99 ? '99+' : String(count);
    updateMaisBadge();
  }
  function updateMaisBadge() {
    const mais = document.getElementById('nav-mais');
    if (!mais) return;
    let total = 0;
    document.querySelectorAll('#nav-sheet .nav-badge').forEach(b => { total += parseInt(b.textContent, 10) || 0; });
    let badge = mais.querySelector('.nav-badge');
    if (!total) { if (badge) badge.remove(); return; }
    if (!badge) { badge = document.createElement('span'); badge.className = 'nav-badge'; mais.appendChild(badge); }
    badge.textContent = String(total);
  }

  function updateUnreadNavBadges() {
    const nTurmas = (state.turmas || []).reduce((s, t) => s + (t.unread_count || 0), 0);
    const nMsgs = (state.conversations || []).reduce((s, c) => s + (c.unread_count || 0), 0);
    setNavBadge('turmas', nTurmas);
    setNavBadge('mensagens', nMsgs);
    const nPend = state.recadoQueue.length + state.enqueteQueue.length + state.uniformeQueue.length;
    setNavBadge('recados', nPend);
    setAppIconBadge(nTurmas + nMsgs + nPend);
    renderPendenciasRecados();
  }

  // Numerinho vermelho no icone do app na tela inicial (Badging API).
  // Funciona no app instalado: iPhone (iOS 16.4+, "Adicionar a Tela de Inicio"
  // + notificacoes permitidas), Android e computador (Chrome/Edge).
  function setAppIconBadge(count) {
    try {
      if (count > 0 && navigator.setAppBadge) navigator.setAppBadge(count).catch(() => {});
      else if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
    } catch (e) { /* aparelho sem suporte: ignora */ }
  }

  async function refreshNavBadges() {
    if (!state.user) return;
    const activeBtn = document.querySelector('.nav-tabs button.active');
    const activeView = activeBtn ? activeBtn.dataset.view : null;
    // aba que esta aberta agora conta como "vista"
    if (activeView === 'calendario') markSeen('cal');
    if (activeView === 'cardapio') markSeen('card');
    try {
      const [turmasData, convData, nav] = await Promise.all([
        api('/api/turmas'),
        api('/api/conversations'),
        api(`/api/nav-badges?calSince=${encodeURIComponent(getSeen('cal'))}&cardSince=${encodeURIComponent(getSeen('card'))}`)
      ]);
      state.turmas = turmasData.turmas;
      state.conversations = convData.conversations;
      updateUnreadNavBadges();
      setNavBadge('calendario', nav.calendario);
      setNavBadge('cardapio', nav.cardapio);
      setNavBadge('sala-reservas', nav.sala);
    } catch (err) { /* silencioso: so nao mostra o numero */ }
  }

  // ------------------------------------------------------------------
  // Sala Colonia Z-13 - tela de gestao (Direcao/Gestor, dentro do app logado)
  // ------------------------------------------------------------------
  async function loadSalaReservasAdmin() {
    let reservas = [];
    try {
      const data = await api('/api/sala-reservas');
      reservas = data.reservas;
    } catch (err) {
      document.getElementById('sala-reservas-pendentes-list').innerHTML = `<div class="empty-state">Erro ao carregar: ${escapeHtml(err.message)}</div>`;
      document.getElementById('sala-reservas-confirmadas-list').innerHTML = '';
      document.getElementById('sala-reservas-historico-list').innerHTML = '';
      return;
    }
    // Datas que ja passaram saem das listas ativas e vao pro historico, junto
    // com as canceladas/rejeitadas.
    const hoje = salaHojeStr();
    const passou = (r) => r.endDate < hoje;
    const pendentes = reservas.filter(r => r.status === 'pendente' && !passou(r));
    const confirmadas = reservas.filter(r => r.status === 'confirmado' && !passou(r));
    const historico = reservas
      .filter(r => r.status === 'rejeitado' || r.status === 'cancelado' || passou(r))
      .sort((a, b) => (b.startDate + b.startTime).localeCompare(a.startDate + a.startTime));
    renderSalaAgenda('sala-reservas-agenda', reservas.filter(r => r.status === 'pendente' || r.status === 'confirmado'), true);
    document.getElementById('sala-reservas-pendentes-title').textContent = `Pendentes${pendentes.length ? ' (' + pendentes.length + ')' : ''}`;
    renderSalaReservasPendentes(pendentes);
    renderSalaReservasConfirmadas(confirmadas);
    renderSalaReservasHistorico(historico);
  }

  function renderSalaReservaPendenteCard(r) {
    const card = el(`<div class="sala-reserva-row sala-reserva-row-admin">
      <div>
        <b>${escapeHtml(r.entityName)}</b>
        <span class="sala-reserva-tipo-badge tipo-${r.tipo}">${salaReservaTipoLabel(r.tipo)}</span>
        <div class="sala-reserva-periodo">${salaReservaPeriodoLabel(r)}</div>
        <div class="sala-reserva-solicitante">Solicitado por ${escapeHtml(r.requesterName)}${r.requesterPhone ? ' · ' + escapeHtml(r.requesterPhone) : ''}</div>
      </div>
      <div class="sala-reserva-actions">
        <button class="btn ghost" style="padding:2px 8px;font-size:11px" data-confirmar="${r.id}">Confirmar</button>
        <button class="btn ghost" style="padding:2px 8px;font-size:11px" data-rejeitar="${r.id}">Rejeitar</button>
      </div>
    </div>`);
    card.querySelector('[data-confirmar]').addEventListener('click', async () => {
      try {
        await api(`/api/sala-reservas/${r.id}/confirmar`, { method: 'POST' });
        loadSalaReservasAdmin();
      } catch (err) { alert('Erro ao confirmar: ' + err.message); }
    });
    card.querySelector('[data-rejeitar]').addEventListener('click', async () => {
      if (!confirm('Rejeitar este pedido de reserva?')) return;
      try {
        await api(`/api/sala-reservas/${r.id}/rejeitar`, { method: 'POST' });
        loadSalaReservasAdmin();
      } catch (err) { alert('Erro ao rejeitar: ' + err.message); }
    });
    return card;
  }

  function renderSalaReservasPendentes(pendentes) {
    const wrap = document.getElementById('sala-reservas-pendentes-list');
    wrap.innerHTML = '';
    if (!pendentes.length) { wrap.innerHTML = '<div class="empty-state">Nenhum pedido pendente.</div>'; return; }

    const grupos = new Map();
    const individuais = [];
    pendentes.forEach((r) => {
      if (r.grupoRecorrencia) {
        if (!grupos.has(r.grupoRecorrencia)) grupos.set(r.grupoRecorrencia, []);
        grupos.get(r.grupoRecorrencia).push(r);
      } else {
        individuais.push(r);
      }
    });

    individuais.forEach((r) => wrap.appendChild(renderSalaReservaPendenteCard(r)));

    grupos.forEach((rows, grupoId) => {
      const bloco = el(`<div class="sala-reserva-grupo-bloco">
        <div class="sala-reserva-grupo-header">
          <span><b>${escapeHtml(rows[0].entityName)}</b> — pedido repetido (${rows.length} data(s))</span>
          <span>
            <button class="btn ghost" style="padding:2px 8px;font-size:11px" data-confirmar-grupo="${grupoId}">Confirmar todas</button>
            <button class="btn ghost" style="padding:2px 8px;font-size:11px" data-rejeitar-grupo="${grupoId}">Rejeitar todas</button>
          </span>
        </div>
      </div>`);
      rows.forEach((r) => bloco.appendChild(renderSalaReservaPendenteCard(r)));
      wrap.appendChild(bloco);
      bloco.querySelector('[data-confirmar-grupo]').addEventListener('click', async () => {
        if (!confirm(`Confirmar todas as ${rows.length} data(s) deste pedido?`)) return;
        try {
          const res = await api(`/api/sala-reservas/grupo/${grupoId}/confirmar`, { method: 'POST' });
          if (res.conflitos && res.conflitos.length) {
            alert(`${res.confirmadas} data(s) confirmada(s). Estas datas ja tinham outra reserva confirmada no mesmo horario e continuam pendentes: ${res.conflitos.join(', ')}`);
          }
          loadSalaReservasAdmin();
        } catch (err) { alert('Erro: ' + err.message); }
      });
      bloco.querySelector('[data-rejeitar-grupo]').addEventListener('click', async () => {
        if (!confirm(`Rejeitar todas as ${rows.length} data(s) deste pedido?`)) return;
        try {
          await api(`/api/sala-reservas/grupo/${grupoId}/rejeitar`, { method: 'POST' });
          loadSalaReservasAdmin();
        } catch (err) { alert('Erro: ' + err.message); }
      });
    });
  }

  function renderSalaReservasConfirmadas(confirmadas) {
    const wrap = document.getElementById('sala-reservas-confirmadas-list');
    wrap.innerHTML = '';
    if (!confirmadas.length) { wrap.innerHTML = '<div class="empty-state">Nenhuma reserva confirmada.</div>'; return; }
    const grupos = agruparSalaReservasPorMes(confirmadas);
    grupos.forEach(([mesKey, reservas]) => {
      const bloco = el(`<div class="sala-reserva-mes-bloco">
        <h4>${mesLabelFromDateStr(mesKey + '-01')}</h4>
        <div class="sala-reserva-rows"></div>
      </div>`);
      const rowsWrap = bloco.querySelector('.sala-reserva-rows');
      reservas.forEach((r) => {
        const row = el(`<div class="sala-reserva-row">
          <div>
            <b>${escapeHtml(r.entityName)}</b>
            <span class="sala-reserva-tipo-badge tipo-${r.tipo}">${salaReservaTipoLabel(r.tipo)}</span>
            <div class="sala-reserva-periodo">${salaReservaPeriodoLabel(r)}</div>
            <div class="sala-reserva-solicitante">Solicitado por ${escapeHtml(r.requesterName)}${r.requesterPhone ? ' · ' + escapeHtml(r.requesterPhone) : ''} · confirmado por ${escapeHtml(r.decidedByName || '?')}</div>
          </div>
          <div class="sala-reserva-actions"><button class="btn ghost" style="padding:2px 8px;font-size:11px" data-cancelar="${r.id}">Cancelar</button></div>
        </div>`);
        row.querySelector('[data-cancelar]').addEventListener('click', async () => {
          if (!confirm('Cancelar esta reserva ja confirmada? O horario volta a ficar disponivel para outros pedidos.')) return;
          try {
            await api(`/api/sala-reservas/${r.id}/cancelar`, { method: 'POST' });
            loadSalaReservasAdmin();
          } catch (err) { alert('Erro ao cancelar: ' + err.message); }
        });
        rowsWrap.appendChild(row);
      });
      wrap.appendChild(bloco);
    });
  }

  function renderSalaReservasHistorico(historico) {
    const wrap = document.getElementById('sala-reservas-historico-list');
    wrap.innerHTML = '';
    if (!historico.length) { wrap.innerHTML = '<div class="empty-state">Nada por aqui ainda.</div>'; return; }
    historico.slice(0, 100).forEach((r) => {
      let statusLabel = r.status === 'rejeitado' ? 'Rejeitada' : 'Cancelada';
      let statusClass = r.status;
      if (r.status === 'confirmado') { statusLabel = 'Realizada'; statusClass = 'cancelado'; }
      else if (r.status === 'pendente') { statusLabel = 'Expirada'; statusClass = 'cancelado'; }
      wrap.appendChild(el(`<div class="sala-reserva-row sala-reserva-row-historico">
        <div>
          <b>${escapeHtml(r.entityName)}</b>
          <span class="sala-reserva-tipo-badge tipo-${r.tipo}">${salaReservaTipoLabel(r.tipo)}</span>
          <span class="sala-reserva-status-badge status-${statusClass}">${statusLabel}</span>
          <div class="sala-reserva-periodo">${salaReservaPeriodoLabel(r)}</div>
          <div class="sala-reserva-solicitante">Solicitado por ${escapeHtml(r.requesterName)}${r.decidedByName ? ' · decisao de ' + escapeHtml(r.decidedByName) : ''}</div>
        </div>
      </div>`));
    });
  }

  registerServiceWorker();
  setupInstallPrompt();
  boot();
})();
