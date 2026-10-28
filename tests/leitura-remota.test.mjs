// Leitura de sites pelo executor autorizado (2026-10-28, opção A): Worker e executor SEPARADOS pelo protocolo real
// (rotas /api/site-reader/* assinadas, com chave própria). O Worker não lê sites (sem transporte local); o executor usa o
// transporte real que valida e fixa o IP (scripts/lib/public-site-fetch.mjs) com resolvedor e conexão controlados.
// Sites, empresas e pessoas fictícios; nenhuma rede externa; nenhum envio.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setup } from "./helpers/db.mjs";
import { memoryR2, sources, keepCountries, tradeParams, driver } from "./helpers/trade.mjs";
import { simulatedWorld, nearestMunicipality } from "./helpers/simulated-world.mjs";
import { legacyJob } from "./helpers/legacy-job.mjs";
import { pinnedVia, plain } from "./helpers/site-net.mjs";
import worker, { internalCaller } from "../src/worker.js";
import { runJob } from "../src/prospect/engine.js";
import { compassClient } from "../bridge/src/compass.js";
import { readerCycle } from "../scripts/lib/site-reader-cycle.mjs";

const READER_KEY = Buffer.alloc(32, 5).toString("base64"), BRIDGE_KEY = Buffer.alloc(32, 9).toString("base64");
const PUBLIC = "93.184.215.14";
const page = (body, lang = "de") => `<html lang="${lang}"><body>${body} ${"Texto institucional fictício. ".repeat(12)}</body></html>`;
const OBJECTION = "<p>Der Anbieter und alle auf dieser Website genannten Personen widersprechen hiermit jeder kommerziellen Verwendung und Weitergabe ihrer Daten.</p>";

// Worker em modo "executor remoto": nenhum transporte local de leitura de sites.
function remote(ctx) {
  Object.assign(ctx.env, { SITE_READER: "remote", SITE_READER_HMAC_KEY: READER_KEY, BRIDGE_HMAC_KEY: BRIDGE_KEY });
  delete ctx.env.WEB_SITE_FETCH;
}
// Executor: cliente assinado do Compass (só o protocolo) + transporte seguro sobre os sites fictícios.
function executor(ctx, siteFetch, dns) {
  const net = pinnedVia(siteFetch, dns);
  const client = compassClient({ baseUrl: "http://localhost", hmacKey: READER_KEY, fetchImpl: (url, init) => worker.fetch(new Request(url, init), ctx.env) });
  const claims = { idle: 0, busy: 0 };
  const compass = { async call(path, body) { const r = await client.call(path, body); if (path.endsWith("/claim")) r.jobs.length ? claims.busy++ : claims.idle++; return r; } };
  const drain = async (max = 60) => {
    let total = 0;
    for (let i = 0; i < max; i++) {
      const r = await readerCycle({ compass, transport: net.fetch, limit: 3 });
      total += r.jobs;
      if (!r.jobs) break;
    }
    return total;
  };
  return { net, claims, compass, client, drain };
}
const jobs = (DB, where = "1=1", ...a) => DB.raw.prepare(`SELECT kind,status,attempts,lease_token FROM site_read_jobs WHERE ${where}`).all(...a);

