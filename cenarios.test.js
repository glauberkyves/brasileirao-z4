/**
 * Testes dos cenários de escapar do rebaixamento (node --test).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('./cenarios.js');

/** Monta um time da tabela-base. */
function time(id, pts, v, gp, gc, j = 37) {
  return { id, nome: id, pts, j, v, e: 0, d: 0, gp, gc };
}

/** Monta um jogo do placar. */
function jogo(casa, fora, gc, gf, estado = 'in') {
  return { id: `${casa}-${fora}`, casaId: casa, foraId: fora, golsCasa: gc, golsFora: gf, estado, relogio: "50'" };
}

test('placarPara: menor placar que dá o resultado, sem tirar gol já feito', () => {
  const g = jogo('A', 'B', 0, 1);
  assert.deepEqual(C.placarPara(g, 'casa'), { golsCasa: 2, golsFora: 1 });
  assert.deepEqual(C.placarPara(g, 'empate'), { golsCasa: 1, golsFora: 1 });
  assert.deepEqual(C.placarPara(g, 'fora'), { golsCasa: 0, golsFora: 1 });
});

// Cai 1 de 4. X (40) joga com A; Y (41) joga com B. A e B estão salvos.
const base = [time('A', 60, 18, 60, 30), time('B', 60, 18, 60, 30), time('X', 40, 10, 40, 40), time('Y', 41, 10, 40, 40)];

test('cenarios: X vencendo escapa só se Y não vencer', () => {
  const jogos = [jogo('X', 'A', 0, 0), jogo('Y', 'B', 0, 0)];
  const r = C.cenarios(base, jogos, 38, 1, 'X');
  const v = r.porResultado.find((x) => x.resultado === 'vitoria');
  assert.equal(v.status, 'depende');
  // Uma condição só: no jogo Y x B, Y não vence (empate ou vitória do B).
  assert.equal(v.condicoes.length, 1);
  assert.equal(v.condicoes[0].length, 1);
  assert.equal(v.condicoes[0][0].jogoId, 'Y-B');
  assert.deepEqual([...v.condicoes[0][0].permitidos].sort(), ['empate', 'fora']);
});

test('cenarios: X empatando só escapa se Y perder (41 a 41, X no saldo); perdendo cai sempre', () => {
  const jogos = [jogo('X', 'A', 0, 0), jogo('Y', 'B', 0, 0)];
  const r = C.cenarios(base, jogos, 38, 1, 'X');
  const e = r.porResultado.find((x) => x.resultado === 'empate');
  assert.equal(e.status, 'depende');
  assert.deepEqual([...e.condicoes[0][0].permitidos], ['fora']);
  assert.equal(r.porResultado.find((x) => x.resultado === 'derrota').status, 'nunca');
});

test('cenarios: Y vencendo escapa sempre', () => {
  const jogos = [jogo('X', 'A', 0, 0), jogo('Y', 'B', 0, 0)];
  const r = C.cenarios(base, jogos, 38, 1, 'Y');
  assert.equal(r.porResultado.find((x) => x.resultado === 'vitoria').status, 'sempre');
});

test('cenarios: jogo do time encerrado tem só o resultado que aconteceu', () => {
  const jogos = [jogo('X', 'A', 1, 0, 'post'), jogo('Y', 'B', 0, 0)];
  const r = C.cenarios(base, jogos, 38, 1, 'X');
  assert.deepEqual(r.porResultado.map((x) => x.resultado), ['vitoria']);
});

test('cenarios: time da casa ou de fora usa o resultado do ponto de vista dele', () => {
  const jogos = [jogo('A', 'X', 0, 0), jogo('B', 'Y', 0, 0)];
  const r = C.cenarios(base, jogos, 38, 1, 'X');
  const v = r.porResultado.find((x) => x.resultado === 'vitoria');
  assert.equal(v.status, 'depende');
  assert.deepEqual([...v.condicoes[0][0].permitidos].sort(), ['casa', 'empate']); // B não perde para Y
});
