// Ofertas comerciais (ficha de diretrizes preenchida pela EAG) e avaliações de empresas por oferta.
// - Oferta: versão imutável; nova condição = nova versão (EAG-MILHO-001 v2). Avaliações antigas continuam presas à
//   versão e ao hash que as fundamentaram.
// - Validação: nome do responsável interno e data informados por quem cadastra (gerente ou admin). O sistema não
//   atribui aprovação a ninguém; sem validação, a oferta só serve para inteligência de mercado.
// - Avaliação: fatos com fonte, informados pela pessoa ou lidos do cadastro (unidade de recebimento, canais e
//   verificações de autoridade); regras em src/offer-fit.js. A empresa é a mesma entre produtos e ofertas: nada de
//   uma avaliação é copiado para outra.
// O acompanhamento comercial continua no CRM da EAG; aqui não há funil nem envio.
import { bodyJson, fail, str, oneOf, requireRole, APPROVER_ROLES, WRITE_ROLES } from "./http.js";
import { statement as s, commit, auditStatement, now, product as loadProduct, company as loadCompany } from "./store.js";
import { guidelineFor, guidelinesCatalog, prohibitedSource } from "./franchise-guidelines.js";
import { assessFit, fitReport, UNITS, decisionPath } from "./offer-fit.js";
import { latestAuthoritySql } from "./contact-authority.js";
import { FRANCHISE_WEIGHTS, FRANCHISE_LEVELS } from "./scoring.js";

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (text) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
const isDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

export const guidelines = () => guidelinesCatalog();