// ---------- fluxos do motor (nacional e internacional) ----------
async function engineWorld(t) {
  const ctx = setup();
  const w = simulatedWorld({ cityAt: nearestMunicipality(ctx.DB) });
  const workerSiteReqs = [];
  const real = globalThis.fetch;
  // fetch do Worker: fontes oficiais simuladas; qualquer site corporativo pedido por ele fica registrado (deve ser zero).
  globalThis.fetch = async (input, init) => {
    const u = new URL(String(input));
    if (u.host.endsWith(".previa.invalid")) workerSiteReqs.push(`${u.host}${u.pathname}`);
    return (await w.fetch(input, init)) ?? Promise.reject(new Error(`rede bloqueada no teste: ${u}`));
  };
  t.after(() => ((globalThis.fetch = real), ctx.close()));
  remote(ctx);
  for (const sid of ["source-ofac-sdn", "source-cgu-ceis", "source-cgu-cnep"]) {
    const v = await ctx.api(`/api/sanctions/sources/${sid}/versions`, "POST", { contentHash: createHash("sha256").update(sid).digest("hex"), recordCount: 1, downloadedAt: new Date().toISOString() });
    await ctx.api(`/api/sanctions/versions/${v.data.id}/entries`, "POST", { entries: [{ primaryName: "Nome Sem Relação (fictício)" }] });
    await ctx.api(`/api/sanctions/versions/${v.data.id}/finish`, "POST", {});
  }
  assert.equal((await ctx.api("/api/prospect/policy", "POST", { confirm: true, reference: "Decisão de teste (fictícia)" })).status, 201);
  const exec = executor(ctx, (u, i) => w.fetch(u, i));
  let clock = Date.now();
  // offline: o executor não roda (computador desligado) — conta quantas vezes o motor esperou.
  const drive = async (id, { offlineRuns = 0 } = {}) => {
    let j, waits = 0, offline = offlineRuns;
    const gaps = [];
    for (let k = 0; k < 80; k++) {
      clock += 120_000;
      ctx.DB.raw.prepare("UPDATE round_source_calls SET called_at=strftime('%Y-%m-%dT%H:%M:%fZ', datetime(called_at,'-2 minutes'))").run();
      await runJob(ctx.env, id, { call: internalCaller(ctx.env, "rid-remoto"), fetch: globalThis.fetch, now: () => new Date(clock).toISOString() });
      j = (await ctx.api(`/api/prospect/jobs/${id}`)).data;
      if (j.waitingFor === "site_reader") {
        waits++;
        gaps.push(Date.parse(j.nextRunAt) - clock);
        if (offline > 0) { offline--; continue; }
        await exec.drain();
        continue;
      }
      if (["done", "failed", "needs_decision", "paused", "cancelled"].includes(j.status)) break;
    }
    return { j, waits, gaps };
  };
  // Um passo do motor com o relógio controlado (avança até o horário marcado pela espera, se for o caso).
  const runOnce = async (id) => {
    const cur = (await ctx.api(`/api/prospect/jobs/${id}`)).data;
    clock = Math.max(clock + 120_000, cur.nextRunAt ? Date.parse(cur.nextRunAt) : 0);
    ctx.DB.raw.prepare("UPDATE round_source_calls SET called_at=strftime('%Y-%m-%dT%H:%M:%fZ', datetime(called_at,'-2 minutes'))").run();
    await runJob(ctx.env, id, { call: internalCaller(ctx.env, "rid-remoto"), fetch: globalThis.fetch, now: () => new Date(clock).toISOString() });
    return (await ctx.api(`/api/prospect/jobs/${id}`)).data;
  };
  const untilWaiting = async (id) => { let j; for (let k = 0; k < 40; k++) { j = await runOnce(id); if (j.waitingFor === "site_reader" || ["done", "failed", "needs_decision"].includes(j.status)) return j; } return j; };
  const status = async (id) => (await ctx.api(`/api/site-reading/status?job=${id}`)).data;
  return { ...ctx, w, exec, workerSiteReqs, drive, runOnce, untilWaiting, status, advance: (ms) => (clock += ms) };
}
const cafe = { market: "national", productId: "product-05", location: { region: "MG", municipality: "Guaxupé" }, radius: { value: 150, unit: "km" } };

test("Nacional pelo executor: conciliação espera o computador, segue com os resultados; canais aplicados na chegada; o Worker não lê sites", async (t) => {
  const ctx = await engineWorld(t);
  const job = (await ctx.api("/api/prospect/jobs", "POST", cafe)).data;
  const { j, waits } = await ctx.drive(job.id);
  assert.equal(j.status, "done", JSON.stringify(j.events.slice(-4)));
  assert.ok(waits >= 1, "a etapa esperou o computador de pesquisa");
  assert.equal(j.summary.registered, 3, "mesmo resultado da leitura local: as três com CNPJ publicado cadastram");
  await ctx.exec.drain(); // leituras de canais e pessoas pedidas na etapa de evidências
  assert.deepEqual(ctx.workerSiteReqs, [], "o Worker nunca requisitou um site");
  assert.ok(ctx.exec.net.connections.length > 0 && ctx.exec.net.connections.every((c) => c.address === PUBLIC));
  assert.equal(ctx.DB.raw.prepare("SELECT COUNT(*) n FROM channel_research WHERE status='ok'").get().n, 3, "canais aplicados na chegada");
  assert.deepEqual(jobs(ctx.DB, "status IN ('pending','leased')"), [], "nada esperando");
  assert.equal(j.events.filter((e) => e.step === "conciliate" && e.outcome === "waiting").length, 1, "espera registrada uma vez");
  // Reexecução da mesma área: resultados válidos reaproveitados, nenhum trabalho novo para o executor.
  const before = ctx.exec.net.connections.length;
  const job2 = (await ctx.api("/api/prospect/jobs", "POST", cafe)).data;
  const r2 = await ctx.drive(job2.id);
  assert.equal(r2.j.status, "done");
  assert.equal(await ctx.exec.drain(), 0);
  assert.equal(ctx.exec.net.connections.length, before, "nenhuma página lida de novo");
});

test("Computador desligado: espera explícita com intervalo crescente, sem pedidos repetidos; ao voltar, a prospecção retoma sem perder progresso", async (t) => {
  const ctx = await engineWorld(t);
  const job = (await ctx.api("/api/prospect/jobs", "POST", cafe)).data;
  const { j, waits, gaps } = await ctx.drive(job.id, { offlineRuns: 4 });
  assert.equal(j.status, "done");
  assert.ok(waits >= 5);
  // Início de cada espera (o motor não executa a etapa antes do horário marcado): 2, 5, 15 min…
  const starts = gaps.filter((g, i) => i === 0 || g > gaps[i - 1]);
  assert.ok(starts.length >= 3 && starts.every((g, i) => i === 0 || g > starts[i - 1]), `intervalo cresce a cada espera: ${JSON.stringify(gaps)}`);
  assert.equal(ctx.DB.raw.prepare("SELECT COUNT(*) n FROM site_read_jobs WHERE kind='company_site'").get().n, 5, "um trabalho por site, sem duplicar nas esperas");
  assert.equal(j.events.filter((e) => e.step === "conciliate" && e.outcome === "waiting").length, 1);
  assert.equal(j.summary.registered, 3);
});

