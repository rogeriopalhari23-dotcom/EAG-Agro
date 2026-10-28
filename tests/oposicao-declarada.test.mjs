// Oposição declarada ao contato comercial ou ao uso comercial dos dados — testes SIMULADOS: empresas, pessoas e sites
// fictícios (.example), fetch falso; nada sai para a rede e o provedor de envio nunca é chamado.
import "./helpers/signature.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/db.mjs";
import { t11Fixture } from "./helpers/t11.mjs";
import { detectObjections, classifySentence } from "../src/contact-objection.js";
import { recordObjections, objectionsView, restrictionReasons, objectionsFor } from "../src/objections.js";
import { researchCompany, listPeople, nameHash } from "../src/people.js";
import { researchChannels } from "../src/company-channels.js";
import { preSendCheck } from "../src/sending.js";
import { standingRestrictions } from "../src/relations.js";
import { identifierHash } from "../src/crypto.js";

const kinds = (t, lang = "de") => detectObjections(t, { lang }).map((o) => [o.status, o.subjects.join("+"), o.channels.join("+"), o.activities.join("+"), o.conditions.length]);
const GERMAN = /[äöüß]|\b(werbung|widersprech\w*|impressum|einwilligung|geschäftsbeziehung)\b/i;

test("reconhecimento: oposição explícita com condições; aviso genérico sem oposição; pessoa ou canal; ambíguo ou de terceiro", () => {
  // Explícita, com as duas condições (forma igual à cláusula real, texto fictício).
  const clause = "Die Nutzung der Kontaktdaten des Impressums zur gewerblichen Werbung ist ausdrücklich nicht erwünscht, es sei denn der Anbieter hat zuvor seine schriftliche Einwilligung erteilt oder es besteht bereits eine Geschäftsbeziehung. Der Anbieter und alle auf dieser Website genannten Personen widersprechen hiermit jeder kommerziellen Verwendung und Weitergabe ihrer Daten.";
  assert.deepEqual(kinds(clause), [["identified", "company", "legal_notice_contacts", "contact", 2], ["identified", "persons_on_site+company", "all", "contact+data_use", 0]]);
  const o = detectObjections(clause, { lang: "de" })[0];
  assert.deepEqual(o.conditions, ["consentimento prévio (por escrito, quando a fonte diz)", "relação comercial já existente"]);
  assert.match(o.summary, /resumo traduzido do alemão/);
  assert.ok(!GERMAN.test(o.summary), "resumo em português, sem citar o original");
  // Aviso genérico de privacidade: direito do visitante, newsletter, direitos autorais, prática da própria empresa.
  for (const t of [
    "Sie haben das Recht, der Verarbeitung Ihrer Daten zu Werbezwecken jederzeit zu widersprechen.",
    "Sie können der Verwendung Ihrer Daten zu Werbezwecken jederzeit widersprechen, die Kosten sind gering.",
    "You may object at any time to the processing of your personal data for direct marketing purposes.",
    "Zum Abbestellen des Newsletters klicken Sie bitte auf den Link am Ende jeder E-Mail an Sie.",
    "Die Vervielfältigung der Inhalte zu kommerziellen Zwecken ist ohne Zustimmung des Urhebers untersagt.",
    "Eine Weitergabe der Daten an Dritte zu kommerziellen Zwecken findet nicht statt, versprochen.",
    "Durch den Besuch der Website werden Informationen über den Zugriff zu statistischen Zwecken gespeichert.",
  ]) assert.deepEqual(kinds(t), [], t);
  // Palavra isolada não basta.
  assert.deepEqual(kinds("Werbung · Marketing · Kontakt · Impressum · Datenschutz"), []);
  // Restrita a uma pessoa e a um canal.
  assert.deepEqual(kinds("Herr Max Muster wünscht keine Werbeanrufe und keine Werbung per Telefon."), [["identified", "person", "phone", "contact", 0]]);
  assert.deepEqual(kinds("Non desideriamo ricevere comunicazioni commerciali o pubblicitarie via e-mail.", "it"), [["identified", "company", "email", "contact", 0]]);
  // Outros idiomas.
  assert.deepEqual(kinds("We object to the use of our contact details for marketing purposes unless you have our prior written consent.", "en"), [["identified", "company", "all", "contact", 1]]);
  assert.deepEqual(kinds("A empresa não autoriza o uso dos dados deste site para fins de publicidade ou prospecção comercial.", "pt"), [["identified", "company", "all", "contact+data_use", 0]]);
  assert.deepEqual(kinds("Queda prohibido el uso de los datos de contacto de este aviso legal con fines publicitarios.", "es"), [["identified", "company", "legal_notice_contacts", "contact", 0]]);
  // Terceiro como sujeito: revisão, nunca oposição da empresa.
  assert.equal(classifySentence("Der Nutzer widerspricht hiermit der Verwendung seiner Daten zu Werbezwecken durch Dritte.").status, "review");
});

