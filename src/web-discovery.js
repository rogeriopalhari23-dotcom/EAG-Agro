// Busca web complementar (Brave Search) para descoberta de empresas e para perfis públicos de pessoas.
// Regra única para todas as commodities e mercados:
//  1. as fontes gratuitas pertinentes rodam primeiro; a busca web só é liberada quando há LACUNA (nenhuma fonte gratuita
//     cobre o contexto, as que cobrem falharam, ou trouxeram menos de GAP_MIN candidatas com site para conferir);
//  2. cada chamada reserva antes, de forma atômica, uma unidade no orçamento mensal (teto MONTHLY_CAP_MAX, nunca maior)
//     e no limite do contexto (busca, rodada ou empresa); falha também consome; sem reserva, nada sai;
//  3. o resultado é SÓ para revisão: nada da resposta da Brave é gravado (o direito de armazenamento do plano não foi
//     confirmado — docs/implementation/revisao-2026-10-22/INTEGRACAO-BRAVE.md). Grava-se apenas a consulta feita, a contagem e o custo;
//  4. para virar candidata, a pessoa abre a página ORIGINAL e registra o que conferiu (nome, site, atividade), com essa
//     página como fonte. Título de busca, diretório ou cadastro industrial nunca provam compra, importação do Brasil ou
//     aceitação de GMO.
// Sem LLM: consultas montadas por regra, classificação do domínio por lista (src/adapters/brave.js).
import { bodyJson, fail, str, oneOf, url, requireRole, WRITE_ROLES } from "./http.js";
import { statement as s, commit, company, product, auditStatement, now } from "./store.js";
import { braveWebSearch, classifyResult, braveCountry } from "./adapters/brave.js";
import { searchLanguages, purchaseTerms } from "./people-search.js";
import { sourcesFor } from "./adapters/discovery.js";
import { SOURCE_LABEL } from "./discovery.js";
import { ensureForeignCompany, normalizeName } from "./foreign-companies.js";
import { icpStatus } from "./profiles.js";
import { SOURCE_CATALOG } from "./rodada/sources/catalog.js";

export const PROVIDER = "brave";
export const MONTHLY_CAP_MAX = 900; // abaixo do crédito mensal (≈1.000 consultas); não aumentar sem decisão de gasto
export const COST_PER_QUERY_USD = 0.005;
export const GAP_MIN = 10; // candidatas com site, por papel, abaixo das quais há lacuna de descoberta
export const SCOPE_LIMIT = { search: 2, round: 2, company: 3 }; // consultas por papel/rodada/empresa no mês
export const WEB_LABEL = "Busca web complementar (Brave Search)";
export const STORAGE_NOTICE = "Resultados da busca web não são gravados: o direito de armazenamento do plano da Brave ainda não foi confirmado. Ficam só na tela; para registrar, abra a página original e registre o que conferiu.";

// ---------- executor e orçamento ----------
// Executor único: só o ambiente marcado com WEB_SEARCH_EXECUTOR=1 (a prévia local, que desconta o consumo já registrado
// da chave) usa a chave. Outro processo com a mesma chave (wrangler dev, produção) fica "não configurado": uma contagem
// local não controla o consumo da chave em outra máquina ou processo.
const executorKey = (env) => (env.WEB_SEARCH_EXECUTOR === "1" && env.BRAVE_SEARCH_API_KEY) || null;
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
export async function reserve(env, { at, scope, scopeLimit }) {
  const m = month(at);
  if (scope && !(await bump(env, `${PROVIDER}:${scope}`, m, scopeLimit))) return { ok: false, reason: "scope" };
  if (await bump(env, PROVIDER, m, monthlyCap(env))) return { ok: true };
  if (scope) await env.DB.batch([s(env, "UPDATE provider_budget SET used=used-1 WHERE provider=? AND day=? AND used>0", `${PROVIDER}:${scope}`, m)]);
  return { ok: false, reason: "monthly" };
}
export async function budgetStatus(env, at = now()) {
  const used = (await s(env, "SELECT used FROM provider_budget WHERE provider=? AND day=?", PROVIDER, month(at)).first())?.used ?? 0;
  const cap = monthlyCap(env);
  return { month: month(at), used, cap, remaining: Math.max(0, cap - used), configured: !!executorKey(env), executor: env.WEB_SEARCH_EXECUTOR === "1" ? "este ambiente" : "nenhum", storage: "bloqueado", storageNotice: STORAGE_NOTICE, costPerQueryUsd: COST_PER_QUERY_USD };
}
async function scopeUsed(env, scope, at) {
  return (await s(env, "SELECT used FROM provider_budget WHERE provider=? AND day=?", `${PROVIDER}:${scope}`, month(at)).first())?.used ?? 0;
}

