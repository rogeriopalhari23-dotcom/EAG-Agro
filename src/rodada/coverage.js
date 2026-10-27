// Cobertura da rodada por segmento comprador, a partir dos ESTABELECIMENTOS CONSOLIDADOS da última execução e das
// decisões vigentes — nunca pela simples contagem de candidatas. Função pura e igual para qualquer commodity, país e
// segmento da configuração. Separa quatro coisas que não se misturam:
//  - cobertura da pesquisa (o segmento já tem candidatas suficientes para conferir?);
//  - pertinência da empresa (cada estabelecimento: por que conta ou por que não conta);
//  - comprovação de compra da commodity (qualificação: aparece à parte e nunca é exigida para cobrir);
//  - autorização para contato (não é avaliada aqui; continua com T11, ficha, aprovação, sanções e supressões).
// Uma identidade consolidada conta uma vez (fontes repetidas já foram juntadas na execução); unidades da mesma empresa
// (mesma raiz cadastral) ficam separadas, mas a cobertura conta EMPRESAS. Nome parecido ou domínio igual não juntam nada.
import { publicSiteUrl } from "../public-site-url.js";
import { classifyResult } from "../adapters/brave.js";
import { SOURCE_CATALOG } from "./sources/catalog.js";

// Domínios das próprias fontes de dados (mapa, registros, listas): página deles nunca é site da empresa.
const hostOfUrl = (u) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return null; } };
const DATA_HOSTS = new Set(["openstreetmap.org", "osm.org", "cnpj.ws", "receita.fazenda.gov.br", ...Object.values(SOURCE_CATALOG).map((s) => hostOfUrl(s.url)).filter(Boolean)]);
const isDataHost = (h) => [...DATA_HOSTS].some((d) => h === d || h.endsWith(`.${d}`));

// Motivos de não contar, em ordem de verificação (o primeiro que se aplica é o motivo mostrado).
export const BUCKETS = {
  rejected: "descartada na decisão da rodada",
  outside: "fora da área da rodada",
  other_role: "papel sem fundamento para este segmento (consumidor sem uso da commodity, ou trader/revenda sem evidência de comércio)",
  conflict: "conflito em revisão (restrição, situação cadastral ou dados divergentes)",
  pending_validation: "validação cadastral pendente (sem identificador, consulta adiada ou com falha): reexecutar ou conciliar",
  validation_inconclusive: "validação cadastral inconclusiva (identificador não encontrado ou sem fonte cadastral para o país)",
  no_activity_source: "atividade sem fonte (nenhuma evidência de atividade com endereço de origem)",
  no_site: "sem site válido para conferência",
};
const ACTIVITY_KINDS = new Set(["activity_code", "operation", "commodity_use"]);
const CONFLICT = /restrição conflita|situação cadastral não ativa|dados divergentes/;
const srcRef = (s) => `${s.id}|${s.ref ?? s.url ?? ""}`;

// Site da própria empresa: o indicado pela fonte (mapa, site lido) ou a página própria registrada na pesquisa assistida.
// Página de diretório, mapa ou registro não é site da empresa.
export function companySite(input) {
  const candidates = [input?.hints?.website, ...(input?.sources ?? []).filter((s) => s.mode === "assisted" || s.id === "company-site").map((s) => s.url ?? s.ref)];
  for (const raw of candidates) {
    if (!raw) continue;
    try {
      const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
      const host = u.hostname.replace(/^www\./, "").toLowerCase();
      // Mapa, registro, diretório, rede social, notícia ou referência não são o site da empresa.
      if (isDataHost(host) || classifyResult({ host, url: u.href }) !== "company_site") continue;
      return publicSiteUrl(`https://${u.hostname}/`).href;
    } catch { /* endereço inválido, local ou privado: não serve para conferência */ }
  }
  return null;
}

// Papel do segmento: "trader" (importadores, traders, atacadistas, distribuidores, revenda) ou "consumer" (uso final ou
// processamento). Na configuração da rodada, segment.role = "trader" | "distributor" | "importer" | "reseller"; sem
// papel declarado, o segmento é de consumo. Cada vínculo exige fundamento próprio: no segmento de consumo, o uso da
// commodity (indício ou prova); no de comércio, a evidência de comércio ou revenda. Uma empresa com os dois fundamentos
// conta nos dois segmentos — uma vez em cada.
const TRADER_ROLES = new Set(["trader", "distributor", "importer", "reseller", "wholesaler"]);
export const segmentRole = (g) => (TRADER_ROLES.has(String(g?.role ?? "").toLowerCase()) ? "trader" : "consumer");
const has = (x) => x && x.status && x.status !== "none";
export function roleFits(role, result) {
  const a = result.assessment ?? {};
  if (role === "trader") return has(a.trade) || has(a.resale) || has(a.import) || ["trader", "reseller", "possible_reseller"].includes(a.role);
  // Consumo: trader ou revenda sem uso da commodity não conta; com uso sustentado, o vínculo de consumo vale.
  return !(result.status === "separated" && !has(a.commodityUse));
}

