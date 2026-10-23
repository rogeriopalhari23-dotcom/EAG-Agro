// Regras da comparação reproduzível (scripts/lib/comparacao.mjs) — testes SIMULADOS com textos fictícios, sem rede.
import test from "node:test";
import assert from "node:assert/strict";
import { signals, levelOf, webEntities, consolidate, aggregate, markdown, countryOk } from "../scripts/lib/comparacao.mjs";

const page = (s) => `${s} ${"texto de preenchimento ".repeat(20)}`;

test("sinais por regra fixa, iguais para os dois métodos: país, atividade, uso, papel; site vazio é inconclusivo", () => {
  const s = signals({ iso2: "DE", commodity: "coffee", host: "roesterei.invalid", text: page("Kaffeerösterei in Hamburg, Deutschland. Wir rösten Rohkaffee. HRB 12345") });
  assert.deepEqual([s.country, s.activity, s.use, !!s.officialId], [true, true, true, true]);
  assert.equal(levelOf(s).level, "compatible");
  assert.equal(levelOf({ reach: false }).level, "inconclusive");
  const fora = signals({ iso2: "CL", commodity: "sugar", host: "trader.invalid", text: page("Sugar trader based in Paris, France") });
  assert.equal(levelOf(fora).level, "out_of_area", "país não confirmado não conta como compatível");
  assert.equal(countryOk("IT", "x.it", ""), true);
  assert.equal(countryOk("ES", "x.invalid", "Calle Mayor, Madrid, España"), true);
  const eq = signals({ iso2: "ES", commodity: "corn", host: "maquinas.invalid", text: page("Maquinaria y equipos agrícolas, España") });
  assert.equal(levelOf(eq).level, "irrelevant");
});

test("empresas únicas: mesmo site ou identificador oficial une; nome parecido não; diretórios e notícias ficam fora", () => {
  const { entities, noise } = webEntities([
    { title: "A", url: "https://a.invalid/x", host: "a.invalid", description: "" },
    { title: "A2", url: "https://a.invalid/y", host: "a.invalid", description: "" },
    { title: "Dir", url: "https://www.europages.de/x", host: "europages.de", description: "" },
  ]);
  assert.equal(entities.length, 1);
  assert.deepEqual(noise, { directory: 1 });
  const e = (key, methods, ids, extra = {}) => ({ key, methods: new Set(methods), ids: new Set(ids), level: "compatible", role: "final", ...extra });
  const U = consolidate([
    e("a.invalid", ["osm"], ["DE123456789"]),
    e("a-filial.invalid", ["brave"], ["DE123456789"], { buy: 1 }), // mesmo IVA → mesma empresa, duas unidades
    e("b.invalid", ["osm"], []),
    e("b-parecida.invalid", ["brave"], []), // nome parecido, sem identificador comum → empresa distinta
  ]);
  assert.equal(U.length, 3);
  const a = U.find((x) => x.key === "a.invalid");
  assert.deepEqual([a.units, a.buy, [...a.methods].sort().join("+")], [2, 1, "brave+osm"]);
  const t = aggregate(U);
  assert.deepEqual([t.unicasGratuito, t.unicasWeb, t.nosDois, t.compativeisSoGratuito, t.compativeisSoWeb], [2, 2, 1, 1, 1]);
  assert.equal(t.niveisWeb.compra, 1);
  assert.equal(t.niveisGratuito.importacaoDoBrasilComprovada, 0);
  const md = markdown([{ id: "par-ficticio", t, meta: { freeCalls: 2, webQueries: 1, freeMs: 1500, webCost: 0.005 } }]);
  assert.match(md, /\| par-ficticio \| 2 \| 2 \| 1 \|/);
  assert.ok(!md.includes("invalid"), "a tabela agregada não leva sites");
});
