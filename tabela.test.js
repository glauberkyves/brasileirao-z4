/**
 * Testes da lógica da tabela ao vivo (node --test).
 * Rodar: node --test
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('./tabela.js');

/** Monta um time da tabela-base (antes da rodada). */
function time(id, pts, v, gp, gc, j = 37) {
  return { id, nome: id, pts, j, v, e: 0, d: 0, gp, gc };
}

/** Monta um jogo do placar. */
function jogo(casa, fora, gc, gf, estado = 'in') {
  return { id: `${casa}-${fora}`, casaId: casa, foraId: fora, golsCasa: gc, golsFora: gf, estado, relogio: "60'" };
}

const base = [
  time('A', 50, 15, 50, 30), time('B', 46, 12, 40, 40), time('C', 44, 12, 44, 57),
  time('D', 44, 11, 44, 44), time('E', 43, 11, 48, 60), time('F', 41, 10, 42, 49),
  time('G', 41, 10, 41, 50), time('H', 32, 7, 42, 64),
];

test('parseStandings lê pontos, jogos e gols da ESPN', () => {
  const json = { children: [{ standings: { entries: [{
    team: { id: '1', displayName: 'Grêmio', logos: [{ href: 'x.png' }] },
    stats: [
      { name: 'points', value: 41 }, { name: 'gamesPlayed', value: 37 }, { name: 'wins', value: 10 },
      { name: 'ties', value: 11 }, { name: 'losses', value: 16 }, { name: 'pointsFor', value: 41 },
      { name: 'pointsAgainst', value: 50 },
    ],
  }] } }] };
  assert.deepEqual(T.parseStandings(json), [
    { id: '1', nome: 'Grêmio', escudo: 'x.png', pts: 41, j: 37, v: 10, e: 11, d: 16, gp: 41, gc: 50 },
  ]);
});

test('parseScoreboard lê placar e estado do jogo', () => {
  const json = { events: [{ id: '9', status: { displayClock: "33'", type: { state: 'in' } },
    competitions: [{ competitors: [
      { homeAway: 'home', score: '2', team: { id: '1' } },
      { homeAway: 'away', score: '1', team: { id: '2' } },
    ] }] }] };
  assert.deepEqual(T.parseScoreboard(json), [
    { id: '9', casaId: '1', foraId: '2', golsCasa: 2, golsFora: 1, estado: 'in', relogio: "33'", gols: [], cartoes: [] },
  ]);
});

test('tabelaAoVivo soma o placar parcial e ignora jogo não iniciado', () => {
  const t = T.tabelaAoVivo(base, [jogo('F', 'C', 1, 0), jogo('G', 'D', 0, 0, 'pre')], 38);
  const f = t.find((x) => x.id === 'F');
  const c = t.find((x) => x.id === 'C');
  assert.equal(f.pts, 44); assert.equal(f.v, 11); assert.equal(f.gp, 43);
  assert.equal(c.pts, 44); assert.equal(c.d, 1); assert.equal(c.gc, 58);
  assert.equal(t.find((x) => x.id === 'G').pts, 41);
});

test('tabelaAoVivo não soma de novo jogo que a tabela-base já contou', () => {
  const ja = base.map((x) => (x.id === 'F' ? { ...x, j: 38, pts: 44 } : x));
  const t = T.tabelaAoVivo(ja, [jogo('F', 'C', 1, 0, 'post')], 38);
  assert.equal(t.find((x) => x.id === 'F').pts, 44);
  assert.equal(t.find((x) => x.id === 'C').j, 38);
});

test('ordenar usa pontos, vitórias, saldo e gols pró', () => {
  const ord = T.ordenar([
    time('X', 44, 11, 44, 44), time('Y', 44, 12, 40, 60), time('Z', 44, 11, 50, 50), time('W', 44, 11, 45, 45),
  ]).map((x) => x.id);
  assert.deepEqual(ord, ['Y', 'Z', 'W', 'X']);
});

test('situacao: Z4 ao vivo, em risco e salvo', () => {
  // Com 8 times, as "últimas 4" são as posições 5–8 (qtdCai = 4).
  const jogos = [jogo('F', 'C', 0, 0, 'pre'), jogo('G', 'D', 0, 0, 'pre'), jogo('E', 'H', 0, 0, 'pre'), jogo('A', 'B', 0, 0, 'pre')];
  const s = T.situacao(base, jogos, 38, 4);
  const por = Object.fromEntries(s.map((x) => [x.id, x]));
  assert.equal(por.H.zona, true);
  assert.equal(por.A.risco, 'salvo'); // ninguém de baixo alcança 50
  assert.equal(por.D.risco, 'risco');
});

test('situacao: rebaixado de fato quando o jogo acabou e não dá mais', () => {
  const s = T.situacao(base, [jogo('E', 'H', 1, 0, 'post')], 38, 4);
  assert.equal(s.find((x) => x.id === 'H').risco, 'rebaixado');
});

