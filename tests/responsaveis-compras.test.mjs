// Responsáveis por compras — testes SIMULADOS: pessoas, empresas e sites fictícios (.example); leitor com fetch falso;
// nada sai para a rede, nada é enviado, nenhum contato é criado.
import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/db.mjs";
import { normalizeTitle, commodityScope, extractPeople } from "../src/person-extraction.js";
import { researchCompany, listPeople } from "../src/people.js";

const GERMAN = /[äöüß]|\b(einkauf\w*|leiter\w*|gesch(ä|ae)ftsf\w*|inhaber\w*|ehemalig\w*|impressum|vertreten)\b/i;

test("cargo em vários idiomas → função em português, inglês e espanhol; compras de outra categoria ou commodity não valem", () => {
  const f = (t) => normalizeTitle(t).function;
  assert.deepEqual(["Leiter Einkauf", "Responsabile acquisti", "Jefe de compras", "Responsable achats", "Purchasing Manager", "Gerente de compras"].map(f), Array(6).fill("purchasing_head"));
  assert.equal(f("Einkäuferin Rohstoffe"), "raw_materials");
  assert.equal(f("Category Manager Kaffee"), "category");
  assert.deepEqual([f("Geschäftsführer"), f("Titolare"), f("Socio-gerente")], ["executive", "executive", "executive"]);
  assert.equal(normalizeTitle("Geschäftsführer").purchasing, false, "direção não vira compras");
  assert.equal(f("Marketing"), "other");
  const unknown = normalizeTitle("Bürokauffrau");
  assert.deepEqual([unknown.function, unknown.confirmed], [null, false]);
  for (const t of ["Leiter Einkauf", "Geschäftsführer", "Bürokauffrau", "Responsabile acquisti"]) for (const k of ["pt", "en", "es"]) assert.ok(!GERMAN.test(normalizeTitle(t)[k]), `${t} → ${normalizeTitle(t)[k]}`);
  assert.equal(commodityScope("Einkauf Rohkaffee", "coffee", "purchasing").scope, "declared");
  assert.equal(commodityScope("IT-Einkauf", "coffee", "purchasing").scope, "other_category", "compras de informática não comprovam café");
  assert.equal(commodityScope("Einkauf Rohkaffee", "corn", "purchasing").scope, "other_commodity", "café não vale para milho");
  assert.equal(commodityScope("Einkauf Rohstoffe", "coffee", "raw_materials").scope, "raw_materials");
  assert.equal(commodityScope("Einkauf", "coffee", "purchasing").scope, "unknown");
  assert.equal(commodityScope("Geschäftsführer", "coffee", "executive").scope, "not_purchasing");
});

test("extração: só nome com cargo ao lado; vínculo encerrado; e-mail pessoal, geral e de outro domínio", () => {
  const html = `<html lang="de"><body><h2>Ansprechpartner</h2>
    <div><strong>Anna Becker</strong><br>Leitung Einkauf Rohkaffee<br><a href="mailto:a.becker@roesterei.example">E-Mail</a></div>
    <div><strong>Peter Klein</strong><br>IT-Einkauf<br>info@roesterei.example</div>
    <div><strong>Lena Wolf</strong><br>Einkauf<br>lena.wolf@agentur.example</div>
    <p>Ehemaliger Einkaufsleiter: Karl Braun</p>
    <p>Unser Team freut sich auf Ihren Besuch in Hamburg</p><p>Sophie Lang</p></body></html>`;
  const ps = extractPeople({ url: "https://roesterei.example/team", html }, { siteHost: "roesterei.example", commodity: "coffee" });
  const by = Object.fromEntries(ps.map((p) => [p.name, p]));
  assert.deepEqual(Object.keys(by).sort(), ["Anna Becker", "Karl Braun", "Lena Wolf", "Peter Klein"], "nome solto (sem cargo) não entra");
  assert.equal(by["Anna Becker"].email, "a.becker@roesterei.example");
  assert.equal(by["Peter Klein"].email, null, "e-mail geral não vira contato da pessoa");
  assert.match(by["Lena Wolf"].emailNote, /outro domínio.*ambígua/, "domínio diferente: preservado para revisão");
  assert.equal(by["Karl Braun"].ended, true);
  // Casos da amostra real de 27/10 (texto fictício na mesma forma): trader da commodity; descrição só como indício;
  // cargo de outra área só conta pela descrição se ela disser o papel.
  const trader = `<html lang="de"><body>
    <div><strong>Klara Nord</strong><br>Coffee-Trader<br>Coffee-Trading ist ihre Leidenschaft und sie versorgt viele Röstereien in Deutschland.</div>
    <div><strong>Tom Ost</strong><br>Geschäftsführer<br>Tom ist seit über 20 Jahren im Rohkaffeehandel aktiv, viele Jahre im Ein- und Verkauf.</div>
    <div><strong>Willi West</strong><br>Handel, Logistik<br>Als Coffee Trader ist er Dein Ansprechpartner für Beratung und Auswahl.</div>
    <div><strong>Sara Süd</strong><br>Buchhaltung<br>Bei ihr sind die Zahlen sicher, in Zusammenarbeit mit vielen Kaffeebauern und Händlern.</div></body></html>`;
  const t2 = Object.fromEntries(extractPeople({ url: "https://trader.example/team", html: trader }, { siteHost: "trader.example", commodity: "coffee" }).map((p) => [p.name, p]));
  assert.deepEqual([t2["Klara Nord"].title.function, t2["Klara Nord"].scope.scope], ["trader", "declared"]);
  assert.deepEqual([t2["Tom Ost"].title.function, t2["Tom Ost"].bioPurchasing], ["executive", true]);
  assert.deepEqual([t2["Willi West"].title.function, t2["Willi West"].bioPurchasing], ["other", true]);
  assert.equal(t2["Sara Süd"].bioPurchasing, false, "contabilidade: menção solta na descrição não conta");
});

