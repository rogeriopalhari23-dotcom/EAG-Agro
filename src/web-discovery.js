// Busca web complementar (Brave Search) para descoberta de empresas e para perfis públicos de pessoas.
// Regra única para todas as commodities e mercados (docs/implementation/revisao-2026-10-22/INTEGRACAO-BRAVE.md):
//  1. LACUNA POR SEGMENTO: cada segmento comercial procurado (src/commodity-vocab.js; nas rodadas, os segmentos da
//     configuração) é avaliado sozinho. A busca web só sai para um segmento quando as fontes gratuitas que o cobrem já
//     rodaram (e a validação automática delas terminou) e ainda há menos de SEGMENT_MIN candidatas PERTINENTES ao
//     segmento (mesmo papel, atividade reconhecida, site para conferir, não descartada) — ou nenhuma fonte o cobre, ou
//     as que cobrem falharam. Muitas torrefações não cobrem importadores; achar fábricas de ração não comprova compra:
//     a comprovação é etapa de qualificação e aparece à parte. A mesma consulta bem-sucedida não se repete.
//  2. Cada chamada reserva antes, de forma atômica, uma unidade no orçamento mensal (teto MONTHLY_CAP_MAX, nunca maior)
//     e no limite do segmento; falha também consome; sem reserva, nada sai. Executor único (prévia local).
//  3. Da resposta da Brave só o DOMÍNIO é usado: o Compass abre a página inicial do domínio e páginas internas dela
//     (src/site-verification.js) e confere por regra país, identificador, razão social, atividade e declarações.
//     Título, descrição, link profundo e posição do resultado nunca são gravados (direito de armazenamento não confirmado).
//  4. Revisão por exceção: candidatas sem pendência entram em lote como "empresa encontrada"; ambiguidade de identidade,
//     país, atividade ou razão social vai para decisão humana. Nada confirma compra, importação do Brasil, GMO, vínculo
//     ou poder de decisão.
import { bodyJson, fail, str, oneOf, url, requireRole, WRITE_ROLES } from "./http.js";
import { statement as s, commit, company, product, auditStatement, now } from "./store.js";
import { braveWebSearch, classifyResult, braveCountry } from "./adapters/brave.js";
import { searchLanguages, purchaseTerms } from "./people-search.js";
import { sourcesFor } from "./adapters/discovery.js";
import { SOURCE_LABEL } from "./discovery.js";
import { ensureForeignCompany, normalizeName } from "./foreign-companies.js";
import { icpStatus } from "./profiles.js";
import { SOURCE_CATALOG } from "./rodada/sources/catalog.js";
import { segmentsFor, VOCAB } from "./commodity-vocab.js";
import { consolidateRoles, fitsSegment, segmentKind, profileClassFor } from "./commercial-roles.js";
import { roleStatements } from "./company-roles.js";
import { candidateSignals } from "./discovery.js";
import { readSite, verifyPages, hostOf, siteTransport, NO_SITE_TRANSPORT } from "./site-verification.js";
import { isWebExecutor, requireWebRegistration, webRegistrationStatus } from "./web-permissions.js";
import { publicSiteUrl } from "./public-site-url.js";
import { addCandidates } from "./rounds.js";
import { roundCoverage, segmentRole } from "./rodada/coverage.js";

export { VOCAB };
export const PROVIDER = "brave";
export const MONTHLY_CAP_MAX = 900; // abaixo do crédito mensal (≈1.000 consultas); não aumentar sem decisão de gasto
export const COST_PER_QUERY_USD = 0.005;
export const SEGMENT_MIN = 5; // candidatas pertinentes por segmento abaixo das quais há lacuna de descoberta
export const SCOPE_LIMIT = { segment: 2, company: 3 }; // consultas por segmento (busca ou rodada) e por empresa no mês
export const VERIFY_MAX = 12; // sites conferidos por consulta (página inicial + até 2 internas cada)
export const WEB_LABEL = "Busca web complementar (Brave Search)";
export const STORAGE_NOTICE = "Da busca web, só o domínio é usado: o Compass abre o site da própria empresa e confere os dados lá. Ao registrar uma candidata, esse domínio é gravado como site da empresa. Título, descrição e link do resultado não são gravados. O direito de armazenamento do plano da Brave, inclusive do domínio, precisa estar confirmado neste ambiente antes de registrar; sem isso, o cadastro fica bloqueado.";

