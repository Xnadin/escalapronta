/* =====================================================================
   EscalaPronta — motor de geração de escalas
   Este mesmo arquivo roda no navegador e no servidor (Supabase).
   Se mudar aqui, copie também para supabase/functions/_shared/motor.ts
   ===================================================================== */
const DIAS = ['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'];
const DIAS_LONGOS = ['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'];
const LIMITE_SEMANAL = 42;  // EC 141/2026: 42h desde 16/12/2026 (40h a partir de 16/12/2027)
const LIMITE_DIARIO = 8;
const MAX_SEMANAS = 6;

function iso(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function parseIso(s){ const [y,m,d] = String(s).split('-').map(Number); return new Date(y, m-1, d); }
function ddmm(d){ if (typeof d === 'string') d = parseIso(d); return String(d.getDate()).padStart(2,'0')+'/'+String(d.getMonth()+1).padStart(2,'0'); }
function segundaDaSemana(d){ d = new Date(d); d.setHours(0,0,0,0); const dow = (d.getDay()+6)%7; d.setDate(d.getDate()-dow); return d; }
function proximaSegunda(){ const d = segundaDaSemana(new Date()); d.setDate(d.getDate()+7); return iso(d); }
function horasTurno(t){
  if (!t) return 0;
  const [h1,m1] = String(t.entrada||'0:0').split(':').map(Number);
  const [h2,m2] = String(t.saida||'0:0').split(':').map(Number);
  let min = (h2*60+m2) - (h1*60+m1); if (min < 0) min += 1440;
  min -= Number(t.intervalo || 0);
  return Math.max(0, min/60);
}
function fmtH(h){ const tot = Math.round(h*60); const hh = Math.floor(tot/60), mm = tot%60; return hh+'h'+(mm?String(mm).padStart(2,'0'):''); }
function mulberry32(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }

function acharTurno(dados, id){ return dados.turnos.find(t => t.id === id); }
function acharSetor(dados, id){ return dados.setores.find(s => s.id === id); }

function grupos(dados){
  const g = {};
  dados.funcionarios.forEach(f => {
    if (!acharSetor(dados, f.setorId) || !acharTurno(dados, f.turnoId)) return;
    const k = f.setorId + '|' + f.turnoId; (g[k] = g[k] || []).push(f);
  });
  return g;
}

// Gera a escala. Retorna { modo, semanas: [{ dias:[iso x7], grid:{ funcId: [bool folga x7] } }] }
function gerarEscala(dados, seed){
  const rng = mulberry32(seed);
  const aberto = dados.empresa.diasAbertos;
  const fechados = aberto.filter(a => !a).length;
  const folgasNecessarias = Math.max(0, 2 - fechados);
  const modo = dados.config.modo === 'fixa' ? 'fixa' : 'variada';
  const qtdSemanas = Math.max(1, Math.min(MAX_SEMANAS, parseInt(dados.config.semanas) || 1));
  const g = grupos(dados);
  const semDomingo = {};               // semanas seguidas sem folga no domingo
  dados.funcionarios.forEach(f => semDomingo[f.id] = 0);
  const inicio = parseIso(dados.config.inicio);
  const semanas = [];

  for (let w = 0; w < qtdSemanas; w++){
    const dias = [...Array(7)].map((_, i) => { const d = new Date(inicio); d.setDate(d.getDate() + w*7 + i); return iso(d); });
    const grid = {};
    if (modo === 'fixa' && w > 0){
      for (const id in semanas[0].grid) grid[id] = semanas[0].grid[id].slice();
    } else {
      for (const k in g){
        const [setorId, turnoId] = k.split('|');
        const nec = acharSetor(dados, setorId).necessidade[turnoId] || [0,0,0,0,0,0,0];
        const emps = g[k].slice();
        const sobra = aberto.map((a, d) => a ? emps.length - (Number(nec[d]) || 0) : -99);
        const sorte = {}; emps.forEach(f => sorte[f.id] = rng());
        emps.sort((a, b) => modo === 'variada'
          ? (semDomingo[b.id] - semDomingo[a.id]) || (sorte[a.id] - sorte[b.id])
          : ((b.folgaPref||[]).length - (a.folgaPref||[]).length) || (sorte[a.id] - sorte[b.id]));
        // Variada: o domingo vai primeiro para quem está há mais tempo sem folgar no domingo (rodízio)
        const domingo = new Set();
        if (modo === 'variada' && aberto[6] && folgasNecessarias > 0){
          emps.slice(0, Math.max(0, sobra[6])).forEach(f => domingo.add(f.id));
          sobra[6] -= domingo.size;
        }
        for (const f of emps){
          const folga = aberto.map(a => !a);
          if (domingo.has(f.id)) folga[6] = true;
          for (let n = domingo.has(f.id) ? 1 : 0; n < folgasNecessarias; n++){
            let melhor = -1, melhorNota = -Infinity;
            for (let d = 0; d < 7; d++){
              if (!aberto[d] || folga[d]) continue;
              let nota = sobra[d] > 0 ? 100 + sobra[d]*10 : -1000 + sobra[d]*10;
              if ((f.folgaPref||[]).includes(d)) nota += 75;
              if (d === 6 && modo === 'variada') nota += semDomingo[f.id] >= 2 ? 90 : semDomingo[f.id]*12;
              if (dados.config.folgasJuntas && ((d > 0 && folga[d-1]) || (d < 6 && folga[d+1]))) nota += 30;
              nota += rng() * (modo === 'variada' ? 30 : 8);
              if (nota > melhorNota){ melhorNota = nota; melhor = d; }
            }
            if (melhor >= 0){ folga[melhor] = true; sobra[melhor]--; }
          }
          grid[f.id] = folga;
        }
      }
    }
    if (aberto[6]) dados.funcionarios.forEach(f => { if (grid[f.id]) semDomingo[f.id] = grid[f.id][6] ? 0 : semDomingo[f.id] + 1; });
    semanas.push({dias, grid});
  }
  return {modo, semanas};
}

// Confere as regras. Retorna lista de { tipo: 'erro' | 'aviso', txt }
function validar(dados, esc){
  const alertas = [];
  const aberto = dados.empresa.diasAbertos;
  dados.turnos.forEach(t => { const h = horasTurno(t); if (h > LIMITE_DIARIO + 0.01) alertas.push({tipo:'aviso', txt:`O turno ${t.nome} tem ${fmtH(h)} por dia, acima das 8h diárias.`}); });
  esc.semanas.forEach((sem, w) => {
    const rot = 'Semana ' + (w+1);
    dados.setores.forEach(s => dados.turnos.forEach(t => {
      const nec = s.necessidade[t.id]; if (!nec) return;
      const emps = dados.funcionarios.filter(f => f.setorId === s.id && f.turnoId === t.id);
      for (let d = 0; d < 7; d++){
        if (!aberto[d]) continue;
        const n = Number(nec[d]) || 0; if (!n) continue;
        const x = emps.filter(f => sem.grid[f.id] && !sem.grid[f.id][d]).length;
        if (x < n) alertas.push({tipo:'erro', txt:`${rot} · ${DIAS_LONGOS[d]} ${ddmm(sem.dias[d])}: ${s.nome} (${t.nome}) com ${x} de ${n} pessoas necessárias.`});
      }
    }));
    dados.funcionarios.forEach(f => {
      const gr = sem.grid[f.id]; if (!gr) return;
      const folgas = gr.filter(Boolean).length;
      if (folgas < 2) alertas.push({tipo:'erro', txt:`${rot}: ${f.nome} está com ${folgas} folga(s). Na escala 5x2 são 2 por semana.`});
      const tot = (7 - folgas) * horasTurno(acharTurno(dados, f.turnoId));
      if (tot > LIMITE_SEMANAL + 0.01) alertas.push({tipo:'erro', txt:`${rot}: ${f.nome} fica com ${fmtH(tot)}, acima do limite de ${LIMITE_SEMANAL}h semanais.`});
    });
  });
  if (aberto[6] && esc.semanas.length >= 3){
    dados.funcionarios.forEach(f => {
      let seq = 0, max = 0;
      esc.semanas.forEach(s => { const gr = s.grid[f.id]; if (!gr) return; if (gr[6]) seq = 0; else { seq++; max = Math.max(max, seq); } });
      if (max >= 3) alertas.push({tipo:'aviso', txt:`${f.nome} passa ${max} domingos seguidos sem folga. No comércio, a folga deve cair no domingo pelo menos 1 vez a cada 3 semanas.`});
    });
  }
  const semGrupo = dados.funcionarios.filter(f => !acharSetor(dados, f.setorId) || !acharTurno(dados, f.turnoId));
  if (semGrupo.length) alertas.push({tipo:'aviso', txt:`Sem setor ou turno válido (ficaram fora da escala): ${semGrupo.map(f=>f.nome).join(', ')}.`});
  return alertas;
}

// Mínimo de pessoas que um setor/turno precisa para fechar a escala 5x2
function minimoPessoas(dados, nec){
  const aberto = dados.empresa.diasAbertos;
  const abertos = aberto.filter(Boolean).length;
  const req = Math.max(0, 2 - (7 - abertos));
  let soma = 0, maxDia = 0;
  for (let d = 0; d < 7; d++) if (aberto[d]) { const n = Number(nec?.[d]) || 0; soma += n; maxDia = Math.max(maxDia, n); }
  const porFolga = abertos - req > 0 ? Math.ceil(soma / (abertos - req)) : 0;
  return Math.max(maxDia, porFolga);
}