// ---------- normalização da oferta (só o informado; nada é presumido) ----------
function quantity(v, name) {
  if (v == null) return undefined;
  if (typeof v !== "object") fail(422, "invalid_quantity", `${name}: informe { value, unit } ou { raw } pendente.`);
  const raw = v.raw == null ? undefined : str(v.raw, `${name} (texto original)`, 200);
  if (v.value == null && v.unit == null) return raw ? { raw } : undefined;
  if (typeof v.value !== "number" || !Number.isFinite(v.value) || v.value <= 0) fail(422, "invalid_quantity", `${name}: quantidade positiva.`);
  oneOf(v.unit, UNITS, `${name} (unidade)`);
  return { ...(raw ? { raw } : {}), quantity: { value: v.value, unit: v.unit } };
}
function regions(list, name) {
  if (list == null) return [];
  if (!Array.isArray(list) || list.length > 300) fail(422, "invalid_regions", `${name}: lista de até 300 regiões.`);
  return list.map((r) => {
    oneOf(r?.kind, ["country", "uf", "municipality"], `${name} (tipo)`);
    const code = String(r.code ?? "").trim().toUpperCase();
    if (r.kind === "country" && !/^[A-Z]{2}$/.test(code)) fail(422, "invalid_regions", `${name}: país pelo código ISO de 2 letras.`);
    if (r.kind === "uf" && !/^[A-Z]{2}$/.test(code)) fail(422, "invalid_regions", `${name}: UF de 2 letras.`);
    if (r.kind === "municipality" && !/^\d{7}$/.test(code)) fail(422, "invalid_regions", `${name}: município pelo código IBGE.`);
    return { kind: r.kind, code, ...(r.label ? { label: str(r.label, "rótulo", 120) } : {}) };
  });
}
const texts = (v, name, max = 50) => {
  if (v == null) return [];
  if (!Array.isArray(v) || v.length > max) fail(422, "invalid_list", `${name}: lista de até ${max} itens.`);
  return v.map((x) => str(x, name, 300));
};
export function normalizeTerms(i) {
  const t = {};
  t.market = i.market == null ? undefined : oneOf(i.market, ["domestic", "export"], "mercado");
  for (const k of ["specification", "applications", "supplierRef", "recurrence", "financialRestrictions", "startSupply", "additionalRestrictions", "hsCode"])
    if (i[k] != null) t[k] = str(i[k], k, 1000);
  t.authorizedRegions = regions(i.authorizedRegions, "regiões autorizadas");
  t.excludedRegions = regions(i.excludedRegions, "regiões excluídas");
  if (i.origin != null) t.origin = { raw: str(i.origin?.raw, "origem (texto)", 500), confirmed: i.origin?.confirmed === true };
  const minLot = quantity(i.minLot, "lote mínimo");
  if (minLot) t.minLot = minLot;
  const max = quantity(i.maxAvailable, "máximo disponível");
  if (max?.quantity) t.maxAvailable = max.quantity;
  const cap = quantity(i.monthlyCapacity, "capacidade mensal");
  if (cap) t.monthlyCapacity = cap;
  // Equivalências só da própria oferta, informadas pela EAG.
  if (i.equivalences != null) {
    if (!Array.isArray(i.equivalences) || i.equivalences.length > 10) fail(422, "invalid_equivalence", "equivalências: lista de até 10.");
    t.equivalences = i.equivalences.map((e) => ({ from: quantity(e?.from, "equivalência (de)")?.quantity, to: quantity(e?.to, "equivalência (para)")?.quantity, basis: str(e?.basis, "base da equivalência", 300) }));
    if (t.equivalences.some((e) => !e.from || !e.to)) fail(422, "invalid_equivalence", "equivalência precisa de quantidade nos dois lados.");
  }
  // Pagamento: condições aprovadas pelo fornecedor; "A combinar" fica pendente com o texto original.
  if (i.payment != null) {
    const status = oneOf(i.payment.status, ["approved", "pending"], "situação do pagamento");
    t.payment = { status, raw: i.payment.raw == null ? undefined : str(i.payment.raw, "pagamento (texto)", 300), terms: texts(i.payment.terms, "condição de pagamento", 20) };
    if (t.payment.raw === undefined) delete t.payment.raw;
    if (status === "approved" && !t.payment.terms.length) fail(422, "payment_terms_required", "Pagamento aprovado precisa das condições aprovadas.");
  }
  if (i.credit != null) t.credit = oneOf(i.credit, ["not_allowed", "allowed_with_approval", "unknown"], "operações a prazo");
  if (i.logistics != null) {
    const status = oneOf(i.logistics.status, ["approved", "pending"], "situação da logística");
    // Expressões como "sobre rodas" ficam no texto original; Incoterm só quando informado como Incoterm.
    t.logistics = { status, raw: i.logistics.raw == null ? undefined : str(i.logistics.raw, "logística (texto)", 500), modalities: texts(i.logistics.modalities, "modalidade", 20), incoterms: texts(i.logistics.incoterms, "Incoterm", 11) };
    for (const k of ["raw", "modalities", "incoterms"]) if (t.logistics[k] === undefined || (Array.isArray(t.logistics[k]) && !t.logistics[k].length)) delete t.logistics[k];
  }
  t.documents = texts(i.documents, "documento");
  t.regulatoryRequirements = texts(i.regulatoryRequirements, "exigência regulatória");
  t.buyerProfiles = texts(i.buyerProfiles, "perfil de comprador");
  t.excludedSegments = texts(i.excludedSegments, "segmento excluído");
  t.excludedBuyers = texts(i.excludedBuyers, "comprador excluído", 200);
  for (const k of Object.keys(t)) if (t[k] === undefined || (Array.isArray(t[k]) && !t[k].length)) delete t[k];
  return t;
}

