const test = require("node:test");
const assert = require("node:assert/strict");
const { assess } = require("../public/data-status");
const now = Date.parse("2026-12-28T14:00:00Z");
const fresh = { lastConcurso: 3099, latestConcurso: 3099, lastCheckedAt: "2026-12-28T13:00:00Z" };

test("status só confirma base conferida recentemente com a Caixa", () => {
  assert.equal(assess(fresh, now).ok, true);
  assert.equal(assess({ lastConcurso: 3091, generatedAt: new Date(now).toISOString() }, now).text, "Verificação pendente");
  assert.equal(assess({ ...fresh, lastConcurso: 3091 }, now).text, "Dados desatualizados");
  assert.equal(assess({ ...fresh, lastCheckedAt: "2026-11-27T00:00:00Z" }, now).text, "Verificação antiga");
  assert.equal(assess({ ...fresh, updateError: "HTTP 503" }, now).text, "Falha na atualização");
  assert.equal(assess({ ...fresh, lastCheckedAt: "2027-01-01T00:00:00Z" }, now).ok, false);
  assert.equal(assess({ ...fresh, lastCheckedAt: "inválida" }, now).ok, false);
});
