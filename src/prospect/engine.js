// Prospecção automática (2026-10-20): perfil comprador versionado, política de pesquisa de rotina e o motor que executa
// a prospecção em segundo plano, com estado persistente, espera por limite de fonte, pausa, cancelamento e retomada.
//
// O motor não reimplementa regras: cada etapa chama as rotas existentes do Compass (rodadas, análise de país, seleção,
// busca de empresas, descoberta, triagem), com a identidade de quem iniciou a prospecção e a procedência declarada
// "automation" + a política vigente como autorização. Assim valem as mesmas validações, bloqueios e auditoria do uso
// manual. Nada aqui faz contato, aprova ficha, ativa campanha, libera canal ou envia mensagem.
import { bodyJson, fail, str, oneOf, number, requireRole, WRITE_ROLES, APPROVER_ROLES } from "../http.js";
import { statement as s, commit, auditStatement, now, product, parameters } from "../store.js";
import { SEGMENT_PRESETS } from "../rodada/segments.js";
import { provenanceHeaders } from "../provenance.js";
import { DEFAULT_PROFILE, POLICY_TEMPLATE, uncoveredLimitations, AMENDMENT } from "./defaults.js";
import { readCompanySite } from "./site.js";
import { siteTransport, hostOf, withScheme, NO_SITE_TRANSPORT } from "../site-verification.js";
import { siteRead, siteCapability, REQUESTER_HEADER, expireRequestsStatement } from "../site-reader.js";
// Espera pelo computador de pesquisa (executor de leitura, src/site-reader.js): intervalos crescentes e prazo máximo,
// sem consulta contínua; vencido o prazo, a etapa segue com a pendência registrada (o resultado ainda é aplicado na chegada).
const SITE_WAIT_STEPS_MS = [120_000, 300_000, 900_000, 1_800_000, 3_600_000];
const SITE_WAIT_MAX_MS = 7 * 86400000;
function siteWait(ctx, key) {
  const w = ((ctx.state.siteWait ??= {})[key] ??= { since: ctx.now(), n: 0 });
  if (Date.parse(ctx.now()) - Date.parse(w.since) > SITE_WAIT_MAX_MS) return null;
  const ms = SITE_WAIT_STEPS_MS[Math.min(w.n, SITE_WAIT_STEPS_MS.length - 1)];
  w.n++;
  return { waitFor: "site_reader", waitMs: ms };
}
import { commodityLabelOf } from "../catalog-names.js";
import { fetchAbicRoasters } from "../adapters/abic.js";
import { nationalSources, foreignSources, inventory } from "../sources-applicable.js";
import { countryIndicators, requestCountryList, prepareMarketData, marketDataProgress, sweep as tradeSweep } from "../trade-list.js";
import { resolveClassification, applyClassification, recordCharacteristic } from "../classification.js";
import { pickNational, pickInternational } from "./rotation.js";
import { rebuildSummaries, inlineRebuild } from "../importers.js";
import { existingCompatible, addRelationsToInvestigate } from "../compatibility.js";
import { destinationsFor, productsOf } from "../destinations.js";
import { availabilityFor, byCountry, recordAssessment, reassessRoute as reassessPair, EXPLORER_ID } from "../availability.js";
import { catchUpStatus } from "../importers.js";
import { loadOffer, checkSearchScope, guidelineForProduct, assessJobCompanies, jobFit, guidedSegments, guidedRoles } from "../offers.js";
import { guidelineFor } from "../franchise-guidelines.js";
import { rolesByCompany } from "../company-roles.js";
const ADMIN_ROLES = new Set(["admin"]);
// Produto com o nome da commodity da lista única do catálogo.
const productL = async (env, tenant, id) => {
  const p = await product(env, tenant, id);
  return { ...p, commodityLabel: await commodityLabelOf(env, tenant, p.commodity) };
};

export const EXECUTOR = "Compass — prospecção automática (segundo plano)";
const LEASE_MS = 90_000;
const BUDGET_MS = 20_000;
const WAIT_LIMIT_MS = 70_000; // limite por minuto das fontes cadastrais: espera e retoma sozinha
const MAX_CYCLES = 80; // execuções do motor por prospecção (evita consulta sem fim)
const MAX_SOURCE_RETRIES = 2;
const SITES_PER_CYCLE = 6; // leitura de sites por ciclo (baixo volume; o resto no ciclo seguinte)
const SIZES = new Set(["micro", "small", "medium", "large", "unknown"]);
const STEP_LABELS = {
  plan: "Segmentos, fontes e configuração",
  existing: "Empresas já cadastradas com atividade compatível",
  discover: "Descoberta de candidatas",
  conciliate: "Conciliação pelo site da empresa (CNPJ e canal publicados)",
  lookup: "Consulta cadastral (Receita), deduplicação e reaproveitamento",
  analysis: "Indicadores oficiais do país",
  select: "Seleção da commodity e autorização da busca (R12.7, pela política)",
  authorize: "Busca de empresas no país",
  accept: "Aceite das candidatas com identificação suficiente",
  register: "Triagem de sanções e cadastro em descoberta",
  evidence: "Evidências e canais publicados",
  priority: "Compatibilidade e prioridade",
  report: "Relatório",
};
export const FLOW = {
  national: ["plan", "existing", "discover", "conciliate", "lookup", "register", "evidence", "priority", "report"],
  international: ["plan", "analysis", "existing", "select", "authorize", "discover", "accept", "register", "evidence", "priority", "report"],
};

const parse = (t, d = null) => { try { return t ? JSON.parse(t) : d; } catch { return d; } };
const addMs = (iso, ms) => new Date(Date.parse(iso) + ms).toISOString();
const slug = (x) => String(x).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const varietyOf = (p) => (/n[ãa]o[- ]?gmo/i.test(p.variant_name) ? "não GMO" : /\bgmo\b/i.test(p.variant_name) ? "GMO" : undefined);
// Nome da commodity: o mesmo da lista única do catálogo (src/catalog-names.js), guardado na criação da prospecção.
const commodityLabel = (p) => p.commodityLabel ?? p.display_name ?? p.group_name ?? p.commodity;

// ---------------------------------------------------------------- perfil comprador
// Identidade da exploração automática: só existe com política de pesquisa vigente que cobre o mercado internacional.
// Não é usuário (não entra no painel); age pela autorização delimitada registrada na política.
export async function explorerActor(env, tenant) {
  const pol = await currentPolicy(env, tenant);
  if (!pol || !pol.policy?.markets?.includes("international")) return null;
  return { id: EXPLORER_ID, tenant_id: tenant, email: null, display_name: "Exploração automática (política de pesquisa)", role: "commercial_manager" };
}
export async function currentProfile(env, tenant) {
  const row = await s(env, "SELECT * FROM prospect_profiles WHERE tenant_id=? ORDER BY version DESC LIMIT 1", tenant).first();
  return row ? { id: row.id, version: row.version, profile: parse(row.profile_json), reason: row.reason, createdBy: row.created_by, createdAt: row.created_at } : null;
}
async function ensureProfile(env, actor, rid) {
  const cur = await currentProfile(env, actor.tenant_id);
  if (cur) return cur;
  const id = crypto.randomUUID(), at = now();
  await commit(env, [
    s(env, "INSERT INTO prospect_profiles(id,tenant_id,version,profile_json,reason,created_by,created_at) VALUES (?,?,1,?,?,?,?)", id, actor.tenant_id, JSON.stringify(DEFAULT_PROFILE), "Perfil inicial: decisões vigentes do projeto (ICP do método e regras do Compass).", actor.id, at),
    auditStatement(env, actor, rid, "prospect_profile.created", "prospect_profile", id, { version: 1 }),
  ]);
  return currentProfile(env, actor.tenant_id);
}
function validateProfile(p) {
  if (!p || typeof p !== "object") fail(422, "invalid_profile", "Perfil ausente.");
  const order = p.sizes?.order;
  if (!Array.isArray(order) || !order.length || !order.every((x) => SIZES.has(x))) fail(422, "invalid_profile", "Informe a ordem de porte com micro, small, medium, large ou unknown.");
  if (!Array.isArray(p.roles?.priority) || !p.roles.priority.length) fail(422, "invalid_profile", "Informe a prioridade de perfis compradores.");
  if (p.segmentsByCommodity != null && (typeof p.segmentsByCommodity !== "object" || Array.isArray(p.segmentsByCommodity))) fail(422, "invalid_profile", "segmentsByCommodity deve ser um objeto por commodity.");
  for (const m of ["national", "international"]) if (!Array.isArray(p.sources?.[m])) fail(422, "invalid_profile", `Informe as fontes de ${m}.`);
  return p;
}
export async function getProfile(env, actor) {
  const cur = await currentProfile(env, actor.tenant_id);
  const history = (await s(env, "SELECT version,reason,created_by,created_at FROM prospect_profiles WHERE tenant_id=? ORDER BY version DESC LIMIT 20", actor.tenant_id).all()).results;
  return { current: cur ?? { id: null, version: 0, profile: DEFAULT_PROFILE, reason: "Padrão do Compass (ainda não registrado)" }, history, segmentPresets: SEGMENT_PRESETS };
}
export async function saveProfile(request, env, actor, rid) {
  requireRole(actor, APPROVER_ROLES);
  const i = await bodyJson(request);
  const profile = validateProfile(i.profile);
  const reason = str(i.reason, "motivo da alteração", 500);
  const cur = await currentProfile(env, actor.tenant_id);
  if ((cur?.version ?? 0) !== (i.expectedVersion ?? 0)) fail(409, "version_conflict", "O perfil mudou desde a última leitura.");
  const id = crypto.randomUUID(), version = (cur?.version ?? 0) + 1;
  await commit(env, [
    s(env, "INSERT INTO prospect_profiles(id,tenant_id,version,profile_json,reason,created_by,created_at) VALUES (?,?,?,?,?,?,?)", id, actor.tenant_id, version, JSON.stringify(profile), reason, actor.id, now()),
    auditStatement(env, actor, rid, "prospect_profile.version_created", "prospect_profile", id, { version, reason }),
  ]);
  return { id, version };
}

// ---------------------------------------------------------------- política de pesquisa de rotina
export async function currentPolicy(env, tenant) {
  const row = await s(env, "SELECT * FROM research_policies WHERE tenant_id=? ORDER BY version DESC LIMIT 1", tenant).first();
  if (!row || row.revoked_at) return null;
  return { id: row.id, version: row.version, policy: parse(row.policy_json), reference: row.reference, grantedBy: row.granted_by, grantedAt: row.granted_at };
}
export async function getPolicy(env, actor) {
  const history = (await s(env, "SELECT id,version,reference,granted_by,granted_at,revoked_by,revoked_at,revoke_reason FROM research_policies WHERE tenant_id=? ORDER BY version DESC LIMIT 20", actor.tenant_id).all()).results;
  return { current: await currentPolicy(env, actor.tenant_id), template: POLICY_TEMPLATE, history };
}
export async function grantPolicy(request, env, actor, rid) {
  requireRole(actor, APPROVER_ROLES);
  const i = await bodyJson(request);
  if (i.confirm !== true) fail(422, "confirmation_required", "Confirme a concessão da política de pesquisa de rotina.");
  const reference = str(i.reference, "referência da decisão", 400);
  const t = POLICY_TEMPLATE;
  const admin = actor.role === "admin";
  const policy = {
    ...t,
    maxRadiusKm: i.maxRadiusKm != null ? number(i.maxRadiusKm, "raio máximo", 1, 5000) : t.maxRadiusKm,
    markets: i.markets ? i.markets.map((m) => oneOf(m, ["national", "international"], "mercado")) : t.markets,
    paidSources: [],
    // R12.15: o pedido de indicadores fora do ciclo é do Administrador; concedida por gestor, a política não o inclui.
    indicators: admin && t.indicators === true,
    grantedByRole: actor.role,
    covers: [...t.covers, ...(admin && t.indicators ? ["pedido dos indicadores oficiais de país sem lista mensal (R12.15; gratuito, no orçamento diário, um por país por dia)"] : [])],
  };
  if (Array.isArray(i.paidSources) && i.paidSources.length) fail(422, "paid_not_allowed", "Fontes pagas não entram na política de rotina: exigem orçamento autorizado à parte.");
  const last = await s(env, "SELECT MAX(version) v FROM research_policies WHERE tenant_id=?", actor.tenant_id).first();
  const id = crypto.randomUUID(), version = (last?.v ?? 0) + 1, at = now();
  await commit(env, [
    s(env, "INSERT INTO research_policies(id,tenant_id,version,policy_json,reference,granted_by,granted_at) VALUES (?,?,?,?,?,?,?)", id, actor.tenant_id, version, JSON.stringify(policy), reference, actor.id, at),
    auditStatement(env, actor, rid, "research_policy.granted", "research_policy", id, { version, reference, markets: policy.markets, maxRadiusKm: policy.maxRadiusKm }),
  ]);
  return { id, version, grantedAt: at };
}
export async function revokePolicy(request, env, actor, rid) {
  requireRole(actor, APPROVER_ROLES);
  const i = await bodyJson(request);
  const cur = await currentPolicy(env, actor.tenant_id);
  if (!cur) fail(409, "no_policy", "Não há política vigente.");
  const reason = str(i.reason, "motivo", 500);
  await commit(env, [
    s(env, "UPDATE research_policies SET revoked_by=?,revoked_at=?,revoke_reason=? WHERE id=?", actor.id, now(), reason, cur.id),
    auditStatement(env, actor, rid, "research_policy.revoked", "research_policy", cur.id, { version: cur.version, reason }),
  ]);
  return { revoked: cur.id };
}
const policyAuth = (pol) => (pol ? { reference: `Política de pesquisa de rotina v${pol.version} (${pol.id}): ${pol.reference}`, grantedBy: pol.grantedBy, grantedAt: pol.grantedAt.slice(0, 10) } : null);

// ---------------------------------------------------------------- prospecções
function jobView(j, events = []) {
  const state = parse(j.state_json, {});
  const flow = FLOW[j.market];
  return {
    id: j.id, market: j.market, name: j.name, input: parse(j.input_json, {}), status: j.status, step: j.step,
    stepLabel: STEP_LABELS[j.step] ?? j.step, steps: flow.map((k) => ({ key: k, label: STEP_LABELS[k], state: state.steps?.[k] ?? "todo" })),
    roundId: j.round_id, profileId: j.profile_id, policyId: j.policy_id, nextRunAt: j.next_run_at, cycles: j.cycles, error: j.error,
    waitingFor: state.waitingFor ?? null, decision: state.decision ?? null, choice: state.choice ?? null, summary: parse(j.summary_json), refs: state.refs ?? {},
    createdBy: j.created_by, createdAt: j.created_at, updatedAt: j.updated_at, finishedAt: j.finished_at,
    events: events.map((e) => ({ at: e.at, step: e.step, stepLabel: STEP_LABELS[e.step] ?? e.step, outcome: e.outcome, message: e.message, detail: parse(e.detail_json) })),
  };
}
export async function listJobs(env, actor) {
  const rows = (await s(env, "SELECT * FROM prospect_jobs WHERE tenant_id=? ORDER BY created_at DESC LIMIT 50", actor.tenant_id).all()).results;
  return { items: rows.map((j) => jobView(j)) };
}
async function jobOf(env, tenant, id) {
  const j = await s(env, "SELECT * FROM prospect_jobs WHERE tenant_id=? AND id=?", tenant, id).first();
  if (!j) fail(404, "job_not_found", "Prospecção não encontrada.");
  return j;
}
export async function getJob(env, actor, id) {
  const j = await jobOf(env, actor.tenant_id, id);
  const ev = (await s(env, "SELECT * FROM prospect_job_events WHERE job_id=? ORDER BY at, rowid", id).all()).results;
  return { ...jobView(j, ev), fit: await jobFit(env, actor, j) };
}
// Registro no andamento de uma prospecção (usado pela exploração em segundo plano para dizer por que começou).
export const noteJob = (env, jobId, at, step, outcome, message, detail) => commit(env, [event(env, jobId, at, step, outcome, message, detail)]);
const event = (env, jobId, at, step, outcome, message, detail) =>
  s(env, "INSERT INTO prospect_job_events(id,job_id,at,step,outcome,message,detail_json) VALUES (?,?,?,?,?,?,?)", crypto.randomUUID(), jobId, at, step, outcome, String(message).slice(0, 1000), detail ? JSON.stringify(detail).slice(0, 8000) : null);