async function world(t) {
  const ctx = setup();
  t.after(ctx.close);
  const { api, DB } = ctx;
  const mk = async (legalName, website, country = "DE") => {
    const id = (await api("/api/companies", "POST", { legalName, countryCode: country, sourceLabel: "Teste (fictício)" })).data.id;
    DB.raw.prepare("UPDATE companies SET website=? WHERE id=?").run(website, id);
    DB.raw.prepare("INSERT INTO buyer_profiles(id,tenant_id,company_id,unit_key,product_id,profile_class,basis,icp_status,is_giant,updated_by) VALUES (?,?,?,'','product-05','possible_final_consumer','teste (fictício)','pending_size',0,'system-admin')").run(crypto.randomUUID(), "eag-internal", id);
    return id;
  };
  return { ...ctx, mk };
}
const admin = { tenant_id: "eag-internal", id: "system-admin", role: "admin" };
const req = () => new Request("https://x/api", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
const page = (body) => `<html lang="de"><body>${body}</body></html>`;
const siteOf = (pages, calls) => async (url) => {
  calls.n++;
  const u = new URL(url);
  const b = pages[`${u.hostname}${u.pathname}`];
  return b === undefined ? new Response("x", { status: 404, headers: { "content-type": "text/plain" } }) : new Response(b, { status: 200, headers: { "content-type": u.pathname.endsWith(".txt") ? "text/plain" : "text/html" } });
};

test("empresa: dimensões separadas, commodity por commodity, histórico preservado, homônimo, fontes conflitantes, reexecução e bloqueios", async (t) => {
  const { env, api, DB, mk } = await world(t);
  const team = `<a href="/team">Team</a>`;
  const v1 = {
    "roesterei.example/": page(team),
    "roesterei.example/team": page(`<div><strong>Anna Becker</strong><br>Leitung Einkauf Rohkaffee<br><a href="mailto:a.becker@roesterei.example">E-Mail</a></div>
      <div><strong>Peter Klein</strong><br>IT-Einkauf</div><div><strong>Maria Schulz</strong><br>Geschäftsführerin</div>`),
  };
  const calls = { n: 0 };
  const a = await mk("Rösterei Beispiel GmbH (fictícia)", "https://roesterei.example/");
  const r1 = await researchCompany(req(), env, admin, "rid", a, { fetch: siteOf(v1, calls), siteFetch: siteOf(v1, calls), now: "2026-10-27T10:00:00.000Z" });
  assert.ok(r1.added >= 3, JSON.stringify(r1.sources));
  let v = await listPeople(env, admin, a, { productId: "product-05", now: "2026-10-27T10:00:00.000Z" });
  const by = Object.fromEntries(v.people.map((p) => [p.name, p]));
  assert.equal(by["Anna Becker"].buyer.level, "purchasing_commodity");
  assert.equal(by["Anna Becker"].buyer.contact.state, "confirmed_source");
  assert.equal(by["Peter Klein"].buyer.level, "purchasing_other", "comprador de outra categoria");
  assert.equal(by["Maria Schulz"].buyer.level, "possible_match", "diretora sem função de compras comprovada");
  assert.match(by["Maria Schulz"].buyer.pending.join(" "), /função de compras não comprovada/);
  for (const p of v.people) assert.match(p.buyer.pending.join(" "), /autoridade comercial não confirmada/);
  assert.match(v.automation.assisted, /pesquisa assistida/);
  // Idioma: cargo normalizado, resumos e pendências sem termos em alemão (fonte em alemão é traduzida e marcada).
  for (const p of v.people) {
    assert.ok(!GERMAN.test(`${p.title} ${p.buyer.titlePt} ${p.buyer.pending.join(" ")} ${p.buyer.role.summary} ${p.buyer.employment.summary}`), p.title);
    assert.match(p.buyer.role.summary, /resumo traduzido do alemão/);
  }
  // Reexecução dentro do prazo: nenhuma consulta, nenhuma linha nova.
  const ev1 = DB.raw.prepare("SELECT COUNT(*) n FROM person_evidence").get().n;
  const n1 = calls.n;
  const again = await researchCompany(req(), env, admin, "rid", a, { fetch: siteOf(v1, calls), siteFetch: siteOf(v1, calls), now: "2026-11-01T10:00:00.000Z" });
  assert.deepEqual([again.reused, calls.n, DB.raw.prepare("SELECT COUNT(*) n FROM person_evidence").get().n], [true, n1, ev1]);
  // Segunda commodity da empresa (milho) e site novo depois do prazo: Anna saiu; Peter mudou de cargo.
  DB.raw.prepare("INSERT INTO buyer_profiles(id,tenant_id,company_id,unit_key,product_id,profile_class,basis,icp_status,is_giant,updated_by) VALUES (?,?,?,'','product-03','possible_final_consumer','teste (fictício)','pending_size',0,'system-admin')").run(crypto.randomUUID(), "eag-internal", a);
  const v2 = { "roesterei.example/": page(team), "roesterei.example/team": page(`<div><strong>Peter Klein</strong><br>Einkauf Rohkaffee und Getreide</div><div><strong>Maria Schulz</strong><br>Geschäftsführerin</div>`) };
  await researchCompany(req(), env, admin, "rid", a, { fetch: siteOf(v2, calls), siteFetch: siteOf(v2, calls), now: "2027-06-01T10:00:00.000Z" });
  v = await listPeople(env, admin, a, { productId: "product-05", now: "2027-06-01T10:00:00.000Z" });
  const anna = v.people.find((p) => p.name === "Anna Becker");
  assert.equal(anna.buyer.employment.state, "not_confirmed", "não aparece mais: vínculo atual não confirmado");
  assert.ok(anna.buyer.history.some((h) => h.dimension === "employment" && h.state === "confirmed_source" && h.date === "2026-10-27"), "vínculo anterior preservado no histórico");
  const corn = await listPeople(env, admin, a, { productId: "product-03", now: "2027-06-01T10:00:00.000Z" });
  assert.equal(corn.people.find((p) => p.name === "Anna Becker").buyer.level !== "purchasing_commodity", true, "decisora de café não é copiada para milho");
  assert.equal(corn.people.find((p) => p.name === "Peter Klein").buyer.level, "purchasing_commodity", "duas commodities com fundamento próprio (café e grãos na mesma linha)");
  assert.equal(v.people.find((p) => p.name === "Peter Klein").buyer.level, "purchasing_commodity");
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM person_candidates WHERE company_id=?").get(a).n, 3, "mesma pessoa reaproveitada, sem duplicar");
  // Homônimo em outra empresa: não é fundido; vai para conferência.
  const b = await mk("Andere Kaffee GmbH (fictícia)", "https://andere.example/");
  const vb = { "andere.example/": page(`<p>Einkauf: Anna Becker</p>`) };
  await researchCompany(req(), env, admin, "rid", b, { fetch: siteOf(vb, calls), siteFetch: siteOf(vb, calls), now: "2027-06-02T10:00:00.000Z" });
  const hb = (await listPeople(env, admin, b, { productId: "product-05" })).people[0];
  assert.match(hb.buyer.review.join(" "), /mesmo nome em outra empresa cadastrada: homônimo ou mudança de empresa — não fundido/);
  assert.equal(DB.raw.prepare("SELECT COUNT(DISTINCT company_id) n FROM person_candidates WHERE id IN (SELECT person_id FROM person_evidence)").get().n, 2);
  // Fontes conflitantes: aviso legal (atual) × site (vínculo encerrado), na mesma data.
  const c = await mk("Dritte Rösterei GmbH (fictícia)", "https://dritte.example/");
  const vc = { "dritte.example/robots.txt": "User-agent: *\nDisallow:", "dritte.example/": page(`<a href="/impressum">Impressum</a><p>Ehemaliger Geschäftsführer: Max Muster</p>`), "dritte.example/impressum": page(`<p>Impressum</p><p>Geschäftsführer: Max Muster</p>`) };
  await researchCompany(req(), env, admin, "rid", c, { fetch: siteOf(vc, calls), siteFetch: siteOf(vc, calls), now: "2027-06-03T10:00:00.000Z" });
  const max = (await listPeople(env, admin, c, { productId: "product-05" })).people.find((p) => p.name === "Max Muster");
  assert.equal(max.buyer.employment.state, "conflict");
  assert.match(max.buyer.review.join(" "), /vínculo atual e outra, vínculo encerrado/);
  // Bloqueios: nada vira contato, ficha ou envio; pessoa fica "a validar".
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM contacts").get().n, 0);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM fichas").get().n, 0);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM send_outbox").get().n, 0);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM person_candidates WHERE status<>'to_validate'").get().n, 0);
});