// ---------- executor e orçamento ----------
// Executor único: só o ambiente marcado com WEB_SEARCH_EXECUTOR=1 (a prévia local, que desconta o consumo já registrado
// da chave) usa a chave. Outro processo com a mesma chave (wrangler dev, produção) fica "não configurado": uma contagem
// local não controla o consumo da chave em outra máquina ou processo.
const executorKey = (env) => (isWebExecutor(env) && env.BRAVE_SEARCH_API_KEY) || null;
const NOT_CONFIGURED = "Busca web não configurada neste ambiente (executor único: a prévia local com o consumo já registrado descontado).";
const month = (at) => at.slice(0, 7);
export const monthlyCap = (env) => {
  const n = Number.parseInt(env.BRAVE_MONTHLY_CAP ?? "", 10);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, MONTHLY_CAP_MAX) : MONTHLY_CAP_MAX;
};
async function bump(env, provider, day, limit) {
  const [, upd] = await env.DB.batch([
    s(env, "INSERT OR IGNORE INTO provider_budget(provider,day,used) VALUES (?,?,0)", provider, day),
    s(env, "UPDATE provider_budget SET used=used+1 WHERE provider=? AND day=? AND used<?", provider, day, limit),
  ]);
  return upd.meta.changes === 1;
}
// Reserva atômica ANTES da chamada: primeiro o limite do contexto, depois o mensal; se o mensal recusar, devolve o do
// contexto. Pedidos simultâneos e retentativas passam pela mesma reserva (cada tentativa consome uma unidade).
// aliases: identificações anteriores da MESMA empresa (confirmadas pelo cadastro); o limite vale para a soma do grupo.
export async function reserve(env, { at, scope, scopeLimit, aliases = [] }) {
  const m = month(at);
  if (env.WEB_BUDGET) {
    let r;
    try {
      r = await env.WEB_BUDGET.reserve({ month: m, scope, scopeLimit, aliases, cap: monthlyCap(env) });
    } catch (e) {
      // Diário ausente, corrompido, bloqueado ou sem gravação: nada é consultado e nada é zerado.
      fail(503, "web_budget_unavailable", `Diário de consumo indisponível (${e.code ?? "erro"}): nenhuma consulta foi feita. Confira o arquivo de consumo antes de continuar.`);
    }
    if (!r.ok) return { ok: false, reason: r.reason };
    await env.DB.batch([
      s(env, "INSERT INTO provider_budget(provider,day,used) VALUES (?,?,?) ON CONFLICT(provider,day) DO UPDATE SET used=MAX(used,excluded.used)", PROVIDER, m, r.used),
      ...(scope ? [s(env, "INSERT INTO provider_budget(provider,day,used) VALUES (?,?,?) ON CONFLICT(provider,day) DO UPDATE SET used=MAX(used,excluded.used)", `${PROVIDER}:${scope}`, m, r.scopeUsed)] : []),
    ]);
    return { ok: true };
  }
  if (scope && aliases.length) {
    // Sem diário (D1): o grupo vem do cadastro atual (que tem as duas identificações). Reserva atômica numa instrução:
    // incrementa o contexto canônico só se a soma do grupo couber no limite.
    const others = aliases.filter((a) => a !== scope).map((a) => `${PROVIDER}:${a}`);
    const [, upd] = await env.DB.batch([
      s(env, "INSERT OR IGNORE INTO provider_budget(provider,day,used) VALUES (?,?,0)", `${PROVIDER}:${scope}`, m),
      s(env, `UPDATE provider_budget SET used=used+1 WHERE provider=? AND day=? AND used + (SELECT COALESCE(SUM(used),0) FROM provider_budget WHERE day=? AND provider IN (${others.map(() => "?").join(",")})) < ?`, `${PROVIDER}:${scope}`, m, m, ...others, scopeLimit),
    ]);
    if (upd.meta.changes !== 1) return { ok: false, reason: "scope" };
  } else if (scope && !(await bump(env, `${PROVIDER}:${scope}`, m, scopeLimit))) return { ok: false, reason: "scope" };
  if (await bump(env, PROVIDER, m, monthlyCap(env))) return { ok: true };
  if (scope) await env.DB.batch([s(env, "UPDATE provider_budget SET used=used-1 WHERE provider=? AND day=? AND used>0", `${PROVIDER}:${scope}`, m)]);
  return { ok: false, reason: "monthly" };
}
// Leitura do diário autoritativo: indisponível = bloqueio explícito (503), nunca consumo zero.
async function budgetSnapshot(env, q) {
  try {
    return await env.WEB_BUDGET.snapshot(q);
  } catch (e) {
    fail(503, "web_budget_unavailable", `Diário de consumo indisponível (${e.code ?? "erro"}): nenhuma consulta foi feita. Confira o arquivo de consumo antes de continuar.`);
  }
}
export async function budgetStatus(env, at = now()) {
  const used = env.WEB_BUDGET ? (await budgetSnapshot(env, { month: month(at) })).used : (await s(env, "SELECT used FROM provider_budget WHERE provider=? AND day=?", PROVIDER, month(at)).first())?.used ?? 0;
  const cap = monthlyCap(env);
  return { month: month(at), used, cap, remaining: Math.max(0, cap - used), configured: !!executorKey(env), executor: isWebExecutor(env) ? "este ambiente" : "nenhum", registration: webRegistrationStatus(env), storage: webRegistrationStatus(env).allowed ? "confirmado neste ambiente" : "bloqueado", storageNotice: STORAGE_NOTICE, costPerQueryUsd: COST_PER_QUERY_USD };
}
// Limite por contexto com chave pelo conteúdo, não pelo identificador do registro: recriar a busca, a rodada ou a
// empresa (ex.: banco em memória da prévia depois de reinício) não zera o limite.
const keyPart = (v) => String(v ?? "-").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9.,-]+/g, "_");
export const searchScope = (x, segment) => `busca:${keyPart(x.iso3)}:${keyPart(x.product_id)}:${keyPart(segment)}`;
export function roundScope(config, segment) {
  const o = config.origin ?? {};
  const where = o.municipalityCode ?? (o.municipality ? `${o.municipality}/${o.region ?? ""}` : typeof o.lat === "number" ? `${o.lat.toFixed(3)},${o.lon.toFixed(3)}` : o.label);
  return ["rodada", o.country, config.commodity?.code, config.commodity?.productId, where, `${config.radius?.value}${config.radius?.unit ?? "km"}`, segment].map(keyPart).join(":");
}
// Empresa: regras de identidade do cadastro (gatilho company_identifier): com registro, país + tipo + número (CNPJ só
// com dígitos; demais exatos); sem registro, a razão social EXATA, única por país (UNIQUE tenant+país+razão social).
// Nome normalizado não é identidade: "Alfa GmbH" e "Alfa AG" são empresas distintas, com contadores distintos. O site
// não entra (domínio de grupo é compartilhado). Produto, commodity e segmento não entram: o limite é da empresa.
const nameScope = async (country, legalName) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(legalName ?? "").trim()));
  return `empresa:${country}:razao:${[...new Uint8Array(digest)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("")}`;
};
// Identidade da empresa no controle de consumo: { scope, aliases }. Com registro, o registro é o contexto e a razão
// social exata do MESMO cadastro é identificação anterior confirmada (aliases): o consumo feito antes do registro
// continua contando, sem nova cota. Sem registro, só a razão social. Nada por nome parecido, domínio ou grupo.
export async function companyIdentity(c) {
  const country = String(c.country_code ?? "").toUpperCase();
  const type = String(c.registration_id_type ?? "").trim().toUpperCase();
  const byName = await nameScope(country, c.legal_name);
  if (c.registration_id && type) {
    const id = country === "BR" && type === "CNPJ" ? String(c.registration_id).replace(/\D/g, "") : String(c.registration_id).trim();
    return { scope: `empresa:${country}:${encodeURIComponent(type)}:${encodeURIComponent(id)}`, aliases: [byName] };
  }
  return { scope: byName, aliases: [] };
}
export async function companyScope(c) {
  return (await companyIdentity(c)).scope;
}
async function scopeUsed(env, scope, at) {
  if (env.WEB_BUDGET) return (await budgetSnapshot(env, { month: month(at), scope })).scopeUsed;
  return (await s(env, "SELECT used FROM provider_budget WHERE provider=? AND day=?", `${PROVIDER}:${scope}`, month(at)).first())?.used ?? 0;
}

// ---------- lacuna por segmento (função pura, explicável) ----------
// sources: fontes gratuitas que cobrem o segmento [{ key, label, attempted, failed }]; pendingValidation: candidatas
// da fonte ainda sem a validação automática; pertinent: candidatas pertinentes ao segmento; repeated: mesma consulta
// já feita com sucesso (data).
export function segmentGap({ label, sources, pendingValidation = 0, awaitingRun = 0, pertinent, repeated = null, min = SEGMENT_MIN }) {
  const pending = sources.filter((x) => !x.attempted);
  if (pending.length) return { allowed: false, code: "free_sources_first", reason: `${label}: rode antes as fontes gratuitas que cobrem este segmento (${pending.map((x) => x.label).join("; ")}).` };
  if (awaitingRun && pertinent < min) return { allowed: false, code: "execution_first", reason: `${label}: execute a rodada para consolidar ${awaitingRun} candidata(s) nova(s) antes de buscar na web (a execução é gratuita).` };
  if (pendingValidation) return { allowed: false, code: "validation_first", reason: `${label}: termine a validação automática das candidatas gratuitas (${pendingValidation} aguardando).` };
  if (pertinent >= min) return { allowed: false, code: "no_gap", reason: `${label}: coberto pelas fontes gratuitas (${pertinent} candidata(s) pertinente(s) com site; mínimo ${min}).` };
  if (repeated) return { allowed: false, code: "already_queried", reason: `${label}: a mesma consulta já foi feita em ${repeated.slice(0, 10)}; repetir só gasta orçamento (o resultado não é guardado).` };
  const basis = !sources.length
    ? `nenhuma fonte gratuita cobre este segmento${pertinent ? ` (${pertinent} candidata(s) pertinente(s) por outras entradas; mínimo ${min})` : ""}`
    : sources.every((x) => x.failed)
      ? "as fontes gratuitas deste segmento falharam (falha não é ausência de empresas: tente-as de novo também)"
      : `só ${pertinent} candidata(s) pertinente(s) com site neste segmento (mínimo ${min})`;
  return { allowed: true, basis };
}

