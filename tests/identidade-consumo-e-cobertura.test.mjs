// Continuidade da identidade no controle de consumo e precedência de identidade na cobertura internacional — testes
// SIMULADOS pelas rotas públicas (empresas fictícias, domínios .invalid, Brave falsa; diários em arquivos TEMPORÁRIOS;
// o arquivo real de consumo nunca é lido nem alterado).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setup } from "./helpers/db.mjs";
import { sources, keepCountries, tradeParams, driver } from "./helpers/trade.mjs";
import { openBraveLedger, ledgerBudget } from "../scripts/lib/brave-ledger.mjs";
import * as wd from "../src/web-discovery.js";

const NOW = () => new Date("2026-10-24T12:00:00.000Z");
const calls = { brave: 0 };
const brave = async (u, init) => (String(u).startsWith("https://api.search.brave.com/") ? (calls.brave++, Response.json({ web: { results: [] } })) : globalThis.__realFetch(u, init));
function base(t) {
  const ctx = setup();
  t.after(ctx.close);
  Object.assign(ctx.env, { WEB_SEARCH_EXECUTOR: "1", BRAVE_SEARCH_API_KEY: "chave-de-teste" });
  globalThis.__realFetch ??= globalThis.fetch;
  globalThis.fetch = brave;
  t.after(() => { globalThis.fetch = globalThis.__realFetch; });
  return ctx;
}
const mk = async (api, legalName, extra = {}) => (await api("/api/companies", "POST", { legalName, countryCode: "DE", sourceLabel: "Teste (fictício)", ...extra })).data.id;
const profiles = (api, id) => api(`/api/companies/${id}/public-profiles`, "POST", {});
function tempLedger(t, content) {
  const dir = mkdtempSync(join(tmpdir(), "compass-identidade-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "uso.json");
  writeFileSync(file, JSON.stringify(content));
  return file;
}
const withLedger = (ctx, t, file) => {
  const ledger = openBraveLedger(file, { now: NOW });
  const lb = ledgerBudget(ledger);
  ctx.env.WEB_BUDGET = lb.budget;
  globalThis.fetch = async (u, init) => { if (String(u).startsWith("https://api.search.brave.com/")) lb.takeReservation(); return brave(u, init); };
  t.after(() => { try { ledger.close(); } catch { /* já fechado no reinício */ } });
  return ledger;
};

test("D1: empresa usa parte da cota, recebe o registro oficial e continua só com o saldo (limite 3 por empresa)", async (t) => {
  const { api, DB } = base(t);
  const id = await mk(api, "Kaffeehaus Beispiel GmbH");
  assert.equal((await profiles(api, id)).status, 200);
  assert.equal((await profiles(api, id)).status, 200);
  // O cadastro recebe o identificador oficial (mesmo registro de empresa: a razão social continua a mesma).
  DB.raw.prepare("UPDATE companies SET registration_id='DE123456789',registration_id_type='VAT' WHERE id=?").run(id);
  assert.equal((await profiles(api, id)).status, 200, "resta uma consulta");
  const r = await profiles(api, id);
  assert.equal(r.status, 429);
  assert.equal(r.data.error.code, "web_search_scope_limit", "sem nova cota ao receber o registro");
  // Empresa distinta com nome parecido: contador próprio.
  assert.equal((await profiles(api, await mk(api, "Kaffeehaus Beispiel AG"))).status, 200);
});

test("sequência pela rota, com diário: 2 sem registro → registro → 3ª permitida esgota → 4ª 429 sem chamar a Brave nem consumir; reinício mantém", async (t) => {
  const file = tempLedger(t, { "2026-10": 30 });
  const nameKey = await wd.companyScope({ country_code: "DE", legal_name: "Mühle Beispiel GmbH" });
  const regKey = await wd.companyScope({ country_code: "DE", registration_id: "DE444555666", registration_id_type: "VAT" });
  const start = calls.brave;
  {
    const ctx = base(t);
    const ledger = withLedger(ctx, t, file);
    const id = await mk(ctx.api, "Mühle Beispiel GmbH");
    assert.deepEqual([(await profiles(ctx.api, id)).status, (await profiles(ctx.api, id)).status], [200, 200], "1ª e 2ª sem registro");
    ctx.DB.raw.prepare("UPDATE companies SET registration_id='DE444555666',registration_id_type='VAT' WHERE id=?").run(id);
    assert.equal((await profiles(ctx.api, id)).status, 200, "3ª, já com registro: usa a consulta que restava");
    assert.equal(calls.brave - start, 3);
    const before = readFileSync(file, "utf8");
    const r4 = await profiles(ctx.api, id);
    assert.deepEqual([r4.status, r4.data.error.code], [429, "web_search_scope_limit"], "4ª bloqueada");
    assert.equal(calls.brave - start, 3, "a 4ª não chama o provedor");
    assert.equal(readFileSync(file, "utf8"), before, "a 4ª não acrescenta consumo");
    const data = JSON.parse(before);
    // Reservas distintas: cada chamada incrementou uma única chave (2 pela razão social, 1 pelo registro).
    assert.deepEqual([data["2026-10"], data._contextos["2026-10"][nameKey], data._contextos["2026-10"][regKey], data._vinculos[nameKey]], [33, 2, 1, regKey]);
    ledger.close();
  }
  for (const extra of [{ registrationId: "DE444555666", registrationIdType: "VAT" }, {}]) {
    // Reinício da prévia (banco novo, mesmo diário): recriada com o registro, ou só com a razão social.
    const ctx = base(t);
    const ledger = withLedger(ctx, t, file);
    const before = readFileSync(file, "utf8");
    const r = await profiles(ctx.api, await mk(ctx.api, "Mühle Beispiel GmbH", extra));
    assert.deepEqual([r.status, r.data.error.code], [429, "web_search_scope_limit"]);
    assert.equal(calls.brave - start, 3);
    assert.equal(readFileSync(file, "utf8"), before);
    ledger.close();
  }
});

test("diário: histórico nas duas identificações somado sem dupla conta; vínculo persiste após reinício e renomeação; simultâneas; conflito exige conciliação", async (t) => {
  const nameKey = await wd.companyScope({ country_code: "DE", legal_name: "Röstwerk Beispiel GmbH" });
  const regKey = await wd.companyScope({ country_code: "DE", registration_id: "DE987654321", registration_id_type: "VAT" });
  // Histórico existente: 1 consulta pela razão social (antes do registro) e 1 já pelo registro, ainda sem vínculo.
  const file = tempLedger(t, { "2026-10": 40, _contextos: { "2026-10": { [nameKey]: 1, [regKey]: 1 } } });
  {
    const ctx = base(t);
    const ledger = withLedger(ctx, t, file);
    const id = await mk(ctx.api, "Röstwerk Beispiel GmbH", { registrationId: "DE987654321", registrationIdType: "VAT" });
    assert.equal((await profiles(ctx.api, id)).status, 200, "1 + 1 já usadas: resta uma");
    assert.equal((await profiles(ctx.api, id)).data.error.code, "web_search_scope_limit");
    const data = JSON.parse(readFileSync(file, "utf8"));
    assert.deepEqual([data["2026-10"], data._contextos["2026-10"][nameKey], data._contextos["2026-10"][regKey]], [41, 1, 2], "reserva só no registro; histórico da razão social preservado; total conta só a chamada feita");
    assert.equal(data._vinculos[nameKey], regKey, "vínculo gravado junto com a reserva");
    ledger.close(); // reinício: o executor libera o diário
  }
  {
    // Reinício (banco novo) e empresa recriada com o mesmo registro e outra razão social: o vínculo persistido segue valendo.
    const ctx = base(t);
    withLedger(ctx, t, file);
    const id = await mk(ctx.api, "Röstwerk Beispiel Handels GmbH", { registrationId: "DE987654321", registrationIdType: "VAT" });
    assert.equal((await profiles(ctx.api, id)).data.error.code, "web_search_scope_limit");
    // Simultâneas: empresa nova registrada, 5 pedidos ao mesmo tempo, limite 3.
    const other = await mk(ctx.api, "Bohnen Beispiel GmbH", { registrationId: "DE111222333", registrationIdType: "VAT" });
    const out = await Promise.all(Array.from({ length: 5 }, () => profiles(ctx.api, other)));
    assert.equal(out.filter((r) => r.status === 200).length, 3);
    // Conflito: a mesma razão social exata, agora com OUTRO registro — o vínculo anterior aponta para o primeiro.
    const before = readFileSync(file, "utf8");
    const id3 = await mk(ctx.api, "Röstwerk Beispiel GmbH", { registrationId: "DE555666777", registrationIdType: "VAT" });
    const c = await profiles(ctx.api, id3);
    assert.equal(c.status, 409);
    assert.equal(c.data.error.code, "web_identity_conflict");
    assert.equal(readFileSync(file, "utf8"), before, "conflito não grava nada");
  }
});

async function search(t) {
  const ctx = base(t);
  keepCountries(ctx.DB, ["DEU", "CHN"]);
  await tradeParams(ctx.api, { period_default_months: 12 });
  globalThis.fetch = globalThis.__realFetch;
  const d = driver(ctx.env, sources(), { at: "2026-10-10T12:00:00.000Z" });
  await d.start();
  await d.drain();
  const analysis = (await ctx.api("/api/country-analyses", "POST", { iso3: "DEU" })).data;
  const sel = await ctx.api(`/api/country-analyses/${analysis.id}/selections`, "POST", { items: [{ productId: "product-05", label: "Café", hs6: ["090111"] }] });
  const s = (await ctx.api(`/api/campaigns/${sel.data.campaigns[0].id}/foreign-search`, "POST", { confirm: true })).data;
  const src = crypto.randomUUID();
  ctx.DB.raw.prepare("INSERT INTO foreign_search_sources(id,search_id,source_label,source_kind,result_count,api_calls,cost_usd,recorded_by) VALUES (?,?,'OpenStreetMap (Overpass)','adapter',0,1,0,'system-admin')").run(src, s.id);
  ctx.DB.raw.prepare("INSERT INTO foreign_search_sources(id,search_id,source_label,source_kind,result_count,api_calls,cost_usd,recorded_by) VALUES (?,?,'Deutscher Kaffeeverband — Kaffeekontakte','adapter',0,1,0,'system-admin')").run(crypto.randomUUID(), s.id); // as duas fontes gratuitas já rodaram
  let n = 0;
  const add = ({ website, registry = null, source = "osm" }) => ctx.DB.raw.prepare("INSERT INTO discovery_candidates(id,search_id,run_id,source,external_id,role,name,website,record_url,activity_code,registry_id,registry_type,validated_at) VALUES (?,?,?,?,?,'processor',?,?,'https://registro.invalid','craft=coffee_roaster',?,?,?)")
    .run(`c${++n}`, s.id, src, source, `x${n}`, `Rösterei ${n} (fictícia)`, website, registry, registry ? "VAT" : null, "2026-10-20T00:00:00.000Z");
  const roaster = async () => (await ctx.api(`/api/foreign-searches/${s.id}/web-search`)).data.segments.find((g) => g.key === "roaster");
  return { add, roaster };
}

test("cobertura internacional: empresas distintas no site do grupo contam separadas; a mesma empresa em duas fontes conta uma vez; só site compartilhado fica ambíguo", async (t) => {
  const a = await search(t);
  a.add({ website: "https://grupo.invalid/", registry: "DE100000001" });
  a.add({ website: "https://grupo.invalid/", registry: "DE100000002" }); // outra empresa do grupo, mesmo site
  assert.deepEqual([(await a.roaster()).pertinent, (await a.roaster()).ambiguous], [2, 0]);
  a.add({ website: "https://www.grupo.invalid/", registry: "DE100000001", source: "de_coffee_assoc" }); // mesma empresa, outra fonte
  assert.equal((await a.roaster()).pertinent, 2);
  a.add({ website: "https://grupo.invalid/" }); // sem identificador no site do grupo: pode ser uma delas ou outra
  const g = await a.roaster();
  assert.deepEqual([g.pertinent, g.ambiguous], [2, 1]);
  assert.match(g.identityNote, /ainda não contam como empresas distintas. Próximo passo: conferir o registro oficial/);

  const b = await search(t);
  b.add({ website: "https://alfa.invalid/", registry: "DE200000001" });
  b.add({ website: "https://alfa.invalid/" }); // a mesma empresa, por outra fonte sem registro
  assert.deepEqual([(await b.roaster()).pertinent, (await b.roaster()).ambiguous], [1, 1], "conta uma vez; a outra linha fica ambígua, não vira segunda empresa");

  const c = await search(t);
  for (let i = 0; i < 6; i++) c.add({ website: "https://compartilhado.invalid/" }); // seis linhas, só o site em comum
  const gc = await c.roaster();
  assert.deepEqual([gc.pertinent, gc.ambiguous], [1, 5]);
  assert.equal(gc.allowed, true, "identidade presumida não declara cobertura: segue lacuna");
  assert.match(gc.basis, /^só 1 candidata\(s\) pertinente\(s\) com site neste segmento \(mínimo 5\)$/);
});