// ---------- lacuna ----------
// sources: [{ key, label, runnable, attempted, failed }] — fontes gratuitas pertinentes ao contexto (papel incluído).
export function webSearchGap({ sources, candidatesWithSite, min = GAP_MIN }) {
  const relevant = sources.filter((x) => x.runnable);
  const pending = relevant.filter((x) => !x.attempted);
  if (pending.length) return { allowed: false, code: "free_sources_first", reason: `Rode antes as fontes gratuitas pertinentes: ${pending.map((x) => x.label).join("; ")}.`, pending: pending.map((x) => x.key) };
  if (candidatesWithSite >= min) return { allowed: false, code: "no_gap", reason: `As fontes gratuitas já trouxeram ${candidatesWithSite} candidata(s) para conferir (mínimo ${min}): sem lacuna para a busca web.` };
  const basis = !relevant.length
    ? "nenhuma fonte gratuita cobre este país, commodity e papel"
    : relevant.every((x) => x.failed)
      ? "as fontes gratuitas falharam (falha não é ausência de empresas: tente-as de novo também)"
      : `as fontes gratuitas trouxeram ${candidatesWithSite} candidata(s) para conferir, abaixo de ${min}`;
  return { allowed: true, basis };
}

// ---------- consulta de descoberta ----------
// Vocabulário por família de produto e idioma de pesquisa (não por país): "user" = quem usa a commodity como insumo;
// "goods" = a mercadoria, para importadores e atacadistas. Idioma sem vocabulário cai no inglês, com aviso.
const L = (pt, es, fr, de, it, nl, en) => ({ pt, es, fr, de, it, nl, en });
const FEED = L("fábrica de ração", "fábrica de piensos", "fabricant d'aliments pour animaux", "Mischfutterwerk", "mangimificio", "mengvoederfabriek", "feed mill");
const OIL_REFINERY = L("refinaria de óleo vegetal", "refinería de aceite", "raffinerie d'huile", "Ölraffinerie", "raffineria olio", "olieraffinaderij", "oil refinery");
const join = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, `${a[k]} ${b[k] ?? b.en}`]));
const en = (word) => ({ en: word });
const GOODS = {
  coffee: L("café verde", "café verde", "café vert", "Rohkaffee", "caffè verde", "groene koffie", "green coffee"),
  sugar: L("açúcar", "azúcar", "sucre", "Zucker", "zucchero", "suiker", "sugar"),
  corn: L("milho", "maíz", "maïs", "Mais", "mais", "maïs", "corn"),
  sorghum: L("sorgo", "sorgo", "sorgho", "Sorghum", "sorgo", "sorghum", "sorghum"),
  wheat: L("trigo", "trigo", "blé", "Weizen", "frumento", "tarwe", "wheat"),
  soy: L("soja em grão", "soja", "soja", "Sojabohnen", "soia", "sojabonen", "soybeans"),
  soy_meal: L("farelo de soja", "harina de soja", "tourteau de soja", "Sojaschrot", "farina di soia", "sojaschroot", "soybean meal"),
  canola_meal: L("farelo de canola", "harina de colza", "tourteau de colza", "Rapsschrot", "farina di colza", "raapzaadschroot", "rapeseed meal"),
  cotton_meal: L("farelo de algodão", "harina de algodón", "tourteau de coton", "Baumwollsaatschrot", "farina di cotone", "katoenzaadschroot", "cottonseed meal"),
  corn_bran: L("farelo de milho", "salvado de maíz", "son de maïs", "Maiskleie", "crusca di mais", "maïszemelen", "corn bran"),
  ddgs: en("DDGS"), cgf: en("corn gluten feed"), cgm: en("corn gluten meal"),
  soy_oil: L("óleo de soja", "aceite de soja", "huile de soja", "Sojaöl", "olio di soia", "sojaolie", "soybean oil"),
  canola_oil: en("rapeseed oil"), cotton_oil: en("cottonseed oil"), palm_oil: en("palm oil"), cso: en("crude soybean oil"),
  ethanol: L("etanol", "etanol", "éthanol", "Ethanol", "etanolo", "ethanol", "ethanol"),
  industrial_alcohol: L("álcool industrial", "alcohol industrial", "alcool industriel", "Industriealkohol", "alcol industriale", "industriële alcohol", "industrial alcohol"),
  uco: L("óleo de cozinha usado", "aceite de cocina usado", "huile de cuisson usagée", "Altspeiseöl", "olio da cucina esausto", "gebruikte frituurolie", "used cooking oil"),
  soy_lecithin: L("lecitina de soja", "lecitina de soja", "lécithine de soja", "Sojalecithin", "lecitina di soia", "sojalecithine", "soy lecithin"),
};
const USER = {
  coffee: L("torrefação de café", "tostaduría de café", "torréfaction de café", "Kaffeerösterei", "torrefazione caffè", "koffiebranderij", "coffee roaster"),
  sugar: L("indústria de alimentos", "industria de alimentos", "industrie agroalimentaire", "Lebensmittelindustrie", "industria alimentare", "voedingsindustrie", "food manufacturer"),
  feed: FEED,
  wheat: L("moinho", "molino harinero", "minoterie", "Getreidemühle", "molino", "meelfabriek", "flour mill"),
  soy: L("esmagadora", "planta de molienda", "trituration", "Ölmühle", "oleificio", "oliemolen", "crusher"),
  oil: OIL_REFINERY,
  ethanol: L("indústria química", "industria química", "industrie chimique", "Chemieindustrie", "industria chimica", "chemische industrie", "chemical manufacturer"),
  uco: L("usina de biodiesel", "planta de biodiésel", "usine de biodiesel", "Biodieselanlage", "impianto biodiesel", "biodieselfabriek", "biodiesel plant"),
  lecithin: L("indústria de ingredientes alimentícios", "fabricante de ingredientes alimentarios", "fabricant d'ingrédients alimentaires", "Lebensmittelzutaten Hersteller", "produttore ingredienti alimentari", "voedingsingrediënten fabrikant", "food ingredients manufacturer"),
};
const FAMILY = { coffee: "coffee", sugar: "sugar", corn: "feed", corn_bran: "feed", sorghum: "feed", soy_meal: "feed", canola_meal: "feed", cotton_meal: "feed", ddgs: "feed", cgf: "feed", cgm: "feed", wheat: "wheat", soy: "soy", soy_oil: "oil", canola_oil: "oil", cotton_oil: "oil", palm_oil: "oil", cso: "oil", ethanol: "ethanol", industrial_alcohol: "ethanol", uco: "uco", soy_lecithin: "lecithin" };
const TRADER = L("importador distribuidor", "importador distribuidor", "importateur négociant", "Import Großhandel", "importatore grossista", "importeur groothandel", "importer trader");
export const VOCAB = { GOODS, USER, FAMILY, TRADER };
// Torrefação já nomeia a commodity; nas demais famílias o insumo entra junto do tipo de comprador.
const SELF_NAMED = new Set(["coffee"]);