export async function createOffer(request, env, actor, rid) {
  requireRole(actor, APPROVER_ROLES);
  const i = await bodyJson(request);
  const code = str(i.code, "código da oferta (ex.: EAG-MILHO-001)", 60).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9-]{2,59}$/.test(code)) fail(422, "invalid_code", "Código com letras, números e hífen (ex.: EAG-MILHO-001).");
  const p = await loadProduct(env, actor.tenant_id, str(i.productId, "produto do catálogo", 80));
  const g = i.guidelineKey == null ? null : guidelineFor(String(i.guidelineKey));
  if (i.guidelineKey != null && !g) fail(422, "guideline_not_found", "Diretriz não encontrada.");
  // Etanol carburante e álcool neutro/industrial não se misturam: o produto precisa ser da commodity da diretriz.
  if (g && g.commodity !== p.commodity) fail(422, "guideline_product_mismatch", `A diretriz ${g.tab} é de ${g.commodity}; o produto é de ${p.commodity}.`);
  if (g?.excludedProductIds?.includes(p.id)) fail(422, "guideline_product_excluded", `O produto ${p.variant_name} não é substituto na diretriz ${g.tab}.`);
  const terms = { ...normalizeTerms(i), commodity: p.commodity };
  if (g && terms.market && terms.market !== g.market) fail(422, "guideline_market_mismatch", "Mercado diferente do da diretriz.");
  const validUntil = i.validUntil == null ? null : isDate(i.validUntil) ? i.validUntil : fail(422, "invalid_date", "Vigência no formato AAAA-MM-DD.");
  const validatedBy = i.validatedByName == null ? null : str(i.validatedByName, "responsável interno que validou", 120);
  const validatedAt = i.validatedAt == null ? null : isDate(i.validatedAt) ? i.validatedAt : fail(422, "invalid_date", "Data da validação no formato AAAA-MM-DD.");
  if (!!validatedBy !== !!validatedAt) fail(422, "validation_incomplete", "Validação exige o nome do responsável e a data.");
  const last = await s(env, "SELECT MAX(version) v FROM commercial_offers WHERE tenant_id=? AND code=?", actor.tenant_id, code).first();
  const version = (last?.v ?? 0) + 1;
  const termsJson = JSON.stringify(terms);
  const hash = await sha256(JSON.stringify({ code, version, productId: p.id, guidelineKey: g?.key ?? null, terms, validUntil, validatedBy, validatedAt }));
  const id = crypto.randomUUID(), at = now();
  await commit(env, [
    s(env, "INSERT INTO commercial_offers(id,tenant_id,code,version,product_id,guideline_key,market,terms_json,valid_until,validated_by_name,validated_at,content_hash,recorded_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      id, actor.tenant_id, code, version, p.id, g?.key ?? null, terms.market ?? null, termsJson, validUntil, validatedBy, validatedAt, hash, actor.id, at),
    auditStatement(env, actor, rid, "offer.version_created", "commercial_offer", id, { code, version, contentHash: hash, validated: !!validatedBy }),
  ]);
  return getOffer(env, actor, id);
}

const offerRow = (r) => (r ? { ...r, terms: JSON.parse(r.terms_json) } : null);
export async function getOffer(env, actor, id) {
  const r = offerRow(await s(env, "SELECT * FROM commercial_offers WHERE tenant_id=? AND id=?", actor.tenant_id, id).first());
  if (!r) fail(404, "offer_not_found", "Oferta não encontrada.");
  const versions = (await s(env, "SELECT id,version,created_at,content_hash FROM commercial_offers WHERE tenant_id=? AND code=? ORDER BY version", actor.tenant_id, r.code).all()).results;
  return { ...r, versions, latest: versions.at(-1).id === r.id };
}
export async function listOffers(env, actor) {
  const rows = (await s(env, "SELECT * FROM commercial_offers o WHERE tenant_id=? AND version=(SELECT MAX(version) FROM commercial_offers x WHERE x.tenant_id=o.tenant_id AND x.code=o.code) ORDER BY code", actor.tenant_id).all()).results;
  return { items: rows.map(offerRow) };
}

