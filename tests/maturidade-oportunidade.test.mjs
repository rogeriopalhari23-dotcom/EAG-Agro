// Maturidade da oportunidade conforme o procedimento de qualificação da EAG. Dados fictícios, sem rede nem contato.
import test from "node:test";
import assert from "node:assert/strict";
import { setup, field } from "./helpers/db.mjs";
import { opportunityStage } from "../src/opportunity-stage.js";

const row = (key, value, status = "confirmed") => ({ field_key: key, field_status: status, value_json: value === undefined ? null : JSON.stringify(value) });
const intl = (rows, facts = {}, extra = {}) => opportunityStage({ market: "international", countryCode: "CL", fields: rows, facts, ...extra });
const RFQ = [
  row("specification", "Arábica NY 2/3"), row("volume_per_operation", { amount: 19.2, unit: "MT" }), row("operations_per_year", 6),
  row("destination_country", "CL"), row("delivery_location", "San Antonio"), row("incoterm", "CFR"), row("packaging", "Sacas de 60 kg"),
  row("payment_method", "CAD"), row("required_date", "2027-02-01"),
];
const CLEAR = { registrationId: "76.000.000-0", website: "https://alfa.invalid", identityConfirmed: true, authorityConfirmed: true, sanctions: "clear" };

test("fase 1: interesse genérico pergunta só o que falta, no idioma do país, sem pedir LOI, KYC nem dados bancários", () => {
  const s = intl([row("destination_country", "CL")]);
  assert.equal(s.phase, "discovery");
  assert.equal(s.language, "es");
  const fieldsAsked = s.questions.map((q) => q.field);
  assert.ok(fieldsAsked.includes("volume_per_operation"));
  assert.ok(!fieldsAsked.includes("destination_country"), "país já informado não é perguntado de novo");
  assert.match(s.questions.find((q) => q.field === "volume_per_operation").text, /toneladas métricas/);
  assert.deepEqual(s.documentsNow, []);
  assert.ok(s.avoid.some((a) => /LOI/.test(a)));
});

test("fase 2: com produto e quantidade, completa a RFQ só com os campos ausentes; 'não se aplica' conta como informado", () => {
  const rows = [row("volume_per_operation", { amount: 3000, unit: "MT" }), row("packaging", null, "not_applicable"), row("incoterm", "FOB")];
  const s = opportunityStage({ market: "international", countryCode: "DE", fields: rows });
  assert.equal(s.phase, "rfq_incomplete");
  assert.equal(s.language, "en");
  const asked = s.questions.map((q) => q.field);
  assert.ok(!asked.includes("packaging") && !asked.includes("incoterm") && !asked.includes("volume_per_operation"));
  assert.ok(asked.includes("delivery_location") && asked.includes("payment_method"));
  assert.ok(s.questions.every((q) => /^[A-Z]/.test(q.text) && !/[áãç]/.test(q.text)), "inglês fora da América Latina");
});

test("fase 2 avançada: quantidade fora de tonelada e intermediário exigem confirmação antes da diligência", () => {
  const rows = RFQ.map((r) => r.field_key === "volume_per_operation" ? row("volume_per_operation", { amount: 120, unit: "L" }) : r);
  const s = intl([...rows, row("final_buyer", false)], CLEAR);
  assert.equal(s.phase, "rfq_to_confirm");
  assert.deepEqual(s.questions.map((q) => q.field).sort(), ["final_buyer", "volume_unit"]);
  const exigido = intl(RFQ, CLEAR, { finalBuyerRequired: true });
  assert.equal(exigido.phase, "rfq_to_confirm", "comprador final exigido e não confirmado");
});

test("fase 3: RFQ completa vira diligência; pendências deixam amarelo e não liberam documentos", () => {
  const s = intl(RFQ, { website: "https://alfa.invalid", sanctions: "unavailable" });
  assert.equal(s.phase, "diligence");
  assert.equal(s.diligence.result, "yellow");
  assert.deepEqual(s.documentsNow, []);
  assert.ok(s.missing.includes("poder de compra do contato neste produto"));
  assert.match(s.diligence.note, /não prova ausência/);
});

