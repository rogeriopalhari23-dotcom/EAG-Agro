// Busca web complementar (Brave) — testes SIMULADOS: banco em memória, Brave, fontes gratuitas e sites falsos (domínios
// .invalid, empresas fictícias); nada sai para a rede. Cobre: lacuna por segmento (mais de 10 candidatas gratuitas e um
// segmento ainda descoberto), validação pendente, consulta repetida, orçamento atômico (concorrência e retentativas),
// executor único, falhas, conferência automática do site, identidade (domínio compartilhado, outro país, mesmo
// identificador), registro em lote com revisão por exceção, o que é gravado e perfis públicos inconclusivos.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setup } from "./helpers/db.mjs";
import { sources, keepCountries, tradeParams, driver } from "./helpers/trade.mjs";
import { discover } from "../src/discovery.js";
import * as wd from "../src/web-discovery.js";
import { segmentsFor } from "../src/commodity-vocab.js";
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
  if (executor) Object.assign(ctx.env, { WEB_SEARCH_EXECUTOR: "1", BRAVE_SEARCH_API_KEY: "chave-de-teste", BRAVE_STORAGE_RIGHTS: "confirmed", BRAVE_STORAGE_REFERENCE: "Condição simulada do teste, sem efeito real" });
  if (cap !== undefined) ctx.env.BRAVE_MONTHLY_CAP = String(cap);
  return { ...ctx, searchId: s.id, campaignId: sel.data.campaigns[0].id };
}
const overpass = (elements) => async () => new Response(JSON.stringify({ elements }), { status: 200 });
const roasters = (n) => Array.from({ length: n }, (_, i) => ({ type: "node", id: 100 + i, tags: { name: `Rösterei ${i} (fictícia)`, craft: "coffee_roaster", website: `https://roesterei-${i}.invalid` } }));
const kvDown = async () => new Response("<html>fora do ar</html>", { status: 503 });
// Fontes gratuitas já rodadas: 12 torrefações no mapa (mais de 10) e o diretório da associação com falha.
async function freeSourcesRun(env, searchId, n = 12) {
  await discover(req({ source: "osm" }), env, admin, "rid", searchId, { fetch: overpass(roasters(n)) });
  await discover(req({ source: "de_coffee_assoc" }), env, admin, "rid", searchId, { fetch: kvDown }).catch(() => null);
}
const brave = (results, calls = []) => async (u) => { calls.push(String(u)); return Response.json({ web: { results } }); };
const r = (title, url) => ({ title, url, description: "Descrição do resultado (fictícia, não deve ser gravada)." });
// Sites fictícios: página inicial com link para o aviso legal.
const page = (body, impressum) => `<html><body><nav><a href="/impressum">Impressum</a></nav>${body} ${"Texto institucional fictício. ".repeat(12)}</body></html>${impressum ? "" : ""}`;
function sites(map) {
  return async (u) => {
    const url = String(u);
    const key = Object.keys(map).find((k) => url.startsWith(k));
    if (!key) throw new TypeError("rede bloqueada no teste");
    const v = map[key];
    if (v === "down") throw new TypeError("sem resposta");
    return new Response(v, { status: 200, headers: { "content-type": "text/html" } });
  };
}
const usedRow = (DB, provider = "brave") => DB.raw.prepare("SELECT used FROM provider_budget WHERE provider=? AND day=?").get(provider, AT.slice(0, 7))?.used ?? 0;
const segOf = (st, key) => st.segments.find((g) => g.key === key);

