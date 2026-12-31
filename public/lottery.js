(function expose(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.LotteryMath = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function createApi() {
  const SIMPLE_BET_PRICE = 6;
  const STRATEGIES = [
    { id: "balanced", label: "Balanceada", strat: "Balanceada (frequência + atraso)", color: "#10b981", frequencyWeight: 0.5 },
    { id: "hot", label: "Quentes", strat: "Focada nos mais sorteados (quentes)", color: "#f97316", frequencyWeight: 0.8 },
    { id: "cold", label: "Frios", strat: "Focada nos mais atrasados (frios)", color: "#3b82f6", frequencyWeight: 0.1 },
  ];
  const clamp = (value) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const nonnegative = (value) => Number.isFinite(value) && value > 0 ? value : 0;

  function isValidGame(nums) {
    return Array.isArray(nums) && nums.length === 6 && new Set(nums).size === 6 &&
      nums.every((n) => Number.isInteger(n) && n >= 1 && n <= 60);
  }

  function countHits(nums, drawn) {
    if (!isValidGame(nums) || !isValidGame(drawn)) return null;
    const set = new Set(drawn);
    return nums.filter((n) => set.has(n)).length;
  }

  function relativeMetrics(stats, total) {
    const freq = Array.from({ length: 60 }, (_, i) => nonnegative(stats.freq?.[i]));
    const delay = Array.from({ length: 60 }, (_, i) => Math.min(total, nonnegative(stats.lastSeen?.[i])));
    const maxFreq = Math.max(1, ...freq), maxDelay = Math.max(1, ...delay);
    return { frequency: (n) => clamp(freq[n - 1] / maxFreq), delay: (n) => clamp(delay[n - 1] / maxDelay) };
  }

  // Índice descritivo de perfil, sem interpretação como chance de acerto.
  // Mantém os seis critérios anteriores e renormaliza os pesos (soma 0,90).
  // Repetir uma combinação histórica não muda sua probabilidade no próximo sorteio.
  function gameProfile(nums, stats, total) {
    if (!isValidGame(nums)) throw new RangeError("Informe seis dezenas inteiras, distintas, de 1 a 60.");
    const s = [...nums].sort((a, b) => a - b);
    const sum = s.reduce((a, b) => a + b, 0);
    const ev = s.filter((n) => n % 2 === 0).length;
    const lw = s.filter((n) => n <= 30).length;
    const sp = new Set(s.map((n) => Math.floor((n - 1) / 10))).size;
    const metrics = relativeMetrics(stats, total);
    const fS = s.reduce((a, n) => a + metrics.frequency(n), 0) / 6 * 100;
    const lS = s.reduce((a, n) => a + metrics.delay(n), 0) / 6 * 100;
    let mxC = 1, run = 1;
    for (let i = 1; i < s.length; i++) {
      run = s[i] === s[i - 1] + 1 ? run + 1 : 1;
      mxC = Math.max(mxC, run);
    }
    const sumSc = sum >= 150 && sum <= 210 ? 100 : sum >= 130 && sum <= 230 ? 70 : 30;
    const evSc = ev >= 2 && ev <= 4 ? 100 : 50;
    const spSc = Math.min(1, sp / 4) * 100;
    const seqSc = mxC <= 2 ? 100 : mxC === 3 ? 75 : mxC === 4 ? 50 : 25;
    const score = (sumSc * .20 + evSc * .15 + spSc * .15 + fS * .15 + lS * .15 + seqSc * .10) / .90;
    return { s, sum, ev, lw, sp, fS: Math.round(fS), lS: Math.round(lS), sumSc, evSc, spSc, seqSc, mxC,
      total: Math.round(clamp(score / 100) * 100) };
  }

  function fitsProfile(nums) {
    if (!isValidGame(nums)) return false;
    const decades = new Array(6).fill(0);
    nums.forEach((n) => decades[Math.floor((n - 1) / 10)]++);
    const evens = nums.filter((n) => n % 2 === 0).length;
    return evens >= 2 && evens <= 4 && decades.every((n) => n <= 2);
  }

  function generateSuggestions(stats, results) {
    if (!results.length) return [];
    const metrics = relativeMetrics(stats, results.length);
    const used = new Set();
    const key = (nums) => [...nums].sort((a, b) => a - b).join(",");
    return STRATEGIES.map((strategy) => {
      const weight = (n) => metrics.frequency(n) * strategy.frequencyWeight + metrics.delay(n) * (1 - strategy.frequencyWeight);
      const ranked = Array.from({ length: 60 }, (_, i) => i + 1).sort((a, b) => weight(b) - weight(a) || a - b);
      const pick = [], decades = new Array(6).fill(0);
      let evens = 0;
      for (const n of ranked) {
        if (pick.length === 6) break;
        const d = Math.floor((n - 1) / 10), even = n % 2 === 0;
        if (decades[d] >= 2 || (even && evens >= 4) || (!even && pick.length - evens >= 4)) continue;
        pick.push(n);
        decades[d]++;
        if (even) evens++;
      }
      // Em empate entre estratégias, muda uma dezena com a menor perda de
      // prioridade possível. As restrições e o caráter determinístico permanecem.
      if (used.has(key(pick))) {
        const alternatives = [];
        for (let i = 0; i < pick.length; i++) for (const n of ranked) {
          if (pick.includes(n)) continue;
          const candidate = pick.map((v, j) => j === i ? n : v).sort((a, b) => a - b);
          if (fitsProfile(candidate) && !used.has(key(candidate))) {
            alternatives.push({ nums: candidate, loss: weight(pick[i]) - weight(n) });
          }
        }
        alternatives.sort((a, b) => a.loss - b.loss || a.nums.reduce((order, n, i) => order || n - b.nums[i], 0));
        if (!alternatives.length) throw new Error("Não foi possível gerar três sugestões distintas.");
        pick.splice(0, pick.length, ...alternatives[0].nums);
      }
      pick.sort((a, b) => a - b);
      used.add(key(pick));
      return { id: strategy.id, nums: pick, score: gameProfile(pick, stats, results.length).total,
        strat: strategy.strat, color: strategy.color };
    }).sort((a, b) => b.score - a.score || STRATEGIES.findIndex((s) => s.id === a.id) - STRATEGIES.findIndex((s) => s.id === b.id));
  }

  function strategyId(suggestion) {
    if (STRATEGIES.some((s) => s.id === suggestion?.id)) return suggestion.id;
    const label = String(suggestion?.strat || "").toLowerCase();
    if (label.startsWith("balanceada")) return "balanced";
    if (/\bquentes\b/.test(label)) return "hot";
    if (/\bfrios\b/.test(label)) return "cold";
    return null;
  }

  function summarizeSuggestionHistory(rows) {
    const strategies = STRATEGIES.map(({ id, label }) => ({ id, label, samples: 0, totalHits: 0, average: null }));
    let rounds = 0, bestHits = 0;
    for (const row of rows) {
      if (!isValidGame(row.resultado) || !Array.isArray(row.sugestoes)) continue;
      const seen = new Set();
      for (const suggestion of row.sugestoes) {
        const id = strategyId(suggestion), hits = countHits(suggestion?.nums, row.resultado);
        if (!id || hits == null || seen.has(id)) continue;
        const item = strategies.find((s) => s.id === id);
        item.samples++;
        item.totalHits += hits;
        bestHits = Math.max(bestHits, hits);
        seen.add(id);
      }
      if (seen.size) rounds++;
    }
    strategies.forEach((s) => { if (s.samples) s.average = s.totalHits / s.samples; });
    return { rounds, bestHits, strategies };
  }

  function totalSenaForDraw(draw) {
    if (!(draw?.ganhadores > 0)) return 0;
    return nonnegative(draw.premioTotalSena) || nonnegative(draw.premio) * nonnegative(draw.ganhadores);
  }

  function coverageProbabilities(k) {
    if (!Number.isInteger(k) || k < 6 || k > 60) throw new RangeError("Quantidade de dezenas inválida.");
    const total = combinationCount(60, 6);
    const hyper = (hits) => combinationCount(k, hits) * combinationCount(60 - k, 6 - hits) / total;
    return { quadra: hyper(4) + hyper(5) + hyper(6), quina: hyper(5) + hyper(6), sena: hyper(6) };
  }

  function combinationCount(n, k) {
    if (!Number.isInteger(n) || !Number.isInteger(k) || k < 0 || k > n) return 0;
    let result = 1;
    for (let i = 0; i < k; i++) result = (result * (n - i)) / (i + 1);
    return Math.round(result);
  }

  function prizeForHits(draw, hits) {
    if (!draw) return 0;
    if (hits === 6) return Number(draw.premio) || 0;
    if (hits === 5) return Number(draw.quina?.premio) || 0;
    if (hits === 4) return Number(draw.quadra?.premio) || 0;
    return 0;
  }

  function calculateBetSummary(bets, resultForBet) {
    let bestHits = 0;
    let totalWon = 0;
    let wins = 0;

    const results = bets.map((bet) => {
      const result = resultForBet(bet);
      bestHits = Math.max(bestHits, result.acertos || 0);
      const prize = prizeForHits(result.draw, result.acertos);
      if (prize > 0) wins++;
      totalWon += prize;
      return { bet, res: result, prize };
    });

    const totalSpent = bets.length * SIMPLE_BET_PRICE;
    return {
      results,
      bestHits,
      wins,
      totalSpent,
      totalWon,
      net: totalWon - totalSpent,
    };
  }

  return {
    SIMPLE_BET_PRICE,
    combinationCount,
    prizeForHits,
    calculateBetSummary,
    isValidGame,
    countHits,
    gameProfile,
    generateSuggestions,
    summarizeSuggestionHistory,
    totalSenaForDraw,
    coverageProbabilities,
  };
});
