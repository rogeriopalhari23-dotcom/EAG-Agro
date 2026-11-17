// Oferta da EAG no fluxo real da prospecção (rotas e motor), com o mundo SIMULADO dos testes de prospecção
// (tests/helpers/simulated-world.mjs): mapa, sites e Receita fictícios; nenhuma rede, contato ou envio.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setup } from "./helpers/db.mjs";
import { simulatedSiteTransport } from "./helpers/site-transport.mjs";
import { simulatedWorld, nearestMunicipality } from "./helpers/simulated-world.mjs";
import { internalCaller } from "../src/worker.js";
import { runJob } from "../src/prospect/engine.js";
import { reassessAfterArrival, jobFit } from "../src/offers.js";

async function world(t) {
  const ctx = setup();
  const w = simulatedWorld({ cityAt: nearestMunicipality(ctx.DB) });
  const real = globalThis.fetch;
  let external = 0;
  globalThis.fetch = async (url, init) => { external++; return (await w.fetch(url, init)) ?? Promise.reject(new Error(`rede bloqueada no teste: ${url}`)); };
  t.after(() => ((globalThis.fetch = real), ctx.close()));
  ctx.env.WEB_SITE_FETCH = simulatedSiteTransport();
  for (const sid of ["source-ofac-sdn", "source-cgu-ceis", "source-cgu-cnep"]) {
    const v = await ctx.api(`/api/sanctions/sources/${sid}/versions`, "POST", { contentHash: createHash("sha256").update(sid).digest("hex"), recordCount: 1, downloadedAt: new Date().toISOString() });
    await ctx.api(`/api/sanctions/versions/${v.data.id}/entries`, "POST", { entries: [{ primaryName: "Nome Sem Relação (fictício)" }] });
    await ctx.api(`/api/sanctions/versions/${v.data.id}/finish`, "POST", {});
  }
  await ctx.api("/api/prospect/policy", "POST", { confirm: true, reference: "Decisão de teste (fictícia)" });
  const deps = { call: internalCaller(ctx.env, "rid-teste"), fetch: globalThis.fetch };
  let clock = Date.now();
  const drive = async (id, max = 40) => {
    for (let k = 0; k < max; k++) {
      clock += 120_000;
      ctx.DB.raw.prepare("UPDATE round_source_calls SET called_at=datetime(called_at,'-2 minutes')").run();
      ctx.DB.raw.prepare("UPDATE round_source_calls SET called_at=strftime('%Y-%m-%dT%H:%M:%fZ', called_at)").run();
      await runJob(ctx.env, id, { ...deps, now: () => new Date(clock).toISOString() });
      const j = (await ctx.api(`/api/prospect/jobs/${id}`)).data;
      if (["done", "failed", "needs_decision", "paused", "cancelled"].includes(j.status) || j.waitingFor === "browser_osm") return j;
    }
    return (await ctx.api(`/api/prospect/jobs/${id}`)).data;
  };
  // Oferta cadastrada e validada pela rota (gestor/Administrador), como na tela.
  const offer = async (body, validate = true) => {
    const o = await ctx.api("/api/offers", "POST", body);
    assert.equal(o.status, 201, JSON.stringify(o.data));
    if (!validate) return o.data;
    const v = await ctx.api(`/api/offers/${o.data.id}/validate`, "POST", { confirm: true, responsibleName: "Responsável comercial (fictício)", basis: "condições do fornecedor (fictício)" });
    assert.equal(v.status, 200, JSON.stringify(v.data));
    return v.data;
  };
  return { ...ctx, drive, offer, externalCalls: () => external };
}
const milho = { market: "national", productId: "product-03", location: { region: "GO", municipality: "Indiara" }, radius: { value: 100, unit: "km" } };
const base = { productId: "product-03", market: "domestic", minLot: { raw: "15.500 sacas de 60 kg (930 toneladas)", value: 15500, unit: "sc60" }, credit: "not_allowed", validUntil: "2099-12-31", documents: ["nota fiscal (fictício)"] };

