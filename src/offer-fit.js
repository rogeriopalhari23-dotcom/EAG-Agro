// Avaliação de uma empresa para uma oferta (ou só para a diretriz, em inteligência de mercado). Funções puras, sem IA:
// filtros eliminatórios, comparação de volumes, prioridade A/B/C, estágio comercial, nível de acesso e funções de
// decisão, conforme o documento da franquia "PROMPT PESQUISA DE COMPRADORES - FRANQUEADOS EAG R01" (etapas 6–8 do
// Prompt 1; etapas 3 e 6 do Prompt 2). Nada aqui grava, aprova, contata ou envia.
// Princípios: desconhecido continua desconhecido (não reprova nem qualifica); incompatibilidade só com fato
// confirmado; a localização é a da unidade que recebe, não a da matriz; indício não é compra; contato encontrado não é
// autorização de envio.
import { COMPLIANCE_REVIEW_COUNTRIES } from "./franchise-guidelines.js";
import { calculateFranchisePotential } from "./scoring.js";

export const FIT_VERSION = "1.0.0";
export const FILTERS = ["product", "geography", "volume", "payment", "logistics", "regulation"];
export const FILTER_LABEL = { product: "Produto", geography: "Geografia", volume: "Volume", payment: "Pagamento", logistics: "Logística", regulation: "Regulamentação" };
const C = "compatible", I = "incompatible", N = "not_confirmed";

// ---------- quantidades ----------
// Unidades aceitas. Saca de 60 kg e m³ são definições físicas; contêiner é contagem e não vira massa nem volume.
// Litro ↔ tonelada nunca é convertido (densidade não informada).
const UNIT = { t: ["mass", 1000], kg: ["mass", 1], sc60: ["mass", 60], L: ["volume", 1], m3: ["volume", 1000], container: ["container", 1] };
export const UNITS = Object.keys(UNIT);
export function toBase(q) {
  if (!q || typeof q.value !== "number" || !Number.isFinite(q.value) || q.value < 0 || !UNIT[q.unit]) return null;
  const [dim, f] = UNIT[q.unit];
  return { dim, value: q.value * f };
}
// Compara a necessidade por operação do comprador com o lote mínimo da oferta. Equivalência só a informada para a
// própria oferta/diretriz e só no valor exato informado (5 contêineres = 136.000 L não vira "1 contêiner = 27.200 L").
export function compareVolume(buyer, minimum, equivalences = []) {
  const b = toBase(buyer), m = toBase(minimum);
  if (!b || !m) return { comparable: false, reason: !m ? "lote mínimo sem quantidade (a consultar ou não informado)" : "volume do comprador sem quantidade válida" };
  if (b.dim === m.dim) return { comparable: true, below: b.value < m.value, buyer: b, minimum: m };
  for (const e of equivalences) {
    const from = toBase(e.from), to = toBase(e.to);
    if (!from || !to) continue;
    for (const [x, y] of [[from, to], [to, from]])
      if (x.dim === m.dim && x.value === m.value && y.dim === b.dim) return { comparable: true, below: b.value < y.value, buyer: b, minimum: y, via: e.basis ?? "equivalência informada" };
  }
  return { comparable: false, reason: `unidades sem equivalência informada (${b.dim} × ${m.dim}); a composição da carga depende de confirmação operacional` };
}

// ---------- oferta: modo de uso ----------
// Oferta ausente, sem validação humana registrada, vencida ou sem o essencial → inteligência de mercado (pode rodar
// com lacunas, mas não apresenta oportunidade atendível). Validada e vigente → prospecção vinculada à versão.
export function offerMode(offer, at = new Date().toISOString()) {
  if (!offer) return { mode: "market_intelligence", reasons: ["sem oferta vinculada"], gaps: [] };
  const t = offer.terms ?? {};
  const reasons = [], gaps = [];
  // Validação = registro próprio (gestor ou Administrador, src/offers.js validateOffer); nome digitado não vale.
  if (!offer.validation?.validated_at) reasons.push("oferta sem validação registrada por gestor comercial ou Administrador");
  if (!offer.valid_until) reasons.push("vigência não informada");
  else if (String(offer.valid_until) < String(at).slice(0, 10)) reasons.push(`oferta vencida em ${offer.valid_until}`);
  if (!offer.product_id) reasons.push("produto não informado");
  if (!["domestic", "export"].includes(t.market)) reasons.push("mercado não informado");
  if (!t.authorizedRegions?.length) reasons.push("região autorizada não informada");
  if (!t.minLot?.quantity) gaps.push("lote mínimo a consultar");
  if (t.payment?.status !== "approved") gaps.push("pagamento a confirmar");
  if (!["not_allowed", "allowed_with_approval"].includes(t.credit)) gaps.push("operações a prazo/crédito a confirmar");
  if (t.logistics?.status !== "approved") gaps.push("origem, entrega e Incoterms a confirmar");
  if (!t.documents?.length) gaps.push("documentação disponível a confirmar");
  return { mode: reasons.length ? "market_intelligence" : "offer_linked", reasons, gaps };
}

