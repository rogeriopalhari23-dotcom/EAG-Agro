// Papel comercial (consumidor/processador, importador, trader, distribuidor, desconhecido) — testes SIMULADOS: empresas
// fictícias, domínios .invalid/.example e fontes falsas; nada sai para a rede.
import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/db.mjs";
import { sources, keepCountries, tradeParams, driver } from "./helpers/trade.mjs";
import { consolidateRoles, fitsSegment, matchesRoleFilter, profileClassFor, rolesSummary } from "../src/commercial-roles.js";
import { roleSignalsFromText } from "../src/role-signals.js";
import { discover, validateCandidates, readCandidateRoles, accept } from "../src/discovery.js";
import { existingCompatible } from "../src/compatibility.js";
import { assess } from "../src/rodada/qualify.js";
import * as wd from "../src/web-discovery.js";
import { canHaveFicha } from "../src/profiles.js";

const sig = (role, extra = {}) => ({ role, state: "declared", commodity: "coffee", source: "fonte A", url: "https://a.invalid/", date: "2026-10-27", quote: "trecho", ...extra });

test("regra: ausência, papéis múltiplos, conflito, repetição entre fontes e outra commodity", () => {
  // Sem evidência: papel desconhecido, sem revisão (nada concreto a decidir).
  const none = consolidateRoles([], "coffee");
  assert.deepEqual([none.unknown, none.multiple, none.review.length, rolesSummary(none)], [true, false, 0, "papel desconhecido"]);
  assert.equal(profileClassFor(none), "unconfirmed");
  // Torrefação que importa: os dois papéis, cada um com o fundamento; prioridade de consumidor preservada.
  const dual = consolidateRoles([sig("consumer_processor", { quote: "wir rösten" }), sig("importer", { quote: "wir importieren Rohkaffee" })], "coffee");
  assert.deepEqual(dual.roles.map((r) => [r.role, r.state]), [["consumer_processor", "declared"], ["importer", "declared"]]);
  assert.equal(dual.multiple, true);
  assert.equal(profileClassFor(dual), "possible_final_consumer");
  assert.ok(fitsSegment(dual, "processor") && fitsSegment(dual, "trader"), "conta nos dois segmentos");
  // Só torrefação: não preenche o segmento de importadores.
  const roaster = consolidateRoles([sig("consumer_processor")], "coffee");
  assert.equal(fitsSegment(roaster, "trader"), false);
  // Importador puro: não é descartado; vai para o segmento de comércio, classificação à parte (K3).
  const imp = consolidateRoles([sig("importer")], "coffee");
  assert.deepEqual([fitsSegment(imp, "trader"), fitsSegment(imp, "processor"), profileClassFor(imp)], [true, false, "trader_distributor"]);
  // Repetição entre fontes: um papel, dois fundamentos.
  const rep = consolidateRoles([sig("importer"), sig("importer", { source: "fonte B", url: "https://b.invalid/" })], "coffee");
  assert.deepEqual([rep.roles.length, rep.roles[0].basis.length], [1, 2]);
  // Fontes conflitantes: o papel não conta e vai para revisão com as duas fontes.
  const conf = consolidateRoles([sig("importer"), { role: "any", negates: true, state: "declared", commodity: null, source: "fonte B", url: "https://b.invalid/", quote: "prestador de logística" }], "coffee");
  assert.deepEqual([conf.roles[0].state, conf.unknown, conf.review.length], ["conflict", true, 1]);
  assert.match(conf.review[0].reason, /fonte A indica; fonte B contradiz/);
  assert.equal(fitsSegment(conf, "trader"), false);
  // Outra commodity: importar café não comprova importar milho.
  const corn = consolidateRoles([sig("importer")], "corn");
  assert.deepEqual([corn.unknown, corn.otherCommodity.map((x) => `${x.role}:${x.commodity}`)], [true, ["importer:coffee"]]);
  // Declaração genérica (sem a commodity): indício, nunca atividade declarada.
  assert.equal(consolidateRoles([sig("importer", { commodity: null })], "coffee").roles[0].state, "indication");
  // Filtros da tela.
  assert.deepEqual(["consumer_processor", "importer", "trader", "multiple", "unknown", "review"].map((f) => matchesRoleFilter(dual, f)), [true, true, false, true, false, false]);
  assert.equal(matchesRoleFilter(conf, "review"), true);
});

