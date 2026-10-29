// Exclusão de dados pessoais alcança a evidência por dimensão (0053, person_evidence) — revisão de 28/10/2026, achado A1.
// Pedido do titular e descarte da empresa pelas rotas reais; pessoas, empresas e sites fictícios (.example); leitor de site
// falso. Nada sai para a rede, nada é enviado.
import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/db.mjs";
import { memoryR2 } from "./helpers/trade.mjs";
import { researchCompany } from "../src/people.js";
import { identifierHash, decryptPii, encryptPii } from "../src/crypto.js";
import { objectionsFor, restrictionReasons, contactSubject } from "../src/objections.js";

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

// Revisão do pacote 823262c (D1 e D2): pessoa achada na pesquisa e cadastrada à mão (sem o vínculo do aceite), com a
// oposição declarada na própria página e o nome no aviso legal. A exclusão alcança a sugestão pelo mesmo e-mail (nunca
// pelo nome), reduz a fonte da oposição à origem do site e mantém o bloqueio e a supressão.
test("D1/D2: exclusão de contato cadastrado à mão alcança a sugestão de mesmo e-mail; fonte da oposição reduzida; bloqueio mantido", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  const { api, DB, env } = ctx;
  env.FILES = memoryR2();
  const OBJ = "<p>Herr Max Muster wünscht keine Werbung und keine Kontaktaufnahme zu Werbezwecken.</p>";
  const sites = {
    "vier.example/": page(`<a href="/team/max-muster">Team</a> <a href="/team/lena-probe">Team</a> <a href="/impressum">Impressum</a>`),
    "vier.example/team/max-muster": page(person("Max Muster", "max.muster@vier.example") + OBJ),
    "vier.example/team/lena-probe": page(person("Lena Probe", "lena.probe@vier.example")),
    "vier.example/impressum": page("<h1>Impressum</h1><p>Rösterei Vier GmbH (fiktiv)</p><p>Geschäftsführer: Max Muster</p>"),
    "fuenf.example/": page(`<a href="/team/max-muster">Team</a>`),
    "fuenf.example/team/max-muster": page(person("Max Muster", "max@fuenf.example")),
  };
  let offline = false;
  const fetchSite = async (url) => {
    const u = new URL(url);
    const b = offline ? undefined : sites[`${u.hostname}${u.pathname}`];
    return b === undefined ? new Response("x", { status: 404, headers: { "content-type": "text/plain" } }) : new Response(b, { status: 200, headers: { "content-type": "text/html" } });
  };
  const mk = async (legalName, website) => {
    const id = (await api("/api/companies", "POST", { legalName, countryCode: "DE", sourceLabel: "Teste (fictício)" })).data.id;
    DB.raw.prepare("UPDATE companies SET website=? WHERE id=?").run(website, id);
    DB.raw.prepare("INSERT INTO buyer_profiles(id,tenant_id,company_id,unit_key,product_id,profile_class,basis,icp_status,is_giant,updated_by) VALUES (?,?,?,'','product-05','possible_final_consumer','teste (fictício)','pending_size',0,'system-admin')").run(crypto.randomUUID(), "eag-internal", id);
    return id;
  };
  const research = (id) => researchCompany(req(), env, admin, "rid", id, { fetch: fetchSite, siteFetch: fetchSite, now: "2026-10-27T10:00:00.000Z" });
  const a = await mk("Rösterei Vier GmbH (fictícia)", "https://vier.example/");
  const b = await mk("Rösterei Fünf GmbH (fictícia)", "https://fuenf.example/");
  await research(a);
  await research(b);
  const cand = (co, slug) => DB.raw.prepare("SELECT * FROM person_candidates WHERE company_id=? AND source_url LIKE ?").get(co, `%/team/${slug}`);
  const ids = { max: cand(a, "max-muster").id, lena: cand(a, "lena-probe").id, maxB: cand(b, "max-muster").id };
  const evidence = (pid) => DB.raw.prepare("SELECT COUNT(*) n FROM person_evidence WHERE person_id=?").get(pid).n;
  for (const k of Object.keys(ids)) assert.ok(evidence(ids[k]) > 0, k);
  const objection = () => DB.raw.prepare("SELECT * FROM contact_objections WHERE company_id=? AND person_name_hash IS NOT NULL").get(a);
  assert.equal(objection().source_url, "https://vier.example/team/max-muster", "oposição lida na página da pessoa");
  const impressumNames = async () => JSON.parse(await decryptPii(DB.raw.prepare("SELECT result_json FROM research_cache WHERE source='impressum' AND external_id='https://vier.example'").get().result_json, env)).people.map((p) => p.name);
  assert.deepEqual(await impressumNames(), ["Max Muster"]);

  // Cadastro manual da mesma pessoa (mesmo e-mail), sem aceitar a sugestão: não há contact_id na sugestão.
  const manual = (await api(`/api/companies/${a}/contacts`, "POST", { fullName: "Max Muster", email: "max.muster@vier.example", prospectRole: "decision_maker", sourceLabel: "site (fictício)", timezone: "Europe/Berlin" })).data.id;
  assert.equal(DB.raw.prepare("SELECT contact_id FROM person_candidates WHERE id=?").get(ids.max).contact_id, null);
  const del = await api(`/api/contacts/${manual}/delete-personal-data`, "POST", { legalBasis: "Pedido do titular (teste fictício)" });
  assert.equal(del.status, 200, JSON.stringify(del.data));

  // D1: a sugestão de mesmo e-mail e a evidência dela saem; a outra pessoa e o homônimo de outra empresa ficam.
  const m = DB.raw.prepare("SELECT * FROM person_candidates WHERE id=?").get(ids.max);
  assert.deepEqual([m.name_hash.startsWith("purged:"), m.email_encrypted, m.source_url, m.dismiss_reason], [true, null, "purged", "personal_data_deleted"]);
  assert.equal(evidence(ids.max), 0, "evidência da pessoa excluída");
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM person_evidence WHERE company_id=? AND source_url LIKE '%/team/max-muster'").get(a).n, 0, "URL identificadora");
  assert.ok(!cand(a, "lena-probe").name_hash.startsWith("purged:") && evidence(ids.lena) > 0, "outra pessoa da mesma empresa intacta");
  assert.ok(!cand(b, "max-muster").name_hash.startsWith("purged:") && evidence(ids.maxB) > 0, "homônimo de outra empresa intacto");
  assert.deepEqual(await impressumNames(), [], "nome retirado do aviso legal em cache");
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM suppression_entries WHERE identifier_hash=?").get(await identifierHash(env, "eag-internal", "email", "max.muster@vier.example")).n, 1, "supressão mantida");
  const audit = DB.raw.prepare("SELECT new_value_json FROM audit_log WHERE action='contact.personal_data_deleted' AND entity_id=?").get(manual).new_value_json;
  assert.doesNotMatch(audit, /@|Muster/, "auditoria sem e-mail nem nome");
  assert.equal(JSON.parse(audit).candidatesLinkedByEmail, 1);

  // D2: fonte da oposição reduzida à origem, com o motivo; nome fora; a oposição continua bloqueando a mesma pessoa.
  const o = objection();
  assert.equal(o.source_url, "https://vier.example");
  assert.match(o.reason, /referência da fonte reduzida à origem do site pela exclusão/);
  assert.equal(o.person_name_encrypted, null);
  assert.doesNotMatch([o.summary_pt, o.interpretation, o.reason, o.source_url, await decryptPii(o.quote_encrypted, env)].join(" "), /max|muster/i);
  const again = (await api(`/api/companies/${a}/contacts`, "POST", { fullName: "Max Muster", email: "max.novo@vier.example", prospectRole: "decision_maker", sourceLabel: "teste (fictício)" })).data.id;
  const subject = await contactSubject(env, "eag-internal", a, DB.raw.prepare("SELECT * FROM contacts WHERE id=?").get(again));
  assert.ok(restrictionReasons(await objectionsFor(env, "eag-internal", a), subject).includes("objection_person"), "bloqueio mantido");

  // Resultado anterior à exclusão: nova pesquisa com o aviso legal em cache (sites fora do ar) não recria a pessoa; a
  // releitura da mesma frase não devolve a página pessoal à oposição. Pedido repetido não muda nada.
  offline = true;
  await research(a);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM person_candidates WHERE company_id=? AND name_hash NOT LIKE 'purged:%' AND id<>?").get(a, ids.lena).n, 0, "pessoa excluída não volta pelo cache");
  offline = false;
  await research(a);
  assert.equal(objection().source_url, "https://vier.example", "releitura não restaura a URL pessoal");
  assert.equal((await api(`/api/contacts/${manual}/delete-personal-data`, "POST", { legalBasis: "Pedido repetido (teste fictício)" })).status, 200);

  // Sugestão vinculada (aceite): continua alcançada pelo contact_id.
  const acc = await api(`/api/companies/${a}/people/${ids.lena}/accept`, "POST", { productId: "product-05", prospectRole: "decision_maker" });
  assert.equal(acc.status, 201, JSON.stringify(acc.data));
  const lenaContact = DB.raw.prepare("SELECT contact_id FROM person_candidates WHERE id=?").get(ids.lena).contact_id;
  assert.equal((await api(`/api/contacts/${lenaContact}/delete-personal-data`, "POST", { legalBasis: "Pedido do titular (teste fictício)" })).status, 200);
  assert.ok(DB.raw.prepare("SELECT name_hash FROM person_candidates WHERE id=?").get(ids.lena).name_hash.startsWith("purged:"));
  assert.equal(evidence(ids.lena), 0);
  assert.ok(!cand(b, "max-muster").name_hash.startsWith("purged:"), "homônimo continua intacto");
});