test("lacuna por segmento: 12 torrefações gratuitas não cobrem importadores de café verde; validação pendente e consulta repetida bloqueiam", async (t) => {
  const { env, DB, searchId } = await world(t);
  const calls = [];
  const web = (segment) => wd.foreignWebSearch(req({ segment }), env, admin, "rid", searchId, { fetch: brave([], calls), siteFetch: sites({}), now: () => AT });
  let st = await wd.foreignWebStatus(env, admin, searchId);
  assert.equal(segOf(st, "roaster").code, "free_sources_first");
  assert.equal(segOf(st, "trader").code, "free_sources_first", "o diretório também traz importadores: precisa rodar antes");
  await assert.rejects(web("trader"), (e) => e.code === "free_sources_first");
  assert.equal(calls.length + usedRow(DB), 0, "nada consultado nem reservado");
  await freeSourcesRun(env, searchId, 12);
  st = await wd.foreignWebStatus(env, admin, searchId);
  assert.equal(segOf(st, "roaster").code, "no_gap", "torrefações cobertas (12 pertinentes com site)");
  assert.equal(segOf(st, "roaster").pertinent, 12);
  const tr = segOf(st, "trader");
  assert.equal(tr.allowed, true, "importadores continuam descobertos apesar das 12 candidatas");
  assert.equal(tr.pertinent, 0);
  assert.match(tr.basis, /falharam/);
  assert.match(tr.query.q, /Rohkaffee Import Großhandel/);
  assert.match(segOf(st, "roaster").evidence.note, /qualificação, não de descoberta/);
  await web("trader");
  st = await wd.foreignWebStatus(env, admin, searchId);
  assert.equal(segOf(st, "trader").code, "already_queried", "a mesma consulta não se repete");
  await assert.rejects(web("trader"), (e) => e.code === "already_queried");
  assert.equal(calls.length, 1);
  // Diretório que respondeu, com perfis aguardando a validação automática: termine a validação antes da busca web.
  const run = DB.raw.prepare("SELECT id FROM foreign_search_sources WHERE search_id=? LIMIT 1").get(searchId).id;
  DB.raw.prepare("INSERT INTO discovery_candidates(id,search_id,run_id,source,external_id,role,name,website,record_url) VALUES ('kv1',?,?,'de_coffee_assoc','kv-1','processor','Membro (fictício)','https://membro.invalid','https://kv.invalid')").run(searchId, run);
  DB.raw.prepare("DELETE FROM foreign_search_sources WHERE source_label=?").run(wd.WEB_LABEL);
  assert.equal(segOf(await wd.foreignWebStatus(env, admin, searchId), "trader").code, "validation_first");
});

test("segmentos por família: farelo só para ração; milho também amido e destilaria; atividade reconhecida por segmento", () => {
  assert.deepEqual(segmentsFor("soy_meal").map((x) => x.key), ["feed_mill", "trader"]);
  assert.deepEqual(segmentsFor("corn").map((x) => x.key), ["feed_mill", "starch_mill", "distillery", "trader"]);
  const [feed, starch] = segmentsFor("corn");
  assert.ok(feed.match.test("industrial=feed Fábrica fictícia"));
  assert.ok(!starch.match.test("industrial=feed Fábrica fictícia"), "fábrica de ração não cobre amido");
  assert.equal(wd.segmentGap({ label: "x", sources: [], pertinent: 0 }).basis, "nenhuma fonte gratuita cobre este segmento");
  assert.equal(wd.segmentGap({ label: "x", sources: [{ attempted: true }], pertinent: 5 }).code, "no_gap");
  const db = setup();
  for (const c of db.DB.raw.prepare("SELECT DISTINCT commodity FROM products").all().map((x) => x.commodity))
    for (const g of segmentsFor(c))
      for (const iso2 of ["DE", "IT", "CL", "ES", "FR", "NL", "BR", "US", "KE"]) assert.ok(wd.segmentQuery({ iso2, segment: g }).q.length > 3, `${c}/${g.key}/${iso2}`);
  db.close();
});