export function discoveryQuery({ iso2, commodity, role }) {
  const goods = GOODS[commodity];
  const family = FAMILY[commodity];
  if (!goods || !family) return null;
  const langs = searchLanguages(iso2).map((l) => (l === "pt" ? "pt" : l));
  const lang = langs.find((l) => goods[l] && (role === "trader" ? TRADER[l] : USER[family][l])) ?? "en";
  const term = (o) => o[lang] ?? o.en;
  const q = role === "trader" ? `${term(goods)} ${term(TRADER)}` : SELF_NAMED.has(family) ? term(USER[family]) : `${term(USER[family])} ${term(goods)}`;
  const notes = [];
  if (lang === "en" && langs.length) notes.push("sem vocabulário no idioma local: termos em inglês costumam trazer empresas de outros países");
  if (braveCountry(iso2) === "ALL") notes.push("país sem índice regional na Brave: resultados podem ser de outros países");
  return { q, lang, country: iso2, notes };
}

// ---------- chamada comum ----------
const SEARCH_HOSTS = /(^|\.)(brave\.com|google\.[a-z.]+|bing\.com|duckduckgo\.com|yahoo\.com|yandex\.[a-z]+|linkedin\.com|facebook\.com|instagram\.com)$/;
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return null; } };
async function callBrave(env, deps, { q, country, searchLang, count }) {
  const key = executorKey(env);
  if (!key) fail(503, "web_search_not_configured", NOT_CONFIGURED);
  return braveWebSearch({ q, country, searchLang, count }, { apiKey: key, fetchImpl: deps.fetch ?? fetch });
}
// Reserva → chamada → resultado só em memória. Falha da Brave consome a reserva e vira 503 (nunca lista vazia).
async function guardedSearch(env, deps, { at, scope, scopeLimit, params, record }) {
  if (!executorKey(env)) fail(503, "web_search_not_configured", NOT_CONFIGURED);
  const r = await reserve(env, { at, scope, scopeLimit });
  if (!r.ok)
    fail(429, r.reason === "scope" ? "web_search_scope_limit" : "web_search_budget_exhausted",
      r.reason === "scope" ? `Limite de consultas web deste contexto no mês atingido (${scopeLimit}).` : `Orçamento mensal da busca web esgotado (${monthlyCap(env)} consultas). Nada foi consultado.`,
      { budget: await budgetStatus(env, at) });
  const started = Date.now();
  try {
    const res = await callBrave(env, deps, params);
    await record({ ok: true, count: res.results.length, ms: Date.now() - started });
    return res;
  } catch (e) {
    if (e?.name !== "AdapterError") throw e;
    await record({ ok: false, error: e.message, ms: Date.now() - started });
    fail(503, e.kind === "no_balance" ? "web_search_no_balance" : "web_search_unavailable", `${e.message} A consulta foi contada no orçamento; nada foi descartado.`, { retryable: !!e.retryable, budget: await budgetStatus(env, at) });
  }
}