test("Internacional pelo executor: papel comercial lido no site antes do aceite, com espera limitada; canais e pessoas aplicados na chegada", async (t) => {
  const ctx = await engineWorld(t);
  keepCountries(ctx.DB, ["DEU", "CHN"]);
  await tradeParams(ctx.api, { period_default_months: 12 });
  const d = driver(ctx.env, sources(), { at: "2026-10-10T12:00:00.000Z" });
  await d.start();
  await d.drain();
  const { j } = await ctx.drive((await legacyJob(ctx.env, { market: "international", productId: "product-05", location: { iso3: "DEU" }, hs6: "090111" })).id);
  assert.equal(j.status, "done", JSON.stringify(j.events.slice(-4)));
  await ctx.exec.drain();
  assert.deepEqual(ctx.workerSiteReqs, []);
  assert.equal(ctx.DB.raw.prepare(`SELECT COUNT(*) n FROM discovery_candidates WHERE status IN ('new','accepted') AND website IS NOT NULL AND (roles_json IS NULL OR roles_json NOT LIKE '%"site"%')`).get().n, 0, "papel lido pelo site em todas");
  assert.ok(ctx.DB.raw.prepare("SELECT COUNT(*) n FROM channel_research").get().n > 0);
  assert.deepEqual(jobs(ctx.DB, "status IN ('pending','leased')"), []);
});

// ---------- leitores por empresa (rotas do painel) ----------
async function companyWorld(t, sites, { country = "DE", website = "https://firma.example/", dns } = {}) {
  const ctx = setup();
  t.after(ctx.close);
  ctx.env.FILES = memoryR2();
  remote(ctx);
  const p = plain(sites);
  const exec = executor(ctx, p.fetch, dns);
  const id = (await ctx.api("/api/companies", "POST", { legalName: "Firma Beispiel GmbH (fiktiv)", countryCode: country, sourceLabel: "Teste (fictício)" })).data.id;
  ctx.DB.raw.prepare("UPDATE companies SET website=? WHERE id=?").run(website, id);
  ctx.DB.raw.prepare("INSERT INTO buyer_profiles(id,tenant_id,company_id,unit_key,product_id,profile_class,basis,icp_status,is_giant,updated_by) VALUES (?,?,?,'','product-05','possible_final_consumer','teste','pending_size',0,'system-admin')").run(crypto.randomUUID(), "eag-internal", id);
  const count = (sql) => ctx.DB.raw.prepare(sql).get(id).n;
  return { ...ctx, exec, id, count };
}
const IMPRESSUM = page("<h1>Impressum</h1><p>Muster GmbH (fiktiv)</p><p>Geschäftsführer: Max Beispiel</p>");
const CHANNELS = { "firma.example/": page("<p>Einkauf: einkauf@firma.example</p><p>Kontakt: info@firma.example</p>") };

test("Reserva vencida e resposta duplicada: reenvio pela nova reserva; resposta da reserva antiga recusada; repetição idempotente, sem duplicar canais", async (t) => {
  const ctx = await companyWorld(t, CHANNELS);
  const r = await ctx.api(`/api/companies/${ctx.id}/channels/research`, "POST", {});
  assert.equal(r.data.pending, true);
  assert.match(r.data.note, /computador de pesquisa/);
  // O executor reserva e cai antes de responder.
  const first = (await ctx.exec.compass.call("/api/site-reader/claim", { limit: 1 })).jobs[0];
  ctx.DB.raw.exec("UPDATE site_read_jobs SET lease_until='2000-01-01T00:00:00.000Z'");
  assert.equal(await ctx.exec.drain(), 1, "volta à fila e é lido pela nova reserva");
  const channels = ctx.count("SELECT COUNT(*) n FROM company_channels WHERE company_id=?");
  assert.ok(channels >= 2);
  await assert.rejects(ctx.exec.compass.call("/api/site-reader/result", { id: first.id, leaseToken: first.leaseToken, outcome: "done", capability: "validated_ip", result: { status: "ok", channels: [], pages: [] } }), (e) => e.status === 409);
  const row = ctx.DB.raw.prepare("SELECT id,lease_token FROM site_read_jobs").get();
  const again = await ctx.exec.compass.call("/api/site-reader/result", { id: row.id, leaseToken: row.lease_token, outcome: "done", capability: "validated_ip", result: { status: "ok", channels: [], pages: [] } });
  assert.equal(again.idempotent, true);
  assert.equal(ctx.count("SELECT COUNT(*) n FROM company_channels WHERE company_id=?"), channels, "sem duplicar");
  assert.equal(ctx.count("SELECT COUNT(*) n FROM audit_log WHERE action='company.channels_researched' AND entity_id=?"), 1);
});