// ---------- consulta ----------
export function segmentQuery({ iso2, segment }) {
  const langs = searchLanguages(iso2);
  const lang = langs.find((l) => segment.query[l]) ?? "en";
  const notes = [];
  if (lang === "en" && langs.length) notes.push("sem vocabulário no idioma local: termos em inglês costumam trazer empresas de outros países");
  if (braveCountry(iso2) === "ALL") notes.push("país sem índice regional na Brave: resultados podem ser de outros países");
  return { q: segment.query[lang] ?? segment.query.en, lang, country: iso2, notes };
}
// Compatibilidade: consulta do primeiro segmento de um papel.
export function discoveryQuery({ iso2, commodity, role }) {
  const segment = segmentsFor(commodity).find((x) => x.role === role);
  return segment ? segmentQuery({ iso2, segment }) : null;
}

// ---------- chamada comum ----------
const SEARCH_HOSTS = /(^|\.)(brave\.com|google\.[a-z.]+|bing\.com|duckduckgo\.com|yahoo\.com|yandex\.[a-z]+|linkedin\.com|facebook\.com|instagram\.com)$/;
async function guardedSearch(env, deps, { at, scope, scopeLimit, aliases = [], params, record }) {
  const key = executorKey(env);
  if (!key) fail(503, "web_search_not_configured", NOT_CONFIGURED);
  const r = await reserve(env, { at, scope, scopeLimit, aliases });
  if (!r.ok && r.reason === "identity_conflict")
    fail(409, "web_identity_conflict", "A identificação anterior desta empresa já está vinculada a outra empresa no controle de consumo: concilie as identidades antes de consultar. Nada foi consultado.");
  if (!r.ok)
    fail(429, r.reason === "scope" ? "web_search_scope_limit" : "web_search_budget_exhausted",
      r.reason === "scope" ? `Limite de consultas web deste contexto no mês atingido (${scopeLimit}).` : `Orçamento mensal da busca web esgotado (${monthlyCap(env)} consultas). Nada foi consultado.`,
      { budget: await budgetStatus(env, at) });
  const started = Date.now();
  try {
    const res = await braveWebSearch(params, { apiKey: key, fetchImpl: deps.fetch ?? fetch });
    await record({ ok: true, count: res.results.length, ms: Date.now() - started });
    return res;
  } catch (e) {
    if (e?.name !== "AdapterError") throw e;
    await record({ ok: false, error: e.message, ms: Date.now() - started });
    fail(503, e.kind === "no_balance" ? "web_search_no_balance" : "web_search_unavailable", `${e.message} A consulta foi contada no orçamento; nada foi descartado.`, { retryable: !!e.retryable, budget: await budgetStatus(env, at) });
  }
}
// Só sites corporativos (um por domínio); diretórios, redes, notícias e referências ficam contados como ruído.
function domains(results) {
  const seen = new Map(), noise = {};
  for (const x of results) {
    const kind = classifyResult(x);
    if (kind !== "company_site") { noise[kind] = (noise[kind] ?? 0) + 1; continue; }
    if (!seen.has(x.host)) seen.set(x.host, { host: x.host, origin: `https://${x.host}/`, fromSearch: { title: x.title, description: x.description, note: "dado da busca, só para orientar a conferência — não é gravado" } });
  }
  return { list: [...seen.values()], noise };
}
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

