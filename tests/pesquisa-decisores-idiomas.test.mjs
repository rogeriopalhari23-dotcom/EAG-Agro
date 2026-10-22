// Pesquisa assistida de compradores: idioma do mercado + inglês + cargo da commodity. Só monta links; nada é consultado.
import test from "node:test";
import assert from "node:assert/strict";
import { assistedLinks } from "../src/people-search.js";

const keywords = (country, opts) => new URL(assistedLinks({ country_code: country, trade_name: "Beta Foods" }, opts).find((x) => x.url.startsWith("https://www.linkedin.com/")).url).searchParams.get("keywords");

test("principais mercados usam o termo local de compras junto com o inglês", () => {
  for (const [country, local] of [["JP", "調達"], ["CN", "采购"], ["KR", "구매"], ["SA", "مشتريات"], ["EG", "مشتريات"], ["TR", "satın alma"], ["VN", "thu mua"], ["ID", "pengadaan"], ["PL", "zakupy"]]) {
    const q = keywords(country);
    assert.ok(q.includes(local), `${country}: ${q}`);
    assert.ok(q.includes('"procurement"'), `${country}: inglês complementar`);
  }
});

test("Magrebe e países bilíngues combinam árabe/francês ou os idiomas oficiais", () => {
  const ma = keywords("MA");
  assert.ok(ma.includes("مشتريات") && ma.includes("achats"));
  const ch = keywords("CH");
  assert.ok(ch.includes("Einkauf") && ch.includes("achats") && ch.includes("acquisti"));
});

test("cargo de comprador da commodity entra só quando a empresa tem a commodity; produto desconhecido não inventa termo", () => {
  assert.ok(keywords("DE", { commodities: ["coffee"] }).includes('"green coffee buyer"'));
  assert.ok(keywords("PH", { commodities: ["corn"] }).includes('"grain buyer"'));
  assert.ok(!keywords("DE").includes("green coffee"));
  assert.equal(keywords("DE", { commodities: ["inexistente"] }), keywords("DE"));
});

test("país sem regra de idioma fica com inglês; sem CEO ou direção", () => {
  const q = keywords("NG");
  assert.match(q, /"purchasing" OR "procurement" OR "buyer" OR "sourcing"/);
  assert.doesNotMatch(q, /CEO|director|diretor/i);
});
