// Canais corporativos publicados no site oficial — testes SIMULADOS: empresas e sites fictícios (.example/.invalid),
// leitor com fetch falso; nada sai para a rede, nada é enviado, nenhum crédito de validação é usado.
import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/db.mjs";
import { simulatedSiteTransport } from "./helpers/site-transport.mjs";
import { extractFromPage, readChannels, PURPOSES, RESEARCH_LABEL, KIND_LABEL, purposeBasis, channelStatus } from "../src/channel-extraction.js";
import { researchChannels, channelsView } from "../src/company-channels.js";

const page = (body, lang = "it") => `<html lang="${lang}"><head><title>x</title></head><body>${body}</body></html>`;
const site = (pages, calls = { n: 0 }) => async (url) => {
  calls.n++;
  const u = new URL(url);
  const body = pages[`${u.hostname}${u.pathname}`];
  if (body === undefined) return new Response("não encontrado", { status: 404, headers: { "content-type": "text/plain" } });
  if (body instanceof Response) return body;
  return new Response(body, { status: 200, headers: { "content-type": u.pathname === "/robots.txt" ? "text/plain" : "text/html" } });
};

test("extração: finalidade publicada, compras só quando expressa, não comerciais marcados, outra entidade e pessoa fora", () => {
  const html = page(`<p>Contatti: info@torrefazione.example</p><p>Ufficio acquisti: acquisti@torrefazione.example</p>
    <p>Privacy: privacy@torrefazione.example · Lavora con noi: jobs@torrefazione.example · Stampa: press@torrefazione.example</p>
    <p>Assistenza: support@torrefazione.example · mario.rossi@torrefazione.example · Sito di web@agenzia.example</p>
    <p>ordini (at) torrefazione.example</p><p>Tel. +39 02 1234 5678 · Fax +39 02 1234 9999</p>`);
  const r = extractFromPage({ url: "https://www.torrefazione.example/contatti", html }, { siteHost: "torrefazione.example" });
  const by = Object.fromEntries(r.channels.map((c) => [c.value, c.purpose]));
  assert.equal(by["info@torrefazione.example"], "general", "contato geral não vira compras");
  assert.equal(by["acquisti@torrefazione.example"], "purchasing", "compras expressamente indicadas");
  assert.deepEqual(["privacy", "recruiting", "press", "support"].map((p) => Object.values(by).includes(p)), [true, true, true, true]);
  assert.equal(PURPOSES.privacy.commercial || PURPOSES.press.commercial || PURPOSES.recruiting.commercial || PURPOSES.support.commercial, false);
  assert.equal(by["ordini@torrefazione.example"], "unknown", "forma (at) publicada é lida; finalidade não indicada");
  assert.equal(by["+390212345678"], "general");
  assert.ok(!Object.keys(by).includes("+390212349999"), "fax fora");
  assert.ok(!Object.keys(by).some((v) => v.includes("agenzia") || v.includes("mario.rossi")));
  assert.deepEqual(r.excluded.map((e) => e.reason).sort(), ["other_entity", "personal"]);
  // Rótulo de menu longe do canal não muda a finalidade (só o trecho imediatamente antes conta).
  const nav = extractFromPage({ url: "https://www.torrefazione.example/", html: page(`<nav>Privacy Lavora con noi Stampa Contatti Chi siamo Prodotti Negozio online e molto altro ancora</nav><p>Scrivici a info@torrefazione.example</p>`) }, { siteHost: "torrefazione.example" });
  assert.equal(nav.channels[0].purpose, "general");
  // Casos da amostra real de 27/10 (texto fictício na mesma forma): rótulo mais próximo vence; link tel: vazio não conta.
  const near = extractFromPage({ url: "https://y.example/", html: page(`<p>Política de Privacidad Aviso Legal CONTACTO info@y.example <a href="tel:+34981000000">+34 981 00 00 00</a></p><a href="tel:2000000000"></a>`, "es") }, { siteHost: "y.example" });
  assert.deepEqual(near.channels.map((c) => [c.kind, c.value, c.purpose]), [["email", "info@y.example", "general"], ["phone", "+34981000000", "general"]]);
  // Sem e-mail publicado: nada é deduzido do domínio.
  assert.deepEqual(extractFromPage({ url: "https://x.example/", html: page("<p>Siamo una torrefazione a Milano dal 1950.</p>") }, { siteHost: "x.example" }).channels, []);
  // Resumo da finalidade em português, com o idioma da fonte, sem o termo original.
  const basis = purposeBasis(r.channels.find((c) => c.value.startsWith("acquisti@")));
  assert.equal(basis, "setor de compras — pelo endereço publicado; resumo traduzido do italiano");
  assert.ok(!/acquisti/i.test(basis));
});