// POST /api/prospect/jobs — o que a pessoa informa: produto do catálogo, mercado, local e alcance.
export async function createJob(request, env, actor, rid, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  const i = await bodyJson(request);
  const market = oneOf(i.market, ["national", "international"], "mercado");
  const p = await productL(env, actor.tenant_id, str(i.productId, "produto", 80));
  if (!p.active) fail(422, "product_inactive", "Produto inativo.");
  const input = { productId: p.id, commodity: p.commodity, product: p.variant_name };
  if (market === "national") {
    const l = i.location ?? {};
    input.location = { country: "BR", region: str(l.region, "estado", 2).toUpperCase(), municipality: str(l.municipality, "cidade", 120), ...(l.municipalityCode ? { municipalityCode: String(l.municipalityCode) } : {}) };
    input.radius = { value: number(i.radius?.value, "raio", 1, 5000), unit: oneOf(i.radius?.unit ?? "km", ["km", "mi"], "unidade") };
  } else {
    const iso3 = str(i.location?.iso3, "país", 3).toUpperCase();
    const c = await s(env, "SELECT iso3,iso2,name_pt FROM countries WHERE iso3=?", iso3).first();
    if (!c) fail(422, "country_not_found", "País não encontrado na base de países.");
    input.location = { iso3: c.iso3, iso2: c.iso2, country: c.name_pt };
    if (i.hs6 != null) input.hs6 = [str(i.hs6, "código HS", 6)];
  }
  // Oferta da EAG (versão escolhida) ou inteligência de mercado. Conferida ANTES de qualquer consulta externa: produto,
  // mercado e destino autorizado. A versão fica guardada na prospecção (retomadas e leituras tardias usam a mesma).
  if (i.offerId != null && i.offerId !== "") {
    const o = await loadOffer(env, actor.tenant_id, str(i.offerId, "oferta", 80));
    if (o.product_id !== p.id) fail(422, "offer_product_mismatch", "A oferta escolhida é de outro produto.");
    const m = checkSearchScope(o, market, input.location);
    input.offer = { id: o.id, code: o.code, version: o.version, contentHash: o.content_hash, guidelineKey: o.guideline_key ?? null };
    input.mode = m.mode;
    if (m.mode !== "offer_linked") input.modeReasons = m.reasons;
    input.guidelineKey = o.guideline_key ?? guidelineForProduct(p.commodity, market)?.key ?? null;
  } else {
    input.mode = "market_intelligence";
    input.guidelineKey = guidelineForProduct(p.commodity, market)?.key ?? null;
  }
  // Pesquisa igual ainda em andamento (inclusive aguardando dados ou decisão): reaproveita a mesma, sem duplicar.
  const same = (await s(env, "SELECT id,input_json FROM prospect_jobs WHERE tenant_id=? AND market=? AND status IN ('queued','running','waiting','needs_decision','paused')", actor.tenant_id, market).all()).results.find((r) => {
    const x = parse(r.input_json, {});
    return x.productId === input.productId && JSON.stringify(x.location) === JSON.stringify(input.location) && JSON.stringify(x.radius ?? null) === JSON.stringify(input.radius ?? null) && (x.offer?.id ?? null) === (input.offer?.id ?? null);
  });
  if (same) return { ...(await getJob(env, actor, same.id)), reused: true };
  const profile = await ensureProfile(env, actor, rid);
  const policy = await ensurePolicy(env, actor.tenant_id);
  // Destino só com evidência oficial de comércio deste produto com o Brasil (mesma regra do formulário e da pesquisa
  // automática). Pesquisas antigas e o histórico ficam como estão; só o início de uma combinação incompatível é recusado.
  if (market === "international" && !deps.allowUnverifiedDestination) {
    await ensureClassified(env, actor.tenant_id, [p], policy);
    const dest = await availabilityFor(env, actor.tenant_id, { products: [p], profile: profile.profile ?? DEFAULT_PROFILE, deps: { rebuild: inlineRebuild() } });
    const found = dest.items.find((x) => x.iso3 === input.location.iso3 && x.products.some((y) => y.productId === p.id));
    // Mesma relação do formulário: sem fonte de empresas não começa; a mesma consulta sem estabelecimentos não se repete
    // antes do prazo registrado (fonte ou regra nova libera na hora).
    const pa = found?.products.find((y) => y.productId === p.id)?.availability;
    if (pa?.status === "no_source") fail(422, "no_company_source", `${input.location.country} tem comércio comprovado de ${p.display_name ?? p.variant_name} com o Brasil, mas nenhuma fonte de empresas coberta no Compass: limitação de cobertura, não ausência de compradores.`);
    if (pa?.status === "empty" && pa.nextAttempt && pa.sameQuery) fail(409, "same_query_recent", `A mesma consulta de empresas para ${input.location.country} × ${p.display_name ?? p.variant_name} já foi feita em ${pa.assessedAt.slice(0, 10)} e não achou estabelecimentos (${pa.reason}). Nova tentativa automática a partir de ${pa.nextAttempt.slice(0, 10)}, ou antes com fonte ou regra nova.`, { assessmentId: pa.assessmentId });
    const hit = found;
    if (!hit) fail(422, "destination_not_eligible", `${input.location.country} não tem evidência oficial de comércio de ${p.display_name ?? p.variant_name} com o Brasil nos dados disponíveis${dest.state === "ready" ? "" : ` (${dest.message})`}. A pesquisa não começa com uma combinação sem evidência; escolha um destino da lista.`, { state: dest.state, reasons: dest.reasons });
    input.evidenceAtStart = { line: hit.line, basis: hit.basis, hs6: hit.products.flatMap((x) => x.hs6) };
  }
  const where = market === "national" ? `${input.location.municipality}/${input.location.region}, ${input.radius.value} ${input.radius.unit}` : input.location.country;
  const name = `${commodityLabel(p)}${varietyOf(p) ? ` ${varietyOf(p)}` : ""} — ${where}${input.offer ? ` · ${input.offer.code} v${input.offer.version}` : ""}`;
  const id = crypto.randomUUID(), at = now();
  await commit(env, [
    s(env, "INSERT INTO prospect_jobs(id,tenant_id,market,name,input_json,profile_id,policy_id,status,step,state_json,next_run_at,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,'queued','plan','{}',?,?,?,?)", id, actor.tenant_id, market, name, JSON.stringify(input), profile.id, policy?.id ?? null, at, actor.id, at, at),
    event(env, id, at, "plan", "ok", `Prospecção iniciada (${market === "national" ? "nacional" : "internacional"}): ${name}. Perfil comprador v${profile.version}${policy ? `; política de pesquisa v${policy.version}` : "; sem política de pesquisa vigente"}.`),
    auditStatement(env, actor, rid, "prospect_job.created", "prospect_job", id, { market, productId: p.id, input, profileVersion: profile.version, policyVersion: policy?.version ?? null, offer: input.offer ?? null, mode: input.mode }),
  ]);
  await enqueue(env, id);
  return getJob(env, actor, id);
}
// Avaliação das empresas da prospecção pela oferta guardada nela (src/offers.js). Resumo para o relatório; o detalhe é
// lido na hora (GET da prospecção), com a situação atual da oferta.
async function offerFitStep(ctx, list) {
  // Reexecução da mesma área com a mesma oferta: as empresas avaliadas antes (inclusive as reaproveitadas, que já têm
  // relação com o produto e não voltam pela etapa de cadastradas) continuam na avaliação desta prospecção. Só leitura.
  const same = (await s(ctx.env, "SELECT input_json,summary_json FROM prospect_jobs WHERE tenant_id=? AND market=? AND id<>? AND status='done' ORDER BY created_at DESC LIMIT 20", ctx.job.tenant_id, ctx.job.market, ctx.job.id).all()).results;
  for (const r of same) {
    const x = parse(r.input_json, {});
    if (x.productId !== ctx.input.productId || JSON.stringify(x.location) !== JSON.stringify(ctx.input.location) || JSON.stringify(x.radius ?? null) !== JSON.stringify(ctx.input.radius ?? null) || (x.offer?.id ?? null) !== (ctx.input.offer?.id ?? null)) continue;
    for (const id of parse(r.summary_json, {})?.offerFit?.companyIds ?? []) list.push({ companyId: id });
  }
  const seen = new Set();
  const companies = list.filter((x) => x.companyId && !seen.has(x.companyId) && seen.add(x.companyId));
  if (!companies.length || (!ctx.input.offer && !ctx.input.guidelineKey)) return null;
  const r = await assessJobCompanies(ctx.env, ctx.actor, `job:${ctx.job.id}`, ctx.job, companies, ctx.now());
  if (!r) return null;
  const count = (f) => r.items.filter(f).length;
  // Cobertura por papel do perfil de comprador (classificação existente; cada papel com fundamento próprio). Torrefação
  // não cobre importador; papel desconhecido fica pendente.
  const g = guidelineFor(r.guidelineKey ?? "");
  const want = [...new Set((g?.buyerSegments ?? []).map((x) => x.role))];
  const rolesMap = want.length ? await rolesByCompany(ctx.env, ctx.job.tenant_id, companies.map((x) => x.companyId), ctx.input.commodity) : new Map();
  const counted = (c, role) => (c?.roles ?? []).some((x) => x.role === role && x.state !== "conflict");
  const coverage = want.map((role) => ({ role, labels: g.buyerSegments.filter((x) => x.role === role).map((x) => x.label), companies: companies.filter((x) => counted(rolesMap.get(x.companyId), role)).length }));
  const unknownRole = companies.filter((x) => rolesMap.get(x.companyId)?.unknown).length;
  const out = { mode: r.mode, offer: r.offer, guidelineKey: r.guidelineKey, companyIds: companies.map((x) => x.companyId), coverage, unknownRole, assessed: r.items.length, written: r.written, recommendable: count((x) => x.recommendable), incompatible: count((x) => x.outcome === "incompatible"), investigating: count((x) => x.outcome === "investigating"), priority: { A: count((x) => x.priority === "A"), B: count((x) => x.priority === "B"), C: count((x) => x.priority === "C") }, assessedAt: r.assessedAt };
  ctx.log("report", "ok", `${r.mode === "offer_linked" ? `Compatibilidade com a oferta ${r.offer.code} v${r.offer.version}` : "Inteligência de mercado (sem oferta validada)"}: ${out.assessed} empresa(s) avaliada(s), ${out.recommendable} recomendável(is), ${out.incompatible} incompatível(is) com a oferta (mantidas no cadastro), ${out.investigating} em investigação; prioridade A ${out.priority.A}, B ${out.priority.B}, C ${out.priority.C}. ${out.written} avaliação(ões) gravada(s); nenhuma consulta externa.`);
  return out;
}
async function enqueue(env, id, delaySeconds) {
  if (!env.ASYNC_QUEUE) return;
  try {
    await env.ASYNC_QUEUE.send({ type: "prospect_job", jobId: id }, delaySeconds ? { delaySeconds } : undefined);
  } catch (e) {
    // Sem fila, o cron de 5 minutos retoma pelo next_run_at; nada se perde.
    console.error("prospect_enqueue_failed", { id });
  }
}

// Pausar, retomar, cancelar e seguir sem a busca no mapa: decisão da pessoa, registrada como tal.
export async function controlJob(request, env, actor, rid, id, action) {
  requireRole(actor, WRITE_ROLES);
  const j = await jobOf(env, actor.tenant_id, id);
  const at = now();
  const state = parse(j.state_json, {});
  const done = ["done", "cancelled", "failed"].includes(j.status);
  let status = j.status, next = j.next_run_at, msg;
  if (action === "pause") {
    if (done || j.status === "paused") fail(409, "job_not_running", "A prospecção não está em andamento.");
    (status = "paused"), (next = null), (msg = "Pausada pela pessoa.");
  } else if (action === "resume") {
    if (!["paused", "needs_decision", "waiting"].includes(j.status)) fail(409, "job_not_paused", "Nada a retomar.");
    // Retomar uma decisão pendente refaz a etapa: a política nova (ou a configuração ajustada) é conferida de novo.
    const policy = await currentPolicy(env, actor.tenant_id);
    if (j.status === "needs_decision") delete state.decision;
    await commit(env, [s(env, "UPDATE prospect_jobs SET policy_id=? WHERE id=?", policy?.id ?? j.policy_id, id)]);
    (status = "queued"), (next = at), (msg = "Retomada pela pessoa.");
  } else if (action === "cancel") {
    if (done) fail(409, "job_finished", "A prospecção já terminou.");
    (status = "cancelled"), (next = null), (msg = "Cancelada pela pessoa; o que já foi cadastrado permanece, com rastreio.");
  } else if (action === "skip-browser") {
    if (state.waitingFor !== "browser_osm") fail(409, "not_waiting_browser", "A prospecção não está aguardando a busca no mapa.");
    state.osm = "skipped";
    delete state.waitingFor;
    (status = "queued"), (next = at), (msg = "Seguir sem a busca no mapa (decisão da pessoa).");
  }
  await commit(env, [
    s(env, "UPDATE prospect_jobs SET status=?,next_run_at=?,state_json=?,updated_at=?,finished_at=? WHERE id=?", status, next, JSON.stringify(state), at, status === "cancelled" ? at : j.finished_at, id),
    event(env, id, at, j.step, action === "cancel" ? "skipped" : "decision", msg),
    auditStatement(env, actor, rid, `prospect_job.${action.replace("-", "_")}`, "prospect_job", id, { fromStatus: j.status }),
  ]);
  if (status === "queued") await enqueue(env, id);
  return getJob(env, actor, id);
}

// POST /api/prospect/jobs/:id/act { action } — a pessoa executa a ação concreta indicada na pendência (seleção e
// autorização R12.7, ciência das limitações, aceite das candidatas, pedido dos indicadores ou nova verificação). Cada
// chamada usa a identidade da pessoa e o canal do painel; nada é atribuído à política. Depois, a prospecção retoma.
export async function actOnJob(request, env, actor, rid, id, call) {
  requireRole(actor, WRITE_ROLES);
  const j = await jobOf(env, actor.tenant_id, id);
  const state = parse(j.state_json, {});
  const i = await bodyJson(request);
  const act = state.decision?.action;
  if (j.status !== "needs_decision" || !act || act.id !== i.action) fail(409, "action_not_pending", "Esta ação não está pendente nesta prospecção.");
  const need = { approver: APPROVER_ROLES, admin: ADMIN_ROLES, write: WRITE_ROLES }[act.roles] ?? WRITE_ROLES;
  requireRole(actor, need);
  const input = parse(j.input_json, {});
  const panel = provenanceHeaders({ channel: "panel", executor: `${actor.display_name ?? actor.email ?? actor.id} (ação na prospecção)` });
  const must = (res, what) => {
    if (res.status >= 300) fail(res.status, res.data?.error?.code ?? "action_failed", `${what}: ${res.data?.error?.message ?? `HTTP ${res.status}`}`);
    return res.data;
  };
  let note, released = 0;
  if (act.id === "select_authorize") {
    if (!state.campaignId) {
      const p = await productL(env, actor.tenant_id, input.productId);
      const sel = must(await call(actor, `/api/country-analyses/${state.analysisId}/selections`, "POST", { items: [{ productId: p.id, label: commodityLabel(p), hs6: state.hs6 }] }, panel), "Seleção recusada");
      state.campaignId = sel.campaigns[0].id;
    }
    if (!state.searchId) {
      const prof = (await s(env, "SELECT profile_json FROM prospect_profiles WHERE id=?", j.profile_id).first())?.profile_json;
      const sizes = (parse(prof, DEFAULT_PROFILE).sizes?.order ?? []).filter((x) => ["small", "medium"].includes(x));
      const a = must(await call(actor, `/api/campaigns/${state.campaignId}/foreign-search`, "POST", { confirm: true, targetSizes: sizes.length ? sizes : ["small", "medium"], note: "Autorizada pela pessoa na prospecção (R12.7)." }, panel), "Busca não autorizada");
      state.searchId = a.id;
    }
    state.refs = { ...(state.refs ?? {}), campaignId: state.campaignId, searchId: state.searchId };
    state.steps = { ...state.steps, select: "done", authorize: "done" };
    note = "Seleção da commodity e autorização da busca registradas pela pessoa (R12.7).";
  } else if (act.id === "accept_candidates") {
    const ids = (act.ids ?? []).slice(0, 500);
    let accepted = 0;
    for (let k = 0; k < ids.length; k += 100) accepted += must(await call(actor, `/api/foreign-searches/${state.searchId}/discovery/accept`, "POST", { ids: ids.slice(k, k + 100) }, panel), "Cadastro recusado").accepted ?? 0;
    note = `${accepted} candidata(s) aceita(s) pela pessoa e cadastrada(s) em descoberta.`;
  } else if (act.id === "ack_limitations") {
    const r = must(await call(actor, `/api/rounds/${j.round_id}`, "GET", undefined, panel), "Rodada");
    must(await call(actor, `/api/rounds/${j.round_id}/preflight-ack`, "POST", { revision: r.revision }, panel), "Ciência recusada");
    note = "Ciência das limitações registrada pela pessoa.";
  } else if (act.id === "request_indicators") {
    const r = await requestCountryList(env, actor.tenant_id, input.location.iso3, { requestedBy: actor.id, reason: `Pedido na prospecção "${j.name}": país sem lista mensal ou com falha`, actor, rid });
    state.indicatorRequests = (state.indicatorRequests ?? 0) + (r.reused ? 0 : 1);
    delete state.indicators;
    note = r.reused ? "Geração dos indicadores já pedida hoje: acompanhando a mesma versão." : "Geração dos indicadores pedida pela pessoa (R12.15).";
  } else if (act.id === "answer_characteristic") {
    const value = str(i.value, "resposta", 80);
    if (!(act.options ?? []).some((o) => o.value === value)) fail(422, "invalid_answer", "Escolha uma das opções.");
    await recordCharacteristic(env, actor, rid, act.productId, act.key, value, `prospecção "${j.name}"`);
    note = `Característica informada pela pessoa: ${act.key.replace("classificacao:", "")} = ${value}.`;
    released = await releaseTwins(env, actor, rid, j.id, act, value);
  } else if (act.id === "retry") {
    note = "Nova verificação pedida pela pessoa.";
  } else fail(422, "action_not_supported", "Ação sem execução pelo servidor (abra a tela indicada).");
  delete state.decision;
  const at = now();
  const policy = await currentPolicy(env, actor.tenant_id);
  const nextStep = act.id === "select_authorize" ? "discover" : j.step;
  await commit(env, [
    s(env, "UPDATE prospect_jobs SET status='queued',step=?,next_run_at=?,state_json=?,policy_id=?,updated_at=? WHERE id=?", nextStep, at, JSON.stringify(state), policy?.id ?? j.policy_id, at, id),
    event(env, id, at, j.step, "decision", `${note}${released ? ` A mesma resposta destravou ${released} outra(s) prospecção(ões) do mesmo produto.` : ""} (${act.label})`),
    auditStatement(env, actor, rid, "prospect_job.action", "prospect_job", id, { action: act.id, step: j.step }),
  ]);
  await enqueue(env, id);
  return getJob(env, actor, id);
}

// Outras prospecções paradas na mesma pergunta (mesmo produto e característica) voltam à fila com a resposta já
// registrada: a pessoa responde uma vez.
async function releaseTwins(env, actor, rid, jobId, act, value) {
  const rows = (await s(env, "SELECT id,step,state_json FROM prospect_jobs WHERE tenant_id=? AND status='needs_decision' AND id<>?", actor.tenant_id, jobId).all()).results;
  const at = now();
  const stmts = [], ids = [];
  for (const r of rows) {
    const st = parse(r.state_json, {});
    const a = st.decision?.action;
    if (a?.id !== "answer_characteristic" || a.productId !== act.productId || a.key !== act.key) continue;
    delete st.decision;
    ids.push(r.id);
    stmts.push(
      s(env, "UPDATE prospect_jobs SET status='queued',next_run_at=?,state_json=?,updated_at=? WHERE id=? AND status='needs_decision'", at, JSON.stringify(st), at, r.id),
      event(env, r.id, at, r.step, "ok", `Característica do produto respondida noutra prospecção (${act.key.replace("classificacao:", "")} = ${value}) e reaproveitada do catálogo: sem nova pergunta.`),
    );
  }
  if (stmts.length) await commit(env, stmts);
  for (const id of ids) await enqueue(env, id);
  return ids.length;
}

