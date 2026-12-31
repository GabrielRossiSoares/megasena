const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const LotteryMath = require("../public/lottery");
const { calcStats } = require("../stats");
const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
const drawn = [1, 2, 3, 4, 5, 6];

function basicStats(results) {
  const freq = new Array(60).fill(0), lastSeen = new Array(60).fill(results.length);
  results.forEach((r, i) => r.dezenas.forEach((n) => {
    freq[n - 1]++;
    lastSeen[n - 1] = Math.min(lastSeen[n - 1], i);
  }));
  return { freq, lastSeen, maxFreq: Math.max(...freq), minFreq: Math.min(...freq) };
}

test("sugestões empatadas são distintas, determinísticas e mantêm limites do perfil", () => {
  const results = [{ concurso: 1, dezenas: drawn }];
  const stats = { freq: new Array(60).fill(1), lastSeen: new Array(60).fill(0) };
  const suggestions = LotteryMath.generateSuggestions(stats, results);
  assert.equal(suggestions.length, 3);
  assert.equal(new Set(suggestions.map((s) => s.nums.join(","))).size, 3);
  assert.deepEqual(LotteryMath.generateSuggestions(stats, results), suggestions);
  assert.deepEqual(new Set(suggestions.map((s) => s.id)), new Set(["balanced", "hot", "cold"]));
  for (const s of suggestions) {
    assert.ok(LotteryMath.isValidGame(s.nums));
    const evens = s.nums.filter((n) => n % 2 === 0).length;
    assert.ok(evens >= 2 && evens <= 4);
    for (let d = 0; d < 6; d++) assert.ok(s.nums.filter((n) => Math.floor((n - 1) / 10) === d).length <= 2);
    assert.equal(s.score, LotteryMath.gameProfile(s.nums, stats, results.length).total);
  }
});

test("scores ficam entre 0 e 100 em bases pequenas, vazias e com sentinela antiga", () => {
  assert.deepEqual(LotteryMath.generateSuggestions({}, []), []);
  for (const freq of [new Array(60).fill(0), [1, 1, 1, 1, 1, 1, ...new Array(54).fill(0)]]) {
    const stats = { freq, lastSeen: new Array(60).fill(999) };
    const suggestions = LotteryMath.generateSuggestions(stats, [{ dezenas: drawn }]);
    for (const s of suggestions) {
      const profile = LotteryMath.gameProfile(s.nums, stats, 1);
      for (const field of ["total", "fS", "lS"]) assert.ok(Number.isFinite(profile[field]) && profile[field] >= 0 && profile[field] <= 100);
    }
  }
});

test("300 janelas reais geram três jogos válidos e distintos sem modificar o histórico", () => {
  const results = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data.json"), "utf8")).results;
  const before = JSON.stringify(results);
  for (let i = 0; i < Math.min(300, results.length); i++) {
    const window = results.slice(i), stats = basicStats(window);
    const suggestions = LotteryMath.generateSuggestions(stats, window);
    assert.equal(new Set(suggestions.map((s) => s.nums.join(","))).size, 3, `Após #${window[0].concurso}`);
    for (const s of suggestions) {
      assert.ok(LotteryMath.isValidGame(s.nums));
      assert.ok(s.score >= 0 && s.score <= 100);
    }
  }
  assert.equal(JSON.stringify(results), before);
});

test("histórico usa a estratégia real, recalcula acertos e divide por amostras válidas", () => {
  const rows = [{ resultado: drawn, acertos: [6, 6, 6], sugestoes: [
    { strat: "Focada nos mais atrasados (frios)", nums: [1, 2, 3, 40, 50, 60] },
    { strat: "Balanceada (frequência + atraso)", nums: [1, 20, 30, 40, 50, 60] },
    { strat: "Focada nos mais sorteados (quentes)", nums: [1, 2, 30, 40, 50, 60] },
  ] }, { resultado: drawn, sugestoes: [
    { id: "hot", strat: "Nome novo", nums: [20, 21, 22, 23, 24, 25] },
    { id: "balanced", nums: [1, 1, 1, 1, 1, 1] },
    { strat: "Estratégia desconhecida", nums: drawn },
  ] }, { resultado: null, sugestoes: [] }];
  const summary = LotteryMath.summarizeSuggestionHistory(rows);
  assert.equal(summary.rounds, 2);
  assert.equal(summary.bestHits, 3);
  assert.deepEqual(summary.strategies.map((s) => [s.id, s.samples, s.average]), [
    ["balanced", 1, 1], ["hot", 2, 1], ["cold", 1, 3],
  ]);
  assert.equal(LotteryMath.summarizeSuggestionHistory([]).strategies[0].average, null);
});