test("fluxo: oferta escolhida guia a pesquisa antes das consultas, fica na prospecção e na rodada, e avalia cada empresa sem consulta extra", async (t) => {
  const { api, DB, drive, offer, externalCalls } = await world(t);
  const goMt = await offer({ ...base, code: "EAG-MILHO-GO", authorizedRegions: [{ kind: "uf", code: "GO" }, { kind: "uf", code: "MT" }], payment: { status: "pending", raw: "Sobre rodas" }, logistics: { status: "pending", raw: "Sobre rodas" } });
  const spMg = await offer({ ...base, code: "EAG-MILHO-SP", authorizedRegions: [{ kind: "uf", code: "SP" }, { kind: "uf", code: "MG" }], payment: { status: "approved", terms: ["à vista"] } });
  assert.equal(goMt.guideline.key, "milho-mi", "diretriz da franquia pelo produto e mercado");

  // Destino fora da oferta: recusado antes de qualquer consulta externa.
  const before = externalCalls();
  const out = await api("/api/prospect/jobs", "POST", { ...milho, offerId: spMg.id });
  assert.equal(out.data.error.code, "offer_region_not_authorized");
  assert.equal(externalCalls(), before, "nenhuma consulta externa para destino não autorizado");
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM prospect_jobs").get().n, 0);

  // Oferta de GO/MT: a pesquisa roda, guarda a versão e avalia as empresas cadastradas.
  const job = (await api("/api/prospect/jobs", "POST", { ...milho, offerId: goMt.id })).data;
  assert.deepEqual(job.input.offer, { id: goMt.id, code: "EAG-MILHO-GO", version: 1, contentHash: goMt.content_hash, guidelineKey: "milho-mi" });
  assert.equal(job.input.mode, "offer_linked");
  assert.match(job.name, /EAG-MILHO-GO v1/);
  const j = await drive(job.id);
  assert.equal(j.status, "done", JSON.stringify(j.events.slice(-3)));
  const round = (await api(`/api/rounds/${j.roundId}`)).data;
  assert.equal(round.config.offer.id, goMt.id, "a rodada guarda a mesma versão");
  const fit = j.summary.offerFit;
  assert.equal(fit.mode, "offer_linked");
  assert.equal(fit.assessed, j.summary.registered + (j.summary.existing?.count ?? 0));
  assert.equal(fit.written, fit.assessed);
  assert.ok(j.events.some((e) => e.step === "report" && /nenhuma consulta externa/.test(e.message)));
  // Detalhe na tela: estabelecimento em GO, papel de recebimento a confirmar; pagamento "Sobre rodas" pendente.
  const item = j.fit.items[0];
  assert.equal(item.filters.geography, "not_confirmed");
  assert.match(item.filtersDetail.geography.reason, /\/GO \(em região autorizada\); papel de unidade de recebimento a confirmar/);
  assert.match(item.filtersDetail.payment.reason, /Sobre rodas/);
  assert.equal(item.outcome, "investigating", "desconhecido não reprova");
  assert.notEqual(item.priority, "A");
  assert.match(item.nextStep, /^Confirmar /);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM offer_assessments WHERE job_id=? AND offer_id=?").get(job.id, goMt.id).n, fit.assessed);

  // Retomada/reexecução do relatório: mesma versão, nenhuma gravação repetida.
  const n0 = DB.raw.prepare("SELECT COUNT(*) n FROM offer_assessments").get().n;
  const audits0 = DB.raw.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='offer.company_assessed'").get().n;
  const calls0 = externalCalls();
  DB.raw.prepare("UPDATE prospect_jobs SET status='queued',step='report',next_run_at=NULL,finished_at=NULL WHERE id=?").run(job.id);
  const again = await drive(job.id);
  assert.equal(again.summary.offerFit.written, 0);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM offer_assessments").get().n, n0);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='offer.company_assessed'").get().n, audits0);
  assert.equal(externalCalls() - calls0, 0, "relatório refeito sem consulta externa");

  // Unidade de recebimento confirmada por uma pessoa (com fonte) → geografia compatível na reavaliação.
  const companyId = item.companyId;
  const unit = DB.raw.prepare("SELECT id FROM company_units WHERE company_id=?").get(companyId);
  assert.equal((await api(`/api/companies/${companyId}/units/${unit.id}/receiving`, "POST", { source: "visita técnica (fictícia)" })).status, 200);
  const r1 = (await api("/api/offer-assessments", "POST", { jobId: job.id, companyId, facts: { volume: { status: "confirmed", source: "conversa registrada (fictícia)", perOperation: { value: 1000, unit: "t" } } } })).data;
  assert.equal(r1.offer.id, goMt.id);
  assert.equal(r1.filters.geography.state, "compatible");
  assert.equal(r1.filters.volume.state, "compatible", "1.000 t ≥ 15.500 sc (930 t)");

  // Incompatibilidade comprovada (volume abaixo do lote) × desconhecido; a empresa continua no cadastro.
  const other = j.fit.items.find((x) => x.companyId !== companyId);
  if (other) {
    const r2 = (await api("/api/offer-assessments", "POST", { jobId: job.id, companyId: other.companyId, facts: { volume: { status: "confirmed", source: "conversa registrada (fictícia)", perOperation: { value: 200, unit: "t" } } } })).data;
    assert.equal(r2.outcome, "incompatible");
    assert.equal(r2.recommendable, false);
    assert.equal(r2.priority, "C");
    assert.match(r2.nextStep, /continua no cadastro/);
    assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM companies WHERE id=?").get(other.companyId).n, 1);
  }
  const view = (await api(`/api/prospect/jobs/${job.id}`)).data.fit;
  assert.equal(view.items.find((x) => x.companyId === companyId).filters.volume, "compatible", "a tela mostra a última avaliação");

  // Nova versão da oferta: a prospecção continua na v1; leitura tardia reavalia com a v1.
  const v2 = await offer({ ...base, code: "EAG-MILHO-GO", authorizedRegions: [{ kind: "uf", code: "MT" }], payment: { status: "pending", raw: "Sobre rodas" } });
  assert.equal(v2.version, 2);
  DB.raw.prepare("INSERT INTO company_channels(id,tenant_id,company_id,kind,value_encrypted,value_hash,purpose,purpose_basis,source_url,status,first_seen_at,checked_at,recorded_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(crypto.randomUUID(), "eag-internal", companyId, "email", "x", "hash-compras-ficticio", "purchasing", "página de compras (fictícia)", "https://exemplo.invalid/compras", "published", "2026-11-17", "2026-11-17", "teste");
  const late = await reassessAfterArrival(env(DB), { id: "system-site-reader", tenant_id: "eag-internal", role: "system" }, "rid-tardia", companyId, [job.id]);
  assert.equal(late, 1, "canal novo muda o acesso: uma avaliação nova");
  const last = DB.raw.prepare("SELECT offer_id,job_id,result_json FROM offer_assessments WHERE company_id=? ORDER BY rowid DESC LIMIT 1").get(companyId);
  assert.equal(last.offer_id, goMt.id, "versão guardada na prospecção, não a v2");
  assert.equal(last.job_id, job.id);
  assert.equal(JSON.parse(last.result_json).filters.geography.state, "compatible", "o que a pessoa informou continua valendo");
  assert.equal(await reassessAfterArrival(env(DB), { id: "system-site-reader", tenant_id: "eag-internal", role: "system" }, "rid-tardia", companyId, [job.id]), 0, "mesma leitura de novo: nada gravado");

  // Oferta vencida: a tela mostra a situação de hoje sem apagar o histórico.
  const later = await jobFit(env(DB), { tenant_id: "eag-internal" }, DB.raw.prepare("SELECT * FROM prospect_jobs WHERE id=?").get(job.id), "2100-01-02T00:00:00.000Z");
  assert.equal(later.offer.status.mode, "market_intelligence");
  assert.match(later.offer.status.reasons.join(" "), /vencida/);
  assert.equal(later.items.length, view.items.length);
  // Empresas reaproveitadas, sem duplicar cadastro.
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM companies").get().n, DB.raw.prepare("SELECT COUNT(DISTINCT cnpj_root) n FROM companies").get().n);
});

