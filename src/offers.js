// Ofertas comerciais (ficha de diretrizes preenchida pela EAG) e avaliações de empresas por oferta.
// - Oferta: versão imutável; nova condição = nova versão (EAG-MILHO-001 v2). Avaliações antigas continuam presas à
//   versão e ao hash que as fundamentaram.
// - Validação: ação própria de gestor comercial ou Administrador (POST /api/offers/:id/validate), com usuário, papel e
//   data gravados pelo sistema, mais o responsável interno e a base declarados. Cadastrar a oferta não a valida; sem
//   validação (ou vencida, ou sem o essencial) ela só serve para inteligência de mercado.
// - Avaliação: fatos lidos do cadastro (unidade, evidências válidas, canais, autoridade verificada) e os informados por
//   uma pessoa, com fonte; regras em src/offer-fit.js. Ponto e "produto confirmado" exigem evidência registrada da
//   própria empresa para a commodity da oferta: URL ou texto sozinhos ficam como indício.
// - A prospecção guarda a versão usada (input_json) e a avaliação aponta para ela (job_id); retomadas, retentativas e
//   leituras tardias reavaliam com a mesma versão e só gravam quando algo mudou.
// O acompanhamento comercial continua no CRM da EAG; aqui não há funil nem envio.
import { bodyJson, fail, str, oneOf, requireRole, APPROVER_ROLES, WRITE_ROLES } from "./http.js";
import { statement as s, commit, auditStatement, now, product as loadProduct, company as loadCompany } from "./store.js";
import { GUIDELINES, guidelineFor, guidelinesCatalog, prohibitedSource } from "./franchise-guidelines.js";
import { assessFit, fitReport, offerMode, UNITS, decisionPath, nextStep, FILTERS } from "./offer-fit.js";
import { latestAuthoritySql } from "./contact-authority.js";
import { FRANCHISE_WEIGHTS, FRANCHISE_LEVELS } from "./scoring.js";
import { rolesByCompany } from "./company-roles.js";
import { ROLE_LABEL, STATE_LABEL } from "./commercial-roles.js";

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (text) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
const isDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const PROHIBITED_MSG = "B2Brazil não é usado como fonte de pesquisa (diretriz da franquia).";

export const guidelines = () => guidelinesCatalog();
// Diretriz da franquia para produto e mercado do Compass (national → domestic; international → export).
export const guidelineForProduct = (commodity, market) => GUIDELINES.find((g) => g.commodity === commodity && g.market === (market === "national" || market === "domestic" ? "domestic" : "export")) ?? null;

// ---------- perfil de comprador da franquia na pesquisa ----------
// Segmentos da rodada nacional pelo perfil da diretriz: o segmento existente (com regra de descoberta) é reaproveitado
// pela chave; o que não tem regra entra só com rótulo e papel (a fonte que não filtra fica registrada como limitação).
// Sem diretriz (ou aba não recebida), vale a configuração atual por commodity.
export function guidedSegments(guideline, base = {}, presets = {}) {
  const list = guideline?.buyerSegments?.filter((x) => x.key) ?? [];
  if (!list.length) return { segments: base, guided: false, withoutRules: [] };
  const segments = {}, withoutRules = [];
  for (const x of list) {
    const known = base[x.key] ?? presets[x.key];
    segments[x.key] = known ? { ...known, ...(x.role !== "consumer_processor" ? { role: x.role } : {}) } : { label: x.label, ...(x.role !== "consumer_processor" ? { role: x.role } : {}) };
    if (!segments[x.key].discovery) withoutRules.push(segments[x.key].label ?? x.label);
  }
  return { segments, guided: true, withoutRules };
}
// Papéis da diretriz para a busca internacional: grupo de consumo (processador) e/ou de comércio (atacado/importação).
export function guidedRoles(guideline) {
  const roles = new Set((guideline?.buyerSegments ?? []).map((x) => x.role));
  if (!roles.size) return null;
  return { consumer: roles.has("consumer_processor"), trade: ["importer", "trader", "distributor"].some((r) => roles.has(r)), roles: [...roles] };
}

// ---------- normalização da oferta (só o informado; nada é presumido) ----------
function quantity(v, name) {
  if (v == null) return undefined;
  if (typeof v !== "object") fail(422, "invalid_quantity", `${name}: informe { value, unit } ou { raw } pendente.`);
  const raw = v.raw == null || v.raw === "" ? undefined : str(v.raw, `${name} (texto original)`, 200);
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
    if (i[k] != null && i[k] !== "") t[k] = str(i[k], k, 1000);
  t.authorizedRegions = regions(i.authorizedRegions, "regiões autorizadas");
  t.excludedRegions = regions(i.excludedRegions, "regiões excluídas");
  if (i.origin?.raw) t.origin = { raw: str(i.origin.raw, "origem (texto)", 500), confirmed: i.origin.confirmed === true };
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
    t.payment = { status, raw: i.payment.raw == null || i.payment.raw === "" ? undefined : str(i.payment.raw, "pagamento (texto)", 300), terms: texts(i.payment.terms, "condição de pagamento", 20) };
    if (t.payment.raw === undefined) delete t.payment.raw;
    if (status === "approved" && !t.payment.terms.length) fail(422, "payment_terms_required", "Pagamento aprovado precisa das condições aprovadas.");
  }
  if (i.credit != null) t.credit = oneOf(i.credit, ["not_allowed", "allowed_with_approval", "unknown"], "operações a prazo");
  if (i.logistics != null) {
    const status = oneOf(i.logistics.status, ["approved", "pending"], "situação da logística");
    // Expressões como "sobre rodas" ficam no texto original; Incoterm só quando informado como Incoterm.
    t.logistics = { status, raw: i.logistics.raw == null || i.logistics.raw === "" ? undefined : str(i.logistics.raw, "logística (texto)", 500), modalities: texts(i.logistics.modalities, "modalidade", 20), incoterms: texts(i.logistics.incoterms, "Incoterm", 11) };
    for (const k of ["raw", "modalities", "incoterms"]) if (t.logistics[k] === undefined || (Array.isArray(t.logistics[k]) && !t.logistics[k].length)) delete t.logistics[k];
    if (status === "approved" && !t.logistics.modalities && !t.logistics.incoterms) fail(422, "logistics_required", "Logística aprovada precisa das modalidades ou dos Incoterms aprovados.");
  }
  t.documents = texts(i.documents, "documento");
  t.regulatoryRequirements = texts(i.regulatoryRequirements, "exigência regulatória");
  t.buyerProfiles = texts(i.buyerProfiles, "perfil de comprador");
  t.excludedSegments = texts(i.excludedSegments, "segmento excluído");
  t.excludedBuyers = texts(i.excludedBuyers, "comprador excluído", 200);
  for (const k of Object.keys(t)) if (t[k] === undefined || (Array.isArray(t[k]) && !t[k].length)) delete t[k];
  return t;
}