// Resultados por domínio (um por site), separados em candidatos a conferir e ruído; marca empresas já conhecidas.
function triage(results, known) {
  const seen = new Set();
  const items = [], noise = {};
  for (const x of results) {
    const kind = classifyResult(x);
    if (kind !== "company_site") { noise[kind] = (noise[kind] ?? 0) + 1; continue; }
    if (seen.has(x.host)) continue;
    seen.add(x.host);
    const k = known.get(x.host);
    items.push({ title: x.title, url: x.url, host: x.host, description: x.description, origin: `https://${x.host}/`, known: k ?? null, stage: "candidata a validar — abrir a página original" });
  }
  return { items, noise };
}
async function knownHosts(env, tenant, iso2) {
  const rows = (await s(env, "SELECT id,legal_name,website FROM companies WHERE tenant_id=? AND country_code=? AND website IS NOT NULL", tenant, iso2).all()).results;
  return new Map(rows.map((r) => [hostOf(r.website), { companyId: r.id, name: r.legal_name }]).filter(([h]) => h));
}

// ---------- Radar Internacional ----------
async function foreignContext(env, actor, id) {
  const x = await s(env, "SELECT * FROM foreign_searches WHERE tenant_id=? AND id=?", actor.tenant_id, id).first();
  if (!x) fail(404, "search_not_found", "Busca não encontrada.");
  const country = await s(env, "SELECT iso3,iso2,name_pt,name_en FROM countries WHERE iso3=?", x.iso3).first();
  const p = await product(env, actor.tenant_id, x.product_id);
  return { x, country, p, hs6: JSON.parse(x.hs6_json) };
}
// Fontes gratuitas pertinentes por papel: traders só pelos registros com atividade de atacado.
const TRADER_SOURCES = new Set(["fr_registry", "no_registry"]);
export async function foreignGap(env, x, country, hs6, role) {
  const all = sourcesFor(country.iso2, hs6).filter((z) => (role === "trader" ? TRADER_SOURCES.has(z.key) : true));
  const runs = (await s(env, "SELECT source_label,note FROM foreign_search_sources WHERE search_id=?", x.id).all()).results;
  const sources = all.map((z) => {
    const mine = runs.filter((r) => r.source_label === SOURCE_LABEL[z.key]);
    return { key: z.key, label: z.label, runnable: z.available, attempted: mine.length > 0, failed: mine.length > 0 && mine.every((r) => /^FALHA:/.test(r.note ?? "")) };
  });
  const n = (await s(env, "SELECT COUNT(*) n FROM discovery_candidates WHERE search_id=? AND role=? AND status<>'dismissed' AND website IS NOT NULL", x.id, role).first()).n;
  return { ...webSearchGap({ sources, candidatesWithSite: n }), sources, candidatesWithSite: n };
}