test("orçamento: reserva atômica (simultâneas), desconta o consumo já registrado, teto nunca passa de 900; retentativa consome e o limite barra antes da chamada", async (t) => {
  const { env, DB, searchId } = await world(t, { cap: 5 });
  DB.raw.prepare("INSERT INTO provider_budget(provider,day,used) VALUES ('brave',?,3)").run(AT.slice(0, 7));
  const out = await Promise.allSettled([1, 2, 3, 4, 5].map(() => wd.reserve(env, { at: AT })));
  assert.equal(out.filter((x) => x.value?.ok).length, 2, "só cabem 2 das 5 reservas simultâneas");
  assert.equal(wd.monthlyCap({ BRAVE_MONTHLY_CAP: "5000" }), 900);
  await freeSourcesRun(env, searchId);
  const calls = [];
  await assert.rejects(wd.foreignWebSearch(req({ segment: "trader" }), env, admin, "rid", searchId, { fetch: brave([], calls), siteFetch: sites({}), now: () => AT }), (e) => e.code === "web_search_budget_exhausted");
  assert.equal(calls.length, 0);
  assert.equal(usedRow(DB, `brave:search:${searchId}:trader`), 0, "limite do segmento devolvido quando o mensal recusa");
  env.BRAVE_MONTHLY_CAP = "900";
  let n = 0;
  const flaky = async () => { n++; return new Response("{}", { status: 503 }); };
  const web = () => wd.foreignWebSearch(req({ segment: "trader" }), env, admin, "rid", searchId, { fetch: flaky, siteFetch: sites({}), now: () => AT });
  await assert.rejects(web(), (e) => e.code === "web_search_unavailable" && /contada no orçamento/.test(e.message));
  await assert.rejects(web(), (e) => e.code === "web_search_unavailable");
  await assert.rejects(web(), (e) => e.code === "web_search_scope_limit");
  assert.equal(n, 2, "a terceira tentativa não sai");
  assert.equal(segOf(await wd.foreignWebStatus(env, admin, searchId), "trader").allowed, true, "falha não conta como consulta feita");
});

test("executor único: sem a marca do executor a busca web fica desligada e não reserva nada", async (t) => {
  const { env, DB, searchId } = await world(t, { executor: false });
  env.BRAVE_SEARCH_API_KEY = "chave-presente-em-outro-processo";
  await freeSourcesRun(env, searchId);
  await assert.rejects(wd.foreignWebSearch(req({ segment: "trader" }), env, admin, "rid", searchId, { fetch: brave([]), siteFetch: sites({}) }), (e) => e.code === "web_search_not_configured");
  assert.equal(usedRow(DB), 0);
});

const DE = (name, extra = "") => `${name} · Hafenstraße 1, 20457 Hamburg, Deutschland. ${extra}`;
const SITES = {
  "https://alfa.invalid/impressum": page(DE("Kaffeeimport Alfa GmbH", "Registergericht Hamburg HRB 99001. USt-IdNr.: DE123456789")),
  "https://alfa.invalid/": page(DE("Kaffeeimport Alfa", "Rohkaffee-Großhandel: wir importieren Rohkaffee aus Brasilien und Äthiopien für Röstereien.")),
  "https://grupo.invalid/": page(DE("Grupo Kaffee Handel GmbH", "Großhandel mit Rohkaffee.")),
  "https://ohne.invalid/": page(DE("Ohne Rechtsform", "Großhandel mit Rohkaffee.")),
  "https://down.invalid/": "down",
  "https://bestand.invalid/": page(DE("Bestand Kaffee GmbH", "USt-IdNr.: DE999999999. Großhandel mit Rohkaffee.")),
  "https://frgruppe.invalid/": page(DE("Frgruppe Kaffee GmbH", "Großhandel mit Rohkaffee.")),
};
const RESULTS = [
  r("Resultado de busca Alfa (não gravar)", "https://alfa.invalid/produkte/rohkaffee?ref=busca"),
  r("Grupo", "https://grupo.invalid/x"), r("Ohne", "https://ohne.invalid/"), r("Down", "https://down.invalid/"),
  r("Bestand", "https://bestand.invalid/"), r("FR", "https://frgruppe.invalid/"),
  r("Verzeichnis", "https://www.europages.de/unternehmen/kaffee.html"), r("News", "https://kaffee-news.invalid/news/1"),
];

