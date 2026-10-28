// Política única de transporte dos leitores de sites corporativos (2026-10-28): pessoas do site oficial, aviso legal,
// canais, papel comercial, contatos das candidatas, conferência da busca web e conciliação do motor. Pelas rotas reais,
// com o transporte do AMBIENTE (env.WEB_SITE_FETCH): seguro (transporte real com resolvedor e conexão controlados),
// ausente, destino privado, cache sem capacidade e demonstração. Tudo fictício; nenhuma rede externa.
// O fetch global é substituído por um gravador: nenhum leitor de site pode cair nele.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setup } from "./helpers/db.mjs";
import { pinned, plain } from "./helpers/site-net.mjs";
import { simulatedSiteTransport } from "./helpers/site-transport.mjs";
import { sources, keepCountries, tradeParams, driver } from "./helpers/trade.mjs";
import { simulatedWorld, nearestMunicipality } from "./helpers/simulated-world.mjs";
import { discover } from "../src/discovery.js";
import * as wd from "../src/web-discovery.js";
import { encryptPii, decryptPii } from "../src/crypto.js";
import { companyBuyerStatus, INCOMPLETE_SOURCE } from "../src/buyer-research.js";
import { internalCaller } from "../src/worker.js";
import { runJob } from "../src/prospect/engine.js";

const PUBLIC = "93.184.215.14", PRIVATE = "10.0.0.9";
const page = (body, lang = "de") => `<html lang="${lang}"><body>${body} ${"Texto institucional fictício. ".repeat(12)}</body></html>`;
const IMPRESSUM = page("<h1>Impressum</h1><p>Muster GmbH (fiktiv)</p><p>Geschäftsführer: Max Beispiel</p>");
const FUTURE = "2099-01-01T00:00:00.000Z";
// Pedido que tenta ligar um transporte por campo da requisição: ignorado.
const SNEAKY = { siteFetch: "simulated", WEB_SITE_FETCH: "1", transport: "validated_ip", capability: "validated_ip" };

// Gravador do fetch global (fetch comum): nenhum leitor de site pode usá-lo.
function globalRecorder(t) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (u) => (calls.push(String(u)), new Response("", { status: 404 }));
  t.after(() => (globalThis.fetch = real));
  return calls;
}
function transport(env, mode, sites) {
  const all = [...new Set(Object.keys(sites).map((k) => k.split("/")[0]))];
  if (mode === "ausente") { delete env.WEB_SITE_FETCH; return null; }
  const net = pinned(sites, Object.fromEntries(all.map((h) => [h, [mode === "privado" ? PRIVATE : PUBLIC]])));
  env.WEB_SITE_FETCH = net.fetch;
  return net;
}