// ---------- avaliação ----------
const STATUSES = ["confirmed", "indication", "estimate", "not_found", "incompatible", "verified", "impediment", "not_verified", "check_failed"];
function fact(v, name) {
  if (v == null) return undefined;
  if (typeof v !== "object") fail(422, "invalid_fact", `${name}: objeto com situação e fonte.`);
  const out = { status: oneOf(v.status, STATUSES, `${name} (situação)`) };
  if (v.source != null) {
    out.source = str(v.source, `${name} (fonte)`, 500);
    if (prohibitedSource(out.source)) fail(422, "prohibited_source", "B2Brazil não é usado como fonte de pesquisa (diretriz da franquia).");
  }
  if (v.checkedAt != null) out.checkedAt = isDate(String(v.checkedAt).slice(0, 10)) ? String(v.checkedAt).slice(0, 10) : fail(422, "invalid_date", `${name}: data da verificação.`);
  for (const k of ["note", "requires", "term", "commodity"]) if (v[k] != null) out[k] = str(v[k], `${name} (${k})`, 500);
  if (v.perOperation != null) out.perOperation = quantity(v.perOperation, `${name} (por operação)`)?.quantity;
  return out;
}
function criteriaInput(c = {}) {
  const out = {};
  for (const k of Object.keys(FRANCHISE_WEIGHTS)) {
    const v = c[k];
    if (v == null) continue;
    out[k] = { level: oneOf(v.level, FRANCHISE_LEVELS, `critério ${k}`) };
    if (v.source != null) {
      out[k].source = str(v.source, `critério ${k} (fonte)`, 500);
      if (prohibitedSource(out[k].source)) fail(422, "prohibited_source", "B2Brazil não é usado como fonte de pesquisa (diretriz da franquia).");
    }
  }
  return out;
}

// Acesso pelos dados existentes: pessoa com autoridade confirmada para a commodity e canal profissional (nível 1),
// canal de compras publicado (nível 2), canal geral com sinal de compatibilidade (nível 3).
async function accessFacts(env, tenant, companyId, commodity) {
  const [people, channels] = await env.DB.batch([
    s(env, `SELECT a.contact_id FROM (${latestAuthoritySql("ct.tenant_id=? AND ct.company_id=?")}) a JOIN contacts c ON c.id=a.contact_id WHERE a.commodity=? AND (c.email_hash IS NOT NULL OR c.phone_encrypted IS NOT NULL)`, tenant, companyId, commodity ?? ""),
    s(env, "SELECT purpose,COUNT(*) n FROM company_channels WHERE tenant_id=? AND company_id=? AND status='published' GROUP BY purpose", tenant, companyId),
  ]);
  const by = Object.fromEntries(channels.results.map((r) => [r.purpose, r.n]));
  return { verifiedPeople: people.results.length, purchasingChannels: by.purchasing ?? 0, companyChannels: Object.values(by).reduce((a, b) => a + b, 0) };
}

