const test = require("node:test");
const assert = require("node:assert/strict");
const { calcStats } = require("../stats");

test("calcula estatísticas básicas e uma sugestão válida", () => {
  const results = [
    { concurso: 2, data: "02/01/2026", dezenas: [2, 12, 22, 32, 42, 52], ganhadores: 0 },
    { concurso: 1, data: "01/01/2026", dezenas: [1, 11, 21, 31, 41, 51], ganhadores: 1, premio: 100 },
  ];
  const stats = calcStats(results);

  assert.equal(stats.total, 2);
  assert.equal(stats.firstConcurso, 1);
  assert.equal(stats.freq.length, 60);
  assert.equal(stats.suggestion.length, 6);
  assert.equal(new Set(stats.suggestion).size, 6);
  assert.ok(stats.suggestion.every((number) => number >= 1 && number <= 60));
  const suggestions = require("../public/lottery").generateSuggestions(stats, results);
  assert.deepEqual(stats.suggestion, suggestions.find((s) => s.id === "balanced").nums);
});

test("total e média da sena somam todos os ganhadores e respeitam o total informado", () => {
  const stats = calcStats([
    { concurso: 3, dezenas: [1, 2, 3, 4, 5, 6], ganhadores: 3, premio: 100 },
    { concurso: 2, dezenas: [1, 2, 3, 4, 5, 6], ganhadores: 2, premio: 100, premioTotalSena: 250 },
    { concurso: 1, dezenas: [1, 2, 3, 4, 5, 6], ganhadores: 0, premio: 999 },
  ]);
  assert.equal(stats.totalSenaPaid, 550);
  assert.equal(stats.totalPrizes, 550);
  assert.equal(stats.avgSenaPrize, 275);
  assert.equal(stats.totalSenaGanhadores, 5);
  assert.equal(stats.luckyNumbers.find((n) => n.n === 1).value, 550);
});

test("atrasos contam apenas concursos sem sair, inclusive ausências iniciais e finais", () => {
  const stats = calcStats([
    { concurso: 4, dezenas: [1, 2, 3, 4, 5, 6] },
    { concurso: 3, dezenas: [1, 2, 3, 4, 5, 7] },
    { concurso: 2, dezenas: [1, 2, 3, 4, 5, 7] },
    { concurso: 1, dezenas: [1, 2, 3, 4, 5, 6] },
  ]);
  assert.equal(stats.maxDelay[0], 0);
  assert.equal(stats.maxDelay[5], 2);
  assert.equal(stats.lastSeen[5], 0);
  assert.equal(stats.lastSeen[6], 1);
  assert.equal(stats.lastSeen[59], 4);
  assert.equal(stats.maxDelay[59], 4);
  assert.ok(stats.late10.every((n) => stats.lastSeen[n - 1] === 4));
});

test("última ocorrência não é limitada pela antiga sentinela 999", () => {
  const results = Array.from({ length: 1001 }, (_, i) => ({ concurso: 1001 - i, dezenas: [1, 2, 3, 4, 5, i === 1000 ? 60 : 6] }));
  const stats = calcStats(results);
  assert.equal(stats.lastSeen[59], 1000);
  assert.equal(stats.freq[59], 1);
});