// ---------- leitores de empresa cadastrada (rotas de pessoas e de canais) ----------
const H = (n) => `${n}.example`;
const READERS = [
  {
    name: "pessoas do site oficial", country: "FR", host: H("equipe-fr"),
    sites: (h) => ({ [`${h}/`]: page('<a href="/team">Équipe</a>', "fr"), [`${h}/team`]: page("<div><strong>Claire Martin</strong><br>Responsable achats</div>", "fr") }),
    run: (ctx, id, body = {}) => ctx.api(`/api/companies/${id}/people/research`, "POST", body),
    written: (ctx, id) => ctx.DB.raw.prepare("SELECT COUNT(*) n FROM person_candidates WHERE company_id=? AND source_kind='company_site'").get(id).n,
    sourceStatus: (ctx, id) => JSON.parse(ctx.DB.raw.prepare("SELECT sources_json FROM people_research WHERE company_id=?").get(id)?.sources_json ?? "[]").find((x) => x.kind === "company_site")?.status ?? null,
    stale: (ctx, id) => ctx.DB.raw.prepare("INSERT INTO people_research(company_id,tenant_id,researched_at,refresh_after,sources_json,requests,duration_ms,researched_by) VALUES (?,?,?,?,?,0,0,'system-admin')").run(id, "eag-internal", "2026-10-20T00:00:00.000Z", FUTURE, JSON.stringify([{ kind: "company_site", status: "not_found", found: 0 }])),
  },
  {
    name: "aviso legal", country: "DE", host: H("impressum-de"),
    sites: (h) => ({ [`${h}/impressum`]: IMPRESSUM }),
    run: (ctx, id, body = {}) => ctx.api(`/api/companies/${id}/people/research`, "POST", body),
    written: (ctx, id) => ctx.DB.raw.prepare("SELECT COUNT(*) n FROM person_candidates WHERE company_id=? AND source_kind='impressum'").get(id).n,
    sourceStatus: (ctx, id) => JSON.parse(ctx.DB.raw.prepare("SELECT sources_json FROM people_research WHERE company_id=?").get(id)?.sources_json ?? "[]").find((x) => x.kind === "impressum")?.status ?? null,
    stale: async (ctx, id, h) => ctx.DB.raw.prepare("INSERT INTO research_cache(source,external_id,url,checked_at,refresh_after,result_json,discard_reason) VALUES ('impressum',?,?,?,?,?,NULL)")
      .run(`https://${h}`, `https://${h}/impressum`, "2026-10-20T00:00:00.000Z", FUTURE, await encryptPii(JSON.stringify({ reader: "site-seguro-1", status: "ok", url: `https://${h}/impressum`, people: [{ name: "Alte Person", title: "Geschäftsführer" }], objections: [] }), ctx.env)),
  },
  {
    name: "canais publicados", country: "BR", host: H("canais-br"),
    sites: (h) => ({ [`${h}/`]: page(`<p>Compras: compras@${h}</p><p>Fale conosco: contato@${h}</p>`, "pt-BR") }),
    run: (ctx, id, body = {}) => ctx.api(`/api/companies/${id}/channels/research`, "POST", body),
    written: (ctx, id) => ctx.DB.raw.prepare("SELECT COUNT(*) n FROM company_channels WHERE company_id=?").get(id).n,
    sourceStatus: (ctx, id) => ctx.DB.raw.prepare("SELECT status FROM channel_research WHERE company_id=?").get(id)?.status ?? null,
    stale: (ctx, id, h) => ctx.DB.raw.prepare("INSERT INTO channel_research(tenant_id,company_id,origin,status,note,pages_json,excluded_json,requests,checked_at,refresh_after,researched_by) VALUES ('eag-internal',?,?,'none_found',NULL,?,'[]',1,?,?,'system-admin')")
      .run(id, `https://${h}/`, JSON.stringify([{ url: `https://${h}/`, status: 200 }]), "2026-10-20T00:00:00.000Z", FUTURE),
  },
];
async function company(t, r) {
  const ctx = setup();
  t.after(ctx.close);
  const id = (await ctx.api("/api/companies", "POST", { legalName: `${r.name} (fictícia)`, countryCode: r.country, sourceLabel: "Teste (fictício)" })).data.id;
  ctx.DB.raw.prepare("UPDATE companies SET website=? WHERE id=?").run(`https://${r.host}/`, id);
  ctx.DB.raw.prepare("INSERT INTO buyer_profiles(id,tenant_id,company_id,unit_key,product_id,profile_class,basis,icp_status,is_giant,updated_by) VALUES (?,?,?,'','product-05','possible_final_consumer','teste (fictício)','pending_size',0,'system-admin')").run(crypto.randomUUID(), "eag-internal", id);
  return { ...ctx, id };
}
const siteCalls = (calls, host) => calls.filter((u) => u.includes(host));