// Empresa alemã fictícia com perfil comprador (aderência) e aviso legal com a cláusula.
async function world(t) {
  const ctx = setup();
  t.after(ctx.close);
  const mk = async (name, website) => {
    const id = (await ctx.api("/api/companies", "POST", { legalName: name, countryCode: "DE", sourceLabel: "Teste (fictício)" })).data.id;
    ctx.DB.raw.prepare("UPDATE companies SET website=? WHERE id=?").run(website, id);
    ctx.DB.raw.prepare("INSERT INTO buyer_profiles(id,tenant_id,company_id,unit_key,product_id,profile_class,basis,icp_status,is_giant,updated_by) VALUES (?,?,?,'','product-05','trader_distributor','teste (fictício)','out_trader',0,'system-admin')").run(crypto.randomUUID(), "eag-internal", id);
    return id;
  };
  return { ...ctx, mk };
}
const admin = { tenant_id: "eag-internal", id: "system-admin", role: "admin" };
const req = () => new Request("https://x/api", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
const page = (b) => `<html lang="de"><body>${b}</body></html>`;
const CLAUSE = "<p>4. Datenschutz</p><p>Die Nutzung der Kontaktdaten des Impressums zur gewerblichen Werbung ist ausdrücklich nicht erwünscht, es sei denn der Anbieter hat zuvor seine schriftliche Einwilligung erteilt oder es besteht bereits eine Geschäftsbeziehung. Der Anbieter und alle auf dieser Website genannten Personen widersprechen hiermit jeder kommerziellen Verwendung und Weitergabe ihrer Daten.</p>";
const site = (pages, calls) => async (url) => {
  calls.n++;
  const u = new URL(url);
  const b = pages[`${u.hostname}${u.pathname}`];
  if (b instanceof Error) throw b;
  return b === undefined ? new Response("x", { status: 404, headers: { "content-type": "text/plain" } }) : new Response(b, { status: 200, headers: { "content-type": u.pathname.endsWith(".txt") ? "text/plain" : "text/html" } });
};

test("pesquisa: grava a oposição com fonte e alcance, não cadastra pessoas; reexecução sem duplicar; cláusula ausente não desbloqueia; falha não mexe", async (t) => {
  const { env, DB, mk } = await world(t);
  const id = await mk("Handel Nord GmbH (fictícia)", "https://handel-nord.example/");
  const v1 = {
    "handel-nord.example/robots.txt": "User-agent: *\nDisallow:",
    "handel-nord.example/": page('<a href="/team">Team</a><a href="/impressum">Impressum</a>'),
    "handel-nord.example/impressum": page(`<p>Impressum</p><p>Geschäftsführer: Max Muster</p><p>E-Mail: info@handel-nord.example</p>${CLAUSE}`),
    "handel-nord.example/team": page("<div><strong>Lea Lang</strong><br>Leitung Einkauf Rohkaffee</div>"),
  };
  const calls = { n: 0 };
  const r1 = await researchCompany(req(), env, admin, "rid", id, { fetch: site(v1, calls), siteFetch: site(v1, calls), now: "2026-10-27T10:00:00.000Z" });
  assert.equal(r1.added, 0, "nenhuma pessoa cadastrada: oposição ao uso comercial dos dados");
  assert.match(JSON.stringify(r1.sources), /oposição declarada ao uso comercial dos dados: \d+ pessoa\(s\) lida\(s\), nenhuma cadastrada/);
  const v = await objectionsView(env, "eag-internal", id);
  assert.deepEqual([v.active, v.identified, v.items.length], [true, true, 2]);
  assert.match(v.nextAction, /não há liberação nesta etapa/);
  assert.ok(v.items.every((o) => o.sourceUrl === "https://handel-nord.example/impressum" && o.detectedBy.includes("automaticamente") && o.firstSeenAt.startsWith("2026-10-27")));
  assert.ok(v.items.some((o) => o.quote.startsWith("Der Anbieter und alle")), "trecho original guardado (cifrado no banco)");
  assert.doesNotMatch(DB.raw.prepare("SELECT quote_encrypted q FROM contact_objections LIMIT 1").get().q, /Anbieter/);
  assert.match(v.items.find((o) => o.channels.includes("legal_notice_contacts")).interpretation, /dados de contato publicados no aviso legal/);
  // Leitura de canais também para (uso dos dados da empresa) e o cadastro manual é recusado no servidor.
  const ch = await researchChannels(env, admin, "rid", DB.raw.prepare("SELECT * FROM companies WHERE id=?").get(id), { siteFetch: site(v1, calls), now: () => "2026-10-27T10:00:00.000Z" });
  assert.equal(ch.status, "objection", "leitura de canais interrompida: oposição ao uso dos dados da empresa");
  // Reexecução depois do prazo, mesma página: nenhuma linha nova.
  DB.raw.prepare("UPDATE people_research SET refresh_after='2026-01-01T00:00:00.000Z'").run();
  await researchCompany(req(), env, admin, "rid", id, { fetch: site(v1, calls), siteFetch: site(v1, calls), now: "2027-06-01T10:00:00.000Z" });
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM contact_objections").get().n, 2);
  // Falha de acesso depois: nada muda.
  DB.raw.prepare("UPDATE people_research SET refresh_after='2026-01-01T00:00:00.000Z'").run();
  DB.raw.prepare("DELETE FROM research_cache WHERE source='impressum'").run();
  const down = { "handel-nord.example/robots.txt": new Error("rede"), "handel-nord.example/impressum": new Error("rede"), "handel-nord.example/impressum/": new Error("rede"), "handel-nord.example/de/impressum": new Error("rede"), "handel-nord.example/": new Error("rede") };
  await researchCompany(req(), env, admin, "rid", id, { fetch: site(down, calls), siteFetch: site(down, calls), now: "2027-07-01T10:00:00.000Z" });
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM contact_objections WHERE missing_since IS NOT NULL").get().n, 0, "falha não é ausência");
  // Página lida de novo sem a cláusula: registrada para revisão; a restrição continua.
  DB.raw.prepare("UPDATE people_research SET refresh_after='2026-01-01T00:00:00.000Z'").run();
  DB.raw.prepare("DELETE FROM research_cache WHERE source='impressum'").run();
  const v2 = { ...v1, "handel-nord.example/impressum": page("<p>Impressum</p><p>Geschäftsführer: Max Muster</p>") };
  await researchCompany(req(), env, admin, "rid", id, { fetch: site(v2, calls), siteFetch: site(v2, calls), now: "2027-08-01T10:00:00.000Z" });
  const after = await objectionsView(env, "eag-internal", id);
  assert.equal(after.active, true, "não desbloqueia sozinho");
  assert.ok(after.items.every((o) => o.missingSince && /restrição mantida até revisão/.test(o.missingNote)));
  assert.equal((await listPeople(env, admin, id)).people.length, 0, "dados de pessoas continuam fora do cadastro");
  // Reaproveitamento em outra commodity: a restrição acompanha a empresa.
  assert.match((await standingRestrictions(env, "eag-internal", id)).join(" "), /vale para qualquer commodity e pesquisa/);
});

test("alcance: empresa inteira bloqueia ficha e envio (sem chamar o provedor); pessoa ou canal só o abrangido; domínio compartilhado vai para revisão", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  const { api, env, DB } = ctx;
  t11Fixture(DB);
  Object.assign(env, { SENDER_NAME: "EAG Agro - Brasil", EAG_POSTAL_ADDRESS: "Rua Exemplo, 100 — Sertãozinho/SP", EAG_POSTAL_ADDRESS_CONFIRMED: "Rua Exemplo, 100 — Sertãozinho/SP", PUBLIC_BASE_URL: "https://compass.exemplo", UNSUB_TOKEN_KEY: Buffer.alloc(32, 7).toString("base64") });
  await api("/api/parameters/send_timezone", "PUT", { scope: "national", value: "America/Sao_Paulo", reason: "Fuso do teste" });
  DB.raw.prepare("UPDATE channels SET state='internal_test' WHERE channel='email'").run();
  const camp = await api("/api/campaigns", "POST", { productId: "product-06", market: "national", name: "Açúcar SP", originCity: "Sertãozinho", originUf: "SP", icp: { userSectors: ["balas"], sizeTarget: "medium", region: "SP", decisionRole: "Compras", influencerRole: "Qualidade" } });
  await api(`/api/campaigns/${camp.data.id}/activate`, "POST", { expectedVersion: 1 });
  const mkBr = async (name, cnpj, website) => {
    const co = (await api("/api/companies", "POST", { legalName: name, countryCode: "BR", registrationId: cnpj, registrationIdType: "CNPJ", sourceLabel: "teste" })).data.id;
    DB.raw.prepare("UPDATE companies SET website=? WHERE id=?").run(website, co);
    DB.raw.prepare("INSERT INTO company_units(id,tenant_id,company_id,cnpj,size_code,source_label,consulted_at) VALUES (?,'eag-internal',?,?,'05','teste','2026-09-23')").run(crypto.randomUUID(), co, cnpj);
    await api(`/api/companies/${co}/profiles`, "POST", { productId: "product-06", profileClass: "possible_final_consumer", basis: "CNAE e site" });
    return co;
  };
  const a = await mkBr("Doces Alfa Ltda. (fictícia)", "11222333000181", "https://doces-alfa.example/");
  const channel = (await api(`/api/companies/${a}/channels`, "POST", { email: "contato@doces-alfa.example", sourceUrl: "https://doces-alfa.example/contato", timezone: "America/Sao_Paulo" })).data.contactId;
  // Oposição da empresa inteira (texto fictício em português), gravada como na leitura do site.
  const company = DB.raw.prepare("SELECT * FROM companies WHERE id=?").get(a);
  const found = detectObjections("A empresa não autoriza o uso dos dados deste site para fins de publicidade ou prospecção comercial.", { url: "https://doces-alfa.example/aviso-legal", lang: "pt" });
  await recordObjections(env, admin, "rid", company, found, { okUrls: ["https://doces-alfa.example/aviso-legal"], at: "2026-10-27T10:00:00.000Z" });
  const ficha = await api("/api/fichas", "POST", { companyId: a, campaignId: camp.data.id, purpose: "identify_buyer", recipients: [channel] });
  assert.equal(ficha.status, 409);
  assert.equal(ficha.data.error.code, "contact_objection", "nem a ficha de identificação pelo canal geral");
  assert.equal((await api(`/api/companies/${a}/channels`, "POST", { email: "vendas@doces-alfa.example", sourceUrl: "https://doces-alfa.example/contato" })).status, 409, "cadastro de canal recusado");
  // Envio já enfileirado (simulado): bloqueado antes de qualquer chamada ao provedor.
  const row = { tenant_id: "eag-internal", company_id: a, contact_id: channel, commodity: "sugar", email_hash: await identifierHash(env, "eag-internal", "email", "contato@doces-alfa.example"), approval_id: "inexistente" };
  const sent = await preSendCheck(env, row, { campaignId: camp.data.id, market: "national" });
  assert.match(sent.block ?? "", /^objection_company/);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM send_log").get().n, 0);
  // Outra pesquisa ou outra commodity: continua (a restrição é da empresa).
  await api(`/api/companies/${a}/profiles`, "POST", { productId: "product-03", profileClass: "possible_final_consumer", basis: "teste" });
  assert.match((await standingRestrictions(env, "eag-internal", a)).join(" "), /qualquer contato comercial com a empresa/);

  // Pessoa ou canal: só o abrangido. Canal geral da empresa continua livre se a frase cita só uma pessoa.
  const b = await mkBr("Doces Beta Ltda. (fictícia)", "22333444000181", "https://doces-beta.example/");
  const companyB = DB.raw.prepare("SELECT * FROM companies WHERE id=?").get(b);
  await recordObjections(env, admin, "rid", companyB, detectObjections("Herr Max Muster wünscht keine Werbeanrufe und keine Werbung per Telefon.", { url: "https://doces-beta.example/impressum", lang: "de" }), { okUrls: [], at: "2026-10-27T10:00:00.000Z" });
  const rowsB = await objectionsFor(env, "eag-internal", b);
  assert.deepEqual(restrictionReasons(rowsB, { kind: "company_channel", emailHash: "h1" }), [], "canal geral (e-mail) não é abrangido");
  assert.deepEqual(restrictionReasons(rowsB), [], "não vira restrição da empresa inteira");
  const maxHash = await nameHash(env, "eag-internal", b, "Max Muster");
  assert.deepEqual(restrictionReasons(rowsB, { kind: "person", personNameHash: maxHash, phoneHash: "p1" }), ["objection_person"], "só a pessoa citada");
  assert.deepEqual(restrictionReasons(rowsB, { kind: "person", personNameHash: "outra-pessoa", phoneHash: "p1" }), [], "outra pessoa da empresa não é abrangida");
  // Domínio compartilhado: a mesma frase numa empresa que divide o site com outra vai para revisão; nada passa para a outra.
  const c = await mkBr("Doces Gama Ltda. (fictícia)", "33444555000181", "https://doces-alfa.example/");
  const companyC = DB.raw.prepare("SELECT * FROM companies WHERE id=?").get(c);
  await recordObjections(env, admin, "rid", companyC, found, { okUrls: [], at: "2026-10-27T10:00:00.000Z" });
  const vc = await objectionsView(env, "eag-internal", c);
  assert.deepEqual([vc.review, vc.identified], [true, false]);
  assert.match(vc.items[0].reason, /site compartilhado/);
  assert.equal((await objectionsView(env, "eag-internal", b)).items.length, 1, "a empresa B continua só com a própria frase");
  // Nada apagado: empresa, canal e perfis continuam.
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM contacts WHERE company_id=?").get(a).n, 1);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM buyer_profiles WHERE company_id=?").get(a).n, 2);
});