// POST /api/prospect/jobs/:id/browser-osm — resposta do OpenStreetMap obtida pelo navegador (o servidor público recusa a
// Cloudflare). Entra pela rota de candidatas da rodada, com canal "panel": foi o navegador que consultou.
export async function browserOsm(request, env, actor, rid, id, call) {
  requireRole(actor, WRITE_ROLES);
  const j = await jobOf(env, actor.tenant_id, id);
  const state = parse(j.state_json, {});
  if (state.waitingFor !== "browser_osm" || !j.round_id) fail(409, "not_waiting_browser", "A prospecção não está aguardando a busca no mapa.");
  const i = await bodyJson(request);
  if (!Array.isArray(i.elements)) fail(422, "invalid_field", "Envie elements da resposta do OpenStreetMap.");
  const res = await call(actor, `/api/rounds/${j.round_id}/candidates`, "POST", { intake: "automatic", source: "osm-overpass", elements: i.elements }, provenanceHeaders({ channel: "panel", executor: "Navegador da pessoa (busca no mapa da prospecção)" }));
  if (res.status >= 300) fail(res.status, res.data?.error?.code ?? "candidates_failed", res.data?.error?.message ?? "Falha ao registrar as candidatas.");
  const at = now();
  state.discovered = (state.discovered ?? 0) + res.data.added;
  if (i.final !== false) {
    state.osm = "browser";
    delete state.waitingFor;
  }
  await commit(env, [
    s(env, "UPDATE prospect_jobs SET status=?,next_run_at=?,state_json=?,updated_at=? WHERE id=?", i.final !== false ? "queued" : j.status, i.final !== false ? at : j.next_run_at, JSON.stringify(state), at, id),
    event(env, id, at, "discover", "ok", `Busca no mapa feita pelo navegador: ${i.elements.length} objetos, ${res.data.added} candidatas novas, ${res.data.duplicates} já existentes.`),
  ]);
  if (i.final !== false) await enqueue(env, id);
  return getJob(env, actor, id);
}

// ---------------------------------------------------------------- execução
// Executa uma prospecção até terminar, precisar esperar (limite de fonte), precisar de decisão ou o tempo do ciclo acabar.
// deps.call(actor, path, method, body, headers): chamada interna às rotas do Compass. deps.fetch: rede (simulável).
export async function runJob(env, jobId, deps = {}) {
  const at0 = deps.now?.() ?? now();
  const token = crypto.randomUUID();
  const lease = await env.DB.prepare(
    "UPDATE prospect_jobs SET lease_until=?, lease_token=?, status=CASE WHEN status='queued' THEN 'running' ELSE status END WHERE id=? AND status IN ('queued','running','waiting') AND (lease_until IS NULL OR lease_until < ?) AND (next_run_at IS NULL OR next_run_at <= ?)",
  ).bind(addMs(at0, LEASE_MS), token, jobId, at0, at0).run();
  if (!lease.meta?.changes) return { skipped: true };
  let j = await s(env, "SELECT * FROM prospect_jobs WHERE id=?", jobId).first();
  // Exploração em segundo plano (src/prospect/explore.js): identidade de automação sob a política, sem conta de acesso.
  const actor = j.created_by === EXPLORER_ID ? await explorerActor(env, j.tenant_id) : await s(env, "SELECT id,tenant_id,email,display_name,role FROM users WHERE id=? AND status='active'", j.created_by).first();
  const state = parse(j.state_json, {});
  state.steps ??= {};
  const stmts = [];
  const log = (step, outcome, message, detail) => stmts.push(event(env, jobId, deps.now?.() ?? now(), step, outcome, message, detail));
  let status = "running", step = j.step, nextRunAt = null, summary = parse(j.summary_json), error = null;
  if (!actor) {
    log(step, "failed", "A pessoa que iniciou a prospecção não está mais ativa: a execução para.");
    status = "failed";
  } else {
    const policy = await currentPolicy(env, actor.tenant_id);
    const profile = (await s(env, "SELECT * FROM prospect_profiles WHERE id=?", j.profile_id).first()) ?? null;
    const ctx = {
      env, job: j, input: parse(j.input_json, {}), state, policy, profile: profile ? parse(profile.profile_json) : DEFAULT_PROFILE, profileVersion: profile?.version ?? 0,
      fetch: deps.fetch ?? fetch, now: () => deps.now?.() ?? now(), log, actor, deps, amendmentApproved: deps.amendmentApproved ?? AMENDMENT.approved,
      call: (path, method = "GET", body, extra = {}) => deps.call({ ...actor }, path, method, body, { ...provenanceHeaders({ channel: "automation", executor: EXECUTOR, authorization: policyAuth(policy) }), [REQUESTER_HEADER]: jobId, ...extra }),
    };
    const flow = FLOW[j.market];
    const t0 = Date.now();
    try {
      for (;;) {
        if (j.cycles + 1 > MAX_CYCLES) {
          log(step, "pending", "Limite de execuções desta prospecção atingido: para aqui, com o que já foi feito, para não consultar as fontes sem fim.");
          state.steps[step] = "pending";
          step = "report";
        }
        delete state.waitingFor;
        const handler = (j.market === "national" ? NATIONAL : INTERNATIONAL)[step];
        const r = await handler(ctx);
        if (r.decision) {
          state.decision = r.decision;
          state.steps[step] = "decision";
          log(step, "decision", r.decision.message, r.decision.items ? { items: r.decision.items } : undefined);
          status = "needs_decision";
          break;
        }
        if (r.waitFor) {
          if (r.summary) summary = r.summary;
          state.waitingFor = r.waitFor;
          state.steps[step] = "waiting";
          status = "waiting";
          nextRunAt = r.waitMs ? addMs(ctx.now(), r.waitMs) : null;
          break;
        }
        delete state.waitingFor; // a espera terminou: a etapa avançou
        state.steps[step] = r.outcome ?? "done";
        if (r.summary) summary = r.summary;
        if (r.jumpTo) {
          for (const k of flow.slice(flow.indexOf(step) + 1, flow.indexOf(r.jumpTo))) state.steps[k] ??= "skipped";
          step = r.jumpTo;
          continue;
        }
        const idx = flow.indexOf(step);
        if (idx === flow.length - 1) {
          status = "done";
          break;
        }
        step = flow[idx + 1];
        if (Date.now() - t0 > BUDGET_MS) {
          status = "queued";
          nextRunAt = ctx.now();
          break;
        }
      }
    } catch (e) {
      error = String(e?.message ?? e).slice(0, 500);
      log(step, "failed", `Falha inesperada na etapa: ${error}. A prospecção para aqui; o que já foi feito permanece.`);
      state.steps[step] = "failed";
      status = "failed";
    }
  }
  const at = deps.now?.() ?? now();
  // Grava só se o lease ainda é deste ciclo (outra execução concorrente não sobrescreve) e se ninguém pausou/cancelou.
  stmts.push(
    s(env, "UPDATE prospect_jobs SET status=CASE WHEN status IN ('paused','cancelled') THEN status ELSE ? END, step=?, state_json=?, summary_json=?, next_run_at=CASE WHEN status IN ('paused','cancelled') THEN NULL ELSE ? END, lease_until=NULL, lease_token=NULL, cycles=cycles+1, error=?, updated_at=?, finished_at=CASE WHEN ? IN ('done','failed') THEN ? ELSE finished_at END WHERE id=? AND lease_token=?",
      status, step, JSON.stringify(state), summary ? JSON.stringify(summary) : null, nextRunAt, error, at, status, at, jobId, token),
  );
  await commit(env, stmts);
  if (status === "queued") await enqueue(env, jobId);
  else if (status === "waiting" && nextRunAt && env.ASYNC_QUEUE) await enqueue(env, jobId, Math.ceil((Date.parse(nextRunAt) - Date.parse(at)) / 1000));
  return { status, step };
}

// Cron e prévia local: executa as prospecções devidas (poucas por vez).
export async function tick(env, tenant, deps = {}) {
  const at = deps.now?.() ?? now();
  const due = (await s(env, "SELECT id FROM prospect_jobs WHERE tenant_id=? AND status IN ('queued','running','waiting') AND next_run_at IS NOT NULL AND next_run_at<=? AND (lease_until IS NULL OR lease_until<?) ORDER BY next_run_at LIMIT 3", tenant, at, at).all()).results;
  const out = [];
  for (const d of due) out.push(await runJob(env, d.id, deps));
  return out;
}

// ---------------------------------------------------------------- etapas comuns
const ok = (res) => res.status < 300;
const errText = (res) => res.data?.error?.message ?? `HTTP ${res.status}`;
// Códigos SH6 confirmados do produto no catálogo (NCM de 8 dígitos vira o SH6 correspondente). Nada é inventado.
async function confirmedHs(env, productId) {
  const rows = (await s(env, "SELECT code FROM product_codes WHERE product_id=? AND status='confirmed' AND code_system IN ('HS','NCM')", productId).all()).results;
  return [...new Set(rows.map((r) => String(r.code).replace(/\D/g, "").slice(0, 6)).filter((c) => c.length === 6))];
}
// Pedido automático dos indicadores (R12.15: atualização fora do ciclo é do Administrador): só sob política concedida
// por Administrador que inclui esse pedido.
const indicatorsAllowed = (policy) => policy?.policy?.indicators === true && policy?.policy?.grantedByRole === "admin";
// Emenda da prospecção automática (R12.7, ciência e aceite pela política): proposta, não aprovada. Enquanto não for, cada
// um desses passos para numa ação concreta de uma pessoa.
const amendmentOn = (ctx) => ctx.amendmentApproved === true;
const INDICATOR_WAIT = { queued: "indicators_queued", processing: "indicators_processing", waiting_limit: "indicators_limit" };
function needsPolicy(ctx, market) {
  if (!ctx.policy) return { decision: { kind: "authorization", message: "Sem política de pesquisa de rotina vigente: conceda a política (Configurações → Prospecção automática) e retome. Sem ela, a pesquisa segue pelos passos manuais." } };
  if (!ctx.policy.policy.markets.includes(market)) return { decision: { kind: "scope", message: `A política vigente não cobre o mercado ${market === "national" ? "nacional" : "internacional"}.` } };
  return null;
}
const sizeRank = (profile, size) => {
  const order = profile.sizes?.order ?? DEFAULT_PROFILE.sizes.order;
  const i = order.indexOf(size ?? "unknown");
  return i < 0 ? order.length : i;
};

// ---------------------------------------------------------------- nacional (motor de rodadas)
// ---------------------------------------------------------------- responsáveis por compras (os dois mercados)
// Lotes de 5 com retomada; cada empresa tem prazo próprio (reexecutar não consulta de novo). O que o Compass executa:
// site oficial, aviso legal obrigatório e quadro societário. LinkedIn e busca web ficam como pesquisa assistida.
const PEOPLE_ROUNDS_MAX = 30;
async function peopleStep(ctx, { searchId = null, companyIds = [] }) {
  const st = (ctx.state.peopleRead ??= { rounds: 0, researched: 0, added: 0, searchDone: !searchId, listDone: !companyIds.length });
  if (st.done) return { outcome: "done" };
  st.rounds++;
  const r = !st.searchDone
    ? await ctx.call(`/api/foreign-searches/${searchId}/people/research`, "POST", {})
    : await ctx.call("/api/people/research-batch", "POST", { companyIds, limit: 5 });
  if (!ok(r)) {
    st.done = true;
    ctx.log("evidence", "pending", `Pesquisa de responsáveis por compras: ${errText(r)}. Fica como pendência por empresa.`);
    return { outcome: "pending" };
  }
  st.researched += r.data.researched ?? 0;
  st.added += r.data.added ?? 0;
  st.failed = (st.failed ?? 0) + (r.data.failed ?? 0);
  st.sitePending = (st.sitePending ?? 0) + (r.data.sitePending ?? 0);
  st.siteWaiting = (st.siteWaiting ?? 0) + (r.data.siteWaiting ?? 0);
  if (r.data.remaining && st.rounds < PEOPLE_ROUNDS_MAX) return { waitFor: "people", waitMs: 5_000 };
  if (!st.searchDone) { st.searchDone = true; if (!st.listDone) return { waitFor: "people", waitMs: 1_000 }; }
  else st.listDone = true;
  st.done = true;
  noteSiteGap(ctx, "people", st.siteWaiting ?? 0, "waiting");
  noteSiteGap(ctx, "people", (st.sitePending ?? 0) - (st.siteWaiting ?? 0));
  const gaps = [st.failed ? `${st.failed} com falha de fonte (nova tentativa na próxima pesquisa)` : null, st.siteWaiting ? `${st.siteWaiting} com site ou aviso legal aguardando o computador de pesquisa (aplicados na chegada)` : null, (st.sitePending ?? 0) - (st.siteWaiting ?? 0) > 0 ? `${st.sitePending - st.siteWaiting} sem leitura do site e do aviso legal (pendência técnica: leitura de site indisponível neste ambiente)` : null].filter(Boolean);
  ctx.log("evidence", gaps.length ? "partial" : "ok", `Responsáveis por compras (site oficial, aviso legal obrigatório e quadro societário, lidos pelo Compass): ${st.researched} empresa(s) pesquisada(s)${gaps.length ? ` — ${gaps.join("; ")}` : ""}, ${st.added} pessoa(s) nova(s) para conferência. Pessoa encontrada não é contato pronto: função de compras, alcance da commodity e autoridade ficam com o estado de cada evidência. LinkedIn e busca web só por pesquisa assistida.`);
  return { outcome: "done" };
}

// ---------------------------------------------------------------- canais publicados (os dois mercados)
// Lotes pequenos com retomada; a leitura vale 90 dias (falha, 7), então reexecutar não consulta de novo.
const CHANNEL_ROUNDS_MAX = 20;
async function channelsStep(ctx, scope) {
  const st = (ctx.state.channelRead ??= { rounds: 0, researched: 0, byStatus: {} });
  if (st.done) return { outcome: "done" };
  st.rounds++;
  const r = await ctx.call("/api/channels/research-batch", "POST", { ...scope, limit: 10 });
  if (!ok(r)) {
    st.done = true;
    ctx.log("evidence", "pending", `Canais publicados: ${errText(r)}. Fica como pendência por empresa.`);
    return { outcome: "pending" };
  }
  if (r.data.pending) {
    st.done = true;
    noteSiteGap(ctx, "channels", r.data.pendingCompanies ?? 0);
    ctx.log("evidence", "pending", `Canais publicados de ${r.data.pendingCompanies ?? 0} empresa(s) não lidos: ${r.data.pending} Nada foi marcado como "sem canal".`);
    return { outcome: "pending" };
  }
  st.researched += r.data.researched ?? 0;
  st.waiting = (st.waiting ?? 0) + (r.data.waiting ?? 0);
  for (const [k, n] of Object.entries(r.data.byStatus ?? {})) st.byStatus[k] = (st.byStatus[k] ?? 0) + n;
  if (r.data.remaining && st.rounds < CHANNEL_ROUNDS_MAX) return { waitFor: "channels", waitMs: 5_000 };
  st.done = true;
  const b = st.byStatus, incomplete = ["unavailable", "blocked", "blocked_by_robots", "js_required", "redirect_other_domain"].reduce((n, k) => n + (b[k] ?? 0), 0);
  noteSiteGap(ctx, "channels", st.waiting ?? 0, "waiting");
  ctx.log("evidence", incomplete || b.shared_site || st.waiting ? "partial" : "ok", `Canais publicados no site oficial: ${st.researched} empresa(s) lida(s) agora${st.waiting ? ` (${st.waiting} aguardando o computador de pesquisa; aplicadas na chegada)` : ""} — ${b.ok ?? 0} com canal, ${b.none_found ?? 0} sem canal nas páginas lidas, ${incomplete} com leitura incompleta (pendência), ${b.shared_site ?? 0} com site compartilhado (revisão), ${(b.no_site ?? 0) + (b.invalid_site ?? 0)} sem site oficial. Canal publicado não é validado para envio nem identifica o decisor.`);
  return { outcome: incomplete ? "partial" : "done" };
}

// ---------------------------------------------------------------- pendência técnica (leitura de sites)
// Leitura de site sem transporte seguro neste ambiente: registrada por etapa no estado do job e mostrada UMA vez no
// relatório, como pendência técnica (não se resolve por aprovação), nunca como ausência de CNPJ, canal, pessoa ou papel.
const noteSiteGap = (ctx, part, n, kind = "unavailable") => {
  if (!n) return;
  (ctx.state.siteGap ??= {})[part] = (ctx.state.siteGap[part] ?? 0) + n;
  if (kind === "waiting") ctx.state.siteGap.waiting = true;
};
function siteGapSummary(state) {
  const g = state.siteGap;
  if (!g) return null;
  if (g.waiting) {
    // Conciliação vencida (7 dias) não é reaberta nesta prospecção: o que chegar fica guardado para uma nova execução.
    const parts = [g.conciliate ? `${g.conciliate} site(s) de candidata sem leitura em 7 dias para conciliar o CNPJ (o que chegar depois fica guardado 7 dias para uma nova execução da mesma área; não reabre esta prospecção)` : null, g.channels ? `canais de ${g.channels} empresa(s)` : null, g.people ? `site e aviso legal de ${g.people} empresa(s) na pesquisa de pessoas` : null, g.roles ? `papel comercial de ${g.roles} candidata(s)` : null].filter(Boolean);
    return {
      parts,
      waiting: true,
      note: `Leituras de sites aguardando o computador de pesquisa: ${g.channels || g.people || g.roles ? "canais, pessoas e papel comercial são aplicados sozinhos quando ele as fizer" : "nenhuma será aplicada a esta prospecção"}${g.conciliate ? "; a conciliação pelo site não é reaberta" : ""}. Não depende de aprovação.`,
      action: "Deixar o computador de pesquisa ligado e conectado; nada a aprovar",
    };
  }
  const parts = [g.conciliate ? `${g.conciliate} site(s) de candidata sem CNPJ conciliado` : null, g.channels ? `canais de ${g.channels} empresa(s)` : null, g.people ? `site e aviso legal de ${g.people} empresa(s) na pesquisa de pessoas` : null, g.roles ? `papel comercial de ${g.roles} candidata(s) pelo site` : null].filter(Boolean);
  return {
    parts,
    note: `${NO_SITE_TRANSPORT} Não se resolve por aprovação.`,
    action: "Concluir a leitura dos sites na prévia local (que tem essa conexão) ou decidir a alternativa de leitura para o ambiente publicado",
  };
}

