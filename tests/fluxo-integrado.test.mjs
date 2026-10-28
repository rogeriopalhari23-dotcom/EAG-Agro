// Verificação integrada do fluxo (2026-10-28): seleção → descoberta → identificação cadastral → papéis → canais → pessoas
// → compliance → preparação de contato, com lote fictício misto. Mundo SIMULADO (tests/helpers/simulated-world.mjs);
// "com transporte" = transporte SIMULADO da demonstração (só sites fictícios), nunca prova do ambiente publicado;
// "sem transporte" = comportamento previsto no Worker (leitura de sites indisponível). Nada sai para a rede.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setup } from "./helpers/db.mjs";
import { simulatedWorld, nearestMunicipality } from "./helpers/simulated-world.mjs";
import { simulatedSiteTransport } from "./helpers/site-transport.mjs";
import { sources, keepCountries, tradeParams, driver } from "./helpers/trade.mjs";
import { legacyJob } from "./helpers/legacy-job.mjs";
import { internalCaller } from "../src/worker.js";
import { runJob } from "../src/prospect/engine.js";
import { recordObjections } from "../src/objections.js";
import { detectObjections } from "../src/contact-objection.js";

const OBJECTION = "Der Anbieter und alle auf dieser Website genannten Personen widersprechen hiermit jeder kommerziellen Verwendung und Weitergabe ihrer Daten.";
const admin = { tenant_id: "eag-internal", id: "system-admin", role: "admin" };

async function world(t, { transport = true, sanctioned = null, receita429 = new Set() } = {}) {
  const ctx = setup();
  const w = simulatedWorld({ cityAt: nearestMunicipality(ctx.DB), receita429 });
  const reqs = [];
  const net = async (input, init) => {
    const u = new URL(String(input));
    reqs.push(`${u.host}${u.pathname}`);
    return (await w.fetch(input, init)) ?? Promise.reject(new Error(`rede bloqueada no teste: ${u}`));
  };
  const real = globalThis.fetch;
  globalThis.fetch = net;
  t.after(() => ((globalThis.fetch = real), ctx.close()));
  if (transport) ctx.env.WEB_SITE_FETCH = simulatedSiteTransport(net);
  for (const sid of ["source-ofac-sdn", "source-cgu-ceis", "source-cgu-cnep"]) {
    const v = await ctx.api(`/api/sanctions/sources/${sid}/versions`, "POST", { contentHash: createHash("sha256").update(sid).digest("hex"), recordCount: 1, downloadedAt: new Date().toISOString() });
    await ctx.api(`/api/sanctions/versions/${v.data.id}/entries`, "POST", { entries: [{ primaryName: sid === "source-ofac-sdn" && sanctioned ? sanctioned : "Nome Sem Relação (fictício)" }] });
    await ctx.api(`/api/sanctions/versions/${v.data.id}/finish`, "POST", {});
  }
  assert.equal((await ctx.api("/api/prospect/policy", "POST", { confirm: true, reference: "Decisão de teste (fictícia)" })).status, 201);
  let clock = Date.now();
  const drive = async (id) => {
    let j;
    for (let k = 0; k < 60; k++) {
      clock += 120_000;
      ctx.DB.raw.prepare("UPDATE round_source_calls SET called_at=strftime('%Y-%m-%dT%H:%M:%fZ', datetime(called_at,'-2 minutes'))").run();
      await runJob(ctx.env, id, { call: internalCaller(ctx.env, "rid-fluxo"), fetch: net, now: () => new Date(clock).toISOString() });
      j = (await ctx.api(`/api/prospect/jobs/${id}`)).data;
      if (["done", "failed", "needs_decision", "paused", "cancelled"].includes(j.status)) break;
    }
    return j;
  };
  const job = async (body) => drive((await ctx.api("/api/prospect/jobs", "POST", body)).data.id);
  return { ...ctx, w, reqs, net, drive, job };
}
const cafe = { market: "national", productId: "product-05", location: { region: "MG", municipality: "Guaxupé" }, radius: { value: 150, unit: "km" } };
const events = (j, step) => j.events.filter((e) => e.step === step);
const count = (DB, sql, ...a) => DB.raw.prepare(sql).get(...a).n;

