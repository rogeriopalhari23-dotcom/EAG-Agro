// Cobertura das Rodadas pelos estabelecimentos consolidados e decisões — testes SIMULADOS (empresas fictícias,
// domínios .invalid, Receita simulada; nada sai para a rede). Cobre: duplicata entre fontes, unidades da mesma
// empresa, domínio compartilhado sem fusão, candidata sem site, site privado, validação pendente/inconclusiva,
// descarte, fora da área, outro papel, conflito, atividade sem fonte, segmentos diferentes, candidatas ainda não
// consolidadas e a separação entre cobertura, compra comprovada e contato.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setup } from "./helpers/db.mjs";
import { roundCoverage, classifyForCoverage, companySite } from "../src/rodada/coverage.js";
import * as wd from "../src/web-discovery.js";
import { executeRound } from "../src/rounds.js";

const src = (id, ref, mode = "automatic", extra = {}) => ({ id, mode, ref, url: ref, ...extra });
const act = (url) => ({ kind: "activity_code", strength: "directory", url, quote: "fábrica de ração (fictício)" });
// Estabelecimento consolidado mínimo (formato de round_establishments: state.input + result).
function est(key, { segment = "feed_mill", root = null, site = "https://fabrica.invalid", evidence = [act("https://mapa.invalid/1")], sources = [src("osm-overpass", `https://osm.invalid/${key}`)], status = "discovery", reasons = [], provisional = false, lookup = "fetched" } = {}) {
  return {
    est_key: key,
    state: { input: { key, root, hints: { segment, website: site }, evidence, sources } },
    result: { key, segment, status, reasons, provisional, lookup: { status: lookup } },
  };
}
const cov = (establishments, extra = {}) => roundCoverage({ segments: ["feed_mill", "ethanol"], candidates: [], establishments, min: 5, lastRunAt: "2026-10-23T10:00:00.000Z", ...extra });

test("conta identidades consolidadas uma vez; unidades da mesma empresa contam uma empresa; domínio compartilhado não funde", () => {
  const a = est("BR:11111111000101", { root: "11111111", sources: [src("osm-overpass", "https://osm.invalid/a"), src("mapa-sipeagro", "https://mapa.invalid/a", "import")] });
  const a2 = est("BR:11111111000282", { root: "11111111" }); // outra unidade, mesma raiz
  const b = est("BR:22222222000101", { root: "22222222", site: "https://grupo-compartilhado.invalid" });
  const c = est("BR:33333333000101", { root: "33333333", site: "https://grupo-compartilhado.invalid" }); // mesmo domínio, outra raiz
  const r = cov([a, a2, b, c]).feed_mill;
  assert.equal(r.pertinentUnits, 4);
  assert.equal(r.pertinentCompanies, 3, "a raiz junta as unidades; o domínio igual não junta empresas");
  assert.equal(r.covered, false);
});

test("motivos de não contar: sem site, site privado, validação pendente/inconclusiva, descarte, fora da área, outro papel, conflito, atividade sem fonte", () => {
  const list = [
    est("k1", { site: null }),
    est("k2", { site: "http://192.168.0.10/" }),
    est("k3", { provisional: true, lookup: "not_applicable" }),
    est("k4", { lookup: "deferred" }),
    est("k5", { lookup: "not_found" }),
    est("k6"),
    est("k7", { status: "outside" }),
    est("k8", { status: "separated" }),
    est("k9", { status: "exception", reasons: ["restrição conflita com a variedade"] }),
    est("k10", { evidence: [{ kind: "activity_code", strength: "directory", quote: "sem endereço de origem" }] }),
  ];
  const r = cov(list, { decisions: new Map([["k6", "reject"]]) }).feed_mill;
  assert.deepEqual(r.counts, { rejected: 1, outside: 1, other_role: 1, conflict: 1, pending_validation: 2, validation_inconclusive: 1, no_activity_source: 1, no_site: 2 });
  assert.equal(r.pertinentCompanies, 0);
  assert.ok(r.nextSteps.some((s) => /reexecutar ou conciliar 2/.test(s)));
  assert.ok(r.nextSteps.some((s) => /sem site/.test(s)));
  assert.equal(companySite({ hints: { website: "http://exemplo.invalid" } }), "https://exemplo.invalid/", "site http é conferido por https");
  assert.equal(companySite({ hints: { website: "https://localhost/" } }), null);
  assert.equal(companySite({ sources: [{ mode: "assisted", url: "https://www.openstreetmap.org/node/1" }] }), null, "página do mapa não é site da empresa");
  assert.equal(companySite({ sources: [{ mode: "assisted", url: "https://www.europages.de/x" }] }), null, "diretório não é site da empresa");
  assert.equal(companySite({ sources: [{ mode: "assisted", url: "https://alfa.invalid/sobre" }] }), "https://alfa.invalid/");
  assert.equal(classifyForCoverage({ result: { status: "qualified_use", lookup: { status: "cached" } }, input: { hints: { website: "https://x.invalid" }, evidence: [act("https://y.invalid")] } }), "pertinent");
});