// ---------------------------------------------------------------- papel comercial (internacional)
const TRADER_REGISTRIES = new Set(["fr_registry", "no_registry"]);
const ROLE_ROUNDS_MAX = 12;
async function readRoles(ctx) {
  const { state } = ctx;
  state.roleRead ??= { rounds: 0, profiles: 0, sites: 0 };
  if (state.roleRead.done || state.roleRead.rounds >= ROLE_ROUNDS_MAX) return null;
  state.roleRead.rounds++;
  const d = await ctx.call(`/api/foreign-searches/${state.searchId}/discovery`);
  if (!ok(d)) return null;
  const items = [...(d.data.processors ?? []), ...(d.data.traders ?? [])];
  let more = false;
  if (items.some((c) => c.source === "de_coffee_assoc" && c.status !== "dismissed" && !c.validatedAt)) {
    const v = await ctx.call(`/api/foreign-searches/${state.searchId}/discovery/validate`, "POST", { limit: 40 });
    if (ok(v)) {
      // Continua enquanto o lote avança; perfil com falha de rede fica desconhecido (sem repetir sem fim).
      const left = [...(v.data.discovery?.processors ?? []), ...(v.data.discovery?.traders ?? [])].filter((c) => c.source === "de_coffee_assoc" && c.status !== "dismissed" && !c.validatedAt).length;
      state.roleRead.profiles += (v.data.checked ?? 0) - (v.data.failed ?? 0);
      more ||= (v.data.checked ?? 0) > (v.data.failed ?? 0) && left > 0;
    }
    else ctx.log("accept", "pending", `Perfis do diretório: ${errText(v)}. O papel dessas empresas fica desconhecido até a leitura.`);
  }
  const r = await ctx.call(`/api/foreign-searches/${state.searchId}/discovery/roles`, "POST", { limit: 25 });
  if (ok(r) && r.data.waiting) {
    // Aguardando o computador de pesquisa: espera limitada (as leituras são aplicadas na chegada); vencido o prazo, segue.
    state.roleRead.rounds--; // espera não conta como rodada de leitura
    const w = siteWait(ctx, "roles");
    if (w) return w;
    noteSiteGap(ctx, "roles", r.data.waiting, "waiting");
  } else if (ok(r) && r.data.pending) {
    // Sem transporte seguro: nenhuma rodada a mais muda isso (sem repetir); pendência técnica registrada uma vez.
    if (!state.roleRead.sitePending) noteSiteGap(ctx, "roles", r.data.remaining ?? 0);
    state.roleRead.sitePending = r.data.remaining ?? 0;
  } else if (ok(r)) { state.roleRead.sites += r.data.read ?? 0; more ||= (r.data.remaining ?? 0) > 0; }
  else ctx.log("accept", "pending", `Sites das empresas (papel comercial): ${errText(r)}. O papel fica pelo que as fontes já trouxeram.`);
  if (more && state.roleRead.rounds < ROLE_ROUNDS_MAX) return { waitFor: "roles", waitMs: 5_000 };
  state.roleRead.done = true;
  const after = await ctx.call(`/api/foreign-searches/${state.searchId}/discovery`);
  const b = after.data?.counts?.byRole ?? {};
  ctx.log("accept", "ok", `Papel comercial lido no diretório (${state.roleRead.profiles} perfil(is)) e nos sites das empresas (${state.roleRead.sites}): ${b.consumer_processor ?? 0} consumidor/processador, ${b.importer ?? 0} importador, ${b.trader ?? 0} trader, ${b.distributor ?? 0} distribuidor; ${b.multiple ?? 0} com mais de um papel, ${b.unknown ?? 0} desconhecido(s), ${b.review ?? 0} em revisão por conflito. Papel não prova compra, importação do Brasil nem decisão.`);
  return null;
}

// ---------------------------------------------------------------- empresas já cadastradas (os dois mercados)
// Antes de procurar só empresas novas: as já cadastradas com atividade compatível com a commodity, no raio (nacional)
// ou no país (internacional), ainda sem relação com este produto. Compatibilidade é motivo para investigar, não prova
// de compra: a relação entra "não confirmada" (trader/distribuidor separado), com motivo e fonte, sem copiar de outra
// commodity a confirmação de compra, o decisor ou o contato. Retomada reaproveita o que já foi feito (sem duplicar).
async function existingStep(ctx, market) {
  const { env, state, input, policy } = ctx;
  if (state.existing) return { outcome: state.existing.outcome };
  const tenant = ctx.job.tenant_id;
  const p = await productL(env, tenant, input.productId);
  let args;
  if (market === "national") {
    const m = (input.location.municipalityCode ? await s(env, "SELECT lat,lon FROM municipalities WHERE ibge_code=?", Number(input.location.municipalityCode)).first() : null)
      ?? await s(env, "SELECT lat,lon FROM municipalities WHERE uf=? AND lower(name)=lower(?)", input.location.region, input.location.municipality).first();
    if (!m) {
      ctx.log("existing", "pending", "Origem sem coordenada na base oficial de municípios: o reaproveitamento por distância fica pendente.");
      state.existing = { outcome: "pending", count: 0, items: [] };
      return { outcome: "pending" };
    }
    args = { market, origin: m, radiusKm: input.radius.value * (input.radius.unit === "mi" ? 1.609344 : 1) };
  } else args = { market, iso2: input.location.iso2 };
  const items = await existingCompatible(env, tenant, { product: p, ...args });
  const register = policy?.policy?.autoRegisterDiscovery === true;
  const added = register && items.length ? await addRelationsToInvestigate(env, tenant, { product: p, items, policy, jobId: ctx.job.id }) : 0;
  const users = items.filter((x) => !x.trader), traders = items.filter((x) => x.trader);
  const restricted = items.filter((x) => x.restrictions?.length);
  state.existing = {
    outcome: "done", count: items.length, added,
    items: items.slice(0, 50).map((x) => ({ companyId: x.companyId, name: x.name, km: x.km, reasons: x.reasons, trader: x.trader, otherProducts: x.otherProducts, restrictions: x.restrictions })),
  };
  ctx.log("existing", "ok", items.length
    ? `Empresas já cadastradas com atividade compatível com ${p.variant_name}: ${users.length} usuária(s)${traders.length ? ` e ${traders.length} trader(s)/distribuidor(es), separados` : ""}${market === "national" ? " dentro do raio" : " no país"}. ${register ? `Relação "a investigar" com este produto registrada em ${added} (automação sob a política; compatibilidade não prova compra).` : "A política não inclui cadastro em descoberta: listadas, sem relação registrada."} Compra, decisor e contato de outras commodities não foram copiados.${restricted.length ? ` ${restricted.length} com restrição vigente (pausa ou supressão), que continua valendo para qualquer commodity.` : ""}`
    : `Nenhuma empresa já cadastrada com atividade compatível com ${p.variant_name}${market === "national" ? " dentro do raio" : " no país"} (atividade registrada na consulta cadastral, atividade publicada ou relação com commodity de uso em ração). Segue a busca de empresas novas.`,
    { count: items.length, added });
  return {};
}