// ---------- identidade (determinística; ambiguidade fica para a pessoa) ----------
const idKey = (v) => String(v ?? "").replace(/[^0-9A-Z]/gi, "").toUpperCase();
const isHr = (i) => /^HR[AB]$/.test(i.type);
// Registro de comércio alemão compara tipo + tribunal + número; sem o tribunal na fonte (incompleto) não compara nada.
const sameId = (pageId, c) => !pageId.incomplete && c.registration_id && String(c.registration_id_type ?? "").toUpperCase() === pageId.type && idKey(c.registration_id) === idKey(pageId.id);
// Mesmo identificador oficial no país = mesma empresa. No registro de comércio, tipo + tribunal + número; a razão
// social só confere (diferente → revisão). Mesmo domínio só conta com razão social ou identificador coincidentes;
// domínio de grupo, de outro país ou de várias empresas cadastradas fica pendente. Nunca funde nem altera o cadastro.
export async function resolveIdentity(env, tenant, iso2, v) {
  const rows = (await s(env, "SELECT id,legal_name,country_code,website,registration_id,registration_id_type FROM companies WHERE tenant_id=? AND (country_code=? OR website IS NOT NULL)", tenant, iso2).all()).results;
  const name = v.legalName?.name ?? null;
  const nameEq = (c) => name && normalizeName(c.legal_name) === normalizeName(name);
  const view = (c) => ({ companyId: c.id, name: c.legal_name, country: c.country_code, registration: c.registration_id ? `${c.registration_id_type} ${c.registration_id}` : null });
  const byId = rows.filter((c) => c.country_code === iso2 && v.ids.some((i) => sameId(i, c)));
  const hrOnly = byId.length === 1 && !v.ids.some((i) => !isHr(i) && sameId(i, byId[0]));
  if (hrOnly && name && !nameEq(byId[0])) return { decision: "ambiguous", reason: "mesmo registro de comércio (tribunal e número), mas razão social diferente: conferir", candidates: byId.map(view) };
  if (byId.length === 1) return { decision: "same_company", companyId: byId[0].id, basis: `mesmo identificador oficial no país (${byId[0].registration_id_type} ${byId[0].registration_id})`, candidates: byId.map(view) };
  if (byId.length > 1) return { decision: "ambiguous", reason: "identificador do site coincide com mais de uma empresa cadastrada", candidates: byId.map(view) };
  const sameHost = rows.filter((c) => hostOf(c.website ?? "") === v.host);
  const here = sameHost.filter((c) => c.country_code === iso2);
  if (here.length === 1 && (nameEq(here[0]) || v.ids.some((i) => sameId(i, here[0]))))
    return { decision: "same_company", companyId: here[0].id, basis: "mesmo site e mesma razão social ou identificador", candidates: here.map(view) };
  if (here.length) return { decision: "ambiguous", reason: here.length > 1 ? `site usado por ${here.length} empresas cadastradas neste país` : "mesmo site de empresa cadastrada, mas razão social e identificador não coincidem (pode ser outra empresa ou unidade do grupo)", candidates: here.map(view) };
  const byName = rows.filter((c) => c.country_code === iso2 && nameEq(c));
  if (byName.length) return { decision: "ambiguous", reason: "razão social igual à de empresa cadastrada, sem site ou identificador em comum", candidates: byName.map(view) };
  if (sameHost.length) return { decision: "ambiguous", reason: "mesmo site de empresa de outro país (possível grupo): confirme se é outra pessoa jurídica neste país", candidates: sameHost.map(view) };
  return { decision: "new", candidates: [] };
}
// Pronta = nada a decidir; senão, motivos para revisão humana. Site sem resposta não entra (tentar depois).
// Identidades distintas entre candidatas de um segmento, sem fundir registros. Precedência: cadastro aceito
// (company_id) e registro oficial (tipo + número) identificam; o site só agrupa quem não tem identificador.
//  - candidatas com o mesmo cadastro ou o mesmo registro são uma empresa (mesmo em sites diferentes);
//  - empresas com cadastros ou registros distintos contam separadas, mesmo com o site do grupo em comum;
//  - candidata só com site: se o site já é de uma empresa identificada, pode ser ela ou outra do grupo → AMBÍGUA, não
//    conta a mais; se ninguém identificado usa o site, as candidatas desse site contam UMA empresa (o mínimo provado) e
//    as demais ficam ambíguas.
// confirmed = mínimo de empresas distintas comprovado; a cobertura usa só ele (nunca uma identidade presumida).
export function coverageIdentities(rows) {
  const parent = new Map();
  const find = (k) => { while (parent.get(k) !== k) k = parent.get(k); return k; };
  const add = (k) => { if (!parent.has(k)) parent.set(k, k); };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(rb, ra); };
  const strongKeys = (r) => [r.company_id ? `empresa:${r.company_id}` : null, r.registry_id ? `registro:${String(r.registry_type ?? "").toUpperCase()}:${r.registry_id}` : null].filter(Boolean);
  const hostsOfIdentified = new Map();
  for (const r of rows) {
    const keys = strongKeys(r);
    if (!keys.length) continue;
    keys.forEach(add);
    for (const k of keys.slice(1)) union(keys[0], k);
  }
  for (const r of rows) {
    const keys = strongKeys(r);
    const h = hostOf(r.website ?? "");
    if (keys.length && h) hostsOfIdentified.set(h, true);
  }
  const strong = new Set([...parent.keys()].map(find));
  let weakHosts = 0, ambiguous = 0;
  const weakByHost = new Map();
  for (const r of rows) {
    if (strongKeys(r).length) continue;
    const h = hostOf(r.website ?? "") ?? r.website;
    weakByHost.set(h, (weakByHost.get(h) ?? 0) + 1);
  }
  for (const [h, n] of weakByHost) {
    if (hostsOfIdentified.has(h)) ambiguous += n;
    else { weakHosts += 1; ambiguous += n - 1; }
  }
  return { confirmed: strong.size + weakHosts, ambiguous };
}
export function readiness(v, identity) {
  if (!v.reach) return { status: "unreachable", reasons: ["site sem resposta ou sem texto (falha não é ausência; tente de novo depois)"] };
  const reasons = [];
  // País da ENTIDADE: só registro oficial ou endereço da própria entidade confirmam; domínio e menções são indício.
  if (v.country?.status === "conflict") reasons.push(`país da entidade diferente do país da busca (${v.country.basis})`);
  else if (v.country?.status !== "confirmed") reasons.push(`país da entidade não confirmado (${v.country?.basis ?? "sem dado"}): confira o endereço no aviso legal ou o registro oficial`);
  if (!v.activity) reasons.push("atividade do segmento não reconhecida no site");
  if (v.nonBuyer) reasons.push("o site parece de atividade não compradora (notícia, equipamento, serviço)");
  if (!v.legalName) reasons.push("razão social não encontrada no site (informe a que está no aviso legal)");
  if (identity.decision === "ambiguous") reasons.push(identity.reason);
  return { status: reasons.length ? "review" : "ready", reasons };
}
// Conferência dos domínios da busca web: só pelo transporte seguro. Sem ele, recusa explícita antes de qualquer consulta
// paga e antes de ler o site (src/site-verification.js, siteTransport) — nunca "site sem resposta".
function requireSiteTransport(env, deps) {
  if (!siteTransport(env, deps)) fail(503, "site_transport_unavailable", `${NO_SITE_TRANSPORT} Nenhuma consulta foi feita.`);
}
async function verifyDomain(env, tenant, deps, { origin, iso2, commodity, segment }) {
  requireSiteTransport(env, deps);
  const pages = await readSite(origin, siteTransport(env, deps));
  const v = verifyPages({ pages, iso2, commodity, segment });
  const identity = v.reach ? await resolveIdentity(env, tenant, iso2, v) : { decision: "new", candidates: [] };
  return { ...v, identity, ...readiness(v, identity) };
}

// ---------- Radar Internacional ----------
async function foreignContext(env, actor, id) {
  const x = await s(env, "SELECT * FROM foreign_searches WHERE tenant_id=? AND id=?", actor.tenant_id, id).first();
  if (!x) fail(404, "search_not_found", "Busca não encontrada.");
  const country = await s(env, "SELECT iso3,iso2,name_pt,name_en FROM countries WHERE iso3=?", x.iso3).first();
  const p = await product(env, actor.tenant_id, x.product_id);
  return { x, country, p, hs6: JSON.parse(x.hs6_json) };
}
// Papéis que cada fonte gratuita consegue trazer (o diretório do café classifica torrefações e importadores).
const SOURCE_ROLES = { osm: ["processor"], cl_sag_lenaa: ["processor"], fr_registry: ["processor", "trader"], no_registry: ["processor", "trader"], de_coffee_assoc: ["processor", "trader"] };
export async function foreignSegments(env, x, country, hs6, p, at = now()) {
  const avail = sourcesFor(country.iso2, hs6).filter((z) => z.available);
  const runs = (await s(env, "SELECT source_label,note,query_text,recorded_at FROM foreign_search_sources WHERE search_id=?", x.id).all()).results;
  const rows = (await s(env, "SELECT source,external_id,role,status,website,activity_code,activity_label,name,validated_at,import_statement,eori_status,registry_id,registry_type,company_id,roles_json FROM discovery_candidates WHERE search_id=?", x.id).all()).results;
  const out = [];
  for (const segment of segmentsFor(p.commodity)) {
    const srcs = avail.filter((z) => SOURCE_ROLES[z.key]?.includes(segment.role)).map((z) => {
      const mine = runs.filter((r) => r.source_label === SOURCE_LABEL[z.key]);
      return { key: z.key, label: z.label, attempted: mine.length > 0, failed: mine.length > 0 && mine.every((r) => /^FALHA:/.test(r.note ?? "")) };
    });
    const pendingValidation = srcs.some((z) => z.key === "de_coffee_assoc") ? rows.filter((r) => r.source === "de_coffee_assoc" && r.status === "new" && !r.validated_at).length : 0;
    // Papel comercial (src/commercial-roles.js): conta no segmento quem tem o papel com fundamento — importador, trader
    // ou distribuidor no de comércio; consumidor/processador no de consumo (torrefação não preenche o de importadores).
    // Linha sem papel lido (anterior a 2026-10-27): o grupo da fonte, como antes.
    const fits = (r) => {
      if (!r.roles_json) return r.role === segment.role && !(r.source === "de_coffee_assoc" && !r.validated_at);
      const roles = consolidateRoles(candidateSignals(r).signals, p.commodity);
      if (!fitsSegment(roles, segment.role)) return false;
      return segmentKind(segment.role) === "trade" || !segment.match || segment.match.test(`${r.activity_code ?? ""} ${r.activity_label ?? ""} ${r.source}:processor ${roles.roles.flatMap((x) => x.basis.map((b) => b.quote ?? "")).join(" ")}`);
    };
    const pertinentRows = rows.filter((r) => r.status !== "dismissed" && r.website && fits(r));
    // Identidades distintas no segmento (só contagem; nada é fundido): ver coverageIdentities.
    const ids = coverageIdentities(pertinentRows);
    const pertinentIds = { size: ids.confirmed };
    const withSignal = coverageIdentities(pertinentRows.filter((r) => r.import_statement || r.eori_status === "valid")).confirmed;
    const query = segmentQuery({ iso2: country.iso2, segment });
    const repeated = runs.find((r) => r.source_label === WEB_LABEL && !/^FALHA:/.test(r.note ?? "") && (r.query_text ?? "").includes(`${query.q} (`))?.recorded_at ?? null;
    const gap = segmentGap({ label: segment.label, sources: srcs, pendingValidation, pertinent: pertinentIds.size, repeated });
    out.push({
      key: segment.key, role: segment.role, label: segment.label, ...gap, sources: srcs, pertinent: pertinentIds.size, ambiguous: ids.ambiguous, identityNote: ids.ambiguous ? `${ids.ambiguous} candidata(s) com site compartilhado e sem registro oficial: identidade ambígua, ainda não contam como empresas distintas. Próximo passo: conferir o registro oficial de cada uma — podem ser compradoras diferentes` : null, query,
      // Comprovação é qualificação: aparece à parte e nunca conta como cobertura (achar fábrica de ração ≠ compra de milho).
      evidence: { withOwnSignal: withSignal, note: "sinal próprio de compra ou importação entre as pertinentes; comprovar compra é etapa de qualificação, não de descoberta" },
      usedThisMonth: await scopeUsed(env, searchScope(x, segment.key), at), limit: SCOPE_LIMIT.segment,
    });
  }
  return out;
}