// GET /api/foreign-searches/:id/web-search — lacuna por papel e orçamento (sem consultar nada).
export async function foreignWebStatus(env, actor, id) {
  const { x, country, p, hs6 } = await foreignContext(env, actor, id);
  const at = now();
  const roles = {};
  for (const role of ["processor", "trader"]) {
    const gap = await foreignGap(env, x, country, hs6, role);
    roles[role] = { ...gap, query: discoveryQuery({ iso2: country.iso2, commodity: p.commodity, role }), usedThisMonth: await scopeUsed(env, `search:${x.id}:${role}`, at), limit: SCOPE_LIMIT.search };
  }
  return { budget: await budgetStatus(env, at), roles, notice: STORAGE_NOTICE };
}

// POST /api/foreign-searches/:id/web-search { role } — consulta complementar; resultado só na resposta.
export async function foreignWebSearch(request, env, actor, rid, id, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  const { x, country, p, hs6 } = await foreignContext(env, actor, id);
  if (x.status !== "open") fail(409, "search_closed", "Busca encerrada.");
  const i = await bodyJson(request);
  const role = oneOf(i.role ?? "processor", ["processor", "trader"], "papel");
  const gap = await foreignGap(env, x, country, hs6, role);
  if (!gap.allowed) fail(409, gap.code, gap.reason, { gap });
  const query = discoveryQuery({ iso2: country.iso2, commodity: p.commodity, role });
  if (!query) fail(422, "no_web_terms", "Sem termos de busca web para esta commodity.");
  const at = deps.now?.() ?? now();
  const res = await guardedSearch(env, deps, {
    at, scope: `search:${x.id}:${role}`, scopeLimit: SCOPE_LIMIT.search,
    params: { q: query.q, country: query.country, searchLang: query.lang, count: 20 },
    record: ({ ok, count, error, ms }) =>
      commit(env, [
        s(env, "INSERT INTO foreign_search_sources(id,search_id,source_label,source_kind,query_text,result_count,api_calls,cost_usd,minutes,duration_ms,note,recorded_by) VALUES (?,?,?,'web_research',?,?,1,?,0,?,?,?)",
          crypto.randomUUID(), x.id, WEB_LABEL, `${role === "trader" ? "traders" : "consumidoras/processadoras"}; ${query.q} (país ${braveCountry(query.country)}, idioma ${query.lang})`, count ?? 0, COST_PER_QUERY_USD, ms,
          ok ? `lacuna: ${gap.basis}. ${STORAGE_NOTICE}` : `FALHA: ${error}`, actor.id),
        auditStatement(env, actor, rid, "web_search.discovery", "foreign_search", x.id, { role, ok, results: count ?? 0 }),
      ]),
  });
  const { items, noise } = triage(res.results, await knownHosts(env, actor.tenant_id, country.iso2));
  const inSearch = new Set((await s(env, "SELECT website FROM discovery_candidates WHERE search_id=? AND website IS NOT NULL", x.id).all()).results.map((r) => hostOf(r.website)));
  for (const it of items) it.alreadyCandidate = inSearch.has(it.host);
  return { role, query, gap: gap.basis, items, noise, total: res.results.length, budget: await budgetStatus(env, at), notice: STORAGE_NOTICE };
}