test("diligência: sanção bloqueada, cadastro inativo ou risco grave dão vermelho; só tudo conferido dá verde", () => {
  const ok = [...RFQ, row("company_registry_status", "verified_active"), row("buyer_profile", "trader_distributor")];
  assert.equal(intl(ok, CLEAR).diligence.result, "green");
  assert.ok(intl(ok, CLEAR).documentsNow.includes("KYC"), "documentação só depois da diligência coerente");
  assert.equal(intl(ok, { ...CLEAR, sanctions: "blocked" }).diligence.result, "red");
  assert.equal(intl(ok, { ...CLEAR, riskCount: 1, maxRiskSeverity: 18 }).diligence.result, "red");
  assert.equal(intl([...RFQ, row("company_registry_status", "inactive"), row("buyer_profile", "trader_distributor")], CLEAR).diligence.result, "red");
  assert.equal(intl(ok, { ...CLEAR, authorityConfirmed: false }).diligence.result, "yellow", "identidade sem autoridade não basta");
});

test("país com idioma pendente (L1) não recebe pergunta traduzida por suposição", () => {
  const s = opportunityStage({ market: "international", countryCode: "MQ", fields: [] });
  assert.equal(s.language, null);
  assert.ok(s.questions.every((q) => q.text === null && q.textPt));
  assert.match(s.languageNote, /L1/);
});

test("mercado interno segue o checklist Brasil: pré-qualificação antes de preço indicativo", () => {
  const s = opportunityStage({ market: "national", countryCode: "BR", fields: [row("volume_per_operation", { amount: 30, unit: "MT" })], facts: {} });
  assert.equal(s.phase, "br_prequalification");
  assert.ok(s.missing.includes("CNPJ") && s.missing.includes("nome do responsável") && s.missing.includes("porto ou local de entrega"));
  assert.ok(s.questions.every((q) => q.language === "pt-BR"));
  const pronto = opportunityStage({ market: "national", countryCode: "BR", fields: [row("volume_per_operation", { amount: 30, unit: "MT" }), row("delivery_location", "Indiara/GO"), row("payment_method", "Boleto"), row("buyer_profile", "confirmed_final_consumer"), row("decision_maker", "Compras")], facts: { registrationType: "CNPJ", registrationId: "00000000000191" } });
  assert.equal(pronto.phase, "br_indicative");
  assert.deepEqual(pronto.documentsNow, [], "documentos de interesse só com diligência coerente");
  assert.ok(pronto.rules.some((r) => /FCO/.test(r)));
  assert.match(pronto.crmReminder, /CRM da EAG/);
});

test("detalhe da empresa traz a maturidade de cada demanda, sem gravar nada", async (t) => {
  const ctx = setup(); t.after(ctx.close);
  const { api, DB } = ctx;
  const id = (await api("/api/companies", "POST", { legalName: "Empresa da maturidade (teste)", countryCode: "CL", sourceLabel: "Cenário fictício" })).data.id;
  const d = await api(`/api/companies/${id}/demand`, "PUT", { productId: "product-05", market: "international", fields: [field("volume_per_operation", { amount: 19.2, unit: "MT" })] });
  assert.equal(d.status, 200, JSON.stringify(d.data));
  const before = DB.raw.prepare("SELECT (SELECT COUNT(*) FROM audit_log) a,(SELECT revision FROM companies WHERE id=?) r").get(id);
  const r = await api(`/api/companies/${id}`);
  assert.equal(r.status, 200);
  const stage = r.data.demands[0].stage;
  assert.equal(stage.phase, "rfq_incomplete");
  assert.equal(stage.language, "es");
  assert.equal(stage.diligence.items.find((i) => i.key === "sanctions").state, "pending");
  assert.deepEqual(DB.raw.prepare("SELECT (SELECT COUNT(*) FROM audit_log) a,(SELECT revision FROM companies WHERE id=?) r").get(id), before);
});