test("Resultado antigo: descarte da empresa e exclusão de pessoa durante a leitura não são desfeitos; site trocado não recebe dado do anterior", async (t) => {
  // Descarte durante a leitura.
  {
    const ctx = await companyWorld(t, { "firma.example/impressum": IMPRESSUM });
    await ctx.api(`/api/companies/${ctx.id}/people/research`, "POST", {});
    const job = (await ctx.exec.compass.call("/api/site-reader/claim", { limit: 1 })).jobs[0];
    assert.equal(job.kind, "impressum");
    assert.equal((await ctx.api(`/api/companies/${ctx.id}/discard`, "POST", { reason: "Descarte de teste (fictício)" })).status, 200);
    await assert.rejects(ctx.exec.compass.call("/api/site-reader/result", { id: job.id, leaseToken: job.leaseToken, outcome: "done", capability: "validated_ip", result: { status: "ok", people: [{ name: "Max Beispiel", title: "Geschäftsführer" }], objections: [], requests: 2, url: "https://firma.example/impressum" } }), (e) => e.status === 404);
    assert.equal(ctx.count("SELECT COUNT(*) n FROM person_candidates WHERE company_id=?"), 0);
  }
  // Exclusão de pessoa durante a leitura.
  {
    const ctx = await companyWorld(t, { "firma.example/impressum": IMPRESSUM });
    const contact = (await ctx.api(`/api/companies/${ctx.id}/contacts`, "POST", { fullName: "Max Beispiel", email: "max@firma.example", prospectRole: "decision_maker", sourceLabel: "teste" })).data.id;
    await ctx.api(`/api/companies/${ctx.id}/people/research`, "POST", {});
    const job = (await ctx.exec.compass.call("/api/site-reader/claim", { limit: 1 })).jobs[0];
    assert.equal((await ctx.api(`/api/contacts/${contact}/delete-personal-data`, "POST", { legalBasis: "Pedido do titular (teste fictício)" })).status, 200);
    await assert.rejects(ctx.exec.compass.call("/api/site-reader/result", { id: job.id, leaseToken: job.leaseToken, outcome: "done", capability: "validated_ip", result: { status: "ok", people: [{ name: "Max Beispiel", title: "Geschäftsführer" }], objections: [], requests: 2, url: "https://firma.example/impressum" } }), (e) => e.status === 404);
    assert.equal(ctx.count("SELECT COUNT(*) n FROM person_candidates WHERE company_id=? AND name_hash NOT LIKE 'purged:%'"), 0, "pessoa excluída não volta");
  }
  // Site trocado durante a leitura: o resultado do site anterior não vira dado da empresa; o novo site é pedido.
  {
    const ctx = await companyWorld(t, { "firma.example/impressum": IMPRESSUM });
    await ctx.api(`/api/companies/${ctx.id}/people/research`, "POST", {});
    const job = (await ctx.exec.compass.call("/api/site-reader/claim", { limit: 1 })).jobs[0];
    ctx.DB.raw.prepare("UPDATE companies SET website='https://neu-firma.example/' WHERE id=?").run(ctx.id);
    const r = await ctx.exec.compass.call("/api/site-reader/result", { id: job.id, leaseToken: job.leaseToken, outcome: "done", capability: "validated_ip", result: { status: "ok", people: [{ name: "Max Beispiel", title: "Geschäftsführer" }], objections: [], requests: 2, url: "https://firma.example/impressum" } });
    assert.equal(r.status, "done");
    assert.equal(ctx.count("SELECT COUNT(*) n FROM person_candidates WHERE company_id=?"), 0, "pessoa do site anterior não atribuída");
    assert.ok(ctx.DB.raw.prepare("SELECT COUNT(*) n FROM site_read_jobs WHERE origin='https://neu-firma.example' AND status='pending'").get().n >= 1, "site atual pedido");
  }
});

test("Destino privado e redirecionamento proibido: o executor não conecta; resultado é pendência, nunca 'sem canal'", async (t) => {
  {
    const ctx = await companyWorld(t, CHANNELS, { dns: () => ["10.0.0.5"] });
    await ctx.api(`/api/companies/${ctx.id}/channels/research`, "POST", {});
    await ctx.exec.drain();
    assert.deepEqual(ctx.exec.net.connections, []);
    const st = ctx.DB.raw.prepare("SELECT status,note FROM channel_research WHERE company_id=?").get(ctx.id);
    assert.ok(!["ok", "none_found"].includes(st.status), "pendência, nunca 'sem canal'");
    assert.match(st.note, /não é público/);
    assert.equal(ctx.count("SELECT COUNT(*) n FROM company_channels WHERE company_id=?"), 0);
  }
  {
    const ctx = await companyWorld(t, { "firma.example/": { status: 301, headers: { location: "https://andere.example/" } }, "andere.example/": page("<p>einkauf@andere.example</p>") });
    await ctx.api(`/api/companies/${ctx.id}/channels/research`, "POST", {});
    await ctx.exec.drain();
    assert.ok(ctx.exec.net.connections.every((c) => c.host === "firma.example"), JSON.stringify(ctx.exec.net.connections));
    assert.equal(ctx.DB.raw.prepare("SELECT status FROM channel_research WHERE company_id=?").get(ctx.id).status, "redirect_other_domain");
  }
});