// Página original conferida pela pessoa: http(s), fora de buscadores e redes, no domínio do site informado.
// Também usada pela pesquisa assistida da rodada e pelo registro de pessoa vindos da busca web.
export function assertOriginalPage(sourceUrl, verified, { profile = false } = {}) {
  if (verified !== true) fail(422, "original_page_not_verified", "Abra a página original e confirme que conferiu os dados antes de registrar.");
  const h = hostOf(sourceUrl);
  if (!h) fail(422, "source_required", "Informe a página original conferida.");
  // Perfil público de pessoa: a página original é o próprio perfil (linkedin.com/in), aberto pela pessoa.
  if (profile ? !(/(^|\.)linkedin\.com$/.test(h) && /\/in\//.test(new URL(sourceUrl).pathname)) : SEARCH_HOSTS.test(h) || classifyResult({ host: h, url: sourceUrl }) !== "company_site")
    fail(422, "not_original_page", profile ? "Informe o endereço do perfil público aberto (linkedin.com/in/…)." : "A fonte precisa ser a página da própria empresa, não o buscador, rede social, diretório ou notícia.");
  return h;
}
function originalPage(i) {
  const sourceUrl = url(i.sourceUrl, "página original");
  const website = url(i.website, "site");
  if (!sourceUrl || !website) fail(422, "source_required", "Informe o site e a página original conferida.");
  const sh = assertOriginalPage(sourceUrl, i.verifiedOnOriginalPage);
  if (sh !== hostOf(website)) fail(422, "source_site_mismatch", "A página conferida precisa ser do site informado.");
  return { sourceUrl, website, host: sh };
}

// POST /api/foreign-searches/:id/web-search/register — candidata a validar a partir da página original conferida.
// Reaproveita a empresa (mesmo site verificado ou escolhida pela pessoa) e só acrescenta a relação com ESTA commodity:
// condições pendentes, perfil por indício e vínculo com a busca. Nada de outra commodity (confirmações, decisores) muda.
export async function foreignWebRegister(request, env, actor, rid, id) {
  requireRole(actor, WRITE_ROLES);
  const { x, country, p } = await foreignContext(env, actor, id);
  if (x.status !== "open") fail(409, "search_closed", "Busca encerrada.");
  const i = await bodyJson(request);
  const role = oneOf(i.role ?? "processor", ["processor", "trader"], "papel");
  const page = originalPage(i);
  const at = now();
  const sourceLabel = `Página da própria empresa, conferida em ${at.slice(0, 10)} (encontrada por busca web complementar)`;
  let companyId = null, reused = false;
  if (i.companyId) {
    const c = await s(env, "SELECT id,country_code FROM companies WHERE tenant_id=? AND id=?", actor.tenant_id, str(i.companyId, "empresa", 80)).first();
    if (!c) fail(404, "company_not_found", "Empresa não encontrada.");
    if (c.country_code !== country.iso2) fail(422, "company_other_country", "Empresa de outro país.");
    companyId = c.id;
    reused = true;
  } else {
    const same = (await knownHosts(env, actor.tenant_id, country.iso2)).get(page.host);
    if (same) {
      companyId = same.companyId;
      reused = true;
    }
  }
  const activityText = str(i.activityText, "atividade conferida", 500);
  if (!companyId)
    companyId = (await ensureForeignCompany(env, actor, rid, {
      campaignId: x.campaign_id, legalName: str(i.name, "nome", 250), website: page.website, sourceLabel, sourceUrl: page.sourceUrl,
      activityText, activitySource: `${sourceLabel}: ${page.sourceUrl}`, confirmDistinct: i.confirmDistinct === true,
    })).id;
  const cls = role === "trader" ? "trader_distributor" : "possible_final_consumer";
  const co = await s(env, "SELECT size_class FROM companies WHERE id=?", companyId).first();
  const stmts = [
    // Condições desta commodity, sempre pendentes; as de outras commodities ficam como estão.
    s(env, "INSERT OR IGNORE INTO company_conditions(tenant_id,company_id,product_id,condition,status,updated_by) SELECT ?,?,?,c,'pending',? FROM (SELECT 'imports_from_brazil' c UNION SELECT 'buys_commodity' UNION SELECT 'consumes_as_input')", actor.tenant_id, companyId, x.product_id, actor.id),
    s(env, "INSERT OR IGNORE INTO buyer_profiles(id,tenant_id,company_id,unit_key,product_id,profile_class,basis,icp_status,is_giant,updated_by) VALUES (?,?,?,'',?,?,?,?,0,?)",
      crypto.randomUUID(), actor.tenant_id, companyId, p.id, cls, `Atividade conferida na página da própria empresa (${page.sourceUrl}) em ${at.slice(0, 10)}: ${activityText}. Indício, não prova de compra nem de importação.`, icpStatus({ profileClass: cls, sizeBand: co?.size_class ?? null }), actor.id),
    s(env, "INSERT OR IGNORE INTO foreign_search_candidates(search_id,company_id,source_id,source_label,source_url,added_by) VALUES (?,?,NULL,?,?,?)", x.id, companyId, sourceLabel, page.sourceUrl, actor.id),
    auditStatement(env, actor, rid, "web_search.candidate_registered", "foreign_search", x.id, { companyId, reused, role }),
  ];
  await commit(env, stmts);
  return { companyId, reused, stage: "empresa encontrada — compra, importação do Brasil e GMO não verificados" };
}

// ---------- Rodadas (mercado interno ou outro país de origem) ----------
async function roundContext(env, actor, id) {
  const r = await s(env, "SELECT * FROM discovery_rounds WHERE tenant_id=? AND id=?", actor.tenant_id, id).first();
  if (!r) fail(404, "round_not_found", "Rodada não encontrada.");
  return { ...r, config: JSON.parse(r.config_json) };
}
// Fontes de descoberta gratuitas da rodada (automáticas ou por importação de arquivo) contam como pertinentes.
export async function roundGap(env, r) {
  const configured = (r.config.sources ?? []).map((z) => z.id).filter((k) => SOURCE_CATALOG[k]?.role === "discovery" && SOURCE_CATALOG[k]?.cost === "free");
  const counts = new Map((await s(env, "SELECT source_id,COUNT(*) n FROM round_candidates WHERE round_id=? GROUP BY source_id", r.id).all()).results.map((z) => [z.source_id, z.n]));
  const calls = (await s(env, "SELECT source_id,outcome FROM round_source_calls WHERE round_id=?", r.id).all()).results;
  const sources = configured.map((k) => {
    const mine = calls.filter((c) => c.source_id === k);
    return { key: k, label: SOURCE_CATALOG[k].label, runnable: true, attempted: counts.has(k) || mine.length > 0, failed: !counts.has(k) && mine.length > 0 && mine.every((c) => c.outcome !== "ok") };
  });
  const n = [...counts.entries()].filter(([k]) => k !== "assisted").reduce((a, [, v]) => a + v, 0);
  return { ...webSearchGap({ sources, candidatesWithSite: n }), sources, candidatesWithSite: n };
}
// Consulta da rodada: rótulo de cada segmento comprador (já no idioma da configuração) + commodity + lugar de origem.
export function roundQuery(config) {
  const segs = Object.values(config.commodity?.segments ?? {}).map((g) => g?.label).filter(Boolean);
  const place = [config.origin?.municipality, config.origin?.region].filter(Boolean).join(" ");
  if (!segs.length) return null;
  const lang = config.origin?.country === "BR" ? "pt" : searchLanguages(config.origin?.country)[0] ?? "en";
  return { q: `${segs[0]} ${config.commodity.label ?? config.commodity.code} ${place}`.replace(/\s+/g, " ").trim(), lang, country: config.origin?.country, notes: segs.length > 1 ? [`só o primeiro segmento (${segs[0]}) entra na consulta; os demais pedem nova consulta`] : [] };
}
export async function roundWebStatus(env, actor, id) {
  const r = await roundContext(env, actor, id);
  const at = now();
  return { budget: await budgetStatus(env, at), gap: await roundGap(env, r), query: roundQuery(r.config), usedThisMonth: await scopeUsed(env, `round:${r.id}`, at), limit: SCOPE_LIMIT.round, notice: STORAGE_NOTICE };
}
export async function roundWebSearch(request, env, actor, rid, id, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  const r = await roundContext(env, actor, id);
  if (r.status === "closed") fail(409, "round_closed", "Rodada encerrada.");
  const gap = await roundGap(env, r);
  if (!gap.allowed) fail(409, gap.code, gap.reason, { gap });
  const query = roundQuery(r.config);
  if (!query) fail(422, "no_web_terms", "A rodada não tem segmento comprador para montar a consulta.");
  const at = deps.now?.() ?? now();
  const res = await guardedSearch(env, deps, {
    at, scope: `round:${r.id}`, scopeLimit: SCOPE_LIMIT.round, params: { q: query.q, country: query.country, searchLang: query.lang, count: 20 },
    record: ({ ok, count, error }) =>
      commit(env, [
        s(env, "INSERT INTO round_source_calls(id,round_id,source_id,called_at,outcome,note) VALUES (?,?,'brave-web',?,?,?)", crypto.randomUUID(), r.id, at, ok ? "ok" : "failed", ok ? `${query.q} · ${count} resultado(s) · lacuna: ${gap.basis} · resultados não gravados` : `FALHA: ${error}`),
        auditStatement(env, actor, rid, "web_search.round", "discovery_round", r.id, { ok, results: count ?? 0 }),
      ]),
  });
  const { items, noise } = triage(res.results, await knownHosts(env, actor.tenant_id, r.config.origin.country));
  return { query, gap: gap.basis, items, noise, total: res.results.length, budget: await budgetStatus(env, at), notice: STORAGE_NOTICE, register: "Pesquisa assistida da rodada: informe nome e a página original conferida (origem: busca web)." };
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
    at, scope: `company:${c.id}`, scopeLimit: SCOPE_LIMIT.company, params: { q: query.q, country: query.country, searchLang: query.lang, count: 10 },
    record: ({ ok, count }) => commit(env, [auditStatement(env, actor, rid, "web_search.public_profiles", "company", c.id, { ok, results: count ?? 0 })]),
  });
  const names = [...new Set([name, exactName({ legal_name: c.legal_name }), c.trade_name].filter(Boolean))];
  const items = res.results.map((r) => ({ title: r.title, url: r.url, description: r.description, ...classifyProfile(r, names) })).filter((r) => r.match !== "not_profile");
  const count = (m) => items.filter((r) => r.match === m).length;
  return {
    query, consultedAt: at, source: "Brave Search (busca web; sem acesso ao LinkedIn)", name,
    counts: { possibleMatch: count("possible_match"), inconclusive: count("inconclusive"), noMatch: count("no_match") },
    items, budget: await budgetStatus(env, at),
    notice: `${STORAGE_NOTICE} Aceitar uma sugestão não confirma vínculo atual nem autoridade de compra: o contato entra como "a validar".`,
  };
}
export const _test = { hostOf, triage, normalizeName };
