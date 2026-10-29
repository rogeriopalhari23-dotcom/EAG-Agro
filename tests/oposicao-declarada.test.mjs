// Oposição declarada ao contato comercial ou ao uso comercial dos dados — testes SIMULADOS: empresas, pessoas e sites
// fictícios (.example), fetch falso; nada sai para a rede e o provedor de envio nunca é chamado. Os bloqueios (ou a
// ausência deles) são conferidos pelas rotas reais, com os demais controles ativos.
import "./helpers/signature.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/db.mjs";
import { t11Fixture } from "./helpers/t11.mjs";
import { detectObjections, classifySentence } from "../src/contact-objection.js";
import { recordObjections, objectionsView, restrictionReasons, objectionsFor, scopeNotes } from "../src/objections.js";
import { researchCompany, nameHash } from "../src/people.js";
import { researchChannels } from "../src/company-channels.js";
import { preSendCheck } from "../src/sending.js";
import { standingRestrictions } from "../src/relations.js";
import { identifierHash, decryptPii } from "../src/crypto.js";
import { memoryR2 } from "./helpers/trade.mjs";

const kinds = (t, lang = "de") => detectObjections(t, { lang }).map((o) => [o.status, o.subjects.join("+"), o.channels.join("+"), o.activities.join("+"), o.conditions.length]);
const GERMAN = /[äöüß]|\b(werbung|widersprech\w*|impressum|einwilligung|geschäftsbeziehung)\b/i;
const admin = { tenant_id: "eag-internal", id: "system-admin", role: "admin" };
const PARAGRAPH = "<p>Die Nutzung der Kontaktdaten des Impressums zur gewerblichen Werbung ist ausdrücklich nicht erwünscht, es sei denn der Anbieter hat zuvor seine schriftliche Einwilligung erteilt oder es besteht bereits eine Geschäftsbeziehung. Der Anbieter und alle auf dieser Website genannten Personen widersprechen hiermit jeder kommerziellen Verwendung und Weitergabe ihrer Daten.</p>";

test("leitura: oposição da empresa, de pessoa e de canal; direito do visitante e terceiros não são atribuídos à empresa; condições pelo parágrafo", () => {
  // Parágrafo da forma real (texto fictício): a condição da 1ª frase não some ao separar as frases.
  const ps = detectObjections(null, { lang: "de", html: PARAGRAPH, url: "https://x.example/impressum" });
  assert.deepEqual(ps.map((o) => [o.status, o.subjects.join("+"), o.channels.join("+"), o.activities.join("+"), o.conditionScope]), [
    ["identified", "company", "legal_notice_contacts", "contact", "this_sentence"],
    ["identified", "persons_on_site+company", "all", "contact+data_use", "context_uncertain"],
  ]);
  assert.match(ps[1].summary, /nenhuma condição nesta frase, mas o mesmo parágrafo cita consentimento prévio .* e relação comercial já existente — se valem para esta frase fica a confirmar/);
  assert.ok(!/incondicional/.test(ps[1].summary));
  assert.ok(!GERMAN.test(ps[1].summary), "resumo em português, sem citar o original");
  // Direito do visitante, newsletter, direitos autorais, prática da empresa, estatística: nada.
  for (const t of [
    "Sie haben das Recht, der Verarbeitung Ihrer Daten zu Werbezwecken jederzeit zu widersprechen.",
    "Sie können der Verwendung Ihrer Daten zu Werbezwecken jederzeit widersprechen, die Kosten sind gering.",
    "You may object at any time to the processing of your personal data for direct marketing purposes.",
    "Zum Abbestellen des Newsletters klicken Sie bitte auf den Link am Ende jeder E-Mail an Sie.",
    "Die Vervielfältigung der Inhalte zu kommerziellen Zwecken ist ohne Zustimmung des Urhebers untersagt.",
    "Eine Weitergabe der Daten an Dritte zu kommerziellen Zwecken findet nicht statt, versprochen.",
  ]) assert.deepEqual(kinds(t), [], t);
  // Terceiros (visitante, clientes, agência): dúvida registrada, sujeito não é a empresa.
  for (const t of ["Der Nutzer widerspricht hiermit der Verwendung seiner Daten zu Werbezwecken durch Dritte.", "Unsere Kunden wünschen keine Werbung per E-Mail von anderen Anbietern.", "Werbliche Nutzung ist nicht gestattet, sofern nichts anderes vereinbart wurde, sagt die Agentur."])
    assert.deepEqual(classifySentence(t).subjects, ["third_party"], t);
  // Pessoa nomeada: só ela.
  assert.deepEqual(kinds("Herr Max Muster wünscht keine Werbeanrufe und keine Werbung per Telefon."), [["identified", "person", "phone", "contact", 0]]);
  assert.deepEqual(kinds("We object to the use of our contact details for marketing purposes unless you have our prior written consent.", "en"), [["identified", "company", "all", "contact", 1]]);
});

