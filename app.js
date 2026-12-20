/* =====================================================================
   EscalaPronta — app (telas, login, plano grátis/Pro)
   ===================================================================== */
const CORES = ['#2563eb','#0891b2','#c2410c','#a16207','#7c3aed','#db2777','#15803d','#475569'];
const uid = () => Math.random().toString(36).slice(2, 9);
const $ = s => document.querySelector(s);
const clamp = (v, a, b) => Math.max(a, Math.min(b, isNaN(v) ? a : v));
const safe = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const reais = v => 'R$ ' + Number(v).toFixed(2).replace('.', ',');
const copia = o => JSON.parse(JSON.stringify(o));
function toast(msg, ms = 2600){ const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), ms); }

/* ================== Dados iniciais ================== */
function dadosVazios(){
  return {
    empresa: {nome:'', diasAbertos:[true,true,true,true,true,true,false]},
    turnos: [{id:uid(), nome:'Manhã', entrada:'07:00', saida:'15:00', intervalo:60}],
    setores: [], funcionarios: [],
    config: {modo:'variada', semanas:4, inicio: proximaSegunda(), folgasJuntas:false}
  };
}
/* ================== Backend: demonstração (local) e real (Supabase) ================== */
const ehDemo = !CONFIG.SUPABASE_URL;
const sb = (!ehDemo && window.supabase) ? window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY) : null;

const local = {
  ler(k){ try { return JSON.parse(localStorage.getItem(k)); } catch(e){ return null; } },
  gravar(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} },
  apagar(k){ try { localStorage.removeItem(k); } catch(e){} }
};

const apiDemo = {
  chave(x){ return 'ep_demo_' + (local.ler('ep_demo_sessao') || '') + '_' + x; },
  async sessao(){ const e = local.ler('ep_demo_sessao'); return e ? {email:e} : null; },
  async entrar(email, senha){
    const contas = local.ler('ep_demo_contas') || {};
    if (!contas[email]) throw new Error('Conta não encontrada. Clique em "Criar conta grátis".');
    if (contas[email] !== senha) throw new Error('Senha incorreta.');
    local.gravar('ep_demo_sessao', email); return {email};
  },
  async criarConta(email, senha){
    const contas = local.ler('ep_demo_contas') || {};
    if (contas[email]) throw new Error('Esse e-mail já tem conta. Clique em "Entrar".');
    contas[email] = senha; local.gravar('ep_demo_contas', contas);
    local.gravar('ep_demo_sessao', email); return {email, confirmar:false};
  },
  async recuperarSenha(){ throw new Error('No modo demonstração não há envio de e-mail.'); },
  async sair(){ local.apagar('ep_demo_sessao'); },
  async perfil(){ return local.ler(this.chave('perfil')) || {semana_gratis_usada:false, pro_ate:null}; },
  async carregarDados(){ return local.ler(this.chave('dados')); },
  async salvarDados(d){ local.gravar(this.chave('dados'), d); },
  async ultimaEscala(){ return local.ler(this.chave('escala')); },
  async gerar(dados){
    // Mesma regra do servidor (supabase/functions/gerar-escala)
    const p = await this.perfil(), pro = ehProPerfil(p);
    if (!pro && p.semana_gratis_usada){ const e = new Error('Você já usou sua semana grátis.'); e.codigo = 'limite_gratis'; throw e; }
    const d = copia(dados); if (!pro) d.config.semanas = 1;
    const esc = gerarEscala(d, Math.floor(Math.random()*1e9));
    esc.id = Date.now(); esc.dados = d; esc.gratis = !pro;
    if (!pro){ p.semana_gratis_usada = true; local.gravar(this.chave('perfil'), p); }
    local.gravar(this.chave('escala'), esc);
    return esc;
  },
  async salvarEscala(esc){ local.gravar(this.chave('escala'), esc); },
  async pagar(){
    if (!confirm(`MODO DEMONSTRAÇÃO\n\nNo site de verdade, aqui abre o Mercado Pago para pagar ${reais(CONFIG.PRECO_PRO)} com Pix ou cartão.\n\nSimular pagamento aprovado?`)) return 'cancelado';
    const p = await this.perfil();
    const base = ehProPerfil(p) ? new Date(p.pro_ate) : new Date();
    base.setDate(base.getDate() + CONFIG.DIAS_PRO);
    p.pro_ate = base.toISOString(); local.gravar(this.chave('perfil'), p);
    return 'aprovado';
  }
};

function traduzErro(e){
  const m = (e && e.message) || '';
  if (/Invalid login credentials/i.test(m)) return new Error('E-mail ou senha incorretos.');
  if (/Email not confirmed/i.test(m)) return new Error('Confirme seu e-mail pelo link que enviamos antes de entrar.');
  if (/already registered/i.test(m)) return new Error('Esse e-mail já tem conta. Clique em "Entrar".');
  if (/Password should be/i.test(m)) return new Error('A senha precisa ter pelo menos 6 caracteres.');
  if (/rate limit/i.test(m)) return new Error('Muitas tentativas. Espere um pouco e tente de novo.');
  return new Error(m || 'Algo deu errado. Tente de novo.');
}
const apiReal = {
  async sessao(){ const {data} = await sb.auth.getSession(); return data.session ? {email:data.session.user.email, id:data.session.user.id} : null; },
  async entrar(email, senha){ const {data, error} = await sb.auth.signInWithPassword({email, password:senha}); if (error) throw traduzErro(error); return {email:data.user.email, id:data.user.id}; },
  async criarConta(email, senha){
    const {data, error} = await sb.auth.signUp({email, password:senha, options:{emailRedirectTo: location.origin + location.pathname}});
    if (error) throw traduzErro(error);
    if (data.user && data.user.identities && data.user.identities.length === 0) throw new Error('Esse e-mail já tem conta. Clique em "Entrar".');
    return {email, id:data.user?.id, confirmar: !data.session};
  },
  async recuperarSenha(email){ const {error} = await sb.auth.resetPasswordForEmail(email, {redirectTo: location.origin + location.pathname}); if (error) throw traduzErro(error); },
  async sair(){ await sb.auth.signOut(); },
  async perfil(){ const {data, error} = await sb.from('perfis').select('semana_gratis_usada, pro_ate').single(); if (error) throw new Error('Não consegui carregar sua conta.'); return data; },
  async carregarDados(){ const {data} = await sb.from('empresas').select('dados').maybeSingle(); return data ? data.dados : null; },
  async salvarDados(dados){ const {data:{user}} = await sb.auth.getUser(); if (!user) return; await sb.from('empresas').upsert({user_id:user.id, dados, atualizado_em:new Date().toISOString()}); },
  async ultimaEscala(){
    const {data} = await sb.from('escalas').select('id, escala').order('criada_em', {ascending:false}).limit(1).maybeSingle();
    return data ? {...data.escala, id:data.id} : null;
  },
  async gerar(dados){
    const {data, error} = await sb.functions.invoke('gerar-escala', {body:{dados}});
    if (error){
      let corpo = {}; try { corpo = await error.context.json(); } catch(e){}
      const e = new Error(corpo.mensagem || 'Não foi possível gerar a escala. Tente de novo.'); e.codigo = corpo.erro; throw e;
    }
    return data;
  },
  async salvarEscala(esc){ const {id, ...resto} = esc; await sb.from('escalas').update({escala:resto}).eq('id', id); },
  async pagar(){
    const {data, error} = await sb.functions.invoke('criar-pagamento', {body:{}});
    if (error || !data?.url) throw new Error('Não foi possível abrir o pagamento. Tente de novo.');
    location.href = data.url; return 'redirecionado';
  }
};
const api = ehDemo ? apiDemo : apiReal;