test("Nacional, lote misto: incompletas não param as demais; 429 retoma; já identificada sem duplicar; restrição bloqueia; reexecução e outra commodity reaproveitam", async (t) => {
  const receita429 = new Set();
  const ctx = await world(t, { sanctioned: "TORREFADORA VALE DO SUL LTDA (FICTÍCIA)", receita429 });
  const { api, DB, w, reqs } = ctx;
  // Empresa já identificada antes da rodada (mesmo CNPJ publicado no site) e Receita indisponível uma vez para outra.
  const known = w.cnpjFrom("cafe-moinho-alto.previa.invalid");
  await api("/api/companies", "POST", { legalName: "CAFE MOINHO ALTO LTDA (FICTÍCIA)", countryCode: "BR", registrationId: known, registrationIdType: "CNPJ", sourceLabel: "cadastro anterior (fictício)" });
  receita429.add(w.cnpjFrom("torrefacao-serra-verde.previa.invalid"));

  const j = await ctx.job(cafe);
  assert.equal(j.status, "done", JSON.stringify(j.events.slice(-3)));
  assert.equal(j.decision ?? null, null, "nenhuma decisão pedida");
  const s = j.summary;
  assert.equal(s.registered, 3, "as três com CNPJ seguem, apesar das incompletas e do 429");
  assert.equal(s.exceptions, 3, "sem CNPJ, site fora do ar e sem site: fila de exceções com motivo");
  assert.ok(s.queue.every((q) => q.reasons.length), JSON.stringify(s.queue));
  assert.equal(s.partial, true);
  assert.ok(events(j, "lookup").some((e) => /adiadas [1-9]/.test(e.message)) && events(j, "lookup").at(-1).outcome === "ok", "429 adiado e retomado");
  assert.equal(count(DB, "SELECT COUNT(*) n FROM companies WHERE registration_id=?", known), 1, "já identificada não duplicada");
  assert.equal(s.technical ?? null, null, "com transporte, nenhuma pendência técnica de leitura");
  // Compliance: a candidata com nome na lista tem correspondência registrada; as demais seguem.
  const vale = s.ranked.find((x) => /Vale do Sul/.test(x.name));
  assert.notEqual(vale.screening, "sem ocorrência", JSON.stringify(vale));
  // Preparação de contato: oposição da empresa (registrada depois) bloqueia a ficha dela, e só dela.
  const serra = s.ranked.find((x) => /Serra Verde/.test(x.name)).companyId;
  const moinho = s.ranked.find((x) => /Moinho Alto/.test(x.name)).companyId;
  await recordObjections(ctx.env, admin, "rid", DB.raw.prepare("SELECT * FROM companies WHERE id=?").get(serra), detectObjections(OBJECTION, { url: "https://torrefacao-serra-verde.previa.invalid/impressum", lang: "de" }), { okUrls: [], at: new Date().toISOString(), citedNames: [] });
  const camp = (await api("/api/campaigns", "POST", { productId: "product-05", market: "national", name: "Integrado (fictícia)", originCity: "Guaxupé", originUf: "MG", icp: { userSectors: ["torrefação"], sizeTarget: "medium", region: "MG", decisionRole: "Compras", influencerRole: "Qualidade" } })).data.id;
  const ficha = (co) => api("/api/fichas", "POST", { companyId: co, campaignId: camp, purpose: "identify_buyer", recipients: [DB.raw.prepare("SELECT id FROM contacts WHERE company_id=? LIMIT 1").get(co)?.id ?? "x"] });
  assert.equal((await ficha(serra)).data.error?.code, "contact_objection");
  assert.notEqual((await ficha(moinho)).data.error?.code, "contact_objection", "restrição não se estende a outra empresa");

  // Reexecução da mesma área e commodity: nada duplicado; Receita reaproveitada; canais dentro do prazo não relidos.
  const companies = count(DB, "SELECT COUNT(*) n FROM companies");
  const channelWrites = count(DB, "SELECT COUNT(*) n FROM audit_log WHERE action='company.channels_researched'");
  const from = reqs.length;
  const j2 = await ctx.job(cafe);
  assert.equal(j2.status, "done");
  assert.equal(count(DB, "SELECT COUNT(*) n FROM companies"), companies);
  assert.equal(reqs.slice(from).filter((r) => r.startsWith("publica.cnpj.ws")).length, 0, "consulta cadastral reaproveitada da rodada anterior");
  assert.ok(events(j2, "lookup").some((e) => /reaproveitadas 3/.test(e.message)), JSON.stringify(events(j2, "lookup")));
  assert.equal(count(DB, "SELECT COUNT(*) n FROM audit_log WHERE action='company.channels_researched'"), channelWrites, "canais não relidos dentro do prazo");

  // Outra commodity na mesma área (soja, depois milho): as fábricas de ração cadastradas para soja ganham a relação de
  // milho sem duplicar, e a Receita não é consultada de novo.
  const js = await ctx.job({ ...cafe, productId: "product-01" });
  assert.equal(js.status, "done");
  const before = count(DB, "SELECT COUNT(*) n FROM companies");
  const from2 = reqs.length;
  const jm = await ctx.job({ ...cafe, productId: "product-03" });
  assert.equal(jm.status, "done");
  assert.equal(count(DB, "SELECT COUNT(*) n FROM companies"), before, "sem empresa duplicada entre commodities");
  assert.ok(events(jm, "register").some((e) => /[1-9] já cadastrada\(s\) com a relação deste produto acrescentada/.test(e.message)), JSON.stringify(events(jm, "register")));
  assert.equal(reqs.slice(from2).filter((r) => r.startsWith("publica.cnpj.ws")).length, 0);
});

