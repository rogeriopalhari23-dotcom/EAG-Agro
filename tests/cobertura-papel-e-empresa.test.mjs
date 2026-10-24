// Cobertura por papel comercial e identidade do limite por empresa — testes SIMULADOS (empresas fictícias, domínios
// .invalid, Brave e fontes falsas; nada sai para a rede).
import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/db.mjs";
import { sources, keepCountries, tradeParams, driver } from "./helpers/trade.mjs";
import { roundCoverage, segmentRole } from "../src/rodada/coverage.js";
import { discover } from "../src/discovery.js";
import * as wd from "../src/web-discovery.js";

const lvl = (status) => ({ status });
const est = (key, { root = key, assessment, status = "discovery", site = `https://${key}.invalid` } = {}) => ({
  est_key: key,
  state: { input: { key, root, hints: { segment: "x", website: site }, evidence: [{ kind: "activity_code", strength: "directory", url: `https://registro.invalid/${key}`, quote: "atividade (fictício)" }], sources: [{ id: "assisted", mode: "assisted", ref: `https://${key}.invalid/`, url: `https://${key}.invalid/` }] } },
  result: { key, segment: null, status, reasons: [], provisional: false, lookup: { status: "fetched" }, assessment },
});
const consumer = { commodityUse: lvl("indication"), trade: lvl("none"), resale: lvl("none"), role: "unknown" };
const trader = { commodityUse: lvl("none"), trade: lvl("proved"), resale: lvl("none"), role: "trader" };
const both = { commodityUse: lvl("proved"), trade: lvl("proved"), resale: lvl("none"), role: "trader" };
// Cada estabelecimento entra nos segmentos pelas candidatas brutas (fonte → segmento).
const cand = (key, segment) => ({ created_at: "2026-10-01T00:00:00.000Z", payload: { hints: { segment }, sources: [{ id: "assisted", mode: "assisted", ref: `https://${key}.invalid/`, url: `https://${key}.invalid/` }] } });

test("rodada: o papel exigido é do segmento — trader fora do consumo, dentro do comércio; dois papéis com fundamento próprio contam uma vez em cada", () => {
  const segments = [{ key: "torrefacao", role: segmentRole({ label: "torrefação" }) }, { key: "importadores", role: segmentRole({ label: "importadores", role: "trader" }) }];
  assert.deepEqual(segments.map((s) => s.role), ["consumer", "trader"]);
  const establishments = [
    ...["t1", "t2", "t3", "t4", "t5", "t6"].map((k) => est(k, { assessment: consumer })), // seis torrefações
    est("tr1", { assessment: trader, status: "separated" }), // trader puro
    est("dual", { assessment: both, status: "separated" }), // torra e importa, com evidência das duas atividades
  ];
  const candidates = [
    ...["t1", "t2", "t3", "t4", "t5", "t6"].map((k) => cand(k, "torrefacao")),
    cand("tr1", "torrefacao"), cand("tr1", "importadores"), // declarado nos dois segmentos, mas só é trader
    cand("dual", "torrefacao"), cand("dual", "importadores"),
  ];
  const r = roundCoverage({ segments, candidates, establishments, min: 5, lastRunAt: "2026-10-02T00:00:00.000Z" });
  assert.equal(r.torrefacao.pertinentCompanies, 7, "6 torrefações + a empresa de dois papéis; o trader puro não conta");
  assert.equal(r.torrefacao.counts.other_role, 1);
  assert.equal(r.importadores.pertinentCompanies, 2, "trader puro e a empresa de dois papéis, uma vez cada");
  assert.equal(r.importadores.covered, false, "seis torrefações não cobrem importadores");
  // Comércio exige fundamento de comércio: torrefação declarada no segmento de importadores não conta.
  const r2 = roundCoverage({ segments, candidates: [cand("t1", "importadores")], establishments: [est("t1", { assessment: consumer })], min: 5, lastRunAt: "2026-10-02T00:00:00.000Z" });
  assert.deepEqual([r2.importadores.pertinentCompanies, r2.importadores.counts.other_role], [0, 1]);
});

