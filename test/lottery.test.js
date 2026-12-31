const test = require("node:test");
const assert = require("node:assert/strict");
const LotteryMath = require("../public/lottery");

test("calcula combinações de um fechamento completo", () => {
  assert.equal(LotteryMath.combinationCount(6, 6), 1);
  assert.equal(LotteryMath.combinationCount(7, 6), 7);
  assert.equal(LotteryMath.combinationCount(15, 6), 5005);
  assert.equal(LotteryMath.combinationCount(60, 6), 50063860);
});

test("validação exige seis inteiros únicos e não infla acertos de entradas inválidas", () => {
  assert.equal(LotteryMath.isValidGame([1, 2, 3, 4, 5, 60]), true);
  for (const nums of [[5, 5, 5, 5, 5, 5], [1.5, 2, 3, 4, 5, 6], [0, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5, 61]]) {
    assert.equal(LotteryMath.isValidGame(nums), false);
    assert.equal(LotteryMath.countHits(nums, [1, 2, 3, 4, 5, 6]), null);
    assert.throws(() => LotteryMath.gameProfile(nums, {}, 1), /distintas/);
  }
  assert.equal(LotteryMath.countHits([1, 2, 3, 10, 20, 30], [1, 2, 3, 4, 5, 6]), 3);
});

test("probabilidades de cobertura usam pelo menos N acertos nos dois lados", () => {
  const total = 50063860;
  const simple = LotteryMath.coverageProbabilities(6);
  assert.equal(simple.sena, 1 / total);
  assert.equal(simple.quina, (6 * 54 + 1) / total);
  assert.ok(Math.abs(simple.quadra - (15 * 1431 + 6 * 54 + 1) / total) < 1e-15);
  assert.deepEqual(LotteryMath.coverageProbabilities(60), { quadra: 1, quina: 1, sena: 1 });
  for (let k = 7; k <= 15; k++) {
    const p = LotteryMath.coverageProbabilities(k);
    assert.equal(p.sena, LotteryMath.combinationCount(k, 6) / total);
    assert.ok(p.quadra >= p.quina && p.quina >= p.sena);
    assert.ok(p.quadra >= simple.quadra && p.quina >= simple.quina);
  }
});

test("calcula investimento, prêmios e resultado líquido", () => {
  const draw = {
    premio: 5000000,
    quina: { premio: 50000 },
    quadra: { premio: 1000 },
  };
  const bets = [{ hits: 4 }, { hits: 5 }, { hits: 2 }];
  const summary = LotteryMath.calculateBetSummary(bets, (bet) => ({
    acertos: bet.hits,
    draw,
  }));

  assert.equal(LotteryMath.SIMPLE_BET_PRICE, 6);
  assert.equal(summary.totalSpent, 18);
  assert.equal(summary.totalWon, 51000);
  assert.equal(summary.net, 50982);
  assert.equal(summary.bestHits, 5);
  assert.equal(summary.wins, 2);
});
