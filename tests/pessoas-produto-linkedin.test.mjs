// Pessoa registrada pelo LinkedIn manual: o perfil fica no contato e o produto mostra a autoridade só onde confirmada.
import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/db.mjs";

test("aceite preserva o perfil público do LinkedIn e a lista mostra produto e poder de compra por produto", async (t) => {
  const ctx = setup(); t.after(ctx.close);
  const { api, DB } = ctx;
  const companyId = (await api("/api/companies", "POST", { legalName: "Gama Insumos (teste)", countryCode: "DE", sourceLabel: "Cenário fictício" })).data.id;
  const add = await api(`/api/companies/${companyId}/people`, "POST", { name: "Dora Teste", title: "Head of Procurement", sourceKind: "linkedin_manual", sourceUrl: "https://www.linkedin.com/in/dora-teste-ficticia?trk=x" });
  assert.equal(add.status, 201, JSON.stringify(add.data));
  const acc = await api(`/api/companies/${companyId}/people/${add.data.id}/accept`, "POST", { productId: "product-05" });
  assert.ok(acc.status < 300, JSON.stringify(acc.data));
  let p = (await api(`/api/companies/${companyId}/people`)).data.people[0];
  assert.equal(p.linkedin, "https://www.linkedin.com/in/dora-teste-ficticia", "só o endereço do perfil, sem parâmetros de rastreio");
  assert.deepEqual(p.products.map((x) => [x.productId, x.authorityConfirmed]), [["product-05", false]]);
  assert.match(p.employerNote, /segundo a fonte/);
  const detail = (await api(`/api/companies/${companyId}`)).data;
  assert.equal(detail.contacts[0].linkedinUrl, "https://www.linkedin.com/in/dora-teste-ficticia");
  const demandId = crypto.randomUUID();
  DB.raw.prepare("INSERT INTO demands(id,tenant_id,company_id,commodity,product_id,created_by) VALUES (?,?,?,?,?,?)").run(demandId, "eag-internal", companyId, "coffee", "product-05", "system-admin");
  const v = await api(`/api/companies/${companyId}/contact-verifications`, "POST", { contactId: acc.data.contactId, demandId, type: "decision_authority", status: "confirmed", method: "Confirmado pela pessoa (teste)", sourceReference: "Registro fictício" });
  assert.ok(v.status < 300, JSON.stringify(v.data));
  p = (await api(`/api/companies/${companyId}/people`)).data.people[0];
  assert.equal(p.products[0].authorityConfirmed, true);
});

test("fonte que não é perfil do LinkedIn não vira LinkedIn do contato", async (t) => {
  const ctx = setup(); t.after(ctx.close);
  const { api } = ctx;
  const companyId = (await api("/api/companies", "POST", { legalName: "Delta Grãos (teste)", countryCode: "DE", sourceLabel: "Cenário fictício" })).data.id;
  for (const [n, [sourceKind, sourceUrl]] of [["company_site", "https://www.linkedin.com/in/alguem"], ["linkedin_manual", "https://evil.invalid/linkedin.com/in/x"], ["linkedin_manual", "https://www.linkedin.com/company/delta"]].entries()) {
    const add = await api(`/api/companies/${companyId}/people`, "POST", { name: `Pessoa ${["Um", "Dois", "Três"][n]}`, title: "Einkauf", sourceKind, sourceUrl });
    assert.equal(add.status, 201, JSON.stringify(add.data));
    await api(`/api/companies/${companyId}/people/${add.data.id}/accept`, "POST", {});
  }
  const people = (await api(`/api/companies/${companyId}/people`)).data.people;
  assert.ok(people.every((p) => p.linkedin === null), JSON.stringify(people.map((p) => p.linkedin)));
  assert.ok(people.every((p) => p.products.length === 0));
});