// GET /api/foreign-searches/:id/web-search — lacuna por segmento e orçamento (sem consultar nada).
export async function foreignWebStatus(env, actor, id) {
  const { x, country, p, hs6 } = await foreignContext(env, actor, id);
  const at = now();
  return { budget: await budgetStatus(env, at), segments: await foreignSegments(env, x, country, hs6, p, at), notice: STORAGE_NOTICE };
}

// POST /api/foreign-searches/:id/web-search { segment } — consulta do segmento com lacuna + conferência automática dos
// sites encontrados. Resultado só na resposta.
export async function foreignWebSearch(request, env, actor, rid, id, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  const { x, country, p, hs6 } = await foreignContext(env, actor, id);
  if (x.status !== "open") fail(409, "search_closed", "Busca encerrada.");
  const i = await bodyJson(request);
  const at = deps.now?.() ?? now();
  const segs = await foreignSegments(env, x, country, hs6, p, at);
  const g = segs.find((z) => z.key === i.segment) ?? fail(422, "invalid_field", "Segmento inválido.", { allowed: segs.map((z) => z.key) });
  if (!g.allowed) fail(409, g.code, g.reason, { segment: g });
  const segment = segmentsFor(p.commodity).find((z) => z.key === g.key);
  requireSiteTransport(env, deps);
  const res = await guardedSearch(env, deps, {
    at, scope: searchScope(x, g.key), scopeLimit: SCOPE_LIMIT.segment,
    params: { q: g.query.q, country: g.query.country, searchLang: g.query.lang, count: 20 },
    record: ({ ok, count, error, ms }) =>
      commit(env, [
        s(env, "INSERT INTO foreign_search_sources(id,search_id,source_label,source_kind,query_text,result_count,api_calls,cost_usd,minutes,duration_ms,note,recorded_by) VALUES (?,?,?,'web_research',?,?,1,?,0,?,?,?)",
          crypto.randomUUID(), x.id, WEB_LABEL, `${g.label}; ${g.query.q} (país ${braveCountry(g.query.country)}, idioma ${g.query.lang})`, count ?? 0, COST_PER_QUERY_USD, ms,
          ok ? `lacuna: ${g.basis}. ${STORAGE_NOTICE}` : `FALHA: ${error}`, actor.id),
        auditStatement(env, actor, rid, "web_search.discovery", "foreign_search", x.id, { segment: g.key, ok, results: count ?? 0 }),
      ]),
  });
  const { list, noise } = domains(res.results);
  const items = await pool(list.slice(0, VERIFY_MAX), 4, async (d) => ({ ...d, verification: await verifyDomain(env, actor.tenant_id, deps, { origin: d.origin, iso2: country.iso2, commodity: p.commodity, segment }) }));
  const count = (st) => items.filter((it) => it.verification.status === st).length;
  return {
    segment: { key: g.key, label: g.label }, query: g.query, gap: g.basis, items, noise, total: res.results.length, notVerified: Math.max(0, list.length - VERIFY_MAX),
    counts: { ready: count("ready"), review: count("review"), unreachable: count("unreachable") },
    budget: await budgetStatus(env, at), notice: STORAGE_NOTICE,
  };
}