test("segmentos não se cobrem: seis fábricas de ração pertinentes não cobrem etanol; compra comprovada fica à parte da cobertura", () => {
  const feed = Array.from({ length: 6 }, (_, i) => est(`f${i}`, { root: `r${i}`, status: i === 0 ? "qualified_purchase" : "discovery" }));
  const r = cov(feed);
  assert.equal(r.feed_mill.covered, true);
  assert.equal(r.feed_mill.purchaseProof, 1, "uma com compra comprovada, contada à parte");
  assert.equal(r.ethanol.pertinentCompanies, 0);
  assert.equal(r.ethanol.covered, false);
  assert.match(r.feed_mill.contact, /não é avaliada/);
});

test("candidatas ainda não consolidadas não inflam a cobertura e pedem a execução, que é gratuita", () => {
  const candidates = [{ created_at: "2026-10-23T11:00:00.000Z", payload: { hints: { segment: "feed_mill" }, sources: [src("osm-overpass", "https://osm.invalid/nova")] } }];
  const r = cov([], { candidates }).feed_mill;
  assert.deepEqual([r.awaitingRun, r.pertinentCompanies], [1, 0]);
  const g = wd.segmentGap({ label: "fábricas de ração", sources: [{ attempted: true }], awaitingRun: r.awaitingRun, pertinent: r.pertinentCompanies });
  assert.equal(g.code, "execution_first");
  // Depois de executar, as incompletas não bloqueiam: a lacuna fica liberada com o motivo.
  const after = wd.segmentGap({ label: "fábricas de ração", sources: [{ attempted: true }], awaitingRun: 0, pertinent: 0 });
  assert.equal(after.allowed, true);
});

test("rodada real em banco isolado: cobertura pela execução consolidada e pelas decisões; descarte reduz; segmento sem regra fica com lacuna", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  const { api, env } = ctx;
  const admin = { tenant_id: "eag-internal", id: "system-admin", role: "admin" };
  const cfg = JSON.parse(readFileSync(new URL("../docs/implementation/rodadas/exemplos/soja-rio-verde-150km.json", import.meta.url), "utf8"));
  const config = { ...cfg, id: "cobertura-teste", sources: cfg.sources.filter((x) => x.id === "br-cnpj-ws").map((x) => ({ ...x, rateLimitPerMinute: 600 })) };
  const rid = (await api("/api/rounds", "POST", { name: "Rodada de cobertura (fictícia)", config })).data.id;
  const seg = Object.keys(config.commodity.segments)[0];
  // 7 candidatas pela pesquisa assistida (página própria .invalid): 6 empresas, uma delas repetida em duas fontes.
  const cnpjs = ["11222333000181", "11444777000161", "19131243000197", "33000167000101", "60701190000104", "61198164000160"];
  for (const [i, c] of cnpjs.entries())
    await api(`/api/rounds/${rid}/candidates`, "POST", { intake: "assisted", candidate: { name: `Empresa ${i} (fictícia)`, registrationId: c, municipality: "Rio Verde", region: "GO", segment: seg, sourceUrl: `https://empresa-${i}.invalid/sobre`, evidence: { kind: "operation", strength: "own_source", quote: "Esmagadora em operação (fictício)" } } });
  await api(`/api/rounds/${rid}/candidates`, "POST", { intake: "assisted", candidate: { name: "Empresa 0 (fictícia)", registrationId: cnpjs[0], municipality: "Rio Verde", region: "GO", segment: seg, sourceUrl: "https://empresa-0.invalid/contato", evidence: { kind: "operation", strength: "own_source", quote: "Outra página (fictício)" } } });
  let st = await wd.roundWebStatus(env, admin, rid);
  assert.equal(st.segments.find((g) => g.key === seg).code, "execution_first", "nada consolidado ainda");
  const pf = (await api(`/api/rounds/${rid}`)).data;
  await api(`/api/rounds/${rid}/preflight-ack`, "POST", { revision: pf.revision });
  const fake = async (u) => {
    const m = /cnpj\/(\d{14})/.exec(String(u));
    return m ? Response.json({ razao_social: `EMPRESA ${m[1]} (fictícia)`, estabelecimento: { situacao_cadastral: "Ativa", cidade: { nome: "Rio Verde" }, estado: { sigla: "GO" } } }) : new Response("{}", { status: 404 });
  };
  await executeRound(new Request("https://x/", { method: "POST", body: "{}", headers: { "content-type": "application/json" } }), env, admin, "rid", rid, { fetch: fake });
  st = await wd.roundWebStatus(env, admin, rid);
  const g = st.segments.find((x) => x.key === seg);
  assert.equal(g.coverage.pertinentCompanies, 6, `uma identidade por empresa, mesmo em duas fontes: ${JSON.stringify(g.coverage)}`);
  assert.equal(g.code, "no_gap");
  const rows = (await api(`/api/rounds/${rid}`)).data.results;
  const one = rows.find((x) => x.registrationId === cnpjs[1]);
  await api(`/api/rounds/${rid}/decisions`, "POST", { decisions: [{ key: one.key, decision: "reject", note: "Não atua no segmento (fictício)" }] });
  st = await wd.roundWebStatus(env, admin, rid);
  const g2 = st.segments.find((x) => x.key === seg);
  assert.equal(g2.coverage.pertinentCompanies, 5);
  assert.equal(g2.coverage.counts.rejected, 1);
  const others = st.segments.filter((x) => x.key !== seg);
  for (const o of others) assert.equal(o.coverage.pertinentCompanies, 0, "o outro segmento não é coberto pelas candidatas deste");
});
