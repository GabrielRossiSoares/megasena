(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.DataStatus = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const MAX_AGE = 26 * 60 * 60 * 1000;
  function assess(data, now = Date.now()) {
    if (data?.updateError) return { ok: false, text: "Falha na atualização" };
    const local = Number(data?.lastConcurso);
    const official = Number(data?.latestConcurso);
    if (official > local) return { ok: false, text: "Dados desatualizados" };
    const checked = Date.parse(data?.lastCheckedAt);
    if (!local || official !== local || !Number.isFinite(checked) || checked > now + 60000) {
      return { ok: false, text: "Verificação pendente" };
    }
    if (now - checked > MAX_AGE) return { ok: false, text: "Verificação antiga" };
    if (data.dataSource === "loterias-api") return { ok: true, warning: true, text: "Conferido em fonte alternativa" };
    if (data.dataSource && data.dataSource !== "caixa") return { ok: false, text: "Origem não reconhecida" };
    return { ok: true, text: "Conferido com a Caixa" };
  }
  return { assess };
});