// Registro de uma candidata conferida: o que é gravado vem do site lido pelo Compass agora (nunca do cliente nem da
// busca). Empresa nova: razão social, identificador, site (domínio), atividade com o trecho e a página. Empresa já
// cadastrada: nada nela muda; só a relação com ESTA commodity (condições pendentes, perfil por indício, vínculo com a
// busca, sinais próprios como evidência pendente). Decisão humana só nas pendências.
async function persistForeign(env, actor, rid, { x, country, p, segment, v, review, at: at0 }) {
  const at = at0 ?? now();
  const label = `Site da própria empresa, lido pelo Compass em ${at.slice(0, 10)} (domínio encontrado por busca web complementar)`;
  let companyId, reused;
  if (review?.decision === "link" || v.identity.decision === "same_company") {
    companyId = review?.decision === "link" ? str(review.companyId, "empresa", 80) : v.identity.companyId;
    const c = await s(env, "SELECT id,country_code FROM companies WHERE tenant_id=? AND id=?", actor.tenant_id, companyId).first();
    if (!c) fail(404, "company_not_found", "Empresa não encontrada.");
    if (c.country_code !== country.iso2) fail(422, "company_other_country", "Empresa de outro país: a relação não passa de um país (ou unidade) para outro.");
    reused = true;
  } else {
    const legalName = v.legalName?.name ?? str(review?.legalName, "razão social", 250);
    // Identificador do cadastro: o nacional (IVA etc.); na falta, o registro de comércio só com o tribunal ("Tribunal Número").
    const id0 = v.ids.find((i) => !isHr(i)) ?? v.ids.find((i) => isHr(i) && !i.incomplete) ?? null;
    companyId = (await ensureForeignCompany(env, actor, rid, {
      campaignId: x.campaign_id, legalName, registrationId: id0?.id, registrationIdType: id0?.type,
      website: `https://${v.host}/`, sourceLabel: label, sourceUrl: (v.legalName?.url ?? v.pages[0].url),
      activityText: v.activity ? `${segment.label}: "${v.activity.quote}"`.slice(0, 500) : `${segment.label}: ${str(review?.note, "atividade conferida", 400)}`,
      activitySource: v.activity ? `${label}: ${v.activity.url}` : `decisão de revisão (${actor.id}) em ${at.slice(0, 10)}`,
      confirmDistinct: true, // identidade já resolvida acima (ou decidida pela pessoa)
    })).id;
    reused = false;
  }
  // Papel comercial pelas frases do site (src/commercial-roles.js); sem frase com papel, o segmento procurado, como antes.
  const roleSignals = (v.roleSignals ?? []).map((sg) => ({ ...sg, source: label, date: at.slice(0, 10) }));
  const roles = consolidateRoles(roleSignals, p.commodity);
  const cls = roles.unknown ? (segment.role === "trader" ? "trader_distributor" : "possible_final_consumer") : profileClassFor(roles);
  const co = await s(env, "SELECT size_class,(SELECT COUNT(*) FROM company_units u WHERE u.company_id=companies.id) units FROM companies WHERE id=?", companyId).first();
  const basis = `${segment.label}: atividade no site da própria empresa (${v.activity?.url ?? "decisão de revisão"}) lido em ${at.slice(0, 10)}. Indício, não prova de compra nem de importação.`;
  const hasEv = async (ref) => !!(await s(env, "SELECT 1 x FROM evidence WHERE tenant_id=? AND company_id=? AND evidence_type='self_declaration' AND reference=?", actor.tenant_id, companyId, ref).first());
  const stmts = [
    s(env, "INSERT OR IGNORE INTO company_conditions(tenant_id,company_id,product_id,condition,status,updated_by) SELECT ?,?,?,c,'pending',? FROM (SELECT 'imports_from_brazil' c UNION SELECT 'buys_commodity' UNION SELECT 'consumes_as_input')", actor.tenant_id, companyId, x.product_id, actor.id),
    s(env, "INSERT OR IGNORE INTO buyer_profiles(id,tenant_id,company_id,unit_key,product_id,profile_class,basis,icp_status,is_giant,updated_by) VALUES (?,?,?,'',?,?,?,?,0,?)", crypto.randomUUID(), actor.tenant_id, companyId, p.id, cls, basis, icpStatus({ profileClass: cls, sizeBand: co?.size_class ?? null }), actor.id),
    s(env, "INSERT OR IGNORE INTO foreign_search_candidates(search_id,company_id,source_id,source_label,source_url,added_by) VALUES (?,?,NULL,?,?,?)", x.id, companyId, label, v.pages[0].url, actor.id),
    ...roleStatements(env, actor.tenant_id, companyId, roleSignals, actor.id),
  ];
  // Declaração própria de compra ou importação: evidência PENDENTE (sinal), nunca condição confirmada.
  for (const [k, supports] of [["purchase", ["buys_commodity"]], ["import", ["imports"]]]) {
    const q = v[k];
    if (!q) continue;
    const ref = `Site da própria empresa (lido pelo Compass em ${at.slice(0, 10)}): "${q.quote}". Sinal próprio de ${k === "import" ? "importação" : "compra"} (produto e origem a confirmar).`;
    if (!(await hasEv(ref)))
      stmts.push(s(env, "INSERT INTO evidence(id,tenant_id,company_id,category,evidence_type,reference,source_url,fact_date,consulted_at,validation_status,metadata_json,created_by,product_id,market) VALUES (?,?,?,'commercial_signal','self_declaration',?,?,NULL,?,'pending',?,?,?,'international')",
        crypto.randomUUID(), actor.tenant_id, companyId, ref, q.url, at, JSON.stringify({ supports, mentionsBrazil: v.brazil, segment: segment.key, origin: "site da própria empresa lido pelo Compass" }), actor.id, p.id));
  }
  stmts.push(auditStatement(env, actor, rid, "web_search.candidate_registered", "foreign_search", x.id, { companyId, reused, segment: segment.key, identity: v.identity.decision, reviewed: !!review, reviewNote: review?.note ?? null }));
  await commit(env, stmts);
  return { companyId, reused, unitNote: (co?.units ?? 0) > 1 ? "relação no nível da empresa: a unidade compradora fica a definir na qualificação" : null };
}

// POST /api/foreign-searches/:id/web-search/register { segment, items: [{ origin, review? }] }
// review = { decision: "new"|"link", companyId?, legalName?, note } — só para as pendências.
export async function foreignWebRegister(request, env, actor, rid, id, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  requireWebRegistration(env);
  const { x, country, p } = await foreignContext(env, actor, id);
  if (x.status !== "open") fail(409, "search_closed", "Busca encerrada.");
  const i = await bodyJson(request);
  const segment = segmentsFor(p.commodity).find((z) => z.key === i.segment) ?? fail(422, "invalid_field", "Segmento inválido.");
  if (!Array.isArray(i.items) || !i.items.length || i.items.length > VERIFY_MAX) fail(422, "invalid_items", `Envie de 1 a ${VERIFY_MAX} sites.`);
  const results = [];
  for (const it of i.items) {
    let host = null;
    try { host = hostOf(publicSiteUrl(String(it.origin ?? "")).href); } catch { /* endereço recusado antes da rede */ }
    if (!host || SEARCH_HOSTS.test(host) || classifyResult({ host, url: `https://${host}/` }) !== "company_site") { results.push({ origin: it.origin, outcome: "rejected", reasons: ["não é site de empresa"] }); continue; }
    const v = await verifyDomain(env, actor.tenant_id, deps, { origin: `https://${host}/`, iso2: country.iso2, commodity: p.commodity, segment });
    const review = it.review ?? null;
    if (v.status === "unreachable") { results.push({ origin: `https://${host}/`, outcome: "unreachable", reasons: v.reasons }); continue; }
    if (v.status === "review") {
      if (!review) { results.push({ origin: `https://${host}/`, outcome: "review", reasons: v.reasons, identity: v.identity }); continue; }
      oneOf(review.decision, ["new", "link"], "decisão");
      str(review.note, "motivo da decisão", 400);
    }
    try {
      const r = await persistForeign(env, actor, rid, { x, country, p, segment, v, review: v.status === "review" ? review : null, at: deps.now?.() });
      results.push({ origin: `https://${host}/`, outcome: r.reused ? "linked" : "registered", companyId: r.companyId, unitNote: r.unitNote });
    } catch (e) {
      if (e?.status !== 409) throw e;
      results.push({ origin: `https://${host}/`, outcome: "review", reasons: [e.message], identity: v.identity });
    }
  }
  const n = (o) => results.filter((r) => r.outcome === o).length;
  return { results, counts: { registered: n("registered"), linked: n("linked"), review: n("review"), unreachable: n("unreachable"), rejected: n("rejected") }, stage: "empresa encontrada — compra, importação do Brasil, GMO, vínculo e poder de decisão não verificados" };
}