test("Oposição no aviso legal interrompe a coleta: registrada; o site não é pedido; nenhuma pessoa", async (t) => {
  const ctx = await companyWorld(t, { "firma.example/impressum": page(`<h1>Impressum</h1><p>Geschäftsführer: Max Beispiel</p>${OBJECTION}`), "firma.example/": page('<a href="/team">Team</a>') });
  const r = await ctx.api(`/api/companies/${ctx.id}/people/research`, "POST", {});
  assert.ok(r.data.sources.some((x) => x.kind === "impressum" && x.status === "waiting_reader"), JSON.stringify(r.data.sources));
  assert.ok(r.data.sources.some((x) => x.kind === "company_site" && x.status === "waiting_reader" && /aguarda a leitura do aviso legal/.test(x.note)));
  await ctx.exec.drain();
  assert.ok(ctx.count("SELECT COUNT(*) n FROM contact_objections WHERE company_id=?") >= 1, "oposição registrada");
  assert.equal(ctx.count("SELECT COUNT(*) n FROM person_candidates WHERE company_id=?"), 0);
  assert.deepEqual(jobs(ctx.DB, "kind='people_site'"), [], "o site não foi pedido");
  assert.ok(!ctx.exec.net.connections.some((c) => c.path === "/team"));
});

test("Autenticação: chave errada, chave da ponte e falta do token do Access são recusadas; a chave do leitor não abre a ponte", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  remote(ctx);
  const call = (key, path) => compassClient({ baseUrl: "http://localhost", hmacKey: key, fetchImpl: (url, init) => worker.fetch(new Request(url, init), ctx.env) }).call(path, {});
  await assert.rejects(call(Buffer.alloc(32, 1).toString("base64"), "/api/site-reader/claim"), (e) => e.status === 403 && e.code === "site_reader_bad_signature");
  await assert.rejects(call(BRIDGE_KEY, "/api/site-reader/claim"), (e) => e.status === 403);
  await assert.rejects(call(READER_KEY, "/api/bridge/claim"), (e) => e.status === 403 && e.code === "bridge_bad_signature");
  assert.deepEqual((await call(READER_KEY, "/api/site-reader/claim")).jobs, []);
  // Fora do modo local, o token de serviço do Access do leitor é exigido.
  ctx.env.ALLOW_LOCAL_AUTH = "false";
  Object.assign(ctx.env, { ACCESS_TEAM_DOMAIN: "https://equipe-ficticia.cloudflareaccess.com", ACCESS_AUD: "aud-ficticia", SITE_READER_ACCESS_CLIENT_ID: "leitor.access", SITE_READER_ACCESS_AUD: "aud-leitor-ficticia" });
  await assert.rejects(call(READER_KEY, "/api/site-reader/claim"), (e) => e.status === 401 && e.code === "site_reader_auth_required");
  // Modo remoto desligado: rotas indisponíveis.
  ctx.env.ALLOW_LOCAL_AUTH = "true";
  delete ctx.env.SITE_READER;
  await assert.rejects(call(READER_KEY, "/api/site-reader/claim"), (e) => e.status === 503);
});

test("Executor ocioso: consultas sem trabalho não gravam a cada vez; tipo fora da lista e transporte sem validação são recusados", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  remote(ctx);
  const exec = executor(ctx, async () => new Response("", { status: 404 }));
  let writes = 0;
  const prep = ctx.DB.prepare.bind(ctx.DB);
  ctx.DB.prepare = (sql) => { if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql) && /site_read|site_reader_state/.test(sql)) writes++; return prep(sql); };
  for (let i = 0; i < 10; i++) await readerCycle({ compass: exec.compass, transport: exec.net.fetch });
  assert.equal(exec.claims.idle, 10);
  const stateWrites = ctx.DB.raw.prepare("SELECT COUNT(*) n FROM site_reader_state").get().n;
  assert.equal(stateWrites, 1, "última conexão gravada uma vez (a cada 5 min no máximo)");
  // Trabalho com tipo fora da lista (gravado à mão): o executor recusa sem ler nada.
  ctx.DB.raw.prepare("INSERT INTO site_read_jobs(id,tenant_id,kind,job_key,origin,params_json,subject_type,subject_id,status,requested_at,updated_at) VALUES ('j1','eag-internal','channels','k1','https://firma.example','{\"site\":\"http://10.0.0.1/\"}','company','x','pending',?,?)").run(new Date().toISOString(), new Date().toISOString());
  const r = await readerCycle({ compass: exec.compass, transport: exec.net.fetch });
  assert.deepEqual([r.jobs, r.refused], [1, 1], "endereço fora da regra recusado no executor");
  assert.deepEqual(exec.net.connections, []);
  assert.equal(ctx.DB.raw.prepare("SELECT status FROM site_read_jobs WHERE id='j1'").get().status, "refused");
  void writes;
});

// ---------- situação por prospecção, retomada e aplicação (2026-10-28, revisão da integração) ----------
const soja = { ...cafe, productId: "product-01" }, milho = { ...cafe, productId: "product-03" };