// ---------- oferta ----------
// Cadastrar (ou nova versão) é trabalho operacional; validar é ação separada de gestor ou Administrador.
export async function createOffer(request, env, actor, rid) {
  requireRole(actor, WRITE_ROLES);
  const i = await bodyJson(request);
  if (i.validatedByName != null || i.validatedAt != null || i.validation != null)
    fail(422, "validation_is_separate_action", "Cadastrar a oferta não a valida. Depois de cadastrada, a validação é registrada por gestor comercial ou Administrador (Validar oferta).");
  const code = str(i.code, "código da oferta (ex.: EAG-MILHO-001)", 60).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9-]{2,59}$/.test(code)) fail(422, "invalid_code", "Código com letras, números e hífen (ex.: EAG-MILHO-001).");
  const p = await loadProduct(env, actor.tenant_id, str(i.productId, "produto do catálogo", 80));
  const terms = { ...normalizeTerms(i), commodity: p.commodity };
  // Diretriz: a informada ou a do produto e mercado (configuração única por produto e mercado).
  const g = i.guidelineKey ? guidelineFor(String(i.guidelineKey)) : terms.market ? guidelineForProduct(p.commodity, terms.market) : null;
  if (i.guidelineKey && !g) fail(422, "guideline_not_found", "Diretriz não encontrada.");
  // Etanol carburante e álcool neutro/industrial não se misturam: o produto precisa ser da commodity da diretriz.
  if (g && g.commodity !== p.commodity) fail(422, "guideline_product_mismatch", `A diretriz ${g.tab} é de ${g.commodity}; o produto é de ${p.commodity}.`);
  if (g?.excludedProductIds?.includes(p.id)) fail(422, "guideline_product_excluded", `O produto ${p.variant_name} não é substituto na diretriz ${g.tab}.`);
  if (g && terms.market && terms.market !== g.market) fail(422, "guideline_market_mismatch", "Mercado diferente do da diretriz.");
  const validUntil = i.validUntil == null || i.validUntil === "" ? null : isDate(i.validUntil) ? i.validUntil : fail(422, "invalid_date", "Vigência no formato AAAA-MM-DD.");
  const last = await s(env, "SELECT MAX(version) v FROM commercial_offers WHERE tenant_id=? AND code=?", actor.tenant_id, code).first();
  const prev = last?.v ? await s(env, "SELECT product_id FROM commercial_offers WHERE tenant_id=? AND code=? AND version=?", actor.tenant_id, code, last.v).first() : null;
  if (prev && prev.product_id !== p.id) fail(422, "offer_code_product_mismatch", "Este código já pertence a outro produto; use outro código.");
  const version = (last?.v ?? 0) + 1;
  const hash = await sha256(JSON.stringify({ code, version, productId: p.id, guidelineKey: g?.key ?? null, terms, validUntil }));
  const id = crypto.randomUUID(), at = now();
  await commit(env, [
    s(env, "INSERT INTO commercial_offers(id,tenant_id,code,version,product_id,guideline_key,market,terms_json,valid_until,validated_by_name,validated_at,content_hash,recorded_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,NULL,NULL,?,?,?)",
      id, actor.tenant_id, code, version, p.id, g?.key ?? null, terms.market ?? null, JSON.stringify(terms), validUntil, hash, actor.id, at),
    auditStatement(env, actor, rid, "offer.version_created", "commercial_offer", id, { code, version, contentHash: hash }),
  ]);
  return getOffer(env, actor, id);
}

export async function validateOffer(request, env, actor, rid, id) {
  requireRole(actor, APPROVER_ROLES);
  const i = await bodyJson(request);
  if (i.confirm !== true) fail(422, "confirmation_required", "Confirme que as condições desta versão foram validadas pela EAG.");
  const o = await loadOffer(env, actor.tenant_id, id);
  if (o.validation) fail(409, "offer_already_validated", "Esta versão já foi validada; condição nova pede nova versão.");
  const at = now();
  // O essencial precisa existir antes da validação (a validação não completa a oferta).
  const m = offerMode({ ...o, validation: { validated_at: at } }, at);
  if (m.mode !== "offer_linked") fail(422, "offer_incomplete", `A oferta não pode ser validada: ${m.reasons.join("; ")}.`, { reasons: m.reasons });
  const responsible = str(i.responsibleName, "responsável interno da EAG", 120);
  const basis = str(i.basis, "base da validação (ex.: e-mail do fornecedor de 17/11)", 500);
  await commit(env, [
    s(env, "INSERT INTO offer_validations(id,tenant_id,offer_id,validated_by,validated_role,responsible_name,basis,validated_at) VALUES (?,?,?,?,?,?,?,?)", crypto.randomUUID(), actor.tenant_id, o.id, actor.id, actor.role, responsible, basis, at),
    auditStatement(env, actor, rid, "offer.validated", "commercial_offer", o.id, { code: o.code, version: o.version, contentHash: o.content_hash, basis }),
  ]);
  return getOffer(env, actor, id);
}