/* ================== Estado ================== */
const state = {usuario:null, perfil:null, dados:null, escala:null, aba:'empresa', desatualizada:false, dia:{}};
const D = () => state.dados;
const turno = id => acharTurno(D(), id);
const setor = id => acharSetor(D(), id);
function ehProPerfil(p){ return !!(p && p.pro_ate && new Date(p.pro_ate) > new Date()); }
const ehPro = () => ehProPerfil(state.perfil);

let _tSalvar;
function salvarDados(){ clearTimeout(_tSalvar); _tSalvar = setTimeout(() => api.salvarDados(D()).catch(() => toast('Não consegui salvar. Confira sua internet.')), 600); }
async function salvarDadosAgora(){ clearTimeout(_tSalvar); await api.salvarDados(D()); }
let _tEsc;
function salvarEscala(){ clearTimeout(_tEsc); _tEsc = setTimeout(() => api.salvarEscala(state.escala).catch(() => {}), 600); }
function mudou(afetaEscala = true){ if (afetaEscala && state.escala) state.desatualizada = true; salvarDados(); render(); }

/* ================== Login ================== */
let modoLg = 'entrar';
function modoLogin(m){
  modoLg = m;
  $('#aba-entrar').classList.toggle('ativa', m === 'entrar');
  $('#aba-criar').classList.toggle('ativa', m === 'criar');
  $('#lg-botao').textContent = m === 'entrar' ? 'Entrar' : 'Criar conta grátis';
  $('#lg-senha').autocomplete = m === 'entrar' ? 'current-password' : 'new-password';
  $('#lg-esqueci').hidden = m !== 'entrar';
  msgLogin('');
}
function irCadastro(m){
  modoLogin(m);
  const f = $('#form-login'); f.scrollIntoView({behavior:'smooth', block:'center'});
  setTimeout(() => $('#lg-email').focus({preventScroll:true}), 450);
}
function msgLogin(t, tipo = 'erro'){ const m = $('#lg-msg'); m.textContent = t; m.className = 'msg ' + tipo; }
async function enviarLogin(ev){
  ev.preventDefault();
  const email = $('#lg-email').value.trim().toLowerCase(), senha = $('#lg-senha').value;
  if (senha.length < 6){ msgLogin('A senha precisa ter pelo menos 6 caracteres.'); return; }
  const b = $('#lg-botao'); b.disabled = true; const txt = b.textContent; b.textContent = 'Aguarde...';
  try {
    if (modoLg === 'entrar'){ state.usuario = await api.entrar(email, senha); await abrirApp(); }
    else {
      const r = await api.criarConta(email, senha);
      if (r.confirmar){ msgLogin('Conta criada! Enviamos um link de confirmação para ' + email + '. Clique nele e depois entre aqui.', 'ok'); modoLogin('entrar'); $('#lg-msg').textContent = 'Conta criada! Confirme pelo link enviado para ' + email + ' e depois entre aqui.'; $('#lg-msg').className = 'msg ok'; }
      else { state.usuario = r; await abrirApp(); }
    }
  } catch(e){ msgLogin(e.message); }
  finally { b.disabled = false; b.textContent = txt; }
}
async function esqueciSenha(){
  const email = $('#lg-email').value.trim();
  if (!email){ msgLogin('Digite seu e-mail acima e clique de novo em "Esqueci minha senha".'); return; }
  try { await api.recuperarSenha(email); msgLogin('Enviamos um link para criar uma nova senha em ' + email + '.', 'ok'); }
  catch(e){ msgLogin(e.message); }
}
async function sair(){ await api.sair(); location.href = location.pathname; }

/* ================== Inicialização ================== */
async function iniciar(){
  $('#faixa-demo').hidden = !ehDemo;
  $('#pro-preco').textContent = reais(CONFIG.PRECO_PRO);
  $('#pro-dias').textContent = CONFIG.DIAS_PRO;
  document.querySelectorAll('.preco-pro').forEach(e => e.textContent = reais(CONFIG.PRECO_PRO));
  if (!ehDemo && !sb){ document.body.innerHTML = '<p style="padding:30px">Não consegui carregar o sistema de login. Confira sua internet e recarregue a página.</p>'; return; }
  if (sb){
    sb.auth.onAuthStateChange(async (evento) => {
      if (evento === 'PASSWORD_RECOVERY'){
        const nova = prompt('Digite sua nova senha (mínimo 6 caracteres):');
        if (nova && nova.length >= 6){ const {error} = await sb.auth.updateUser({password:nova}); toast(error ? 'Não consegui trocar a senha.' : 'Senha alterada!'); }
      }
    });
  }
  const s = await api.sessao().catch(() => null);
  if (s){ state.usuario = s; await abrirApp(); }
  else { $('#tela-login').hidden = false; modoLogin(new URLSearchParams(location.search).has('entrar') ? 'entrar' : 'criar'); }
}
async function abrirApp(){
  $('#tela-login').hidden = true; $('#tela-app').hidden = false;
  try {
    state.perfil = await api.perfil();
    state.dados = await api.carregarDados() || dadosVazios();
    state.escala = await api.ultimaEscala();
  } catch(e){ toast(e.message, 5000); state.perfil = state.perfil || {semana_gratis_usada:true, pro_ate:null}; state.dados = state.dados || dadosVazios(); }
  state.aba = state.escala ? 'escala' : 'empresa';
  render();
  retornoPagamento();
}
async function retornoPagamento(){
  const p = new URLSearchParams(location.search).get('pagamento');
  if (!p) return;
  history.replaceState(null, '', location.pathname);
  if (p === 'falha'){ toast('O pagamento não foi concluído. Você pode tentar de novo quando quiser.', 5000); return; }
  toast('Pagamento recebido! Liberando seu Pro...', 5000);
  for (let i = 0; i < 12 && !ehPro(); i++){ await new Promise(r => setTimeout(r, 3000)); state.perfil = await api.perfil().catch(() => state.perfil); }
  render();
  toast(ehPro() ? '⭐ Pro liberado! Aproveite.' : (p === 'pendente' ? 'Pagamento em análise. O Pro libera assim que for aprovado.' : 'Seu pagamento está sendo confirmado. Recarregue a página em alguns minutos.'), 5000);
}