test("Nacional sem transporte (comportamento previsto no Worker): pendência técnica explícita, nenhum site lido, nenhuma decisão pedida, sem repetição", async (t) => {
  const ctx = await world(t, { transport: false });
  const j = await ctx.job(cafe);
  assert.equal(j.status, "done");
  assert.equal(j.decision ?? null, null, "pendência técnica não vira pedido de aprovação");
  assert.deepEqual(ctx.reqs.filter((r) => r.includes(".previa.invalid")), [], "nenhum site corporativo requisitado");
  const s = j.summary;
  assert.equal(s.partial, true);
  assert.equal(s.coverage["company-site"].status, "unavailable");
  assert.match(s.coverage["company-site"].note, /pendência técnica, não ausência/);
  assert.ok(s.technical?.parts?.some((p) => /site\(s\) de candidata sem CNPJ conciliado/.test(p)), JSON.stringify(s.technical));
  assert.match(s.nextAction, /não depende de aprovação/);
  assert.match(s.technical.note, /Não se resolve por aprovação/);
  assert.equal(events(j, "conciliate").length, 1, "uma pendência registrada, sem rodadas repetidas");
});

test("Internacional (Alemanha, café): com transporte lê papéis, canais e pessoas; sem transporte registra a pendência uma vez, sem rodadas repetidas", async (t) => {
  for (const transport of [true, false]) {
    const ctx = await world(t, { transport });
    keepCountries(ctx.DB, ["DEU", "CHN"]);
    await tradeParams(ctx.api, { period_default_months: 12 });
    const d = driver(ctx.env, sources(), { at: "2026-10-10T12:00:00.000Z" });
    await d.start();
    await d.drain();
    const j = await ctx.drive((await legacyJob(ctx.env, { market: "international", productId: "product-05", location: { iso3: "DEU" }, hs6: "090111" })).id);
    assert.equal(j.status, "done", JSON.stringify(j.events.slice(-3)));
    assert.ok(j.summary.registered >= 1, "cadastro segue (não depende da leitura de site)");
    assert.ok(events(j, "discover").some((e) => e.outcome === "pending"), "fonte indisponível (diretório) pendente, as demais seguem");
    const sites = ctx.reqs.filter((r) => r.includes(".previa.invalid"));
    if (transport) {
      assert.ok(sites.length > 0);
      assert.equal(j.summary.technical ?? null, null);
    } else {
      assert.deepEqual(sites, []);
      assert.ok(j.summary.technical?.parts?.length, JSON.stringify(j.summary.technical));
      assert.equal(j.summary.partial, true);
      assert.match(j.summary.nextAction, /não depende de aprovação/);
      assert.equal(events(j, "accept").filter((e) => /Papel comercial lido/.test(e.message)).length, 1);
      assert.ok(j.events.length < 40, `sem rodadas repetidas (${j.events.length} eventos)`);
    }
  }
});
