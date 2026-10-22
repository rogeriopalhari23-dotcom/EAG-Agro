// Medição determinística das leituras de referência: nenhum serviço ou dado comercial real.
import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/db.mjs";
import { productCoverage } from "../src/destinations.js";

function world(t) {
  const ctx = setup(); t.after(ctx.close);
  const countries = new Map(["DEU", "CHL", "FRA"].map((iso3) => [iso3, { iso3 }]));
  const insert = ctx.DB.raw.prepare("INSERT INTO trade_list_versions(id,kind,iso3,reference_month,classification_json,params_json,status,started_at) VALUES (?,?,?,'2026-10',?,'{}','complete','2026-10-22')");
  insert.run("2026-10", "monthly", null, JSON.stringify({ chapters: ["09", "12"] }));
  for (const iso3 of countries.keys()) {
    const vid = `2026-10-manual-${iso3}`;
    insert.run(vid, "manual", iso3, JSON.stringify({ chapters: ["09", "12"] }));
    ctx.DB.raw.prepare("INSERT INTO trade_list_current(iso3,source,version_id,r2_key,content_sha256,updated_at) VALUES (?,'comtrade',?,?,?,'2026-10-22')").run(iso3, vid, `fixture/${iso3}`, iso3);
    ctx.DB.raw.prepare("INSERT INTO trade_country_summary(content_sha256,period_months,iso3,source,version_id,state,period_from,period_to,hs6_json) VALUES (?,0,?,'comtrade',?,'purchase_identified','2025','2025',?)").run(iso3, iso3, vid, JSON.stringify({ "090111": 100, "120190": 80 }));
  }
  const calls = [];
  let hs = ["090111"];
  ctx.env.FILES = { get: async (key) => {
    calls.push(key);
    return key === "trade-ref/2026-10/hs6-blocks.json" ? { text: async () => JSON.stringify({ blocks: [hs] }) } : null;
  } };
  const query = () => productCoverage(ctx.env, { products: [{ id: "coffee", display_name: "Café" }, { id: "soy", display_name: "Soja" }], hsOf: new Map([["coffee", new Set(["090111"])], ["soy", new Set(["120190"])]]), months: 12, countries, comtradeMinYear: 2022 });
  return { ...ctx, calls, query, setCodes: (v) => { hs = v; } };
}

test("cobertura lê cada referência R2 uma vez por requisição, mesmo com vários países, produtos e referências ausentes", async (t) => {
  const w = world(t);
  const first = await w.query();
  assert.equal(first[0].bySource.comtrade.counts.positive, 3);
  assert.equal(first[1].bySource.comtrade.counts.not_consulted, 3);
  assert.equal(w.calls.length, 4, "três referências manuais ausentes e uma mensal compartilhada, em vez de seis leituras");
  assert.equal(new Set(w.calls).size, w.calls.length);
  w.setCodes(["090111", "120190"]);
  const next = await w.query();
  assert.equal(next[1].bySource.comtrade.counts.positive, 3, "requisição seguinte lê os dados novos, sem cache persistente");
  assert.equal(w.calls.length, 8);
});

test("referência ausente ou indisponível não é buscada repetidamente dentro da mesma consulta", async (t) => {
  const w = world(t);
  const calls = [];
  w.env.FILES.get = async (key) => { calls.push(key); throw new Error("R2 indisponível (simulado)"); };
  const result = await w.query();
  assert.equal(calls.length, 4);
  assert.equal(result.length, 2, "mantém o comportamento de cobertura já existente; não inventa dados");
});