const offerRow = (r) => (r ? { ...r, terms: JSON.parse(r.terms_json) } : null);
// Oferta com a validação registrada (ou null). Nunca usa o nome digitado no cadastro como validação.
export async function loadOffer(env, tenant, id) {
  const r = offerRow(await s(env, "SELECT * FROM commercial_offers WHERE tenant_id=? AND id=?", tenant, id).first());
  if (!r) fail(404, "offer_not_found", "Oferta não encontrada.");
  const v = await s(env, "SELECT v.validated_by,v.validated_role,v.responsible_name,v.basis,v.validated_at,u.display_name FROM offer_validations v LEFT JOIN users u ON u.id=v.validated_by WHERE v.tenant_id=? AND v.offer_id=?", tenant, id).first();
  return { ...r, validation: v ?? null };
}
export async function getOffer(env, actor, id) {
  const r = await loadOffer(env, actor.tenant_id, id);
  const versions = (await s(env, "SELECT o.id,o.version,o.created_at,o.content_hash,(SELECT 1 FROM offer_validations v WHERE v.offer_id=o.id) validated FROM commercial_offers o WHERE o.tenant_id=? AND o.code=? ORDER BY o.version", actor.tenant_id, r.code).all()).results;
  return { ...r, status: offerMode(r, now()), versions: versions.map((v) => ({ ...v, validated: !!v.validated })), latest: versions.at(-1).id === r.id, guideline: summaryOf(guidelineFor(r.guideline_key ?? "")) };
}
// Todas as versões (a pessoa escolhe a versão), filtradas por produto e mercado do Compass.
export async function listOffers(env, actor, { productId = null, market = null } = {}) {
  const want = market === "national" ? "domestic" : market === "international" ? "export" : market;
  const rows = (await s(env, "SELECT o.*,v.validated_at v_at,v.responsible_name v_name,v.validated_role v_role FROM commercial_offers o LEFT JOIN offer_validations v ON v.offer_id=o.id WHERE o.tenant_id=? AND (? IS NULL OR o.product_id=?) AND (? IS NULL OR o.market=?) ORDER BY o.code, o.version DESC", actor.tenant_id, productId, productId, want, want).all()).results;
  const at = now();
  return {
    items: rows.map((r) => {
      const o = { ...offerRow(r), validation: r.v_at ? { validated_at: r.v_at, responsible_name: r.v_name, validated_role: r.v_role } : null };
      for (const k of ["v_at", "v_name", "v_role", "terms_json"]) delete o[k];
      return { ...o, status: offerMode(o, at) };
    }),
  };
}
// Resumo da diretriz para a tela (o que veio e o que falta).
function summaryOf(g) {
  if (!g) return null;
  return { key: g.key, tab: g.tab, product: g.product, market: g.market, detail: g.detail, detailNote: g.detailNote ?? null, minimum: g.minimum?.raw ?? g.summary?.minimum ?? null, payment: g.payment?.raw ?? null, presentation: g.presentation ?? null, origin: g.origin?.raw ?? null, buyerProfile: g.buyerProfile ?? null, proposalCriteria: g.proposalCriteria ?? null, where: g.summary?.where ?? null };
}