// ---------- filtros ----------
const has = (v) => v !== undefined && v !== null && v !== "";
const confirmedFact = (f) => f?.status === "confirmed" && has(f.source);
function inRegions(unit, regions = []) {
  return regions.some((r) =>
    (r.kind === "country" && unit.country && r.code === unit.country) ||
    (r.kind === "uf" && unit.country === "BR" && unit.uf && r.code === unit.uf) ||
    (r.kind === "municipality" && unit.municipalityIbge && String(r.code) === String(unit.municipalityIbge)));
}
const RECEIVING = new Set(["receiving", "consumer"]);

export function evaluateFilters({ terms = {}, facts = {}, mode = "market_intelligence", blockedCountries = [] }) {
  const out = {};
  const set = (k, state, reason) => (out[k] = { state, reason });
  const p = facts.product ?? {};
  // 1. Produto: evidência de uso/comercialização da MESMA commodity. Outra commodity (ex.: álcool industrial para uma
  // oferta de etanol carburante) não comprova nada; conflito de especificação confirmado é incompatibilidade.
  if (p.status === "incompatible" && has(p.source)) set("product", I, p.note ?? "incompatibilidade de produto/especificação confirmada");
  else if (p.commodity && terms.commodity && p.commodity !== terms.commodity) set("product", N, `evidência é de ${p.commodity}, não de ${terms.commodity}: não comprova consumo do produto oferecido`);
  else if (confirmedFact(p)) set("product", C, "uso ou comercialização do produto confirmado por fonte");
  else set("product", N, p.status === "indication" ? "indício de atividade compatível, sem comprovação de compra" : "evidência de produto não localizada");

  // 2. Geografia: unidade de recebimento, nunca a matriz.
  const u = facts.unit ?? {};
  const where = [u.municipality, u.uf].filter(Boolean).join("/") || u.country;
  const inside = mode === "offer_linked" && terms.authorizedRegions?.length ? (inRegions(u, terms.excludedRegions) ? "em região excluída" : inRegions(u, terms.authorizedRegions) ? "em região autorizada" : "fora das regiões autorizadas") : null;
  if (!u.country || !RECEIVING.has(u.role))
    set("geography", N, u.role === "headquarters" ? "só a matriz é conhecida; a localização da matriz não substitui a unidade de recebimento"
      : u.country ? `estabelecimento conhecido em ${where}${inside ? ` (${inside})` : ""}; papel de unidade de recebimento a confirmar` : "unidade de recebimento não identificada");
  else if (blockedCountries.includes(u.country)) set("geography", I, `destino ${u.country} bloqueado pela política vigente`);
  else if (inRegions(u, terms.excludedRegions)) set("geography", I, "unidade em região excluída pela oferta");
  else if (mode !== "offer_linked" || !terms.authorizedRegions?.length) set("geography", N, "sem região autorizada por oferta validada (regiões da diretriz orientam a busca, não autorizam)");
  else if (inRegions(u, terms.authorizedRegions)) set("geography", C, "unidade de recebimento em região autorizada");
  else set("geography", I, "unidade fora das regiões autorizadas (a região não é ampliada automaticamente)");

  // 3. Volume.
  const v = facts.volume ?? {};
  const minQ = terms.minLot?.quantity ?? null;
  if (!minQ) set("volume", N, "lote mínimo a consultar");
  else if (!confirmedFact(v) || !v.perOperation) set("volume", N, v.status === "estimate" ? "volume do comprador é estimativa (não vira fato)" : "volume do comprador não confirmado");
  else {
    const cmp = compareVolume(v.perOperation, minQ, terms.equivalences ?? []);
    if (!cmp.comparable) set("volume", N, cmp.reason);
    else if (cmp.below) set("volume", I, "volume confirmado do comprador abaixo do lote mínimo");
    else {
      const maxB = toBase(terms.maxAvailable), needB = toBase(v.perOperation);
      if (maxB && needB && maxB.dim === needB.dim && needB.value > maxB.value) set("volume", I, "necessidade confirmada acima do máximo disponível");
      else set("volume", C, cmp.via ? `compatível com o lote mínimo (${cmp.via})` : "compatível com o lote mínimo");
    }
  }

  // 4. Pagamento: só incompatível diante de exigência confirmada que a oferta expressamente não aceita.
  const pay = facts.payment ?? {};
  if (confirmedFact(pay) && pay.requires === "credit" && terms.credit === "not_allowed") set("payment", I, "comprador exige prazo/crédito e a oferta não permite");
  else if (terms.payment?.status !== "approved") set("payment", N, `pagamento da oferta a confirmar${terms.payment?.raw ? ` ("${terms.payment.raw}")` : ""}`);
  else if (confirmedFact(pay) && (terms.payment.terms ?? []).includes(pay.term)) set("payment", C, "condição do comprador entre as aprovadas");
  else set("payment", N, "condição de pagamento do comprador não confirmada");

  // 5. Logística: modalidade exigida pelo comprador entre as aprovadas na oferta.
  const lg = facts.logistics ?? {};
  if (lg.status === "incompatible" && has(lg.source)) set("logistics", I, lg.note ?? "incompatibilidade logística confirmada");
  else if (terms.logistics?.status !== "approved") set("logistics", N, "modalidades de entrega/retirada da oferta a confirmar");
  else if (confirmedFact(lg) && [...(terms.logistics.modalities ?? []), ...(terms.logistics.incoterms ?? [])].includes(lg.requires)) set("logistics", C, "modalidade exigida entre as aprovadas");
  else set("logistics", N, "modalidade exigida pelo comprador não confirmada");

  // 6. Regulamentação: compatível só com verificação registrada (fonte e data); falha de consulta é pendência técnica.
  const rg = facts.regulatory ?? {};
  if (u.country && blockedCountries.includes(u.country)) set("regulation", I, "destino bloqueado pela política vigente");
  else if (rg.status === "impediment" && has(rg.source)) set("regulation", I, rg.note ?? "impedimento regulatório confirmado");
  else if (u.country && COMPLIANCE_REVIEW_COUNTRIES[u.country]) set("regulation", N, `decisão de compliance necessária: ${COMPLIANCE_REVIEW_COUNTRIES[u.country]}`);
  else if (rg.status === "check_failed") set("regulation", N, "consulta regulatória falhou: pendência técnica, não reprovação");
  else if (rg.status === "verified" && has(rg.source) && has(rg.checkedAt)) set("regulation", C, `verificação registrada (${rg.checkedAt})`);
  else set("regulation", N, "exigências regulatórias não verificadas");
  return out;
}