test("conferência automática e registro em lote: só o domínio vem da busca; identidade ambígua, outro país e falta de razão social vão para revisão; mesmo identificador relaciona sem alterar o cadastro", async (t) => {
  const { env, api, DB, searchId } = await world(t);
  await freeSourcesRun(env, searchId);
  // Cadastros existentes (fictícios): um com o mesmo site do grupo; um com o mesmo IVA e outra commodity confirmada;
  // um em outro país com o mesmo domínio.
  const mk = (legalName, countryCode, extra = {}) => api("/api/companies", "POST", { legalName, countryCode, sourceLabel: "Teste (fictício)", ...extra }).then((x) => x.data.id);
  const grupo = await mk("Grupo Kaffee Holding GmbH (fictícia)", "DE");
  DB.raw.prepare("UPDATE companies SET website='https://grupo.invalid/' WHERE id=?").run(grupo);
  const bestand = await mk("Bestand Kaffee GmbH", "DE", { registrationId: "DE999999999", registrationIdType: "VAT" });
  DB.raw.prepare("UPDATE companies SET website='https://outro-site.invalid/' WHERE id=?").run(bestand);
  DB.raw.prepare("INSERT INTO company_conditions(tenant_id,company_id,product_id,condition,status,updated_by) VALUES ('eag-internal',?,'product-03','buys_commodity','pending','system-admin')").run(bestand);
  const fr = await mk("Frgruppe SAS (fictícia)", "FR");
  DB.raw.prepare("UPDATE companies SET website='https://frgruppe.invalid/' WHERE id=?").run(fr);
  const before = DB.raw.prepare("SELECT legal_name,website,registration_id,registration_id_type,source_label FROM companies WHERE id=?").get(bestand);

  const deps = { fetch: brave(RESULTS), siteFetch: sites(SITES), now: () => AT };
  const res = await wd.foreignWebSearch(req({ segment: "trader" }), env, admin, "rid", searchId, deps);
  assert.deepEqual(res.noise, { directory: 1, news: 1 });
  const v = (host) => res.items.find((x) => x.host === host).verification;
  assert.equal(v("alfa.invalid").status, "ready", JSON.stringify(v("alfa.invalid").reasons));
  assert.deepEqual(v("alfa.invalid").legalName, { name: "Kaffeeimport Alfa GmbH", url: "https://alfa.invalid/impressum" });
  assert.deepEqual(v("alfa.invalid").ids.map((x) => `${x.type} ${x.id}`), ["HRB Hamburg 99001", "VAT DE123456789"]);
  assert.ok(v("alfa.invalid").pages.every((p) => !p.url.includes("ref=busca")), "o link profundo do resultado não é aberto");
  assert.match(v("grupo.invalid").reasons.join(" "), /mesmo site de empresa cadastrada/);
  assert.match(v("ohne.invalid").reasons.join(" "), /razão social não encontrada/);
  assert.equal(v("down.invalid").status, "unreachable");
  assert.equal(v("bestand.invalid").identity.decision, "same_company");
  assert.match(v("frgruppe.invalid").reasons.join(" "), /outro país/);
  assert.deepEqual(res.counts, { ready: 2, review: 3, unreachable: 1 });
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM foreign_search_candidates WHERE search_id=?").get(searchId).n, 0, "a busca não registra nada sozinha");

  // Lote: um envio com todos os domínios; só as sem pendência entram.
  const reg = (items) => wd.foreignWebRegister(req({ segment: "trader", items }), env, admin, "rid", searchId, deps);
  const out = await reg(res.items.map((x) => ({ origin: x.origin })));
  assert.deepEqual(out.counts, { registered: 1, linked: 1, review: 3, unreachable: 1, rejected: 0 });
  const alfa = DB.raw.prepare("SELECT * FROM companies WHERE website='https://alfa.invalid/'").get();
  assert.deepEqual([alfa.legal_name, alfa.registration_id_type, alfa.registration_id, alfa.source_url], ["Kaffeeimport Alfa GmbH", "VAT", "DE123456789", "https://alfa.invalid/impressum"]);
  assert.match(alfa.source_label, /lido pelo Compass/);
  assert.match(alfa.activity_text, /importadores e traders de café verde: ".*importieren Rohkaffee/);
  assert.equal(alfa.activity_source, "Site da própria empresa, lido pelo Compass em 2026-10-23 (domínio encontrado por busca web complementar): https://alfa.invalid/");
  const ev = DB.raw.prepare("SELECT * FROM evidence WHERE company_id=?").all(alfa.id);
  assert.ok(ev.length >= 1 && ev.every((e) => e.validation_status === "pending" && e.evidence_type === "self_declaration"), "declaração do site é sinal pendente");
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM company_conditions WHERE company_id=? AND status<>'pending'").get(alfa.id).n, 0, "nada confirmado");
  const dump = JSON.stringify(DB.raw.prepare("SELECT * FROM companies").all()) + JSON.stringify(DB.raw.prepare("SELECT * FROM evidence").all()) + JSON.stringify(DB.raw.prepare("SELECT * FROM foreign_search_sources").all()) + JSON.stringify(DB.raw.prepare("SELECT * FROM audit_log").all()) + JSON.stringify(DB.raw.prepare("SELECT * FROM foreign_search_candidates").all()) + JSON.stringify(DB.raw.prepare("SELECT * FROM buyer_profiles").all());
  assert.ok(!dump.includes("Resultado de busca") && !dump.includes("ref=busca") && !dump.includes("não deve ser gravada"), "nada do resultado da busca é gravado");
  // Mesmo IVA: relação com o café, cadastro e outra commodity intactos.
  assert.deepEqual(DB.raw.prepare("SELECT legal_name,website,registration_id,registration_id_type,source_label FROM companies WHERE id=?").get(bestand), before);
  assert.deepEqual(DB.raw.prepare("SELECT product_id,status FROM company_conditions WHERE company_id=? AND condition='buys_commodity' ORDER BY product_id").all(bestand).map((x) => `${x.product_id}:${x.status}`), ["product-03:pending", "product-05:pending"]);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM contact_products").get().n, 0, "nenhum decisor criado ou transferido");
  // Revisão por exceção: só as pendências pedem decisão, com motivo.
  await assert.rejects(reg([{ origin: "https://grupo.invalid/", review: { decision: "new" } }]), (e) => e.code === "invalid_field");
  const g2 = await reg([{ origin: "https://grupo.invalid/", review: { decision: "new", note: "Aviso legal mostra outra pessoa jurídica do grupo (fictício)" } }]);
  assert.equal(g2.counts.registered, 1);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM companies WHERE website='https://grupo.invalid/'").get().n, 2, "mesmo domínio, duas empresas: nada fundido");
  const o2 = await reg([{ origin: "https://ohne.invalid/", review: { decision: "new", legalName: "Ohne Rechtsform Kaffee GmbH (fictícia)", note: "Razão social conferida no aviso legal (fictício)" } }]);
  assert.equal(o2.counts.registered, 1);
  const f2 = await reg([{ origin: "https://frgruppe.invalid/", review: { decision: "link", companyId: fr, note: "teste" } }]).catch((e) => e);
  assert.equal(f2.code, "company_other_country", "relação não passa de um país para outro");
});

test("perfis públicos: nome exato e termos locais; título é só possível correspondência; nada gravado; registro só com dados copiados do perfil", async (t) => {
  const { env, DB, api } = await world(t);
  const co = (await api("/api/companies", "POST", { legalName: "Kaffeehandel Beispiel GmbH", countryCode: "DE", sourceLabel: "Teste" })).data.id;
  const calls = [];
  const res = [
    { title: "Pessoa A – Einkauf – Kaffeehandel Beispiel | LinkedIn", url: "https://de.linkedin.com/in/pessoa-a", description: "Fictício" },
    { title: "Pessoa B – Supply Chain | LinkedIn", url: "https://de.linkedin.com/in/pessoa-b", description: "Früher: Kaffeehandel Beispiel" },
    { title: "Pessoa C – Vertrieb | LinkedIn", url: "https://de.linkedin.com/in/pessoa-c", description: "Outra empresa" },
    { title: "Kaffeehandel Beispiel | LinkedIn", url: "https://de.linkedin.com/company/kaffeehandel-beispiel", description: "Página da empresa" },
  ];
  const out = await wd.companyPublicProfiles(req({}), env, admin, "rid", co, { fetch: brave(res, calls), now: () => AT });
  const q = decodeURIComponent(new URL(calls[0]).searchParams.get("q"));
  assert.match(q, /^site:linkedin\.com\/in "Kaffeehandel Beispiel" \(/);
  assert.match(q, /"Einkauf"/);
  assert.deepEqual(out.counts, { possibleMatch: 1, inconclusive: 1, noMatch: 1 });
  assert.ok(out.items.find((x) => x.match === "inconclusive").uncertainties[0].includes("emprego anterior"));
  assert.match(out.notice, /copie dele/);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM person_candidates").get().n, 0);
  const add = (body) => addPerson(req({ name: "Pessoa A (copiada do perfil)", title: "Einkauf", sourceKind: "linkedin_manual", sourceUrl: "https://de.linkedin.com/in/pessoa-a", origin: "web_search", ...body }), env, admin, "rid", co);
  await assert.rejects(add({}), (e) => e.code === "original_page_not_verified");
  await assert.rejects(add({ verifiedOnOriginalPage: true, sourceUrl: "https://search.brave.com/x" }), (e) => e.code === "not_original_page");
  await add({ verifiedOnOriginalPage: true });
  const ppl = (await api(`/api/companies/${co}/people`)).data.people[0];
  assert.deepEqual([ppl.status, ppl.states.purchase, ppl.states.title], ["to_validate", "responsabilidade de compra pendente", "cargo não verificado"]);
});

test("rodada: lacuna por segmento da configuração; conferência automática; registro pela pesquisa assistida com a página lida pelo Compass", async (t) => {
  const { env, api, DB } = await world(t);
  const cfg = JSON.parse(readFileSync(new URL("../docs/implementation/rodadas/exemplos/soja-rio-verde-150km.json", import.meta.url), "utf8"));
  const blocked = (await api("/api/rounds", "POST", { name: "Rodada de teste (fictícia)", config: { ...cfg, id: "teste-web" } })).data.id;
  const st = await wd.roundWebStatus(env, admin, blocked);
  assert.ok(st.segments.length >= 1 && st.segments.every((g) => g.code === "free_sources_first"));
  const open = (await api("/api/rounds", "POST", { name: "Rodada só com a Receita (fictícia)", config: { ...cfg, id: "teste-web-2", sources: cfg.sources.filter((x) => x.id === "br-cnpj-ws") } })).data.id;
  const st2 = await wd.roundWebStatus(env, admin, open);
  const seg = st2.segments[0];
  assert.equal(seg.allowed, true);
  assert.equal(seg.basis, "nenhuma fonte gratuita cobre este segmento");
  const SITE = { "https://esmagadora.invalid/": page("Esmagadora Exemplo Ltda · CNPJ 11.222.333/0001-81 · Rio Verde, Goiás, Brasil. Esmagadora de soja em grão; compra de grãos dos produtores.") };
  const deps = { fetch: brave([r("Esmagadora (fictícia)", "https://esmagadora.invalid/x")]), siteFetch: sites(SITE), now: () => AT };
  const res = await wd.roundWebSearch(req({ segment: seg.key }), env, admin, "rid", open, deps);
  assert.equal(res.items[0].verification.legalName?.name, "Esmagadora Exemplo Ltda", JSON.stringify(res.items[0].verification));
  const out = await wd.roundWebRegister(req({ segment: seg.key, items: [{ origin: "https://esmagadora.invalid/" }] }), env, admin, "rid", open, deps);
  assert.equal(out.counts.registered, 1, JSON.stringify(out.results));
  const c = JSON.parse(DB.raw.prepare("SELECT payload_json FROM round_candidates WHERE round_id=?").get(open).payload_json);
  assert.deepEqual([c.name, c.registrationId, c.sources[0].url, c.hints.segment], ["Esmagadora Exemplo Ltda", "11222333000181", "https://esmagadora.invalid/", seg.key]);
  assert.equal(c.evidence[0].strength, "own_source");
  // Pesquisa assistida manual vinda da busca web continua exigindo a página original.
  const bad = await api(`/api/rounds/${open}/candidates`, "POST", { intake: "assisted", candidate: { name: "Manual (fictícia)", sourceUrl: "https://www.google.com/search?q=x", origin: "web_search", verifiedOnOriginalPage: true } });
  assert.equal(bad.data.error.code, "not_original_page");
});

test("país da entidade: menções a vários países, domínio e filiais são indício; só registro oficial ou endereço da própria entidade confirmam; sem confirmação, nada entra sozinho", async (t) => {
  const { env, DB, searchId } = await world(t);
  await freeSourcesRun(env, searchId);
  const MULTI = {
    // Fala de muitos países (mercados, filiais), sem endereço da entidade nem identificador: só indício.
    "https://mercados.invalid/": page("Mercados Kaffee GmbH · Großhandel mit Rohkaffee. Wir beliefern Kunden in Deutschland, Österreich, Italien, Spanien und Brasilien; Filialen in der Schweiz."),
    // Endereço da própria entidade em outro país (Áustria), embora atenda a Alemanha: conflito.
    "https://wien.invalid/": page("Wien Kaffee GmbH · Ringstraße 1, 1010 Wien, Österreich. Großhandel mit Rohkaffee, Lieferung nach Deutschland."),
    // IVA de outro país: conflito, mesmo com domínio .de.
    "https://kaffee-at.de/": page("Alpen Kaffee GmbH · Großhandel mit Rohkaffee in Deutschland. UID / USt-IdNr.: ATU12345678"),
    // Endereço da entidade na Alemanha logo depois da razão social: confirmado.
    "https://hafen.invalid/": page("Hafen Kaffee GmbH · Kaiserkai 5, 20457 Hamburg, Deutschland. Großhandel mit Rohkaffee; wir beliefern auch Österreich und Italien."),
  };
  const deps = { fetch: brave(Object.keys(MULTI).map((u) => r("x", u))), siteFetch: sites(MULTI), now: () => AT };
  const res = await wd.foreignWebSearch(req({ segment: "trader" }), env, admin, "rid", searchId, deps);
  const v = (host) => res.items.find((x) => x.host === host).verification;
  assert.equal(v("mercados.invalid").country.status, "indicated");
  assert.match(v("mercados.invalid").reasons.join(" "), /país da entidade não confirmado/);
  assert.equal(v("wien.invalid").country.status, "conflict");
  assert.match(v("wien.invalid").country.basis, /AT/);
  assert.equal(v("kaffee-at.de").country.status, "indicated", "IVA e domínio não comprovam o país da entidade");
  assert.equal(v("hafen.invalid").country.status, "confirmed");
  assert.equal(v("hafen.invalid").status, "ready");
  const out = await wd.foreignWebRegister(req({ segment: "trader", items: res.items.map((x) => ({ origin: x.origin })) }), env, admin, "rid", searchId, deps);
  assert.deepEqual([out.counts.registered, out.counts.review], [1, 3], "só a confirmada entra; as demais aguardam decisão");
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM companies WHERE country_code='DE' AND website IN ('https://mercados.invalid/','https://wien.invalid/','https://kaffee-at.de/')").get().n, 0);
});

test("registro de comércio alemão: identidade por tipo + tribunal + número; mesmo número em outro tribunal ou sem tribunal não funde; cadastros preservados", async (t) => {
  const { env, api, DB, searchId } = await world(t);
  await freeSourcesRun(env, searchId);
  const mk = (legalName, registrationId) => api("/api/companies", "POST", { legalName, countryCode: "DE", sourceLabel: "Teste (fictício)", registrationId, registrationIdType: "HRB" }).then((x) => x.data.id);
  const nord = await mk("Nord Kaffee GmbH", "Hamburg 12345");
  const sued = await mk("Süd Kaffee GmbH", "12345"); // cadastro antigo sem o tribunal
  const before = DB.raw.prepare("SELECT id,legal_name,registration_id,registration_id_type,website FROM companies ORDER BY id").all();
  const addr = (city, plz) => `Straße 1, ${plz} ${city}, Deutschland.`;
  const HR = {
    "https://nord.invalid/": page(`Nord Kaffee GmbH · ${addr("Hamburg", "20457")} Amtsgericht Hamburg HRB 12345. Großhandel mit Rohkaffee.`),
    "https://muenchen.invalid/": page(`Isar Kaffee GmbH · ${addr("München", "80331")} Registergericht: Amtsgericht München, HRB 12345. Großhandel mit Rohkaffee.`),
    "https://ohnegericht.invalid/": page(`Süd Kaffee GmbH · ${addr("Stuttgart", "70173")} Handelsregister HRB 12345. Großhandel mit Rohkaffee.`),
    "https://umbenannt.invalid/": page(`Neuer Name Kaffee GmbH · ${addr("Hamburg", "20457")} HRB 12345, Amtsgericht Hamburg. Großhandel mit Rohkaffee.`),
  };
  const deps = { fetch: brave(Object.keys(HR).map((u) => r("x", u))), siteFetch: sites(HR), now: () => AT };
  const res = await wd.foreignWebSearch(req({ segment: "trader" }), env, admin, "rid", searchId, deps);
  const v = (host) => res.items.find((x) => x.host === host).verification;
  assert.deepEqual(v("nord.invalid").ids.find((x) => x.type === "HRB"), { type: "HRB", id: "Hamburg 12345", court: "Hamburg", number: "12345", url: "https://nord.invalid/" });
  assert.equal(v("nord.invalid").identity.decision, "same_company", "tipo, tribunal e número iguais");
  assert.equal(v("nord.invalid").identity.companyId, nord);
  assert.equal(v("muenchen.invalid").identity.decision, "new", "mesmo número em outro tribunal é outra empresa");
  assert.equal(v("ohnegericht.invalid").ids.find((x) => x.type === "HRB").incomplete, true);
  assert.equal(v("ohnegericht.invalid").identity.decision, "ambiguous", "sem tribunal não compara; razão social igual fica para revisão");
  assert.equal(v("umbenannt.invalid").identity.decision, "ambiguous", "mesmo tribunal e número com razão social diferente: conferir");
  const out = await wd.foreignWebRegister(req({ segment: "trader", items: res.items.map((x) => ({ origin: x.origin })) }), env, admin, "rid", searchId, deps);
  assert.deepEqual([out.counts.linked, out.counts.registered, out.counts.review], [1, 1, 2]);
  const isar = DB.raw.prepare("SELECT registration_id,registration_id_type FROM companies WHERE website='https://muenchen.invalid/'").get();
  assert.deepEqual({ ...isar }, { registration_id: "München 12345", registration_id_type: "HRB" }, "nova empresa guarda tribunal e número");
  for (const b of before) assert.deepEqual(DB.raw.prepare("SELECT id,legal_name,registration_id,registration_id_type,website FROM companies WHERE id=?").get(b.id), b, "cadastros existentes intactos");
  assert.ok(sued);
});

test("consulta registrada (tipo, custo, chamadas) e falhas da Brave: 402 sem crédito e erro do provedor viram falha registrada, nunca lista vazia", async (t) => {
  const { env, DB, searchId } = await world(t);
  await freeSourcesRun(env, searchId);
  await wd.foreignWebSearch(req({ segment: "trader" }), env, admin, "rid", searchId, { fetch: brave([r("Sem site", "https://www.europages.de/x")]), siteFetch: sites({}), now: () => AT });
  const src = DB.raw.prepare("SELECT * FROM foreign_search_sources WHERE source_label=? ORDER BY recorded_at").get(wd.WEB_LABEL);
  assert.deepEqual([src.source_kind, src.api_calls, src.cost_usd, src.result_count], ["web_research", 1, 0.005, 1]);
  assert.match(src.query_text, /Rohkaffee Import Großhandel \(país DE, idioma de\)/);
  const nb = await world(t);
  await freeSourcesRun(nb.env, nb.searchId);
  await assert.rejects(wd.foreignWebSearch(req({ segment: "trader" }), nb.env, admin, "rid", nb.searchId, { fetch: async () => new Response("{}", { status: 402 }), siteFetch: sites({}), now: () => AT }), (e) => e.code === "web_search_no_balance");
  assert.equal(nb.DB.raw.prepare("SELECT COUNT(*) n FROM foreign_search_sources WHERE source_label=? AND note LIKE 'FALHA:%'").get(wd.WEB_LABEL).n, 1);
});