for (const r of READERS) {
  test(`${r.name}: transporte seguro lê o site público no IP validado e grava`, async (t) => {
    const calls = globalRecorder(t);
    const ctx = await company(t, r);
    const net = transport(ctx.env, "seguro", r.sites(r.host));
    const res = await r.run(ctx, ctx.id);
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.ok(r.written(ctx, ctx.id) > 0, `${r.name}: gravado`);
    assert.ok(net.connections.length && net.connections.every((c) => c.address === PUBLIC));
    assert.deepEqual(siteCalls(calls, r.host), [], "fetch comum não usado");
  });

  test(`${r.name}: sem transporte seguro nenhuma requisição, nada gravado, pendência técnica (campo da requisição não liga transporte)`, async (t) => {
    const calls = globalRecorder(t);
    const ctx = await company(t, r);
    transport(ctx.env, "ausente", {});
    const res = await r.run(ctx, ctx.id, SNEAKY);
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.deepEqual(siteCalls(calls, r.host), [], "nenhuma chamada ao site");
    assert.equal(r.written(ctx, ctx.id), 0);
    const st = r.sourceStatus(ctx, ctx.id);
    // Canais: nada é gravado (sem situação nova); pessoas: a fonte fica como pendência técnica, nunca "não encontrado".
    if (r.name === "canais publicados") {
      assert.equal(st, null);
      assert.equal(res.data.status, "unavailable_here");
      assert.equal(res.data.pending, true);
      const view = (await ctx.api(`/api/companies/${ctx.id}/channels`)).data;
      assert.equal(view.research, null, "empresa continua sem pesquisa de canais, não 'sem canal'");
    } else {
      assert.equal(st, "unavailable_here");
      const row = ctx.DB.raw.prepare("SELECT sources_json,refresh_after FROM people_research WHERE company_id=?").get(ctx.id);
      assert.equal(companyBuyerStatus({ research: row }).state, "incomplete", "pesquisa incompleta, não 'nenhuma pessoa'");
      // Sem transporte, repetir não faz nada melhor: a pesquisa é reaproveitada (sem nova consulta nem gravação) e continua
      // mostrando a pendência; a releitura do site depende de haver transporte (teste abaixo).
      const again = await r.run(ctx, ctx.id);
      assert.equal(again.data.reused, true);
      assert.ok(again.data.sources.some((x) => x.status === "unavailable_here"), "pendência continua visível");
      assert.equal(ctx.DB.raw.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='people.researched' AND entity_id=?").get(ctx.id).n, 1, "sem gravação repetida");
      // Transporte disponível depois: o site é lido; a pesquisa continua dentro do prazo das demais fontes.
      const net = transport(ctx.env, "seguro", r.sites(r.host));
      const later = await r.run(ctx, ctx.id);
      assert.equal(later.data.reused, false);
      assert.ok(net.connections.length > 0, "site lido quando há transporte");
      assert.ok(r.written(ctx, ctx.id) > 0);
    }
  });

  test(`${r.name}: nome que resolve para endereço privado não conecta; nada gravado; estado de pendência`, async (t) => {
    const calls = globalRecorder(t);
    const ctx = await company(t, r);
    const net = transport(ctx.env, "privado", r.sites(r.host));
    await r.run(ctx, ctx.id);
    assert.deepEqual(net.connections, []);
    assert.ok(net.lookups.length > 0, "resolvido e recusado antes de conectar");
    assert.deepEqual(siteCalls(calls, r.host), []);
    assert.equal(r.written(ctx, ctx.id), 0);
    const st = r.sourceStatus(ctx, ctx.id);
    assert.ok(INCOMPLETE_SOURCE.has(st), `${r.name}: ${st} é pendência, não ausência`);
  });

  test(`${r.name}: resultado guardado sem capacidade de transporte é lido de novo, não reaproveitado`, async (t) => {
    globalRecorder(t);
    const ctx = await company(t, r);
    await r.stale(ctx, ctx.id, r.host);
    const net = transport(ctx.env, "seguro", r.sites(r.host));
    await r.run(ctx, ctx.id);
    assert.ok(net.connections.length > 0, "lido de novo pelo transporte seguro");
    assert.ok(r.written(ctx, ctx.id) > 0);
    assert.equal(ctx.DB.raw.prepare("SELECT COUNT(*) n FROM person_candidates WHERE company_id=? AND source_kind='impressum'").get(ctx.id).n <= 1, true, "pessoa do cache antigo não usada");
  });
}

test("demonstração: o transporte simulado só alcança sites fictícios; site real-looking não é requisitado", async (t) => {
  const calls = globalRecorder(t);
  const r = READERS[2];
  const ctx = await company(t, r);
  ctx.DB.raw.prepare("UPDATE companies SET website='https://empresa-real.com.br/' WHERE id=?").run(ctx.id);
  const p = plain({ "empresa-real.com.br/": page("<p>Compras: compras@empresa-real.com.br</p>", "pt-BR") });
  ctx.env.WEB_SITE_FETCH = simulatedSiteTransport(p.fetch);
  await r.run(ctx, ctx.id);
  assert.deepEqual(p.calls, [], "transporte simulado não alcança host não fictício");
  assert.deepEqual(siteCalls(calls, "empresa-real"), []);
  assert.equal(r.written(ctx, ctx.id), 0);
});

// ---------- leitores da descoberta internacional (papel comercial, contatos) e conferência da busca web ----------
const AT = "2026-10-23T12:00:00.000Z";
const req = (body = {}) => new Request("https://x/api", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const admin = { tenant_id: "eag-internal", id: "system-admin", role: "admin" };
async function search(t) {
  const ctx = setup();
  t.after(ctx.close);
  keepCountries(ctx.DB, ["DEU", "CHN"]);
  await tradeParams(ctx.api, { period_default_months: 12 });
  const d = driver(ctx.env, sources(), { at: "2026-10-10T12:00:00.000Z" });
  await d.start();
  await d.drain();
  const analysis = (await ctx.api("/api/country-analyses", "POST", { iso3: "DEU" })).data;
  const sel = await ctx.api(`/api/country-analyses/${analysis.id}/selections`, "POST", { items: [{ productId: "product-05", label: "Café", hs6: ["090111"] }] });
  const searchId = (await ctx.api(`/api/campaigns/${sel.data.campaigns[0].id}/foreign-search`, "POST", { confirm: true })).data.id;
  const elements = Array.from({ length: 12 }, (_, i) => ({ type: "node", id: 100 + i, tags: { name: `Rösterei ${i} (fiktiv)`, craft: "coffee_roaster", website: `https://roesterei-${i}.example` } }));
  await discover(req({ source: "osm" }), ctx.env, admin, "rid", searchId, { fetch: async () => new Response(JSON.stringify({ elements }), { status: 200 }) });
  await discover(req({ source: "de_coffee_assoc" }), ctx.env, admin, "rid", searchId, { fetch: async () => new Response("<html>fora do ar</html>", { status: 503 }) }).catch(() => null);
  const sites = Object.assign({}, ...elements.map((_, i) => ({
    [`roesterei-${i}.example/`]: page("<p>Wir importieren Rohkaffee aus Brasilien und rösten in Hamburg. Großhandel mit Rohkaffee.</p>"),
    [`roesterei-${i}.example/impressum`]: IMPRESSUM,
  })));
  return { ...ctx, searchId, sites };
}
const DISCOVERY = [
  {
    name: "papel comercial", path: (id) => `/api/foreign-searches/${id}/discovery/roles`, body: { limit: 3 },
    written: (ctx) => ctx.DB.raw.prepare(`SELECT COUNT(*) n FROM discovery_candidates WHERE search_id=? AND roles_json LIKE '%"sourceKey":"site"%'`).get(ctx.searchId).n,
    stale: (ctx) => { for (let i = 0; i < 12; i++) ctx.DB.raw.prepare("INSERT INTO research_cache(source,external_id,url,checked_at,refresh_after,result_json,discard_reason) VALUES ('site_roles',?,?,?,?,?,NULL)").run(`https://roesterei-${i}.example|coffee`, `https://roesterei-${i}.example/`, "2026-10-20T00:00:00.000Z", FUTURE, JSON.stringify({ reach: true, signals: [], pages: [] })); },
  },
  {
    name: "contatos das candidatas (aviso legal)", path: (id) => `/api/foreign-searches/${id}/discovery/contacts`, body: {},
    written: async (ctx) => {
      let n = 0;
      for (const r of ctx.DB.raw.prepare("SELECT result_json FROM research_cache WHERE source='impressum'").all()) n += JSON.parse(await decryptPii(r.result_json, ctx.env)).people?.length ?? 0;
      return n;
    },
    stale: async (ctx) => { for (let i = 0; i < 12; i++) ctx.DB.raw.prepare("INSERT INTO research_cache(source,external_id,url,checked_at,refresh_after,result_json,discard_reason) VALUES ('impressum',?,?,?,?,?,NULL)").run(`https://roesterei-${i}.example`, `https://roesterei-${i}.example/impressum`, "2026-10-20T00:00:00.000Z", FUTURE, await encryptPii(JSON.stringify({ reader: "site-seguro-1", status: "ok", url: `https://roesterei-${i}.example/impressum`, people: [], objections: [] }), ctx.env)); },
  },
];
for (const r of DISCOVERY) {
  test(`${r.name}: seguro lê e grava; ausente e privado não requisitam nem gravam; cache sem capacidade é relido`, async (t) => {
    const calls = globalRecorder(t);
    const ok = await search(t);
    const net = transport(ok.env, "seguro", ok.sites);
    assert.equal((await ok.api(r.path(ok.searchId), "POST", r.body)).status, 200);
    assert.ok((await r.written(ok)) > 0, `${r.name}: gravado com transporte seguro`);
    assert.ok(net.connections.every((c) => c.address === PUBLIC));

    const none = await search(t);
    transport(none.env, "ausente", {});
    const res = await none.api(r.path(none.searchId), "POST", { ...r.body, ...SNEAKY });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.deepEqual(calls.filter((u) => u.includes("roesterei-")), [], "sem transporte: nenhuma chamada ao site pelo fetch comum");
    assert.match(res.data.pending ?? "", /pendência técnica/);
    assert.equal(await r.written(none), 0);
    assert.equal(none.DB.raw.prepare(`SELECT COUNT(*) n FROM discovery_candidates WHERE search_id=? AND roles_json LIKE '%"site"%'`).get(none.searchId).n, 0, "nenhuma candidata marcada como lida");

    const priv = await search(t);
    const pn = transport(priv.env, "privado", priv.sites);
    await priv.api(r.path(priv.searchId), "POST", r.body);
    assert.deepEqual(pn.connections, []);
    assert.equal(await r.written(priv), 0);

    const st = await search(t);
    await r.stale(st);
    const sn = transport(st.env, "seguro", st.sites);
    await st.api(r.path(st.searchId), "POST", r.body);
    assert.ok(sn.connections.length > 0, "cache sem capacidade não reaproveitado");
    assert.deepEqual(calls.filter((u) => u.includes("roesterei-")), [], "fetch comum nunca usado");
  });
}

test("conferência da busca web: sem transporte seguro, recusa antes da consulta paga (nada reservado, Brave não chamada)", async (t) => {
  const ctx = await search(t);
  Object.assign(ctx.env, { WEB_SEARCH_EXECUTOR: "1", BRAVE_SEARCH_API_KEY: "chave-de-teste", BRAVE_STORAGE_RIGHTS: "confirmed", BRAVE_STORAGE_REFERENCE: "Condição simulada do teste, sem efeito real" });
  transport(ctx.env, "ausente", {});
  const brave = [];
  await assert.rejects(wd.foreignWebSearch(req({ segment: "trader" }), ctx.env, admin, "rid", ctx.searchId, { fetch: async (u) => (brave.push(String(u)), Response.json({ web: { results: [] } })), now: () => AT }), (e) => e.code === "site_transport_unavailable");
  assert.deepEqual(brave, []);
  assert.equal(ctx.DB.raw.prepare("SELECT COALESCE(SUM(used),0) n FROM provider_budget WHERE provider LIKE 'brave%'").get().n, 0);
});

test("conciliação do motor: sem transporte seguro, pendência técnica; nenhum site lido; nenhum CNPJ atribuído pelo site", async (t) => {
  const ctx = setup();
  const w = simulatedWorld({ cityAt: nearestMunicipality(ctx.DB) });
  const siteReqs = [];
  const net = async (input, init) => {
    const u = new URL(String(input));
    if (u.host.endsWith(".previa.invalid")) siteReqs.push(`${u.host}${u.pathname}`);
    return (await w.fetch(input, init)) ?? Promise.reject(new Error(`rede bloqueada no teste: ${u}`));
  };
  const real = globalThis.fetch;
  globalThis.fetch = net;
  t.after(() => ((globalThis.fetch = real), ctx.close()));
  delete ctx.env.WEB_SITE_FETCH;
  for (const sid of ["source-ofac-sdn", "source-cgu-ceis", "source-cgu-cnep"]) {
    const v = await ctx.api(`/api/sanctions/sources/${sid}/versions`, "POST", { contentHash: createHash("sha256").update(sid).digest("hex"), recordCount: 1, downloadedAt: new Date().toISOString() });
    await ctx.api(`/api/sanctions/versions/${v.data.id}/entries`, "POST", { entries: [{ primaryName: "Nome Sem Relação (fictício)" }] });
    await ctx.api(`/api/sanctions/versions/${v.data.id}/finish`, "POST", {});
  }
  assert.equal((await ctx.api("/api/prospect/policy", "POST", { confirm: true, reference: "Decisão de teste (fictícia)" })).status, 201);
  const job = (await ctx.api("/api/prospect/jobs", "POST", { market: "national", productId: "product-05", location: { region: "MG", municipality: "Guaxupé" }, radius: { value: 150, unit: "km" } })).data;
  let clock = Date.now(), j;
  for (let k = 0; k < 40; k++) {
    clock += 120_000;
    ctx.DB.raw.prepare("UPDATE round_source_calls SET called_at=strftime('%Y-%m-%dT%H:%M:%fZ', datetime(called_at,'-2 minutes'))").run();
    await runJob(ctx.env, job.id, { call: internalCaller(ctx.env, "rid-teste"), fetch: net, now: () => new Date(clock).toISOString() });
    j = (await ctx.api(`/api/prospect/jobs/${job.id}`)).data;
    if (["done", "failed", "needs_decision", "paused", "cancelled"].includes(j.status)) break;
  }
  assert.deepEqual(siteReqs, [], "nenhum site corporativo requisitado, por nenhum leitor do motor");
  assert.ok(j.events.some((e) => e.step === "conciliate" && e.outcome === "pending" && /pendência técnica/.test(e.message)), JSON.stringify(j.events.filter((e) => e.step === "conciliate")));
  const fromSite = ctx.DB.raw.prepare("SELECT COUNT(*) n FROM round_candidates WHERE source_id='company-site'").get().n;
  assert.equal(fromSite, 0, "nenhum CNPJ conciliado pelo site");
});