test("leitura: robots, bloqueio, indisponível, JavaScript, redirecionamento para outro domínio — pendência concreta", async () => {
  const ok = { "a.example/robots.txt": "User-agent: *\nDisallow:", "a.example/": page(`<a href="/contatti">Contatti</a>`), "a.example/contatti": page(`<p>Scrivici: info@a.example</p><form><input type="email"><textarea></textarea></form>`) };
  const r = await readChannels("https://a.example/", site(ok));
  assert.equal(r.status, "ok");
  assert.deepEqual(r.channels.map((c) => c.kind).sort(), ["contact_form", "contact_page", "email"]);
  assert.equal((await readChannels("https://b.example/", site({ "b.example/robots.txt": "User-agent: *\nDisallow: /", "b.example/": page("x") }))).status, "blocked_by_robots");
  assert.equal((await readChannels("https://c.example/", site({ "c.example/": new Response("no", { status: 403, headers: { "content-type": "text/html" } }) }))).status, "blocked");
  assert.equal((await readChannels("https://d.example/", async () => { throw new Error("rede"); })).status, "unavailable");
  assert.equal((await readChannels("https://e.example/", site({ "e.example/": page(`<div id="app"></div><script src="/app.js"></script>`) }))).status, "js_required");
  const redirect = async (url) => new Response(null, { status: 302, headers: { location: "https://outra-empresa.example/" } });
  assert.equal((await readChannels("https://f.example/", redirect)).status, "redirect_other_domain");
  for (const k of Object.keys(RESEARCH_LABEL)) assert.ok(RESEARCH_LABEL[k]);
});

test("empresa: grava com fonte e data, reexecução sem consulta nem duplicação, canal registrado preservado com divergência, site do grupo e falha posterior", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  const { env, api, DB } = ctx;
  const actor = { tenant_id: "eag-internal", id: "system-prospect", role: "system" };
  const mk = async (legalName, website, countryCode = "IT") => {
    const id = (await api("/api/companies", "POST", { legalName, countryCode, sourceLabel: "Teste (fictício)" })).data.id;
    DB.raw.prepare("UPDATE companies SET website=? WHERE id=?").run(website, id);
    return DB.raw.prepare("SELECT * FROM companies WHERE id=?").get(id);
  };
  const pages = { "www.rossi.example/": page(`<p>Ufficio acquisti: acquisti@rossi.example · Contatti: info@rossi.example · privacy@rossi.example</p><p>Tel. +39 02 5555 1234</p>`) };
  const calls = { n: 0 };
  const c = await mk("Torrefazione Rossi S.r.l. (fittizia)", "https://www.rossi.example/");
  // Canal registrado antes (revisado), diferente do que o site publica hoje.
  const reg = await api(`/api/companies/${c.id}/channels`, "POST", { email: "vendite@rossi.example", sourceUrl: "https://www.rossi.example/vecchia", sourceKind: "company_site" });
  assert.equal(reg.status, 201);
  const r1 = await researchChannels(env, actor, "rid", c, { siteFetch: site(pages, calls), now: () => "2026-10-27T10:00:00.000Z" });
  assert.deepEqual([r1.status, r1.added], ["ok", 4]);
  const v = await channelsView(env, "eag-internal", c.id);
  assert.equal(v.status.state, "purchasing");
  assert.equal(v.status.label, "canal de compras publicado");
  const buy = v.channels.find((x) => x.value === "acquisti@rossi.example");
  assert.deepEqual([buy.purpose, buy.commercial, buy.sourceUrl, buy.checkedAt.slice(0, 10), buy.unit], ["purchasing", true, "https://www.rossi.example/", "2026-10-27", null]);
  assert.match(buy.statusLabel, /não validado para envio/);
  assert.equal(v.channels.find((x) => x.value === "privacy@rossi.example").commercial, false);
  assert.equal(v.divergences.length, 1, "canal registrado ausente do site: divergência visível");
  assert.equal(v.registered[0].email, "vendite@rossi.example", "canal registrado preservado");
  assert.match(v.notice, /não identifica a pessoa decisora/);
  // Reexecução dentro do prazo: nenhuma consulta e nenhuma linha nova.
  const before = calls.n;
  const r2 = await researchChannels(env, actor, "rid", c, { siteFetch: site(pages, calls), now: () => "2026-10-28T10:00:00.000Z" });
  assert.deepEqual([r2.reused, calls.n], [true, before]);
  // Depois do prazo, mesma página: atualiza a data, sem duplicar.
  await researchChannels(env, actor, "rid", c, { siteFetch: site(pages, calls), now: () => "2027-02-01T10:00:00.000Z" });
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM company_channels WHERE company_id=?").get(c.id).n, 4);
  // Falha posterior: canais preservados; a pendência aparece, nunca "sem contato".
  const r4 = await researchChannels(env, actor, "rid", c, { siteFetch: async () => { throw new Error("rede"); }, now: () => "2027-06-01T10:00:00.000Z" });
  assert.equal(r4.status, "unavailable");
  const v4 = await channelsView(env, "eag-internal", c.id);
  assert.equal(v4.channels.filter((x) => x.status === "published").length, 4);
  assert.match(v4.pending, /leitura incompleta: site indisponível/);
  // Site do grupo registrado em duas empresas: nada é atribuído sozinho.
  const g1 = await mk("Gruppo Alfa S.p.A. (fittizia)", "https://gruppo-alfa.example/");
  const g2 = await mk("Alfa Filiale Sud S.r.l. (fittizia)", "https://www.gruppo-alfa.example/");
  const rg = await researchChannels(env, actor, "rid", g2, { siteFetch: site({ "gruppo-alfa.example/": page("<p>info@gruppo-alfa.example</p>") }), now: () => "2026-10-27T10:00:00.000Z" });
  assert.equal(rg.status, "shared_site");
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM company_channels WHERE company_id IN (?,?)").get(g1.id, g2.id).n, 0);
  assert.equal((await channelsView(env, "eag-internal", g2.id)).status.state, "incomplete");
  // Sem site oficial e site lido sem canal: estados distintos.
  const ns = await mk("Sem Sitio S.L. (ficticia)", null, "ES");
  await researchChannels(env, actor, "rid", ns, {});
  assert.equal((await channelsView(env, "eag-internal", ns.id)).research.status, "no_site");
  const nf = await mk("Nada S.L. (ficticia)", "https://nada.example/", "ES");
  await researchChannels(env, actor, "rid", nf, { siteFetch: site({ "nada.example/": page("<p>Somos una empresa de alimentos con larga tradición en la región y fuera de ella.</p>", "es") }), now: () => "2026-10-27T10:00:00.000Z" });
  assert.equal((await channelsView(env, "eag-internal", nf.id)).status.label, "nenhum canal localizado");
  // Nada foi enviado nem validado: canais publicados não viram contatos; o registrado continua "pending".
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM contacts").get().n, 1);
  assert.equal(DB.raw.prepare("SELECT email_validation v FROM contacts").get().v, "pending");
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM send_outbox").get().n + DB.raw.prepare("SELECT COUNT(*) n FROM send_log").get().n, 0, "nada enviado");
});