// Cenário nacional com campanha ativa, T11 do e-mail e assinatura (mesmo das fichas): os demais controles ficam ativos.
async function world(t) {
  const ctx = setup();
  t.after(ctx.close);
  const { api, env, DB } = ctx;
  t11Fixture(DB);
  Object.assign(env, { SENDER_NAME: "EAG Agro - Brasil", EAG_POSTAL_ADDRESS: "Rua Exemplo, 100 — Sertãozinho/SP", EAG_POSTAL_ADDRESS_CONFIRMED: "Rua Exemplo, 100 — Sertãozinho/SP", PUBLIC_BASE_URL: "https://compass.exemplo", UNSUB_TOKEN_KEY: Buffer.alloc(32, 7).toString("base64") });
  await api("/api/parameters/send_timezone", "PUT", { scope: "national", value: "America/Sao_Paulo", reason: "Fuso do teste" });
  DB.raw.prepare("UPDATE channels SET state='internal_test' WHERE channel='email'").run();
  const camp = await api("/api/campaigns", "POST", { productId: "product-06", market: "national", name: "Açúcar SP", originCity: "Sertãozinho", originUf: "SP", icp: { userSectors: ["balas"], sizeTarget: "medium", region: "SP", decisionRole: "Compras", influencerRole: "Qualidade" } });
  await api(`/api/campaigns/${camp.data.id}/activate`, "POST", { expectedVersion: 1 });
  let n = 0;
  const mk = async (name, website) => {
    const cnpj = ["11222333000181", "22333444000106", "33444555000130", "44555666000165", "55666777000107", "66777888000180"][n++];
    const co = (await api("/api/companies", "POST", { legalName: name, countryCode: "BR", registrationId: cnpj, registrationIdType: "CNPJ", sourceLabel: "teste" })).data.id;
    DB.raw.prepare("UPDATE companies SET website=? WHERE id=?").run(website, co);
    DB.raw.prepare("INSERT INTO company_units(id,tenant_id,company_id,cnpj,size_code,source_label,consulted_at) VALUES (?,'eag-internal',?,?,'05','teste','2026-09-23')").run(crypto.randomUUID(), co, cnpj);
    await api(`/api/companies/${co}/profiles`, "POST", { productId: "product-06", profileClass: "possible_final_consumer", basis: "CNAE e site" });
    return co;
  };
  const person = async (co, name, email) => (await api(`/api/companies/${co}/contacts`, "POST", { fullName: name, email, jobTitle: "Gerente de compras", prospectRole: "provisional_decision_maker", sourceLabel: "site (fictício)", timezone: "America/Sao_Paulo" })).data.id;
  const channel = async (co, email) => api(`/api/companies/${co}/channels`, "POST", { email, sourceUrl: `https://${email.split("@")[1]}/contato`, timezone: "America/Sao_Paulo" });
  const ficha = (co, recipients, purpose = "meeting") => api("/api/fichas", "POST", { companyId: co, campaignId: camp.data.id, purpose, recipients });
  // Sem bloqueio pela oposição: criada, ou recusada só por outra regra do projeto (ex.: ficha já aberta na campanha).
  const notByObjection = (r) => r.status === 201 || !["contact_objection", "objection_review"].includes(r.data?.error?.code);
  const record = async (co, text, opts = {}) => recordObjections(env, admin, "rid", DB.raw.prepare("SELECT * FROM companies WHERE id=?").get(co), detectObjections(opts.html ? null : text, { url: opts.url ?? "https://site.example/aviso", lang: opts.lang ?? "de", html: opts.html ?? null }), { okUrls: [], at: "2026-10-27T10:00:00.000Z", citedNames: opts.cited ?? [] });
  return { ...ctx, camp: camp.data.id, mk, person, channel, ficha, record, notByObjection };
}

