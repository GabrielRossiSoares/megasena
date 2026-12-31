#!/usr/bin/env node
// Consulta oficial compartilhada pelo robô e pelo servidor local.
const fs = require("fs");
const path = require("path");
const fetch = require("node-fetch");
const { normalize, saveDataAtomic } = require("./caixa");

const API = "https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena";
const BACKUP_API = "https://loteriascaixa-api.herokuapp.com/api/megasena";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A API alternativa é independente da Caixa. Converte sem perder rateios e
// registra a origem; nunca é apresentada como conferência oficial.
function normalizeBackup(raw) {
  if (raw?.loteria !== "megasena" || !/^\d{2}\/\d{2}\/\d{4}$/.test(raw.data || "") ||
      !Array.isArray(raw.premiacoes) || ![1, 2, 3].every((f) => raw.premiacoes.some((p) =>
        p.faixa === f && Number.isInteger(p.ganhadores) && p.ganhadores >= 0 &&
        typeof p.valorPremio === "number" && Number.isFinite(p.valorPremio) && p.valorPremio >= 0))) return null;
  const [day, month, year] = raw.data.split("/").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day ||
      !["valorArrecadado", "valorAcumuladoProximoConcurso", "valorEstimadoProximoConcurso"].every((key) =>
        typeof raw[key] === "number" && Number.isFinite(raw[key]) && raw[key] >= 0)) return null;
  return normalize({
    ...raw,
    numero: raw.concurso,
    dataApuracao: raw.data,
    acumulado: raw.acumulou,
    listaDezenas: raw.dezenas,
    listaRateioPremio: raw.premiacoes.map((p) => ({ ...p, numeroDeGanhadores: p.ganhadores })),
    listaMunicipioUFGanhadores: raw.localGanhadores,
  });
}

async function fetchSource(n, source, { request, wait, attempts, log }) {
  const url = source === "caixa" ? (n ? `${API}/${n}` : API) : `${BACKUP_API}/${n || "latest"}`;
  let reason;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const response = await request(url, {
        timeout: 15000,
        headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
      });
      if (!response.ok) {
        const error = new Error(`HTTP ${response.status}`);
        error.status = response.status;
        throw error;
      }
      const raw = await response.json();
      const result = source === "caixa" ? normalize(raw) : normalizeBackup(raw);
      if (!result || (n && result.concurso !== n)) {
        throw new Error("Resposta inválida ou concurso diferente do solicitado");
      }
      return { ...result, source };
    } catch (error) {
      reason = error.code || error.message;
      log(`Consulta ${source} ${n || "mais recente"}, tentativa ${attempt + 1}/${attempts}: ${reason}`);
      // 403/404 não são falhas temporárias: repetir a mesma origem não resolve.
      if (error.status === 403 || error.status === 404) break;
      if (attempt + 1 < attempts) await wait(2000 * 2 ** attempt);
    }
  }
  throw new Error(`Não foi possível consultar ${source} (${n || "mais recente"}): ${reason}`);
}

async function fetchConcurso(n, { request = fetch, wait = sleep, attempts = 4, log = console.warn, fallback = true } = {}) {
  const options = { request, wait, attempts, log };
  try {
    return await fetchSource(n, "caixa", options);
  } catch (primaryError) {
    if (!fallback) throw primaryError;
    log(`${primaryError.message}. Consultando fonte alternativa independente.`);
    try {
      return await fetchSource(n, "loterias-api", options);
    } catch (backupError) {
      throw new Error(`${primaryError.message}; ${backupError.message}`);
    }
  }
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
  // Uma fonte alternativa não sobrescreve um concurso já confirmado pela Caixa.
  const existing = results.find((r) => r.concurso === latest.concurso);
  if (latest.source === "loterias-api" && existing &&
      (existing.data !== latest.data || JSON.stringify(existing.dezenas) !== JSON.stringify(latest.dezenas))) {
    throw new Error("Fonte alternativa diverge do concurso salvo; base anterior preservada");
  }
  if (latest.source !== "loterias-api" || !existing || existing.source === "loterias-api") {
    map.set(latest.concurso, latest);
  } else {
    map.set(latest.concurso, existing);
  }
  return {
    results: [...map.values()].sort((a, b) => b.concurso - a.concurso),
    added,
    lastCheckedAt: now(),
    latestConcurso: latest.concurso,
    dataSource: latest.source === "loterias-api" || added.some((r) => r.source === "loterias-api")
      ? "loterias-api" : "caixa",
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
    dataSource: result.dataSource,
  });
  console.log(`Conferido via ${result.dataSource}: #${result.latestConcurso}; ${result.added.length} concursos recuperados; ${result.results.length} no total.`);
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
