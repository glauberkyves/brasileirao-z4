/**
 * Cenários para um time escapar do rebaixamento: para cada resultado do jogo
 * dele (vitória, empate, derrota), testa todas as combinações de resultado dos
 * outros jogos que importam e resume em condições curtas ("Botafogo não vence").
 * Funciona no navegador (window.Cenarios, depois de tabela.js) e no Node.
 */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica(require('./tabela.js'));
  else raiz.Cenarios = fabrica(raiz.Tabela);
})(typeof self !== 'undefined' ? self : this, function (Tabela) {
  'use strict';

  const RESULTADOS = ['casa', 'empate', 'fora'];
  /** Acima disso (3^7 combinações × 7^7 condições) o resumo fica lento demais no navegador. */
  const MAX_JOGOS = 6;

  /**
   * Menor placar que leva ao resultado, sem tirar gol já marcado.
   * O desempate por saldo usa esse placar, por isso é uma aproximação.
   * @param {{golsCasa:number,golsFora:number}} jogo Placar atual.
   * @param {'casa'|'empate'|'fora'} resultado Quem vence.
   * @returns {{golsCasa:number,golsFora:number}}
   */
  function placarPara(jogo, resultado) {
    const c = jogo.golsCasa; const f = jogo.golsFora;
    if (resultado === 'empate') return { golsCasa: Math.max(c, f), golsFora: Math.max(c, f) };
    if (resultado === 'casa') return { golsCasa: c > f ? c : f + 1, golsFora: f };
    return { golsCasa: c, golsFora: f > c ? f : c + 1 };
  }

  /**
   * O que o time precisa para escapar, por resultado do próprio jogo.
   * @param {Array<object>} base Tabela-base.
   * @param {Array<object>} jogos Jogos da rodada (placar atual).
   * @param {number} rodada Rodada dos jogos.
   * @param {number} qtdCai Quantos caem.
   * @param {string} timeId Time escolhido.
   * @returns {{porResultado:Array<{resultado:string,status:string,condicoes:?Array<Array<{jogoId:string,permitidos:Set<string>}>>}>}}
   *   resultado: 'vitoria' | 'empate' | 'derrota' (do ponto de vista do time).
   *   status: 'sempre' (escapa em qualquer caso), 'nunca' (cai em qualquer caso) ou 'depende'.
   *   condicoes: OU entre grupos, E dentro do grupo; `permitidos` são os resultados aceitos naquele jogo.
   */
  function cenarios(base, jogos, rodada, qtdCai, timeId) {
    const sit = Tabela.situacao(base, jogos, rodada, qtdCai);
    const emRisco = new Set(sit.filter((t) => t.risco === 'risco').map((t) => t.id));
    const proprio = jogos.find((g) => g.casaId === timeId || g.foraId === timeId);
    const emCasa = proprio && proprio.casaId === timeId;
    // Só entram os jogos não encerrados de outros times que ainda podem cair.
    const outros = jogos.filter((g) => g !== proprio && g.estado !== 'post' &&
      (emRisco.has(g.casaId) || emRisco.has(g.foraId)));

    const doTime = { vitoria: emCasa ? 'casa' : 'fora', empate: 'empate', derrota: emCasa ? 'fora' : 'casa' };
    let possiveis = ['vitoria', 'empate', 'derrota'];
    if (!proprio) possiveis = [null];
    else if (proprio.estado === 'post') {
      const d = proprio.golsCasa - proprio.golsFora;
      const quem = d > 0 ? 'casa' : d < 0 ? 'fora' : 'empate';
      possiveis = possiveis.filter((r) => doTime[r] === quem);
    }

    const porResultado = possiveis.map((r) => {
      const fixo = proprio && r ? { ...proprio, ...placarPara(proprio, doTime[r]), estado: 'post' } : null;
      const combos = todasCombinacoes(outros.length);
      const escapa = combos.map((combo) => {
        const jogosSim = jogos.map((g) => {
          if (g === proprio) return fixo || g;
          const i = outros.indexOf(g);
          return i < 0 ? g : { ...g, ...placarPara(g, RESULTADOS[combo[i]]), estado: 'post' };
        });
        const ord = Tabela.ordenar(Tabela.tabelaAoVivo(base, jogosSim, rodada));
        return ord.findIndex((t) => t.id === timeId) < ord.length - qtdCai;
      });
      const total = escapa.filter(Boolean).length;
      const status = total === combos.length ? 'sempre' : total === 0 ? 'nunca' : 'depende';
      const condicoes = status === 'depende' && outros.length <= MAX_JOGOS
        ? resumir(combos, escapa, outros.length).map((cubo) => cubo
          .map((mask, i) => ({ jogoId: outros[i].id, permitidos: new Set(RESULTADOS.filter((_, b) => mask & (1 << b))) }))
          .filter((c) => c.permitidos.size < 3))
        : null;
      return { resultado: r, status, condicoes };
    });
    return { porResultado };
  }

  /**
   * Todas as combinações de resultado para k jogos (0 casa, 1 empate, 2 fora).
   * @param {number} k
   * @returns {Array<number[]>}
   */
  function todasCombinacoes(k) {
    let lista = [[]];
    for (let i = 0; i < k; i++) lista = lista.flatMap((c) => [0, 1, 2].map((r) => [...c, r]));
    return lista;
  }

  /**
   * Resume as combinações em que o time escapa num OU de condições curtas.
   * Cada condição ("cubo") aceita, por jogo, um subconjunto de resultados
   * (máscara de 3 bits). Pega os cubos válidos maximais e cobre as combinações
   * de forma gulosa, preferindo o que cobre mais e restringe menos jogos.
   * @param {Array<number[]>} combos Combinações.
   * @param {boolean[]} escapa Se o time escapa em cada combinação.
   * @param {number} k Número de jogos.
   * @returns {Array<number[]>} Cubos escolhidos.
   */
  function resumir(combos, escapa, k) {
    const chave = (c) => c.join('');
    const ok = new Map(combos.map((c, i) => [chave(c), escapa[i]]));
    const dentro = (cubo, c) => c.every((r, i) => cubo[i] & (1 << r));
    const validos = todosCubos(k).filter((cubo) => combos.every((c) => !dentro(cubo, c) || ok.get(chave(c))));
    const contido = (a, b) => a.every((m, i) => (m & b[i]) === m);
    const maximais = validos.filter((a) => !validos.some((b) => b !== a && contido(a, b)));

    const faltam = new Set(combos.filter((c) => ok.get(chave(c))).map(chave));
    const escolhidos = [];
    while (faltam.size) {
      let melhor = null; let nota = -1;
      for (const cubo of maximais) {
        const cobre = combos.filter((c) => faltam.has(chave(c)) && dentro(cubo, c)).length;
        const livres = cubo.filter((m) => m === 7).length;
        const n = cobre * 100 + livres;
        if (cobre && n > nota) { melhor = cubo; nota = n; }
      }
      escolhidos.push(melhor);
      for (const c of combos) if (dentro(melhor, c)) faltam.delete(chave(c));
    }
    return escolhidos;
  }

  /**
   * Todos os cubos para k jogos: cada jogo com máscara de 1 a 7.
   * @param {number} k
   * @returns {Array<number[]>}
   */
  function todosCubos(k) {
    let lista = [[]];
    for (let i = 0; i < k; i++) lista = lista.flatMap((c) => [1, 2, 3, 4, 5, 6, 7].map((m) => [...c, m]));
    return lista;
  }

  return { placarPara, cenarios };
});