// Classifica um estabelecimento consolidado para um segmento: "pertinent" ou o motivo de não contar.
export function classifyForCoverage({ result, input, decision, role = "consumer" }) {
  if (decision === "reject") return "rejected";
  if (result.status === "outside") return "outside";
  if (!roleFits(role, result)) return "other_role";
  if (result.status === "exception" && (result.reasons ?? []).some((r) => CONFLICT.test(r))) return "conflict";
  const lookup = result.lookup?.status;
  if (result.provisional || lookup === "deferred" || lookup === "failed") return "pending_validation";
  if (lookup === "not_found" || lookup === "unavailable") return "validation_inconclusive";
  if (!(input?.evidence ?? []).some((e) => ACTIVITY_KINDS.has(e.kind) && e.url)) return "no_activity_source";
  if (!companySite(input)) return "no_site";
  return "pertinent";
}

// candidates: linhas de round_candidates ({ created_at, payload }); establishments: linhas de round_establishments
// ({ est_key, state: { input }, result }); decisions: Map est_key → decisão vigente; lastRunAt: última execução.
// segments: chaves ou { key, role } (role: "consumer" | "trader").
export function roundCoverage({ segments, candidates, establishments, decisions = new Map(), lastRunAt = null, min }) {
  const segList = segments.map((g) => (typeof g === "string" ? { key: g, role: "consumer" } : g));
  // Segmentos de cada estabelecimento = os das candidatas brutas que entraram nele (pelas fontes) + o do resultado.
  const segOfRef = new Map();
  for (const c of candidates) for (const s of c.payload.sources ?? []) if (c.payload.hints?.segment) (segOfRef.get(srcRef(s)) ?? segOfRef.set(srcRef(s), new Set()).get(srcRef(s))).add(c.payload.hints.segment);
  const seen = new Set();
  const ests = establishments.map((e) => {
    const segs = new Set([e.result.segment].filter(Boolean));
    for (const s of e.state?.input?.sources ?? []) { seen.add(srcRef(s)); for (const g of segOfRef.get(srcRef(s)) ?? []) segs.add(g); }
    return { ...e, segs };
  });
  // Candidatas que entraram depois da última execução (ou rodada nunca executada) ainda não foram consolidadas.
  const waiting = candidates.filter((c) => (!lastRunAt || c.created_at > lastRunAt) && !(c.payload.sources ?? []).some((s) => seen.has(srcRef(s))));
  const out = {};
  for (const { key, role } of segList) {
    // O veredito é por segmento: o papel exigido muda o que conta. Dentro do segmento, cada estabelecimento uma vez.
    const mine = ests.filter((e) => e.segs.has(key)).map((e) => ({ ...e, verdict: classifyForCoverage({ result: e.result, input: e.state?.input, decision: decisions.get(e.est_key), role }) }));
    const counts = Object.fromEntries(Object.keys(BUCKETS).map((b) => [b, mine.filter((e) => e.verdict === b).length]));
    const pertinent = mine.filter((e) => e.verdict === "pertinent");
    const companies = new Set(pertinent.map((e) => e.state?.input?.root ?? e.est_key));
    const awaitingRun = waiting.filter((c) => c.payload.hints?.segment === key).length;
    const nextSteps = [];
    if (awaitingRun) nextSteps.push(`executar a rodada para consolidar ${awaitingRun} candidata(s) nova(s)`);
    if (counts.pending_validation) nextSteps.push(`reexecutar ou conciliar ${counts.pending_validation} com validação cadastral pendente`);
    if (counts.conflict) nextSteps.push(`revisar ${counts.conflict} em conflito`);
    if (counts.no_site) nextSteps.push(`${counts.no_site} sem site: não contam para a cobertura (a busca complementar pode completar)`);
    out[key] = {
      pertinentCompanies: companies.size, pertinentUnits: pertinent.length, awaitingRun, counts,
      reasons: Object.fromEntries(Object.entries(counts).filter(([, n]) => n).map(([b, n]) => [b, `${n}: ${BUCKETS[b]}`])),
      // Qualificação, à parte: comprovação de compra entre as pertinentes. Contato: não avaliado aqui.
      purchaseProof: pertinent.filter((e) => e.result.status === "qualified_purchase").length,
      contact: "autorização para contato não é avaliada pela cobertura (T11, ficha, aprovação, sanções e supressões)",
      covered: companies.size >= min, nextSteps,
    };
  }
  return out;
}
