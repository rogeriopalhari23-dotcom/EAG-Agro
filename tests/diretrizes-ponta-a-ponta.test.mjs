// Fluxo completo com fontes SIMULADAS (tests/helpers/simulated-world.mjs): a prospecção vinculada a uma oferta encontra
// candidatas no mapa, concilia pelo site e pela Receita, cadastra ou reaproveita a empresa, guarda a unidade e avalia
// contra a versão escolhida — sem nenhuma avaliação gravada à mão. Preparado só o que é ENTRADA: a oferta da EAG (com
// exclusão nominal) e uma empresa já cadastrada com atividade compatível. Nenhuma rede, contato ou envio.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setup } from "./helpers/db.mjs";
import { simulatedSiteTransport } from "./helpers/site-transport.mjs";
import { simulatedWorld, nearestMunicipality } from "./helpers/simulated-world.mjs";
import { internalCaller } from "../src/worker.js";
import { runJob } from "../src/prospect/engine.js";

const kind = (call) => (call.startsWith("overpass") ? "mapa" : call.includes("cnpj.ws") ? "receita" : call.includes(".previa.invalid") ? "site" : "outro");

test("ponta a ponta: oferta → mapa → site → Receita → cadastro → unidade → avaliação na versão; reexecução reaproveita sem duplicar", async (t) => {
  const ctx = setup();
  const { api, DB, env } = ctx;
  const w = simulatedWorld({ cityAt: nearestMunicipality(DB) });
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => (await w.fetch(url, init)) ?? Promise.reject(new Error(`rede bloqueada no teste: ${url}`));
  t.after(() => ((globalThis.fetch = real), ctx.close()));
  env.WEB_SITE_FETCH = simulatedSiteTransport();
  for (const sid of ["source-ofac-sdn", "source-cgu-ceis", "source-cgu-cnep"]) {
    const v = await api(`/api/sanctions/sources/${sid}/versions`, "POST", { contentHash: createHash("sha256").update(sid).digest("hex"), recordCount: 1, downloadedAt: new Date().toISOString() });
    await api(`/api/sanctions/versions/${v.data.id}/entries`, "POST", { entries: [{ primaryName: "Nome Sem Relação (fictício)" }] });
    await api(`/api/sanctions/versions/${v.data.id}/finish`, "POST", {});
  }
  await api("/api/prospect/policy", "POST", { confirm: true, reference: "Decisão de teste (fictícia)" });
  const deps = { call: internalCaller(env, "rid-teste"), fetch: globalThis.fetch };
  let clock = Date.now();
  const drive = async (id) => {
    for (let k = 0; k < 40; k++) {
      clock += 120_000;
      DB.raw.prepare("UPDATE round_source_calls SET called_at=strftime('%Y-%m-%dT%H:%M:%fZ', datetime(called_at,'-2 minutes'))").run();
      await runJob(env, id, { ...deps, now: () => new Date(clock).toISOString() });
      const j = (await api(`/api/prospect/jobs/${id}`)).data;
      if (["done", "failed", "needs_decision", "paused", "cancelled"].includes(j.status)) return j;
    }
    return (await api(`/api/prospect/jobs/${id}`)).data;
  };

  // ENTRADA 1: empresa já cadastrada (outra pesquisa), com unidade perto de Indiara/GO e atividade de ração (CNAE).
  const indiara = DB.raw.prepare("SELECT ibge_code,lat,lon FROM municipalities WHERE uf='GO' AND name='Indiara'").get();
  const old = (await api("/api/companies", "POST", { legalName: "Granja Reunida Cerrado Ltda (fictícia)", countryCode: "BR", sourceLabel: "Cadastro anterior (fictício)" })).data.id;
  DB.raw.prepare("INSERT INTO company_units(id,tenant_id,company_id,cnpj,unit_role,municipality_ibge,municipality_name,uf,lat,lon,geo_precision,primary_cnae,source_label,consulted_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(crypto.randomUUID(), "eag-internal", old, "11222333000181", "unknown", indiara.ibge_code, "Indiara", "GO", indiara.lat, indiara.lon, "municipality_centroid", "1066000", "Cadastro anterior (fictício)", "2026-11-01");
  // ENTRADA 2: oferta da EAG validada, com destino GO e um comprador excluído nominalmente.
  const o = (await api("/api/offers", "POST", { code: "EAG-MILHO-GO", productId: "product-03", market: "domestic", authorizedRegions: [{ kind: "uf", code: "GO" }], minLot: { value: 15500, unit: "sc60", raw: "15.500 sacas de 60 kg (930 toneladas)" }, payment: { status: "pending", raw: "Sobre rodas" }, credit: "not_allowed", logistics: { status: "pending", raw: "Sobre rodas" }, documents: ["nota fiscal (fictício)"], excludedBuyers: ["RAÇÕES PLANALTO NORTE LTDA (FICTÍCIA)"], validUntil: "2099-12-31" })).data;
  assert.equal((await api(`/api/offers/${o.id}/validate`, "POST", { confirm: true, responsibleName: "Responsável (fictício)", basis: "condições do fornecedor (fictício)" })).status, 200);

  const job = (await api("/api/prospect/jobs", "POST", { market: "national", productId: "product-03", location: { region: "GO", municipality: "Indiara" }, radius: { value: 100, unit: "km" }, offerId: o.id })).data;
  const calls0 = w.calls.length;
  const j = await drive(job.id);
  assert.equal(j.status, "done", JSON.stringify(j.events.slice(-3)));
  // Perfil de comprador da diretriz (12 Milho MI) escolheu os segmentos da rodada antes das consultas.
  const round = (await api(`/api/rounds/${j.roundId}`)).data;
  assert.deepEqual(Object.keys(round.config.commodity.segments), ["feed_mill", "cooperative_feed", "poultry_swine_integration", "feedlot", "ethanol"]);
  assert.equal(round.config.offer.id, o.id);
  assert.ok(j.events.some((e) => e.step === "plan" && /perfil de comprador da diretriz milho-mi/.test(e.message)));
  assert.ok(j.events.some((e) => e.step === "plan" && /Sem regra de descoberta.*(cooperativa|confinamento)/.test(e.message)), "segmento sem regra fica como limitação");

  // Resultado produzido pelo próprio fluxo.
  const byName = (re) => j.fit.items.find((x) => re.test(x.name));
  const pertinent = byName(/CAMPO FIRME/i), excluded = byName(/PLANALTO NORTE/i), reused = byName(/Granja Reunida/i);
  assert.ok(pertinent && excluded && reused, JSON.stringify(j.fit.items.map((x) => x.name)));
  // Pertinente: fábrica de ração no mapa (atividade = indício), unidade em GO com papel a confirmar, sem incompatibilidade.
  assert.equal(pertinent.outcome, "investigating");
  assert.equal(pertinent.priority, "B");
  assert.equal(pertinent.filters.product, "not_confirmed", "atividade compatível não comprova compra");
  assert.match(pertinent.filtersDetail.geography.reason, /\/GO \(em região autorizada\); papel de unidade de recebimento a confirmar/);
  assert.equal(pertinent.unit.role, "unknown", "unidade preservada como estabelecimento, sem virar recebimento");
  assert.ok(pertinent.roles.list.some((x) => x.role === "consumer_processor"), "papel consumidor/processador com fundamento");
  assert.match(pertinent.nextStep, /^Confirmar /);
  // Incompatível: exclusão nominal da oferta; a empresa continua no cadastro.
  assert.equal(excluded.outcome, "incompatible");
  assert.equal(excluded.priority, "C");
  assert.match(excluded.nextStep, /exclusão nominal/);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM companies WHERE id=?").get(excluded.companyId).n, 1);
  // Informação insuficiente: reaproveitada só pela atividade registrada; sem evidência de produto, fica pendente (não descartada).
  assert.equal(reused.outcome, "investigating");
  assert.equal(reused.priority, "C");
  assert.match(reused.priorityReason, /evidência insuficiente/);
  assert.equal(reused.filters.product, "not_confirmed");
  // Cobertura por papel do perfil (consumidor/processador); nenhum papel de comércio pedido nesta aba.
  assert.deepEqual(j.fit.coverage.map((x) => x.role), ["consumer_processor"]);
  assert.ok(j.fit.coverage[0].companies >= 2);
  // Nada liberado: sem ficha, envio, campanha ativa.
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM fichas").get().n, 0);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM send_outbox").get().n, 0);

  // Esforço da primeira execução, por tipo.
  const first = w.calls.slice(calls0).map(kind);
  const count = (list, k) => list.filter((x) => x === k).length;
  const assessments1 = DB.raw.prepare("SELECT COUNT(*) n FROM offer_assessments").get().n;
  assert.equal(assessments1, j.fit.items.length, "uma avaliação por empresa na primeira execução");
  assert.ok(count(first, "mapa") >= 1 && count(first, "receita") >= 1 && count(first, "site") >= 1);

  // REEXECUÇÃO: nova prospecção igual (mesma oferta e área). Empresas reaproveitadas, nenhum cadastro duplicado, nenhuma
  // avaliação nova (conteúdo igual), e a tela da nova prospecção mostra as mesmas empresas.
  const companies1 = DB.raw.prepare("SELECT COUNT(*) n FROM companies").get().n;
  const units1 = DB.raw.prepare("SELECT COUNT(*) n FROM company_units").get().n;
  const calls1 = w.calls.length;
  const job2 = (await api("/api/prospect/jobs", "POST", { market: "national", productId: "product-03", location: { region: "GO", municipality: "Indiara" }, radius: { value: 100, unit: "km" }, offerId: o.id })).data;
  assert.notEqual(job2.id, job.id);
  const j2 = await drive(job2.id);
  assert.equal(j2.status, "done");
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM companies").get().n, companies1, "nenhuma empresa duplicada");
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM company_units").get().n, units1, "nenhuma unidade duplicada");
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM offer_assessments").get().n, assessments1, "avaliação igual não é regravada");
  assert.equal(j2.summary.offerFit.written, 0);
  assert.deepEqual(j2.fit.items.map((x) => x.companyId).sort(), j.fit.items.map((x) => x.companyId).sort(), "a tela da reexecução mostra as empresas avaliadas");
  const second = w.calls.slice(calls1).map(kind);
  // Registro do esforço (impresso para a evidência): coleta externa por tipo nas duas execuções e gravações de avaliação.
  console.log(JSON.stringify({ primeira: { mapa: count(first, "mapa"), site: count(first, "site"), receita: count(first, "receita") }, reexecucao: { mapa: count(second, "mapa"), site: count(second, "site"), receita: count(second, "receita") }, avaliacoes: { primeira: assessments1, reexecucao: 0 } }));
});

