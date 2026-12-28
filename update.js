#!/usr/bin/env node
// Consulta oficial compartilhada pelo robô e pelo servidor local.
const fs = require("fs");
const path = require("path");
const fetch = require("node-fetch");
const { normalize, saveDataAtomic } = require("./caixa");

const API = "https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchConcurso(n, { request = fetch, wait = sleep, attempts = 4, log = console.warn } = {}) {
  const url = n ? `${API}/${n}` : API;
  let reason;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const response = await request(url, {
        timeout: 15000,
        headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = normalize(await response.json());
      if (!result || (n && result.concurso !== n)) {
        throw new Error("Resposta inválida ou concurso diferente do solicitado");
      }
      return result;
    } catch (error) {
      reason = error.code || error.message;
      log(`Consulta ${n || "mais recente"}, tentativa ${attempt + 1}/${attempts}: ${reason}`);
      if (attempt + 1 < attempts) await wait(2000 * 2 ** attempt);
    }
  }
  throw new Error(`Não foi possível consultar a Caixa (${n || "mais recente"}): ${reason}`);
}

async function synchronize(results, { get = fetchConcurso, wait = sleep, now = () => new Date().toISOString() } = {}) {
  const latest = await get(null);
  const map = new Map(results.map((r) => [r.concurso, r]));
  const known = Math.max(0, ...map.keys());
  if (!latest || latest.concurso < known) {
    throw new Error("A Caixa retornou um concurso anterior à base local; confirmação recusada");
  }
  const added = [];
  // Inclui lacunas internas, mesmo quando o último concurso já está salvo.
  for (let n = 1; n <= latest.concurso; n++) {
    if (map.has(n)) continue;
    const record = n === latest.concurso ? latest : await get(n);
    if (!record || record.concurso !== n) throw new Error(`Concurso #${n} não confirmado`);
    map.set(n, record);
    added.push(record);
    if (n < latest.concurso) await wait(400);
  }
  // Atualiza também premiações e a data oficial do próximo concurso.
  map.set(latest.concurso, latest);
  return {
    results: [...map.values()].sort((a, b) => b.concurso - a.concurso),
    added,
    lastCheckedAt: now(),
    latestConcurso: latest.concurso,
  };
}

async function runUpdate({ file = path.join(__dirname, "data.json"), ...options } = {}) {
  const raw = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const previous = Array.isArray(raw) ? raw : raw.results || [];
  const result = await synchronize(previous, options);
  const changed = JSON.stringify(previous) !== JSON.stringify(result.results);
  saveDataAtomic(file, result.results, {
    ...(changed || !raw.generatedAt ? {} : { generatedAt: raw.generatedAt }),
    lastCheckedAt: result.lastCheckedAt,
    latestConcurso: result.latestConcurso,
  });
  console.log(`Caixa confirmada: #${result.latestConcurso}; ${result.added.length} concursos recuperados; ${result.results.length} no total.`);
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\nadded=${result.added.length}\nlast=${result.latestConcurso}\n`);
  }
  return result;
}

if (require.main === module) {
  runUpdate().catch((error) => {
    console.error(`Falha na atualização: ${error.message}. Base anterior preservada.`);
    process.exitCode = 1;
  });
}

module.exports = { fetchConcurso, synchronize, runUpdate };
