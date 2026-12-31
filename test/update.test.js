const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { fetchConcurso, synchronize, runUpdate } = require("../update");
const draw = (concurso) => ({ concurso, dezenas: [1, 2, 3, 4, 5, 6] });
const wait = async () => {};

test("recupera concursos novos e lacunas internas na ordem correta", async () => {
  const calls = [];
  const result = await synchronize([draw(3), draw(1)], {
    get: async (n) => { calls.push(n); return draw(n || 4); }, wait,
  });
  assert.deepEqual(calls, [null, 2]);
  assert.deepEqual(result.results.map((r) => r.concurso), [4, 3, 2, 1]);
  assert.equal(result.latestConcurso, 4);
  assert.ok(result.lastCheckedAt);
});

test("falha intermediária preserva integralmente o arquivo anterior", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "megasena-update-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "data.json");
  const original = JSON.stringify({ results: [draw(1)], generatedAt: "2026-01-01T00:00:00Z" });
  fs.writeFileSync(file, original);
  await assert.rejects(runUpdate({ file, wait, get: async (n) => {
    if (n === 3) throw new Error("HTTP 503");
    return draw(n || 4);
  } }), /503/);
  assert.equal(fs.readFileSync(file, "utf8"), original);
  assert.equal(fs.existsSync(`${file}.tmp`), false);
});

test("confirmação sem novos resultados renova conferência sem mudar geração", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "megasena-update-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "data.json");
  fs.writeFileSync(file, JSON.stringify({ generatedAt: "2026-01-01T00:00:00Z", results: [draw(1)] }));
  await runUpdate({ file, wait, get: async () => draw(1), now: () => "2026-12-28T14:00:00Z" });
  const saved = JSON.parse(fs.readFileSync(file));
  assert.equal(saved.generatedAt, "2026-01-01T00:00:00Z");
  assert.equal(saved.lastCheckedAt, "2026-12-28T14:00:00Z");
});

test("não confirma resposta anterior à base nem concurso trocado", async () => {
  await assert.rejects(synchronize([draw(3)], { get: async () => draw(2), wait }), /anterior/);
  await assert.rejects(synchronize([draw(1)], { get: async () => draw(3), wait }), /#2/);
});

test("repete HTTP temporário e rejeita resposta inválida com diagnóstico", async () => {
  let calls = 0;
  const messages = [];
  const record = await fetchConcurso(1, { wait, log: (s) => messages.push(s), request: async () => {
    calls++;
    return calls === 1 ? { ok: false, status: 503 } : {
      ok: true, json: async () => ({ numero: 1, listaDezenas: [1, 2, 3, 4, 5, 6] }),
    };
  } });
  assert.equal(record.concurso, 1);
  assert.equal(calls, 2);
  assert.match(messages[0], /HTTP 503/);
  await assert.rejects(fetchConcurso(null, { attempts: 2, wait, log: () => {},
    request: async () => ({ ok: true, json: async () => ({ numero: 1 }) }),
  }), /Resposta inválida/);
});

test("robô termina com código de erro e não grava dados quando a Caixa falha", async () => {
  const entry = { exports: {} };
  const processMock = { env: {}, exitCode: 0 };
  let writes = 0;
  const loader = (name) => {
    if (name === "node-fetch") return async () => { throw new Error("HTTP 503 simulado"); };
    if (name === "./caixa") return { normalize: () => null, saveDataAtomic: () => writes++ };
    if (name === "fs") return { existsSync: () => false };
    return require(name);
  };
  loader.main = entry;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "update.js"), "utf8"), {
    require: loader, module: entry, process: processMock, __dirname,
    console: { log() {}, warn() {}, error() {} },
    setTimeout: (fn) => queueMicrotask(fn),
  });
  await new Promise(setImmediate);
  assert.equal(processMock.exitCode, 1);
  assert.equal(writes, 0);
});

const backup = (concurso = 1) => ({
  loteria: "megasena", concurso, data: "15/12/2026", dezenas: [1, 2, 3, 4, 5, 6],
  premiacoes: [1, 2, 3].map((faixa) => ({ faixa, ganhadores: faixa * 2, valorPremio: 100 / faixa })),
  acumulou: false, localGanhadores: [{ municipio: "TESTE", uf: "SP", ganhadores: 2 }],
  valorArrecadado: 1000, valorAcumuladoProximoConcurso: 500, valorEstimadoProximoConcurso: 2000,
});

test("403 usa fonte alternativa sem repetir bloqueio e preserva rateios e origem", async () => {
  const urls = [];
  const record = await fetchConcurso(1, { wait, log() {}, request: async (url) => {
    urls.push(url);
    return url.includes("caixa.gov.br") ? { ok: false, status: 403 } : { ok: true, json: async () => backup() };
  } });
  assert.equal(urls.length, 2);
  assert.match(urls[1], /herokuapp\.com\/api\/megasena\/1$/);
  assert.equal(record.source, "loterias-api");
  assert.equal(record.premioTotalSena, 200);
  assert.equal(record.quina.ganhadores, 4);
  assert.equal(record.quadra.ganhadores, 6);
  assert.equal(record.arrecadacao, 1000);
  assert.equal(record.cidades[0].municipio, "TESTE");
});

test("fonte alternativa incompleta ou com concurso trocado é recusada", async () => {
  for (const invalid of [{ ...backup(), loteria: "quina" }, { ...backup(), data: "31/02/2026" },
    { ...backup(), premiacoes: [] }, { ...backup(), valorArrecadado: undefined }, backup(2)]) {
    await assert.rejects(fetchConcurso(1, { attempts: 1, wait, log() {}, request: async (url) =>
      url.includes("caixa.gov.br") ? { ok: false, status: 403 } : { ok: true, json: async () => invalid },
    }), /Resposta inválida/);
  }
});

test("fonte alternativa não altera dados oficiais nem aceita divergência ou regressão", async () => {
  const official = { ...draw(1), data: "15/12/2026", premio: 999 };
  const fromBackup = { ...official, source: "loterias-api", premio: 123 };
  const result = await synchronize([official], { get: async () => fromBackup, wait });
  assert.deepEqual(result.results, [official]);
  assert.equal(result.dataSource, "loterias-api");
  await assert.rejects(synchronize([official], { get: async () => ({ ...fromBackup, dezenas: [2, 3, 4, 5, 6, 7] }), wait }), /diverge/);
  await assert.rejects(synchronize([draw(2), official], { get: async () => fromBackup, wait }), /anterior/);
});

test("falha nas duas fontes preserva arquivo; sucesso alternativo grava a origem", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "megasena-fallback-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "data.json");
  const original = JSON.stringify({ results: [], generatedAt: "2026-01-01T00:00:00Z" });
  fs.writeFileSync(file, original);
  const get = (n) => fetchConcurso(n, { attempts: 1, wait, log() {}, request: async () => ({ ok: false, status: 403 }) });
  await assert.rejects(runUpdate({ file, get, wait }), /loterias-api.*403/);
  assert.equal(fs.readFileSync(file, "utf8"), original);
  await runUpdate({ file, wait, get: async () => ({ ...draw(1), source: "loterias-api" }) });
  assert.equal(JSON.parse(fs.readFileSync(file)).dataSource, "loterias-api");
});
