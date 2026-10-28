// Exclusão de dados pessoais alcança a evidência por dimensão (0053, person_evidence) — revisão de 28/10/2026, achado A1.
// Pedido do titular e descarte da empresa pelas rotas reais; pessoas, empresas e sites fictícios (.example); leitor de site
// falso. Nada sai para a rede, nada é enviado.
import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/db.mjs";
import { memoryR2 } from "./helpers/trade.mjs";
import { researchCompany } from "../src/people.js";
import { identifierHash } from "../src/crypto.js";

const admin = { tenant_id: "eag-internal", id: "system-admin", role: "admin" };
const req = () => new Request("https://x/api", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
const page = (body) => `<html lang="de"><body>${body}</body></html>`;
const person = (name, email) => `<div><strong>${name}</strong><br>Leitung Einkauf Rohkaffee<br><a href="mailto:${email}">E-Mail</a></div>`;
const HOMONYM = "mesmo nome em outra empresa cadastrada";
const BRUNO_EMAIL = "b.beispiel@zwei.example";

// Duas empresas: na primeira, Bruno e Bruna (nomes parecidos, pessoas distintas); na segunda, outro Bruno Beispiel
// (homônimo). Cada pessoa tem página própria, com o nome no caminho.
async function world(t) {
  const ctx = setup();
  t.after(ctx.close);
  const { api, DB, env } = ctx;
  env.FILES = memoryR2();
  const sites = {
    "zwei.example/": page(`<a href="/team/bruno-beispiel">Team</a> <a href="/team/bruna-beispiel">Team</a>`),
    "zwei.example/team/bruno-beispiel": page(person("Bruno Beispiel", BRUNO_EMAIL)),
    "zwei.example/team/bruna-beispiel": page(person("Bruna Beispiel", "b.beispiel2@zwei.example")),
    "drei.example/": page(`<a href="/team/bruno-beispiel">Team</a>`),
    "drei.example/team/bruno-beispiel": page(person("Bruno Beispiel", "bruno@drei.example")),
  };
  const fetchSite = async (url) => {
    const u = new URL(url);
    const b = sites[`${u.hostname}${u.pathname}`];
    return b === undefined ? new Response("x", { status: 404, headers: { "content-type": "text/plain" } }) : new Response(b, { status: 200, headers: { "content-type": "text/html" } });
  };
  const mk = async (legalName, website) => {
    const id = (await api("/api/companies", "POST", { legalName, countryCode: "DE", sourceLabel: "Teste (fictício)" })).data.id;
    DB.raw.prepare("UPDATE companies SET website=? WHERE id=?").run(website, id);
    DB.raw.prepare("INSERT INTO buyer_profiles(id,tenant_id,company_id,unit_key,product_id,profile_class,basis,icp_status,is_giant,updated_by) VALUES (?,?,?,'','product-05','possible_final_consumer','teste (fictício)','pending_size',0,'system-admin')").run(crypto.randomUUID(), "eag-internal", id);
    await researchCompany(req(), env, admin, "rid", id, { fetch: fetchSite, siteFetch: fetchSite, now: "2026-10-27T10:00:00.000Z" });
    return id;
  };
  const a = await mk("Rösterei Zwei GmbH (fictícia)", "https://zwei.example/");
  const b = await mk("Rösterei Drei GmbH (fictícia)", "https://drei.example/");
  const pid = (co, name) => {
    const rows = DB.raw.prepare("SELECT DISTINCT person_id FROM person_evidence WHERE company_id=? AND source_url LIKE ?").all(co, `%/team/${name}`);
    assert.equal(rows.length, 1, `${name} em ${co}`);
    return rows[0].person_id;
  };
  const ids = { bruno: pid(a, "bruno-beispiel"), bruna: pid(a, "bruna-beispiel"), brunoB: pid(b, "bruno-beispiel") };
  const evidence = (personId) => DB.raw.prepare("SELECT * FROM person_evidence WHERE person_id=? ORDER BY dimension,commodity,summary").all(personId);
  const tenantHash = (personId) => JSON.parse(evidence(personId).find((r) => r.dimension === "identity").detail_json).tenantNameHash;
  const review = async (co, personId) => {
    const r = await api(`/api/companies/${co}/people?productId=product-05`);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return r.data.people.find((p) => p.id === personId)?.buyer?.review ?? [];
  };
  const accept = async (personId) => {
    const r = await api(`/api/companies/${a}/people/${personId}/accept`, "POST", { productId: "product-05", prospectRole: "decision_maker" });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return DB.raw.prepare("SELECT contact_id FROM person_candidates WHERE id=?").get(personId).contact_id;
  };
  const fkOk = () => assert.deepEqual(DB.raw.prepare("PRAGMA foreign_key_check").all(), [], "relacionamentos íntegros");
  return { ...ctx, a, b, ids, evidence, tenantHash, review, accept, fkOk };
}

// Nenhum vestígio da pessoa excluída em person_evidence: nem a linha, nem a URL da página dela, nem o hash do nome.
function assertGone(DB, personId, slugHost, hash) {
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM person_evidence WHERE person_id=?").get(personId).n, 0, "evidência da pessoa excluída");
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM person_evidence WHERE source_url LIKE ?").get(`https://${slugHost}/team/bruno-beispiel`).n, 0, "URL identificadora");
  // O mesmo hash pode continuar em outra empresa (homônimo legítimo); na empresa da pessoa excluída, não.
  const co = DB.raw.prepare("SELECT company_id FROM person_candidates WHERE id=?").get(personId).company_id;
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM person_evidence WHERE company_id=? AND detail_json LIKE ?").get(co, `%${hash}%`).n, 0, "hash do nome");
}

test("A1: exclusão a pedido do titular elimina a evidência da pessoa e preserva as demais, a supressão e a auditoria sem dados pessoais", async (t) => {
  const { api, DB, env, a, b, ids, evidence, tenantHash, review, accept, fkOk } = await world(t);
  const hash = tenantHash(ids.bruno);
  assert.equal(tenantHash(ids.brunoB), hash, "homônimo: mesmo hash do nome no tenant");
  assert.notEqual(tenantHash(ids.bruna), hash, "nome parecido não tem o mesmo hash");
  assert.ok((await review(b, ids.brunoB)).some((x) => x.startsWith(HOMONYM)), "antes: homônimo apontado na outra empresa");
  const brunaBefore = evidence(ids.bruna), brunoBBefore = evidence(ids.brunoB);
  const contactId = await accept(ids.bruno);

  const del = await api(`/api/contacts/${contactId}/delete-personal-data`, "POST", { legalBasis: "Pedido do titular (teste fictício)" });
  assert.equal(del.status, 200, JSON.stringify(del.data));
  assert.equal(del.data.deleted, true);
  assertGone(DB, ids.bruno, "zwei.example", hash);
  assert.equal(del.data.personEvidenceDeleted, 5, JSON.stringify(del.data));
  // Comparação de homônimos: o hash excluído não aparece mais para a outra empresa.
  assert.ok(!(await review(b, ids.brunoB)).some((x) => x.startsWith(HOMONYM)), "depois: sem homônimo pelo dado excluído");
  // Preservados: pessoa de nome parecido na mesma empresa e o homônimo da outra empresa, sem nenhuma mudança.
  assert.deepEqual(evidence(ids.bruna), brunaBefore);
  assert.deepEqual(evidence(ids.brunoB), brunoBBefore);
  assert.ok((await api(`/api/companies/${a}/people`)).data.people.some((p) => p.id === ids.bruna && p.name === "Bruna Beispiel"));
  // Supressão mínima para impedir novo contato: hash do e-mail, mantido.
  const emailHash = await identifierHash(env, "eag-internal", "email", BRUNO_EMAIL);
  assert.equal(DB.raw.prepare("SELECT reason FROM suppression_entries WHERE identifier_hash=?").get(emailHash)?.reason, "personal_data_deleted");
  // Auditoria: só a contagem, sem URL, nome ou hash da pessoa.
  const audit = DB.raw.prepare("SELECT new_value_json FROM audit_log WHERE action='contact.personal_data_deleted' AND entity_id=?").get(contactId).new_value_json;
  assert.equal(JSON.parse(audit).personEvidenceDeleted, 5);
  assert.doesNotMatch(audit, /bruno|zwei\.example|tenantNameHash/i);
  assert.ok(!audit.includes(hash));
  fkOk();

  // Repetição: sem erro e sem mudança indevida em quem não foi abrangido.
  const again = await api(`/api/contacts/${contactId}/delete-personal-data`, "POST", { legalBasis: "Pedido do titular repetido (teste fictício)" });
  assert.equal(again.status, 200, JSON.stringify(again.data));
  assert.equal(again.data.personEvidenceDeleted, 0);
  assert.deepEqual(evidence(ids.bruna), brunaBefore);
  assert.deepEqual(evidence(ids.brunoB), brunoBBefore);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM suppression_entries WHERE identifier_hash=?").get(emailHash).n, 1);
  fkOk();
});

test("A1: descarte da empresa elimina a evidência de todas as pessoas dela e preserva outra empresa, homônimo e supressões", async (t) => {
  const { api, DB, a, b, ids, evidence, tenantHash, review, fkOk } = await world(t);
  const hash = tenantHash(ids.bruno);
  const brunoBBefore = evidence(ids.brunoB);
  // Supressão já existente de um endereço da empresa: o descarte não a remove.
  assert.equal((await api("/api/suppression", "POST", { channel: "email", value: "b.beispiel2@zwei.example", reason: "opt_out" })).status, 200);
  const supBefore = DB.raw.prepare("SELECT * FROM suppression_entries ORDER BY id").all();

  const d = await api(`/api/companies/${a}/discard`, "POST", { reason: "Descarte de teste (fictício)" });
  assert.equal(d.status, 200, JSON.stringify(d.data));
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM person_evidence WHERE company_id=?").get(a).n, 0);
  assertGone(DB, ids.bruno, "zwei.example", hash);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM person_evidence WHERE person_id=?").get(ids.bruna).n, 0);
  assert.equal(d.data.personEvidenceDeleted, 10, JSON.stringify(d.data));
  assert.ok(!(await review(b, ids.brunoB)).some((x) => x.startsWith(HOMONYM)));
  assert.deepEqual(evidence(ids.brunoB), brunoBBefore, "outra empresa intacta");
  assert.deepEqual(DB.raw.prepare("SELECT * FROM suppression_entries ORDER BY id").all(), supBefore, "supressões mantidas");
  const audit = DB.raw.prepare("SELECT new_value_json FROM audit_log WHERE action='company.discarded' AND entity_id=?").get(a).new_value_json;
  assert.equal(JSON.parse(audit).personEvidenceDeleted, 10);
  assert.doesNotMatch(audit, /bruno|bruna|tenantNameHash/i);
  fkOk();

  const again = await api(`/api/companies/${a}/discard`, "POST", { reason: "Descarte repetido (fictício)" });
  assert.equal(again.status, 200, JSON.stringify(again.data));
  assert.equal(again.data.already, true);
  assert.deepEqual(evidence(ids.brunoB), brunoBBefore);
  fkOk();
});

test("A1: falha no lote da exclusão não é apresentada como concluída; nada fica pela metade e a reaplicação termina a purga", async (t) => {
  const { api, DB, ids, evidence, accept, fkOk } = await world(t);
  const contactId = await accept(ids.bruno);
  const before = evidence(ids.bruno);
  const contactBefore = DB.raw.prepare("SELECT * FROM contacts WHERE id=?").get(contactId);
  const batch = DB.batch.bind(DB);
  let failed = 0;
  DB.batch = async (statements) => {
    if (!failed && statements.some((x) => /DELETE FROM person_evidence/.test(x.sql ?? ""))) {
      failed++;
      throw new Error("D1_ERROR: falha simulada no lote da exclusão");
    }
    return batch(statements);
  };
  const del = await api(`/api/contacts/${contactId}/delete-personal-data`, "POST", { legalBasis: "Pedido do titular (teste fictício)" });
  assert.equal(failed, 1);
  assert.ok(del.status >= 500, JSON.stringify(del.data));
  assert.notEqual(del.data.deleted, true, "não apresentada como concluída");
  // Lote atômico: nem a evidência nem o contato mudaram, e nenhum registro de exclusão foi gravado no banco.
  assert.deepEqual(evidence(ids.bruno), before);
  assert.deepEqual(DB.raw.prepare("SELECT * FROM contacts WHERE id=?").get(contactId), contactBefore);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM erasure_ledger WHERE contact_id=?").get(contactId).n, 0);
  // O registro no R2 já acusa a exclusão: a reaplicação conclui, inclusive a evidência.
  const re = await api("/api/erasures/reapply", "POST", {});
  assert.equal(re.status, 200, JSON.stringify(re.data));
  assert.equal(re.data.consistent, true);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM person_evidence WHERE person_id=?").get(ids.bruno).n, 0);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM erasure_ledger WHERE contact_id=?").get(contactId).n, 1);
  fkOk();
});