test("lote pela rota: site que publica o mesmo CNPJ vira o site da empresa nacional; reaproveitamento não repete leitura", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  const { api, DB } = ctx;
  const id = (await api("/api/companies", "POST", { legalName: "Rações Exemplo Ltda (fictícia)", countryCode: "BR", sourceLabel: "Teste (fictício)" })).data.id;
  const real = globalThis.fetch;
  const calls = { n: 0 };
  globalThis.fetch = site({ "racoes.example/": page(`<p>Compras: compras@racoes.example</p><p>Fale conosco: contato@racoes.example</p>`, "pt-BR") }, calls);
  t.after(() => (globalThis.fetch = real));
  // Pela rota, só vale o transporte do ambiente: simulado, restrito a sites fictícios.
  ctx.env.WEB_SITE_FETCH = simulatedSiteTransport();
  const r = (await api("/api/channels/research-batch", "POST", { sites: [{ companyId: id, website: "https://racoes.example/" }] })).data;
  assert.deepEqual([r.researched, r.byStatus.ok], [1, 1]);
  assert.equal(DB.raw.prepare("SELECT website FROM companies WHERE id=?").get(id).website, "https://racoes.example/");
  const v = (await api(`/api/companies/${id}/channels`)).data;
  assert.deepEqual(v.channels.map((c) => [c.value, c.purposeLabel]).sort(), [["compras@racoes.example", "setor de compras"], ["contato@racoes.example", "canal geral"]]);
  assert.ok(!/traduzido/.test(v.channels[0].basis), "página em português: sem marca de tradução");
  const n = calls.n;
  const again = (await api("/api/channels/research-batch", "POST", { companyIds: [id] })).data;
  assert.deepEqual([again.researched, calls.n], [0, n], "outra pesquisa reaproveita a leitura válida");
});

test("idioma: rótulos de finalidade, tipo e situação em português, inglês e espanhol, sem termos em alemão", () => {
  const GERMAN = /[äöüß]|\b(einkauf|kontakt|impressum|vertrieb|datenschutz|presse|karriere|geschäft|und|der|die|das)\b/i;
  for (const p of Object.values(PURPOSES)) for (const k of ["pt", "en", "es"]) assert.ok(p[k] && !GERMAN.test(p[k]), `${k}: ${p[k]}`);
  for (const s of [...Object.values(RESEARCH_LABEL), ...Object.values(KIND_LABEL)]) assert.ok(!GERMAN.test(s), s);
  for (const st of ["purchasing", "general", "none_found", "incomplete"]) {
    const x = channelStatus({ research: { status: st === "incomplete" ? "unavailable" : "ok" }, channels: st === "purchasing" ? [{ status: "published", purpose: "purchasing" }] : st === "general" ? [{ status: "published", purpose: "general" }] : [] });
    assert.ok(!GERMAN.test(x.label), x.label);
  }
});