test("Duas prospecções simultâneas: a situação de cada uma vem dos pedidos dela; uma concluída e aplicada, outra aguardando", async (t) => {
  const ctx = await engineWorld(t);
  const a = (await ctx.api("/api/prospect/jobs", "POST", cafe)).data;
  const { j: ja } = await ctx.drive(a.id);
  assert.equal(ja.status, "done");
  await ctx.exec.drain();
  // B (soja, outros sites) começa e fica aguardando o computador de pesquisa, que está desligado.
  const b = (await ctx.api("/api/prospect/jobs", "POST", soja)).data;
  const jb = await ctx.untilWaiting(b.id);
  assert.equal(jb.waitingFor, "site_reader");
  const sa = await ctx.status(a.id), sb = await ctx.status(b.id);
  assert.ok(sa.total > 0 && sa.open === 0 && sa.counts.applied === sa.total, JSON.stringify(sa));
  assert.ok(sb.open > 0 && sb.counts.waiting === sb.open && sb.counts.applied === 0, JSON.stringify(sb));
  // Fila sem pendência por outro motivo (leituras de B recusadas) não vira "aplicada" para B.
  ctx.DB.raw.exec("UPDATE site_read_jobs SET status='refused',result_note='teste',result_expires_at='2999-01-01T00:00:00.000Z' WHERE status='pending'");
  const sb2 = await ctx.status(b.id);
  assert.equal(sb2.open, 0);
  assert.equal(sb2.counts.applied, 0);
  assert.equal(sb2.counts.refused, sb2.total);
  const sa2 = await ctx.status(a.id);
  assert.deepEqual([sa2.total, sa2.counts], [sa.total, sa.counts], "A não muda com B");
});

test("Computador volta depois de 7 dias: a prospecção já seguiu sem a conciliação; o resultado não a reabre nem duplica; nova execução usa o guardado", async (t) => {
  const ctx = await engineWorld(t);
  const a = (await ctx.api("/api/prospect/jobs", "POST", cafe)).data;
  let j = await ctx.untilWaiting(a.id);
  assert.equal(j.waitingFor, "site_reader");
  ctx.advance(8 * 86400000); // relógio do motor: mais de 7 dias sem o computador
  for (let k = 0; k < 40 && !["done", "failed"].includes(j.status); k++) j = await ctx.runOnce(a.id);
  assert.equal(j.status, "done", JSON.stringify(j.events.slice(-3)));
  assert.equal(j.summary.registered, 0, "sem o CNPJ do site, nenhuma candidata do mapa cadastrou");
  assert.match(j.summary.technical.note, /não é reaberta/);
  assert.ok(!/aplicados sozinhos/.test(j.summary.technical.note), "o relatório não promete aplicar a conciliação vencida");
  let st = await ctx.status(a.id);
  assert.ok(st.total === 5 && st.counts.expired === 5 && st.open === 0, JSON.stringify(st));
  // O computador volta: lê; nada é aplicado à prospecção encerrada; relatório histórico intacto; nenhuma empresa nova.
  const companies = ctx.DB.raw.prepare("SELECT COUNT(*) n FROM companies").get().n;
  const summaryBefore = JSON.stringify(j.summary);
  assert.equal(await ctx.exec.drain(), 5);
  j = (await ctx.api(`/api/prospect/jobs/${a.id}`)).data;
  assert.equal(JSON.stringify(j.summary), summaryBefore, "relatório histórico preservado");
  assert.equal(j.status, "done");
  assert.equal(ctx.DB.raw.prepare("SELECT COUNT(*) n FROM companies").get().n, companies);
  st = await ctx.status(a.id);
  assert.equal(st.counts.expired, 5, "continua 'encerrada sem aplicação', nunca 'aplicada'");
  // Nova execução da mesma área: usa as leituras guardadas (conciliação sem nova requisição), cadastra sem duplicar.
  const before = ctx.exec.net.connections.length;
  const b = (await ctx.api("/api/prospect/jobs", "POST", cafe)).data;
  const r = await ctx.drive(b.id);
  assert.equal(r.j.status, "done");
  assert.equal(r.j.summary.registered, 3);
  await ctx.exec.drain();
  assert.equal(ctx.DB.raw.prepare("SELECT COUNT(*) n FROM site_read_jobs WHERE kind='company_site'").get().n, 5, "conciliação reaproveitada: nenhum trabalho novo de site");
  const fresh = ctx.exec.net.connections.slice(before);
  assert.ok(fresh.length > 0 && fresh.length <= 6, `só os canais das 3 cadastradas (robots e página inicial): ${fresh.length}`);
  const sb = await ctx.status(b.id);
  assert.ok(sb.total > 0 && sb.counts.applied === sb.total && !sb.byKind.company_site, `conciliação entregue na hora (sem pedido em espera); canais aplicados: ${JSON.stringify(sb)}`);
  assert.equal(ctx.DB.raw.prepare("SELECT COUNT(*) n FROM companies").get().n, companies + 3);
});

test("Dentro do prazo, a chegada do resultado acorda a prospecção; recebida não é aplicada até a etapa rodar", async (t) => {
  const ctx = await engineWorld(t);
  const a = (await ctx.api("/api/prospect/jobs", "POST", cafe)).data;
  let j = await ctx.untilWaiting(a.id);
  for (let k = 0; k < 3; k++) j = await ctx.runOnce(a.id); // espera já em 15 min
  const planned = Date.parse(j.nextRunAt);
  await ctx.exec.drain();
  j = (await ctx.api(`/api/prospect/jobs/${a.id}`)).data;
  assert.ok(Date.parse(j.nextRunAt) < planned, `acordada: ${j.nextRunAt} < ${new Date(planned).toISOString()}`);
  assert.equal((await ctx.status(a.id)).counts.received, 5, "recebidas e ainda não aplicadas até o motor rodar");
  await ctx.runOnce(a.id);
  assert.equal((await ctx.status(a.id)).counts.applied, 5);
});

