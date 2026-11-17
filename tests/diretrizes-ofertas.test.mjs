// Diretrizes da franquia (planilha de 12/11/2026 + documento R01), ofertas versionadas e avaliação por oferta.
// Dados fictícios; nada é publicado, contatado ou enviado.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setup } from "./helpers/db.mjs";
import { GUIDELINES, guidelineFor, COMPLIANCE_REVIEW_COUNTRIES, GUIDELINES_SOURCE, prohibitedSource } from "../src/franchise-guidelines.js";
import { compareVolume, evaluateFilters, assessFit, offerMode, priorityFor, accessLevel, decisionPath, assistedLinkedInQuery } from "../src/offer-fit.js";
import { calculateFranchisePotential, FRANCHISE_WEIGHTS } from "../src/scoring.js";
import { classifyResult } from "../src/adapters/brave.js";
import { assertOriginalPage } from "../src/web-discovery.js";
import { parseIbgeSeedSql } from "../src/rodada/municipalities.js";

const norm = (x) => String(x).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

test("diretrizes: 13 perfis, 11 abas detalhadas; 01 Açúcar MI e 11 Soja EX só com a tabela e detalhamento pendente", () => {
  assert.equal(GUIDELINES.length, 13);
  const received = GUIDELINES.filter((g) => g.detail === "received").map((g) => g.tab);
  assert.deepEqual(received, ["02 Acucar EX", "03 Etanol MI", "04 Etanol EX", "05 Oleo Soja MI", "06 Oleo Soja EX", "07 Cafe EX", "08 Alcool MI", "09 Alcool EX", "10 Soja MI", "12 Milho MI", "13 Milho EX"]);
  for (const key of ["acucar-mi", "soja-ex"]) {
    const g = guidelineFor(key);
    assert.equal(g.detail, "pending");
    for (const k of ["payment", "presentation", "origin", "regions", "buyerProfile", "sources", "equivalences"]) assert.equal(g[k], undefined, `${key}: ${k} não herdado`);
    assert.ok(g.summary.minimum && g.summary.where);
  }
  assert.equal(GUIDELINES_SOURCE.documentDateIsExpiry, false, "a data do documento não é vencimento");
  // Foco principal e complementar preservados por aba (contagem das linhas da planilha).
  const focus = (k) => guidelineFor(k).regions.map((r) => r.focus[0]).join("");
  assert.equal(focus("acucar-ex"), "ppppcc");
  assert.equal(focus("cafe-ex"), "ppppccc");
  assert.equal(focus("milho-mi"), "pppppccc");
  // Referências indicadas pela franquia nunca nascem como consultadas.
  assert.ok(GUIDELINES.flatMap((g) => g.sources ?? []).every((s) => s.consulted === false && s.indicatedBy === "franquia EAG"));
});

