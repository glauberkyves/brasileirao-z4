/**
 * Chance de rebaixamento ao vivo: sorteia os gols que faltam em cada jogo
 * (Poisson, pela força de ataque/defesa da tabela e pelos minutos que restam),
 * fecha a tabela e conta quantas vezes cada time termina no Z4.
 * Funciona no navegador (window.Probabilidade, depois de tabela.js) e no Node.
 */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica(require('./tabela.js'));
  else raiz.Probabilidade = fabrica(raiz.Tabela);
})(typeof self !== 'undefined' ? self : this, function (Tabela) {
  'use strict';

  /** Fator de mando: no Brasileirão o mandante faz ~15% mais gols que a média e o visitante ~13% menos. */
  const MANDO_CASA = 1.15;
  const MANDO_FORA = 0.87;
  const DURACAO = 90;

  /**
   * Minuto do jogo a partir do relógio da ESPN ("67'", "45'+2'").
   * O acréscimo não conta: o modelo trabalha com 90 minutos.
   * @param {{estado:string,relogio:string}} jogo
   * @returns {number} 0 a 90.
   */
  function minuto(jogo) {
    if (jogo.estado === 'pre') return 0;
    if (jogo.estado === 'post') return DURACAO;
    const m = parseInt(String(jogo.relogio), 10);
    return Number.isFinite(m) ? Math.min(Math.max(m, 0), DURACAO) : 0;
  }

  /**
   * Gols esperados de cada lado no tempo que falta (modelo ataque × defesa).
   * @param {Array<object>} base Tabela-base (gp, gc e j de cada time).
   * @param {object} jogo Jogo da rodada.
   * @returns {{casa:number,fora:number}} Média de gols até o fim.
   */
  function mediaDeGols(base, jogo) {
    const resta = (DURACAO - minuto(jogo)) / DURACAO;
    if (resta <= 0) return { casa: 0, fora: 0 };
    const jogos = base.reduce((s, t) => s + t.j, 0);
    const media = base.reduce((s, t) => s + t.gp, 0) / jogos; // gols por time por jogo
    const forca = (id) => {
      const t = base.find((x) => x.id === id);
      return { ataque: t.gp / t.j / media, defesa: t.gc / t.j / media };
    };
    const c = forca(jogo.casaId); const f = forca(jogo.foraId);
    return {
      casa: media * c.ataque * f.defesa * MANDO_CASA * resta,
      fora: media * f.ataque * c.defesa * MANDO_FORA * resta,
    };
  }

  /**
   * Sorteia um número de Poisson (método de Knuth; bom para médias pequenas).
   * @param {number} lambda Média.
   * @param {function():number} rng Gerador uniforme em [0, 1).
   * @returns {number}
   */
  function poisson(lambda, rng) {
    if (lambda <= 0) return 0;
    const limite = Math.exp(-lambda);
    let k = 0; let p = rng();
    while (p > limite) { k += 1; p *= rng(); }
    return k;
  }

  /**
   * Gerador pseudoaleatório com semente (mulberry32), para testes reprodutíveis.
   * @param {number} semente
   * @returns {function():number} Uniforme em [0, 1).
   */
  function rngComSemente(semente) {
    let a = semente >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * Chance de cada time terminar entre os `qtdCai` últimos.
   * @param {Array<object>} base Tabela-base.
   * @param {Array<object>} jogos Jogos da rodada (placar atual).
   * @param {number} rodada Rodada dos jogos.
   * @param {number} qtdCai Quantos caem.
   * @param {{sims?:number,rng?:function():number}} [op] Simulações (padrão 20000) e gerador.
   * @returns {Map<string,number>} Id do time → chance de 0 a 1.
   */
  function chanceDeCair(base, jogos, rodada, qtdCai, op = {}) {
    const sims = op.sims || 20000;
    const rng = op.rng || Math.random;
    const medias = jogos.map((g) => mediaDeGols(base, g));
    const conta = new Map(base.map((t) => [t.id, 0]));
    for (let s = 0; s < sims; s++) {
      const fim = jogos.map((g, i) => ({
        ...g, estado: 'post',
        golsCasa: g.golsCasa + poisson(medias[i].casa, rng),
        golsFora: g.golsFora + poisson(medias[i].fora, rng),
      }));
      const ord = Tabela.ordenar(Tabela.tabelaAoVivo(base, fim, rodada));
      for (const t of ord.slice(ord.length - qtdCai)) conta.set(t.id, conta.get(t.id) + 1);
    }
    return new Map([...conta].map(([id, n]) => [id, n / sims]));
  }

  return { minuto, mediaDeGols, poisson, rngComSemente, chanceDeCair };
});