const NATIONAL = {
  async plan(ctx) {
    const gate = needsPolicy(ctx, "national");
    if (gate) return gate;
    const { input, profile, policy, state } = ctx;
    const radiusKm = input.radius.value * (input.radius.unit === "mi" ? 1.609344 : 1);
    if (radiusKm > policy.policy.maxRadiusKm) return { decision: { kind: "scope", message: `Raio de ${Math.round(radiusKm)} km acima do limite da política (${policy.policy.maxRadiusKm} km): mudança material de escopo, exige decisão.` } };
    const p = await productL(ctx.env, ctx.job.tenant_id, input.productId);
    // Perfil de comprador da diretriz da franquia (quando a aba existe) escolhe os segmentos antes das consultas.
    const guide = guidedSegments(guidelineFor(input.guidelineKey ?? ""), profile.segmentsByCommodity?.[p.commodity] ?? SEGMENT_PRESETS[p.commodity] ?? {}, SEGMENT_PRESETS[p.commodity] ?? {});
    const segments = guide.segments;
    if (guide.guided && !state.buyerProfileLogged) {
      state.buyerProfileLogged = true;
      ctx.log("plan", "ok", `Segmentos pelo perfil de comprador da diretriz ${input.guidelineKey}: ${Object.values(segments).map((x) => x.label).join("; ")}.${guide.withoutRules.length ? ` Sem regra de descoberta nas fontes automáticas (só arquivo ou pesquisa assistida): ${guide.withoutRules.join("; ")}.` : ""}`);
    }
    const allowed = profile.sources?.national ?? [];
    // Fontes aplicáveis aos segmentos desta commodity (src/sources-applicable.js); o perfil pode só restringir.
    const applicable = nationalSources(segments);
    const sources = applicable.config.filter((x) => allowed.includes(x.id));
    if (!state.roundId) {
      const config = {
        id: slug(`prospeccao-${p.commodity}-${input.location.municipality}-${input.radius.value}`),
        commodity: { code: p.commodity, label: commodityLabel(p), productId: p.id, ...(varietyOf(p) ? { variety: varietyOf(p) } : {}), segments, nameHints: [], restrictionHints: varietyOf(p) === "não GMO" ? [] : [] },
        buyer: { roles: profile.roles?.priority ?? ["final_consumer", "processor"], separate: profile.roles?.separate ?? ["reseller", "trader"] },
        origin: input.location,
        radius: { value: input.radius.value, unit: input.radius.unit, method: "haversine" },
        nearLimit: { fraction: 0.1 },
        priorities: { size: (profile.sizes?.order ?? []).filter((x) => SIZES.has(x)), segments: [] },
        sources,
        evidence: { confirming: profile.evidence?.confirming ?? ["own_source", "official_record"] },
        locale: { language: "pt-BR", timezone: "America/Sao_Paulo" },
        compliance: { scope: "br_email_automatic" },
        // Oferta (versão) ou inteligência de mercado: referência guardada também na rodada.
        offer: input.offer ?? null, mode: input.mode ?? "market_intelligence", guidelineKey: input.guidelineKey ?? null,
      };
      const res = await ctx.call("/api/rounds", "POST", { name: `Prospecção — ${ctx.job.name}`, config });
      if (!ok(res)) return { decision: { kind: "configuration", message: `A rodada não pôde ser configurada: ${errText(res)}`, items: res.data?.error?.details?.ufs ? [`Estados possíveis: ${res.data.error.details.ufs.join(", ")}`] : undefined } };
      state.roundId = res.data.id;
      state.refs = { ...(state.refs ?? {}), roundId: res.data.id };
      await commit(ctx.env, [s(ctx.env, "UPDATE prospect_jobs SET round_id=? WHERE id=?", res.data.id, ctx.job.id)]);
      ctx.log("plan", "ok", `Segmentos: ${Object.values(segments).map((g) => g.label).join(", ") || "nenhum sugerido"}. Fontes aplicáveis: ${applicable.items.filter((x) => x.status === "available").map((x) => x.label).join("; ") || "nenhuma automática"}.${applicable.items.some((x) => x.status === "pending") ? ` Pendentes: ${applicable.items.filter((x) => x.status === "pending").map((x) => `${x.label} (${x.note})`).join("; ")}.` : ""}`, { segments: Object.keys(segments), sources: sources.map((x) => x.id) });
      if (!Object.keys(segments).length) ctx.log("plan", "pending", `Não há segmentos compradores sugeridos para ${commodityLabel(p)}: a busca automática não tem o que procurar. Ajuste o perfil comprador (segmentos por commodity) ou use importação e pesquisa assistida (recursos complementares).`);
    }
    // Limitações. Com a emenda aprovada, a política cobre as já aceitas (ciência registrada como da política). Sem ela, a
    // regra vigente das rodadas pede a ciência de uma pessoa: para numa ação concreta.
    const r = await ctx.call(`/api/rounds/${state.roundId}`);
    if (!amendmentOn(ctx) && r.data.preflight.requiresAcknowledgement && !r.data.acknowledged)
      return { decision: { kind: "limitations_ack", category: "rule", message: "Antes de executar, a regra vigente das rodadas pede a ciência de uma pessoa sobre as limitações desta configuração. A ciência pela política depende da emenda proposta, ainda não aprovada.", items: (r.data.preflight.items ?? []).filter((x) => x.level !== "supported").map((x) => `${x.area}: ${x.message}`), action: { id: "ack_limitations", label: "Registrar ciência das limitações e continuar", roles: "write" } } };
    const uncovered = uncoveredLimitations(r.data.preflight, policy.policy);
    if (uncovered.length) return { decision: { kind: "limitations", message: "A configuração tem limitações que a política de pesquisa não cobre: exigem ciência da pessoa.", items: uncovered.map((x) => `${x.area}: ${x.message}`) } };
    if (r.data.preflight.requiresAcknowledgement && !r.data.acknowledged) {
      const ack = await ctx.call(`/api/rounds/${state.roundId}/preflight-ack`, "POST", { revision: r.data.revision, policyId: policy.id });
      if (!ok(ack)) return { decision: { kind: "limitations", message: `Ciência pela política recusada: ${errText(ack)}` } };
      ctx.log("plan", "ok", `Limitações conhecidas cobertas pela política de pesquisa v${policy.version} (ciência registrada como da política, não como clique).`);
    }
    return {};
  },
  existing: (ctx) => existingStep(ctx, "national"),
  async discover(ctx) {
    const { state } = ctx;
    const r = await ctx.call(`/api/rounds/${state.roundId}`);
    const ids = (r.data.config.sources ?? []).map((x) => x.id);
    state.coverage ??= {};
    // ABIC (café): lista pública de torrefadoras certificadas, filtrada pelos estados da área da rodada.
    if (ids.includes("abic-certificados") && !state.coverage["abic-certificados"]) {
      try {
        const area = await ctx.call(`/api/rounds/${state.roundId}/area`);
        const ufs = new Set(area.data?.summary?.regions ?? []);
        const all = await fetchAbicRoasters(ctx.fetch);
        const inArea = all.filter((x) => ufs.has(x.uf));
        if (inArea.length) {
          const res = await ctx.call(`/api/rounds/${state.roundId}/candidates`, "POST", { intake: "automatic", source: "abic-certificados", candidates: inArea.map((x) => ({ name: x.name, uf: x.uf, products: x.products })) });
          if (!ok(res)) throw new Error(errText(res));
          state.discovered = (state.discovered ?? 0) + res.data.added;
        }
        state.abicNames = inArea.map((x) => x.name);
        state.coverage["abic-certificados"] = { status: inArea.length ? "ok" : "empty", count: inArea.length, note: `${inArea.length} de ${all.length} torrefadoras certificadas estão nos estados da área (${[...ufs].join(", ")}); a lista traz só nome e estado: município e CNPJ a identificar` };
        ctx.log("discover", inArea.length ? "ok" : "partial", `ABIC (lista pública de torrefadoras certificadas): ${state.coverage["abic-certificados"].note}.`);
      } catch (e) {
        state.coverage["abic-certificados"] = { status: "unavailable", count: 0, note: e.message };
        ctx.log("discover", "pending", `ABIC indisponível: ${e.message}. Fonte pendente; as demais seguem.`);
      }
    }
    const hasOsm = ids.includes("osm-overpass");
    if (!hasOsm) {
      if (!ids.includes("abic-certificados")) ctx.log("discover", "pending", "Nenhuma fonte de descoberta automática aplicável a esta commodity no Brasil. Candidatas por importação ou pesquisa assistida, fora do percurso principal.");
      return { outcome: ids.includes("abic-certificados") ? "partial" : "pending" };
    }
    if (["server", "browser", "skipped"].includes(state.osm)) return {};
    const q = await ctx.call(`/api/rounds/${state.roundId}/osm-query`);
    if (!ok(q)) {
      ctx.log("discover", "failed", `Consulta ao mapa não montada: ${errText(q)}`);
      return { outcome: "pending" };
    }
    let res, status = null;
    try {
      res = await ctx.fetch(q.data.endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "eag-compass-prospeccao (uso pessoal, baixo volume)" }, body: `data=${encodeURIComponent(q.data.query)}`, signal: AbortSignal.timeout?.(60_000) });
      status = res.status;
    } catch (e) {
      status = e?.name === "TimeoutError" ? "timeout" : "rede";
    }
    if (res?.ok) {
      const data = await res.json();
      const els = (data.elements ?? []).map((e) => ({ type: e.type, id: e.id, lat: e.lat, lon: e.lon, center: e.center, tags: e.tags }));
      let added = 0, dup = 0, part = [];
      const flush = async () => {
        if (!part.length) return;
        const x = await ctx.call(`/api/rounds/${state.roundId}/candidates`, "POST", { intake: "automatic", source: "osm-overpass", elements: part });
        if (ok(x)) (added += x.data.added), (dup += x.data.duplicates);
        part = [];
      };
      for (const e of els) {
        if (JSON.stringify(part).length + JSON.stringify(e).length > 45000) await flush();
        part.push(e);
      }
      await flush();
      state.osm = "server";
      state.discovered = (state.discovered ?? 0) + added;
      state.coverage["osm-overpass"] = { status: els.length ? "ok" : "empty", count: els.length, note: els.length ? `${added} candidatas novas` : "nenhum estabelecimento com as etiquetas do segmento nesta consulta (não prova ausência de compradores)" };
      ctx.log("discover", els.length ? "ok" : "partial", els.length ? `Mapa colaborativo (pelo servidor): ${els.length} objetos, ${added} candidatas novas, ${dup} já existentes. Indício: provisórias até a consulta cadastral.` : "Mapa colaborativo: nenhum estabelecimento com as etiquetas do segmento nesta consulta. Isso não prova que não há compradores; as outras fontes seguem.");
      return {};
    }
    // 429/504/rede: tenta de novo poucas vezes; recusa da Cloudflare (521/522/403) não adianta repetir pelo servidor.
    state.osmRetries = (state.osmRetries ?? 0) + 1;
    if ([429, 502, 503, 504, "timeout", "rede"].includes(status) && state.osmRetries <= MAX_SOURCE_RETRIES) {
      ctx.log("discover", "waiting", `Mapa colaborativo indisponível (${status}); nova tentativa automática em 2 minutos (${state.osmRetries}/${MAX_SOURCE_RETRIES}).`);
      return { waitFor: "source_retry", waitMs: 120_000 };
    }
    state.coverage["osm-overpass"] = { status: "unavailable", count: 0, note: `recusou o servidor (${status}); depende do navegador` };
    ctx.log("discover", "pending", `O servidor público do mapa colaborativo recusou o servidor do Compass (${status}). Esta busca depende do navegador: ao abrir a prospecção, o painel faz a consulta e o restante continua no servidor. Também é possível seguir sem ela.`);
    return { waitFor: "browser_osm" };
  },
  async conciliate(ctx) {
    const { state, env } = ctx;
    // Candidatas provisórias com site publicado (vindo do mapa): lê o site e traz o CNPJ publicado, com a página como fonte.
    const rows = (await s(env, "SELECT payload_json FROM round_candidates WHERE round_id=?", state.roundId).all()).results.map((x) => parse(x.payload_json, {}));
    const bySite = new Map();
    for (const c of rows) if (!c.registrationId && c.hints?.website) bySite.set(c.hints.website, c);
    state.sites ??= {};
    const todo = [...bySite.entries()].filter(([w]) => !state.sites[w]);
    if (!bySite.size) {
      ctx.log("conciliate", "skipped", "Nenhuma candidata provisória com site publicado: nada a conciliar pelo site.");
      return { outcome: "skipped" };
    }
    const batch = todo.slice(0, SITES_PER_CYCLE);
    const found = [];
    // Site publicado por mais de uma candidata (nomes diferentes): domínio de grupo ou compartilhado não comprova identidade
    // jurídica; o CNPJ lido não é atribuído automaticamente a nenhuma delas.
    const namesByHost = new Map();
    for (const c of rows) if (!c.registrationId && c.hints?.website) {
      const h = hostOf(withScheme(c.hints.website));
      if (h) namesByHost.set(h, new Set([...(namesByHost.get(h) ?? []), c.name]));
    }
    const transport = siteTransport(env, ctx.deps);
    // Sem transporte seguro nem executor: nenhum site lido nem marcado como lido; pendência técnica (não "CNPJ não publicado").
    if (!siteCapability(env, ctx.deps)) {
      noteSiteGap(ctx, "conciliate", todo.length);
      ctx.log("conciliate", "pending", `${NO_SITE_TRANSPORT} ${todo.length} site(s) de candidata(s) não lido(s); essas candidatas seguem sem o CNPJ que o site publicaria.`);
      return { outcome: "pending" };
    }
    // Com o executor, todos os sites pendentes são pedidos de uma vez (nenhuma leitura no Worker); localmente, em lotes.
    const list = transport ? batch : todo;
    const waiting = [];
    for (const [website, c] of list) {
      const sharedBy = namesByHost.get(hostOf(withScheme(website)))?.size ?? 0;
      if (sharedBy > 1) {
        state.sites[website] = { pages: 0, cnpjs: [], emails: [], pending: `site publicado por ${sharedBy} candidatas diferentes: identidade a conferir, CNPJ não atribuído automaticamente` };
        continue;
      }
      let read;
      try {
        read = await siteRead(env, { ...ctx.deps, requesters: [ctx.job.id] }, { tenant: ctx.actor.tenant_id, kind: "company_site", args: { website }, subject: { type: "round", id: state.roundId } });
      } catch {
        read = { result: await readCompanySite(website, null) }; // endereço recusado: pendência com o motivo, sem leitura
      }
      if (read.pending?.state === "refused") read = { result: { pages: [], cnpjs: [], emails: [], pending: read.pending.note } };
      if (read.pending) {
        waiting.push(website); // não marcado como lido: volta a ser conferido quando o resultado chegar
        continue;
      }
      const r = read.result;
      state.sites[website] = { pages: r.pages.length, cnpjs: r.cnpjs, emails: r.emails, pending: r.pending ?? null };
      for (const cnpj of r.cnpjs.slice(0, 3)) found.push({ name: c.name, registrationId: cnpj, website, sourceUrl: r.pages[0] });
    }
    if (found.length) {
      const res = await ctx.call(`/api/rounds/${state.roundId}/candidates`, "POST", { intake: "automatic", source: "company-site", candidates: found });
      if (!ok(res)) ctx.log("conciliate", "failed", `Registro do CNPJ lido no site recusado: ${errText(res)}`);
    }
    const readNow = list.filter(([w]) => state.sites[w]);
    if (readNow.length) {
      const read = readNow.filter(([w]) => state.sites[w].cnpjs.length).length;
      ctx.log("conciliate", read ? "ok" : "partial", `Sites lidos: ${readNow.length} (CNPJ publicado em ${read}; e-mail geral em ${readNow.filter(([w]) => state.sites[w].emails.length).length}). ${readNow.filter(([w]) => state.sites[w].pending).map(([w]) => `${new URL(/^https?:/.test(w) ? w : "https://" + w).host}: ${state.sites[w].pending}`).join("; ")}`.trim());
    }
    if (waiting.length) {
      const first = !ctx.state.siteWait?.conciliate;
      const w = siteWait(ctx, "conciliate");
      if (w) {
        if (first) ctx.log("conciliate", "waiting", `${waiting.length} site(s) de candidata pedidos ao computador de pesquisa; a conciliação continua quando as leituras voltarem (sem nova consulta enquanto ele estiver desligado).`);
        return w;
      }
      noteSiteGap(ctx, "conciliate", waiting.length, "waiting");
      // Os pedidos desta prospecção se encerram aqui (ela segue sem eles); a leitura que chegar fica para uma nova execução.
      await expireRequestsStatement(env, ctx.actor.tenant_id, { requester: ctx.job.id, subjectType: "round", subjectId: state.roundId, note: "prazo de espera de 7 dias vencido: a prospecção seguiu sem esta leitura" }).run();
      ctx.log("conciliate", "pending", `${waiting.length} site(s) ainda sem leitura do computador de pesquisa depois de 7 dias: a prospecção segue; as leituras que chegarem ficam disponíveis para a próxima.`);
      return { outcome: "pending" };
    }
    if (todo.length > list.length) return { waitFor: "sites", waitMs: 5_000 };
    return { outcome: "done" };
  },
  async lookup(ctx) {
    const { state } = ctx;
    const r = await ctx.call(`/api/rounds/${state.roundId}`);
    if (!r.data.candidates.length) {
      ctx.log("lookup", "skipped", "Sem candidatas: nada a consultar.");
      return { outcome: "skipped" };
    }
    const run = await ctx.call(`/api/rounds/${state.roundId}/run`, "POST", {});
    if (!ok(run)) {
      ctx.log("lookup", "failed", `Execução recusada: ${errText(run)}`);
      return { outcome: "pending" };
    }
    const lk = run.data.lookups ?? {};
    state.lookupRuns = (state.lookupRuns ?? 0) + 1;
    const deferred = run.data.deferred ?? lk.deferred ?? 0;
    ctx.log("lookup", deferred ? "waiting" : "ok", `Execução ${state.lookupRuns}: ${run.data.total} estabelecimentos (novos ${run.data.counters.created}, alterados ${run.data.counters.updated}); consultas feitas ${lk.fetched ?? 0}, reaproveitadas ${lk.cached ?? 0}, adiadas ${deferred}, com falha ${lk.failed ?? 0}.`, { lookups: lk, total: run.data.total, review: run.data.review });
    if (deferred && state.lookupRuns < 40) return { waitFor: "rate_limit", waitMs: WAIT_LIMIT_MS };
    if (deferred) ctx.log("lookup", "pending", `${deferred} consulta(s) ainda adiada(s) depois de ${state.lookupRuns} execuções: ficam como pendência.`);
    return { outcome: lk.failed ? "partial" : "done" };
  },
  async register(ctx) {
    const { state, policy } = ctx;
    if (!policy.policy.autoRegisterDiscovery) {
      ctx.log("register", "pending", "A política não inclui cadastro em descoberta: cadastre pela rodada.");
      return { outcome: "pending" };
    }
    const r = await ctx.call(`/api/rounds/${state.roundId}`);
    if (!r.data.results.length) return { outcome: "skipped" };
    const items = [];
    for (let k = 0; k < 20; k++) {
      const part = await ctx.call(`/api/rounds/${state.roundId}/register`, "POST", { mode: "discovery", productId: ctx.input.productId, screening: !!policy.policy.autoScreening });
      if (!ok(part)) {
        ctx.log("register", "failed", `Cadastro recusado: ${errText(part)}`);
        return { outcome: "pending" };
      }
      items.push(...part.data.items);
      if (!part.data.remaining) break;
    }
    const n = (k) => items.filter((x) => x.outcome === k).length;
    ctx.log("register", n("failed") ? "partial" : "ok", `Cadastro em descoberta: ${n("created")} criada(s), ${n("relation_added")} já cadastrada(s) com a relação deste produto acrescentada (relações com outras commodities preservadas), ${n("already_exists")} já existiam com esta relação (reaproveitadas, sem duplicar), ${n("failed")} falha(s). Exceções e conferências ficam na fila de revisão. ${policy.policy.autoScreening ? "Triagem de sanções executada junto." : "Sem triagem automática."} Nenhum contato, ficha ou envio criado.`);
    return { outcome: n("failed") ? "partial" : "done" };
  },
  async evidence(ctx) {
    const { state } = ctx;
    const r = await ctx.call(`/api/rounds/${state.roundId}`);
    const res = r.data.results;
    const proved = res.filter((x) => x.assessment?.commodityUse?.status === "proved").length;
    const purchase = res.filter((x) => x.assessment?.purchase?.status === "proved").length;
    // Canal geral lido no site da empresa (mesmo CNPJ): registrado na empresa cadastrada, com a página como fonte.
    const byCnpj = new Map();
    for (const v of Object.values(state.sites ?? {})) for (const c of v.cnpjs) byCnpj.set(c, v.emails);
    state.channels ??= {};
    let added = 0, without = 0;
    for (const x of res.filter((y) => y.registration?.company_id)) {
      const emails = byCnpj.get(String(x.registrationId ?? "").replace(/\D/g, "")) ?? [];
      if (!emails.length) { without++; continue; }
      for (const e of emails.slice(0, 2)) {
        const k = `${x.registration.company_id}|${e.email}`;
        if (state.channels[k]) continue;
        const c = await ctx.call(`/api/companies/${x.registration.company_id}/channels`, "POST", { email: e.email, sourceUrl: e.url, sourceKind: "company_site" });
        state.channels[k] = ok(c) ? "added" : c.data?.error?.code === "channel_duplicate" ? "exists" : "failed";
        if (ok(c)) added++;
      }
    }
    // Site que publica o mesmo CNPJ da empresa cadastrada: passa a ser o site dela (se ainda não tem); os canais
    // publicados são lidos pela regra única, junto das empresas já cadastradas reaproveitadas.
    const sites = [];
    for (const [website, v] of Object.entries(state.sites ?? {}))
      for (const x of res.filter((y) => y.registration?.company_id && v.cnpjs.includes(String(y.registrationId ?? "").replace(/\D/g, "")))) sites.push({ companyId: x.registration.company_id, website, basis: "site que publica o CNPJ da empresa" });
    const ch = await channelsStep(ctx, { sites, companyIds: [...res.filter((y) => y.registration?.company_id).map((y) => y.registration.company_id), ...(state.existing?.items ?? []).map((x) => x.companyId)] });
    if (ch.waitFor) return ch;
    // Responsáveis por compras (site oficial e quadro societário), nas empresas cadastradas e nas reaproveitadas.
    const pp = await peopleStep(ctx, { companyIds: [...res.filter((y) => y.registration?.company_id).map((y) => y.registration.company_id), ...(state.existing?.items ?? []).map((x) => x.companyId)] });
    if (pp.waitFor) return pp;
    ctx.log("evidence", without ? "partial" : "ok", `Evidências das fontes: uso da commodity comprovado em ${proved}, compra de terceiros comprovada em ${purchase} de ${res.length} (atividade registrada não comprova consumo). Canal geral publicado no site registrado em ${added} empresa(s); ${without} sem canal encontrado (pendência). Canal registrado não autoriza contato.`);
    return { outcome: without ? "partial" : "done" };
  },
  async priority(ctx) {
    const order = (ctx.profile.sizes?.order ?? []).map((x) => ({ medium: "médias", small: "pequenas", large: "grandes (com canal adequado)", micro: "micro", unknown: "porte desconhecido" })[x] ?? x);
    ctx.log("priority", "ok", `Prioridade pelo perfil comprador v${ctx.profileVersion}: ${order.join(" > ")}; consumidor final e fabricante antes de distribuidor e trader; com evidência de operação antes de só atividade registrada.`);
    return {};
  },
  async report(ctx) {
    const r = await ctx.call(`/api/rounds/${ctx.state.roundId}`);
    const res = r.data.results ?? [];
    const registered = res.filter((x) => x.registration);
    const queue = res.filter((x) => x.needsReview && !x.registration);
    const ranked = registered
      .map((x) => {
        const channel = Object.keys(ctx.state.channels ?? {}).some((k) => k.startsWith(`${x.registration.company_id}|`) && ctx.state.channels[k] !== "failed");
        const size = x.sizeHint ?? "unknown";
        return { name: x.names?.[0], key: x.key, companyId: x.registration.company_id, municipality: x.municipality, distance: x.distance?.label ?? null, km: x.distance?.km ?? null, size, segment: x.segment, status: x.status, operation: x.assessment?.operation?.status, use: x.assessment?.commodityUse?.status, purchase: x.assessment?.purchase?.status, channel, note: size === "large" && !channel ? "grande sem canal adequado: mantida, prioridade baixa" : null, screening: x.screening ? (x.screening.matches ? "ocorrência a revisar" : x.screening.valid ? "sem ocorrência" : "vencida ou incompleta") : "não executada" };
      })
      .sort((a, b) => (a.note ? 1 : 0) - (b.note ? 1 : 0) || sizeRank(ctx.profile, a.size) - sizeRank(ctx.profile, b.size) || (b.operation === "proved") - (a.operation === "proved") || (a.km ?? 1e9) - (b.km ?? 1e9));
    const lk = r.data.lastRun?.lookups ?? {};
    const cov = ctx.state.coverage ?? {};
    if (ctx.state.osm === "browser") cov["osm-overpass"] = { status: "ok", count: null, note: "consultado pelo navegador" };
    if (ctx.state.osm === "skipped") cov["osm-overpass"] = { status: "unavailable", count: 0, note: "não consultado (decisão de seguir sem a busca no mapa)" };
    const sitesRead = Object.values(ctx.state.sites ?? {});
    const gap = siteGapSummary(ctx.state);
    if (ctx.state.siteGap?.conciliate) cov["company-site"] = { status: "unavailable", count: 0, note: `leitura de site indisponível neste ambiente: ${ctx.state.siteGap.conciliate} site(s) não lido(s) — pendência técnica, não ausência de CNPJ publicado` };
    else cov["company-site"] = { status: sitesRead.length ? "ok" : "not_applicable", count: sitesRead.length, note: sitesRead.length ? `${sitesRead.filter((x) => x.cnpjs.length).length} de ${sitesRead.length} sites com CNPJ publicado` : "nenhuma candidata com site publicado" };
    cov["br-cnpj-ws"] = { status: lk.failed ? "partial" : "ok", count: (lk.fetched ?? 0) + (lk.cached ?? 0), note: `consulta só por CNPJ (não busca por nome); adiadas ${lk.deferred ?? 0}, falhas ${lk.failed ?? 0}` };
    const abicSet = new Set((ctx.state.abicNames ?? []).map((n) => n.toUpperCase()));
    const toIdentify = queue.filter((x) => (x.names ?? []).some((n) => abicSet.has(String(n).toUpperCase())));
    const queueRest = queue.filter((x) => !toIdentify.includes(x));
    const partial = Object.values(cov).some((x) => ["unavailable", "partial", "empty"].includes(x.status)) || toIdentify.length > 0 || (lk.deferred ?? 0) > 0 || !!gap;
    const summary = {
      market: "national",
      coverage: cov,
      partial,
      partialNote: partial ? "Pesquisa parcial: há fonte indisponível, sem resultado nesta consulta ou candidatas ainda sem CNPJ e município; o resultado não representa todos os compradores da área." : null,
      toIdentify: toIdentify.slice(0, 200).map((x) => ({ name: x.names?.[0], region: x.region ?? null, reason: "torrefadora certificada (ABIC): município e CNPJ a identificar" })),
      candidates: r.data.candidates.reduce((n, c) => n + c.n, 0),
      establishments: res.length,
      registered: registered.length,
      exceptions: queueRest.length,
      pendingLookups: lk.deferred ?? 0,
      failedLookups: lk.failed ?? 0,
      ranked: ranked.slice(0, 50),
      queue: queueRest.slice(0, 50).map((x) => ({ name: x.names?.[0], key: x.key, reasons: [...(x.reasons ?? []), ...(x.checks ?? [])].slice(0, 4) })),
      notCommercial: "Descoberta não é qualificação comercial: nenhuma empresa foi qualificada, contatada nem liberada para ficha ou envio.",
      nextAction: toIdentify.length && !registered.length ? `Identificar CNPJ e município de ${toIdentify.length} torrefadora(s) certificada(s) nos estados da área; sem CNPJ, nenhuma é cadastrada.` : queue.length ? `Revisar ${queue.length} pendência(s) na rodada (seção Conferir).` : registered.length ? "Qualificar as empresas cadastradas (evidência de compra e canal) antes de qualquer ficha." : "Nenhuma empresa cadastrada: ajustar segmentos ou trazer candidatas por importação ou pesquisa assistida.",
      roundId: ctx.state.roundId,
      existing: ctx.state.existing ?? null,
      technical: gap,
    };
    if (gap) summary.nextAction = `Pendência técnica (não depende de aprovação): ${gap.action}. Depois: ${summary.nextAction}`;
    // Compatibilidade com a oferta guardada nesta prospecção (ou inteligência de mercado pela diretriz): só leitura do
    // cadastro e das evidências, sem consulta externa; grava apenas o que mudou desde a última avaliação.
    const useOf = (x) => ({ use: x.assessment?.commodityUse?.status, useSource: (x.assessment?.commodityUse?.sources ?? []).map((e) => e.url ?? e.sourceUrl ?? e.source).find(Boolean) ?? null });
    summary.offerFit = await offerFitStep(ctx, [...registered.map((x) => ({ companyId: x.registration.company_id, name: x.names?.[0], hint: useOf(x) })), ...(ctx.state.existing?.items ?? []).map((x) => ({ companyId: x.companyId, name: x.name }))]);
    ctx.log("report", "ok", `Relatório: ${summary.candidates} candidata(s), ${summary.registered} cadastrada(s) em descoberta, ${summary.exceptions} na fila de exceções. ${summary.nextAction}`);
    return { summary };
  },
};