test("API: direito do visitante e terceiro não bloqueiam; oposição individual e de pessoas citadas sem extensão a colegas; empresarial ampla mantida", async (t) => {
  const { env, DB, api, mk, person, channel, ficha, record, notByObjection } = await world(t);
  // Política de privacidade só com direitos do visitante: nada é registrado, a ficha segue pelos demais controles.
  const v = await mk("Doces Visitante Ltda. (fictícia)", "https://visitante.example/");
  await record(v, "Sie haben das Recht, der Verarbeitung Ihrer Daten zu Werbezwecken jederzeit zu widersprechen. Sie können der Verwendung Ihrer Daten jederzeit widersprechen.");
  const chV = (await channel(v, "contato@visitante.example")).data.contactId;
  assert.equal((await ficha(v, [chV], "identify_buyer")).status, 201, "direito do visitante não bloqueia a prospecção");
  // Frase de terceiro: dúvida registrada, sem bloqueio da empresa.
  const tp = await mk("Doces Terceiro Ltda. (fictícia)", "https://terceiro.example/");
  await record(tp, "Der Nutzer widerspricht hiermit der Verwendung seiner Daten zu Werbezwecken durch Dritte.");
  const vt = await objectionsView(env, "eag-internal", tp);
  assert.deepEqual([vt.active, vt.doubts, vt.label], [false, 1, "dúvida registrada numa frase do site, sem bloqueio"]);
  assert.equal((await ficha(tp, [(await channel(tp, "contato@terceiro.example")).data.contactId], "identify_buyer")).status, 201);

  // Oposição individual: só a pessoa nomeada; colega e canal geral seguem.
  const m = await mk("Doces Muster Ltda. (fictícia)", "https://muster.example/");
  await record(m, "Herr Max Muster wünscht keine Werbung und keine Kontaktaufnahme zu Werbezwecken.");
  const max = await person(m, "Max Muster", "max.muster@muster.example");
  const colega = await person(m, "Clara Colega", "clara.colega@muster.example");
  const r1 = await ficha(m, [max]);
  assert.deepEqual([r1.status, r1.data.error?.code], [409, "contact_objection"]);
  assert.match(r1.data.error.message, /oposição declarada por esta pessoa/);
  assert.equal((await ficha(m, [colega])).status, 201, "colega não é abrangida");
  assert.ok(notByObjection(await ficha(m, [(await channel(m, "contato@muster.example")).data.contactId], "identify_buyer")), "canal geral não é abrangido");

  // "Pessoas citadas no site": só quem foi identificado nas páginas lidas; quem não foi fica "alcance a confirmar".
  const p = await mk("Doces Pessoas Ltda. (fictícia)", "https://pessoas.example/");
  await record(p, "Alle auf dieser Website genannten Personen widersprechen hiermit jeder Werbung und jeder kommerziellen Verwendung ihrer Daten.", { cited: ["Ana Citada"] });
  const ana = await person(p, "Ana Citada", "ana.citada@pessoas.example");
  const bruno = await person(p, "Bruno Semvinculo", "bruno.semvinculo@pessoas.example");
  const rA = await ficha(p, [ana]);
  assert.deepEqual([rA.status, rA.data.error?.code], [409, "contact_objection"], "pessoa comprovadamente citada");
  assert.equal((await ficha(p, [bruno])).status, 201, "pessoa sem vínculo comprovado com a cláusula não vira oposição comprovada");
  const rowsP = await objectionsFor(env, "eag-internal", p);
  assert.deepEqual(scopeNotes(rowsP, { kind: "person", personNameHash: await nameHash(env, "eag-internal", p, "Bruno Semvinculo") }), ["alcance a confirmar: a cláusula vale para as pessoas citadas no site, e esta pessoa não foi identificada nas páginas lidas"]);
  assert.equal((await objectionsView(env, "eag-internal", p)).items[0].coveredPersons, 1);
  assert.ok(notByObjection(await ficha(p, [(await channel(p, "contato@pessoas.example")).data.contactId], "identify_buyer")), "a cláusula de pessoas não vira oposição da empresa");

  // Oposição empresarial ampla (forma real): mantida para qualquer destinatário, inclusive o canal geral.
  const a = await mk("Doces Alfa Ltda. (fictícia)", "https://alfa.example/");
  const chA = (await channel(a, "contato@alfa.example")).data.contactId;
  await record(a, null, { html: PARAGRAPH, url: "https://alfa.example/impressum" });
  const rC = await ficha(a, [chA], "identify_buyer");
  assert.deepEqual([rC.status, rC.data.error?.code], [409, "contact_objection"]);
  const va = await objectionsView(env, "eag-internal", a);
  assert.deepEqual(va.items.map((x) => x.conditionScope).sort(), ["context_uncertain", "this_sentence"], "condições pelo parágrafo; alcance a confirmar na 2ª frase");
  // Envio já enfileirado (simulado): bloqueado antes de qualquer chamada ao provedor.
  const sent = await preSendCheck(env, { tenant_id: "eag-internal", company_id: a, contact_id: chA, commodity: "sugar", email_hash: await identifierHash(env, "eag-internal", "email", "contato@alfa.example"), approval_id: "x" }, { campaignId: (DB.raw.prepare("SELECT id FROM campaigns LIMIT 1").get()).id, market: "national" });
  assert.match(sent.block ?? "", /^objection_company/);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM send_log").get().n, 0);
  // Registro interno não é contato: evidência de compliance é aceita; canal novo é recusado porque a frase alcança o
  // uso dos dados da empresa (tratamento para prospecção).
  const ev = await api(`/api/companies/${a}/evidence`, "POST", { category: "business", evidenceType: "registry_record", reference: "Cadastro conferido (fictício)", factDate: "2026-10-27", consultedAt: "2026-10-27", validationStatus: "valid" });
  assert.notEqual(ev.data?.error?.code, "data_use_objection", "registro de evidência para compliance não é bloqueado pela oposição");
  assert.notEqual(ev.data?.error?.code, "contact_objection");
  assert.equal((await channel(a, "vendas@alfa.example")).data.error?.code, "data_use_objection");
  assert.match((await standingRestrictions(env, "eag-internal", a)).join(" "), /qualquer contato comercial com a empresa/);
});


