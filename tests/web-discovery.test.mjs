// Busca web complementar (Brave) — testes SIMULADOS: banco em memória, Brave e fontes gratuitas falsas, nada sai para a
// rede. Cobre lacuna das fontes gratuitas, orçamento atômico (concorrência e retentativas), executor único, falhas,
// resultado não gravado, registro só pela página original, reaproveitamento sem duplicar, relações por commodity e
// perfis públicos inconclusivos.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setup } from "./helpers/db.mjs";
import { sources, keepCountries, tradeParams, driver } from "./helpers/trade.mjs";
import { discover } from "../src/discovery.js";
import * as wd from "../src/web-discovery.js";
import { addPerson } from "../src/people.js";

const admin = { tenant_id: "eag-internal", id: "system-admin", role: "admin" };
const req = (body = {}) => new Request("https://x/api", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const AT = "2026-10-23T12:00:00.000Z";

async function world(t, { executor = true, cap } = {}) {
  const ctx = setup();
  t.after(ctx.close);
  keepCountries(ctx.DB, ["DEU", "CHN"]);
  await tradeParams(ctx.api, { period_default_months: 12 });
  const d = driver(ctx.env, sources(), { at: "2026-10-10T12:00:00.000Z" });
  await d.start();
  await d.drain();
  const analysis = (await ctx.api("/api/country-analyses", "POST", { iso3: "DEU" })).data;
  const sel = await ctx.api(`/api/country-analyses/${analysis.id}/selections`, "POST", { items: [{ productId: "product-05", label: "Café", hs6: ["090111"] }] });
  const s = (await ctx.api(`/api/campaigns/${sel.data.campaigns[0].id}/foreign-search`, "POST", { confirm: true })).data;
  if (executor) Object.assign(ctx.env, { WEB_SEARCH_EXECUTOR: "1", BRAVE_SEARCH_API_KEY: "chave-de-teste" });
  if (cap !== undefined) ctx.env.BRAVE_MONTHLY_CAP = String(cap);
  return { ...ctx, searchId: s.id, campaignId: sel.data.campaigns[0].id };
}
const overpass = (elements) => async () => new Response(JSON.stringify({ elements }), { status: 200 });
const braveOk = (results, calls = []) => async (u, init) => {
  calls.push({ url: String(u), token: init?.headers?.["X-Subscription-Token"] });
  return Response.json({ web: { results } });
};
const RESULTS = [
  { title: "Rösterei Beispiel (fictícia) — über uns", url: "https://roesterei-beispiel.invalid/ueber-uns", description: "Fictício." },
  { title: "Rösterei Beispiel — Shop", url: "https://roesterei-beispiel.invalid/shop", description: "Mesmo site." },
  { title: "Kaffee Verzeichnis", url: "https://www.europages.de/unternehmen/kaffee.html", description: "Diretório." },
  { title: "Kaffee News", url: "https://kaffee-news.invalid/news/1", description: "Notícia." },
];
const usedRow = (DB, provider = "brave") => DB.raw.prepare("SELECT used FROM provider_budget WHERE provider=? AND day=?").get(provider, AT.slice(0, 7))?.used ?? 0;

test("lacuna: busca web só depois das fontes gratuitas pertinentes; trader sem fonte gratuita é lacuna; muitas candidatas fecham a lacuna", async (t) => {
  const { env, DB, searchId } = await world(t);
  const calls = [];
  const web = (role) => wd.foreignWebSearch(req({ role }), env, admin, "rid", searchId, { fetch: braveOk(RESULTS, calls), now: () => AT });
  await assert.rejects(web("processor"), (e) => e.code === "free_sources_first" && /Kaffeeverband|OpenStreetMap/.test(e.message));
  assert.equal(calls.length, 0, "nada consultado antes das fontes gratuitas");
  assert.equal(usedRow(DB), 0, "lacuna recusada não consome orçamento");
  // Trader na Alemanha: nenhuma fonte gratuita cobre atacadistas → lacuna (regra geral, não o par).
  const tr = await web("trader");
  assert.equal(tr.items.length, 1, "um item por site corporativo");
  assert.match(tr.gap, /nenhuma fonte gratuita/);
  // Consumidoras: roda o mapa (o diretório também é pertinente).
  await discover(req({ source: "osm" }), env, admin, "rid", searchId, { fetch: overpass([{ type: "node", id: 1, tags: { name: "Rösterei Eins", craft: "coffee_roaster", website: "https://eins.invalid" } }]) });
  await assert.rejects(web("processor"), (e) => e.code === "free_sources_first" && /Kaffeeverband/.test(e.message));
  await discover(req({ source: "de_coffee_assoc" }), env, admin, "rid", searchId, { fetch: async () => new Response("<html>erro</html>", { status: 503 }) }).catch(() => null);
  const st = await wd.foreignWebStatus(env, admin, searchId);
  assert.equal(st.roles.processor.allowed, true, "fonte que falhou conta como tentada; a lacuna continua");
  assert.match(st.roles.processor.basis, /abaixo de 10/);
  // Dez candidatas com site para conferir: sem lacuna.
  const run = DB.raw.prepare("SELECT id FROM foreign_search_sources WHERE search_id=? LIMIT 1").get(searchId).id;
  for (let i = 0; i < 10; i++) DB.raw.prepare("INSERT INTO discovery_candidates(id,search_id,run_id,source,external_id,role,name,website,record_url) VALUES (?,?,?,'osm',?,'processor',?,?,'https://osm.invalid')").run(`c${i}`, searchId, run, `x${i}`, `Rösterei ${i}`, `https://r${i}.invalid`);
  await assert.rejects(web("processor"), (e) => e.code === "no_gap");
});

test("resultado não é gravado; consulta, custo e lacuna ficam registrados; nada vira candidata sem a pessoa", async (t) => {
  const { env, DB, searchId } = await world(t);
  const before = DB.raw.prepare("SELECT (SELECT COUNT(*) FROM discovery_candidates) a,(SELECT COUNT(*) FROM companies) b,(SELECT COUNT(*) FROM research_cache) c").get();
  const r = await wd.foreignWebSearch(req({ role: "trader" }), env, admin, "rid", searchId, { fetch: braveOk(RESULTS), now: () => AT });
  assert.deepEqual(r.noise, { directory: 1, news: 1 });
  assert.equal(r.items[0].stage, "candidata a validar — abrir a página original");
  assert.match(r.notice, /não são gravados/);
  assert.deepEqual(DB.raw.prepare("SELECT (SELECT COUNT(*) FROM discovery_candidates) a,(SELECT COUNT(*) FROM companies) b,(SELECT COUNT(*) FROM research_cache) c").get(), before);
  const src = DB.raw.prepare("SELECT * FROM foreign_search_sources WHERE source_label=?").get(wd.WEB_LABEL);
  assert.deepEqual([src.source_kind, src.api_calls, src.cost_usd, src.result_count], ["web_research", 1, 0.005, 4]);
  assert.match(src.query_text, /Rohkaffee Import Großhandel \(país DE, idioma de\)/);
  const dump = JSON.stringify(DB.raw.prepare("SELECT * FROM foreign_search_sources").all()) + JSON.stringify(DB.raw.prepare("SELECT * FROM audit_log").all());
  assert.ok(!dump.includes("Rösterei Beispiel") && !dump.includes("roesterei-beispiel"), "títulos e sites do resultado não ficam no banco");
});

test("orçamento: reserva atômica antes de cada chamada, inclusive simultâneas; desconta o consumo já registrado; teto nunca passa de 900", async (t) => {
  const { env, DB, searchId } = await world(t, { cap: 5 });
  DB.raw.prepare("INSERT INTO provider_budget(provider,day,used) VALUES ('brave',?,3)").run(AT.slice(0, 7)); // consumo já registrado da chave
  const calls = [];
  const out = await Promise.allSettled([1, 2, 3, 4, 5].map(() => wd.reserve(env, { at: AT })));
  assert.equal(out.filter((x) => x.value?.ok).length, 2, "só cabem 2 das 5 reservas simultâneas");
  assert.equal(usedRow(DB), 5);
  await assert.rejects(wd.foreignWebSearch(req({ role: "trader" }), env, admin, "rid", searchId, { fetch: braveOk(RESULTS, calls), now: () => AT }), (e) => e.code === "web_search_budget_exhausted");
  assert.equal(calls.length, 0, "sem reserva, nada sai");
  assert.equal(usedRow(DB, `brave:search:${searchId}:trader`), 0, "limite do contexto devolvido quando o mensal recusa");
  assert.equal(wd.monthlyCap({ BRAVE_MONTHLY_CAP: "5000" }), 900, "o código não aceita orçamento maior");
  assert.equal(wd.monthlyCap({}), 900);
});

test("falha e retentativa: cada tentativa consome; o limite do contexto barra a terceira antes da chamada; falha nunca vira lista vazia", async (t) => {
  const { env, DB, searchId } = await world(t);
  let n = 0;
  const flaky = async () => { n++; return new Response("{}", { status: 503 }); };
  const web = () => wd.foreignWebSearch(req({ role: "trader" }), env, admin, "rid", searchId, { fetch: flaky, now: () => AT });
  await assert.rejects(web(), (e) => e.code === "web_search_unavailable" && /contada no orçamento/.test(e.message));
  await assert.rejects(web(), (e) => e.code === "web_search_unavailable");
  await assert.rejects(web(), (e) => e.code === "web_search_scope_limit");
  assert.equal(n, 2, "a terceira tentativa não sai");
  assert.equal(usedRow(DB), 2);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM foreign_search_sources WHERE source_label=? AND note LIKE 'FALHA:%'").get(wd.WEB_LABEL).n, 2);
  const nb = await world(t);
  await assert.rejects(wd.foreignWebSearch(req({ role: "trader" }), nb.env, admin, "rid", nb.searchId, { fetch: async () => new Response("{}", { status: 402 }), now: () => AT }), (e) => e.code === "web_search_no_balance");
});

test("executor único: sem a marca do executor (ou sem chave) a busca web fica desligada e não reserva nada", async (t) => {
  const { env, DB, searchId } = await world(t, { executor: false });
  env.BRAVE_SEARCH_API_KEY = "chave-presente-em-outro-processo";
  await assert.rejects(wd.foreignWebSearch(req({ role: "trader" }), env, admin, "rid", searchId, { fetch: braveOk(RESULTS) }), (e) => e.code === "web_search_not_configured");
  assert.equal(usedRow(DB), 0);
  assert.equal((await wd.budgetStatus(env)).configured, false);
});

test("registro: só pela página original conferida; mesmo site reaproveita a empresa; nome parecido nunca funde; relação por commodity sem transferir confirmações", async (t) => {
  const { env, api, DB, searchId } = await world(t);
  const reg = (body) => wd.foreignWebRegister(req({ role: "trader", ...body }), env, admin, "rid", searchId);
  const base = { name: "Kaffeehandel Beispiel (fictícia)", website: "https://kaffeehandel-beispiel.invalid/", sourceUrl: "https://kaffeehandel-beispiel.invalid/ueber-uns", activityText: "Importa e vende café verde (fictício)" };
  await assert.rejects(reg(base), (e) => e.code === "original_page_not_verified");
  await assert.rejects(reg({ ...base, verifiedOnOriginalPage: true, sourceUrl: "https://search.brave.com/search?q=x" }), (e) => e.code === "not_original_page");
  await assert.rejects(reg({ ...base, verifiedOnOriginalPage: true, sourceUrl: "https://www.europages.de/x" }), (e) => e.code === "not_original_page", "diretório não é página original");
  await assert.rejects(reg({ ...base, verifiedOnOriginalPage: true, sourceUrl: "https://outro.invalid/" }), (e) => e.code === "source_site_mismatch");
  const r1 = await reg({ ...base, verifiedOnOriginalPage: true });
  assert.equal(r1.reused, false);
  assert.match(r1.stage, /não verificados/);
  const c = DB.raw.prepare("SELECT * FROM companies WHERE id=?").get(r1.companyId);
  assert.match(c.source_label, /Página da própria empresa/);
  assert.equal(c.source_url, base.sourceUrl);
  assert.deepEqual(DB.raw.prepare("SELECT DISTINCT status FROM company_conditions WHERE company_id=?").all(r1.companyId).map((x) => x.status), ["pending"]);
  assert.equal(DB.raw.prepare("SELECT profile_class FROM buyer_profiles WHERE company_id=?").get(r1.companyId).profile_class, "trader_distributor");
  // Outra commodity já confirmada na mesma empresa: continua como está, e nada passa para o café.
  DB.raw.prepare("UPDATE company_conditions SET product_id='product-03' WHERE company_id=?").run(r1.companyId);
  DB.raw.prepare("INSERT INTO evidence(id,tenant_id,company_id,category,evidence_type,reference,consulted_at,validation_status,created_by,product_id) VALUES ('ev-outra','eag-internal',?,'business','company_document','Documento fictício',?,'valid','system-admin','product-03')").run(r1.companyId, AT);
  DB.raw.prepare("UPDATE company_conditions SET status='confirmed',evidence_id='ev-outra' WHERE company_id=? AND condition='buys_commodity'").run(r1.companyId);
  // Mesmo site (outra página): reaproveita, não duplica.
  const r2 = await reg({ ...base, name: "Outro nome qualquer", sourceUrl: "https://kaffeehandel-beispiel.invalid/kontakt", verifiedOnOriginalPage: true });
  assert.deepEqual([r2.companyId, r2.reused], [r1.companyId, true]);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM companies").get().n, 1);
  const conds = DB.raw.prepare("SELECT product_id,condition,status FROM company_conditions WHERE company_id=? ORDER BY product_id,condition").all(r1.companyId);
  assert.ok(conds.filter((x) => x.product_id === "product-05").every((x) => x.status === "pending"), "café: tudo pendente");
  assert.equal(conds.find((x) => x.product_id === "product-03" && x.condition === "buys_commodity").status, "confirmed", "a outra commodity não muda");
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM contact_products").get().n, 0, "nenhum decisor criado ou transferido");
  // Nome parecido em outro site: pendência para a pessoa; só cria com confirmação explícita.
  await assert.rejects(reg({ ...base, name: "Kaffeehandel Beispiel GmbH (fictícia)", website: "https://beispiel-zwei.invalid/", sourceUrl: "https://beispiel-zwei.invalid/", verifiedOnOriginalPage: true }), (e) => e.code === "possible_duplicate");
  const r3 = await reg({ ...base, name: "Kaffeehandel Beispiel GmbH (fictícia)", website: "https://beispiel-zwei.invalid/", sourceUrl: "https://beispiel-zwei.invalid/", verifiedOnOriginalPage: true, confirmDistinct: true });
  assert.notEqual(r3.companyId, r1.companyId);
  const s = (await api(`/api/foreign-searches/${searchId}`)).data;
  assert.ok(JSON.stringify(s).includes("Kaffeehandel Beispiel"), "empresa aparece na busca como encontrada");
});

test("perfis públicos: nome exato e termos locais; título com a empresa é só possível correspondência; descrição é inconclusiva; nada gravado", async (t) => {
  const { env, DB, api } = await world(t);
  const co = (await api("/api/companies", "POST", { legalName: "Kaffeehandel Beispiel GmbH", countryCode: "DE", sourceLabel: "Teste" })).data.id;
  const calls = [];
  const res = [
    { title: "Pessoa A – Einkauf – Kaffeehandel Beispiel | LinkedIn", url: "https://de.linkedin.com/in/pessoa-a", description: "Fictício" },
    { title: "Pessoa B – Supply Chain | LinkedIn", url: "https://de.linkedin.com/in/pessoa-b", description: "Früher: Kaffeehandel Beispiel" },
    { title: "Pessoa C – Vertrieb | LinkedIn", url: "https://de.linkedin.com/in/pessoa-c", description: "Outra empresa" },
    { title: "Kaffeehandel Beispiel | LinkedIn", url: "https://de.linkedin.com/company/kaffeehandel-beispiel", description: "Página da empresa" },
  ];
  const r = await wd.companyPublicProfiles(req({}), env, admin, "rid", co, { fetch: braveOk(res, calls), now: () => AT });
  const q = decodeURIComponent(new URL(calls[0].url).searchParams.get("q"));
  assert.match(q, /^site:linkedin\.com\/in "Kaffeehandel Beispiel" \(/, "nome exato, sem a forma jurídica");
  assert.match(q, /"Einkauf"/, "termos de compras do idioma do país");
  assert.deepEqual(r.counts, { possibleMatch: 1, inconclusive: 1, noMatch: 1 });
  assert.equal(r.items.length, 3, "página de empresa não é perfil");
  const a = r.items.find((x) => x.match === "possible_match");
  assert.deepEqual([a.person, a.headline], ["Pessoa A", "Einkauf – Kaffeehandel Beispiel"]);
  assert.ok(a.uncertainties.some((u) => /vínculo atual não confirmado/.test(u)));
  assert.ok(r.items.find((x) => x.match === "inconclusive").uncertainties[0].includes("emprego anterior"));
  assert.ok(r.source.includes("sem acesso ao LinkedIn"));
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM person_candidates").get().n, 0, "nada gravado");
  // Usar a sugestão: só com o perfil aberto (linkedin.com/in) e conferido; entra a validar, sem autoridade.
  const add = (body) => addPerson(req({ name: "Pessoa A", title: "Einkauf", sourceKind: "linkedin_manual", sourceUrl: a.url, origin: "web_search", ...body }), env, admin, "rid", co);
  await assert.rejects(add({}), (e) => e.code === "original_page_not_verified");
  await assert.rejects(add({ verifiedOnOriginalPage: true, sourceUrl: "https://search.brave.com/x" }), (e) => e.code === "not_original_page");
  await add({ verifiedOnOriginalPage: true });
  const ppl = (await api(`/api/companies/${co}/people`)).data.people[0];
  assert.equal(ppl.status, "to_validate");
  assert.equal(ppl.states.purchase, "responsabilidade de compra pendente");
  // Limite por empresa no mês (3 consultas).
  await wd.companyPublicProfiles(req({}), env, admin, "rid", co, { fetch: braveOk(res), now: () => AT });
  await wd.companyPublicProfiles(req({}), env, admin, "rid", co, { fetch: braveOk(res), now: () => AT });
  await assert.rejects(wd.companyPublicProfiles(req({}), env, admin, "rid", co, { fetch: braveOk(res), now: () => AT }), (e) => e.code === "web_search_scope_limit");
});

test("rodada: mesma regra de lacuna (fontes da configuração primeiro); registro pela pesquisa assistida só com página original", async (t) => {
  const { env, api } = await world(t);
  const cfg = JSON.parse(readFileSync(new URL("../docs/implementation/rodadas/exemplos/soja-rio-verde-150km.json", import.meta.url), "utf8"));
  const rid = (await api("/api/rounds", "POST", { name: "Rodada de teste (fictícia)", config: { ...cfg, id: "teste-web" } })).data.id;
  const st = await wd.roundWebStatus(env, admin, rid);
  assert.equal(st.gap.allowed, false);
  assert.equal(st.gap.code, "free_sources_first");
  assert.ok(st.query.q.includes("esmagadora"), "consulta pelo segmento da configuração, sem vocabulário fixo do par");
  await assert.rejects(wd.roundWebSearch(req(), env, admin, "rid", rid, { fetch: braveOk(RESULTS) }), (e) => e.code === "free_sources_first");
  const bad = await api(`/api/rounds/${rid}/candidates`, "POST", { intake: "assisted", candidate: { name: "Candidata web (fictícia)", sourceUrl: "https://www.google.com/search?q=x", origin: "web_search", verifiedOnOriginalPage: true } });
  assert.equal(bad.data.error.code, "not_original_page");
  const ok = await api(`/api/rounds/${rid}/candidates`, "POST", { intake: "assisted", candidate: { name: "Candidata web (fictícia)", sourceUrl: "https://candidata.invalid/quem-somos", origin: "web_search", verifiedOnOriginalPage: true } });
  assert.equal(ok.status, 201);
});

test("consulta de descoberta: regra única por família de produto e idioma do país, para todas as commodities do catálogo", async (t) => {
  const { DB } = setup();
  const codes = DB.raw.prepare("SELECT DISTINCT commodity FROM products").all().map((x) => x.commodity);
  for (const commodity of codes)
    for (const role of ["processor", "trader"])
      for (const iso2 of ["DE", "IT", "CL", "ES", "FR", "NL", "BR", "US", "KE"]) {
        const q = wd.discoveryQuery({ iso2, commodity, role });
        assert.ok(q && q.q.length > 3, `${commodity}/${role}/${iso2}`);
      }
  assert.equal(wd.discoveryQuery({ iso2: "IT", commodity: "coffee", role: "trader" }).lang, "it");
  assert.match(wd.discoveryQuery({ iso2: "KE", commodity: "corn", role: "processor" }).notes.join(" "), /índice regional/);
  assert.equal(wd.discoveryQuery({ iso2: "DE", commodity: "inexistente", role: "processor" }), null);
});
