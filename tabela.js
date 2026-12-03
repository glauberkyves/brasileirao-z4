/**
 * Lógica pura da tabela ao vivo do Brasileirão: lê a ESPN, soma os placares
 * parciais à tabela-base, ordena pelos critérios de desempate e diz quem está
 * na zona, em risco ou já salvo. Funciona no navegador (window.Tabela) e no Node.
 */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Tabela = fabrica();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /**
   * Converte o JSON de standings da ESPN em lista de times.
   * @param {object} json Resposta de /apis/v2/sports/soccer/bra.1/standings.
   * @returns {Array<{id:string,nome:string,escudo:?string,pts:number,j:number,v:number,e:number,d:number,gp:number,gc:number}>}
   */
  function parseStandings(json) {
    const grupos = json.children || [json];
    return grupos.flatMap((g) => g.standings.entries).map((en) => {
      const s = Object.fromEntries(en.stats.map((x) => [x.name, Number(x.value) || 0]));
      return {
        id: String(en.team.id),
        nome: en.team.displayName,
        escudo: en.team.logos && en.team.logos[0] ? en.team.logos[0].href : null,
        pts: s.points, j: s.gamesPlayed, v: s.wins, e: s.ties, d: s.losses,
        gp: s.pointsFor, gc: s.pointsAgainst,
      };
    });
  }

  /**
   * Converte o JSON do scoreboard da ESPN em lista de jogos.
   * @param {object} json Resposta de /apis/site/v2/sports/soccer/bra.1/scoreboard.
   * @returns {Array<{id:string,casaId:string,foraId:string,golsCasa:number,golsFora:number,estado:string,relogio:string,gols:Array<object>}>}
   *   estado: 'pre' (não começou), 'in' (rolando) ou 'post' (acabou).
   *   gols: {timeId (quem ganhou o gol), jogador, minuto, contra, penalti}, na ordem do jogo.
   *   cartoes: {timeId, jogador, minuto, tipo: 'amarelo' | 'vermelho'} (2º amarelo vem como vermelho).
   */
  function parseScoreboard(json) {
    return (json.events || []).map((ev) => {
      const cs = ev.competitions[0].competitors;
      const casa = cs.find((c) => c.homeAway === 'home');
      const fora = cs.find((c) => c.homeAway === 'away');
      return {
        id: String(ev.id),
        casaId: String(casa.team.id), foraId: String(fora.team.id),
        golsCasa: Number(casa.score) || 0, golsFora: Number(fora.score) || 0,
        estado: ev.status.type.state, relogio: ev.status.displayClock,
        gols: (ev.competitions[0].details || []).filter((d) => d.scoringPlay).map((d) => ({
          timeId: String(d.team && d.team.id),
          jogador: d.athletesInvolved && d.athletesInvolved[0] ? d.athletesInvolved[0].displayName : null,
          minuto: d.clock ? d.clock.displayValue : '',
          contra: Boolean(d.ownGoal), penalti: Boolean(d.penaltyKick),
        })),
        cartoes: (ev.competitions[0].details || []).filter((d) => d.yellowCard || d.redCard).map((d) => ({
          timeId: String(d.team && d.team.id),
          jogador: d.athletesInvolved && d.athletesInvolved[0] ? d.athletesInvolved[0].displayName : null,
          minuto: d.clock ? d.clock.displayValue : '',
          tipo: d.redCard ? 'vermelho' : 'amarelo',
        })),
      };
    });
  }

  /**
   * Soma à tabela-base o placar (parcial ou final) dos jogos já iniciados.
   * @param {Array<object>} base Tabela vinda de parseStandings.
   * @param {Array<object>} jogos Jogos vindos de parseScoreboard.
   * @param {number} rodada Número da rodada dos jogos.
   * @returns {Array<object>} Cópia da tabela com o placar somado.
   */
  function tabelaAoVivo(base, jogos, rodada) {
    const t = new Map(base.map((x) => [x.id, { ...x }]));
    for (const jg of jogos) {
      if (jg.estado === 'pre') continue;
      aplicar(t.get(jg.casaId), jg.golsCasa, jg.golsFora, rodada);
      aplicar(t.get(jg.foraId), jg.golsFora, jg.golsCasa, rodada);
    }
    return [...t.values()];
  }

  /**
   * Soma um resultado a um time, se a tabela-base ainda não o contou.
   * A ESPN só atualiza a classificação depois do apito final; quando o time
   * já tem `rodada` jogos, o resultado já está nos números e não se soma de novo.
   * @param {?object} time Time (alterado no lugar); null é ignorado.
   * @param {number} pro Gols marcados no jogo.
   * @param {number} contra Gols sofridos no jogo.
   * @param {number} rodada Rodada do jogo.
   * @returns {void}
   */
  function aplicar(time, pro, contra, rodada) {
    if (!time || time.j >= rodada) return;
    time.j += 1; time.gp += pro; time.gc += contra;
    if (pro > contra) { time.pts += 3; time.v += 1; }
    else if (pro === contra) { time.pts += 1; time.e += 1; }
    else time.d += 1;
  }

  /**
   * Ordena pelos critérios da CBF: pontos, vitórias, saldo e gols pró.
   * Confronto direto e cartões (critérios seguintes) não estão na API; o
   * empate total cai na ordem alfabética.
   * @param {Array<object>} tabela
   * @returns {Array<object>} Nova lista ordenada.
   */
  function ordenar(tabela) {
    return [...tabela].sort((a, b) =>
      b.pts - a.pts || b.v - a.v || (b.gp - b.gc) - (a.gp - a.gc) || b.gp - a.gp ||
      a.nome.localeCompare(b.nome));
  }

  /**
   * Tabela ao vivo com posição, zona e risco de cada time.
   * risco: 'rebaixado' (não escapa mais), 'salvo' (não cai mais) ou 'risco'.
   * Conta só pontos: no limite (empate em pontos) o time continua "em risco".
   * @param {Array<object>} base Tabela-base.
   * @param {Array<object>} jogos Jogos da rodada.
   * @param {number} rodada Rodada dos jogos.
   * @param {number} qtdCai Quantos caem (4 no Brasileirão).
   * @returns {Array<object>} Times ordenados com pos, zona e risco.
   */
  function situacao(base, jogos, rodada, qtdCai) {
    const ord = ordenar(tabelaAoVivo(base, jogos, rodada));
    const faixa = faixaDePontos(base, jogos, rodada);
    const n = ord.length;
    return ord.map((x, i) => {
      const eu = faixa.get(x.id);
      let abaixo = 0; let acima = 0;
      for (const [id, f] of faixa) {
        if (id === x.id) continue;
        if (f.max < eu.min) abaixo += 1; // nunca me alcança
        if (f.min > eu.max) acima += 1; // nunca alcanço
      }
      const risco = abaixo >= qtdCai ? 'salvo' : acima >= n - qtdCai ? 'rebaixado' : 'risco';
      return { ...x, pos: i + 1, zona: i >= n - qtdCai, risco };
    });
  }

  /**
   * Mínimo e máximo de pontos que cada time ainda pode terminar.
   * Jogo acabado conta o placar; jogo não acabado vai de derrota (+0) a vitória (+3).
   * @param {Array<object>} base Tabela-base.
   * @param {Array<object>} jogos Jogos da rodada.
   * @param {number} rodada Rodada dos jogos.
   * @returns {Map<string,{min:number,max:number}>} Faixa por id do time.
   */
  function faixaDePontos(base, jogos, rodada) {
    const finais = new Map(tabelaAoVivo(base, jogos.filter((j) => j.estado === 'post'), rodada).map((x) => [x.id, x.pts]));
    const abertos = new Set();
    for (const jg of jogos) {
      if (jg.estado === 'post') continue;
      for (const id of [jg.casaId, jg.foraId]) {
        const b = base.find((x) => x.id === id);
        if (b && b.j < rodada) abertos.add(id);
      }
    }
    return new Map(base.map((x) => {
      const p = finais.get(x.id);
      return [x.id, { min: p, max: abertos.has(x.id) ? p + 3 : p }];
    }));
  }

  /**
   * Simula um gol a mais num jogo e diz quem entra e quem sai da zona.
   * @param {Array<object>} base Tabela-base.
   * @param {Array<object>} jogos Jogos da rodada.
   * @param {number} idx Índice do jogo em `jogos`.
   * @param {'casa'|'fora'} lado Quem marca.
   * @param {number} rodada Rodada dos jogos.
   * @param {number} qtdCai Quantos caem.
   * @returns {{entram:string[],saem:string[]}} Ids que entram e saem da zona.
   */
  function simularGol(base, jogos, idx, lado, rodada, qtdCai) {
    const zona = (js) => new Set(situacao(base, js, rodada, qtdCai).filter((x) => x.zona).map((x) => x.id));
    const antes = zona(jogos);
    const novos = jogos.map((jg, i) => {
      if (i !== idx) return jg;
      // Gol num jogo que não começou conta como jogo rolando (1x0 ou 0x1).
      const ao = jg.estado === 'pre' ? { ...jg, estado: 'in' } : { ...jg };
      if (lado === 'casa') ao.golsCasa += 1; else ao.golsFora += 1;
      return ao;
    });
    const depois = zona(novos);
    return {
      entram: [...depois].filter((id) => !antes.has(id)),
      saem: [...antes].filter((id) => !depois.has(id)),
    };
  }

  /**
   * Gols que entraram entre duas leituras do placar.
   * O placar manda (a lista de autores às vezes chega uma leitura depois):
   * para cada gol a mais no placar, pega o autor mais recente ainda não visto
   * daquele time, ou null. Placar que desceu (gol anulado) não gera nada.
   * @param {?Array<object>} antes Jogos da leitura anterior (null na primeira).
   * @param {Array<object>} agora Jogos da leitura atual.
   * @returns {Array<{jogoId:string,timeId:string,jogador:?string,contra:boolean,penalti:boolean}>}
   */
  function golsNovos(antes, agora) {
    if (!antes) return [];
    const porId = new Map(antes.map((g) => [g.id, g]));
    const chave = (x) => `${x.timeId}|${x.jogador}|${x.minuto}`;
    const novos = [];
    for (const g of agora) {
      const a = porId.get(g.id);
      if (!a) continue;
      const vistos = new Set((a.gols || []).map(chave));
      for (const [timeId, diff] of [[g.casaId, g.golsCasa - a.golsCasa], [g.foraId, g.golsFora - a.golsFora]]) {
        if (diff <= 0) continue;
        const ineditos = (g.gols || []).filter((x) => x.timeId === timeId && !vistos.has(chave(x)));
        for (let i = 0; i < diff; i++) {
          const x = ineditos[ineditos.length - diff + i];
          novos.push({ jogoId: g.id, timeId, jogador: x ? x.jogador : null, contra: x ? x.contra : false, penalti: x ? x.penalti : false });
        }
      }
    }
    return novos;
  }

  /**
   * Cartões que entraram entre duas leituras do placar (comparando jogador, time, minuto e tipo).
   * Na primeira leitura e em jogo que não existia antes não avisa nada, para não
   * despejar os cartões que já tinham saído ao abrir a página.
   * @param {?Array<object>} antes Jogos da leitura anterior (null na primeira).
   * @param {Array<object>} agora Jogos da leitura atual.
   * @returns {Array<{jogoId:string,timeId:string,jogador:?string,minuto:string,tipo:string}>}
   */
  function cartoesNovos(antes, agora) {
    if (!antes) return [];
    const porId = new Map(antes.map((g) => [g.id, g]));
    const chave = (c) => `${c.timeId}|${c.jogador}|${c.minuto}|${c.tipo}`;
    const novos = [];
    for (const g of agora) {
      const a = porId.get(g.id);
      if (!a) continue;
      const vistos = new Set((a.cartoes || []).map(chave));
      for (const c of g.cartoes || []) if (!vistos.has(chave(c))) novos.push({ jogoId: g.id, ...c });
    }
    return novos;
  }

  /**
   * Quantos expulsos (vermelhos) cada time tem na rodada.
   * @param {Array<object>} jogos Jogos da rodada.
   * @returns {Map<string,number>} Id do time → número de vermelhos (só quem tem algum).
   */
  function expulsos(jogos) {
    const m = new Map();
    for (const g of jogos) {
      for (const c of g.cartoes || []) if (c.tipo === 'vermelho') m.set(c.timeId, (m.get(c.timeId) || 0) + 1);
    }
    return m;
  }

  /**
   * Amarelos e vermelhos de cada time na rodada.
   * @param {Array<object>} jogos Jogos da rodada.
   * @returns {Map<string,{amarelos:number,vermelhos:number}>} Só times com algum cartão.
   */
  function cartoesPorTime(jogos) {
    const m = new Map();
    for (const g of jogos) {
      for (const c of g.cartoes || []) {
        const t = m.get(c.timeId) || { amarelos: 0, vermelhos: 0 };
        if (c.tipo === 'vermelho') t.vermelhos += 1; else t.amarelos += 1;
        m.set(c.timeId, t);
      }
    }
    return m;
  }

  /**
   * Substituições do resumo de uma partida (/summary?event=…).
   * Na ESPN o 1º participante é quem entra e o 2º quem sai.
   * @param {object} json Resposta do summary.
   * @returns {Array<{id:string,timeId:string,entra:?string,sai:?string,minuto:string}>}
   */
  function parseSubstituicoes(json) {
    const nome = (p) => (p && p.athlete ? p.athlete.displayName : null);
    return (json.keyEvents || []).filter((k) => k.type && k.type.type === 'substitution').map((k) => ({
      id: String(k.id),
      timeId: String(k.team && k.team.id),
      entra: nome((k.participants || [])[0]),
      sai: nome((k.participants || [])[1]),
      minuto: k.clock ? k.clock.displayValue : '',
    }));
  }

  /**
   * Substituições ainda não vistas de um jogo. Na 1ª leitura do jogo só guarda
   * (não despeja as trocas antigas ao abrir a página). Atualiza `vistos`.
   * @param {Map<string,Set<string>>} vistos Ids já vistos por jogo (alterado no lugar).
   * @param {string} jogoId
   * @param {Array<object>} lista Saída de parseSubstituicoes.
   * @returns {Array<object>} Novas, com jogoId.
   */
  function substituicoesNovas(vistos, jogoId, lista) {
    const primeira = !vistos.has(jogoId);
    const ja = vistos.get(jogoId) || new Set();
    const novas = primeira ? [] : lista.filter((x) => !ja.has(x.id)).map((x) => ({ jogoId, ...x }));
    for (const x of lista) ja.add(x.id);
    vistos.set(jogoId, ja);
    return novas;
  }

  /**
   * Últimos gols e vermelhos da rodada, do mais recente para o mais antigo
   * (pelo minuto do jogo; acréscimo conta: 45'+2' fica depois de 45').
   * @param {Array<object>} jogos Jogos da rodada.
   * @param {number} n Quantos devolver.
   * @returns {Array<{tipo:'gol'|'vermelho',jogoId:string,timeId:string,jogador:?string,minuto:string}>}
   */
  function ultimosLances(jogos, n) {
    const valor = (m) => {
      const [base, extra] = String(m).split('+').map((x) => parseInt(x, 10) || 0);
      return base + (extra || 0) / 100; // sem acréscimo, extra vem undefined
    };
    const lista = [];
    for (const g of jogos) {
      for (const x of g.gols || []) lista.push({ tipo: 'gol', jogoId: g.id, timeId: x.timeId, jogador: x.jogador, minuto: x.minuto });
      for (const c of g.cartoes || []) {
        if (c.tipo === 'vermelho') lista.push({ tipo: 'vermelho', jogoId: g.id, timeId: c.timeId, jogador: c.jogador, minuto: c.minuto });
      }
    }
    return lista.sort((a, b) => valor(b.minuto) - valor(a.minuto)).slice(0, n);
  }

  return { ultimosLances, parseSubstituicoes, substituicoesNovas, cartoesNovos, cartoesPorTime, expulsos, golsNovos, parseStandings, parseScoreboard, tabelaAoVivo, ordenar, situacao, simularGol };
});