test("API: oposição só a contato não bloqueia registro interno nem pesquisa; restrição de uso consultada antes de novo enriquecimento; reexecução e histórico", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  const { env, DB, api } = ctx;
  const mk = async (name, website) => {
    const id = (await api("/api/companies", "POST", { legalName: name, countryCode: "DE", sourceLabel: "Teste (fictício)" })).data.id;
    DB.raw.prepare("UPDATE companies SET website=? WHERE id=?").run(website, id);
    DB.raw.prepare("INSERT INTO buyer_profiles(id,tenant_id,company_id,unit_key,product_id,profile_class,basis,icp_status,is_giant,updated_by) VALUES (?,?,?,'','product-05','trader_distributor','teste (fictício)','out_trader',0,'system-admin')").run(crypto.randomUUID(), "eag-internal", id);
    return id;
  };
  const page = (b) => `<html lang="de"><body>${b}</body></html>`;
  const site = (pages, calls) => async (url) => {
    calls.n++;
    const u = new URL(url);
    const b = pages[`${u.hostname}${u.pathname}`];
    return b === undefined ? new Response("x", { status: 404, headers: { "content-type": "text/plain" } }) : new Response(b, { status: 200, headers: { "content-type": u.pathname.endsWith(".txt") ? "text/plain" : "text/html" } });
  };
  const req = () => new Request("https://x/api", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });

  // Só contato (sem uso dos dados): canal registrado e pesquisa de pessoas seguem; o contato fica bloqueado.
  const k = await mk("Kontakt Nord GmbH (fictícia)", "https://kontakt-nord.example/");
  const vk = { "kontakt-nord.example/robots.txt": "User-agent: *\nDisallow:", "kontakt-nord.example/": page('<a href="/team">Team</a><a href="/impressum">Impressum</a>'), "kontakt-nord.example/impressum": page("<p>Impressum</p><p>Geschäftsführer: Max Muster</p><p>Werbung per E-Mail ist ausdrücklich nicht erwünscht.</p>"), "kontakt-nord.example/team": page("<div><strong>Lea Lang</strong><br>Leitung Einkauf Rohkaffee</div>") };
  const calls = { n: 0 };
  const rk = await researchCompany(req(), env, admin, "rid", k, { fetch: site(vk, calls), siteFetch: site(vk, calls), now: "2026-10-27T10:00:00.000Z" });
  assert.ok(rk.added >= 1, "pessoas pesquisadas: a oposição é só ao contato por e-mail");
  assert.equal((await api(`/api/companies/${k}/channels`, "POST", { email: "info@kontakt-nord.example", sourceUrl: "https://kontakt-nord.example/impressum" })).status, 201, "registrar canal é operação interna");
  assert.equal((await objectionsView(env, "eag-internal", k)).items[0].channels[0], "email");
  // Página lida de novo sem a frase: revisão, sem desbloquear.
  DB.raw.prepare("UPDATE people_research SET refresh_after='2026-01-01T00:00:00.000Z'").run();
  DB.raw.prepare("DELETE FROM research_cache WHERE source='impressum'").run();
  const vkSem = { ...vk, "kontakt-nord.example/impressum": page("<p>Impressum</p><p>Geschäftsführer: Max Muster</p>") };
  await researchCompany(req(), env, admin, "rid", k, { fetch: site(vkSem, calls), siteFetch: site(vkSem, calls), now: "2027-06-01T10:00:00.000Z" });
  const vk2 = await objectionsView(env, "eag-internal", k);
  assert.equal(vk2.active, true, "não desbloqueia sozinho");
  assert.match(vk2.items[0].missingNote, /restrição mantida até revisão/);

  // Uso dos dados restringido no aviso legal: o site não é lido para pessoas; reexecução não consulta nada.
  const h = await mk("Handel Nord GmbH (fictícia)", "https://handel-nord.example/");
  const vh = { "handel-nord.example/robots.txt": "User-agent: *\nDisallow:", "handel-nord.example/": page('<a href="/team">Team</a>'), "handel-nord.example/impressum": page(`<p>Impressum</p><p>Geschäftsführer: Max Muster</p>${PARAGRAPH}`), "handel-nord.example/team": page("<div><strong>Lea Lang</strong><br>Leitung Einkauf Rohkaffee</div>") };
  const ch = { n: 0 };
  const r1 = await researchCompany(req(), env, admin, "rid", h, { fetch: site(vh, ch), siteFetch: site(vh, ch), now: "2026-10-27T10:00:00.000Z" });
  assert.equal(r1.added, 0);
  assert.equal(ch.n, 2, "só robots.txt e o aviso legal: a página de equipe não foi lida");
  assert.match(JSON.stringify(r1.sources), /não lido para pessoas: o aviso legal declara oposição ao uso comercial dos dados/);
  const vh1 = await objectionsView(env, "eag-internal", h);
  assert.equal(vh1.items.find((x) => x.subjects.includes("persons_on_site")).coveredPersons, 1, "a pessoa do aviso legal fica no alcance, com referência");
  DB.raw.prepare("UPDATE people_research SET refresh_after='2026-01-01T00:00:00.000Z'").run();
  const before = ch.n;
  const r2 = await researchCompany(req(), env, admin, "rid", h, { fetch: site(vh, ch), siteFetch: site(vh, ch), now: "2027-06-01T10:00:00.000Z" });
  assert.deepEqual([r2.skipped, ch.n], [true, before], "restrição conhecida: nenhuma leitura nova");
  const rc = await researchChannels(env, admin, "rid", DB.raw.prepare("SELECT * FROM companies WHERE id=?").get(h), { siteFetch: site(vh, ch), now: () => "2027-06-01T10:00:00.000Z" });
  assert.deepEqual([rc.status, ch.n], ["objection", before], "canais: nenhuma leitura nova");
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM contact_objections WHERE company_id=?").get(h).n, 2, "sem duplicar");
  // Classificação diferente da mesma frase (mudança de regra) não reescreve a restrição gravada.
  const company = DB.raw.prepare("SELECT * FROM companies WHERE id=?").get(h);
  const found = detectObjections(null, { url: "https://handel-nord.example/impressum", lang: "de", html: PARAGRAPH }).map((o) => ({ ...o, subjects: ["third_party"] }));
  await recordObjections(env, admin, "rid", company, found, { okUrls: [], at: "2027-07-01T10:00:00.000Z" });
  const vh2 = await objectionsView(env, "eag-internal", h);
  assert.equal(vh2.active, true);
  assert.ok(vh2.items.every((x) => /restrição gravada continua até revisão/.test(x.reclassNote ?? "")));
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM contact_objections WHERE company_id=?").get(h).n, 2);
});

