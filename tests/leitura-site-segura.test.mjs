// Leitura de sites corporativos pelo leitor seguro (revisão de 28/10/2026, achados A3 e A4): aviso legal (Impressum) e
// conciliação pelo site. Tudo SIMULADO: resolvedor e conexão controlados (transporte real de scripts/lib/public-site-fetch.mjs
// com lookup/request falsos), sites e empresas fictícios (.example, .invalid). Nenhuma rede externa.
// "plain" imita o fetch comum da plataforma: conecta a qualquer host e, como o real, segue redirecionamento quando
// redirect não é "manual". Os testes conferem a LISTA DE CONEXÕES, não só o resultado descartado.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setup } from "./helpers/db.mjs";
import { simulatedSiteTransport } from "./helpers/site-transport.mjs";
import { simulatedWorld, nearestMunicipality } from "./helpers/simulated-world.mjs";
import { pinned, plain, hosts } from "./helpers/site-net.mjs";
import { impressumPeople } from "../src/adapters/people.js";
import { readCompanySite } from "../src/prospect/site.js";
import { researchCompany } from "../src/people.js";
import { encryptPii } from "../src/crypto.js";
import { internalCaller } from "../src/worker.js";
import { runJob } from "../src/prospect/engine.js";

const PUBLIC = "93.184.215.14";
const page = (body) => `<html lang="de"><body>${body}</body></html>`;
const IMPRESSUM = (name) => page(`<h1>Impressum</h1><p>Muster GmbH (fiktiv)</p><p>Geschäftsführer: ${name}</p>`);
const OBJECTION = "<p>Die Nutzung der Kontaktdaten des Impressums zur gewerblichen Werbung ist ausdrücklich nicht erwünscht, es sei denn der Anbieter hat zuvor seine schriftliche Einwilligung erteilt oder es besteht bereits eine Geschäftsbeziehung. Der Anbieter und alle auf dieser Website genannten Personen widersprechen hiermit jeder kommerziellen Verwendung und Weitergabe ihrer Daten.</p>";


test("HTTPS público: aviso legal lido normalmente, no IP validado, com o número de requisições limitado", async () => {
  const sites = { "firma.example/impressum": IMPRESSUM("Max Beispiel") };
  const net = pinned(sites, { "firma.example": [PUBLIC] });
  const r = await impressumPeople("https://firma.example", net.fetch);
  assert.equal(r.status, "ok");
  assert.deepEqual(r.people.map((p) => p.name), ["Max Beispiel"]);
  assert.ok(r.requests <= 5);
  assert.ok(net.connections.length && net.connections.every((c) => c.address === PUBLIC && c.host === "firma.example"));
  const site = await readCompanySite("firma.example", pinned({ "firma.example/": page("CNPJ 11.222.333/0001-81 · contato@firma.example") }, { "firma.example": [PUBLIC] }).fetch);
  assert.deepEqual(site.cnpjs, ["11222333000181"]);
  assert.equal(site.pending, null);
});

test("Recusados antes de qualquer conexão: http, localhost, IP literal (v4, v6, decimal), credenciais, porta e nomes que resolvem para endereço privado", async () => {
  const dns = { "firma.example": [PUBLIC], "intern.example": ["10.0.0.5"], "v6priv.example": ["fd00::1"], "mapeado.example": ["::ffff:127.0.0.1"], "misto.example": [PUBLIC, "192.168.0.10"] };
  const any = (h) => ({ [`${h}/`]: page("CNPJ 11.222.333/0001-81"), [`${h}/impressum`]: IMPRESSUM("Max Beispiel"), [`${h}/robots.txt`]: "" });
  const sites = Object.assign({}, ...["firma.example", "intern.example", "v6priv.example", "mapeado.example", "misto.example", "localhost", "127.0.0.1", "[::1]", "2130706433"].map(any));
  for (const w of ["http://firma.example", "https://localhost", "https://127.0.0.1", "https://[::1]", "https://2130706433", "https://user:senha@firma.example", "https://firma.example:8443", "https://intern.example", "https://v6priv.example", "https://mapeado.example", "https://misto.example"]) {
    const net = pinned(sites, dns);
    const r = await impressumPeople(w, net.fetch);
    const c = await readCompanySite(w, net.fetch);
    assert.deepEqual(net.connections, [], `${w}: nenhuma conexão`);
    assert.deepEqual([r.people.length, c.cnpjs.length, c.pages.length], [0, 0, 0], w);
    // O fetch comum também não é chamado: a URL é recusada antes (http, IP, credenciais, porta).
    if (!/intern|v6priv|mapeado|misto/.test(w)) {
      const p = plain(sites);
      await impressumPeople(w, p.fetch);
      await readCompanySite(w, p.fetch);
      assert.deepEqual(p.calls, [], `${w}: fetch comum não chamado`);
    }
  }
});