test("rodada direta: referência da oferta conferida (produto, versão e destino) e guardada como versão exata", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  const { api } = ctx;
  const o = (await api("/api/offers", "POST", { code: "EAG-MILHO-GO", productId: "product-03", market: "domestic", authorizedRegions: [{ kind: "uf", code: "GO" }], validUntil: "2099-12-31" })).data;
  await api(`/api/offers/${o.id}/validate`, "POST", { confirm: true, responsibleName: "Responsável (fictício)", basis: "teste (fictício)" });
  const config = (origin, offer) => ({ id: "rodada-teste", commodity: { code: "corn", productId: "product-03", segments: { feed_mill: { label: "fábrica de ração" } } }, buyer: { roles: ["final_consumer"] }, origin, radius: { value: 50 }, sources: [], locale: { language: "pt-BR", timezone: "America/Sao_Paulo" }, compliance: { scope: "br_email_automatic" }, ...(offer ? { offer } : {}) });
  const out = await api("/api/rounds", "POST", { name: "Fora do destino (fictícia)", config: config({ country: "BR", municipality: "Ribeirão Preto", region: "SP" }, { id: o.id }) });
  assert.equal(out.data.error.code, "offer_region_not_authorized");
  const wrongVersion = await api("/api/rounds", "POST", { name: "Versão errada", config: config({ country: "BR", municipality: "Indiara", region: "GO" }, { id: o.id, version: 2 }) });
  assert.equal(wrongVersion.data.error.code, "offer_version_mismatch");
  const ok = await api("/api/rounds", "POST", { name: "Rodada com oferta (fictícia)", config: config({ country: "BR", municipality: "Indiara", region: "GO" }, { id: o.id }) });
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  const r = (await api(`/api/rounds/${ok.data.id}`)).data;
  assert.deepEqual(r.config.offer, { id: o.id, code: "EAG-MILHO-GO", version: 1, contentHash: o.content_hash, guidelineKey: "milho-mi" });
  assert.equal(r.config.mode, "offer_linked");
  const mi = await api("/api/rounds", "POST", { name: "Rodada sem oferta (fictícia)", config: config({ country: "BR", municipality: "Indiara", region: "GO" }) });
  const rm = (await api(`/api/rounds/${mi.data.id}`)).data;
  assert.equal(rm.config.mode, "market_intelligence");
  assert.equal(rm.config.guidelineKey, "milho-mi");
});