// ---------------------------------------------------------------- internacional (análise, seleção, busca, descoberta)
// Evidência de mercado do produto no país, por fonte, sem misturar as séries: importações declaradas pelo destino
// (Comtrade, CIF, anual) e exportações do Brasil para o destino (MDIC, FOB, mensal). Estados distintos: consulta não
// realizada, falha ou limite, sem declaração, resposta válida sem registros para os filtros, evidência positiva, sem
// código na fonte e, só em prévia ou teste, combinação sem simulação configurada (nunca apresentada como ausência real).
const EVIDENCE_TAG = { positive: "comércio registrado", no_record: "sem registros para os filtros", not_declared: "sem declaração no período", unavailable: "falha ou limite da fonte", not_queried: "consulta não realizada", no_source: "país sem código na fonte", no_simulation: "sem simulação configurada" };
function marketEvidence(ctx, a, hs, p, ind) {
  const country = ctx.input.location.country, iso3 = ctx.input.location.iso3;
  const codes = new Set(hs.map(String));
  const rows = (a.rows ?? []).filter((r) => codes.has(String(r.hs6)) || r.catalog?.confirmed?.some((c) => c.productId === p.id));
  const filters = `SH ${[...codes].join(", ")} (${commodityLabel(p)})`;
  const sim = ctx.env.SIMULATED_TRADE ? JSON.parse(ctx.env.SIMULATED_TRADE) : null;
  const stateOf = (src) => {
    const raw = a.sources?.[src] ?? {}, b = ind.bySource?.[src] ?? {};
    const st = raw.state ?? b.state, err = raw.error ?? raw.note ?? b.error;
    if (sim && !(sim[src] ?? []).includes(iso3)) return { state: "no_simulation" };
    if (!st || st === "pending") return { state: "not_queried" };
    if (st === "data_unavailable") return { state: err === "país sem código nesta fonte" ? "no_source" : "unavailable", error: err };
    if (st === "not_declared") return { state: "not_declared", lastPeriod: raw.lastDeclared ?? raw.lastPeriod ?? b.lastPeriod ?? null };
    return { state: "valid" };
  };
  const ctYears = a.sources?.comtrade?.years ?? [];
  const win = a.sources?.mdic?.window;
  const defs = [
    { key: "comtrade", label: `Importações declaradas por ${country} (Comtrade, CIF, anual; visão do importador)`, period: ctYears.length ? `${ctYears[0]}–${ctYears.at(-1)}` : "período não informado", pos: rows.filter((r) => r.comtrade?.years?.some((y) => (y.worldUsd ?? 0) > 0 || (y.brazilUsd ?? 0) > 0)) },
    { key: "mdic", label: `Exportações do Brasil para ${country} (MDIC, FOB, mensal; visão do Brasil)`, period: win ? `${win.from} a ${win.to} (${a.periodMonths} meses)` : "período não informado", pos: rows.filter((r) => r.mdic && (r.mdic.fobUsd > 0 || r.mdic.netKg > 0)) },
  ];
  const items = defs.map((d) => {
    const st = stateOf(d.key);
    const state = st.state === "valid" ? (d.pos.length ? "positive" : "no_record") : st.state === "no_simulation" ? "no_simulation" : d.pos.length ? "positive" : st.state;
    const text = {
      positive: `${d.label}: comércio registrado de ${filters} em ${d.period}.`,
      no_record: `${d.label}: resposta válida sem registros para ${filters} em ${d.period}. Não indica que ${country} não compra a commodity; só que esta fonte, com estes filtros e este período, não registrou.`,
      not_declared: `${d.label}: ${country} não declarou o período à fonte (última declaração: ${st.lastPeriod ?? "data não informada"}). Ausência de declaração não permite concluir que o país não importa.`,
      unavailable: `${d.label}: consulta com falha ou limite (${st.error ?? "sem detalhe"}). Não indica ausência de comércio.`,
      not_queried: `${d.label}: consulta ainda não realizada.`,
      no_source: `${d.label}: o país não tem código nesta fonte.`,
      no_simulation: `${d.label}: ${sim?.label ? `${sim.label} (prévia ou teste)` : "combinação sem simulação configurada nesta prévia ou teste"}; não representa ausência real de comércio.`,
    }[state];
    return { key: d.key, label: d.label, state, tag: EVIDENCE_TAG[state], period: d.period, filters, text, hs6: d.pos.map((r) => String(r.hs6)) };
  });
  return { items, positive: items.filter((x) => x.state === "positive") };
}
const varietyNote = (p) => (varietyOf(p) ? `Dados agregados de ${commodityLabel(p)} não comprovam aceitação ${varietyOf(p) === "GMO" ? "de GMO" : "da variedade não GMO"} nem identificam compradores individuais.` : `Dados agregados não identificam compradores individuais.`);
// Período mais longo ainda válido: o guardado da fonte mensal (anos do MDIC), no máximo 60 meses.
async function maxEvidenceMonths(env, tenant) {
  const p = await parameters(env, tenant);
  return Math.min(60, Math.max(12, (Number(p["trade_list_mdic_years:international"]) || 1) * 12));
}
// Pesquisa parada antes da busca de empresas: resumo do ponto alcançado, com a lacuna como pendência.
function gapSummary(ctx, ev, p, reason) {
  return {
    market: "international", country: ctx.input.location.country, companySearch: "not_started", stageReached: STEP_LABELS.analysis,
    candidates: null, registered: null, exceptions: 1, ranked: [],
    evidence: ev?.items ?? [],
    queue: [{ name: "Evidência de mercado", reasons: [`${reason}; detalhes por fonte em "Evidência de mercado do país"`] }],
    partial: true, partialNote: `Pesquisa interrompida antes da busca de empresas: ${reason}`,
    coverage: Object.fromEntries((ctx.state.applicable ?? []).map((x) => [x.key, { status: "not_applicable", note: "não consultada: a busca de empresas ainda não começou" }])),
    sourceLabels: Object.fromEntries((ctx.state.applicable ?? []).map((x) => [x.key, x.label])),
    notCommercial: `Nenhuma empresa foi buscada, cadastrada, qualificada ou contatada. ${varietyNote(p)}`,
    nextAction: "Aguardando evidência de mercado: o Compass confere de novo todo dia e retoma sozinho quando a lista do país mostrar comércio do produto; também é possível conferir agora.",
    analysisId: ctx.state.analysisId ?? null,
  };
}
const EVIDENCE_RECHECK_MS = 24 * 3600_000;
const waitUntil = (ctx, at) => (at ? Math.min(6 * 3600_000, Math.max(60_000, Date.parse(at) - Date.parse(ctx.now()))) : 60_000);
// País sem lista ou com falha: pede a geração (política de Administrador) ou para numa ação concreta. Uma por país por
// dia (R12.15); depois de 2 pedidos sem sucesso, para como pendência técnica.
async function askIndicators(ctx, ind) {
  const { state, input, env } = ctx;
  if (ind.state === "failed" && ind.triedToday) {
    state.indicators = "waiting_limit";
    ctx.log("analysis", "waiting", `Geração de hoje sem sucesso (${ind.message}); nova tentativa automática amanhã (uma por país por dia, R12.15).`);
    return { waitFor: "indicators_limit", waitMs: waitUntil(ctx, ind.retryAt) };
  }
  if (ind.state === "failed" && (state.indicatorRequests ?? 0) >= 2)
    return { decision: { kind: "indicators_failed", category: "technical", message: `Pendência técnica: a geração dos indicadores de ${input.location.country} falhou ${state.indicatorRequests} vezes (${ind.message}). Não indica ausência de importações.`, action: { id: "request_indicators", label: `Pedir a geração dos indicadores de ${input.location.country} de novo`, roles: "admin" } } };
  if (!indicatorsAllowed(ctx.policy))
    return { decision: { kind: "indicators_request", category: "technical", message: `Pendência técnica: ${ind.state === "failed" ? `a consulta dos indicadores de ${input.location.country} falhou (${ind.message})` : `a lista mensal de ${input.location.country} ainda não foi gerada`}. O pedido fora do ciclo mensal é do Administrador (R12.15); a política vigente não inclui esse pedido.`, action: { id: "request_indicators", label: `Gerar os indicadores de ${input.location.country}`, roles: "admin" } } };
  const r = await requestCountryList(env, ctx.job.tenant_id, input.location.iso3, { requestedBy: `policy:${ctx.policy.id}@v${ctx.policy.version}`, reason: `Prospecção automática "${ctx.job.name}": ${ind.state === "failed" ? "nova tentativa após falha" : "país sem lista mensal"}`, rid: `prospect:${ctx.job.id}`, deps: ctx.deps.trade ?? {} });
  state.indicatorRequests = (state.indicatorRequests ?? 0) + (r.reused ? 0 : 1);
  state.indicators = "queued";
  ctx.log("analysis", "waiting", r.reused ? "Geração dos indicadores já pedida hoje para este país: acompanhando a mesma versão (sem pedido duplicado)." : `Geração dos indicadores de ${input.location.country} pedida pelo fluxo da lista mensal (R12.15), sob a política de pesquisa v${ctx.policy.version} concedida por Administrador. A pesquisa retoma sozinha quando os dados estiverem prontos.`, { versionId: r.versionId });
  return { waitFor: "indicators_queued", waitMs: 30_000 };
}