test('simularGol: um gol de F (0x0 com E) tira F da zona e põe E', () => {
  // 0x0 ao vivo: F 42 está no Z3 (F, G, H). Com 1x0, F vai a 44 e E fica com 43.
  const jogos = [jogo('F', 'E', 0, 0)];
  const r = T.simularGol(base, jogos, 0, 'casa', 38, 3);
  assert.deepEqual(r.entram, ['E']);
  assert.deepEqual(r.saem, ['F']);
});

test('simularGol: gol que não muda a zona devolve listas vazias', () => {
  const r = T.simularGol(base, [jogo('A', 'B', 0, 0)], 0, 'casa', 38, 3);
  assert.deepEqual(r, { entram: [], saem: [] });
});

test('parseScoreboard lê os gols com autor, minuto, contra e pênalti', () => {
  const json = { events: [{ id: '9', status: { displayClock: "33'", type: { state: 'in' } },
    competitions: [{
      competitors: [
        { homeAway: 'home', score: '1', team: { id: '1' } },
        { homeAway: 'away', score: '1', team: { id: '2' } },
      ],
      details: [
        { scoringPlay: true, ownGoal: false, penaltyKick: true, clock: { displayValue: "4'" }, team: { id: '1' },
          athletesInvolved: [{ displayName: 'Everton' }] },
        { scoringPlay: false, clock: { displayValue: "10'" }, team: { id: '2' }, athletesInvolved: [{ displayName: 'Cartão' }] },
        { scoringPlay: true, ownGoal: true, penaltyKick: false, clock: { displayValue: "20'" }, team: { id: '2' },
          athletesInvolved: [{ displayName: 'Zagueiro' }] },
      ],
    }] }] };
  assert.deepEqual(T.parseScoreboard(json)[0].gols, [
    { timeId: '1', jogador: 'Everton', minuto: "4'", contra: false, penalti: true },
    { timeId: '2', jogador: 'Zagueiro', minuto: "20'", contra: true, penalti: false },
  ]);
});

/** Jogo com gols para os testes de golsNovos. */
function comGols(gc, gf, gols) {
  return { id: '9', casaId: '1', foraId: '2', golsCasa: gc, golsFora: gf, estado: 'in', relogio: "30'", gols };
}

test('golsNovos: acha o gol que entrou desde a última leitura, com o autor', () => {
  const g1 = { timeId: '1', jogador: 'Everton', minuto: "4'", contra: false, penalti: false };
  const g2 = { timeId: '2', jogador: 'Suárez', minuto: "28'", contra: false, penalti: false };
  const novos = T.golsNovos([comGols(1, 0, [g1])], [comGols(1, 1, [g1, g2])]);
  assert.deepEqual(novos, [{ jogoId: '9', timeId: '2', jogador: 'Suárez', contra: false, penalti: false }]);
});

test('golsNovos: placar subiu mas o autor ainda não chegou → gol sem nome', () => {
  const novos = T.golsNovos([comGols(0, 0, [])], [comGols(1, 0, [])]);
  assert.deepEqual(novos, [{ jogoId: '9', timeId: '1', jogador: null, contra: false, penalti: false }]);
});

test('golsNovos: primeira leitura, gol anulado e jogo novo não tocam nada', () => {
  assert.deepEqual(T.golsNovos(null, [comGols(2, 0, [])]), []);
  assert.deepEqual(T.golsNovos([comGols(1, 0, [])], [comGols(0, 0, [])]), []);
  assert.deepEqual(T.golsNovos([], [comGols(1, 0, [])]), []);
});

test('parseScoreboard lê os cartões (amarelo e vermelho) com jogador, time e minuto', () => {
  const json = { events: [{ id: '9', status: { displayClock: "40'", type: { state: 'in' } },
    competitions: [{
      competitors: [
        { homeAway: 'home', score: '0', team: { id: '1' } },
        { homeAway: 'away', score: '0', team: { id: '2' } },
      ],
      details: [
        { yellowCard: true, redCard: false, clock: { displayValue: "19'" }, team: { id: '1' }, athletesInvolved: [{ displayName: 'Lucca' }] },
        { yellowCard: false, redCard: true, clock: { displayValue: "38'" }, team: { id: '2' }, athletesInvolved: [{ displayName: 'Zé' }] },
        { scoringPlay: true, clock: { displayValue: "20'" }, team: { id: '1' }, athletesInvolved: [{ displayName: 'Gol' }] },
      ],
    }] }] };
  assert.deepEqual(T.parseScoreboard(json)[0].cartoes, [
    { timeId: '1', jogador: 'Lucca', minuto: "19'", tipo: 'amarelo' },
    { timeId: '2', jogador: 'Zé', minuto: "38'", tipo: 'vermelho' },
  ]);
});

/** Jogo com cartões para os testes de cartoesNovos. */
function comCartoes(cartoes) {
  return { id: '9', casaId: '1', foraId: '2', golsCasa: 0, golsFora: 0, estado: 'in', relogio: "40'", gols: [], cartoes };
}