test("Redirecionamento: para IP privado, outro host, subdomínio, domínio-pai ou nome que contém o original — recusado sem requisitar; www do mesmo host é aceito", async () => {
  const dns = { "firma.example": [PUBLIC], "www.firma.example": [PUBLIC], "shop.firma.example": [PUBLIC], "firma.example.evil.example": [PUBLIC], "holding.example": [PUBLIC], "example": [PUBLIC] };
  const to = (location) => ({ "firma.example/impressum": { status: 302, headers: { location } }, "firma.example/": page("<p>Start</p>") });
  for (const location of ["http://10.0.0.1/impressum", "https://10.0.0.1/impressum", "https://holding.example/impressum", "https://shop.firma.example/impressum", "https://firma.example.evil.example/impressum"]) {
    const sites = { ...to(location), "holding.example/impressum": IMPRESSUM("Fremde Person"), "shop.firma.example/impressum": IMPRESSUM("Fremde Person"), "firma.example.evil.example/impressum": IMPRESSUM("Fremde Person") };
    const net = pinned(sites, dns);
    const r = await impressumPeople("https://firma.example", net.fetch);
    assert.deepEqual(hosts(net.connections), ["firma.example"], `${location}: só o host original`);
    assert.equal(r.people.length, 0, location);
  }
  const ok = { ...to("https://www.firma.example/impressum"), "www.firma.example/impressum": IMPRESSUM("Max Beispiel") };
  const net = pinned(ok, dns);
  const r = await impressumPeople("https://firma.example", net.fetch);
  assert.equal(r.status, "ok");
  assert.deepEqual(r.people.map((p) => p.name), ["Max Beispiel"]);
  // Conciliação: o site redireciona para outra empresa → pendência explícita, nada lido de lá.
  const c = pinned({ "firma.example/": { status: 301, headers: { location: "https://holding.example/" } }, "holding.example/": page("CNPJ 11.444.777/0001-61") }, dns);
  const site = await readCompanySite("https://firma.example", c.fetch);
  assert.deepEqual(hosts(c.connections), ["firma.example"]);
  assert.deepEqual(site.cnpjs, []);
  assert.match(site.pending, /outro domínio/);
});

test("Link do aviso legal para outro domínio: não é requisitado; motivo explícito", async () => {
  const sites = { "tochter.example/": page('<a href="https://holding.example/impressum">Impressum</a>'), "holding.example/impressum": IMPRESSUM("Fremde Person") };
  const net = pinned(sites, { "tochter.example": [PUBLIC], "holding.example": [PUBLIC] });
  const r = await impressumPeople("https://tochter.example", net.fetch);
  assert.equal(r.status, "other_domain");
  assert.match(r.note, /holding\.example/);
  assert.deepEqual(hosts(net.connections), ["tochter.example"]);
  assert.deepEqual(r.people, []);
});

test("Mudança de resolução entre validação e conexão: a conexão usa o IP validado; nova resolução privada é recusada sem conexão", async () => {
  const sites = { "flip.example/robots.txt": "", "flip.example/impressum": IMPRESSUM("Max Beispiel") };
  // 1ª consulta: público; da 2ª em diante: privado.
  const net = pinned(sites, { "flip.example": (n) => (n === 1 ? [PUBLIC] : ["10.0.0.7"]) });
  const r = await impressumPeople("https://flip.example", net.fetch);
  assert.deepEqual(net.connections.map((c) => [c.path, c.address]), [["/robots.txt", PUBLIC]], "só a requisição validada como pública conectou, no IP validado");
  assert.ok(net.lookups.length >= 2, "cada requisição resolve uma vez, antes de conectar");
  assert.deepEqual(r.people, []);
});