const INTERNATIONAL = {
  async plan(ctx) {
    const gate = needsPolicy(ctx, "international");
    if (gate) return gate;
    const { input, env } = ctx;
    const hs = input.hs6?.length ? input.hs6 : await confirmedHs(env, input.productId);
    const list = foreignSources(input.location.iso2, hs).filter((x) => (ctx.profile.sources?.international ?? []).includes(x.key));
    ctx.state.applicable = list;
    ctx.log("plan", "ok", `País: ${input.location.country}. Fontes aplicáveis a este país e a esta commodity: ${list.filter((x) => x.status === "available").map((x) => x.label).join("; ") || "nenhuma"}${list.some((x) => x.status === "pending") ? `; pendentes: ${list.filter((x) => x.status === "pending").map((x) => `${x.label} (${x.note})`).join("; ")}` : ""}.`);
    return {};
  },
  // Indicadores oficiais do país (lista mensal). Sem lista, ou com a fonte do importador falhando, o próprio Compass pede
  // a geração pelo fluxo existente (R12.15), acompanha e retoma; indisponibilidade nunca vira ausência de importações.
  async analysis(ctx) {
    const { state, input, env } = ctx;
    const p = await productL(env, ctx.job.tenant_id, input.productId);
    const hs = input.hs6?.length ? input.hs6 : await confirmedHs(env, p.id);
    if (!hs.length) {
      const cl = await resolveClassification(env, ctx.job.tenant_id, p.id);
      if (cl.state === "classified" && cl.codes.length) {
        await applyClassification(env, ctx.job.tenant_id, p.id, cl, { policy: ctx.policy, jobId: ctx.job.id });
        // Com a classificação, as fontes aplicáveis ao país e à commodity são recalculadas (mesma regra do planejamento).
        ctx.state.applicable = foreignSources(input.location.iso2, cl.codes.map((c) => c.hs6)).filter((x) => (ctx.profile.sources?.international ?? []).includes(x.key));
        ctx.log("plan", "ok", `Fontes aplicáveis com a classificação: ${ctx.state.applicable.filter((x) => x.status === "available").map((x) => x.label).join("; ") || "nenhuma fonte de empresas cobre este país e esta commodity"}.`);
        ctx.log("analysis", "ok", `Classificação de ${p.variant_name} resolvida automaticamente (sob a política v${ctx.policy?.version})${cl.scope === "research" ? ` para a pesquisa de mercado (${cl.note}); nenhuma característica de lote foi pedida` : ""}${cl.byCharacteristic ? `. Característica do produto já registrada no catálogo reaproveitada (${cl.byCharacteristic.key.replace("classificacao:", "")} = ${cl.byCharacteristic.value}), sem nova pergunta` : ""}: ${cl.codes.map((c) => `SH ${c.hs6} / NCM ${c.ncm} — ${c.basis}`).join("; ")}. Fonte: NCM vigente (Res. Gecex nº 926/2026, Siscomex), SH 2022.`, { codes: cl.codes, scope: cl.scope });
        return INTERNATIONAL.analysis(ctx);
      }
      if (cl.state === "ask") {
        // A mesma pergunta já pendente noutra prospecção do mesmo produto não é repetida como nova: a resposta dada em
        // qualquer uma delas fica no catálogo e destrava todas.
        const twin = (await s(env, "SELECT id,name,state_json FROM prospect_jobs WHERE tenant_id=? AND status='needs_decision' AND id<>?", ctx.job.tenant_id, ctx.job.id).all()).results.find((x) => { const a = parse(x.state_json, {}).decision?.action; return a?.id === "answer_characteristic" && a.productId === p.id && a.key === cl.ask.key; });
        return { decision: { kind: "classification_characteristic", category: "product", message: `Para classificar ${p.variant_name} falta uma característica do produto que muda o código e que nenhum documento do catálogo registra: ${cl.ask.question}${cl.why ? ` (${cl.why})` : ""}. ${twin ? `É a mesma pergunta pendente na prospecção "${twin.name}": uma única resposta vale para as duas. ` : ""}A resposta fica no catálogo com a sua autoria e a data, é reaproveitada nas próximas pesquisas, e a pesquisa continua sozinha.`, action: { id: "answer_characteristic", label: `Responder: ${cl.ask.question}`, roles: "approver", options: cl.ask.options.map((o) => ({ value: o.value, label: o.label })), productId: p.id, key: cl.ask.key } } };
      }
      return { decision: { kind: "classification", category: "technical", message: `Pendência técnica do catálogo: ${commodityLabel(p)} (${p.variant_name}) sem classificação: ${cl.reason}. Sem código SH, a lista oficial do país não é cruzada com o produto (R12.14). A classificação fica com o Administrador, no Catálogo.`, action: { id: "open_catalog", label: "Abrir o produto no Catálogo", roles: "admin", productId: p.id } } };
    }
    const ind = await countryIndicators(env, input.location.iso3, { now: ctx.now });
    // Volta de uma espera por evidência: reavalia com os dados vigentes (a análise igual é reaproveitada, sem duplicar).
    if (state.recheckEvidence) {
      delete state.analysisId;
      delete state.extendedTried;
      delete state.recheckEvidence;
    }
    if (!state.analysisId) {
      if (state.indicators !== ind.state) {
        const say = {
          ready: `Indicadores oficiais disponíveis (dados válidos reaproveitados)${ind.comtradeUnavailable ? `; fonte do importador indisponível: ${ind.comtradeUnavailable}` : ""}.`,
          stale: `Indicadores oficiais disponíveis, mas vencidos: ${ind.message}. Usados com a data indicada.`,
          queued: "Indicadores aguardando geração na lista mensal.",
          processing: "Indicadores em processamento na lista mensal.",
          waiting_limit: `Aguardando limite da fonte: ${ind.message}.`,
          failed: `Falha na consulta dos indicadores: ${ind.message}.`,
          no_source: `Sem fonte de indicadores: ${ind.message}.`,
          not_generated: "A lista mensal deste país ainda não foi gerada.",
        }[ind.state];
        ctx.log("analysis", ["ready", "stale"].includes(ind.state) ? "ok" : ["failed", "no_source"].includes(ind.state) ? "pending" : "waiting", say, { indicators: ind.state, versionId: ind.versionId ?? null });
      }
      state.indicators = ind.state;
      if (INDICATOR_WAIT[ind.state]) return { waitFor: INDICATOR_WAIT[ind.state], waitMs: waitUntil(ctx, ind.retryAt) };
      if (ind.state === "no_source") {
        const reason = `sem fonte de indicadores para ${input.location.country}: ${ind.message}`;
        state.marketGap = { reason, since: state.marketGap?.since ?? ctx.now() };
        state.recheckEvidence = true;
        ctx.log("analysis", "waiting", `Aguardando evidência de mercado: ${reason}.`);
        return { waitFor: "market_evidence", waitMs: 7 * EVIDENCE_RECHECK_MS, summary: gapSummary(ctx, null, p, reason) };
      }
      if (ind.state === "failed" && !ind.retryable)
        return { decision: { kind: "indicators_failed", category: "technical", message: `Pendência técnica: ${ind.message}. Não indica ausência de importações.`, action: { id: "open_trade_list", label: "Abrir a lista mensal", roles: "admin" } } };
      if (ind.state === "not_generated" || ind.state === "failed") return askIndicators(ctx, ind);
      const a = await ctx.call("/api/country-analyses", "POST", { iso3: input.location.iso3 });
      if (!ok(a)) return { decision: { kind: "indicators", category: "technical", message: `Pendência técnica nos indicadores de ${input.location.country}: ${errText(a)}`, action: { id: "retry", label: "Verificar de novo e continuar", roles: "write" } } };
      state.analysisId = a.data.id;
      state.refs = { ...(state.refs ?? {}), analysisId: a.data.id };
    }
    const a = await ctx.call(`/api/country-analyses/${state.analysisId}`);
    const ev = marketEvidence(ctx, a.data, hs, p, ind);
    if (ev.positive.length) {
      state.hs6 = [...new Set(ev.positive.flatMap((x) => x.hs6))].slice(0, 6);
      state.evidence = ev.items;
      delete state.marketGap;
      ctx.log("analysis", "ok", `Evidência de mercado (R12.14): ${ev.positive.map((x) => x.text).join(" ")} ${ev.items.filter((x) => x.state !== "positive").map((x) => x.text).join(" ")} Dado de comércio entre países orienta a escolha, mas não prova que alguma empresa importa do Brasil. ${varietyNote(p)}`.replace(/\s+/g, " ").trim(), { hs6: state.hs6, evidence: ev.items.map((x) => ({ source: x.key, state: x.state, period: x.period })) });
      return {};
    }
    // 1) Fonte com falha ou limite: nova geração pelo fluxo existente (limite diário e tentativas controladas).
    if (ev.items.some((x) => x.state === "unavailable")) {
      delete state.analysisId;
      return askIndicators(ctx, { state: "failed", retryable: true, triedToday: ind.triedToday, retryAt: ind.retryAt, message: ev.items.filter((x) => x.state === "unavailable").map((x) => x.text).join(" ") });
    }
    // 2) Outro período válido: o período guardado mais longo da fonte mensal (exportações do Brasil), uma vez.
    const maxM = await maxEvidenceMonths(env, ctx.job.tenant_id);
    if (ctx.policy?.policy?.extendEvidencePeriod !== false && !state.extendedTried && (a.data.periodMonths ?? 12) < maxM && ev.items.some((x) => x.key === "mdic" && ["no_record"].includes(x.state))) {
      state.extendedTried = true;
      const b = await ctx.call("/api/country-analyses", "POST", { iso3: input.location.iso3, periodMonths: maxM });
      if (ok(b)) {
        state.analysisId = b.data.id;
        if (!state.extendedLogged) ctx.log("analysis", "waiting", `Sem evidência no período padrão (${a.data.periodMonths} meses): conferindo o período guardado mais longo (${maxM} meses) das exportações do Brasil.`);
        state.extendedLogged = true;
        return INTERNATIONAL.analysis(ctx);
      }
    }
    // 3) Lacuna continua: aguarda evidência de mercado (R12.14), com motivo; confere de novo todo dia e retoma sozinho.
    const reason = `nenhuma fonte oficial mostra comércio de ${commodityLabel(p)} com ${input.location.country} no período consultado; a busca de empresas parte só de compra identificada (R12.14)`;
    const fresh = state.marketGap?.reason !== reason;
    state.marketGap = { reason, since: state.marketGap?.since ?? ctx.now() };
    state.evidence = ev.items;
    state.recheckEvidence = true;
    if (fresh) ctx.log("analysis", "waiting", `Aguardando evidência de mercado: ${reason}. ${ev.items.map((x) => x.text).join(" ")}`, { evidence: ev.items.map((x) => ({ source: x.key, state: x.state, period: x.period, filters: x.filters })) });
    return { waitFor: "market_evidence", waitMs: EVIDENCE_RECHECK_MS, summary: gapSummary(ctx, ev, p, reason) };
  },
  async select(ctx) {
    const { state, input } = ctx;
    if (state.campaignId) return {};
    const p = await productL(ctx.env, ctx.job.tenant_id, input.productId);
    // R12.7 vigente: seleção e autorização são de uma pessoa. A política só faria isso com a emenda aprovada.
    if (!amendmentOn(ctx))
      return { decision: { kind: "r12_7", category: "rule", message: `R12.7 (vigente): a seleção de ${commodityLabel(p)} para ${input.location.country} e a autorização da busca de empresas são feitas por uma pessoa (Administrador ou gestor), com autor e data. A emenda que permitiria à política fazê-lo está proposta e não foi aprovada.`, items: [`Indicadores oficiais: compra identificada em ${state.hs6.join(", ")}`], action: { id: "select_authorize", label: `Selecionar ${commodityLabel(p)} e autorizar a busca em ${input.location.country}`, roles: "approver" } } };
    const sel = await ctx.call(`/api/country-analyses/${state.analysisId}/selections`, "POST", { items: [{ productId: p.id, label: commodityLabel(p), hs6: state.hs6 }] });
    if (!ok(sel)) return { decision: { kind: "selection", message: `Seleção recusada: ${errText(sel)}` } };
    state.campaignId = sel.data.campaigns[0].id;
    state.refs = { ...(state.refs ?? {}), campaignId: state.campaignId };
    ctx.log("select", "ok", `Seleção registrada pela política de pesquisa v${ctx.policy.version} (R12.7, autorização delimitada de 2026-10-20). Campanha em rascunho criada pela regra da seleção; nada é ativado.`);
    return {};
  },
  async authorize(ctx) {
    const { state, profile } = ctx;
    if (state.searchId) return {};
    if (!amendmentOn(ctx)) return { decision: { kind: "r12_7", category: "rule", message: "R12.7 (vigente): a autorização da busca de empresas é de uma pessoa.", action: { id: "select_authorize", label: "Autorizar a busca de empresas", roles: "approver" } } };
    const sizes = (profile.sizes?.order ?? []).filter((x) => ["small", "medium"].includes(x));
    const a = await ctx.call(`/api/campaigns/${state.campaignId}/foreign-search`, "POST", { confirm: true, targetSizes: sizes.length ? sizes : ["small", "medium"], note: `Autorizada pela política de pesquisa de rotina v${ctx.policy.version}.` });
    if (!ok(a)) return { decision: { kind: "authorization", message: `Busca de empresas não autorizada: ${errText(a)}${a.status === 403 ? " (a política só vale para quem pode aprovar; peça a um Administrador ou gestor)" : ""}` } };
    state.searchId = a.data.id;
    state.refs = { ...(state.refs ?? {}), searchId: a.data.id };
    ctx.log("authorize", "ok", "Busca de empresas no país aberta pela política (registro com autor, data e análise).");
    return {};
  },
  async discover(ctx) {
    const { state, profile } = ctx;
    const d = await ctx.call(`/api/foreign-searches/${state.searchId}/discovery`);
    const allowed = new Set(profile.sources?.international ?? []);
    const available = (d.data.sources ?? []).filter((x) => x.available && allowed.has(x.key));
    const unsupported = (d.data.sources ?? []).filter((x) => !x.available && allowed.has(x.key)).map((x) => `${x.label ?? x.key}: ${x.note}`);
    state.sourceRuns ??= {};
    if (!available.length) {
      ctx.log("discover", "pending", `Nenhuma fonte gratuita de empresas cobre ${ctx.input.location.country} para esta commodity no Compass${unsupported.length ? ` (pendentes: ${unsupported.join("; ")})` : ""}. Etapa pendente; o restante segue.`);
      return { outcome: "pending" };
    }
    let waiting = false;
    // Papéis do perfil de comprador da diretriz: sem consumidor/processador no perfil, o grupo de consumo não é pedido;
    // com papel de comércio e fonte que não separa atacado/importação, a limitação fica registrada (nada é consultado a mais).
    const want = guidedRoles(guidelineFor(ctx.input.guidelineKey ?? ""));
    for (const src of available) {
      const st = (state.sourceRuns[src.key] ??= { tries: 0 });
      if (st.done) continue;
      if (want && !want.consumer) {
        st.done = true;
        st.skipped = "perfil da diretriz sem consumidor/processador";
        if (TRADER_REGISTRIES.has(src.key) && (d.data.proposal?.traders?.nace ?? []).length) {
          const t = await ctx.call(`/api/foreign-searches/${state.searchId}/discover`, "POST", { source: src.key, role: "trader" });
          st.traders = ok(t) ? { done: true, found: t.data.found ?? 0 } : { done: true, failed: errText(t) };
          ctx.log("discover", ok(t) ? "ok" : "pending", ok(t) ? `${src.label ?? src.key} (atacado/importação, pelo perfil da diretriz): ${t.data.found ?? 0} empresa(s) (indício, não prova de compra).` : `${src.label ?? src.key} (atacado): ${errText(t)}.`);
        } else ctx.log("discover", "pending", `${src.label ?? src.key}: a diretriz pede importadores/distribuidores e esta fonte não separa esse papel; não consultada para não trazer só consumidores (limitação da fonte).`);
        continue;
      }
      st.tries++;
      const r = await ctx.call(`/api/foreign-searches/${state.searchId}/discover`, "POST", { source: src.key, role: "processor" });
      if (ok(r)) {
        st.done = true;
        st.found = r.data.found ?? 0;
        ctx.log("discover", "ok", `${src.label ?? src.key}: ${r.data.found ?? 0} empresa(s) encontrada(s) (indício, não prova de compra nem de importação).`);
        // Registro oficial com atividade de atacado para a commodity (NACE do mapa): o grupo de comércio também é pedido,
        // para importadores e atacadistas não ficarem de fora por não serem consumidores (2026-10-27). Mesma fonte gratuita.
        if (want?.trade && !TRADER_REGISTRIES.has(src.key) && !st.tradeNote) {
          st.tradeNote = true;
          ctx.log("discover", "pending", `${src.label ?? src.key}: não separa importadores/distribuidores pedidos pela diretriz; o papel de comércio fica pendente nesta fonte (as candidatas são avaliadas pelas evidências que tiverem).`);
        }
        if ((!want || want.trade) && TRADER_REGISTRIES.has(src.key) && (d.data.proposal?.traders?.nace ?? []).length && !st.traders?.done) {
          const t = await ctx.call(`/api/foreign-searches/${state.searchId}/discover`, "POST", { source: src.key, role: "trader" });
          st.traders = ok(t) ? { done: true, found: t.data.found ?? 0 } : { done: true, failed: errText(t) };
          ctx.log("discover", ok(t) ? "ok" : "pending", ok(t) ? `${src.label ?? src.key} (atacado da commodity): ${t.data.found ?? 0} empresa(s) encontrada(s) (indício de comércio, não prova de compra nem de importação).` : `${src.label ?? src.key} (atacado da commodity): ${errText(t)}.`);
        }
      } else if (r.data?.error?.code === "source_unavailable" && st.tries <= MAX_SOURCE_RETRIES) {
        waiting = true;
        ctx.log("discover", "waiting", `${src.label ?? src.key} indisponível; nova tentativa automática (${st.tries}/${MAX_SOURCE_RETRIES}).`);
      } else {
        st.done = true;
        st.failed = errText(r);
        ctx.log("discover", "pending", `${src.label ?? src.key}: ${errText(r)}. Fonte pendente; as demais seguem.`);
      }
    }
    if (waiting) return { waitFor: "source_retry", waitMs: 120_000 };
    return { outcome: Object.values(state.sourceRuns).some((x) => x.failed) ? "partial" : "done" };
  },
  async accept(ctx) {
    const { state, policy } = ctx;
    // Papel comercial antes do aceite (2026-10-27): perfis do diretório setorial e site da própria empresa, em lotes e com
    // cache (fontes gratuitas, sem busca web). Sem isso, todo membro do diretório entrava como consumidor.
    const roles = await readRoles(ctx);
    if (roles) return roles;
    const d = await ctx.call(`/api/foreign-searches/${state.searchId}/discovery`);
    const fresh = [...(d.data.processors ?? []), ...(d.data.traders ?? [])].filter((c) => c.status === "new");
    const rule = new Set(policy.policy.international?.acceptCandidatesWith ?? ["registry_id", "website"]);
    const okC = fresh.filter((c) => (rule.has("registry_id") && (c.registryId ?? c.registry?.id)) || (rule.has("website") && c.website));
    const rest = fresh.filter((c) => !okC.includes(c));
    if (!amendmentOn(ctx) && okC.length)
      return { decision: { kind: "acceptance", category: "rule", message: `Regra vigente da descoberta internacional: nada entra no cadastro sem a pessoa aceitar. ${okC.length} candidata(s) têm identificador cadastral ou site publicado; as demais ficam na fila de exceções.`, items: okC.slice(0, 25).map((c) => `${c.name}${(c.registryId ?? c.registry?.id) ? ` · registro ${(c.registryId ?? c.registry?.id)}` : ""}${c.website ? ` · ${c.website}` : ""}`), action: { id: "accept_candidates", label: `Cadastrar em descoberta as ${okC.length} candidata(s) listada(s)`, roles: "write", ids: okC.map((c) => c.id) } } };
    let accepted = 0;
    const exceptions = rest.map((c) => ({ name: c.name, reason: "sem identificador cadastral nem site publicado: conferir antes de cadastrar" }));
    for (let k = 0; k < okC.length; k += 100) {
      const r = await ctx.call(`/api/foreign-searches/${state.searchId}/discovery/accept`, "POST", { ids: okC.slice(k, k + 100).map((c) => c.id) });
      if (!ok(r)) {
        ctx.log("accept", "failed", `Cadastro recusado: ${errText(r)}`);
        continue;
      }
      accepted += r.data.accepted ?? 0;
      for (const x of r.data.results ?? []) if (!x.ok) exceptions.push({ name: okC.find((c) => c.id === x.id)?.name ?? x.id, reason: x.reason });
    }
    state.exceptions = exceptions;
    ctx.log("accept", exceptions.length ? "partial" : "ok", `${accepted} empresa(s) cadastrada(s) em descoberta (identificador cadastral ou site publicado), ${exceptions.length} na fila de exceções (sem identificação suficiente ou parecida com empresa já cadastrada; nada é fundido sozinho).`);
    return { outcome: exceptions.length ? "partial" : "done" };
  },
  async register(ctx) {
    const { state, policy } = ctx;
    if (!policy.policy.autoScreening) return { outcome: "skipped" };
    const sx = await ctx.call(`/api/foreign-searches/${state.searchId}`);
    const cards = Object.values(sx.data.groups ?? {}).flat();
    let done = 0, failed = 0;
    const reasons = new Set();
    for (const c of cards) {
      const id = c.companyId ?? c.id;
      if (!id) continue;
      const r = await ctx.call(`/api/companies/${id}/screening`, "POST", {});
      if (ok(r)) done++;
      else (failed++, reasons.add(errText(r)));
    }
    ctx.log("register", failed ? "partial" : "ok", `Triagem de sanções: ${done} empresa(s) triada(s)${failed ? `, ${failed} pendente(s): ${[...reasons].join("; ")}` : ""}. O que depende da triagem continua bloqueado até ela existir e estar válida.`);
    return { outcome: failed ? "partial" : "done" };
  },
  async evidence(ctx) {
    const pp = await peopleStep(ctx, { searchId: ctx.state.searchId, companyIds: (ctx.state.existing?.items ?? []).map((x) => x.companyId) });
    if (pp.waitFor) return pp;
    // Canais publicados no site oficial, em qualquer país (regra única; inclusive empresas já cadastradas reaproveitadas).
    return channelsStep(ctx, { searchId: ctx.state.searchId, companyIds: (ctx.state.existing?.items ?? []).map((x) => x.companyId) });
  },
  existing: (ctx) => existingStep(ctx, "international"),
  async priority(ctx) {
    return {};
  },
  async report(ctx) {
    if (!ctx.state.searchId) {
      const b = ctx.state.blocked ?? { message: "A busca de empresas não foi aberta." };
      const summary = { market: "international", country: ctx.input.location.country, candidates: 0, registered: 0, exceptions: 0, ranked: [], queue: [], partial: true, partialNote: b.message, coverage: Object.fromEntries((ctx.state.applicable ?? []).map((x) => [x.key, { status: "not_applicable", note: "não consultada: a busca de empresas não foi aberta" }])), sourceLabels: Object.fromEntries((ctx.state.applicable ?? []).map((x) => [x.key, x.label])), notCommercial: "Nenhuma empresa foi buscada, cadastrada, qualificada ou contatada.", nextAction: "Aguardar a evidência de mercado do país; nada foi concluído sobre compradores.", analysisId: ctx.state.analysisId ?? null, existing: ctx.state.existing ?? null };
      summary.assessment = await assess(ctx, summary);
      ctx.log("report", "ok", `Relatório: ${b.message}`);
      return { summary };
    }
    const sx = await ctx.call(`/api/foreign-searches/${ctx.state.searchId}`);
    const groups = sx.data.groups ?? {};
    const cards = Object.values(groups).flat();
    const ranked = cards.map((c) => ({ name: c.name ?? c.legalName, companyId: c.companyId ?? c.id, size: c.size ?? "unknown", status: c.buyerStatusLabel ?? c.buyerStatus ?? "encontrada", ownEvidence: c.ownEvidence ?? 0 })).sort((a, b) => sizeRank(ctx.profile, a.size) - sizeRank(ctx.profile, b.size));
    const d = await ctx.call(`/api/foreign-searches/${ctx.state.searchId}/discovery`);
    const candidates = [...(d.data.processors ?? []), ...(d.data.traders ?? [])].length;
    const summary = {
      market: "international",
      country: ctx.input.location.country,
      candidates,
      registered: cards.length,
      exceptions: (ctx.state.exceptions ?? []).length,
      ranked: ranked.slice(0, 50),
      queue: (ctx.state.exceptions ?? []).slice(0, 50),
      coverage: Object.fromEntries((ctx.state.applicable ?? []).map((x) => { const v = ctx.state.sourceRuns?.[x.key]; return [x.key, v ? (v.failed ? { status: "unavailable", note: v.failed } : { status: "ok", note: x.rule ?? "" }) : { status: x.status === "pending" ? "unavailable" : "not_applicable", note: x.note ?? "" }]; })),
      evidence: ctx.state.evidence ?? [],
      sourceLabels: Object.fromEntries((ctx.state.applicable ?? []).map((x) => [x.key, x.label])),
      partial: (ctx.state.applicable ?? []).some((x) => x.status === "pending") || Object.values(ctx.state.sourceRuns ?? {}).some((v) => v.failed),
      partialNote: "Pesquisa parcial: há fonte pertinente pendente ou indisponível; o resultado não representa todos os compradores do país.",
      notCommercial: "Descoberta não é qualificação comercial nem prova de importação do Brasil: nenhuma empresa foi qualificada, contatada nem liberada para ficha ou envio.",
      nextAction: cards.length ? "Validar a compra de cada empresa (evidência própria) na busca do país antes de qualquer ficha." : "Nenhuma empresa encontrada nas fontes gratuitas cobertas: tente outro país ou pesquisa assistida.",
      searchId: ctx.state.searchId, campaignId: ctx.state.campaignId, analysisId: ctx.state.analysisId,
      existing: ctx.state.existing ?? null,
      technical: siteGapSummary(ctx.state),
    };
    if (summary.technical) {
      summary.partial = true;
      summary.nextAction = `Pendência técnica (não depende de aprovação): ${summary.technical.action}. Depois: ${summary.nextAction}`;
    }
    summary.offerFit = await offerFitStep(ctx, [...cards.map((c) => ({ companyId: c.companyId ?? c.id, name: c.name ?? c.legalName })), ...(ctx.state.existing?.items ?? []).map((x) => ({ companyId: x.companyId, name: x.name }))]);
    summary.assessment = await assess(ctx, summary);
    ctx.log("report", "ok", `Relatório: ${summary.candidates} candidata(s), ${summary.registered} empresa(s) na busca, ${summary.exceptions} exceção(ões). ${summary.nextAction}`);
    return { summary };
  },
};

// Avaliação da combinação para a seleção (src/availability.js), registrada no andamento da pesquisa.
const OUTCOME_TEXT = { found: "empresas identificadas: a combinação sobe na ordem da seleção principal (candidatas, não compradoras confirmadas)", empty: "consultas sem estabelecimentos: o destino continua na seleção principal e a combinação segue em \"Mercados a investigar\"; nada se conclui sobre compradores", technical: "pendência técnica: o destino continua na seleção principal e a combinação segue em \"Mercados a investigar\"; nada se conclui sobre compradores" };
async function assess(ctx, summary) {
  const a = await recordAssessment(ctx.env, { job: ctx.job, input: ctx.input, state: ctx.state, summary, profile: ctx.profile, policy: ctx.policy, at: ctx.now() });
  ctx.log("report", a.outcome === "found" ? "ok" : "partial", `Disponibilidade: ${OUTCOME_TEXT[a.outcome]}${a.origin === "simulated" ? " (execução simulada: registrada, sem efeito sobre os mercados reais)" : ""}. ${a.reason}${a.outcome === "found" ? "" : ` Nova tentativa automática a partir de ${a.reviewAfter.slice(0, 16).replace("T", " ")} UTC${a.quality ? ` (busca de qualidade ${a.quality === "complete" ? "completa: registro ou diretório da atividade" : "parcial: só o mapa colaborativo"})` : ""}, ou antes com fonte ou regra nova ou empresa compatível cadastrada.`}`);
  return { outcome: a.outcome, origin: a.origin, reason: a.reason, reviewAfter: a.reviewAfter, quality: a.quality };
}