// Exclusão nominal só quando fornecida na oferta.
const norm = (x) => String(x ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export function nominalExclusion(terms, companyName) {
  const n = norm(companyName);
  return n && (terms.excludedBuyers ?? []).some((x) => norm(x) && norm(x) === n) ? "empresa excluída nominalmente pela oferta" : null;
}

export function filtersOutcome(filters, exclusion = null) {
  const states = FILTERS.map((k) => filters[k]?.state);
  if (exclusion || states.includes(I)) return "incompatible";
  return states.every((s) => s === C) ? "compatible" : "investigating";
}

// ---------- prioridade (texto do documento, sem cortes numéricos inventados) ----------
// A: boa compatibilidade com produto e região, evidência relevante, sem incompatibilidade conhecida e acesso possível.
// B: potencialmente interessante, com lacunas sobre consumo, destino, capacidade ou condições.
// C: baixa aderência, evidência insuficiente ou incompatibilidade relevante.
// A pontuação não decide a prioridade.
export function priorityFor({ filters, outcome, access, complianceHold, productEvidence }) {
  if (outcome === "incompatible") return { priority: "C", reason: "incompatibilidade relevante" };
  if (!productEvidence || productEvidence === "not_found") return { priority: "C", reason: "evidência insuficiente de produto" };
  if (filters.product.state === C && filters.geography.state === C && [1, 2].includes(access?.level) && !complianceHold)
    return { priority: "A", reason: "produto e região compatíveis, evidência confirmada, sem incompatibilidade conhecida e acesso comercial possível" };
  return { priority: "B", reason: "potencialmente interessante, com lacunas a investigar" };
}

// ---------- estágio comercial (separado da prioridade) ----------
const QUALIFICATION = ["need", "specification", "volume", "destination", "commercialConditions", "interest"];
export function stageFor({ mode, outcome, qualification = {}, filters, complianceHold }) {
  const missing = QUALIFICATION.filter((k) => !confirmedFact(qualification[k]));
  if (mode !== "offer_linked") return { stage: "potential_buyer", note: "inteligência de mercado: não apresentar como oportunidade comercialmente atendível", missing };
  if (outcome === "incompatible" || missing.length || complianceHold) return { stage: "potential_buyer", missing };
  if (FILTERS.every((k) => filters[k].state === C)) return { stage: "viable_opportunity", pendingInternalApprovals: true, missing: [] };
  return { stage: "qualified_buyer", missing: [] };
}

// ---------- acesso e funções de decisão ----------
// Nível 1: pessoa atual com função relevante verificada e canal profissional. Nível 2: departamento de compras
// localizado. Nível 3: empresa identificada com sinais de compatibilidade. Nível 4: sem canal comercial confiável.
// Contato encontrado nunca autoriza envio: isso segue compliance, T11, supressões e aprovação.
export function accessLevel({ verifiedPeople = 0, purchasingChannels = 0, companyChannels = 0, compatibilitySignals = false }) {
  const base = { contactAuthorized: false, note: "Contato encontrado não é autorização de envio." };
  if (verifiedPeople > 0) return { level: 1, label: "Contato direto identificado", ...base };
  if (purchasingChannels > 0) return { level: 2, label: "Departamento identificado", ...base };
  if (compatibilitySignals && companyChannels > 0) return { level: 3, label: "Empresa identificada", ...base };
  return { level: 4, label: "Acesso insuficiente", ...base };
}
export const DECISION_ROLES = { technical_user: "Usuário técnico", operational_buyer: "Comprador operacional", purchase_decision_maker: "Decisor de compras", financial_compliance_approver: "Aprovador financeiro/compliance" };
// Função só identificada com evidência da função (fonte); cargo sozinho não define responsabilidade.
export function decisionPath(entries = []) {
  const path = {};
  for (const k of Object.keys(DECISION_ROLES)) {
    const hit = entries.find((e) => e.role === k && has(e.source) && has(e.evidence) && e.basis !== "title_only");
    const titleOnly = entries.find((e) => e.role === k && e.basis === "title_only");
    path[k] = hit ? { state: "identified", contactId: hit.contactId ?? null, source: hit.source } : { state: titleOnly ? "title_only" : "unknown" };
  }
  return path;
}
// LinkedIn sem acesso: pesquisa assistida com consulta para a pessoa executar; nunca "consultado".
export function assistedLinkedInQuery({ companyName, roles = ["Compras", "Suprimentos", "Procurement"] }) {
  return { state: "assisted_search_pending", consulted: false, query: `site:linkedin.com/in "${String(companyName ?? "").trim()}" (${roles.map((r) => `"${r}"`).join(" OR ")})` };
}

// ---------- avaliação completa ----------
export function assessFit({ offer = null, guideline = null, facts = {}, criteria = {}, qualification = {}, access = {}, companyName = "", at, blockedCountries = [] }) {
  const m = offerMode(offer, at);
  const terms = offer ? { ...offer.terms, commodity: offer.terms?.commodity ?? guideline?.commodity } : { commodity: guideline?.commodity, minLot: guideline?.minimum, equivalences: guideline?.equivalences ?? [] };
  const filters = evaluateFilters({ terms, facts, mode: m.mode, blockedCountries });
  const exclusion = offer ? nominalExclusion(terms, companyName) : null;
  const outcome = filtersOutcome(filters, exclusion);
  const complianceHold = !!(facts.unit?.country && COMPLIANCE_REVIEW_COUNTRIES[facts.unit.country]);
  const acc = accessLevel(access);
  const score = calculateFranchisePotential(criteria);
  const priority = priorityFor({ filters, outcome, access: acc, complianceHold, productEvidence: facts.product?.status });
  const stage = stageFor({ mode: m.mode, outcome, qualification, filters, complianceHold });
  // Foco da diretriz (principal/complementar) para a localização da unidade: orienta, não autoriza.
  const focus = guideline?.regions?.find((r) => r.places.some((pl) => (pl.kind === "country" && pl.iso2 === facts.unit?.country) || (pl.kind === "municipality" && facts.unit?.country === "BR" && pl.uf === facts.unit?.uf && norm(pl.raw) === norm(facts.unit?.municipality))))?.focus ?? null;
  return {
    version: FIT_VERSION, mode: m.mode, modeReasons: m.reasons, offerGaps: m.gaps,
    filters, exclusion, outcome, recommendable: outcome !== "incompatible" && m.mode === "offer_linked" && !complianceHold,
    complianceHold, guidelineFocus: focus,
    score, priority: priority.priority, priorityReason: priority.reason, ...stage, access: acc,
    note: "Pontuação e prioridade não substituem filtros, crédito, qualificação nem autorização de contato.",
  };
}

// ---------- próximo passo (texto operacional; não aprova, não contata) ----------
export function nextStep(r) {
  if (r.exclusion) return "Não recomendar para esta oferta: exclusão nominal da oferta (a empresa continua no cadastro).";
  if (r.outcome === "incompatible") {
    const k = FILTERS.find((x) => r.filters[x].state === I);
    return `Não recomendar para esta oferta: ${FILTER_LABEL[k]} — ${r.filters[k].reason}. A empresa continua no cadastro e pode servir a outra oferta.`;
  }
  if (r.complianceHold) return "Decisão de compliance da EAG antes de qualquer passo comercial com este destino.";
  if (r.mode !== "offer_linked") return `Inteligência de mercado: ${r.modeReasons?.[0] ?? "sem oferta validada"}. Validar uma oferta antes de tratar como oportunidade.`;
  if (r.stage === "viable_opportunity") return "Oportunidade compatível: seguir as aprovações internas e registrar no CRM da EAG. Contato só pelas regras de compliance e aprovação.";
  const k = FILTERS.find((x) => r.filters[x].state === N);
  if (k) return `Confirmar ${FILTER_LABEL[k].toLowerCase()}: ${r.filters[k].reason}.`;
  if (r.missing?.length) return `Qualificação comercial: confirmar ${r.missing.length} informação(ões) do comprador (necessidade, especificação, volume, destino, condições, interesse).`;
  return "Revisar a avaliação.";
}

// ---------- relatórios (etapa 9 do Prompt 1) sobre avaliações já gravadas ----------
// Até 5 melhores e até 3 para abordagem inicial, só entre as recomendáveis; nada é preenchido para atingir 15–20,
// nada excedente é apagado.
export function fitReport(rows, { guideline = null } = {}) {
  const ok = rows.filter((r) => r.result.outcome !== "incompatible");
  const rank = (a, b) => "ABC".indexOf(a.result.priority) - "ABC".indexOf(b.result.priority) || b.result.score.scoreMin - a.result.score.scoreMin || a.result.access.level - b.result.access.level;
  const best = ok.filter((r) => r.result.priority !== "C").sort(rank).slice(0, 5);
  return {
    buyerProfile: guideline ? { buyerProfile: guideline.buyerProfile ?? null, regions: (guideline.regions ?? []).map((r) => ({ focus: r.focus, region: r.region, buyers: r.buyers })) } : null,
    companies: rows.map((r) => ({ companyId: r.company_id, companyName: r.company_name, unit: r.facts.unit ?? null, score: r.result.score, priority: r.result.priority, stage: r.result.stage, pending: [...FILTERS.filter((k) => r.result.filters[k].state === N).map((k) => FILTER_LABEL[k]), ...(r.result.missing ?? [])], assessedAt: r.assessed_at })),
    topFive: best.map((r) => ({ companyId: r.company_id, companyName: r.company_name, priority: r.result.priority, access: r.result.access.label })),
    approachFirst: best.filter((r) => r.result.recommendable).slice(0, 3).map((r) => ({ companyId: r.company_id, companyName: r.company_name, access: r.result.access.label })),
    discarded: rows.filter((r) => r.result.outcome === "incompatible").map((r) => ({ companyId: r.company_id, companyName: r.company_name, reasons: [r.result.exclusion, ...FILTERS.filter((k) => r.result.filters[k].state === I).map((k) => `${FILTER_LABEL[k]}: ${r.result.filters[k].reason}`)].filter(Boolean) })),
    target: "15–20 empresas como meta inicial; a lista não é preenchida artificialmente.",
  };
}