test("fluxo: sem oferta é inteligência de mercado; oferta sem validação também; mesma consulta externa com ou sem oferta", async (t) => {
  const a = await world(t);
  const j1 = await a.drive((await a.api("/api/prospect/jobs", "POST", milho)).data.id);
  assert.equal(j1.status, "done");
  assert.equal(j1.input.mode, "market_intelligence");
  assert.equal(j1.input.guidelineKey, "milho-mi");
  assert.equal(j1.summary.offerFit.mode, "market_intelligence");
  assert.ok(j1.fit.items.every((x) => !x.recommendable && x.stage === "potential_buyer"));
  assert.match(j1.fit.items[0].nextStep, /^Inteligência de mercado/);
  const callsWithout = a.externalCalls();

  const b = await world(t);
  const draft = await b.offer({ ...base, code: "EAG-MILHO-RASCUNHO", authorizedRegions: [{ kind: "uf", code: "GO" }] }, false);
  const job = (await b.api("/api/prospect/jobs", "POST", { ...milho, offerId: draft.id })).data;
  assert.equal(job.input.mode, "market_intelligence", "oferta sem validação não vincula");
  assert.match(job.input.modeReasons.join(" "), /sem validação/);
  const j2 = await b.drive(job.id);
  assert.equal(j2.status, "done");
  assert.equal(b.externalCalls(), callsWithout, "a oferta não acrescenta consultas externas");
  assert.equal(j2.summary.registered, j1.summary.registered);
});