test("leitura por frase: nome, domínio e palavra solta não classificam; negação, fornecedor e outra commodity", () => {
  const r = (text, commodity = "coffee", names = []) => roleSignalsFromText(text, { commodity, names }).map((x) => `${x.role}:${x.state}${x.negates ? ":neg" : ""}${x.commodity && x.commodity !== commodity ? `:${x.commodity}` : ""}`);
  assert.deepEqual(r("Willkommen bei Alfa Coffee Trading Import GmbH. Impressum und Kontakt der Firma.", "coffee", ["Alfa Coffee Trading Import GmbH"]), [], "nome da empresa retirado");
  assert.deepEqual(r("Besuchen Sie www.kaffee-import-handel.invalid für mehr Informationen heute."), [], "domínio não classifica");
  assert.deepEqual(r("Startseite | Import | Export | Kontakt"), [], "menu: palavra solta");
  // Casos vistos na amostra real de 27/10 (texto fictício na mesma forma): título com o nome curto e menu em maiúsculas.
  assert.deepEqual(r("Beta Kaffee Handel Nord - Dein Rohkaffeehandel STARTSEITE ROHKAFFEE NACHHALTIGKEIT ÜBER UNS KONTAKT Folge uns", "coffee", ["BKH Beta Kaffee Handel Nord GmbH"]), [], "título e menu não classificam");
  assert.deepEqual(r("Home About Us Green Coffee Service Fair Coffee Menu Toggle Specialist", "coffee"), [], "navegação em inglês");
  assert.deepEqual(r("Wir rösten unseren Kaffee täglich frisch. Unsere Rohkaffees importieren wir direkt aus Brasilien."), ["consumer_processor:declared", "importer:declared"]);
  assert.deepEqual(r("Wir sind ein Importeur für Lebensmittel aus aller Welt."), ["importer:indication"], "genérico: indício");
  assert.deepEqual(r("Wir importieren keine Rohware selbst, wir rösten Kaffee aus deutschem Großhandel."), ["importer:declared:neg", "consumer_processor:declared"], "negação na oração; fornecedor citado não é papel");
  assert.deepEqual(r("Wir sind nicht nur Händler von Rohkaffee, sondern auch Importeur von Rohkaffee.").sort(), ["importer:declared", "trader:declared"], "'nicht nur' soma");
  assert.deepEqual(r("Wir importieren Kaffee aus Brasilien seit vielen Jahren.", "corn"), ["importer:declared:coffee"], "café na busca de milho");
  // Cooperativa sozinha não decide o papel.
  assert.deepEqual(r("Wir sind eine Genossenschaft mit langer Tradition in der Region.", "corn"), []);
});

