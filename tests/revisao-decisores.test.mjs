// Regressões da revisão recebida em 22/10/2026. Dados fictícios, sem rede ou contato.
import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/db.mjs";
import { assistedLinks } from "../src/people.js";
import { decisorsFor } from "../src/decisors.js";

const tenant = "eag-internal";
async function world(t) {
  const ctx = setup(); t.after(ctx.close);
  const { api, DB } = ctx;
  const companyId = (await api("/api/companies", "POST", { legalName: "Empresa de teste da revisão", countryCode: "BR", sourceLabel: "Cenário fictício" })).data.id;
  const r = await api(`/api/companies/${companyId}/contacts`, "POST", { fullName: "Ana Teste", jobTitle: "Compradora", prospectRole: "decision_maker", productId: "product-03", sourceLabel: "Site fictício", sourceUrl: "https://teste.invalid/equipe" });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const contactId = r.data.id;
  const demands = {};
  for (const [product, commodity] of [["product-03", "corn"], ["product-05", "coffee"]]) {
    demands[product] = crypto.randomUUID();
    DB.raw.prepare("INSERT INTO demands(id,tenant_id,company_id,commodity,product_id,created_by) VALUES (?,?,?,?,?,?)").run(demands[product], tenant, companyId, commodity, product, "system-admin");
  }
  const verify = (type, status, productId = "product-03") => DB.raw.prepare("INSERT INTO contact_verifications(id,tenant_id,contact_id,demand_id,verification_type,status,method,verified_by,verified_at) VALUES (?,?,?,?,?,?,?,?,?)").run(crypto.randomUUID(), tenant, contactId, demands[productId], type, status, "Cenário fictício", "system-admin", "2026-10-22T12:00:00.000Z");
  const box = async (productId = null) => (await decisorsFor(ctx.env, tenant, [companyId], { productId })).get(companyId);
  const confirmed = async (extra = "") => (await api(`/api/companies?decisor=confirmado${extra}`)).data;
  return { ...ctx, companyId, contactId, verify, box, confirmed };
}

test("pesquisa de decisores usa cargos locais e inglês, sem supor que todo país estrangeiro é alemão", () => {
  for (const [country, word] of [["BR", "compras"], ["CL", "compras"], ["FR", "achats"], ["MQ", "achats"], ["DE", "Einkauf"], ["JP", "procurement"]]) {
    const links = assistedLinks({ country_code: country, trade_name: "Alfa Alimentos", website: "https://alfa.invalid" });
    const linkedIn = links.find((x) => x.url.startsWith("https://www.linkedin.com/search/"));
    const q = new URL(linkedIn.url).searchParams.get("keywords");
    assert.ok(q.includes(word), `${country}: ${q}`);
    assert.ok(q.includes('"Alfa Alimentos"'), "nome composto preservado");
    assert.match(q, /AND \(/, "empresa exigida em todos os cargos alternativos");
    if (!["DE"].includes(country)) assert.doesNotMatch(q, /Geschäftsführer|Beschaffung|Einkauf/);
    assert.doesNotMatch(q, /diretor|CEO|Geschäftsführer/, "direção não substitui compras");
    assert.ok(links.some((x) => new URL(x.url).searchParams.get("q")?.includes("site:linkedin.com/in")), "perfis públicos também têm pesquisa assistida");
  }
});

test("identidade confirmada sozinha não confirma autoridade de compra nem passa no filtro de decisores", async (t) => {
  const w = await world(t);
  w.verify("identity", "confirmed");
  assert.equal((await w.box()).summary.status, "identificado");
  assert.equal((await w.confirmed()).total, 0);
  w.verify("decision_authority", "confirmed");
  assert.equal((await w.box("product-03")).summary.status, "confirmado");
  assert.equal((await w.confirmed()).total, 1);
});

test("verificação mais recente prevalece, inclusive com a mesma data; pendência ou recusa não conservam confirmação antiga", async (t) => {
  const w = await world(t);
  w.verify("decision_authority", "confirmed");
  w.verify("decision_authority", "rejected");
  assert.equal((await w.box()).summary.status, "identificado");
  assert.equal((await w.confirmed()).total, 0);
  w.verify("decision_authority", "confirmed");
  w.verify("decision_authority", "pending");
  assert.equal((await w.box()).summary.status, "identificado");
  assert.equal((await w.confirmed()).total, 0);
});

test("confirmação e filtro de decisor respeitam o produto; vínculo sem comprovação não herda autoridade", async (t) => {
  const w = await world(t);
  w.verify("decision_authority", "confirmed", "product-03");
  const link = await w.api(`/api/contacts/${w.contactId}/products`, "POST", { productId: "product-05", role: "decision_maker", sourceLabel: "Vínculo de teste a confirmar" });
  assert.equal(link.status, 201, JSON.stringify(link.data));
  assert.equal((await w.box("product-03")).summary.status, "confirmado");
  assert.equal((await w.box("product-05")).summary.status, "identificado");
  assert.equal((await w.confirmed("&commodity=coffee")).total, 0);
  assert.equal((await w.confirmed("&commodity=corn")).total, 1);
});

test("candidata sem produto permanece visível para conferir, mas não conta como decisora de qualquer commodity", async (t) => {
  const w = await world(t);
  const r = await w.api(`/api/companies/${w.companyId}/people`, "POST", { name: "Bruna Exemplo", title: "Compras", sourceKind: "company_site", sourceUrl: "https://teste.invalid/equipe", relevance: "Compras publicadas, sem produto identificado" });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const p = (await w.box("product-05")).people.find((x) => x.kind === "candidate");
  assert.ok(p);
  assert.equal(p.buyer, false);
  assert.equal(p.productScope, "not_informed");
  assert.equal(p.status, "a validar");
});