/* ================== Plano Pro ================== */
function abrirModalPro(motivo = ''){ $('#pro-motivo').textContent = motivo; $('#modal-pro').hidden = false; }
function fecharModalPro(){ $('#modal-pro').hidden = true; }
async function assinar(){
  const b = $('#btn-pagar'); b.disabled = true; b.textContent = 'Abrindo pagamento...';
  try {
    const r = await api.pagar();
    if (r === 'aprovado'){ state.perfil = await api.perfil(); fecharModalPro(); render(); toast('⭐ Pro liberado por ' + CONFIG.DIAS_PRO + ' dias!'); }
  } catch(e){ toast(e.message, 4000); }
  finally { b.disabled = false; b.textContent = 'Assinar com Pix ou cartão'; }
}
function exigirPro(motivo){ if (ehPro()) return true; abrirModalPro(motivo); return false; }

/* ================== Ações de cadastro ================== */
function irAba(a){ state.aba = a; render(); window.scrollTo(0,0); }
function setEmpresa(k, v){ D().empresa[k] = v; mudou(k !== 'nome'); }
function setDiaAberto(d, v){ D().empresa.diasAbertos[d] = v; mudou(); }
function setCfg(k, v){ if (k === 'inicio' && v) v = iso(segundaDaSemana(parseIso(v))); D().config[k] = v; salvarDados(); render(); }
function addTurno(){ D().turnos.push({id:uid(), nome:'Novo turno', entrada:'08:00', saida:'16:00', intervalo:60}); mudou(); }
function setTurno(id, k, v){ const t = turno(id); t[k] = k === 'intervalo' ? Number(v)||0 : v; mudou(); }
function delTurno(id){
  if (D().funcionarios.some(f => f.turnoId === id) && !confirm('Tem funcionário nesse turno. Excluir mesmo assim?')) return;
  D().turnos = D().turnos.filter(t => t.id !== id); D().setores.forEach(s => delete s.necessidade[id]); mudou();
}
const SUGESTOES_SETOR = [
  ['Atendimento','Externa'], ['Balcão','Externa'], ['Caixa','Externa'], ['Vendas','Externa'], ['Entregas','Externa'],
  ['Cozinha','Interna'], ['Produção','Interna'], ['Estoque','Interna'], ['Limpeza','Interna'], ['Escritório','Interna'],
];
function addSetor(nome = 'Novo setor', area = 'Externa'){
  const d = D(), necessidade = {};
  // Já começa pedindo 1 pessoa por dia aberto no primeiro turno, pra facilitar
  if (nome !== 'Novo setor' && d.turnos[0]) necessidade[d.turnos[0].id] = d.empresa.diasAbertos.map(a => a ? 1 : 0);
  d.setores.push({id:uid(), nome, area, cor:CORES[d.setores.length % CORES.length], necessidade});
  mudou();
  if (nome === 'Novo setor') setTimeout(() => { const i = document.querySelectorAll('.setor-card .f-nome input'); const el = i[i.length-1]; if (el){ el.focus(); el.select(); } }, 50);
}
function igualTodos(sid, tid){
  const s = setor(sid), n = s.necessidade[tid] || [0,0,0,0,0,0,0];
  const base = n.find((x, i) => D().empresa.diasAbertos[i] && x > 0) || 1;
  s.necessidade[tid] = D().empresa.diasAbertos.map(a => a ? base : 0); mudou();
}
function verDia(w, d){ state.dia[w] = d; render(); }
function setSetor(id, k, v){ setor(id)[k] = v; mudou(); }
function delSetor(id){
  if (D().funcionarios.some(f => f.setorId === id) && !confirm('Tem funcionário nesse setor. Excluir mesmo assim?')) return;
  D().setores = D().setores.filter(s => s.id !== id); mudou();
}
function setNec(sid, tid, d, v){ const s = setor(sid); if (!s.necessidade[tid]) s.necessidade[tid] = [0,0,0,0,0,0,0]; s.necessidade[tid][d] = clamp(parseInt(v), 0, 99); mudou(); }
function addFunc(){
  const nome = $('#nf-nome').value.trim();
  if (!nome){ toast('Digite o nome do funcionário'); return; }
  const pref = [...document.querySelectorAll('.nf-pref:checked')].map(c => Number(c.value));
  D().funcionarios.push({id:uid(), nome, setorId:$('#nf-setor').value, turnoId:$('#nf-turno').value, folgaPref:pref});
  mudou(); setTimeout(() => $('#nf-nome')?.focus(), 0); toast(nome + ' adicionado(a)');
}
function setFunc(id, k, v){ const f = D().funcionarios.find(x => x.id === id); f[k] = v; mudou(); }
function togglePref(id, d){
  const f = D().funcionarios.find(x => x.id === id); f.folgaPref = f.folgaPref || [];
  f.folgaPref = f.folgaPref.includes(d) ? f.folgaPref.filter(x => x !== d) : [...f.folgaPref, d].slice(-2);
  mudou();
}
function delFunc(id){ D().funcionarios = D().funcionarios.filter(f => f.id !== id); mudou(); }
function zerar(){ if (!confirm('Apagar todos os funcionários, setores e turnos da sua empresa?')) return; state.dados = dadosVazios(); mudou(); }

/* ================== Gerar e editar escala ================== */
async function acaoGerar(){
  const d = D();
  if (!d.funcionarios.length){ toast('Cadastre funcionários primeiro'); irAba('funcionarios'); return; }
  const pro = ehPro();
  if (!pro && state.perfil.semana_gratis_usada){ abrirModalPro('Você já usou sua semana grátis.'); return; }
  if (!pro && !confirm('Sua semana grátis só pode ser gerada UMA vez.\n\nFuncionários, setores e turnos estão conferidos? Gerar agora?')) return;
  const b = $('#btn-gerar'); if (b){ b.disabled = true; b.textContent = 'Gerando...'; }
  try {
    await salvarDadosAgora();
    state.escala = await api.gerar(d);
    state.desatualizada = false;
    state.perfil = await api.perfil();
    render(); toast(pro ? 'Escala gerada!' : 'Sua semana grátis está pronta!');
  } catch(e){
    if (e.codigo === 'limite_gratis'){ state.perfil.semana_gratis_usada = true; render(); abrirModalPro('Você já usou sua semana grátis.'); }
    else toast(e.message, 4000);
    if (b){ b.disabled = false; }
    render();
  }
}
function alternar(w, id, d){
  const esc = state.escala;
  const alvo = esc.modo === 'fixa' ? esc.semanas : [esc.semanas[w]];
  const novo = !esc.semanas[w].grid[id][d];
  alvo.forEach(s => { if (s.grid[id]) s.grid[id][d] = novo; });
  salvarEscala(); render();
}