async function world(t) {
  const ctx = setup();
  t.after(ctx.close);
  keepCountries(ctx.DB, ["DEU", "CHN"]);
  await tradeParams(ctx.api, { period_default_months: 12 });
  const d = driver(ctx.env, sources(), { at: "2026-10-10T12:00:00.000Z" });
  await d.start();
  await d.drain();
  const analysis = (await ctx.api("/api/country-analyses", "POST", { iso3: "DEU" })).data;
  const sel = await ctx.api(`/api/country-analyses/${analysis.id}/selections`, "POST", { items: [{ productId: "product-05", label: "Café", hs6: ["090111"] }] });
  const s = (await ctx.api(`/api/campaigns/${sel.data.campaigns[0].id}/foreign-search`, "POST", { confirm: true })).data;
  return { ...ctx, searchId: s.id };
}
const admin = { tenant_id: "eag-internal", id: "system-admin", role: "admin" };
const req = (b = {}) => new Request("https://x/api", { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } });
const li = (slug, name, site) => `<li data-zip="10000" data-alphabetic="a"><p><strong>${name}</strong></p><p>20457 Hamburg</p>${site ? `<p><a href="${site}" target="_blank">Website</a></p>` : ""}<a href="/de/kaffeekontakte/${slug}/">Zum Profil</a></li>`;
const DIRECTORY = `<ul class="company-list">${[li("nord-import", "Nord Rohkaffee Import GmbH (fictícia)", "https://nord.example/"), li("sued-roest", "Süd Rösterei GmbH (fictícia)", "https://sued.example/"), li("leer", "Leer Kaffee GmbH (fictícia)", "https://leer.example/"), li("doppel", "Doppel Kaffee GmbH (fictícia)", "https://doppel.example/")].join("")}</ul>`;
// Perfis do diretório: 2 com texto, 2 vazios (como 26 de 50 na amostra real de 23/10).
const PROFILES = {
  "nord-import": "Wir sind Importeur von Rohkaffee und beliefern Röstereien in ganz Deutschland.",
  "sued-roest": "In unserer Rösterei rösten wir Kaffee aus aller Welt.",
  leer: "",
  doppel: "",
};
const kv = () => {
  const calls = { profile: 0 };
  const f = async (url) => {
    const u = new URL(url);
    if (u.searchParams.has("s")) return new Response(DIRECTORY, { status: 200 });
    calls.profile++;
    const slug = u.pathname.split("/").filter(Boolean).pop();
    return new Response(`<html><h4>PROFIL</h4> ${PROFILES[slug] ?? ""} <h4>KONTAKTINFORMATIONEN</h4></html>`, { status: 200 });
  };
  return { calls, f };
};
// Sites das empresas: o de "doppel" mostra torra E importação; o de "leer" não diz nada de papel; o de "nord" contradiz
// o diretório (descreve só logística).
const SITES = {
  "nord.example": "Wir sind Logistikdienstleister. Wir importieren keine Rohkaffees und handeln nicht mit Kaffee. Unsere Lager stehen in Hamburg und Bremen für Kunden aus ganz Europa bereit.",
  "sued.example": "Willkommen in unserer Rösterei in Passau. Wir rösten jeden Tag frisch für Cafés und Gastronomie in der ganzen Region und darüber hinaus mit viel Liebe.",
  "leer.example": "Willkommen auf unserer Seite. Hier finden Sie Neuigkeiten, Termine und unsere Öffnungszeiten für das ganze Jahr. Wir freuen uns auf Ihren Besuch bei uns.",
  "doppel.example": "Wir rösten unseren Kaffee selbst in Hamburg. Den Rohkaffee importieren wir direkt von Kooperativen in Brasilien und Kolumbien, ohne Zwischenhandel, seit vielen Jahren.",
};
const siteFetch = (calls) => async (url) => {
  calls.n++;
  const host = new URL(url).hostname;
  return new Response(`<html><body><p>${SITES[host] ?? ""} Öffnungszeiten, Anfahrt und Kontakt finden Sie auf den Unterseiten dieser Webseite.</p></body></html>`, { status: 200, headers: { "content-type": "text/html" } });
};