async function world(t) {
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
  Object.assign(ctx.env, { WEB_SEARCH_EXECUTOR: "1", BRAVE_SEARCH_API_KEY: "chave-de-teste" });
  return { ...ctx, searchId: s.id };
}
const req = (body = {}) => new Request("https://x/api", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const admin = { tenant_id: "eag-internal", id: "system-admin", role: "admin" };

test("radar internacional: a mesma empresa por duas fontes conta uma vez no segmento; o papel de trader conta no segmento de importadores", async (t) => {
  const { env, DB, searchId } = await world(t);
  const node = (i, site) => ({ type: "node", id: 500 + i, tags: { name: `Rösterei ${i} (fictícia)`, craft: "coffee_roaster", website: site } });
  await discover(req({ source: "osm" }), env, admin, "rid", searchId, { fetch: async () => new Response(JSON.stringify({ elements: [0, 1, 2].map((i) => node(i, `https://roesterei-${i}.invalid`)) }), { status: 200 }) });
  // As mesmas três torrefações também vieram do diretório da associação (validadas), e uma delas também importa.
  const run = DB.raw.prepare("SELECT id FROM foreign_search_sources WHERE search_id=? LIMIT 1").get(searchId).id;
  const ins = DB.raw.prepare("INSERT INTO discovery_candidates(id,search_id,run_id,source,external_id,role,name,website,record_url,validated_at,activity_label) VALUES (?,?,?,'de_coffee_assoc',?,?,?,?,'https://kv.invalid',?,'membro do Deutscher Kaffeeverband')");
  for (const i of [0, 1, 2]) ins.run(`kv${i}`, searchId, run, `kv-${i}`, "processor", `Rösterei ${i} (fictícia)`, `https://www.roesterei-${i}.invalid/`, "2026-10-20T00:00:00.000Z");
  ins.run("kvtr", searchId, run, "kv-tr", "trader", "Rösterei 0 Import (fictícia)", "https://roesterei-0.invalid/", "2026-10-20T00:00:00.000Z");
  await discover(req({ source: "de_coffee_assoc" }), env, admin, "rid", searchId, { fetch: async () => new Response("x", { status: 503 }) }).catch(() => null);
  const st = await wd.foreignWebStatus(env, admin, searchId);
  const roaster = st.segments.find((g) => g.key === "roaster"), tr = st.segments.find((g) => g.key === "trader");
  assert.equal(roaster.pertinent, 3, "3 empresas, não 6 linhas");
  assert.equal(roaster.allowed, true, "contar duas vezes teria escondido a lacuna");
  assert.equal(tr.pertinent, 1, "o vínculo de importador tem fundamento próprio (papel trader no diretório)");
});

test("limite por empresa: identidade pelo cadastro — empresas distintas com contadores próprios; mesma empresa reconhecida ao recriar; produto não reinicia o limite", async (t) => {
  const k = (c) => wd.companyScope(c);
  // Nome normalizado igual, razão social diferente: empresas distintas.
  assert.notEqual(await k({ country_code: "DE", legal_name: "Alfa Kaffee GmbH" }), await k({ country_code: "DE", legal_name: "Alfa Kaffee AG" }));
  assert.notEqual(await k({ country_code: "DE", legal_name: "Alfa Kaffee GmbH" }), await k({ country_code: "AT", legal_name: "Alfa Kaffee GmbH" }), "outro país, outra empresa");
  // CNPJ com ou sem máscara: a mesma empresa (regra do gatilho de identidade); registro de comércio inclui o tribunal.
  assert.equal(await k({ country_code: "BR", registration_id: "11.222.333/0001-81", registration_id_type: "CNPJ", legal_name: "X" }), await k({ country_code: "BR", registration_id: "11222333000181", registration_id_type: "cnpj", legal_name: "Outro nome" }));
  assert.notEqual(await k({ country_code: "DE", registration_id: "Hamburg 12345", registration_id_type: "HRB" }), await k({ country_code: "DE", registration_id: "München 12345", registration_id_type: "HRB" }));
  assert.ok(!(await k({ country_code: "DE", legal_name: "Alfa Kaffee GmbH" })).includes("product"), "produto e segmento não fazem parte da chave");

  const { env, api, DB } = await world(t);
  const brave = async () => Response.json({ web: { results: [] } });
  const mk = (legalName, website) => api("/api/companies", "POST", { legalName, countryCode: "DE", sourceLabel: "Teste (fictício)" }).then(async (x) => { if (website) DB.raw.prepare("UPDATE companies SET website=? WHERE id=?").run(website, x.data.id); return x.data.id; });
  const a = await mk("Alfa Kaffee GmbH", "https://grupo-compartilhado.invalid/");
  const b = await mk("Alfa Kaffee AG", "https://grupo-compartilhado.invalid/"); // nome parecido e mesmo domínio
  const prof = (id, body = {}) => wd.companyPublicProfiles(req(body), env, admin, "rid", id, { fetch: brave, now: () => "2026-10-24T12:00:00.000Z" });
  await prof(a, { productId: "product-05" });
  await prof(a, { productId: "product-03" }); // outra commodity: mesmo contador da empresa
  await prof(a);
  await assert.rejects(prof(a, { productId: "product-16" }), (e) => e.code === "web_search_scope_limit", "trocar produto não reinicia o limite");
  await prof(b); // empresa distinta: contador próprio, mesmo com nome parecido e domínio compartilhado
  // Recriar a empresa (ex.: banco da prévia reiniciado): mesma razão social exata → mesmo contador.
  DB.raw.prepare("DELETE FROM companies WHERE id=?").run(a);
  const a2 = await mk("Alfa Kaffee GmbH");
  assert.notEqual(a2, a);
  await assert.rejects(prof(a2), (e) => e.code === "web_search_scope_limit");
  // Limites simultâneos: o total mensal também barra, mesmo com o contexto da empresa livre.
  const c = await mk("Gamma Kaffee GmbH");
  env.BRAVE_MONTHLY_CAP = String(DB.raw.prepare("SELECT used FROM provider_budget WHERE provider='brave'").get().used);
  await assert.rejects(prof(c), (e) => e.code === "web_search_budget_exhausted");
  assert.equal(DB.raw.prepare("SELECT used FROM provider_budget WHERE provider=?").get(await wd.companyScope({ country_code: "DE", legal_name: "Gamma Kaffee GmbH" }).then((s) => `brave:${s}`))?.used ?? 0, 0, "reserva do contexto devolvida só quando nenhuma chamada saiu (o mensal recusou antes)");
});