// Classificação automática dos produtos da escolha sem código verificado (sob a política, como na análise do país).
// → { asks: [{ productId, name, key, question, options, why }], unresolved: [{ productId, name, reason }] }
export async function ensureClassified(env, tenant, products, policy) {
  const out = { asks: [], unresolved: [] };
  for (const p of products) {
    if ((await confirmedHs(env, p.id)).length) continue;
    const cl = await resolveClassification(env, tenant, p.id);
    const name = p.display_name ?? p.variant_name;
    if (cl.state === "classified" && cl.codes.length) {
      if (policy) await applyClassification(env, tenant, p.id, cl, { policy, jobId: "destinos" });
      else out.unresolved.push({ productId: p.id, name, reason: "classificação automática depende da política de pesquisa vigente" });
    } else if (cl.state === "ask") out.asks.push({ productId: p.id, name, key: cl.ask.key, question: cl.ask.question, why: cl.why ?? null, options: cl.ask.options.map((o) => ({ value: o.value, label: o.label })) });
    else if (cl.state !== "classified") out.unresolved.push({ productId: p.id, name, reason: cl.reason });
  }
  return out;
}

// POST /api/prospect/destinations — { commodity } ou { productId }: destinos com evidência oficial de comércio do
// produto com o Brasil, para a lista de países do formulário. Reaproveita os dados oficiais guardados; refaz resumos do R2;
// pede a atualização de destino com dado vencido quando a política permite (R12.15); classifica produto sem código sob a
// política. Nunca devolve a lista inteira de países como alternativa.
export async function destinationsRoute(request, env, actor, rid, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  const i = await bodyJson(request);
  const products = await productsOf(env, actor.tenant_id, { productId: i.productId ? str(i.productId, "produto", 80) : null, commodity: i.commodity ? str(i.commodity, "commodity", 60) : null });
  if (!products.length) fail(404, "product_not_found", "Commodity ou produto não encontrado no catálogo.");
  // Pré-requisitos preparados pela automação autorizada: política delimitada (da autorização escrita), classificação
  // documental dos produtos e dados oficiais de mercado (rotina mensal, mesmos limites do cron).
  const policy = await ensurePolicy(env, actor.tenant_id);
  const profile = (await currentProfile(env, actor.tenant_id))?.profile ?? DEFAULT_PROFILE;
  const cls = await ensureClassified(env, actor.tenant_id, products, policy);
  const trade = deps.trade ?? {};
  const recovery = i.recover === true ? await recoverMarketData(env, actor.tenant_id, policy, rid, trade) : null;
  const prep = await prepareMarketData(env, actor.tenant_id, { allowStart: indicatorsAllowed(policy), deps: trade });
  const refresh = indicatorsAllowed(policy)
    ? async (iso3) => !!(await requestCountryList(env, actor.tenant_id, iso3, { requestedBy: `policy:${policy.id}@v${policy.version}`, reason: "Destinos da pesquisa internacional: dado oficial vencido de destino comprovado", rid, deps: trade }))
    : null;
  const progress = await marketDataProgress(env, trade);
  const r = await availabilityFor(env, actor.tenant_id, { products, profile, deps: { rebuild: inlineRebuild(), refresh }, preparation: { prep, progress, asks: cls.asks } });
  return { ...r, catchUp: await catchUpStatus(env), asks: cls.asks, unresolvedClassification: cls.unresolved, recovery, policy: policy ? { version: policy.version, grantedVia: policy.policy?.grantedVia ?? "panel" } : null, products: products.map((p) => ({ id: p.id, name: p.display_name ?? p.variant_name })) };
}

// POST /api/prospect/availability { iso2? } — sentido país → commodities, com a mesma relação de destinationsRoute
// (evidência oficial, fontes de empresas, pesquisas anteriores). Sem iso2: países com alguma commodity disponível.
export async function availabilityRoute(request, env, actor, rid) {
  requireRole(actor, WRITE_ROLES);
  const i = await bodyJson(request);
  const iso2 = i.iso2 ? str(i.iso2, "país", 2).toUpperCase() : null;
  const products = (await s(env, "SELECT * FROM products WHERE tenant_id=? AND active<>0", actor.tenant_id).all()).results;
  const policy = await ensurePolicy(env, actor.tenant_id);
  const profile = (await currentProfile(env, actor.tenant_id))?.profile ?? DEFAULT_PROFILE;
  await ensureClassified(env, actor.tenant_id, products, policy);
  const prep = await prepareMarketData(env, actor.tenant_id, { allowStart: indicatorsAllowed(policy), deps: {} });
  const progress = await marketDataProgress(env, {});
  const labels = new Map();
  for (const c of new Set(products.map((p) => p.commodity))) labels.set(c, await commodityLabelOf(env, actor.tenant_id, c));
  const r = await byCountry(env, actor.tenant_id, { products, profile, deps: { rebuild: inlineRebuild() }, preparation: { prep, progress }, iso2, labels });
  return { ...r, catchUp: await catchUpStatus(env) };
}
export const reassessRoute = async (request, env, actor, rid) => reassessPair(request, env, actor, rid, await bodyJson(request));

// "Tentar de novo" com recuperação concreta: retoma a fila (jobs devidos e leases vencidos), refaz resumos a partir dos
// objetos guardados e pede de novo os países cuja última consulta falhou (fluxo R12.15: um por país por dia, poucos por
// vez, dentro do orçamento). → [texto de cada ação feita]
async function recoverMarketData(env, tenant, policy, rid, trade) {
  const done = [];
  const sw = await tradeSweep(env, trade).catch(() => null);
  if (sw?.enqueued) done.push(`${sw.enqueued} trabalho(s) da fila retomado(s)`);
  const rb = await rebuildSummaries(env, tenant, { limit: 60, deadline: Date.now() + 6000 }).catch(() => null);
  if (rb?.built) done.push(`${rb.built} resumo(s) refeito(s) dos dados guardados`);
  if (indicatorsAllowed(policy)) {
    const failed = (await s(env, "SELECT DISTINCT st.iso3 FROM trade_list_status st JOIN trade_list_versions v ON v.id=st.version_id WHERE v.status<>'running' AND st.state='data_unavailable' AND COALESCE(st.error,'')<>'país sem código nesta fonte' AND NOT EXISTS (SELECT 1 FROM trade_list_current c WHERE c.iso3=st.iso3 AND c.source=st.source) AND st.iso3 NOT IN (SELECT iso3 FROM trade_list_manual_refresh WHERE day=?) LIMIT 3", now().slice(0, 10)).all()).results;
    for (const f of failed) {
      const r = await requestCountryList(env, tenant, f.iso3, { requestedBy: `policy:${policy.id}@v${policy.version}`, reason: "Destinos da pesquisa internacional: nova tentativa após falha da fonte", rid, deps: trade }).catch(() => null);
      if (r) done.push(`nova consulta pedida para ${f.iso3}`);
    }
  }
  return done.length ? done : ["nada a retomar agora: a fila está em dia e não há falha recuperável hoje"];
}

// POST /api/prospect/policy/prepare — chamado pela tela ao abrir: lê a política vigente ou a prepara a partir da
// autorização escrita (automação, sem clique de pessoa). Estados: ready, prepared, revoked, not_authorized, failed.
export async function preparePolicyRoute(request, env, actor) {
  const before = await currentPolicy(env, actor.tenant_id);
  if (before) return { state: "ready", policy: policyView(before) };
  try {
    const p = await ensurePolicy(env, actor.tenant_id);
    if (p) return { state: "prepared", policy: policyView(p), message: "Política delimitada preparada agora pela automação, a partir da autorização escrita de 2026-10-20 (sem clique de pessoa)." };
    const rev = await s(env, "SELECT version,revoked_by,revoked_at,revoke_reason FROM research_policies WHERE tenant_id=? AND revoked_at IS NOT NULL ORDER BY version DESC LIMIT 1", actor.tenant_id).first();
    if (rev) return { state: "revoked", message: `Política de pesquisa v${rev.version} revogada em ${rev.revoked_at.slice(0, 10)} (${rev.revoke_reason}). Continua revogada: nova concessão só por Administrador ou gestor comercial.` };
    return { state: "not_authorized", message: "Não há política nem autorização registrada para prepará-la: concessão por Administrador ou gestor comercial (Configurações → Prospecção automática)." };
  } catch (e) {
    return { state: "failed", message: `A preparação da política falhou: ${e.message}` };
  }
}
const policyView = (p) => ({ version: p.version, grantedBy: p.grantedBy, grantedAt: p.grantedAt, grantedVia: p.policy?.grantedVia ?? "panel", reference: p.reference });

// Política delimitada a partir da autorização escrita já concedida (AMENDMENT, 2026-10-20), quando ainda não há
// política: registrada como automação autorizada (usuário de sistema), nunca como clique de uma pessoa. Revogação
// prevalece: depois de uma política revogada, nada é recriado sozinho.
export async function ensurePolicy(env, tenant) {
  const cur = await currentPolicy(env, tenant);
  if (cur || !AMENDMENT.approved) return cur;
  if (await s(env, "SELECT 1 x FROM research_policies WHERE tenant_id=? LIMIT 1", tenant).first()) return null;
  const t = POLICY_TEMPLATE;
  const policy = {
    ...t, paidSources: [], grantedByRole: "admin", grantedVia: "written_authorization", indicators: t.indicators === true,
    covers: [...t.covers, ...(t.indicators ? ["pedido dos indicadores oficiais de país sem lista mensal e início da rotina mensal quando ainda não existe (R12.15; gratuito, no orçamento diário, um por país por dia)"] : [])],
  };
  const id = crypto.randomUUID(), at = now();
  const reference = `Autorização delimitada escrita de ${AMENDMENT.approvedBy} em ${AMENDMENT.approvedAt} (${AMENDMENT.id}): ${AMENDMENT.scope.join("; ")}. Fora: ${AMENDMENT.notApproved.join("; ")}. Registrada pela automação do Compass, sem clique de pessoa.`;
  const actor = { tenant_id: tenant, id: "system-authorization", role: "system" };
  await commit(env, [
    s(env, "INSERT INTO research_policies(id,tenant_id,version,policy_json,reference,granted_by,granted_at) SELECT ?,?,1,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM research_policies WHERE tenant_id=?)", id, tenant, JSON.stringify(policy), reference, actor.id, at, tenant),
    auditStatement(env, actor, "automation:policy", "research_policy.granted_from_authorization", "research_policy", id, { amendment: AMENDMENT.id, approvedAt: AMENDMENT.approvedAt, channel: "automation" }),
  ]);
  return currentPolicy(env, tenant);
}

// POST /api/prospect/characteristic — { productId, key, value }: resposta da pessoa à característica do produto que
// muda a classificação (fora de uma prospecção). Fica no catálogo com a autoria e a data; vale para todas as pesquisas.
export async function answerCharacteristic(request, env, actor, rid) {
  requireRole(actor, APPROVER_ROLES);
  const i = await bodyJson(request);
  const p = await productL(env, actor.tenant_id, str(i.productId, "produto", 80));
  const cl = await resolveClassification(env, actor.tenant_id, p.id);
  if (cl.state !== "ask" || cl.ask.key !== i.key) fail(409, "characteristic_not_pending", "Esta característica não está pendente para o produto.");
  const value = str(i.value, "resposta", 80);
  if (!cl.ask.options.some((o) => o.value === value)) fail(422, "invalid_answer", "Escolha uma das opções.");
  await recordCharacteristic(env, actor, rid, p.id, cl.ask.key, value, "lista de destinos da pesquisa internacional");
  await releaseTwins(env, actor, rid, "", { productId: p.id, key: cl.ask.key }, value);
  return { ok: true };
}

// GET /api/prospect/coverage — fontes aplicáveis à escolha atual (mesma regra do motor); incompatíveis não aparecem.
const IND_TEXT = { ready: "disponíveis", stale: "disponíveis, vencidos", queued: "aguardando geração", processing: "em processamento", waiting_limit: "aguardando limite da fonte", failed: "falha na consulta", no_source: "sem fonte para o país", not_generated: "lista mensal ainda não gerada" };
export async function coverage(request, env, actor) {
  const u = new URL(request.url).searchParams;
  const market = oneOf(u.get("market"), ["national", "international"], "mercado");
  const p = await productL(env, actor.tenant_id, str(u.get("productId"), "produto", 80));
  const profile = (await currentProfile(env, actor.tenant_id))?.profile ?? DEFAULT_PROFILE;
  const policy = await currentPolicy(env, actor.tenant_id);
  if (market === "national") {
    const segments = profile.segmentsByCommodity?.[p.commodity] ?? SEGMENT_PRESETS[p.commodity] ?? {};
    const items = nationalSources(segments).items.map((x) => ({ ...x, available: x.status === "available" }));
    return { market, commodity: p.commodityLabel, segments: Object.values(segments).map((g) => g.label), items, partial: true, partialNote: "As fontes gratuitas não cobrem todos os compradores; o relatório mostra o que cada fonte trouxe e o que ficou pendente." };
  }
  const iso2 = str(u.get("iso2"), "país", 2).toUpperCase();
  const c = await s(env, "SELECT iso3,iso2,name_pt FROM countries WHERE iso2=?", iso2).first();
  if (!c) fail(422, "country_not_found", "País não encontrado.");
  const hs = await confirmedHs(env, p.id);
  const ind = await countryIndicators(env, c.iso3);
  const auto = indicatorsAllowed(policy);
  const items = [
    { key: "indicators", label: "Indicadores oficiais de compra do país (lista mensal)", status: ["ready", "stale"].includes(ind.state) ? "available" : "pending", note: `${IND_TEXT[ind.state]}${ind.message ? `: ${ind.message}` : ""}${["not_generated", "failed"].includes(ind.state) ? (auto ? "; a prospecção pede a geração sozinha" : "; geração pelo Administrador (R12.15)") : ""}` },
    ...(hs.length ? [] : [{ key: "classification", label: "Classificação do produto no catálogo (código SH)", status: "pending", note: "ainda não confirmada: sem ela, a lista do país não é cruzada com o produto (Administrador, Catálogo)" }]),
    ...foreignSources(c.iso2, hs).filter((x) => (profile.sources?.international ?? []).includes(x.key)),
  ].map((x) => ({ ...x, available: x.status === "available" }));
  return { market, country: c.name_pt, commodity: p.commodityLabel, indicators: ind.state, items, partial: !items.every((x) => x.available), partialNote: "Etapas sem cobertura ficam pendentes no relatório; as demais seguem." };
}

// GET /api/prospect/connectors — inventário completo de conectores (administração), com quando cada um se aplica.
export async function connectors(request, env, actor) {
  requireRole(actor, ADMIN_ROLES);
  return inventory();
}

// POST /api/sources/applicable — a mesma regra para a configuração manual de rodada (segmentos escolhidos pela pessoa) e
// para o Radar Internacional: { market: "national", segments } ou { market: "international", iso2, productId }.
export async function applicableRoute(request, env, actor) {
  requireRole(actor, WRITE_ROLES);
  const i = await bodyJson(request);
  const market = oneOf(i.market, ["national", "international"], "mercado");
  if (market === "national") {
    const segs = i.segments && typeof i.segments === "object" && !Array.isArray(i.segments) ? i.segments : {};
    if (Object.keys(segs).length > 40) fail(422, "too_many_segments", "Segmentos demais.");
    return nationalSources(segs);
  }
  const p = await productL(env, actor.tenant_id, str(i.productId, "produto", 80));
  return { items: foreignSources(str(i.iso2, "país", 2).toUpperCase(), await confirmedHs(env, p.id)) };
}

// POST /api/prospect/auto { market } — pesquisa automática: escolhe a combinação pela rotação (perfil, origens, limites,
// evidência oficial e cobertura) e inicia a pesquisa dentro da política, com a justificativa registrada. Sem contato.
export async function autoStart(request, env, actor, rid, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  const i = await bodyJson(request);
  const market = oneOf(i.market, ["national", "international"], "mercado");
  const policy = await ensurePolicy(env, actor.tenant_id);
  if (!policy) fail(409, "no_policy", "Sem política de pesquisa de rotina vigente: conceda a política (Configurações → Prospecção automática) uma vez; depois a pesquisa automática não pede a mesma decisão de novo.");
  if (!policy.policy.markets.includes(market)) fail(409, "market_not_covered", "A política vigente não cobre este mercado.");
  const profile = (await currentProfile(env, actor.tenant_id))?.profile ?? DEFAULT_PROFILE;
  const at = deps.now?.() ?? now();
  // Classificação fiscal automática sob a política (a mesma da lista de destinos), antes de escolher.
  if (market === "international") await ensureClassified(env, actor.tenant_id, (await s(env, "SELECT * FROM products WHERE tenant_id=? AND active<>0", actor.tenant_id).all()).results, policy);
  const pick = market === "national" ? await pickNational(env, actor.tenant_id, { profile, policy, at }) : await pickInternational(env, actor.tenant_id, { profile, at }, { rebuild: inlineRebuild() });
  if (pick.none) return { started: false, reasons: pick.reasons, coverage: pick.coverage ?? null, note: "Nenhuma combinação elegível agora. Falta de dado ou falha de fonte não é conclusão de ausência de compradores." };
  const job = await createJob(new Request("https://compass.internal/api/prospect/jobs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(pick.input) }), env, actor, rid, deps);
  if (!job.reused) {
    const j = await jobOf(env, actor.tenant_id, job.id);
    const state = parse(j.state_json, {});
    state.choice = { reason: pick.reason, eligible: pick.eligible, at, ...(pick.coverage?.gapCount ? { coverageGaps: pick.coverage.gapCount, gaps: pick.coverage.gaps.slice(0, 10) } : {}), ...(pick.coverage?.noSourceNote ? { coverageNote: pick.coverage.noSourceNote } : {}) };
    await commit(env, [
      s(env, "UPDATE prospect_jobs SET state_json=? WHERE id=?", JSON.stringify(state), job.id),
      event(env, job.id, at, "plan", "ok", `Pesquisa automática ${market === "national" ? "nacional" : "internacional"} (rotação entre ${pick.eligible} combinação(ões) elegível(is)): ${pick.reason}`),
      auditStatement(env, actor, rid, "prospect_job.auto_started", "prospect_job", job.id, { market, reason: pick.reason, eligible: pick.eligible, policyVersion: policy.version }),
    ]);
  }
  return { started: true, reused: !!job.reused, reason: pick.reason, eligible: pick.eligible, coverage: pick.coverage ?? null, job: await getJob(env, actor, job.id) };
}