test('cartoesNovos: acha só o cartão que entrou desde a última leitura', () => {
  const a = { timeId: '1', jogador: 'Lucca', minuto: "19'", tipo: 'amarelo' };
  const v = { timeId: '2', jogador: 'Zé', minuto: "38'", tipo: 'vermelho' };
  assert.deepEqual(T.cartoesNovos([comCartoes([a])], [comCartoes([a, v])]), [{ jogoId: '9', ...v }]);
});

test('cartoesNovos: segundo amarelo do mesmo jogador vira um cartão novo', () => {
  const a1 = { timeId: '1', jogador: 'Lucca', minuto: "19'", tipo: 'amarelo' };
  const a2 = { timeId: '1', jogador: 'Lucca', minuto: "60'", tipo: 'vermelho' };
  assert.deepEqual(T.cartoesNovos([comCartoes([a1])], [comCartoes([a1, a2])]), [{ jogoId: '9', ...a2 }]);
});

test('cartoesNovos: primeira leitura e jogo novo não avisam nada', () => {
  const a = { timeId: '1', jogador: 'Lucca', minuto: "19'", tipo: 'amarelo' };
  assert.deepEqual(T.cartoesNovos(null, [comCartoes([a])]), []);
  assert.deepEqual(T.cartoesNovos([], [comCartoes([a])]), []);
});

test('expulsos: conta vermelhos por time', () => {
  const jogos = [comCartoes([
    { timeId: '1', jogador: 'A', minuto: "1'", tipo: 'amarelo' },
    { timeId: '2', jogador: 'B', minuto: "2'", tipo: 'vermelho' },
    { timeId: '2', jogador: 'C', minuto: "3'", tipo: 'vermelho' },
  ])];
  assert.deepEqual([...T.expulsos(jogos)], [['2', 2]]);
});

test('cartoesPorTime: conta amarelos e vermelhos de cada time', () => {
  const jogos = [comCartoes([
    { timeId: '1', jogador: 'A', minuto: "1'", tipo: 'amarelo' },
    { timeId: '1', jogador: 'B', minuto: "5'", tipo: 'amarelo' },
    { timeId: '2', jogador: 'C', minuto: "9'", tipo: 'vermelho' },
  ])];
  const m = T.cartoesPorTime(jogos);
  assert.deepEqual(m.get('1'), { amarelos: 2, vermelhos: 0 });
  assert.deepEqual(m.get('2'), { amarelos: 0, vermelhos: 1 });
  assert.equal(m.get('3'), undefined);
});

test('parseSubstituicoes lê quem entra e quem sai do resumo da partida', () => {
  const json = { keyEvents: [
    { id: '1', type: { type: 'substitution' }, clock: { displayValue: "45'" }, team: { id: '3458' },
      participants: [{ athlete: { displayName: 'Jorge Rivaldo' } }, { athlete: { displayName: 'Leozinho' } }] },
    { id: '2', type: { type: 'yellow-card' }, clock: { displayValue: "50'" }, team: { id: '3458' }, participants: [] },
  ] };
  assert.deepEqual(T.parseSubstituicoes(json), [
    { id: '1', timeId: '3458', entra: 'Jorge Rivaldo', sai: 'Leozinho', minuto: "45'" },
  ]);
});

test('substituicoesNovas: na 1ª leitura do jogo só guarda; depois avisa as novas', () => {
  const vistos = new Map();
  const s1 = { id: '1', timeId: 'A', entra: 'X', sai: 'Y', minuto: "45'" };
  const s2 = { id: '2', timeId: 'A', entra: 'Z', sai: 'W', minuto: "60'" };
  assert.deepEqual(T.substituicoesNovas(vistos, 'j1', [s1]), []);
  assert.deepEqual(T.substituicoesNovas(vistos, 'j1', [s1, s2]), [{ jogoId: 'j1', ...s2 }]);
  assert.deepEqual(T.substituicoesNovas(vistos, 'j1', [s1, s2]), []);
});

test('ultimosLances: gols e vermelhos mais recentes primeiro, pelo minuto', () => {
  const g = (casa, fora, gols, cartoes) => ({ id: casa, casaId: casa, foraId: fora, golsCasa: 0, golsFora: 0, estado: 'in', relogio: "70'", gols, cartoes });
  const jogos = [
    g('A', 'B', [{ timeId: 'A', jogador: 'X', minuto: "60'", contra: false, penalti: false }],
      [{ timeId: 'B', jogador: 'Y', minuto: "65'", tipo: 'vermelho' }, { timeId: 'B', jogador: 'Z', minuto: "66'", tipo: 'amarelo' }]),
    g('C', 'D', [{ timeId: 'D', jogador: 'W', minuto: "45'+2'", contra: false, penalti: false }], []),
  ];
  const l = T.ultimosLances(jogos, 3);
  assert.deepEqual(l.map((x) => `${x.tipo} ${x.jogador} ${x.minuto}`), ["vermelho Y 65'", "gol X 60'", "gol W 45'+2'"]);
});