// Inconclusivo da revisão de 4fed1a5 (28/10): depois da exclusão de dados pessoais (pedido do titular ou descarte da
// empresa), a oposição da pessoa nomeada continua bloqueando pelo hash do nome nesta empresa (é a regra da própria
// oposição), mas o nome e o trecho que o contém saem: resumo, interpretação, nome cifrado e trecho cifrado.
test("Exclusão: oposição de pessoa nomeada mantém o bloqueio pelo hash, sem o nome nem o trecho; reexecução não restaura; outras pessoas e empresas preservadas", async (t) => {
  const { env, DB, api, mk, person, record, ficha } = await world(t);
  env.FILES = memoryR2();
  const MAX = "Herr Max Muster wünscht keine Werbung und keine Kontaktaufnahme zu Werbezwecken.";
  const CLARA = "Frau Clara Colega wünscht keine Werbung und keine Kontaktaufnahme zu Werbezwecken.";
  const rows = (co) => DB.raw.prepare("SELECT * FROM contact_objections WHERE company_id=? ORDER BY first_seen_at,id").all(co);
  const text = async (r) => [r.summary_pt, r.interpretation, r.reason, r.person_name_encrypted ? await decryptPii(r.person_name_encrypted, env) : "", await decryptPii(r.quote_encrypted, env)].join(" | ");
  const byName = async (co, name) => { for (const r of rows(co)) if ((await text(r)).includes(name) || r.person_name_hash === (await nameHash(env, "eag-internal", co, name))) return r; return null; };
  const blocked = async (co, name, email) => { const r = await ficha(co, [await person(co, name, email)]); return [r.status, r.data.error?.code]; };

  for (const mode of ["pedido", "descarte"]) {
    const m = await mk(`Doces Muster ${mode} Ltda. (fictícia)`, `https://muster-${mode}.example/`);
    const outra = await mk(`Doces Outra ${mode} Ltda. (fictícia)`, `https://outra-${mode}.example/`);
    await record(m, MAX);
    await record(m, CLARA);
    await record(outra, MAX); // homônimo em outra empresa
    const max = await person(m, "Max Muster", `max.muster@muster-${mode}.example`);
    const hashMax = await nameHash(env, "eag-internal", m, "Max Muster");
    const before = { clara: await text(await byName(m, "Clara Colega")), outra: await text(await byName(outra, "Max Muster")), rows: rows(m).length };
    const r = mode === "pedido"
      ? await api(`/api/contacts/${max}/delete-personal-data`, "POST", { legalBasis: "Pedido do titular (teste fictício)" })
      : await api(`/api/companies/${m}/discard`, "POST", { reason: "Descarte de teste (fictício)" });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const row = rows(m).find((x) => x.person_name_hash === hashMax);
    assert.ok(row, `${mode}: restrição mantida, com o hash do nome nesta empresa`);
    assert.doesNotMatch(await text(row), /Max|Muster/, `${mode}: nome e trecho da pessoa excluída removidos`);
    assert.equal(row.person_name_encrypted, null);
    assert.deepEqual([row.status, row.subjects_json, row.activities_json, row.channels_json, row.source_url], ["identified", '["person"]', '["contact"]', '["all"]', "https://site.example"], `${mode}: alcance e data preservados; fonte reduzida à origem do site (D2)`);
    assert.match(row.reason, /referência da fonte reduzida à origem do site/);
    assert.equal(rows(m).length, before.rows, `${mode}: nenhuma restrição apagada`);
    assert.equal(await text(await byName(outra, "Max Muster")), before.outra, `${mode}: homônimo de outra empresa intacto`);
    if (mode === "pedido") {
      assert.equal(await text(await byName(m, "Clara Colega")), before.clara, "outra pessoa da mesma empresa intacta");
      // O bloqueio continua: a mesma pessoa cadastrada de novo nesta empresa, com outro e-mail, não recebe ficha.
      assert.deepEqual(await blocked(m, "Max Muster", "max.novo@muster-pedido.example"), [409, "contact_objection"]);
    } else {
      assert.doesNotMatch(await text(rows(m).find((x) => x.person_name_hash === (DB.raw.prepare("SELECT person_name_hash h FROM contact_objections WHERE company_id=? AND person_name_hash<>?").get(m, hashMax).h))), /Clara|Colega/, "descarte: todas as pessoas da empresa");
    }
    // Reexecução da leitura (mesma frase) e resultado atrasado: a linha existente não recebe o nome de volta.
    await record(m, MAX);
    assert.doesNotMatch(await text(rows(m).find((x) => x.person_name_hash === hashMax)), /Max|Muster/, `${mode}: reexecução não restaura`);
    assert.equal(rows(m).length, before.rows);
  }
});