test("radar: diretório aceito antes da leitura é corrigido; site traz o segundo papel; segmento conta por papel; reexecução não consulta de novo", async (t) => {
  const { env, api, DB, searchId } = await world(t);
  const k1 = kv();
  await discover(req({ source: "de_coffee_assoc" }), env, admin, "rid", searchId, { fetch: k1.f });
  // O defeito observado: o fluxo automático aceitava os membros sem ler o perfil — todos viravam "possível consumidora".
  const d0 = (await api(`/api/foreign-searches/${searchId}/discovery`)).data;
  assert.equal(d0.counts.byRole.unknown, 4, "membro do diretório sem perfil lido: papel desconhecido, não consumidor");
  await accept(req({ ids: d0.processors.map((c) => c.id) }), env, admin, "rid", searchId);
  const cls = () => Object.fromEntries(DB.raw.prepare("SELECT c.legal_name n,b.profile_class k FROM buyer_profiles b JOIN companies c ON c.id=b.company_id WHERE b.product_id='product-05'").all().map((r) => [r.n.split(" ")[0], r.k]));
  assert.deepEqual(cls(), { Nord: "unconfirmed", Süd: "unconfirmed", Leer: "unconfirmed", Doppel: "unconfirmed" });
  // Perfis lidos depois do aceite: o papel das já aceitas é corrigido (empresa e perfil criado por automação).
  const v = await validateCandidates(req({ limit: 40 }), env, admin, "rid", searchId, { fetch: k1.f, pause: async () => {} });
  assert.equal(v.checked, 4);
  assert.deepEqual(cls(), { Nord: "trader_distributor", Süd: "possible_final_consumer", Leer: "unconfirmed", Doppel: "unconfirmed" });
  // Site da própria empresa: segundo papel da torrefação que importa; conflito do importador com o próprio site.
  const calls = { n: 0 };
  const r1 = await readCandidateRoles(req({ limit: 25 }), env, admin, "rid", searchId, { siteFetch: siteFetch(calls) });
  assert.deepEqual([r1.read, r1.fetchedSites, r1.remaining], [4, 4, 0]);
  const d = (await api(`/api/foreign-searches/${searchId}/discovery`)).data;
  const by = Object.fromEntries([...d.processors, ...d.traders].map((c) => [c.name.split(" ")[0], c.roles]));
  assert.deepEqual(by.Doppel.roles.map((r) => [r.role, r.state]), [["consumer_processor", "declared"], ["importer", "declared"]]);
  assert.equal(by.Doppel.multiple, true);
  assert.equal(by.Leer.unknown, true, "site sem frase de papel: continua desconhecido");
  assert.ok(by.Nord.review.length > 0, "diretório diz importador, o site nega: conflito para revisão");
  assert.ok(by.Nord.roles.find((r) => r.role === "importer").basis.some((b) => /perfil da própria empresa/.test(b.source)));
  assert.deepEqual(d.counts.byRole, { consumer_processor: 2, importer: 1, trader: 0, distributor: 0, multiple: 1, unknown: 2, review: 1 });
  // Segmentos da busca complementar: torrefação não preenche importadores; a empresa de dois papéis conta nos dois.
  const st = await wd.foreignWebStatus(env, admin, searchId);
  const seg = Object.fromEntries(st.segments.map((g) => [g.key, g.pertinent]));
  assert.deepEqual(seg, { roaster: 2, trader: 1 });
  // Resumo da empresa no resultado da busca, com o mesmo papel; cadastro único.
  const res = (await api(`/api/foreign-searches/${searchId}`)).data;
  const cards = Object.values(res.groups).flat();
  assert.equal(cards.length, 4);
  assert.equal(cards.find((c) => c.name.startsWith("Doppel")).commercialRoles.multiple, true);
  assert.equal(res.metrics.yield.byRole.importer, 1);
  assert.equal(DB.raw.prepare("SELECT COUNT(DISTINCT company_id) n FROM company_commercial_roles").get().n, 3);
  // Bloqueios comerciais intactos: papel não confirma compra, não cria contato, ficha nem aprovação.
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM company_conditions WHERE status='confirmed'").get().n, 0);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM fichas").get().n, 0);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM contacts").get().n, 0);
  const tp = DB.raw.prepare("SELECT b.* FROM buyer_profiles b JOIN companies c ON c.id=b.company_id WHERE c.legal_name LIKE 'Doppel%'").get();
  assert.notEqual(tp.profile_class, "final_consumer_confirmed");
  assert.equal(canHaveFicha({ icp_status: "out_trader" }).ok, false, "trader segue fora sem exceção (K3)");
  // Reexecução: nada é lido de novo e nada muda.
  const snap = JSON.stringify(DB.raw.prepare("SELECT * FROM company_commercial_roles ORDER BY company_id,role,source_url").all());
  const r2 = await readCandidateRoles(req({ limit: 25 }), env, admin, "rid", searchId, { siteFetch: siteFetch(calls) });
  const v2 = await validateCandidates(req({ limit: 40 }), env, admin, "rid", searchId, { fetch: k1.f, pause: async () => {} });
  assert.deepEqual([r2.read, v2.checked, calls.n, k1.calls.profile], [0, 0, 4, 4]);
  assert.equal(JSON.stringify(DB.raw.prepare("SELECT * FROM company_commercial_roles ORDER BY company_id,role,source_url").all()), snap);
  // Outra busca do mesmo site e commodity: cache, sem nova leitura.
  DB.raw.prepare("UPDATE discovery_candidates SET roles_json=NULL").run();
  DB.raw.prepare("UPDATE discovery_candidates SET roles_json='{\"signals\":[],\"read\":{}}'").run();
  const r3 = await readCandidateRoles(req({ limit: 25 }), env, admin, "rid", searchId, { siteFetch: siteFetch(calls) });
  assert.deepEqual([r3.read, r3.fetchedSites, r3.reusedFromCache, calls.n], [4, 0, 4, 4]);
});