/* ================== Exportar (Pro) ================== */
function imprimir(){ if (exigirPro('Imprimir e salvar em PDF é do plano Pro.')) window.print(); }
function textoWhats(){
  const esc = state.escala, ed = esc.dados, aberto = ed.empresa.diasAbertos;
  let t = `*Escala — ${ed.empresa.nome || 'Equipe'}*\n`;
  esc.semanas.forEach((sem, w) => {
    t += `\n*Semana ${w+1} (${ddmm(sem.dias[0])} a ${ddmm(sem.dias[6])})*\n`;
    for (let d = 0; d < 7; d++){
      if (!aberto[d]){ t += `${DIAS[d]} ${ddmm(sem.dias[d])}: fechado\n`; continue; }
      const folgam = ed.funcionarios.filter(f => sem.grid[f.id] && sem.grid[f.id][d]).map(f => f.nome);
      t += `${DIAS[d]} ${ddmm(sem.dias[d])} — folgam: ${folgam.length ? folgam.join(', ') : 'ninguém'}\n`;
    }
  });
  return t;
}
function copiarWhats(){
  if (!exigirPro('O texto pronto pro WhatsApp é do plano Pro.')) return;
  const t = textoWhats();
  const fallback = () => { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); toast('Texto copiado! Cole no WhatsApp'); };
  if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => toast('Texto copiado! Cole no WhatsApp'), fallback); else fallback();
}
function linhasDaSemana(ed){
  const linhas = [];
  for (const area of ['Externa','Interna']){
    const blocos = [];
    ed.setores.filter(s => s.area === area).forEach(s => ed.turnos.forEach(t => {
      const emps = ed.funcionarios.filter(f => f.setorId === s.id && f.turnoId === t.id);
      if (emps.length) blocos.push({s, t, emps});
    }));
    if (!blocos.length) continue;
    linhas.push({tipo:'area', area});
    blocos.forEach(b => {
      linhas.push({tipo:'grupo', s:b.s, t:b.t});
      b.emps.forEach((f, i) => linhas.push({tipo:'func', f, s:b.s, t:b.t, ultimo: i === b.emps.length - 1, emps:b.emps}));
    });
  }
  return linhas;
}
function baixarImagem(w){
  if (!exigirPro('Baixar a escala em imagem é do plano Pro.')) return;
  const esc = state.escala, ed = esc.dados, sem = esc.semanas[w], aberto = ed.empresa.diasAbertos;
  const linhas = linhasDaSemana(ed);
  const L0 = 190, LC = 104, LH = 74, M = 28, RH = 32, TOPO = 120;
  const W = M*2 + L0 + LC*7 + LH, H = TOPO + RH + linhas.length * RH + 50;
  const cv = document.createElement('canvas'); const k = 2;
  cv.width = W*k; cv.height = H*k;
  const c = cv.getContext('2d'); c.scale(k, k);
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
  c.textBaseline = 'middle';
  c.fillStyle = '#1f1a17'; c.font = 'bold 26px Segoe UI, Arial'; c.fillText(`Escala — ${ed.empresa.nome || 'Equipe'}`, M, 44);
  c.fillStyle = '#6b625c'; c.font = '16px Segoe UI, Arial'; c.fillText(`Semana ${w+1} · ${ddmm(sem.dias[0])} a ${ddmm(sem.dias[6])}`, M, 78);
  let y = TOPO;
  c.fillStyle = '#2b241f'; c.fillRect(M, y, W - 2*M, RH);
  c.fillStyle = '#fff'; c.font = 'bold 14px Segoe UI, Arial'; c.textAlign = 'left'; c.fillText('Funcionário', M + 10, y + RH/2);
  c.textAlign = 'center';
  for (let d = 0; d < 7; d++) c.fillText(`${DIAS[d]} ${ddmm(sem.dias[d])}`, M + L0 + LC*d + LC/2, y + RH/2);
  c.fillText('Horas', M + L0 + LC*7 + LH/2, y + RH/2);
  y += RH;
  for (const l of linhas){
    c.textAlign = 'left';
    if (l.tipo === 'area'){
      c.fillStyle = '#1f1a17'; c.fillRect(M, y, W - 2*M, RH);
      c.fillStyle = '#fff'; c.font = 'bold 13px Segoe UI, Arial'; c.fillText(('Área ' + l.area).toUpperCase(), M + 10, y + RH/2);
    } else if (l.tipo === 'grupo'){
      c.fillStyle = '#f1ece6'; c.fillRect(M, y, W - 2*M, RH);
      c.fillStyle = l.s.cor; c.beginPath(); c.arc(M + 16, y + RH/2, 5, 0, 7); c.fill();
      c.fillStyle = '#1f1a17'; c.font = 'bold 14px Segoe UI, Arial'; c.fillText(`${l.s.nome} · ${l.t.nome} (${l.t.entrada}–${l.t.saida})`, M + 28, y + RH/2);
    } else {
      const gr = sem.grid[l.f.id] || [];
      c.fillStyle = '#1f1a17'; c.font = 'bold 14px Segoe UI, Arial'; c.fillText(l.f.nome, M + 10, y + RH/2);
      c.textAlign = 'center';
      for (let d = 0; d < 7; d++){
        const x = M + L0 + LC*d;
        if (!aberto[d]){ c.fillStyle = '#e9e6e2'; c.fillRect(x+1, y+1, LC-2, RH-2); c.fillStyle = '#9a928c'; c.font = '12px Segoe UI, Arial'; c.fillText('Fechado', x + LC/2, y + RH/2); continue; }
        if (gr[d]){ c.fillStyle = '#fde7d6'; c.fillRect(x+1, y+1, LC-2, RH-2); c.fillStyle = '#9a3412'; c.font = 'bold 13px Segoe UI, Arial'; c.fillText('FOLGA', x + LC/2, y + RH/2); }
        else { c.fillStyle = '#f4f1ec'; c.fillRect(x+1, y+1, LC-2, RH-2); c.fillStyle = '#4b433d'; c.font = '13px Segoe UI, Arial'; c.fillText(l.t.nome, x + LC/2, y + RH/2); }
      }
      const h = (7 - gr.filter(Boolean).length) * horasTurno(l.t);
      c.fillStyle = '#1f1a17'; c.font = 'bold 13px Segoe UI, Arial'; c.fillText(fmtH(h), M + L0 + LC*7 + LH/2, y + RH/2);
      c.strokeStyle = '#e7e0d8'; c.beginPath(); c.moveTo(M, y + RH); c.lineTo(W - M, y + RH); c.stroke();
    }
    y += RH;
  }
  c.textAlign = 'left'; c.fillStyle = '#9a928c'; c.font = '12px Segoe UI, Arial'; c.fillText('Gerado com EscalaPronta', M, H - 22);
  const nome = `escala-semana-${w+1}-${sem.dias[0]}.png`;
  cv.toBlob(async blob => {
    // No celular: abre o "Compartilhar" do aparelho (WhatsApp etc.). No computador: baixa o arquivo.
    try {
      const arq = new File([blob], nome, {type:'image/png'});
      if (ehCelular() && navigator.canShare && navigator.canShare({files:[arq]})){
        await navigator.share({files:[arq], title:`Escala — ${ed.empresa.nome || 'Equipe'}`});
        return;
      }
    } catch(e){ if (e && e.name === 'AbortError') return; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast('Imagem baixada');
  }, 'image/png');
}
function ehCelular(){ return window.matchMedia('(max-width:760px), (pointer:coarse)').matches; }


/* ================== Telas ================== */
const ICONE_LIXO = '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';
const corDe = nome => CORES[[...String(nome)].reduce((a, c) => a + c.charCodeAt(0), 0) % CORES.length];

function progresso(){
  const d = D();
  return [
    !!d.empresa.nome && d.empresa.diasAbertos.some(Boolean),
    d.setores.length > 0 && d.setores.some(s => Object.values(s.necessidade).some(n => n.some(x => x > 0))),
    d.funcionarios.length > 0,
    !!state.escala,
  ];
}

function render(){
  if (!state.dados) return;
  document.querySelectorAll('#abas button').forEach(b => b.classList.toggle('ativa', b.dataset.aba === state.aba));
  document.querySelectorAll('.aba').forEach(s => s.classList.toggle('ativa', s.id === 'aba-' + state.aba));
  $('#nome-empresa-topo').textContent = D().empresa.nome || (ehDemo ? 'Modo demonstração' : state.usuario?.email || '');
  const chip = $('#chip-plano'), pro = ehPro();
  chip.className = pro ? 'pro' : '';
  chip.textContent = pro ? '⭐ PRO até ' + ddmm(new Date(state.perfil.pro_ate)) : 'Grátis';
  chip.title = state.usuario?.email || '';
  chip.onclick = pro ? null : () => abrirModalPro();
  chip.style.cursor = pro ? '' : 'pointer';
  $('#btn-assinar').hidden = pro;
  ({empresa:telaEmpresa, setores:telaSetores, funcionarios:telaFuncionarios, escala:telaEscala})[state.aba]();
}

function telaEmpresa(){
  const e = D().empresa, p = progresso();
  const atual = p.indexOf(false);
  const passos = [
    ['empresa', 'Empresa', 'Nome e dias'],
    ['setores', 'Setores', 'Turnos e vagas'],
    ['funcionarios', 'Equipe', 'Funcionários'],
    ['escala', 'Escala', 'Gerar e enviar'],
  ];
  $('#aba-empresa').innerHTML = `
  <div class="card">
    <h2>${e.nome ? 'Olá, ' + safe(e.nome) + '!' : 'Bem-vindo ao EscalaPronta 👋'}</h2>
    <p class="dica">Siga os 4 passos. Tudo fica salvo na sua conta automaticamente.</p>
    <div class="passos">${passos.map(([aba, t, sub], i) => `
      <button class="passo ${p[i] ? 'feito' : ''} ${i === atual ? 'atual' : ''}" onclick="irAba('${aba}')">
        <span class="num">${p[i] ? '✓' : i + 1}</span>${t}<small>${sub}</small></button>`).join('')}</div>
  </div>
  <div class="card">
    <h2>Sua empresa</h2>
    <div class="grade-campos"><label>Nome do estabelecimento
      <input value="${safe(e.nome)}" placeholder="Ex.: Mercado Bom Preço" autocomplete="organization" onchange="setEmpresa('nome', this.value.trim())"></label></div>
    <label style="margin-top:16px">Dias em que abre</label>
    <div class="dias">${DIAS.map((d,i)=>`<label class="chip-dia"><input type="checkbox" ${e.diasAbertos[i]?'checked':''} onchange="setDiaAberto(${i}, this.checked)"><span>${d}</span></label>`).join('')}</div>
    <div class="botoes"><button class="primario grande largo" onclick="irAba('setores')">Próximo: setores e turnos →</button></div>
  </div>
  <div class="card">
    <h3>Regras que o EscalaPronta confere</h3>
    <div class="regras">
      <div><b>2 folgas por semana</b>Escala 5x2, como manda o fim da 6x1 (EC 141/2026). Dia em que a loja fecha conta como folga.</div>
      <div><b>Até ${LIMITE_SEMANAL}h por semana e 8h por dia</b>Limite em vigor desde 16/12/2026. Cai para 40h em 16/12/2027.</div>
      <div><b>Folga no domingo</b>No modo variado, o domingo entra em rodízio: cada um folga ao menos 1 a cada 3 semanas.</div>
      <div><b>Cobertura mínima</b>Nenhum setor fica com menos gente do que você definiu para cada dia e turno.</div>
    </div>
    <p class="dica">O EscalaPronta sugere a escala e aponta problemas. A conferência final é da empresa ou do contador, porque cada categoria tem sua convenção coletiva.</p>
  </div>
  <p class="centro"><button class="link" onclick="zerar()">Apagar todos os dados da empresa</button></p>`;
}

function telaSetores(){
  const d = D();
  const turnoItem = t => {
    const h = horasTurno(t);
    return `<div class="turno-item">
      <label class="f-nome">Nome do turno<input value="${safe(t.nome)}" onchange="setTurno('${t.id}','nome',this.value)"></label>
      <label class="f-ent">Entrada<input type="time" value="${t.entrada}" onchange="setTurno('${t.id}','entrada',this.value)"></label>
      <label class="f-sai">Saída<input type="time" value="${t.saida}" onchange="setTurno('${t.id}','saida',this.value)"></label>
      <label class="f-int">Intervalo (min)<input type="number" inputmode="numeric" min="0" step="15" value="${t.intervalo}" onchange="setTurno('${t.id}','intervalo',this.value)"></label>
      <div class="horas-info"><b class="${h>LIMITE_DIARIO+0.01?'ruim':''}">${fmtH(h)}</b> por dia</div>
      <button class="icone" title="Excluir turno" onclick="delTurno('${t.id}')">${ICONE_LIXO}</button>
    </div>`;
  };
  const setorCard = s => `<div class="card setor-card" style="--cor:${s.cor}">
    <div class="setor-topo">
      <label class="f-nome">Nome do setor<input value="${safe(s.nome)}" onchange="setSetor('${s.id}','nome',this.value)"></label>
      <div class="area-seg">
        <button class="${s.area==='Externa'?'ativa':''}" onclick="setSetor('${s.id}','area','Externa')">Área externa</button>
        <button class="${s.area==='Interna'?'ativa':''}" onclick="setSetor('${s.id}','area','Interna')">Área interna</button>
      </div>
      <label class="f-cor" title="Cor do setor"><input type="color" value="${s.cor}" onchange="setSetor('${s.id}','cor',this.value)"></label>
      <button class="icone" title="Excluir setor" onclick="delSetor('${s.id}')">${ICONE_LIXO}</button>
    </div>
    <p class="dica" style="margin:0 0 4px">Quantas pessoas precisam estar trabalhando em cada dia (0 = esse turno não existe no setor):</p>
    ${d.turnos.map(t => `<div class="nec-bloco">
      <div class="nec-titulo">${safe(t.nome)} <small>${t.entrada}–${t.saida}</small>
        <button class="link" onclick="igualTodos('${s.id}','${t.id}')">igual todos os dias</button></div>
      <div class="nec-grade">${DIAS.map((x,i)=>`<label class="nec-cel ${d.empresa.diasAbertos[i]?'':'fechado'}">${x}
        <input type="number" inputmode="numeric" min="0" value="${(s.necessidade[t.id]||[])[i]||0}" ${d.empresa.diasAbertos[i]?'':'disabled'} onfocus="this.select()" onchange="setNec('${s.id}','${t.id}',${i},this.value)"></label>`).join('')}</div>
    </div>`).join('')}
  </div>`;
  const nomes = d.setores.map(s => s.nome.toLowerCase());
  const sugestoes = SUGESTOES_SETOR.filter(([n]) => !nomes.includes(n.toLowerCase()));
  $('#aba-setores').innerHTML = `
  <div class="card">
    <div class="card-topo"><h2>Turnos</h2><button class="suave peq" onclick="addTurno()">+ Turno</button></div>
    <div class="lista">${d.turnos.map(turnoItem).join('') || '<div class="vazio">Adicione pelo menos um turno.</div>'}</div>
    <p class="dica">As horas por dia já descontam o intervalo.</p>
  </div>
  <div class="sec-topo"><h2>Setores</h2><button class="suave peq" onclick="addSetor()">+ Setor</button></div>
  ${d.setores.map(setorCard).join('') || `<div class="card vazio"><div class="grande-icone">🏪</div><b>Quais setores sua empresa tem?</b><br>Toque nas sugestões abaixo ou crie o seu.</div>`}
  ${sugestoes.length ? `<div class="card"><h3>Adicionar rápido</h3>
    <div class="sugestoes">${sugestoes.map(([n,a]) => `<button onclick="addSetor('${n}','${a}')">+ ${n}</button>`).join('')}</div></div>` : ''}
  ${d.setores.length ? `<div class="botoes"><button class="primario grande largo" onclick="irAba('funcionarios')">Próximo: equipe →</button></div>` : ''}`;
}

function telaFuncionarios(){
  const d = D();
  if (!d.setores.length || !d.turnos.length){
    $('#aba-funcionarios').innerHTML = `<div class="card vazio"><div class="grande-icone">🧩</div><b>Primeiro crie os setores e turnos.</b><br>Assim você escolhe onde cada pessoa trabalha.
      <div class="botoes" style="justify-content:center"><button class="primario" onclick="irAba('setores')">Ir para setores</button></div></div>`;
    return;
  }
  const optsSetor = sel => d.setores.map(s => `<option value="${s.id}" ${s.id===sel?'selected':''}>${safe(s.nome)}</option>`).join('');
  const optsTurno = sel => d.turnos.map(t => `<option value="${t.id}" ${t.id===sel?'selected':''}>${safe(t.nome)} (${t.entrada}–${t.saida})</option>`).join('');
  const g = grupos(d), resumo = [];
  d.setores.forEach(s => d.turnos.forEach(t => {
    const nec = s.necessidade[t.id]; const temNec = nec && nec.some(n => n > 0);
    const n = (g[s.id+'|'+t.id] || []).length;
    if (!temNec && !n) return;
    const min = minimoPessoas(d, nec), ok = n >= min;
    resumo.push(`<span class="${ok?'chip-ok':'chip-ruim'}">${ok?'✓':'⚠'} ${safe(s.nome)} · ${safe(t.nome)}: ${n}/${min}</span>`);
  }));
  const item = f => `<div class="func-item">
    <div class="avatar" style="background:${corDe(f.nome)}">${safe((f.nome[0] || '?').toUpperCase())}</div>
    <label class="f-nome"><input value="${safe(f.nome)}" aria-label="Nome" onchange="setFunc('${f.id}','nome',this.value)"></label>
    <label class="f-setor"><select aria-label="Setor" onchange="setFunc('${f.id}','setorId',this.value)">${setor(f.setorId)?'':'<option>— escolha —</option>'}${optsSetor(f.setorId)}</select></label>
    <label class="f-turno"><select aria-label="Turno" onchange="setFunc('${f.id}','turnoId',this.value)">${turno(f.turnoId)?'':'<option>— escolha —</option>'}${d.turnos.map(t => `<option value="${t.id}" ${t.id===f.turnoId?'selected':''}>${safe(t.nome)}</option>`).join('')}</select></label>
    <div class="f-pref"><span class="rotulo-mini">Folga preferida</span><div class="pref-mini">${DIAS.map((x,i)=>`<button class="${(f.folgaPref||[]).includes(i)?'on':''}" title="Folga preferida: ${DIAS_LONGOS[i]}" onclick="togglePref('${f.id}',${i})">${x}</button>`).join('')}</div></div>
    <button class="icone" title="Excluir" onclick="delFunc('${f.id}')">${ICONE_LIXO}</button>
  </div>`;
  const chaveOrd = f => [setor(f.setorId)?.area || 'z', setor(f.setorId)?.nome || '', turno(f.turnoId)?.nome || '', f.nome].join('|');
  const ordenados = d.funcionarios.slice().sort((a,b) => chaveOrd(a).localeCompare(chaveOrd(b)));
  $('#aba-funcionarios').innerHTML = `
  <div class="card">
    <h2>Adicionar funcionário</h2>
    <div class="grade-campos">
      <label>Nome<input id="nf-nome" placeholder="Ex.: Maria" autocomplete="off" enterkeyhint="done" onkeydown="if(event.key==='Enter')addFunc()"></label>
      <label>Setor<select id="nf-setor">${optsSetor()}</select></label>
      <label>Turno<select id="nf-turno">${optsTurno()}</select></label>
    </div>
    <label style="margin-top:12px">Folga preferida (opcional)</label>
    <div class="dias">${DIAS.map((x,i)=>`<label class="chip-dia pref"><input type="checkbox" class="nf-pref" value="${i}"><span>${x}</span></label>`).join('')}</div>
    <div class="botoes"><button class="primario grande largo" onclick="addFunc()">+ Adicionar à equipe</button></div>
  </div>
  <div class="card">
    <div class="card-topo"><h2>Equipe (${d.funcionarios.length})</h2></div>
    ${resumo.length ? `<p class="dica" style="margin:0">Pessoas cadastradas / mínimo para dar 2 folgas a todos sem deixar o setor descoberto:</p><div class="resumo-grupos">${resumo.join('')}</div>` : ''}
    <div style="margin-top:8px">${ordenados.map(item).join('') || '<div class="vazio">Ninguém cadastrado ainda.</div>'}</div>
  </div>
  ${d.funcionarios.length ? `<div class="botoes"><button class="primario grande largo" onclick="irAba('escala')">Próximo: gerar escala →</button></div>` : ''}`;
}

function tabelaSemana(esc, w, editavel){
  const ed = esc.dados, sem = esc.semanas[w], aberto = ed.empresa.diasAbertos;
  let h = `<div class="tabela-wrap"><table class="escala"><thead><tr><th>Funcionário</th>
    ${sem.dias.map((x,i)=>`<th class="${aberto[i]?'':'fech'}">${DIAS[i]}<br><small>${ddmm(x)}</small></th>`).join('')}<th>Horas</th></tr></thead><tbody>`;
  for (const l of linhasDaSemana(ed)){
    if (l.tipo === 'area') h += `<tr class="area"><td colspan="9">Área ${l.area.toLowerCase()}</td></tr>`;
    else if (l.tipo === 'grupo') h += `<tr class="grupo"><td colspan="9"><span class="bolinha" style="background:${l.s.cor}"></span>${safe(l.s.nome)} · ${safe(l.t.nome)}<small>${l.t.entrada}–${l.t.saida}</small></td></tr>`;
    else {
      const gr = sem.grid[l.f.id] || [];
      const horas = (7 - gr.filter(Boolean).length) * horasTurno(l.t);
      h += `<tr><td class="nome">${safe(l.f.nome)}</td>${[0,1,2,3,4,5,6].map(d => !aberto[d]
        ? `<td class="cel fech">Fechado</td>`
        : `<td class="cel ${gr[d]?'folga':'trab'}" ${editavel?`onclick="alternar(${w},'${l.f.id}',${d})"`:''}>${gr[d]?'FOLGA':safe(l.t.nome)}</td>`).join('')}
        <td class="horas ${horas>LIMITE_SEMANAL+0.01?'ruim':''}">${fmtH(horas)}</td></tr>`;
      if (l.ultimo){
        const nec = l.s.necessidade[l.t.id] || [];
        h += `<tr class="cob"><td>Trabalhando / precisa</td>${[0,1,2,3,4,5,6].map(d => {
          if (!aberto[d]) return '<td></td>';
          const n = Number(nec[d]) || 0, x = l.emps.filter(f => sem.grid[f.id] && !sem.grid[f.id][d]).length;
          return `<td class="${x<n?'falta':'ok'}">${x}/${n}</td>`; }).join('')}<td></td></tr>`;
      }
    }
  }
  return h + `</tbody></table></div>`;
}

// Visão do celular: um dia por vez, agrupado por setor
function diasSemana(esc, w, editavel){
  const ed = esc.dados, sem = esc.semanas[w], aberto = ed.empresa.diasAbertos;
  const linhas = linhasDaSemana(ed);
  const grupos_ = linhas.filter(l => l.tipo === 'grupo').map(gr => {
    const emps = ed.funcionarios.filter(f => f.setorId === gr.s.id && f.turnoId === gr.t.id);
    return {...gr, emps, nec: gr.s.necessidade[gr.t.id] || []};
  });
  const falta = d => aberto[d] && grupos_.some(g => g.emps.filter(f => sem.grid[f.id] && !sem.grid[f.id][d]).length < (Number(g.nec[d]) || 0));
  const hoje = iso(new Date());
  let d = state.dia[w];
  if (d === undefined){ const i = sem.dias.indexOf(hoje); d = i >= 0 ? i : 0; }
  let h = `<div class="dia-chips">${sem.dias.map((x, i) => `<button class="${i===d?'ativa':''} ${aberto[i]?'':'fechado'} ${falta(i)?'tem-falta':''}" onclick="verDia(${w},${i})">${DIAS[i]}<b>${parseIso(x).getDate()}</b></button>`).join('')}</div>`;
  if (!aberto[d]) return h + `<div class="fechado-dia">🔒 Fechado na ${DIAS_LONGOS[d].toLowerCase()}</div>`;
  let areaAtual = '';
  for (const g of grupos_){
    if (g.s.area !== areaAtual){ areaAtual = g.s.area; h += `<div class="area-titulo">Área ${areaAtual.toLowerCase()}</div>`; }
    const n = Number(g.nec[d]) || 0;
    const trab = g.emps.filter(f => sem.grid[f.id] && !sem.grid[f.id][d]);
    const ordem = [...trab, ...g.emps.filter(f => !trab.includes(f))];
    h += `<div class="grupo-dia"><div class="grupo-dia-topo"><div><b><span class="bolinha" style="background:${g.s.cor}"></span>${safe(g.s.nome)}</b><small>${safe(g.t.nome)} · ${g.t.entrada}–${g.t.saida}</small></div>
      ${n ? `<span class="cob-badge ${trab.length<n?'falta':'ok'}">${trab.length}/${n} ${trab.length<n?'faltando':'ok'}</span>` : ''}</div>
      ${ordem.map(f => { const off = sem.grid[f.id] && sem.grid[f.id][d];
        return `<div class="pessoa" ${editavel?`onclick="alternar(${w},'${f.id}',${d})"`:''}><span>${safe(f.nome)}</span><span class="estado ${off?'folga':'trab'}">${off?'FOLGA':'Trabalha'}</span></div>`; }).join('')}
    </div>`;
  }
  return h;
}

function telaEscala(){
  const d = D(), c = d.config, esc = state.escala, pro = ehPro(), usou = state.perfil.semana_gratis_usada;
  if (!d.funcionarios.length && !esc){
    $('#aba-escala').innerHTML = `<div class="card vazio"><div class="grande-icone">📅</div><b>Cadastre sua equipe primeiro.</b><br>Depois é só um toque pra gerar a escala.
      <div class="botoes" style="justify-content:center"><button class="primario" onclick="irAba('${d.setores.length ? 'funcionarios' : 'setores'}')">Continuar cadastro</button></div></div>`;
    return;
  }
  const cad = pro ? '' : ' <span class="cadeado">PRO</span>';
  let botaoGerar;
  if (pro) botaoGerar = `<button class="primario grande" id="btn-gerar" onclick="acaoGerar()">${esc ? '🎲 Gerar de novo' : '⚡ Gerar escala'}</button>`;
  else if (!usou) botaoGerar = `<button class="primario grande" id="btn-gerar" onclick="acaoGerar()">⚡ Gerar minha semana grátis</button>`;
  else botaoGerar = `<button class="primario grande" onclick="abrirModalPro('Você já usou sua semana grátis.')">⭐ Gerar nova escala com o Pro</button>`;

  let html = `<div class="card nao-imprime">
    <h2>Escala</h2>
    <div class="controles">
      <label class="c-modo">Tipo de escala<select onchange="setCfg('modo', this.value)">
        <option value="variada" ${c.modo==='variada'?'selected':''}>Variada: folgas sorteadas com rodízio</option>
        <option value="fixa" ${c.modo==='fixa'?'selected':''}>Fixa: mesmas folgas toda semana</option></select></label>
      <label>Começa na semana de<input type="date" value="${c.inicio}" onchange="setCfg('inicio', this.value)"></label>
      <label><span>Semanas${cad}</span>${pro
        ? `<input type="number" inputmode="numeric" min="1" max="${MAX_SEMANAS}" value="${c.semanas}" onchange="setCfg('semanas', clamp(parseInt(this.value),1,${MAX_SEMANAS}))">`
        : `<input type="number" value="1" disabled title="No plano grátis é 1 semana">`}</label>
    </div>
    <label class="chip-linha" style="flex-direction:row;align-items:center;gap:10px;margin-top:14px;color:var(--tx);font-weight:500;font-size:14px"><input type="checkbox" ${c.folgasJuntas?'checked':''} onchange="setCfg('folgasJuntas', this.checked)">Tentar juntar as 2 folgas</label>
    <div class="botoes">${botaoGerar}</div>
    ${!pro && !usou ? `<div class="aviso-caixa">🎁 <b>Você tem 1 semana grátis.</b> Ela só pode ser gerada uma vez, então confira a equipe antes.</div>` : ''}
    ${pro ? `<div class="ok-caixa">⭐ Pro até ${ddmm(new Date(state.perfil.pro_ate))}: gere quantas escalas quiser, de até ${MAX_SEMANAS} semanas.</div>` : ''}
    ${state.desatualizada ? `<div class="aviso-caixa">✏️ Você mudou os dados depois de gerar esta escala. ${pro ? 'Toque em <b>Gerar de novo</b> para atualizar.' : 'Para gerar de novo com os dados novos, assine o Pro.'}</div>` : ''}
  </div>`;

  if (!esc){
    html += `<div class="card vazio"><div class="grande-icone">✨</div>${pro || !usou ? 'Toque em <b>Gerar</b> para sortear as folgas.' : 'Nenhuma escala salva.'}</div>`;
    $('#aba-escala').innerHTML = html; return;
  }
  const alertas = validar(esc.dados, esc);
  const erros = alertas.filter(a => a.tipo === 'erro').length;
  html += `<div class="card nao-imprime">${alertas.length
    ? `<details class="conferencia" ${alertas.length <= 3 ? 'open' : ''}><summary>Conferência <span class="selo-conf ${erros?'chip-ruim':'chip-ok'}" style="background:${erros?'var(--ruimbg)':'var(--avisobg)'};color:${erros?'var(--ruim)':'var(--aviso)'}">${alertas.length} ${alertas.length>1?'pontos':'ponto'} para ver ▾</span></summary>
       <ul class="alertas">${alertas.map(a => `<li class="${a.tipo}">${a.tipo==='erro'?'⛔':'⚠️'} ${safe(a.txt)}</li>`).join('')}</ul></details>`
    : `<ul class="alertas" style="margin:0"><li class="tudo-ok" style="margin:0">✅ Tudo certo: todos com 2 folgas, setores cobertos e dentro do limite de horas.</li></ul>`}</div>`;
  const ed = esc.dados;
  esc.semanas.forEach((sem, w) => {
    html += `<div class="card semana"><div class="sem-topo"><div><h3>Semana ${w+1}</h3><small>${safe(ed.empresa.nome || 'Escala')} · ${ddmm(sem.dias[0])} a ${ddmm(sem.dias[6])}</small></div>
      <div class="botoes nao-imprime" style="margin:0">
        <button class="${pro?'suave':''} peq" onclick="baixarImagem(${w})">🖼️ ${ehCelular() ? 'Enviar imagem' : 'Baixar imagem'}${cad}</button>
      </div></div>
      <div class="vista-tabela">${tabelaSemana(esc, w, true)}</div>
      <div class="vista-dias">${diasSemana(esc, w, true)}</div>
      <p class="dica nao-imprime">Toque em um dia de alguém para trocar entre trabalho e folga.</p></div>`;
  });
  html += `<div class="botoes nao-imprime">
    <button class="${pro?'':''}" onclick="copiarWhats()">💬 Texto pro WhatsApp${cad}</button>
    <button onclick="imprimir()">🖨️ Imprimir / PDF${cad}</button></div>`;
  if (!pro){
    html += `<div class="card bloqueado nao-imprime" style="margin-top:14px"><div class="borrado"><h3>Semanas 2, 3 e 4</h3><div class="vista-tabela">${tabelaSemana(esc, 0, false)}</div><div class="vista-dias">${diasSemana(esc, 0, false)}</div></div>
      <div class="sobre"><span class="tag-pro">PRO</span><h3>Gere o mês inteiro de uma vez</h3>
      <p>Até ${MAX_SEMANAS} semanas com rodízio de domingo, sorteios ilimitados e a escala em imagem pro grupo da equipe.</p>
      <button class="primario grande" onclick="abrirModalPro()">Quero o Pro · ${reais(CONFIG.PRECO_PRO)}/mês</button></div></div>`;
  }
  $('#aba-escala').innerHTML = html;
}

document.querySelectorAll('#abas button').forEach(b => b.onclick = () => irAba(b.dataset.aba));
iniciar();