test("Limites: redirecionamentos demais e página acima do tamanho máximo", async () => {
  const loop = { "firma.example/": { status: 302, headers: { location: "/a" } }, "firma.example/a": { status: 302, headers: { location: "/b" } }, "firma.example/b": { status: 302, headers: { location: "/c" } }, "firma.example/c": { status: 302, headers: { location: "/d" } }, "firma.example/d": page("CNPJ 11.222.333/0001-81") };
  const net = pinned(loop, { "firma.example": [PUBLIC] });
  const site = await readCompanySite("https://firma.example", net.fetch);
  assert.deepEqual(site.cnpjs, []);
  assert.ok(!net.connections.some((c) => c.path === "/d"), "o quinto salto não é requisitado");
  const big = pinned({ "firma.example/": page(`${"x".repeat(700_000)} CNPJ 11.222.333/0001-81`) }, { "firma.example": [PUBLIC] });
  const s2 = await readCompanySite("https://firma.example", big.fetch);
  assert.deepEqual(s2.cnpjs, [], "conteúdo além do limite não é lido");
});

// ---------- fluxos com banco: pesquisa de pessoas (aviso legal) e motor de prospecção (conciliação) ----------
const admin = { tenant_id: "eag-internal", id: "system-admin", role: "admin" };
const req = () => new Request("https://x/api", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
async function db(t) {
  const ctx = setup();
  t.after(ctx.close);
  const mk = async (legalName, website) => {
    const id = (await ctx.api("/api/companies", "POST", { legalName, countryCode: "DE", sourceLabel: "Teste (fictício)" })).data.id;
    ctx.DB.raw.prepare("UPDATE companies SET website=? WHERE id=?").run(website, id);
    ctx.DB.raw.prepare("INSERT INTO buyer_profiles(id,tenant_id,company_id,unit_key,product_id,profile_class,basis,icp_status,is_giant,updated_by) VALUES (?,?,?,'','product-05','possible_final_consumer','teste (fictício)','pending_size',0,'system-admin')").run(crypto.randomUUID(), "eag-internal", id);
    return id;
  };
  const impressumPeopleOf = (co) => ctx.DB.raw.prepare("SELECT COUNT(*) n FROM person_candidates WHERE company_id=? AND source_kind='impressum'").get(co).n;
  const objectionsOf = (co) => ctx.DB.raw.prepare("SELECT COUNT(*) n FROM contact_objections WHERE company_id=?").get(co).n;
  const impressumSource = (co) => JSON.parse(ctx.DB.raw.prepare("SELECT sources_json FROM people_research WHERE company_id=?").get(co).sources_json).find((x) => x.kind === "impressum");
  return { ...ctx, mk, impressumPeopleOf, objectionsOf, impressumSource };
}
// Ambiente do executor local: env.WEB_SITE_FETCH é o transporte seguro; deps.fetch é o fetch comum (que o código anterior usava).
async function research(ctx, co, sites, dns) {
  const net = pinned(sites, dns);
  const p = plain(sites);
  ctx.env.WEB_SITE_FETCH = net.fetch;
  const r = await researchCompany(req(), ctx.env, admin, "rid", co, { fetch: p.fetch, now: "2026-10-28T10:00:00.000Z" });
  return { r, net, p };
}

test("Pesquisa de pessoas: aviso legal de outro domínio (com pessoa e oposição) não cria pessoa nem oposição na empresa", async (t) => {
  const ctx = await db(t);
  const co = await ctx.mk("Tochter GmbH (fiktiv)", "https://tochter.example/");
  const sites = { "tochter.example/": page('<a href="https://holding.example/impressum">Impressum</a>'), "holding.example/impressum": page(`<h1>Impressum</h1><p>Geschäftsführer: Fremde Person</p>${OBJECTION}`) };
  const { net, p } = await research(ctx, co, sites, { "tochter.example": [PUBLIC], "holding.example": [PUBLIC] });
  assert.ok(![...net.connections.map((c) => c.host), ...p.calls].some((h) => h.startsWith("holding.example")), "outro domínio nunca acessado");
  assert.equal(ctx.impressumPeopleOf(co), 0);
  assert.equal(ctx.objectionsOf(co), 0);
  assert.equal(ctx.impressumSource(co).status, "other_domain");
});

test("Pesquisa de pessoas: site que resolve para endereço privado não é acessado por nenhum transporte", async (t) => {
  const ctx = await db(t);
  const co = await ctx.mk("Intern GmbH (fiktiv)", "https://intern.example/");
  const sites = { "intern.example/impressum": IMPRESSUM("Max Beispiel"), "intern.example/": page("Start") };
  const { net, p } = await research(ctx, co, sites, { "intern.example": ["10.0.0.5"] });
  assert.deepEqual(net.connections, []);
  assert.deepEqual(p.calls, [], "sem tentativa com o fetch comum");
  assert.equal(ctx.impressumPeopleOf(co), 0);
});

test("Pesquisa de pessoas: site compartilhado por duas empresas — aviso legal do grupo não é lido nem atribuído", async (t) => {
  const ctx = await db(t);
  const a = await ctx.mk("Gruppe Alpha GmbH (fiktiv)", "https://gruppe.example/");
  await ctx.mk("Gruppe Beta GmbH (fiktiv)", "https://www.gruppe.example");
  const { net, p } = await research(ctx, a, { "gruppe.example/impressum": IMPRESSUM("Max Beispiel"), "gruppe.example/": page("Start") }, { "gruppe.example": [PUBLIC], "www.gruppe.example": [PUBLIC] });
  assert.ok(![...net.connections.map((c) => c.path), ...p.calls].some((x) => /impressum/.test(x)), "aviso legal não requisitado");
  assert.equal(ctx.impressumPeopleOf(a), 0);
  assert.equal(ctx.impressumSource(a).status, "shared_site");
});

test("Cache do aviso legal: leitura anterior ao leitor seguro ou de outro host é revalidada, não reaproveitada", async (t) => {
  const ctx = await db(t);
  const put = async (origin, payload) =>
    ctx.DB.raw.prepare("INSERT INTO research_cache(source,external_id,url,checked_at,refresh_after,result_json,discard_reason) VALUES ('impressum',?,?,?,?,?,NULL)").run(origin, payload.url, "2026-10-20T00:00:00.000Z", "2027-04-01T00:00:00.000Z", await encryptPii(JSON.stringify(payload), ctx.env));
  const old = { status: "ok", url: "https://holding.example/impressum", people: [{ name: "Alte Person", title: "Geschäftsführer" }], objections: [] };
  const cases = [
    ["https://antigo.example", old, "sem a marca do leitor seguro"],
    ["https://outro-host.example", { ...old, reader: "site-seguro-1" }, "de outro host"],
  ];
  for (const [origin, payload, why] of cases) {
    const co = await ctx.mk(`Cache ${why} GmbH (fiktiv)`, `${origin}/`);
    await put(origin, payload);
    const host = new URL(origin).host;
    const { net } = await research(ctx, co, { [`${host}/`]: page("Start") }, { [host]: [PUBLIC] });
    assert.ok(net.connections.some((c) => c.path === "/robots.txt"), `${why}: lido de novo`);
    assert.equal(ctx.impressumPeopleOf(co), 0, `${why}: pessoa do cache não usada`);
  }
  // Leitura do leitor seguro, no mesmo host: reaproveitada sem nova requisição ao aviso legal.
  const co = await ctx.mk("Cache válido GmbH (fiktiv)", "https://valido.example/");
  await put("https://valido.example", { reader: "site-seguro-1", capability: "validated_ip", status: "ok", url: "https://valido.example/impressum", people: [{ name: "Max Beispiel", title: "Geschäftsführer" }], objections: [] });
  const { net } = await research(ctx, co, { "valido.example/": page("Start") }, { "valido.example": [PUBLIC] });
  assert.ok(!net.connections.some((c) => /impressum/.test(c.path)));
  assert.equal(ctx.impressumPeopleOf(co), 1);
});

test("Ambientes: local sem transporte seguro recusa a leitura sem fetch comum; Worker publicado aplica as regras de URL sem chamar destino recusado", async (t) => {
  const ctx = await db(t);
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (u) => (calls.push(String(u)), new Response("", { status: 404 }));
  t.after(() => (globalThis.fetch = real));
  const co = await ctx.mk("Lokal GmbH (fiktiv)", "https://lokal.example/");
  delete ctx.env.WEB_SITE_FETCH;
  await researchCompany(req(), ctx.env, admin, "rid", co, { now: "2026-10-28T10:00:00.000Z" });
  assert.equal(ctx.impressumSource(co).status, "unavailable_here");
  // Aviso legal: nenhuma requisição. (O leitor de pessoas do site oficial, fora do A3, ainda usa o fetch comum nesse
  // ambiente: limitação registrada em EVIDENCIAS.md.)
  assert.ok(!calls.some((u) => /impressum/.test(u)), "ambiente local sem transporte seguro: aviso legal não lido");
  // Worker publicado (ENVIRONMENT=production): fetch da plataforma, mas http/IP/porta recusados antes da chamada.
  const http = await ctx.mk("Http GmbH (fiktiv)", "http://http-only.example/");
  ctx.env.ENVIRONMENT = "production";
  await researchCompany(req(), ctx.env, admin, "rid", http, { now: "2026-10-28T10:00:00.000Z" });
  assert.equal(ctx.impressumSource(http).status, "invalid_site");
  assert.ok(!calls.some((u) => u.startsWith("http://")), "nenhuma chamada http");
  ctx.env.ENVIRONMENT = "local";
});

test("Motor de prospecção: site da candidata que redireciona para outra entidade não concilia CNPJ dela", async (t) => {
  const ctx = setup();
  const w = simulatedWorld({ cityAt: nearestMunicipality(ctx.DB) });
  const OTHER = "outra-entidade.previa.invalid", OTHER_CNPJ = "11444777000161";
  let target = null;
  const otherCalls = [];
  // Mundo simulado + um site que redireciona por inteiro; segue o redirecionamento quando o chamador não pede "manual" (como o fetch real).
  const net = async (input, init = {}) => {
    const u = new URL(String(input));
    if (u.host === OTHER) {
      otherCalls.push(u.pathname);
      const r = new Response(page(`Outra Entidade Ltda (fictícia) · CNPJ 11.444.777/0001-61`), { status: 200, headers: { "content-type": "text/html" } });
      Object.defineProperty(r, "url", { value: u.href });
      return r;
    }
    if (!target && u.pathname === "/" && /\.previa\.invalid$/.test(u.host) && !/^(fora-do-ar|sem-cnpj)/.test(u.host)) target = u.host;
    // O domínio inteiro passou a redirecionar para outra entidade (robots.txt continua respondendo).
    if (u.host === target && u.pathname !== "/robots.txt") return init.redirect === "manual" ? new Response("", { status: 302, headers: { location: `https://${OTHER}${u.pathname}` } }) : net(`https://${OTHER}${u.pathname}`, init);
    return (await w.fetch(input, init)) ?? Promise.reject(new Error(`rede bloqueada no teste: ${u}`));
  };
  const real = globalThis.fetch;
  globalThis.fetch = net;
  t.after(() => ((globalThis.fetch = real), ctx.close()));
  // Transporte dos leitores de site: o mesmo mundo, pelo transporte simulado (só sites fictícios). O código anterior usava
  // deps.fetch (net, que segue redirecionamento como o fetch real).
  ctx.env.WEB_SITE_FETCH = simulatedSiteTransport(net);
  for (const sid of ["source-ofac-sdn", "source-cgu-ceis", "source-cgu-cnep"]) {
    const v = await ctx.api(`/api/sanctions/sources/${sid}/versions`, "POST", { contentHash: createHash("sha256").update(sid).digest("hex"), recordCount: 1, downloadedAt: new Date().toISOString() });
    await ctx.api(`/api/sanctions/versions/${v.data.id}/entries`, "POST", { entries: [{ primaryName: "Nome Sem Relação (fictício)" }] });
    await ctx.api(`/api/sanctions/versions/${v.data.id}/finish`, "POST", {});
  }
  assert.equal((await ctx.api("/api/prospect/policy", "POST", { confirm: true, reference: "Decisão de teste (fictícia)" })).status, 201);
  const job = (await ctx.api("/api/prospect/jobs", "POST", { market: "national", productId: "product-05", location: { region: "MG", municipality: "Guaxupé" }, radius: { value: 150, unit: "km" } })).data;
  const deps = { call: internalCaller(ctx.env, "rid-teste"), fetch: net };
  let clock = Date.now(), j;
  for (let k = 0; k < 40; k++) {
    clock += 120_000;
    ctx.DB.raw.prepare("UPDATE round_source_calls SET called_at=strftime('%Y-%m-%dT%H:%M:%fZ', datetime(called_at,'-2 minutes'))").run();
    await runJob(ctx.env, job.id, { ...deps, now: () => new Date(clock).toISOString() });
    j = (await ctx.api(`/api/prospect/jobs/${job.id}`)).data;
    if (["done", "failed", "needs_decision", "paused", "cancelled"].includes(j.status)) break;
  }
  assert.equal(j.status, "done", JSON.stringify(j.events?.slice(-3)));
  assert.ok(target, "um site da rodada redireciona");
  assert.deepEqual(otherCalls, [], "outra entidade nunca requisitada");
  const payloads = ctx.DB.raw.prepare("SELECT payload_json FROM round_candidates").all().map((r) => r.payload_json);
  assert.ok(!payloads.some((x) => x.includes(OTHER_CNPJ)), "CNPJ da outra entidade não conciliado");
  assert.ok(j.events.some((e) => e.step === "conciliate" && /redireciona para outro domínio/.test(e.message)), JSON.stringify(j.events.filter((e) => e.step === "conciliate")));
  assert.equal(j.summary.registered, 2, "as outras duas candidatas com CNPJ publicado seguem normais");
});

// Inconclusivo da revisão de 4fed1a5 (28/10): CNPJ de OUTRA entidade publicado no próprio site da candidata (mesmo host,
// sem redirecionamento): agência que fez o site ou controladora. Dígitos válidos não ligam o CNPJ à candidata.
async function nationalWithSite(t, page) {
  const ctx = setup();
  const w = simulatedWorld({ cityAt: nearestMunicipality(ctx.DB) });
  const AGENCY = w.cnpjFrom("agencia-pixel.previa.invalid");
  let target = null;
  const net = async (input, init = {}) => {
    const u = new URL(String(input));
    if (!target && u.pathname === "/" && /\.previa\.invalid$/.test(u.host) && !/^(fora-do-ar|sem-cnpj)/.test(u.host)) target = u.host;
    if (u.host === target && u.pathname === "/") {
      const own = w.cnpjFrom(target), r = w.registry.get(own);
      // A agência existe na Receita (simulada), na mesma cidade da candidata (o raio não a separa).
      w.registry.set(AGENCY, { name: "AGENCIA PIXEL DIGITAL LTDA (FICTÍCIA)", city: r.city, uf: r.uf, size: "Micro Empresa" });
      const fmt = (d) => `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
      return new Response(page({ own: fmt(own), agency: fmt(AGENCY), host: target }), { status: 200, headers: { "content-type": "text/html" } });
    }
    return (await w.fetch(input, init)) ?? Promise.reject(new Error(`rede bloqueada no teste: ${u}`));
  };
  const real = globalThis.fetch;
  globalThis.fetch = net;
  t.after(() => ((globalThis.fetch = real), ctx.close()));
  ctx.env.WEB_SITE_FETCH = simulatedSiteTransport(net);
  for (const sid of ["source-ofac-sdn", "source-cgu-ceis", "source-cgu-cnep"]) {
    const v = await ctx.api(`/api/sanctions/sources/${sid}/versions`, "POST", { contentHash: createHash("sha256").update(sid).digest("hex"), recordCount: 1, downloadedAt: new Date().toISOString() });
    await ctx.api(`/api/sanctions/versions/${v.data.id}/entries`, "POST", { entries: [{ primaryName: "Nome Sem Relação (fictício)" }] });
    await ctx.api(`/api/sanctions/versions/${v.data.id}/finish`, "POST", {});
  }
  assert.equal((await ctx.api("/api/prospect/policy", "POST", { confirm: true, reference: "Decisão de teste (fictícia)" })).status, 201);
  const run = async () => {
    const job = (await ctx.api("/api/prospect/jobs", "POST", { market: "national", productId: "product-05", location: { region: "MG", municipality: "Guaxupé" }, radius: { value: 150, unit: "km" } })).data;
    let clock = Date.now(), j;
    for (let k = 0; k < 40; k++) {
      clock += 120_000;
      ctx.DB.raw.prepare("UPDATE round_source_calls SET called_at=strftime('%Y-%m-%dT%H:%M:%fZ', datetime(called_at,'-2 minutes'))").run();
      await runJob(ctx.env, job.id, { call: internalCaller(ctx.env, "rid-teste"), fetch: net, now: () => new Date(clock).toISOString() });
      j = (await ctx.api(`/api/prospect/jobs/${job.id}`)).data;
      if (["done", "failed", "needs_decision", "paused", "cancelled"].includes(j.status)) break;
    }
    return j;
  };
  return { ctx, w, AGENCY, run, target: () => target };
}

test("Conciliação: CNPJ de outra entidade publicado no próprio site da candidata não vira a empresa dela nem recebe o canal", async (t) => {
  for (const [label, page] of [
    ["próprio + agência", ({ own, agency, host }) => `<html><body><footer>CNPJ ${own} — <a href="mailto:contato@${host}">contato@${host}</a> · Site desenvolvido por Agência Pixel (fictícia), CNPJ ${agency}</footer></body></html>`],
    ["só o da agência", ({ agency, host }) => `<html><body><footer><a href="mailto:contato@${host}">contato@${host}</a> · Site desenvolvido por Agência Pixel (fictícia), CNPJ ${agency}</footer></body></html>`],
  ]) {
    const { ctx, w, AGENCY, run, target } = await nationalWithSite(t, page);
    const j = await run();
    assert.equal(j.status, "done", `${label}: ${JSON.stringify(j.events?.slice(-3))}`);
    assert.ok(target(), label);
    const agency = ctx.DB.raw.prepare("SELECT id,legal_name,website FROM companies WHERE registration_id=?").get(AGENCY);
    assert.equal(agency, undefined, `${label}: a agência não é cadastrada como a candidata do site (${JSON.stringify(agency)})`);
    const channels = ctx.DB.raw.prepare("SELECT co.registration_id FROM contacts ct JOIN companies co ON co.id=ct.company_id WHERE ct.contact_kind='company_channel' AND ct.source_url LIKE ?").all(`%${target()}%`);
    assert.ok(channels.every((c) => c.registration_id !== AGENCY), `${label}: canal do site não vai para a agência`);
    // A agência fica na fila de revisão, com o motivo; o CNPJ da própria candidata (quando publicado) segue normal.
    const est = ctx.DB.raw.prepare("SELECT needs_review,result_json FROM round_establishments WHERE est_key LIKE ?").get(`%${AGENCY}%`);
    assert.equal(est?.needs_review, 1, label);
    assert.match(JSON.parse(est.result_json).pending.join(" "), /difere do nome da candidata cujo site publica o CNPJ/);
    if (label === "próprio + agência") assert.ok(ctx.DB.raw.prepare("SELECT 1 FROM companies WHERE registration_id=?").get(w.cnpjFrom(target())), "CNPJ da própria candidata cadastrado");
    // Nova execução da mesma área (leitura do site reaproveitada): a mesma regra, nada novo cadastrado para a agência.
    assert.equal((await run()).status, "done");
    assert.equal(ctx.DB.raw.prepare("SELECT COUNT(*) n FROM companies WHERE registration_id=?").get(AGENCY).n, 0, `${label}: reexecução`);
  }
});