test("reaproveitamento em outra commodity e nas Rodadas: papel de café não vale para milho; evidência de outra commodity não entra", async (t) => {
  const { env, api, DB, searchId } = await world(t);
  const k1 = kv();
  await discover(req({ source: "de_coffee_assoc" }), env, admin, "rid", searchId, { fetch: k1.f });
  await validateCandidates(req({ limit: 40 }), env, admin, "rid", searchId, { fetch: k1.f, pause: async () => {} });
  const d = (await api(`/api/foreign-searches/${searchId}/discovery`)).data;
  await accept(req({ ids: [...d.processors, ...d.traders].map((c) => c.id) }), env, admin, "rid", searchId);
  const corn = DB.raw.prepare("SELECT * FROM products WHERE id='product-03'").get();
  const coffee = DB.raw.prepare("SELECT * FROM products WHERE id='product-05'").get();
  assert.deepEqual(await existingCompatible(env, "eag-internal", { product: corn, market: "international", iso2: "DE" }), [], "papel de café não torna a empresa compatível com milho");
  // Na mesma commodity (outro produto de café), o papel registrado é motivo para investigar, com o importador separado.
  DB.raw.prepare("DELETE FROM buyer_profiles").run();
  const same = await existingCompatible(env, "eag-internal", { product: coffee, market: "international", iso2: "DE" });
  const nord = same.find((x) => x.name.startsWith("Nord"));
  assert.ok(nord && nord.trader && /importador/.test(nord.roles));
  assert.ok(same.find((x) => x.name.startsWith("Süd") && !x.trader));
  // Rodadas: a mesma regra pelos tipos de evidência; evidência marcada com outra commodity é ignorada.
  const config = { commodity: { code: "corn", label: "milho de teste" }, evidence: { confirming: ["own_source", "official_record"], maxAgeDays: null } };
  const a = assess({ evidence: [{ kind: "import", strength: "own_source", url: "https://x.invalid", quote: "importamos café", commodity: "coffee" }, { kind: "commodity_use", strength: "own_source", url: "https://x.invalid", quote: "fabricamos ração" }, { kind: "import", strength: "directory", url: "https://d.invalid", quote: "importador" }] }, config);
  assert.deepEqual(a.roles.roles.map((r) => [r.role, r.state]), [["consumer_processor", "declared"], ["importer", "indication"]]);
});