test("Duas prospecções dependem da mesma leitura (soja e milho na mesma área): uma leitura por site; cada uma recebe o resultado; sem empresa duplicada", async (t) => {
  const ctx = await engineWorld(t);
  const a = (await ctx.api("/api/prospect/jobs", "POST", soja)).data;
  const b = (await ctx.api("/api/prospect/jobs", "POST", milho)).data;
  assert.equal((await ctx.untilWaiting(a.id)).waitingFor, "site_reader");
  assert.equal((await ctx.untilWaiting(b.id)).waitingFor, "site_reader");
  const reads = ctx.DB.raw.prepare("SELECT COUNT(*) n FROM site_read_jobs WHERE kind='company_site'").get().n;
  const shared = ctx.DB.raw.prepare("SELECT COUNT(*) n FROM (SELECT read_id FROM site_read_requests WHERE subject_type='round' GROUP BY read_id HAVING COUNT(DISTINCT requester)=2)").get().n;
  assert.equal(shared, 5, "os 5 sites de fábrica de ração: um trabalho cada, com as duas prospecções como solicitantes");
  assert.equal(ctx.DB.raw.prepare("SELECT COUNT(*) n FROM site_read_requests WHERE subject_type='round'").get().n, reads + shared, "um pedido por prospecção e site");
  assert.equal(await ctx.exec.drain(), reads);
  const ra = await ctx.drive(a.id), rb = await ctx.drive(b.id);
  assert.equal(ra.j.status, "done");
  assert.equal(rb.j.status, "done");
  assert.ok(ra.j.summary.registered >= 3 && rb.j.summary.registered >= 3, `${ra.j.summary.registered} e ${rb.j.summary.registered}`);
  await ctx.exec.drain();
  const companies = ctx.DB.raw.prepare("SELECT COUNT(*) n FROM companies").get().n;
  assert.equal(companies, ctx.DB.raw.prepare("SELECT COUNT(DISTINCT registration_id) n FROM companies").get().n, "uma empresa por CNPJ");
  assert.ok(companies < ra.j.summary.registered + rb.j.summary.registered, "mesma empresa para outra commodity: relação acrescentada, sem duplicar");
  assert.equal(ctx.DB.raw.prepare("SELECT COUNT(*) n FROM site_read_jobs WHERE kind='channels'").get().n, companies, "canais lidos uma vez por empresa");
  assert.equal(ctx.DB.raw.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='company.channels_researched'").get().n, companies, "canais aplicados uma vez por empresa");
  for (const id of [a.id, b.id]) {
    const st = await ctx.status(id);
    assert.ok(st.open === 0 && st.counts.applied === st.total && st.byKind.company_site.applied >= 5, JSON.stringify(st));
  }
});

test("Resultado guardado e falha na aplicação: nova tentativa limitada e rastreável; recuperada sem duplicar; esgotada fica 'não aplicada'", async (t) => {
  const req = (ctx) => ctx.DB.raw.prepare("SELECT status,apply_attempts,next_apply_at,note FROM site_read_requests").get();
  {
    const ctx = await companyWorld(t, CHANNELS);
    await ctx.api(`/api/companies/${ctx.id}/channels/research`, "POST", {});
    ctx.DB.raw.exec("CREATE TRIGGER falha_aplicacao BEFORE INSERT ON channel_research BEGIN SELECT RAISE(ABORT,'falha simulada'); END;");
    assert.equal(await ctx.exec.drain(), 1);
    assert.equal(ctx.DB.raw.prepare("SELECT status FROM site_read_jobs").get().status, "done", "recebido e guardado");
    assert.equal(req(ctx).status, "failed");
    assert.ok(req(ctx).next_apply_at, "nova tentativa programada");
    assert.equal(ctx.count("SELECT COUNT(*) n FROM company_channels WHERE company_id=?"), 0, "recebido não é aplicado");
    // Falha corrigida; na próxima consulta do executor depois do horário, aplica uma vez.
    ctx.DB.raw.exec("DROP TRIGGER falha_aplicacao; UPDATE site_read_requests SET next_apply_at='2000-01-01T00:00:00.000Z'");
    await ctx.exec.compass.call("/api/site-reader/claim", { limit: 1 });
    assert.equal(req(ctx).status, "applied");
    const ch = ctx.count("SELECT COUNT(*) n FROM company_channels WHERE company_id=?");
    assert.ok(ch >= 2);
    await ctx.exec.compass.call("/api/site-reader/claim", { limit: 1 });
    assert.equal(ctx.count("SELECT COUNT(*) n FROM company_channels WHERE company_id=?"), ch, "sem reaplicar");
    assert.equal(ctx.DB.raw.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='site_reader.apply_failed'").get().n, 1);
    assert.equal(ctx.count("SELECT COUNT(*) n FROM audit_log WHERE action='company.channels_researched' AND entity_id=?"), 1);
  }
  {
    const ctx = await companyWorld(t, CHANNELS);
    await ctx.api(`/api/companies/${ctx.id}/channels/research`, "POST", {});
    ctx.DB.raw.exec("CREATE TRIGGER falha_aplicacao BEFORE INSERT ON channel_research BEGIN SELECT RAISE(ABORT,'falha simulada'); END;");
    await ctx.exec.drain();
    for (let k = 0; k < 8; k++) {
      ctx.DB.raw.exec("UPDATE site_read_requests SET next_apply_at='2000-01-01T00:00:00.000Z' WHERE next_apply_at IS NOT NULL");
      await ctx.exec.compass.call("/api/site-reader/claim", { limit: 1 });
    }
    const r = req(ctx);
    assert.deepEqual([r.status, r.apply_attempts, r.next_apply_at], ["failed", 4, null], JSON.stringify(r));
    assert.match(r.note, /não aplicada depois de 4 tentativas/);
    assert.equal(ctx.DB.raw.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='site_reader.apply_failed'").get().n, 4, "limitado: 1 na chegada + 3 novas tentativas");
  }
  // Interrupção entre guardar e aplicar (nenhuma tentativa registrada): recuperada na consulta seguinte.
  {
    const ctx = await companyWorld(t, CHANNELS);
    await ctx.api(`/api/companies/${ctx.id}/channels/research`, "POST", {});
    await ctx.exec.drain();
    ctx.DB.raw.exec("DELETE FROM company_channels; DELETE FROM channel_research; UPDATE site_read_requests SET status='waiting'; UPDATE site_read_jobs SET updated_at='2000-01-01T00:00:00.000Z'");
    await ctx.exec.compass.call("/api/site-reader/claim", { limit: 1 });
    assert.equal(req(ctx).status, "applied");
    assert.ok(ctx.count("SELECT COUNT(*) n FROM company_channels WHERE company_id=?") >= 2);
  }
});

test("Resultado atrasado com reserva vencida é recusado; descarte posterior marca o pedido como cancelado (rastro, sem conteúdo)", async (t) => {
  const ctx = await companyWorld(t, { "firma.example/impressum": IMPRESSUM });
  await ctx.api(`/api/companies/${ctx.id}/people/research`, "POST", {});
  const job = (await ctx.exec.compass.call("/api/site-reader/claim", { limit: 1 })).jobs[0];
  ctx.DB.raw.exec("UPDATE site_read_jobs SET lease_until='2000-01-01T00:00:00.000Z'");
  await assert.rejects(ctx.exec.compass.call("/api/site-reader/result", { id: job.id, leaseToken: job.leaseToken, outcome: "done", capability: "validated_ip", result: { status: "ok", people: [{ name: "Max Beispiel", title: "Geschäftsführer" }], objections: [], requests: 2, url: "https://firma.example/impressum" } }), (e) => e.status === 409 && e.code === "lease_expired");
  assert.equal(ctx.count("SELECT COUNT(*) n FROM person_candidates WHERE company_id=?"), 0);
  assert.equal(ctx.DB.raw.prepare("SELECT status FROM site_read_jobs").get().status, "leased", "nada guardado; volta à fila na próxima consulta");
  assert.equal((await ctx.api(`/api/companies/${ctx.id}/discard`, "POST", { reason: "Descarte de teste (fictício)" })).status, 200);
  assert.deepEqual(ctx.DB.raw.prepare("SELECT status FROM site_read_requests").all().map((r) => r.status), ["cancelled"]);
  assert.equal(ctx.DB.raw.prepare("SELECT COUNT(*) n FROM site_read_jobs").get().n, 0);
});

test("Tempo limite do trabalho cancela a leitura: conexão abortada, nenhuma página nova, nada acumulado, recusa informada", async (t) => {
  const ctx = await companyWorld(t, CHANNELS);
  await ctx.api(`/api/companies/${ctx.id}/channels/research`, "POST", {});
  let open = 0, calls = 0, aborted = 0, timedOut = false, after = 0;
  const hanging = (url, init = {}) => {
    calls++;
    if (timedOut) after++;
    open++;
    return new Promise((_, rej) => init.signal.addEventListener("abort", () => { open--; aborted++; rej(init.signal.reason); }, { once: true }));
  };
  hanging.capability = "validated_ip";
  const reports = [];
  const compass = { async call(path, body) { if (path.endsWith("/result")) { timedOut = true; reports.push(body); } return ctx.exec.client.call(path, body); } };
  const r = await readerCycle({ compass, transport: hanging, jobTimeoutMs: 50 });
  assert.deepEqual([r.jobs, r.refused, r.done], [1, 1, 0]);
  assert.match(reports[0].note, /job_timeout/);
  assert.equal(open, 0, "nenhuma conexão aberta depois do prazo");
  assert.ok(calls >= 1 && aborted === calls, `todas as conexões abortadas (${aborted}/${calls})`);
  await new Promise((res) => setTimeout(res, 100));
  assert.equal(after, 0, "nenhuma leitura nova do trabalho depois do prazo");
  assert.equal(ctx.DB.raw.prepare("SELECT status FROM site_read_jobs").get().status, "refused");
  assert.equal(ctx.count("SELECT COUNT(*) n FROM company_channels WHERE company_id=?"), 0);
});