test("pontos e produto confirmado exigem evidência da própria empresa para a commodity; URL sozinha é indício", async (t) => {
  const { api, DB, offer } = await world(t);
  const o = await offer({ ...base, code: "EAG-MILHO-EV", authorizedRegions: [{ kind: "uf", code: "GO" }] });
  const mk = async (name) => (await api("/api/companies", "POST", { legalName: name, countryCode: "BR", sourceLabel: "Teste (fictício)" })).data.id;
  const a = await mk("Rações Alfa (fictícia)"), b = await mk("Rações Beta (fictícia)");
  const ev = (company, productId, status = "valid") => {
    const id = crypto.randomUUID();
    DB.raw.prepare("INSERT INTO evidence(id,tenant_id,company_id,category,evidence_type,reference,source_url,consulted_at,validation_status,created_by,product_id,market) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(id, "eag-internal", company, "business", "company_document", "Relatório da empresa (fictício)", "https://alfa.example/relatorio", "2026-11-10", status, "system-admin", productId, "national");
    return id;
  };
  const okEv = ev(a, "product-03"), otherCompany = ev(b, "product-03"), otherCommodity = ev(a, "product-05");
  const crit = (evidenceId, source) => ({ productEvidence: { level: "confirmed", ...(evidenceId ? { evidenceId } : {}), ...(source ? { source } : {}) } });
  const r = async (criteria, product) => (await api("/api/offer-assessments", "POST", { offerId: o.id, companyId: a, criteria, ...(product ? { facts: { product } } : {}) })).data;
  assert.equal((await r(crit(null, "https://alfa.example/qualquer"))).score.components.productEvidence.level, "indication", "URL sozinha não ganha ponto");
  assert.equal((await r(crit(otherCompany))).score.components.productEvidence.level, "indication", "evidência de outra empresa");
  assert.equal((await r(crit(otherCommodity))).score.components.productEvidence.level, "indication", "evidência de outra commodity");
  const good = await r(crit(okEv), { status: "confirmed", evidenceId: okEv });
  assert.equal(good.score.components.productEvidence.level, "confirmed");
  assert.equal(good.score.scoreMin, 25);
  assert.equal(good.filters.product.state, "compatible");
  assert.equal(good.access.contactAuthorized, false);
  assert.notEqual(good.stage, "viable_opportunity", "pontuação não qualifica nem autoriza contato");
  const urlOnly = (await api("/api/offer-assessments", "POST", { offerId: o.id, companyId: b, facts: { product: { status: "confirmed", source: "https://beta.example/" } } })).data;
  assert.equal(urlOnly.filters.product.state, "not_confirmed", "produto confirmado só por URL vira indício");
  // Perfil sem permissão de aprovador não valida oferta.
  DB.raw.prepare("UPDATE users SET role='seller_analyst' WHERE id='system-admin'").run();
  const d = await api("/api/offers", "POST", { ...base, code: "EAG-MILHO-VEND", authorizedRegions: [{ kind: "uf", code: "GO" }] });
  assert.equal(d.status, 201, "vendedor cadastra");
  assert.equal((await api(`/api/offers/${d.data.id}/validate`, "POST", { confirm: true, responsibleName: "X", basis: "Y" })).status, 403, "vendedor não valida");
});

// env mínimo para chamar as funções internas (mesmo banco do teste).
function env(DB) {
  return { DB, PII_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"), SUPPRESSION_HMAC_KEY: Buffer.alloc(32, 2).toString("base64") };
}