export async function createAssessment(request, env, actor, rid) {
  requireRole(actor, WRITE_ROLES);
  const i = await bodyJson(request);
  const c = await loadCompany(env, actor, str(i.companyId, "empresa", 80));
  const offer = i.offerId == null ? null : await getOffer(env, actor, str(i.offerId, "oferta", 80));
  const g = guidelineFor(offer?.guideline_key ?? (i.guidelineKey == null ? "" : String(i.guidelineKey)));
  if (!offer && !g) fail(422, "offer_or_guideline_required", "Informe a oferta ou, para inteligência de mercado, a diretriz.");
  const facts = {};
  for (const k of ["product", "volume", "payment", "logistics", "regulatory"]) { const f = fact(i.facts?.[k], k); if (f) facts[k] = f; }
  // Unidade de recebimento: do cadastro quando há unidade; senão a informada (país estrangeiro). Nunca a matriz.
  let unitId = null;
  if (i.unitId != null) {
    const u = await s(env, "SELECT * FROM company_units WHERE tenant_id=? AND company_id=? AND id=?", actor.tenant_id, c.id, str(i.unitId, "unidade", 80)).first();
    if (!u) fail(404, "unit_not_found", "Unidade não encontrada nesta empresa.");
    unitId = u.id;
    facts.unit = { role: u.unit_role, country: "BR", uf: u.uf, municipality: u.municipality_name, municipalityIbge: u.municipality_ibge, source: "cadastro da unidade" };
  } else if (i.facts?.unit != null) {
    const u = i.facts.unit;
    facts.unit = { role: oneOf(u.role, ["receiving", "consumer", "headquarters", "unknown"], "papel da unidade"), country: str(u.country, "país da unidade", 2).toUpperCase(), ...(u.uf ? { uf: str(u.uf, "UF", 2).toUpperCase() } : {}), ...(u.municipality ? { municipality: str(u.municipality, "cidade", 120) } : {}), ...(u.source ? { source: str(u.source, "fonte da unidade", 500) } : {}) };
  }
  const qualification = {};
  for (const k of ["need", "specification", "volume", "destination", "commercialConditions", "interest"]) { const f = fact(i.qualification?.[k], `qualificação ${k}`); if (f) qualification[k] = f; }
  const criteria = criteriaInput(i.criteria);
  const commodity = offer?.terms.commodity ?? g?.commodity;
  const access = await accessFacts(env, actor.tenant_id, c.id, commodity);
  // Sinal de compatibilidade: evidência (ou indício) de uso da mesma commodity; outra commodity não conta.
  access.compatibilitySignals = ["confirmed", "indication"].includes(facts.product?.status) && (!facts.product.commodity || facts.product.commodity === commodity);
  const decision = decisionPath(Array.isArray(i.decisionPath) ? i.decisionPath.slice(0, 20).map((e) => ({ role: String(e?.role ?? ""), contactId: e?.contactId ?? null, source: e?.source ?? null, evidence: e?.evidence ?? null, basis: e?.basis ?? null })) : []);
  const at = now();
  const result = { ...assessFit({ offer, guideline: g, facts, criteria, qualification, access, companyName: c.legal_name, at }), decisionPath: decision, guidelineKey: g?.key ?? null, offer: offer ? { id: offer.id, code: offer.code, version: offer.version, contentHash: offer.content_hash } : null };
  const id = crypto.randomUUID();
  await commit(env, [
    s(env, "INSERT INTO offer_assessments(id,tenant_id,offer_id,guideline_key,company_id,unit_id,facts_json,criteria_json,result_json,mode,priority,stage,outcome,offer_content_hash,assessed_by,assessed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      id, actor.tenant_id, offer?.id ?? null, g?.key ?? null, c.id, unitId, JSON.stringify({ ...facts, qualification }), JSON.stringify(criteria), JSON.stringify(result), result.mode, result.priority, result.stage, result.outcome, offer?.content_hash ?? null, actor.id, at),
    auditStatement(env, actor, rid, "offer.company_assessed", "company", c.id, { assessmentId: id, offerId: offer?.id ?? null, guidelineKey: g?.key ?? null, mode: result.mode, priority: result.priority, stage: result.stage, outcome: result.outcome }),
  ]);
  return { id, companyId: c.id, ...result };
}

// Relatório sobre a última avaliação de cada empresa para a oferta (versão exata) ou para a diretriz.
export async function report(env, actor, { offerId = null, guidelineKey = null }) {
  const offer = offerId ? await getOffer(env, actor, offerId) : null;
  const g = guidelineFor(offer?.guideline_key ?? guidelineKey ?? "");
  if (!offer && !g) fail(404, "guideline_not_found", "Diretriz não encontrada.");
  const where = offer ? "a.offer_id=?" : "a.offer_id IS NULL AND a.guideline_key=?";
  const rows = (await s(env, `SELECT a.*,c.legal_name company_name FROM offer_assessments a JOIN companies c ON c.id=a.company_id
    WHERE a.tenant_id=? AND ${where} AND a.assessed_at=(SELECT MAX(x.assessed_at) FROM offer_assessments x WHERE x.tenant_id=a.tenant_id AND x.company_id=a.company_id AND x.offer_id IS a.offer_id AND x.guideline_key IS a.guideline_key)
    ORDER BY a.assessed_at`, actor.tenant_id, offer?.id ?? g.key).all()).results
    .map((r) => ({ ...r, facts: JSON.parse(r.facts_json), result: JSON.parse(r.result_json) }));
  return { offer: offer ? { id: offer.id, code: offer.code, version: offer.version } : null, guidelineKey: g?.key ?? null, ...fitReport(rows, { guideline: g }) };
}
