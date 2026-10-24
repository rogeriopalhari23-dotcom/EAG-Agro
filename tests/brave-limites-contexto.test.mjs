// Limites persistentes por contexto no diário da Brave — testes SIMULADOS. Os diários são arquivos TEMPORÁRIOS (o
// arquivo real de consumo nunca é lido nem alterado); Brave e fontes são falsas. Cobre: reinício, concorrência,
// diário corrompido, troca de mês, formato antigo preservado, chamada sem reserva, reserva não devolvida após falha,
// contexto estável quando a busca é recriada e lista de mercados intocada por falha ou resultado vazio da busca web.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openBraveLedger, ledgerBudget } from "../scripts/lib/brave-ledger.mjs";
import { setup } from "./helpers/db.mjs";
import { sources, keepCountries, tradeParams, driver } from "./helpers/trade.mjs";
import { discover } from "../src/discovery.js";
import * as wd from "../src/web-discovery.js";

const tempLedger = (t, content = { "2026-10": 30 }) => {
  const dir = mkdtempSync(join(tmpdir(), "compass-diario-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "uso.json");
  writeFileSync(file, JSON.stringify(content));
  return file;
};
const OCT = () => new Date("2026-10-24T12:00:00.000Z");

test("diário: contexto persiste entre reinícios; formato antigo preservado; corrupção bloqueia sem zerar; troca de mês", (t) => {
  const file = tempLedger(t);
  let l = openBraveLedger(file, { now: OCT });
  assert.deepEqual(l.reserve(), { month: "2026-10", used: 31 }, "sem contexto: retorno e formato de antes");
  assert.deepEqual(l.reserve({ scope: "busca:deu:product-05:trader", scopeLimit: 2 }), { month: "2026-10", used: 32, scopeUsed: 1 });
  l.close();
  l = openBraveLedger(file, { now: OCT }); // reinício
  assert.deepEqual(l.snapshot({ scope: "busca:deu:product-05:trader" }), { month: "2026-10", used: 32, scopeUsed: 1 });
  l.reserve({ scope: "busca:deu:product-05:trader", scopeLimit: 2 });
  const before = readFileSync(file, "utf8");
  assert.throws(() => l.reserve({ scope: "busca:deu:product-05:trader", scopeLimit: 2 }), (e) => e.code === "brave_ledger_scope_limit");
  assert.equal(readFileSync(file, "utf8"), before, "recusa não grava nada");
  const data = JSON.parse(before);
  assert.equal(data["2026-10"], 33, "o total do mês continua na raiz, como no formato existente");
  l.close();
  // Troca de mês: contexto e total começam do mês novo; o mês anterior fica como estava.
  l = openBraveLedger(file, { now: () => new Date("2026-11-01T00:00:01.000Z") });
  assert.deepEqual(l.reserve({ scope: "busca:deu:product-05:trader", scopeLimit: 2 }), { month: "2026-11", used: 1, scopeUsed: 1 });
  assert.equal(JSON.parse(readFileSync(file, "utf8"))._contextos["2026-10"]["busca:deu:product-05:trader"], 2);
  l.close();
  // Contexto corrompido: nada é reiniciado; o arquivo fica como estava.
  writeFileSync(file, JSON.stringify({ "2026-10": 33, _contextos: { "2026-10": { x: -1 } } }));
  const corrupt = readFileSync(file, "utf8");
  assert.throws(() => openBraveLedger(file, { now: OCT }), (e) => e.code === "brave_ledger_invalid");
  assert.equal(readFileSync(file, "utf8"), corrupt);
});

test("diário: um executor por arquivo; reservas simultâneas respeitam o limite do contexto; chamada sem reserva é recusada", async (t) => {
  const file = tempLedger(t);
  const l = openBraveLedger(file, { now: OCT });
  t.after(() => l.close());
  assert.throws(() => openBraveLedger(file, { now: OCT }), (e) => e.code === "brave_ledger_locked", "segundo executor recusado");
  const lb = ledgerBudget(l);
  const out = await Promise.all(Array.from({ length: 6 }, () => lb.budget.reserve({ scope: "rodada:br:corn:x:150km:feed_mill", scopeLimit: 2 })));
  assert.equal(out.filter((r) => r.ok).length, 2);
  assert.ok(out.filter((r) => !r.ok).every((r) => r.reason === "scope"));
  lb.takeReservation();
  lb.takeReservation();
  assert.throws(() => lb.takeReservation(), (e) => e.code === "brave_unreserved_call");
});

async function world(t, ledgerFile) {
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
  const req = (body = {}) => new Request("https://x/api", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
  const admin = { tenant_id: "eag-internal", id: "system-admin", role: "admin" };
  await discover(req({ source: "osm" }), ctx.env, admin, "rid", s.id, { fetch: async () => new Response(JSON.stringify({ elements: [] }), { status: 200 }) });
  await discover(req({ source: "de_coffee_assoc" }), ctx.env, admin, "rid", s.id, { fetch: async () => new Response("x", { status: 503 }) }).catch(() => null);
  let ledger = null, lb = null;
  if (ledgerFile) {
    ledger = openBraveLedger(ledgerFile, { now: OCT });
    lb = ledgerBudget(ledger);
    ctx.env.WEB_BUDGET = lb.budget;
    t.after(() => ledger.close());
  }
  const web = (fetchImpl) => wd.foreignWebSearch(req({ segment: "trader" }), ctx.env, admin, "rid", s.id, { fetch: async (u, i) => { lb?.takeReservation(); return fetchImpl(u, i); }, siteFetch: async () => { throw new TypeError("sem rede"); }, now: () => "2026-10-24T12:00:00.000Z" });
  return { ...ctx, searchId: s.id, web, ledger };
}

test("prévia reiniciada (banco novo, busca recriada com outro id): o limite do contexto continua no diário; falha não devolve a reserva", async (t) => {
  const file = tempLedger(t);
  const a = await world(t, file);
  await assert.rejects(a.web(async () => new Response("{}", { status: 503 })), (e) => e.code === "web_search_unavailable");
  await a.web(async () => Response.json({ web: { results: [] } }));
  assert.equal(JSON.parse(readFileSync(file, "utf8"))._contextos["2026-10"]["busca:deu:product-05:trader"], 2, "a falha também conta (não se sabe se chegou ao provedor)");
  a.ledger.close();
  const b = await world(t, file); // "reinício": D1 em memória novo, mesma busca recriada com outro id
  assert.notEqual(b.searchId, a.searchId);
  let called = false;
  await assert.rejects(b.web(async () => { called = true; return Response.json({ web: { results: [] } }); }), (e) => e.code === "web_search_scope_limit");
  assert.equal(called, false, "nada sai depois do limite");
  assert.equal(JSON.parse(readFileSync(file, "utf8"))["2026-10"], 32, "total do mês preservado e sem dupla contagem");
  assert.equal((await wd.budgetStatus(b.env, "2026-10-24T12:00:00.000Z")).used, 32, "tela lê o diário");
});

test("diário ausente ou corrompido: nenhuma consulta e nada zerado", async (t) => {
  const file = tempLedger(t);
  const a = await world(t, file);
  writeFileSync(file, "não é json");
  let called = false;
  await assert.rejects(a.web(async () => { called = true; return Response.json({ web: { results: [] } }); }), (e) => e.code === "web_budget_unavailable");
  assert.equal(called, false);
  assert.equal(readFileSync(file, "utf8"), "não é json", "o arquivo não é reescrito nem zerado");
});

test("sem diário (testes e demonstração): o D1 usa a mesma chave estável do contexto (país, produto e segmento), não o id da busca", async (t) => {
  const a = await world(t, null);
  await a.web(async () => new Response("{}", { status: 503 })).catch(() => null);
  await a.web(async () => Response.json({ web: { results: [] } }));
  const row = a.DB.raw.prepare("SELECT used FROM provider_budget WHERE provider=?").get("brave:busca:deu:product-05:trader");
  assert.equal(row.used, 2, "falha e sucesso contam no mesmo contexto");
  assert.equal(a.DB.raw.prepare("SELECT COUNT(*) n FROM provider_budget WHERE provider LIKE ?").get(`%${a.searchId}%`).n, 0, "nenhum limite preso ao id temporário");
});

test("falha ou resultado vazio da busca web não retira país da lista de mercados nem mexe em avaliações de mercado", async (t) => {
  const a = await world(t, null);
  const snap = () => JSON.stringify([a.DB.raw.prepare("SELECT COUNT(*) n FROM trade_country_summary").get(), a.DB.raw.prepare("SELECT * FROM market_assessments ORDER BY rowid").all()]);
  const before = snap();
  await a.web(async () => Response.json({ web: { results: [] } }));
  await a.web(async () => new Response("{}", { status: 503 })).catch(() => null);
  assert.equal(snap(), before);
});