// Página original informada pela pessoa (perfil público ou pesquisa assistida manual): http(s), fora de buscadores e
// redes, ou o próprio perfil público aberto.
export function assertOriginalPage(sourceUrl, verified, { profile = false } = {}) {
  if (verified !== true) fail(422, "original_page_not_verified", "Abra a página original e confirme que copiou os dados dela antes de registrar.");
  const h = hostOf(sourceUrl);
  if (!h) fail(422, "source_required", "Informe a página original.");
  if (classifyResult({ host: h, url: sourceUrl }) === "prohibited") fail(422, "prohibited_source", "B2Brazil não é usado como fonte de pesquisa (diretriz da franquia).");
  if (profile ? !(/(^|\.)linkedin\.com$/.test(h) && /\/in\//.test(new URL(sourceUrl).pathname)) : SEARCH_HOSTS.test(h) || classifyResult({ host: h, url: sourceUrl }) !== "company_site")
    fail(422, "not_original_page", profile ? "Informe o endereço do perfil público aberto (linkedin.com/in/…)." : "A fonte precisa ser a página da própria empresa, não o buscador, rede social, diretório ou notícia.");
  return h;
}

// ---------- Rodadas (mercado interno ou outro país de origem) ----------
async function roundContext(env, actor, id) {
  const r = await s(env, "SELECT * FROM discovery_rounds WHERE tenant_id=? AND id=?", actor.tenant_id, id).first();
  if (!r) fail(404, "round_not_found", "Rodada não encontrada.");
  return { ...r, config: JSON.parse(r.config_json) };
}
const RULE_SOURCE = { osm: "osm-overpass", sipeagro: "mapa-sipeagro", abic: "abic-certificados" };
// Segmentos da própria configuração (rótulo já no idioma dela) + commodity + lugar de origem.
function roundSegmentQuery(config, g) {
  const place = [config.origin?.municipality, config.origin?.region].filter(Boolean).join(" ");
  const lang = config.origin?.country === "BR" ? "pt" : searchLanguages(config.origin?.country)[0] ?? "en";
  return { q: `${g.label} ${config.commodity.label ?? config.commodity.code} ${place}`.replace(/\s+/g, " ").trim(), lang, country: config.origin?.country, notes: [] };
}
export async function roundSegments(env, r, at = now()) {
  const configured = new Set((r.config.sources ?? []).map((z) => z.id));
  const cands = (await s(env, "SELECT source_id,intake,payload_json FROM round_candidates WHERE round_id=?", r.id).all()).results.map((c) => ({ ...c, p: JSON.parse(c.payload_json) }));
  const calls = (await s(env, "SELECT source_id,outcome,note,called_at FROM round_source_calls WHERE round_id=?", r.id).all()).results;
  const ests = (await s(env, "SELECT est_key,state_json,result_json FROM round_establishments WHERE round_id=?", r.id).all()).results.map((e) => ({ est_key: e.est_key, state: JSON.parse(e.state_json), result: JSON.parse(e.result_json) }));
  const decisions = new Map((await s(env, "SELECT est_key,decision FROM round_decisions WHERE round_id=? AND superseded_at IS NULL", r.id).all()).results.map((d) => [d.est_key, d.decision]));
  const coverage = roundCoverage({
    segments: Object.entries(r.config.commodity?.segments ?? {}).map(([key, g]) => ({ key, role: segmentRole(g) })), establishments: ests, decisions, lastRunAt: r.last_run_at, min: SEGMENT_MIN,
    candidates: (await s(env, "SELECT created_at,payload_json FROM round_candidates WHERE round_id=?", r.id).all()).results.map((c) => ({ created_at: c.created_at, payload: JSON.parse(c.payload_json) })),
  });
  const out = [];
  for (const [key, g] of Object.entries(r.config.commodity?.segments ?? {})) {
    if (!g?.label) continue;
    const srcs = Object.keys(g.discovery ?? {}).map((k) => RULE_SOURCE[k]).filter((k) => k && configured.has(k) && SOURCE_CATALOG[k]?.cost === "free").map((k) => {
      const got = cands.some((c) => c.source_id === k), mine = calls.filter((c) => c.source_id === k);
      return { key: k, label: SOURCE_CATALOG[k].label, attempted: got || mine.length > 0, failed: !got && mine.length > 0 && mine.every((c) => c.outcome !== "ok") };
    });
    const cov = coverage[key];
    const query = roundSegmentQuery(r.config, g);
    const repeated = calls.find((c) => c.source_id === "brave-web" && c.outcome === "ok" && (c.note ?? "").startsWith(`${query.q} ·`))?.called_at ?? null;
    out.push({
      key, role: segmentRole(g) === "trader" ? "trader" : "processor", label: g.label,
      ...segmentGap({ label: g.label, sources: srcs, awaitingRun: cov.awaitingRun, pertinent: cov.pertinentCompanies, repeated }),
      sources: srcs, pertinent: cov.pertinentCompanies, coverage: cov, query,
      evidence: { withOwnSignal: cov.purchaseProof, note: "compra comprovada entre as pertinentes; comprovar compra é etapa de qualificação, não de descoberta" },
      usedThisMonth: await scopeUsed(env, roundScope(r.config, key), at), limit: SCOPE_LIMIT.segment,
    });
  }
  return out;
}
export async function roundWebStatus(env, actor, id) {
  const r = await roundContext(env, actor, id);
  const at = now();
  return { budget: await budgetStatus(env, at), segments: await roundSegments(env, r, at), notice: STORAGE_NOTICE };
}
const roundSegmentRule = (r, key) => ({ role: segmentRole(r.config.commodity.segments[key]) === "trader" ? "trader" : "processor", match: null, label: r.config.commodity.segments[key].label });
export async function roundWebSearch(request, env, actor, rid, id, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  const r = await roundContext(env, actor, id);
  if (r.status === "closed") fail(409, "round_closed", "Rodada encerrada.");
  const i = await bodyJson(request);
  const at = deps.now?.() ?? now();
  const segs = await roundSegments(env, r, at);
  const g = segs.find((z) => z.key === i.segment) ?? fail(422, "invalid_field", "Segmento inválido.", { allowed: segs.map((z) => z.key) });
  if (!g.allowed) fail(409, g.code, g.reason, { segment: g });
  requireSiteTransport(env, deps);
  const res = await guardedSearch(env, deps, {
    at, scope: roundScope(r.config, g.key), scopeLimit: SCOPE_LIMIT.segment, params: { q: g.query.q, country: g.query.country, searchLang: g.query.lang, count: 20 },
    record: ({ ok, count, error }) =>
      commit(env, [
        s(env, "INSERT INTO round_source_calls(id,round_id,source_id,called_at,outcome,note) VALUES (?,?,'brave-web',?,?,?)", crypto.randomUUID(), r.id, at, ok ? "ok" : "failed", ok ? `${g.query.q} · ${count} resultado(s) · lacuna: ${g.basis} · resultados não gravados` : `FALHA: ${error}`),
        auditStatement(env, actor, rid, "web_search.round", "discovery_round", r.id, { segment: g.key, ok, results: count ?? 0 }),
      ]),
  });
  const { list, noise } = domains(res.results);
  const commodity = r.config.commodity.code;
  const segment = roundSegmentRule(r, g.key);
  const canVerify = !!VOCAB.FAMILY[commodity];
  const items = await pool(list.slice(0, VERIFY_MAX), 4, async (d) => ({ ...d, verification: canVerify ? await verifyDomain(env, actor.tenant_id, deps, { origin: d.origin, iso2: r.config.origin.country, commodity, segment }) : { status: "review", reasons: ["commodity sem vocabulário de conferência: revisar manualmente"], identity: { decision: "new", candidates: [] } } }));
  const count = (st) => items.filter((it) => it.verification.status === st).length;
  return { segment: { key: g.key, label: g.label }, query: g.query, gap: g.basis, items, noise, total: res.results.length, notVerified: Math.max(0, list.length - VERIFY_MAX), counts: { ready: count("ready"), review: count("review"), unreachable: count("unreachable") }, budget: await budgetStatus(env, at), notice: STORAGE_NOTICE };
}
// Registro na rodada: a candidata entra pela pesquisa assistida, com a página do site lida pelo Compass como fonte; a
// conciliação (CNPJ, unidade, distância) e o cadastro seguem as regras da rodada.
export async function roundWebRegister(request, env, actor, rid, id, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  requireWebRegistration(env);
  const r = await roundContext(env, actor, id);
  if (r.status === "closed") fail(409, "round_closed", "Rodada encerrada.");
  const i = await bodyJson(request);
  const g = r.config.commodity?.segments?.[i.segment] ?? fail(422, "invalid_field", "Segmento inválido.");
  if (!Array.isArray(i.items) || !i.items.length || i.items.length > VERIFY_MAX) fail(422, "invalid_items", `Envie de 1 a ${VERIFY_MAX} sites.`);
  const results = [];
  for (const it of i.items) {
    let host = null;
    try { host = hostOf(publicSiteUrl(String(it.origin ?? "")).href); } catch { /* endereço recusado antes da rede */ }
    if (!host || classifyResult({ host, url: `https://${host}/` }) !== "company_site") { results.push({ origin: it.origin, outcome: "rejected", reasons: ["não é site de empresa"] }); continue; }
    const v = await verifyDomain(env, actor.tenant_id, deps, { origin: `https://${host}/`, iso2: r.config.origin.country, commodity: r.config.commodity.code, segment: roundSegmentRule(r, i.segment) });
    if (v.status === "unreachable") { results.push({ origin: `https://${host}/`, outcome: "unreachable", reasons: v.reasons }); continue; }
    if (v.status === "review" && !it.review) { results.push({ origin: `https://${host}/`, outcome: "review", reasons: v.reasons, identity: v.identity }); continue; }
    if (it.review) { oneOf(it.review.decision, ["new", "link"], "decisão"); str(it.review.note, "motivo da decisão", 400); }
    if (it.review?.decision === "link") { results.push({ origin: `https://${host}/`, outcome: "linked", note: "empresa já cadastrada: a rodada concilia pelo identificador; nada novo entrou" }); continue; }
    const cnpj = v.ids.find((x) => x.type === "CNPJ")?.id ?? null;
    const body = { intake: "assisted", candidate: { name: v.legalName?.name ?? str(it.review?.legalName, "razão social", 250), registrationId: cnpj ?? undefined, segment: i.segment, sourceUrl: v.legalName?.url ?? v.pages[0].url, evidence: v.activity ? { kind: v.use ? "commodity_use" : "operation", strength: "own_source", quote: v.activity.quote } : undefined } };
    const out = await addCandidates(new Request("https://compass.local/", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), env, actor, rid, r.id);
    results.push({ origin: `https://${host}/`, outcome: out.added ? "registered" : "duplicate" });
  }
  const n = (o) => results.filter((x) => x.outcome === o).length;
  return { results, counts: { registered: n("registered"), linked: n("linked"), review: n("review"), unreachable: n("unreachable"), rejected: n("rejected"), duplicate: n("duplicate") }, stage: "candidata da rodada — conciliação e qualificação pelas regras da rodada" };
}

// ---------- Perfis públicos de pessoas (tela da empresa) ----------
const LEGAL = /\b(gmbh|ag|kg|co|kgaa|ltd|limited|llc|inc|corp|plc|s\.?a\.?|sas|sarl|s\.?r\.?l\.?|s\.?p\.?a\.?|bv|nv|ltda|eireli|me|spa|srl)\b\.?/gi;
export const exactName = (c) => String(c.trade_name || c.legal_name || "").replace(LEGAL, " ").replace(/[,&]+$/g, "").replace(/\s+/g, " ").trim();
const fold = (v) => String(v ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
// Título de perfil público: "Nome – Cargo – Empresa | LinkedIn". Só o título conta: a descrição lista empregos antigos.
export function classifyProfile(r, names) {
  const isProfile = classifyResult(r) === "linkedin_profile";
  const [person, ...rest] = r.title.replace(/\s*\|\s*LinkedIn.*$/i, "").split(/\s+[-–—|]\s+/);
  const inTitle = names.some((n) => n.length >= 3 && fold(r.title).includes(fold(n)));
  const inDesc = names.some((n) => n.length >= 3 && fold(r.description).includes(fold(n)));
  const match = !isProfile ? "not_profile" : inTitle ? "possible_match" : inDesc ? "inconclusive" : "no_match";
  const uncertainties = ["vínculo atual não confirmado (o resultado não tem data do perfil)", "cargo e autoridade de compra não confirmados", "pode ser homônimo ou outra unidade do mesmo grupo"];
  if (match === "inconclusive") uncertainties.unshift("empresa só na descrição: costuma ser emprego anterior");
  return { match, person: isProfile ? person?.trim() || null : null, headline: isProfile ? rest.join(" – ").trim() || null : null, uncertainties };
}
export function profileQuery(c, name, commodities = []) {
  const terms = purchaseTerms(c.country_code, commodities).slice(0, 8).map((t) => `"${t}"`).join(" OR ");
  const lang = searchLanguages(c.country_code)[0] ?? "en";
  return { q: `site:linkedin.com/in "${name.replace(/"/g, "")}" (${terms})`.slice(0, 400), country: c.country_code, lang };
}
// POST /api/companies/:id/public-profiles { name?, productId? } — possíveis correspondências para revisão, sem gravar.
// Registrar alguém continua sendo o cadastro manual de pessoa: os dados são os que a pessoa copia do perfil aberto.
export async function companyPublicProfiles(request, env, actor, rid, companyId, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  const c = await company(env, actor, companyId);
  const i = await bodyJson(request);
  const name = str(i.name ?? exactName(c), "nome exato da empresa", 120);
  if (name.length < 3) fail(422, "name_too_short", "Nome da empresa curto demais para busca exata.");
  const p = i.productId ? await product(env, actor.tenant_id, str(i.productId, "produto", 80)) : null;
  const commodities = p ? [p.commodity] : (await s(env, "SELECT DISTINCT p.commodity FROM products p WHERE p.id IN (SELECT product_id FROM demands WHERE tenant_id=? AND company_id=? UNION SELECT product_id FROM buyer_profiles WHERE tenant_id=? AND company_id=?)", actor.tenant_id, c.id, actor.tenant_id, c.id).all()).results.map((r) => r.commodity);
  const query = profileQuery(c, name, commodities);
  const at = deps.now?.() ?? now();
  const res = await guardedSearch(env, deps, {
    at, ...(await companyIdentity(c)), scopeLimit: SCOPE_LIMIT.company, params: { q: query.q, country: query.country, searchLang: query.lang, count: 10 },
    record: ({ ok, count }) => commit(env, [auditStatement(env, actor, rid, "web_search.public_profiles", "company", c.id, { ok, results: count ?? 0 })]),
  });
  const names = [...new Set([name, exactName({ legal_name: c.legal_name }), c.trade_name].filter(Boolean))];
  const items = res.results.map((r) => ({ title: r.title, url: r.url, description: r.description, ...classifyProfile(r, names) })).filter((r) => r.match !== "not_profile");
  const count = (m) => items.filter((r) => r.match === m).length;
  return {
    query, consultedAt: at, source: "Brave Search (busca web; sem acesso ao LinkedIn)", name,
    counts: { possibleMatch: count("possible_match"), inconclusive: count("inconclusive"), noMatch: count("no_match") },
    items, budget: await budgetStatus(env, at),
    notice: "Resultados só na tela (não gravados). Para registrar alguém, abra o perfil público e copie dele endereço, nome e cargo: a pessoa entra como contato a validar, sem vínculo atual nem poder de compra confirmados.",
  };
}