// Lugares da diretriz em ordem de foco (principal, depois complementar), com o que a oferta autoriza ou exclui.
// Município é resolvido no cadastro do IBGE; área (polo, região metropolitana) fica como texto, sem virar município.
export async function focus(env, actor, { productId, market, offerId = null }) {
  const p = await loadProduct(env, actor.tenant_id, str(productId, "produto", 80));
  const offer = offerId ? await loadOffer(env, actor.tenant_id, offerId) : null;
  const g = offer?.guideline_key ? guidelineFor(offer.guideline_key) : guidelineForProduct(p.commodity, market);
  if (!g?.regions) return { guideline: summaryOf(g), places: [], note: g ? (g.detailNote ?? "Diretriz sem regiões detalhadas.") : "Sem diretriz da franquia para este produto e mercado." };
  const terms = offer?.terms ?? {};
  const places = [];
  for (const focusKey of ["principal", "complementar"])
    for (const r of g.regions.filter((x) => x.focus === focusKey))
      for (const pl of r.places) {
        let ibge = null;
        if (pl.kind === "municipality") {
          const m = await s(env, "SELECT ibge_code FROM municipalities WHERE uf=? AND name_normalized=?", pl.uf, normName(pl.raw)).first();
          ibge = m?.ibge_code ?? null;
        }
        const code = pl.kind === "country" ? pl.iso2 : pl.uf;
        const hit = (list) => (list ?? []).some((x) => (x.kind === "country" && x.code === pl.iso2) || (x.kind === "uf" && x.code === pl.uf) || (x.kind === "municipality" && ibge && String(x.code) === String(ibge)));
        places.push({ focus: focusKey, region: r.region, kind: pl.kind, label: pl.raw, uf: pl.uf ?? null, iso2: pl.iso2 ?? null, ibge, note: pl.note ?? null, buyers: r.buyers, code,
          authorized: offer ? (hit(terms.excludedRegions) ? false : terms.authorizedRegions?.length ? hit(terms.authorizedRegions) : null) : null });
      }
  return { guideline: summaryOf(g), places, note: "Polos e países da diretriz orientam a busca; não comprovam fornecimento nem autorizam destino." };
}
const normName = (x) => String(x ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Antes de qualquer consulta externa: a localização da pesquisa precisa estar nos destinos autorizados da oferta
// validada (e fora dos excluídos). Sem oferta válida, a pesquisa segue como inteligência de mercado.
export function checkSearchScope(offer, market, location, at = now()) {
  const m = offerMode(offer, at);
  if (m.mode !== "offer_linked") return m;
  const t = offer.terms;
  if ((market === "national") !== (t.market === "domestic")) fail(422, "offer_market_mismatch", "A oferta é de outro mercado.");
  const hit = (list) => (list ?? []).some((r) => (market === "national" ? (r.kind === "uf" && r.code === location.region) || (r.kind === "municipality" && String(r.code) === String(location.municipalityCode ?? "")) : r.kind === "country" && r.code === location.iso2));
  if (hit(t.excludedRegions)) fail(422, "offer_region_excluded", "O local escolhido está numa região excluída pela oferta.");
  if (!hit(t.authorizedRegions)) fail(422, "offer_region_not_authorized", "O local escolhido está fora dos destinos autorizados pela oferta (a região não é ampliada automaticamente).");
  return m;
}

// ---------- evidência que sustenta fato ou ponto ----------
// Só evidência registrada no Compass, válida, da própria empresa e, quando tem produto, da commodity avaliada.
async function supportingEvidence(env, tenant, companyId, evidenceId, commodity) {
  if (!evidenceId) return { ok: false, reason: "sem evidência registrada (URL ou texto sozinhos ficam como indício)" };
  const e = await s(env, "SELECT e.id,e.company_id,e.validation_status,e.source_url,e.reference,e.fact_date,e.consulted_at,p.commodity FROM evidence e LEFT JOIN products p ON p.id=e.product_id WHERE e.tenant_id=? AND e.id=?", tenant, String(evidenceId)).first();
  if (!e || e.company_id !== companyId) return { ok: false, reason: "evidência não é desta empresa" };
  if (e.validation_status !== "valid") return { ok: false, reason: "evidência ainda não validada" };
  if (e.commodity && commodity && e.commodity !== commodity) return { ok: false, reason: `evidência de ${e.commodity}, não de ${commodity}` };
  if (prohibitedSource(e.source_url)) return { ok: false, reason: PROHIBITED_MSG };
  return { ok: true, evidenceId: e.id, source: e.source_url ?? e.reference, date: e.fact_date ?? e.consulted_at?.slice(0, 10), productScoped: !!e.commodity };
}

// ---------- fatos informados pela pessoa ----------
const STATUSES = ["confirmed", "indication", "estimate", "not_found", "incompatible", "verified", "impediment", "not_verified", "check_failed"];
function fact(v, name) {
  if (v == null) return undefined;
  if (typeof v !== "object") fail(422, "invalid_fact", `${name}: objeto com situação e fonte.`);
  const out = { status: oneOf(v.status, STATUSES, `${name} (situação)`) };
  if (v.source != null && v.source !== "") {
    out.source = str(v.source, `${name} (fonte)`, 500);
    if (prohibitedSource(out.source)) fail(422, "prohibited_source", PROHIBITED_MSG);
  }
  if (v.evidenceId != null) out.evidenceId = str(v.evidenceId, `${name} (evidência)`, 80);
  if (v.checkedAt != null && v.checkedAt !== "") out.checkedAt = isDate(String(v.checkedAt).slice(0, 10)) ? String(v.checkedAt).slice(0, 10) : fail(422, "invalid_date", `${name}: data da verificação.`);
  for (const k of ["note", "requires", "term", "commodity"]) if (v[k] != null && v[k] !== "") out[k] = str(v[k], `${name} (${k})`, 500);
  if (v.perOperation != null) out.perOperation = quantity(v.perOperation, `${name} (por operação)`)?.quantity;
  if ((out.status === "confirmed" || out.status === "incompatible" || out.status === "impediment" || out.status === "verified") && !out.source && !out.evidenceId)
    fail(422, "source_required", `${name}: informação confirmada precisa da fonte.`);
  return out;
}
function criteriaInput(c = {}) {
  const out = {};
  for (const k of Object.keys(FRANCHISE_WEIGHTS)) {
    const v = c[k];
    if (v == null) continue;
    out[k] = { level: oneOf(v.level, FRANCHISE_LEVELS, `critério ${k}`) };
    if (v.evidenceId != null) out[k].evidenceId = str(v.evidenceId, `critério ${k} (evidência)`, 80);
    if (v.source != null && v.source !== "") {
      out[k].source = str(v.source, `critério ${k} (fonte)`, 500);
      if (prohibitedSource(out[k].source)) fail(422, "prohibited_source", PROHIBITED_MSG);
    }
  }
  return out;
}
// Critérios que precisam de evidência com produto (sustentam a commodity); os demais aceitam evidência da empresa.
const PRODUCT_CRITERIA = new Set(["productEvidence", "volumeRecurrence", "currentSignals"]);

// ---------- fatos lidos do cadastro (sem consulta externa) ----------
async function derived(env, tenant, company, commodity, hint = {}) {
  const [units, evs, people, channels] = await env.DB.batch([
    s(env, "SELECT id,unit_role,uf,municipality_name,municipality_ibge,source_label FROM company_units WHERE tenant_id=? AND company_id=? ORDER BY CASE unit_role WHEN 'receiving' THEN 0 WHEN 'consumer' THEN 1 WHEN 'unknown' THEN 2 ELSE 3 END, created_at LIMIT 20", tenant, company.id),
    s(env, "SELECT e.id,e.validation_status,e.source_url,e.reference,e.fact_date,e.consulted_at FROM evidence e JOIN products p ON p.id=e.product_id WHERE e.tenant_id=? AND e.company_id=? AND e.category='business' AND p.commodity=? AND e.validation_status IN ('valid','pending') ORDER BY e.validation_status='valid' DESC, e.consulted_at DESC LIMIT 5", tenant, company.id, commodity ?? ""),
    s(env, `SELECT a.contact_id FROM (${latestAuthoritySql("ct.tenant_id=? AND ct.company_id=?")}) a JOIN contacts c ON c.id=a.contact_id WHERE a.commodity=? AND (c.email_hash IS NOT NULL OR c.phone_encrypted IS NOT NULL)`, tenant, company.id, commodity ?? ""),
    s(env, "SELECT purpose,COUNT(*) n FROM company_channels WHERE tenant_id=? AND company_id=? AND status='published' GROUP BY purpose", tenant, company.id),
  ]);
  const facts = {}, criteria = {};
  // Unidade: a de recebimento (ou consumidora) quando marcada; senão o estabelecimento conhecido, com papel a confirmar.
  const u = units.results[0];
  if (u) facts.unit = { unitId: u.id, role: u.unit_role, country: "BR", uf: u.uf, municipality: u.municipality_name, municipalityIbge: u.municipality_ibge, source: u.source_label };
  else if (company.country_code) facts.unit = { role: "unknown", country: company.country_code, source: "país do cadastro da empresa (unidade de recebimento a identificar)" };
  // Produto: evidência válida da commodity confirma; pendente, uso registrado na rodada ou atividade compatível são indício.
  const valid = evs.results.find((e) => e.validation_status === "valid");
  if (valid) {
    facts.product = { status: "confirmed", commodity, evidenceId: valid.id, source: valid.source_url ?? valid.reference, checkedAt: (valid.fact_date ?? valid.consulted_at)?.slice(0, 10) };
    criteria.productEvidence = { level: "confirmed", evidenceId: valid.id, source: valid.source_url ?? valid.reference };
  } else if (hint.use === "proved" && hint.useSource) {
    // Uso comprovado pela rodada em fonte própria da empresa (texto do site com a commodity): é da empresa e da
    // commodity, mas ainda não validado por uma pessoa → indício forte, sem pontos comprovados.
    facts.product = { status: "indication", commodity, source: hint.useSource, note: "uso da commodity comprovado em fonte própria pela rodada; validação pendente" };
    criteria.productEvidence = { level: "indication", source: hint.useSource };
  } else if (evs.results.length || hint.use === "indication" || hint.use === "proved") {
    facts.product = { status: "indication", commodity, source: evs.results[0]?.source_url ?? hint.useSource ?? "atividade compatível registrada", note: "indício (atividade ou evidência pendente); não comprova compra" };
    criteria.productEvidence = { level: "indication" };
  }
  const by = Object.fromEntries(channels.results.map((r) => [r.purpose, r.n]));
  const access = { verifiedPeople: people.results.length, purchasingChannels: by.purchasing ?? 0, companyChannels: Object.values(by).reduce((a, b) => a + b, 0) };
  access.compatibilitySignals = ["confirmed", "indication"].includes(facts.product?.status);
  if (access.verifiedPeople) criteria.purchasingAccess = { level: "confirmed", source: "autoridade de compra verificada e registrada no Compass" };
  else if (access.purchasingChannels || access.companyChannels) criteria.purchasingAccess = { level: "indication", source: "canal publicado (não confirma quem decide)" };
  return { facts, criteria, access };
}

// Rebaixa para indício o "confirmado" que não tem evidência da empresa para a commodity.
async function checkedCriteria(env, tenant, companyId, commodity, criteria) {
  const out = {};
  for (const [k, v] of Object.entries(criteria)) {
    if (v.level !== "confirmed") { out[k] = v; continue; }
    if (k === "purchasingAccess" && v.source === "autoridade de compra verificada e registrada no Compass") { out[k] = v; continue; }
    const ev = await supportingEvidence(env, tenant, companyId, v.evidenceId, commodity);
    if (ev.ok && (!PRODUCT_CRITERIA.has(k) || ev.productScoped)) out[k] = { level: "confirmed", evidenceId: ev.evidenceId, source: ev.source };
    else out[k] = { level: "indication", source: v.source ?? null, note: ev.ok ? "evidência sem produto não sustenta este critério" : ev.reason };
  }
  return out;
}
async function checkedProduct(env, tenant, companyId, commodity, f) {
  if (!f || f.status !== "confirmed") return f;
  const ev = await supportingEvidence(env, tenant, companyId, f.evidenceId, commodity);
  if (ev.ok && ev.productScoped) return { ...f, source: ev.source, checkedAt: ev.date };
  return { ...f, status: "indication", note: ev.ok ? "evidência sem produto não confirma a commodity" : ev.reason };
}

// ---------- avaliação ----------
// Núcleo único: tela da empresa, prospecção (relatório) e leitura tardia passam por aqui. Recalcula a partir do cadastro,
// mantém o que a pessoa informou para esta oferta (mesmo código, qualquer versão) e grava só se o conteúdo mudou.
export async function assessCompany(env, actor, rid, { offer = null, guideline = null, companyId, jobId = null, manual = null, hint = {}, at = now() }) {
  const c = await s(env, "SELECT id,legal_name,country_code FROM companies WHERE tenant_id=? AND id=?", actor.tenant_id, companyId).first();
  if (!c) fail(404, "company_not_found", "Empresa não encontrada.");
  const g = guideline ?? guidelineFor(offer?.guideline_key ?? "");
  const commodity = offer?.terms.commodity ?? g?.commodity;
  // Informação registrada por pessoa: a desta chamada ou a última para a mesma oferta (código) ou a mesma diretriz.
  let person = manual;
  if (!person) {
    const prev = offer
      ? await s(env, "SELECT a.facts_json FROM offer_assessments a JOIN commercial_offers o ON o.id=a.offer_id WHERE a.tenant_id=? AND a.company_id=? AND o.code=? ORDER BY a.rowid DESC LIMIT 1", actor.tenant_id, c.id, offer.code).first()
      : await s(env, "SELECT facts_json FROM offer_assessments WHERE tenant_id=? AND company_id=? AND offer_id IS NULL AND guideline_key=? ORDER BY rowid DESC LIMIT 1", actor.tenant_id, c.id, g?.key ?? "").first();
    person = prev ? JSON.parse(prev.facts_json).manual ?? null : null;
  }
  const d = await derived(env, actor.tenant_id, c, commodity, hint);
  const facts = { ...d.facts };
  for (const k of ["volume", "payment", "logistics", "regulatory"]) if (person?.facts?.[k]) facts[k] = person.facts[k];
  if (person?.facts?.product) facts.product = await checkedProduct(env, actor.tenant_id, c.id, commodity, person.facts.product);
  if (person?.facts?.unit) facts.unit = person.facts.unit;
  const criteria = await checkedCriteria(env, actor.tenant_id, c.id, commodity, { ...d.criteria, ...(person?.criteria ?? {}) });
  const qualification = person?.qualification ?? {};
  const fit = assessFit({ offer, guideline: g, facts, criteria, qualification, access: d.access, companyName: c.legal_name, at });
  const result = { ...fit, nextStep: nextStep(fit), decisionPath: decisionPath(person?.decisionPath ?? []), guidelineKey: g?.key ?? null, offer: offer ? { id: offer.id, code: offer.code, version: offer.version, contentHash: offer.content_hash } : null };
  const factsJson = JSON.stringify({ ...facts, qualification, ...(person ? { manual: person } : {}) });
  const criteriaJson = JSON.stringify(criteria);
  const stable = JSON.stringify({ ...result, modeReasons: result.modeReasons });
  const hash = await sha256(`${offer?.id ?? ""}|${g?.key ?? ""}|${factsJson}|${criteriaJson}|${stable}`);
  const last = await s(env, "SELECT id,content_hash,job_id FROM offer_assessments WHERE tenant_id=? AND company_id=? AND offer_id IS ? AND guideline_key IS ? ORDER BY rowid DESC LIMIT 1", actor.tenant_id, c.id, offer?.id ?? null, g?.key ?? null).first();
  // Mesmo conteúdo já gravado (retomada, retentativa, reexecução do relatório): nada é gravado de novo.
  if (last?.content_hash === hash && !manual) return { id: last.id, companyId: c.id, companyName: c.legal_name, unchanged: true, ...result };
  const id = crypto.randomUUID();
  await commit(env, [
    s(env, "INSERT INTO offer_assessments(id,tenant_id,offer_id,guideline_key,company_id,unit_id,facts_json,criteria_json,result_json,mode,priority,stage,outcome,offer_content_hash,assessed_by,assessed_at,job_id,content_hash) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      id, actor.tenant_id, offer?.id ?? null, g?.key ?? null, c.id, facts.unit?.unitId ?? null, factsJson, criteriaJson, JSON.stringify(result), result.mode, result.priority, result.stage, result.outcome, offer?.content_hash ?? null, actor.id, at, jobId, hash),
    auditStatement(env, actor, rid, "offer.company_assessed", "company", c.id, { assessmentId: id, offerId: offer?.id ?? null, guidelineKey: g?.key ?? null, jobId, mode: result.mode, priority: result.priority, stage: result.stage, outcome: result.outcome, byPerson: !!manual }),
  ]);
  return { id, companyId: c.id, companyName: c.legal_name, unchanged: false, ...result };
}

// Avaliação registrada por uma pessoa (tela da empresa ou da prospecção): fatos com fonte para esta oferta.
export async function createAssessment(request, env, actor, rid) {
  requireRole(actor, WRITE_ROLES);
  const i = await bodyJson(request);
  const c = await loadCompany(env, actor, str(i.companyId, "empresa", 80));
  let offer = i.offerId == null ? null : await loadOffer(env, actor.tenant_id, str(i.offerId, "oferta", 80));
  let jobId = null, g = null;
  if (i.jobId != null) {
    // Na tela da prospecção: a versão é a que a prospecção guardou, nunca a mais nova.
    const j = await s(env, "SELECT id,input_json FROM prospect_jobs WHERE tenant_id=? AND id=?", actor.tenant_id, str(i.jobId, "prospecção", 80)).first();
    if (!j) fail(404, "job_not_found", "Prospecção não encontrada.");
    const ctx = await jobOfferContext(env, actor.tenant_id, JSON.parse(j.input_json));
    offer = ctx.offer; g = ctx.guideline; jobId = j.id;
  }
  g ??= guidelineFor(offer?.guideline_key ?? (i.guidelineKey == null ? "" : String(i.guidelineKey)));
  if (!offer && !g) fail(422, "offer_or_guideline_required", "Informe a oferta ou, para inteligência de mercado, a diretriz.");
  const facts = {};
  for (const k of ["product", "volume", "payment", "logistics", "regulatory"]) { const f = fact(i.facts?.[k], k); if (f) facts[k] = f; }
  if (i.unitId != null) {
    const u = await s(env, "SELECT * FROM company_units WHERE tenant_id=? AND company_id=? AND id=?", actor.tenant_id, c.id, str(i.unitId, "unidade", 80)).first();
    if (!u) fail(404, "unit_not_found", "Unidade não encontrada nesta empresa.");
    facts.unit = { unitId: u.id, role: u.unit_role, country: "BR", uf: u.uf, municipality: u.municipality_name, municipalityIbge: u.municipality_ibge, source: "cadastro da unidade" };
  } else if (i.facts?.unit != null) {
    const u = i.facts.unit;
    facts.unit = { role: oneOf(u.role, ["receiving", "consumer", "headquarters", "unknown"], "papel da unidade"), country: str(u.country, "país da unidade", 2).toUpperCase(), ...(u.uf ? { uf: str(u.uf, "UF", 2).toUpperCase() } : {}), ...(u.municipality ? { municipality: str(u.municipality, "cidade", 120) } : {}), ...(u.source ? { source: str(u.source, "fonte da unidade", 500) } : {}) };
    if (["receiving", "consumer"].includes(facts.unit.role) && !facts.unit.source) fail(422, "source_required", "Unidade de recebimento informada precisa da fonte.");
  }
  const qualification = {};
  for (const k of ["need", "specification", "volume", "destination", "commercialConditions", "interest"]) { const f = fact(i.qualification?.[k], `qualificação ${k}`); if (f) qualification[k] = f; }
  const decisionPathIn = Array.isArray(i.decisionPath) ? i.decisionPath.slice(0, 20).map((e) => ({ role: String(e?.role ?? ""), contactId: e?.contactId ?? null, source: e?.source ?? null, evidence: e?.evidence ?? null, basis: e?.basis ?? null })) : [];
  // O que a pessoa informou agora soma ao que já tinha informado para esta oferta (campo a campo).
  const prev = offer
    ? await s(env, "SELECT a.facts_json FROM offer_assessments a JOIN commercial_offers o ON o.id=a.offer_id WHERE a.tenant_id=? AND a.company_id=? AND o.code=? ORDER BY a.rowid DESC LIMIT 1", actor.tenant_id, c.id, offer.code).first()
    : await s(env, "SELECT facts_json FROM offer_assessments WHERE tenant_id=? AND company_id=? AND offer_id IS NULL AND guideline_key=? ORDER BY rowid DESC LIMIT 1", actor.tenant_id, c.id, g.key).first();
  const old = prev ? JSON.parse(prev.facts_json).manual ?? {} : {};
  const manual = {
    facts: { ...(old.facts ?? {}), ...facts },
    criteria: { ...(old.criteria ?? {}), ...criteriaInput(i.criteria) },
    qualification: { ...(old.qualification ?? {}), ...qualification },
    decisionPath: decisionPathIn.length ? decisionPathIn : old.decisionPath ?? [],
    recordedBy: actor.id, recordedAt: now(),
  };
  return assessCompany(env, actor, rid, { offer, guideline: g, companyId: c.id, jobId, manual });
}

// Unidade de recebimento confirmada por uma pessoa, com fonte (auditoria). A matriz não substitui a unidade.
export async function markReceivingUnit(request, env, actor, rid, companyId, unitId) {
  requireRole(actor, WRITE_ROLES);
  const i = await bodyJson(request);
  const source = str(i.source, "fonte que indica a unidade de recebimento", 500);
  if (prohibitedSource(source)) fail(422, "prohibited_source", PROHIBITED_MSG);
  const u = await s(env, "SELECT id,unit_role FROM company_units WHERE tenant_id=? AND company_id=? AND id=?", actor.tenant_id, companyId, unitId).first();
  if (!u) fail(404, "unit_not_found", "Unidade não encontrada nesta empresa.");
  if (u.unit_role === "receiving") return { unitId: u.id, role: "receiving", unchanged: true };
  await commit(env, [
    s(env, "UPDATE company_units SET unit_role='receiving',revision=revision+1,updated_at=? WHERE id=?", now(), u.id),
    auditStatement(env, actor, rid, "company_unit.receiving_marked", "company", companyId, { unitId: u.id, previousRole: u.unit_role, source }),
  ]);
  return { unitId: u.id, role: "receiving", unchanged: false };
}

// Contexto da prospecção: a versão guardada na criação (nunca a mais nova) e a diretriz.
export async function jobOfferContext(env, tenant, input) {
  const offer = input?.offer?.id ? await loadOffer(env, tenant, input.offer.id).catch(() => null) : null;
  const guideline = guidelineFor(offer?.guideline_key ?? input?.guidelineKey ?? "");
  return { offer, guideline };
}
// Avaliação das empresas de uma prospecção (etapa de relatório). Sem consulta externa; grava só o que mudou.
export async function assessJobCompanies(env, actor, rid, job, companies, at = now()) {
  const input = typeof job.input_json === "string" ? JSON.parse(job.input_json) : job.input ?? {};
  const { offer, guideline } = await jobOfferContext(env, actor.tenant_id, input);
  if (!offer && !guideline) return null;
  const items = [];
  let written = 0;
  for (const x of companies.slice(0, 200)) {
    const r = await assessCompany(env, actor, rid, { offer, guideline, companyId: x.companyId, jobId: job.id, hint: x.hint ?? {}, at });
    if (!r.unchanged) written++;
    items.push(fitItem(r, x));
  }
  return { mode: offerMode(offer, at).mode, offer: input.offer ?? null, guidelineKey: guideline?.key ?? null, items, written, assessedAt: at };
}
function fitItem(r, x = {}) {
  return { assessmentId: r.id, companyId: r.companyId, name: r.companyName ?? x.name, outcome: r.outcome, recommendable: r.recommendable, priority: r.priority, priorityReason: r.priorityReason, stage: r.stage, nextStep: r.nextStep, complianceHold: r.complianceHold, focus: r.guidelineFocus, score: { min: r.score.scoreMin, max: r.score.scoreMax }, access: r.access.label, filters: Object.fromEntries(FILTERS.map((k) => [k, r.filters[k].state])) };
}
// Leitura de site que chegou depois (pessoas, canais): reavalia a empresa para cada prospecção que pediu, com a
// versão de oferta guardada nela. Prospecção sem oferta nem diretriz: nada a fazer.
export async function reassessAfterArrival(env, actor, rid, companyId, requesters = []) {
  let n = 0;
  for (const jobId of [...new Set(requesters)].slice(0, 20)) {
    const j = await s(env, "SELECT id,input_json FROM prospect_jobs WHERE tenant_id=? AND id=?", actor.tenant_id, jobId).first();
    if (!j) continue;
    const { offer, guideline } = await jobOfferContext(env, actor.tenant_id, JSON.parse(j.input_json));
    if (!offer && !guideline) continue;
    const r = await assessCompany(env, actor, rid, { offer, guideline, companyId, jobId: j.id });
    if (!r.unchanged) n++;
  }
  return n;
}
// Situação atual das avaliações de uma prospecção (para a tela): última por empresa nesta oferta, com a situação de
// hoje da oferta (vencida aparece como vencida, sem apagar o histórico).
export async function jobFit(env, actor, job, at = now()) {
  const input = typeof job.input_json === "string" ? JSON.parse(job.input_json) : job.input ?? {};
  const { offer, guideline } = await jobOfferContext(env, actor.tenant_id, input);
  if (!offer && !guideline) return null;
  // Empresas desta prospecção: as avaliadas no relatório (inclusive reaproveitadas sem mudança, que não regravam) e as
  // avaliadas por uma pessoa na tela dela. Para cada uma, a última avaliação na versão guardada.
  const summary = typeof job.summary_json === "string" ? JSON.parse(job.summary_json || "null") : job.summary ?? null;
  const ids = new Set(summary?.offerFit?.companyIds ?? []);
  for (const r of (await s(env, "SELECT DISTINCT company_id FROM offer_assessments WHERE tenant_id=? AND job_id=?", actor.tenant_id, job.id).all()).results) ids.add(r.company_id);
  const list = [...ids].slice(0, 200);
  const rows = [];
  for (let k = 0; k < list.length; k += 80) {
    const part = list.slice(k, k + 80);
    rows.push(...(await s(env, `SELECT a.*,c.legal_name FROM offer_assessments a JOIN companies c ON c.id=a.company_id WHERE a.tenant_id=? AND a.company_id IN (${part.map(() => "?").join(",")})
      AND a.offer_id IS ? AND a.guideline_key IS ?
      AND a.rowid=(SELECT x.rowid FROM offer_assessments x WHERE x.tenant_id=a.tenant_id AND x.company_id=a.company_id AND x.offer_id IS a.offer_id AND x.guideline_key IS a.guideline_key ORDER BY x.rowid DESC LIMIT 1)`, actor.tenant_id, ...part, offer?.id ?? null, guideline?.key ?? null).all()).results);
  }
  rows.sort((x, y) => x.priority.localeCompare(y.priority) || x.assessed_at.localeCompare(y.assessed_at));
  const commodity = offer?.terms.commodity ?? guideline?.commodity;
  const rolesMap = rows.length ? await rolesByCompany(env, actor.tenant_id, rows.map((r) => r.company_id), commodity) : new Map();
  const rolesOf = (id) => { const c = rolesMap.get(id); return c ? { unknown: !!c.unknown, list: (c.roles ?? []).map((x) => ({ role: x.role, label: ROLE_LABEL[x.role] ?? x.role, state: STATE_LABEL[x.state] ?? x.state })) } : { unknown: true, list: [] }; };
  const items = rows.map((r) => {
    const res = JSON.parse(r.result_json), f = JSON.parse(r.facts_json), cr = JSON.parse(r.criteria_json);
    return { ...fitItem({ ...res, id: r.id, companyId: r.company_id, companyName: r.legal_name }), roles: rolesOf(r.company_id), assessedAt: r.assessed_at, unit: f.unit ?? null, filtersDetail: res.filters, scoreDetail: res.score.components, exclusion: res.exclusion, criteria: cr, facts: { product: f.product ?? null, volume: f.volume ?? null, payment: f.payment ?? null, logistics: f.logistics ?? null, regulatory: f.regulatory ?? null }, decisionPath: res.decisionPath, missing: res.missing ?? [], modeAtAssessment: res.mode, modeReasons: res.modeReasons };
  });
  return {
    offer: offer ? { id: offer.id, code: offer.code, version: offer.version, status: offerMode(offer, at), terms: offer.terms, validation: offer.validation, validUntil: offer.valid_until } : null,
    pinned: input.offer ?? null,
    mode: input.mode ?? (offer ? "offer_linked" : "market_intelligence"),
    guideline: summaryOf(guideline),
    buyerSegments: guideline?.buyerSegments ?? [],
    coverage: summary?.offerFit?.coverage ?? null,
    unknownRole: summary?.offerFit?.unknownRole ?? null,
    items,
    note: "Prioridade e estágio são separados; contato encontrado não autoriza envio. A empresa incompatível com esta oferta continua no cadastro.",
  };
}

// Relatório sobre a última avaliação de cada empresa para a oferta (versão exata) ou para a diretriz.
export async function report(env, actor, { offerId = null, guidelineKey = null }) {
  const offer = offerId ? await loadOffer(env, actor.tenant_id, offerId) : null;
  const g = guidelineFor(offer?.guideline_key ?? guidelineKey ?? "");
  if (!offer && !g) fail(404, "guideline_not_found", "Diretriz não encontrada.");
  const where = offer ? "a.offer_id=?" : "a.offer_id IS NULL AND a.guideline_key=?";
  const rows = (await s(env, `SELECT a.*,c.legal_name company_name FROM offer_assessments a JOIN companies c ON c.id=a.company_id
    WHERE a.tenant_id=? AND ${where} AND a.rowid=(SELECT x.rowid FROM offer_assessments x WHERE x.tenant_id=a.tenant_id AND x.company_id=a.company_id AND x.offer_id IS a.offer_id AND x.guideline_key IS a.guideline_key ORDER BY x.rowid DESC LIMIT 1)
    ORDER BY a.assessed_at`, actor.tenant_id, offer?.id ?? g.key).all()).results
    .map((r) => ({ ...r, facts: JSON.parse(r.facts_json), result: JSON.parse(r.result_json) }));
  return { offer: offer ? { id: offer.id, code: offer.code, version: offer.version } : null, guidelineKey: g?.key ?? null, ...fitReport(rows, { guideline: g }) };
}
// Avaliações da empresa em todas as ofertas e diretrizes (tela da empresa): a última de cada uma.
export async function companyAssessments(env, actor, companyId) {
  const rows = (await s(env, `SELECT a.*,o.code,o.version FROM offer_assessments a LEFT JOIN commercial_offers o ON o.id=a.offer_id WHERE a.tenant_id=? AND a.company_id=?
    AND a.rowid=(SELECT x.rowid FROM offer_assessments x WHERE x.tenant_id=a.tenant_id AND x.company_id=a.company_id AND x.offer_id IS a.offer_id AND x.guideline_key IS a.guideline_key ORDER BY x.rowid DESC LIMIT 1)
    ORDER BY a.assessed_at DESC LIMIT 50`, actor.tenant_id, companyId).all()).results;
  return { items: rows.map((r) => { const res = JSON.parse(r.result_json); return { id: r.id, offer: r.offer_id ? { id: r.offer_id, code: r.code, version: r.version } : null, guidelineKey: r.guideline_key, assessedAt: r.assessed_at, jobId: r.job_id, mode: r.mode, outcome: r.outcome, priority: r.priority, stage: r.stage, nextStep: res.nextStep, filters: res.filters, score: res.score }; }) };
}