test("interface rejeita seis números iguais e valores fracionários antes de analisar", () => {
  for (const values of [[5, 5, 5, 5, 5, 5], [1.5, 2, 3, 4, 5, 6]]) {
    const messages = [];
    const context = vm.createContext({
      LotteryMath, CUR: { stats: {}, results: [{ dezenas: drawn }] }, MJG: [values],
      document: { getElementById: (id) => {
        assert.match(id, /^mji0[0-5]$/, "Não deve renderizar análise inválida");
        return { value: String(values[Number(id.at(-1))]) };
      } },
      saveMJToStorage() {}, showToast: (s) => messages.push(s),
    });
    const start = html.indexOf("      function analyzeMJ()");
    vm.runInContext(html.slice(start, html.indexOf("      // ═══════ MINHAS APOSTAS", start)), context);
    context.analyzeMJ();
    assert.equal(messages.length, 1);
    assert.match(messages[0], /distintas/);
  }
});

test("análise e sugestões mostram o mesmo score para o mesmo jogo", () => {
  const results = [{ concurso: 1, dezenas: drawn }], stats = calcStats(results);
  const suggestion = LotteryMath.generateSuggestions(stats, results)[0];
  const nodes = {}, messages = [];
  const context = vm.createContext({
    LotteryMath, CUR: { stats, results }, MJG: [suggestion.nums], cMJComp: null,
    document: { getElementById: (id) => nodes[id] ||= {
      value: /^mji0[0-5]$/.test(id) ? String(suggestion.nums[Number(id.at(-1))]) : "", style: {}, innerHTML: "",
    } },
    saveMJToStorage() {}, showToast: (s) => messages.push(s),
    BC: ["a", "b", "c", "d", "e", "f"], DC: ["a", "b", "c", "d", "e", "f"],
    fmt: (n) => String(n).padStart(2, "0"), Chart: function () { this.destroy = () => {}; },
  });
  const start = html.indexOf("      function analyzeMJ()");
  vm.runInContext(html.slice(start, html.indexOf("      // ═══════ MINHAS APOSTAS", start)), context);
  context.analyzeMJ();
  assert.match(nodes.mjRecBody.innerHTML, new RegExp(`${suggestion.score}/100`));
  assert.match(messages[0], /analisado/);
});

test("mais atrasado na interface usa o maior atraso atual", () => {
  const start = html.indexOf("      function renderDeep(");
  const end = html.indexOf('        // Soma dist', start);
  const nodes = {};
  const stats = { freq: new Array(60).fill(1), lastSeen: new Array(60).fill(0) };
  stats.lastSeen[25] = 52;
  const context = vm.createContext({ fmt: (n) => String(n).padStart(2, "0"), document: { getElementById: (id) => nodes[id] ||= {} } });
  vm.runInContext(html.slice(start, end) + "\n      }", context);
  context.renderDeep(stats, [{ dezenas: [28, 30, 33, 43, 51, 57] }]);
  assert.equal(nodes.apLate.textContent, "26");
  assert.equal(nodes.apLateC.textContent, "Há 52 sorteios sem sair");
});

test("interface do histórico mantém médias corretas quando a ordem antiga é Frios/Quentes", async () => {
  const nodes = { sugHistList: { innerHTML: "" }, sugHistStats: { innerHTML: "" } };
  const row = { resultado: drawn, acertos: [6, 6, 6], sugestoes: [
    { strat: "Balanceada (frequência + atraso)", nums: [1, 20, 30, 40, 50, 60] },
    { strat: "Focada nos mais atrasados (frios)", nums: [1, 2, 3, 40, 50, 60] },
    { strat: "Focada nos mais sorteados (quentes)", nums: [1, 2, 30, 40, 50, 60] },
  ] };
  const query = { select() { return this; }, eq() { return this; }, not() { return this; }, order() { return this; },
    limit: async () => ({ data: [row], error: null }) };
  const context = vm.createContext({ LotteryMath, currentUser: { id: "fixture" },
    document: { getElementById: (id) => nodes[id] }, sb: { from: () => query },
    BC: ["a", "b", "c", "d", "e", "f"], fmt: (n) => String(n).padStart(2, "0"),
  });
  const start = html.indexOf("      async function renderSugHistory()");
  vm.runInContext(html.slice(start, html.indexOf("      // ── HEATMAP", start)), context);
  await context.renderSugHistory();
  const text = nodes.sugHistStats.innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  assert.match(text, /2\.0 Média Quentes/);
  assert.match(text, /3\.0 Média Frios/);
  assert.doesNotMatch(nodes.sugHistList.innerHTML, /6 acertos/);
  query.limit = async () => ({ data: [], error: null });
  await context.renderSugHistory();
  assert.equal(nodes.sugHistStats.innerHTML, "");
});
