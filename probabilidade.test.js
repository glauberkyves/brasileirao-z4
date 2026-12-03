/**
 * Testes da chance de rebaixamento (node --test).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('./probabilidade.js');

/** Monta um time da tabela-base. */
function time(id, pts, v, gp, gc, j = 37) {
  return { id, nome: id, pts, j, v, e: 0, d: 0, gp, gc };
}

/** Monta um jogo do placar. */
function jogo(casa, fora, gc, gf, estado, relogio) {
  return { id: `${casa}-${fora}`, casaId: casa, foraId: fora, golsCasa: gc, golsFora: gf, estado, relogio };
}

const base = [
  time('A', 60, 18, 60, 30), time('B', 50, 14, 50, 40), time('C', 41, 10, 42, 49), time('D', 41, 10, 41, 50),
];

test('minuto lê o relógio da ESPN, com acréscimo', () => {
  assert.equal(P.minuto({ estado: 'pre', relogio: "0'" }), 0);
  assert.equal(P.minuto({ estado: 'in', relogio: "67'" }), 67);
  assert.equal(P.minuto({ estado: 'in', relogio: "45'+2'" }), 45);
  assert.equal(P.minuto({ estado: 'in', relogio: "90'+4'" }), 90);
  assert.equal(P.minuto({ estado: 'post', relogio: "90'+5'" }), 90);
});

test('mediaDeGols: mais gols para quem ataca bem e joga em casa, zero no fim', () => {
  const g = jogo('A', 'D', 0, 0, 'pre', "0'");
  const m = P.mediaDeGols(base, g);
  assert.ok(m.casa > m.fora);
  assert.ok(m.casa > 1 && m.casa < 4);
  const meio = P.mediaDeGols(base, { ...g, estado: 'in', relogio: "45'" });
  assert.ok(Math.abs(meio.casa - m.casa / 2) < 1e-9);
  assert.deepEqual(P.mediaDeGols(base, { ...g, estado: 'post', relogio: "90'" }), { casa: 0, fora: 0 });
});

test('poisson com média 0 é sempre 0 e média 2 dá média perto de 2', () => {
  const rng = P.rngComSemente(1);
  assert.equal(P.poisson(0, rng), 0);
  let soma = 0;
  for (let i = 0; i < 20000; i++) soma += P.poisson(2, rng);
  assert.ok(Math.abs(soma / 20000 - 2) < 0.05);
});

test('chanceDeCair: com tudo encerrado é 0 ou 1', () => {
  const jogos = [jogo('A', 'C', 0, 1, 'post', "90'"), jogo('B', 'D', 2, 0, 'post', "90'")];
  const p = P.chanceDeCair(base, jogos, 38, 1, { sims: 200, rng: P.rngComSemente(3) });
  assert.equal(p.get('C'), 0); // C ganhou: 44 pts; D (41) é o último
  assert.equal(p.get('D'), 1);
  assert.equal(p.get('A'), 0);
});

test('chanceDeCair: quem está na frente no placar tem menos chance', () => {
  const jogos = [jogo('C', 'D', 1, 0, 'in', "80'"), jogo('A', 'B', 0, 0, 'in', "80'")];
  const p = P.chanceDeCair(base, jogos, 38, 1, { sims: 4000, rng: P.rngComSemente(7) });
  // Cai só o último: A (60) não cai; C ganhando de D aos 80' tem bem menos chance que D.
  assert.equal(p.get('A'), 0);
  assert.ok(p.get('C') < p.get('D'));
  const soma = [...p.values()].reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(soma - 1) < 1e-9); // sempre exatamente 1 cai
});

test('chanceDeCair é reprodutível com a mesma semente', () => {
  const jogos = [jogo('C', 'D', 0, 0, 'pre', "0'"), jogo('A', 'B', 0, 0, 'pre', "0'")];
  const a = P.chanceDeCair(base, jogos, 38, 3, { sims: 500, rng: P.rngComSemente(9) });
  const b = P.chanceDeCair(base, jogos, 38, 3, { sims: 500, rng: P.rngComSemente(9) });
  assert.deepEqual([...a], [...b]);
});