test("diretrizes: países pelo cadastro de países e municípios pelo cadastro do IBGE; polos e áreas não viram município", () => {
  const paises = readFileSync(new URL("../migrations/0015_seed_paises.sql", import.meta.url), "utf8");
  const byIso2 = Object.fromEntries([...paises.matchAll(/VALUES \('[A-Z]{3}','([A-Z]{2})','([^']+)'/g)].map((m) => [m[1], m[2]]));
  const ibge = parseIbgeSeedSql(readFileSync(new URL("../migrations/0008_seed_municipios.sql", import.meta.url), "utf8"));
  const cities = new Set(ibge.map((m) => `${norm(m.name)}|${m.region}`));
  assert.ok(ibge.length > 5000);
  let nCountries = 0, nCities = 0;
  for (const g of GUIDELINES) for (const r of g.regions ?? []) for (const p of r.places) {
    if (p.kind === "country") {
      nCountries++;
      assert.ok(byIso2[p.iso2], `${g.tab}: ${p.raw} sem código no cadastro`);
      assert.ok(norm(byIso2[p.iso2]).startsWith(norm(p.raw).split(" •")[0]), `${g.tab}: ${p.raw} ≠ ${byIso2[p.iso2]}`);
      assert.equal(g.market, "export", "país só nas abas de exportação");
    } else if (p.kind === "municipality") {
      nCities++;
      assert.ok(cities.has(`${norm(p.raw)}|${p.uf}`), `${g.tab}: ${p.raw}/${p.uf} não está no cadastro do IBGE`);
    } else {
      assert.equal(p.kind, "area");
      assert.ok(!cities.has(`${norm(p.raw)}|SP`) && !cities.has(`${norm(p.raw)}|PE`), `${p.raw} é área, não município`);
    }
  }
  assert.ok(nCountries > 60 && nCities > 100);
  // Irã registrado como veio, com decisão de compliance exigida.
  assert.ok(guidelineFor("milho-ex").regions.some((r) => r.places.some((p) => p.iso2 === "IR")));
  assert.ok(COMPLIANCE_REVIEW_COUNTRIES.IR);
});

test("diretrizes: condições não se propagam entre produtos e mercados", () => {
  const oleoEx = guidelineFor("oleo-soja-ex"), oleoMi = guidelineFor("oleo-soja-mi"), alcoolEx = guidelineFor("alcool-ex"), etanolEx = guidelineFor("etanol-ex");
  assert.deepEqual(oleoEx.equivalences[0], { from: { value: 5, unit: "container" }, to: { value: 136000, unit: "L" }, basis: "informada pela EAG na aba 06 Oleo Soja EX", universal: false });
  assert.equal(alcoolEx.equivalences, undefined, "equivalência do óleo não vale para o álcool");
  assert.equal(etanolEx.equivalences, undefined);
  assert.equal(etanolEx.minimum.status, "pending", "\"A consultar\" fica pendente");
  assert.equal(etanolEx.minimum.quantity, undefined, "não vira zero");
  assert.match(oleoEx.presentation, /PET de 900 mL/);
  assert.doesNotMatch(oleoMi.presentation, /900 mL/, "PET 900 mL só na exportação");
  assert.match(oleoMi.presentation, /3 idiomas/, "indicação de rótulo do óleo interno preservada");
  assert.equal(guidelineFor("cafe-ex").minimum.basis, "negociação aprovada");
  assert.deepEqual(guidelineFor("cafe-ex").minimum.quantity, { value: 600, unit: "t" });
  assert.match(guidelineFor("cafe-ex").presentation, /83\+ para lotes especiais/);
  // Sacas: 15.500 × 60 kg = 930 t, como informado.
  for (const k of ["soja-mi", "milho-mi"]) {
    const g = guidelineFor(k);
    const cmp = compareVolume(g.minimum.stated, g.minimum.quantity);
    assert.ok(cmp.comparable && !cmp.below && cmp.buyer.value === cmp.minimum.value, `${k}: 930 t = 15.500 sc`);
    assert.equal(g.payment.raw, "Sobre rodas");
    assert.equal(g.payment.status, "pending");
    assert.doesNotMatch(JSON.stringify(g.payment), /"(FOB|CIF|CFR|EXW|FCA)"/);
  }
  const milhoEx = guidelineFor("milho-ex");
  assert.equal(milhoEx.acquisition.raw, "Sobre rodas (aquisição na origem)");
  assert.equal(milhoEx.exportSale.raw, "exportação a definir");
  assert.equal(milhoEx.studyCorridors.contracted, false);
  // Origem de referência não é carregamento confirmado.
  assert.ok(GUIDELINES.filter((g) => g.origin).every((g) => g.origin.reference === true));
  // Etanol carburante e álcool neutro/industrial são produtos distintos.
  assert.equal(guidelineFor("etanol-mi").commodity, "ethanol");
  assert.equal(guidelineFor("alcool-mi").commodity, "industrial_alcohol");
  assert.ok(guidelineFor("acucar-ex").excludedProductIds.includes("product-08"), "VHP não substitui IC45/IC150");
});

test("volumes: unidades, equivalência específica, contêiner sem conversão e litro × tonelada", () => {
  const oil = guidelineFor("oleo-soja-ex").equivalences;
  assert.deepEqual(compareVolume({ value: 136000, unit: "L" }, { value: 5, unit: "container" }, oil).below, false);
  assert.equal(compareVolume({ value: 100000, unit: "L" }, { value: 5, unit: "container" }, oil).below, true);
  assert.equal(compareVolume({ value: 136000, unit: "L" }, { value: 5, unit: "container" }, []).comparable, false, "álcool: 5 contêineres sem litros");
  assert.equal(compareVolume({ value: 50000, unit: "L" }, { value: 2, unit: "container" }, oil).comparable, false, "sem regra proporcional por contêiner");
  assert.equal(compareVolume({ value: 136, unit: "m3" }, { value: 136000, unit: "L" }).below, false);
  assert.equal(compareVolume({ value: 1000, unit: "t" }, { value: 45000, unit: "L" }).comparable, false, "litro ↔ tonelada nunca");
  assert.equal(compareVolume({ value: 10, unit: "t" }, null).comparable, false);
});

test("filtros: desconhecido fica não confirmado; incompatibilidade só com fato confirmado; matriz não é unidade", () => {
  const terms = { commodity: "corn", market: "domestic", authorizedRegions: [{ kind: "uf", code: "GO" }], minLot: { quantity: { value: 930, unit: "t" } }, payment: { status: "approved", terms: ["à vista"] }, credit: "not_allowed", logistics: { status: "approved", modalities: ["retirada na origem"] } };
  const unknown = evaluateFilters({ terms, facts: {}, mode: "offer_linked" });
  assert.ok(Object.values(unknown).every((f) => f.state === "not_confirmed"));
  const hq = evaluateFilters({ terms, facts: { unit: { role: "headquarters", country: "BR", uf: "GO" } }, mode: "offer_linked" });
  assert.equal(hq.geography.state, "not_confirmed");
  assert.match(hq.geography.reason, /matriz não substitui/);
  const below = evaluateFilters({ terms, facts: { volume: { status: "confirmed", source: "pedido escrito (fictício)", perOperation: { value: 300, unit: "t" } } }, mode: "offer_linked" });
  assert.equal(below.volume.state, "incompatible");
  const estimate = evaluateFilters({ terms, facts: { volume: { status: "estimate", perOperation: { value: 300, unit: "t" } } }, mode: "offer_linked" });
  assert.equal(estimate.volume.state, "not_confirmed", "estimativa não vira fato");
  const credit = evaluateFilters({ terms, facts: { payment: { status: "confirmed", source: "reunião (fictícia)", requires: "credit" } }, mode: "offer_linked" });
  assert.equal(credit.payment.state, "incompatible");
  const otherCommodity = evaluateFilters({ terms: { ...terms, commodity: "ethanol" }, facts: { product: { status: "confirmed", source: "site (fictício)", commodity: "industrial_alcohol" } } });
  assert.equal(otherCommodity.product.state, "not_confirmed", "álcool industrial não comprova etanol carburante");
  const failed = evaluateFilters({ terms, facts: { regulatory: { status: "check_failed" } } });
  assert.match(failed.regulation.reason, /pendência técnica/);
});

test("pontuação: pesos da franquia, só evidência com fonte soma; pontuação alta não libera nada", () => {
  assert.equal(Object.values(FRANCHISE_WEIGHTS).reduce((a, b) => a + b, 0), 100);
  const all = Object.fromEntries(Object.keys(FRANCHISE_WEIGHTS).map((k) => [k, { level: "confirmed", source: "fonte (fictícia)" }]));
  assert.equal(calculateFranchisePotential(all).scoreMin, 100);
  const noSource = calculateFranchisePotential({ productEvidence: { level: "confirmed" } });
  assert.equal(noSource.components.productEvidence.level, "indication", "confirmado sem fonte é suposição");
  assert.equal(noSource.scoreMin, 0);
  assert.equal(noSource.scoreMax, 100);
  assert.equal(calculateFranchisePotential({ productEvidence: { level: "contrary" } }).scoreMax, 75);
  const r = assessFit({ guideline: guidelineFor("milho-mi"), criteria: all, facts: { product: { status: "confirmed", source: "site (fictício)" }, unit: { role: "receiving", country: "BR", uf: "GO", municipality: "Rio Verde" } }, access: { verifiedPeople: 1 } });
  assert.equal(r.score.scoreMin, 100);
  assert.equal(r.mode, "market_intelligence");
  assert.equal(r.stage, "potential_buyer");
  assert.equal(r.recommendable, false);
  assert.equal(r.access.contactAuthorized, false);
  assert.equal(r.guidelineFocus, "principal");
});

test("prioridade A/B/C separada do estágio; acesso em quatro níveis; funções só com evidência; LinkedIn assistido", () => {
  const C = { state: "compatible" }, N = { state: "not_confirmed" };
  const base = { product: C, geography: C, volume: N, payment: N, logistics: N, regulation: N };
  assert.equal(priorityFor({ filters: base, outcome: "investigating", access: { level: 2 }, productEvidence: "confirmed" }).priority, "A");
  assert.equal(priorityFor({ filters: base, outcome: "investigating", access: { level: 3 }, productEvidence: "confirmed" }).priority, "B", "sem acesso comercial possível");
  assert.equal(priorityFor({ filters: base, outcome: "investigating", access: { level: 1 }, productEvidence: "confirmed", complianceHold: true }).priority, "B");
  assert.equal(priorityFor({ filters: base, outcome: "incompatible", access: { level: 1 }, productEvidence: "confirmed" }).priority, "C");
  assert.equal(priorityFor({ filters: { ...base, product: N }, outcome: "investigating", access: { level: 1 }, productEvidence: "not_found" }).priority, "C");
  assert.deepEqual([accessLevel({ verifiedPeople: 1 }).level, accessLevel({ purchasingChannels: 1 }).level, accessLevel({ companyChannels: 2, compatibilitySignals: true }).level, accessLevel({ companyChannels: 2 }).level], [1, 2, 3, 4]);
  const path = decisionPath([{ role: "operational_buyer", source: "site (fictício)", evidence: "responsável pelas cotações" }, { role: "purchase_decision_maker", basis: "title_only" }]);
  assert.equal(path.operational_buyer.state, "identified");
  assert.equal(path.purchase_decision_maker.state, "title_only", "cargo sozinho não define responsabilidade");
  assert.equal(path.technical_user.state, "unknown");
  const li = assistedLinkedInQuery({ companyName: "Fictícia S.A." });
  assert.equal(li.consulted, false);
  assert.equal(li.state, "assisted_search_pending");
});

test("fontes: B2Brazil proibido como fonte nova (classificação, página original e avaliação)", () => {
  assert.equal(classifyResult({ host: "b2brazil.com", url: "https://b2brazil.com/x" }), "prohibited");
  assert.equal(classifyResult({ host: "empresa-ficticia.com.br", url: "https://empresa-ficticia.com.br/" }), "company_site");
  assert.ok(prohibitedSource("https://www.b2brazil.com.br/empresa/1"));
  assert.throws(() => assertOriginalPage("https://www.b2brazil.com/empresa/1", true), (e) => e.code === "prohibited_source");
});

test("ofertas: duas ofertas do mesmo milho com regiões e pagamentos diferentes; unidade ≠ matriz; empresa reaproveitada; versão nova preserva o histórico", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  const { api, DB } = ctx;
  const base = { productId: "product-03", guidelineKey: "milho-mi", market: "domestic", minLot: { raw: "15.500 sacas de 60 kg (930 toneladas)", value: 15500, unit: "sc60" }, credit: "not_allowed", validUntil: "2099-12-31", documents: ["nota fiscal (fictício)"], logistics: { status: "pending", raw: "Sobre rodas" } };
  // Cadastro não valida; a validação é ação própria de gestor ou Administrador (o nome digitado no cadastro é recusado).
  assert.equal((await api("/api/offers", "POST", { ...base, code: "EAG-MILHO-009", validatedByName: "Alguém", validatedAt: "2026-11-17" })).data.error.code, "validation_is_separate_action");
  const validated = async (body) => { const o = (await api("/api/offers", "POST", body)).data; const v = await api(`/api/offers/${o.id}/validate`, "POST", { confirm: true, responsibleName: "Responsável fictício", basis: "e-mail do fornecedor (fictício)" }); assert.equal(v.status, 200, JSON.stringify(v.data)); return v.data; };
  const sp = await validated({ ...base, code: "EAG-MILHO-001", authorizedRegions: [{ kind: "uf", code: "SP" }, { kind: "uf", code: "MG" }], payment: { status: "approved", terms: ["à vista"] } });
  const go = await validated({ ...base, code: "EAG-MILHO-002", authorizedRegions: [{ kind: "uf", code: "GO" }, { kind: "uf", code: "MT" }], payment: { status: "pending", raw: "A combinar" } });
  assert.equal(sp.validation.validated_by, "system-admin");
  assert.equal(sp.status.mode, "offer_linked");
  assert.equal(sp.version, 1);
  assert.equal(go.terms.payment.status, "pending");
  assert.equal(go.terms.logistics.raw, "Sobre rodas", "texto original, sem Incoterm");
  assert.equal(go.terms.logistics.incoterms, undefined);
  // Produto de outra commodity não entra na diretriz (álcool industrial ≠ etanol carburante).
  assert.equal((await api("/api/offers", "POST", { code: "EAG-ETANOL-001", productId: "product-11", guidelineKey: "etanol-mi" })).status, 422);
  assert.equal((await api("/api/offers", "POST", { code: "EAG-ACUCAR-001", productId: "product-08", guidelineKey: "acucar-ex" })).status, 422, "VHP não substitui IC45/IC150");

  const co = (await api("/api/companies", "POST", { legalName: "Rações Fictícias Ltda", countryCode: "BR", sourceLabel: "Teste (fictício)" })).data.id;
  const unit = (role, uf, ibge, name) => {
    const id = crypto.randomUUID();
    DB.raw.prepare("INSERT INTO company_units(id,tenant_id,company_id,cnpj,unit_role,municipality_ibge,municipality_name,uf,source_label,consulted_at) VALUES (?,?,?,?,?,?,?,?,'teste (fictício)','2026-11-17')").run(id, "eag-internal", co, role === "headquarters" ? "12345678000101" : "12345678000282", role, ibge, name, uf);
    return id;
  };
  const hq = unit("headquarters", "SP", 3550308, "São Paulo");
  const plant = unit("receiving", "GO", 5218805, "Rio Verde");
  const facts = { product: { status: "confirmed", source: "https://racoes-ficticias.example/produtos", commodity: "corn" }, volume: { status: "confirmed", source: "pedido escrito (fictício)", perOperation: { value: 1000, unit: "t" } } };
  const assess = async (offerId, unitId) => (await api("/api/offer-assessments", "POST", { offerId, companyId: co, unitId, facts })).data;
  const atHq = await assess(sp.id, hq);
  assert.equal(atHq.filters.geography.state, "not_confirmed", "matriz em SP não comprova destino autorizado");
  const spPlant = await assess(sp.id, plant);
  assert.equal(spPlant.filters.geography.state, "incompatible", "unidade em GO fora de SP/MG");
  assert.equal(spPlant.priority, "C");
  const goPlant = await assess(go.id, plant);
  assert.equal(goPlant.filters.geography.state, "compatible");
  assert.equal(goPlant.filters.volume.state, "compatible", "1.000 t ≥ 15.500 sc (930 t)");
  assert.equal(goPlant.filters.payment.state, "not_confirmed", "\"A combinar\" continua pendente");
  assert.equal(goPlant.outcome, "investigating");
  assert.equal(goPlant.mode, "offer_linked");
  assert.equal(goPlant.stage, "potential_buyer", "sem qualificação comercial confirmada");
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM companies WHERE legal_name='Rações Fictícias Ltda'").get().n, 1, "mesma empresa entre ofertas");

  // Nova versão da oferta 002: as avaliações anteriores continuam na versão 1 e no hash dela.
  const go2 = await validated({ ...base, code: "EAG-MILHO-002", authorizedRegions: [{ kind: "uf", code: "MT" }], payment: { status: "pending", raw: "A combinar" } });
  assert.equal(go2.version, 2);
  const old = DB.raw.prepare("SELECT * FROM offer_assessments WHERE offer_id=?").get(go.id);
  assert.equal(old.offer_content_hash, go.content_hash);
  assert.equal(JSON.parse(old.result_json).filters.geography.state, "compatible");
  assert.throws(() => DB.raw.prepare("UPDATE commercial_offers SET valid_until='2000-01-01' WHERE id=?").run(go.id), /imutável/);
  assert.throws(() => DB.raw.prepare("UPDATE offer_assessments SET priority='A' WHERE id=?").run(old.id), /imutável/);
  const v2 = await assess(go2.id, plant);
  assert.equal(v2.filters.geography.state, "incompatible", "v2 sem GO");
  const repV1 = (await api(`/api/offers/${go.id}/report`)).data;
  assert.equal(repV1.companies.length, 1);
  assert.equal(repV1.offer.version, 1);
  const repV2 = (await api(`/api/offers/${go2.id}/report`)).data;
  assert.equal(repV2.discarded.length, 1);
  assert.match(repV2.discarded[0].reasons.join(" "), /Geografia/);
  assert.deepEqual((await api("/api/offers")).data.items.filter((o) => o.code === "EAG-MILHO-002").map((o) => o.version), [2, 1], "todas as versões, a mais nova primeiro");
});

test("ofertas: incompleta ou vencida mantém a inteligência de mercado; Irã exige compliance; B2Brazil recusado na avaliação", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  const { api } = ctx;
  // Validada com vigência curta; depois vence (a validação não vale para sempre).
  const draft = (await api("/api/offers", "POST", { code: "EAG-CAFE-001", productId: "product-05", guidelineKey: "cafe-ex", market: "export", authorizedRegions: [{ kind: "country", code: "DE" }], validUntil: "2026-12-31" })).data;
  const expired = (await api(`/api/offers/${draft.id}/validate`, "POST", { confirm: true, responsibleName: "Responsável fictício", basis: "teste (fictício)" })).data;
  assert.equal(offerMode(expired, "2026-11-17").mode, "offer_linked");
  const incomplete = (await api("/api/offers", "POST", { code: "EAG-MILHO-EX-001", productId: "product-03", guidelineKey: "milho-ex", market: "export" })).data;
  assert.equal(offerMode(expired, "2027-01-02").mode, "market_intelligence");
  assert.match(offerMode(expired, "2027-01-02").reasons.join(" "), /vencida/);
  // Validar oferta incompleta é recusado (a validação não completa a oferta).
  assert.equal((await api(`/api/offers/${incomplete.id}/validate`, "POST", { confirm: true, responsibleName: "X", basis: "Y" })).data.error.code, "offer_incomplete");
  assert.match(offerMode(incomplete).reasons.join(" "), /sem validação/);
  const co = (await api("/api/companies", "POST", { legalName: "Importadora Fictícia", countryCode: "DE", sourceLabel: "Teste (fictício)" })).data.id;
  const a = (await api("/api/offer-assessments", "POST", { offerId: expired.id, companyId: co, facts: { unit: { role: "receiving", country: "DE", source: "site (fictício)" }, product: { status: "indication", source: "https://importadora-ficticia.example/" } } })).status;
  assert.equal(a, 201);
  const intel = (await api("/api/offer-assessments", "POST", { guidelineKey: "cafe-ex", companyId: co, facts: { unit: { role: "receiving", country: "DE", source: "site (fictício)" } } })).data;
  assert.equal(intel.mode, "market_intelligence");
  assert.equal(intel.guidelineFocus, "principal");
  assert.equal(intel.outcome, "investigating", "falta de informação não reprova");
  assert.equal(intel.priority, "C", "sem evidência de produto: não priorizar");
  assert.equal((await api("/api/guidelines/cafe-ex/report")).data.companies.length, 1);

  const ir = (await api("/api/companies", "POST", { legalName: "Grãos Fictícios Irã", countryCode: "IR", sourceLabel: "Teste (fictício)" })).data.id;
  const iran = (await api("/api/offer-assessments", "POST", { guidelineKey: "milho-ex", companyId: ir, facts: { unit: { role: "receiving", country: "IR", source: "site (fictício)" }, product: { status: "confirmed", source: "https://graos-ficticios.example/", commodity: "corn" } } })).data;
  assert.equal(iran.complianceHold, true);
  assert.equal(iran.recommendable, false);
  assert.match(iran.filters.regulation.reason, /compliance/);
  assert.notEqual(iran.priority, "A");

  const b2 = await api("/api/offer-assessments", "POST", { guidelineKey: "cafe-ex", companyId: co, facts: { product: { status: "indication", source: "https://www.b2brazil.com/empresa/1" } } });
  assert.equal(b2.status, 422);
  assert.equal(b2.data.error?.code ?? b2.data.code, "prohibited_source");
  const g = (await api("/api/guidelines")).data;
  assert.equal(g.profiles, 13);
  assert.equal(g.pendingDetail.length, 2);
});