// Revisão de 8405abb: o vínculo só por e-mail exige escopo pessoal. O e-mail do aviso legal é compartilhado pelas pessoas
// listadas nele (escopo genérico) e e-mail de outro domínio fica sem escopo: nenhum deles identifica a pessoa. O vínculo
// explícito (contact_id) continua alcançando só a pessoa vinculada.
test("Exclusão: e-mail genérico ou sem escopo não associa sugestões; vínculo explícito alcança só a pessoa vinculada", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  const { api, DB, env } = ctx;
  env.FILES = memoryR2();
  const sites = {
    "sechs.example/": page(`<a href="/impressum">Impressum</a> <a href="/team/carla-gamma">Team</a>`),
    "sechs.example/impressum": page("<h1>Impressum</h1><p>Rösterei Sechs GmbH (fiktiv)</p><p>Geschäftsführer: Anna Alpha, Bernd Beta</p><p>E-Mail: info@sechs.example</p><p>Herr Bernd Beta wünscht keine Werbung und keine Kontaktaufnahme zu Werbezwecken.</p>"),
    "sechs.example/team/carla-gamma": page(person("Carla Gamma", "carla@outro-dominio.example")),
  };
  const fetchSite = async (url) => {
    const u = new URL(url);
    const b = sites[`${u.hostname}${u.pathname}`];
    return b === undefined ? new Response("x", { status: 404, headers: { "content-type": "text/plain" } }) : new Response(b, { status: 200, headers: { "content-type": "text/html" } });
  };
  const co = (await api("/api/companies", "POST", { legalName: "Rösterei Sechs GmbH (fictícia)", countryCode: "DE", sourceLabel: "Teste (fictício)" })).data.id;
  DB.raw.prepare("UPDATE companies SET website='https://sechs.example/' WHERE id=?").run(co);
  DB.raw.prepare("INSERT INTO buyer_profiles(id,tenant_id,company_id,unit_key,product_id,profile_class,basis,icp_status,is_giant,updated_by) VALUES (?,?,?,'','product-05','possible_final_consumer','teste (fictício)','pending_size',0,'system-admin')").run(crypto.randomUUID(), "eag-internal", co);
  await researchCompany(req(), env, admin, "rid", co, { fetch: fetchSite, siteFetch: fetchSite, now: "2026-10-27T10:00:00.000Z" });
  const rows = async () => Object.fromEntries(await Promise.all(DB.raw.prepare("SELECT * FROM person_candidates WHERE company_id=?").all(co).map(async (r) => [r.id, { ...r, name: r.name_hash.startsWith("purged:") ? null : await decryptPii(r.name_encrypted, env) }])));
  const byName = async (n) => Object.values(await rows()).find((r) => r.name === n);
  const anna = await byName("Anna Alpha"), bernd = await byName("Bernd Beta"), carla = await byName("Carla Gamma");
  assert.deepEqual([anna.email_scope, bernd.email_scope, carla.email_scope], ["generic", "generic", null], "e-mail do aviso legal compartilhado; outro domínio sem escopo");
  const evidence = (pid) => DB.raw.prepare("SELECT COUNT(*) n FROM person_evidence WHERE person_id=?").get(pid).n;
  const ev = { anna: evidence(anna.id), bernd: evidence(bernd.id), carla: evidence(carla.id) };
  assert.ok(ev.anna > 0 && ev.bernd > 0 && ev.carla > 0);
  const cacheNames = async () => JSON.parse(await decryptPii(DB.raw.prepare("SELECT result_json FROM research_cache WHERE source='impressum' AND external_id='https://sechs.example'").get().result_json, env)).people.map((p) => p.name).sort();
  const berndObjection = () => DB.raw.prepare("SELECT * FROM contact_objections WHERE company_id=? AND person_name_hash IS NOT NULL").get(co);
  assert.ok(berndObjection().person_name_encrypted, "oposição do Bernd com o nome");
  const erase = async (id) => assert.equal((await api(`/api/contacts/${id}/delete-personal-data`, "POST", { legalBasis: "Pedido do titular (teste fictício)" })).status, 200);
  const linkedCount = (id) => JSON.parse(DB.raw.prepare("SELECT new_value_json FROM audit_log WHERE action='contact.personal_data_deleted' AND entity_id=?").get(id).new_value_json).candidatesLinkedByEmail;

  // 1. Contato manual da Anna com o e-mail genérico compartilhado: nenhuma sugestão associada nem apagada pelo endereço.
  const manualAnna = (await api(`/api/companies/${co}/contacts`, "POST", { fullName: "Anna Alpha", email: "info@sechs.example", prospectRole: "decision_maker", sourceLabel: "aviso legal (fictício)" })).data.id;
  await erase(manualAnna);
  assert.equal(linkedCount(manualAnna), 0);
  for (const [k, r] of Object.entries({ anna, bernd })) {
    const now = (await rows())[r.id];
    assert.ok(now.name && !now.name_hash.startsWith("purged:") && now.email_encrypted, `${k}: sugestão preservada`);
    assert.equal(evidence(r.id), ev[k], `${k}: evidência preservada`);
  }
  assert.deepEqual(await cacheNames(), ["Anna Alpha", "Bernd Beta"], "nomes do aviso legal em cache preservados");
  assert.ok(berndObjection().person_name_encrypted && berndObjection().source_url.endsWith("/impressum"), "oposição do Bernd intacta");
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM suppression_entries WHERE identifier_hash=?").get(await identifierHash(env, "eag-internal", "email", "info@sechs.example")).n, 1, "supressão do endereço do pedido mantida");

  // 2. Escopo ausente (e-mail de outro domínio): contato manual da Carla com o mesmo endereço não associa a sugestão.
  const manualCarla = (await api(`/api/companies/${co}/contacts`, "POST", { fullName: "Carla Gamma", email: "carla@outro-dominio.example", prospectRole: "decision_maker", sourceLabel: "site (fictício)" })).data.id;
  await erase(manualCarla);
  assert.equal(linkedCount(manualCarla), 0);
  assert.ok((await rows())[carla.id].name && evidence(carla.id) === ev.carla, "Carla preservada: o endereço não comprova a pessoa");

  // 3. Vínculo explícito do Bernd (aceite), com o canal genérico gravado no contato: sai só o Bernd; a Anna fica.
  assert.equal((await api(`/api/companies/${co}/people/${bernd.id}/accept`, "POST", { productId: "product-05", prospectRole: "decision_maker" })).status, 201);
  const berndContact = DB.raw.prepare("SELECT contact_id FROM person_candidates WHERE id=?").get(bernd.id).contact_id;
  DB.raw.prepare("UPDATE contacts SET email_encrypted=?,email_hash=? WHERE id=?").run(await encryptPii("info@sechs.example", env), await identifierHash(env, "eag-internal", "email", "info@sechs.example"), berndContact);
  await erase(berndContact);
  assert.equal(linkedCount(berndContact), 0, "nada associado só pelo endereço");
  assert.ok((await rows())[bernd.id].name_hash.startsWith("purged:") && evidence(bernd.id) === 0, "Bernd (vinculado) excluído com a evidência");
  assert.ok((await rows())[anna.id].name && evidence(anna.id) === ev.anna, "Anna preservada");
  assert.deepEqual(await cacheNames(), ["Anna Alpha"], "só o nome do Bernd sai do cache");
  const o = berndObjection();
  assert.equal(o.person_name_encrypted, null);
  assert.equal(o.source_url, "https://sechs.example", "fonte da oposição do Bernd reduzida");
  const again = (await api(`/api/companies/${co}/contacts`, "POST", { fullName: "Bernd Beta", email: "bernd.neu@sechs.example", prospectRole: "decision_maker", sourceLabel: "teste (fictício)" })).data.id;
  assert.ok(restrictionReasons(await objectionsFor(env, "eag-internal", co), await contactSubject(env, "eag-internal", co, DB.raw.prepare("SELECT * FROM contacts WHERE id=?").get(again))).includes("objection_person"), "oposição do Bernd continua bloqueando");
});
