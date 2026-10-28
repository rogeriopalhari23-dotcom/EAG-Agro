import { requireWebRegistration } from "./web-permissions.js";
// Pessoas de compras (2026-09-28), nos dois radares. Fluxo inspirado no Harpor (empresa-alvo → cargo-alvo → contato →
// ficha → acompanhamento), sem automação do LinkedIn (proibida pelo User Agreement §8.2): fontes próprias e permitidas
// (Impressum do site da empresa, QSA da Receita) e pesquisa assistida com links para o LinkedIn/site, registro manual.
// Estados: "contato de compras a validar" (pessoa encontrada numa fonte) → contato aceito → "cargo verificado"
// (contact_verifications job_title) → "decisor de compras confirmado" (decision_authority). Nada disso autoriza envio.
// Economia: só empresas com perfil comprador registrado (porte não exclui desde 2026-09-30; prioridade: pequena/média,
// porte a confirmar, micro, grande/grupo, trader por último), no máximo 3 pessoas, lotes de 5, pesquisa repetida só
// depois do prazo de atualização da fonte.
import { bodyJson, fail, str, oneOf, url, requireRole, WRITE_ROLES } from "./http.js";
import { statement as s, company, commit, companyLock, auditStatement, now } from "./store.js";
import { encryptPii, decryptPii, secretKey, identifierHash, personNameHash as nameHash } from "./crypto.js";
import { isSuppressed } from "./operations.js";
import { validTimezone } from "./parameter-registry.js";
import { impressumPeople, brasilApiCnpj, PEOPLE_REFRESH_DAYS } from "./adapters/people.js";
import { AdapterError } from "./adapters/errors.js";
import { productFor, productLinkStatement, productLinks } from "./contact-products.js";
import { normalizeTitle } from "./person-extraction.js";
import { evidenceRows, personReading, LEVEL_LABEL, DIMENSION_LABEL } from "./buyer-research.js";
import { officialSite } from "./company-channels.js";
import { hostOf, withScheme, reusableCapability, NO_SITE_TRANSPORT_STATUS } from "./site-verification.js";
import { siteRead, siteCapability, siteReadOutstanding } from "./site-reader.js";
// Fontes lidas em site corporativo: só reaproveitadas com capacidade de transporte compatível. Fonte que não leu nada
// (sem site, site compartilhado ou inválido, oposição) não depende do transporte.
const SITE_SOURCES = new Set(["impressum", "company_site"]);
const NOTHING_READ = new Set(["skipped", "shared_site", "invalid_site"]);
const SITE_PENDING = new Set([NO_SITE_TRANSPORT_STATUS, "waiting_reader", "reader_refused"]);
const WAITING = new Set(["waiting_reader"]);
const siteSourceReusable = (x, current) => NOTHING_READ.has(x.status) || (!WAITING.has(x.status) && x.status !== NO_SITE_TRANSPORT_STATUS && x.status !== "reader_refused" && reusableCapability(x.capability, current));
// Releitura de site só com condição concreta: há transporte seguro AGORA e a fonte de site falta ou não é reaproveitável.
// Sem transporte, nada melhor é possível: a pesquisa segue o prazo das fontes que responderam (sem repetir a cada lote).
export function siteReadDue(prevSources, website, current, kind = "company_site", { arrived = false } = {}) {
  if (!current || !website) return false;
  // Aguardando o executor: só volta a ler quando o resultado chega (arrived), sem nova consulta a cada lote.
  if (!arrived && prevSources.some((x) => x.kind === kind && WAITING.has(x.status))) return false;
  const has = prevSources.some((x) => x.kind === kind);
  return (kind === "company_site" && !has) || prevSources.some((x) => x.kind === kind && !siteSourceReusable(x, current));
}
import { commodityList } from "./catalog-names.js";
import { recordObjections, objectionsFor, dataUseBlocked, restrictionReasons, REASON_LABEL } from "./objections.js";

const MAX_PEOPLE = 3;
// Pessoas de compras lidas no site oficial podem passar do limite geral, até este total.
const MAX_WITH_PURCHASING = 5;
const BATCH = 5;
const IMPRESSUM_COUNTRIES = new Set(["DE", "AT", "CH", "LI"]);
const addDays = (iso, d) => new Date(Date.parse(iso) + d * 86400000).toISOString();
const ADHERENT = ["in_icp", "pending_size", "out_small", "out_giant", "out_trader"];
const SOURCE_LABEL = {
  impressum: "Aviso legal obrigatório no site da empresa",
  registry_qsa: "QSA da Receita Federal (BrasilAPI)",
  company_site: "Site da empresa (equipe publicada)",
  directory: "Diretório profissional",
  linkedin_manual: "LinkedIn — consulta manual pela pessoa",
  manual: "Registro manual com fonte",
};
const GENERIC_LOCAL = /^(info|kontakt|contact|office|mail|hello|hallo|service|team|post|vendas|comercial|compras|contato|sac|financeiro|admin|einkauf|verkauf|sales|shop|bestellung|orders?)$/i;

// Cargo lido no aviso legal, apresentado em português (regra de idioma de 2026-10-27). O texto da fonte fica gravado
// como foi lido (rastreabilidade); a tela recebe o resumo traduzido, marcado como tal. Cargo sem tradução conhecida
// aparece como "cargo publicado na fonte (idioma original)".
const TITLE_PT = [
  [/gesch(ä|ae)ftsf(ü|ue)hr(er|erin|ende[rn]?)|gesch(ä|ae)ftsleitung|managing director/i, "diretor(a)-geral"],
  [/vertreten durch|vertretungsberechtigt/i, "representante legal"],
  [/inhaber|\binh\./i, "proprietário(a)"],
  [/vorstand/i, "diretoria executiva"],
  [/prokurist/i, "procurador(a) com poderes de gestão"],
];
export function titleLabel(title, kind = "impressum") {
  if (!title) return title;
  const hit = kind === "impressum" ? TITLE_PT.find(([re]) => re.test(title)) : null;
  if (hit) return `${hit[1]} (cargo traduzido do aviso legal)`;
  // Qualquer outra origem (2026-10-27): cargo normalizado em português pela regra única; sem regra segura, não confirmado.
  const n = normalizeTitle(title);
  return n.confirmed ? `${n.pt} (cargo normalizado pelo Compass)` : n.pt;
}

export { personNameHash as nameHash } from "./crypto.js";
// E-mail publicado: pessoal só se a parte local contém o nome/sobrenome da pessoa; caixa genérica é da empresa.
export function emailScope(email, name, kind) {
  if (!email) return null;
  if (kind === "registry_qsa") return "registry";
  const local = email.split("@")[0].toLowerCase();
  if (GENERIC_LOCAL.test(local)) return "generic";
  const parts = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().split(/\s+/).filter((p) => p.length >= 3);
  return parts.some((p) => local.includes(p)) ? "personal" : "generic";
}

// Triagem de aderência: perfil desta empresa em alguma commodity com ICP válido (ou porte a confirmar).
async function adherence(env, tenant, companyId) {
  const rows = (await s(env, "SELECT icp_status,profile_class FROM buyer_profiles WHERE tenant_id=? AND company_id=?", tenant, companyId).all()).results;
  if (!rows.length) return { ok: false, reason: "Empresa sem perfil comprador registrado: faça a triagem antes de pesquisar pessoas." };
  if (!rows.some((r) => ADHERENT.includes(r.icp_status))) return { ok: false, reason: `Empresa fora da triagem de aderência (${rows.map((r) => r.icp_status).join(", ")}).` };
  return { ok: true };
}

// Unidade que compra (Nacional): consumidora > recebimento > desconhecida > sede. Só sede = alerta.
async function buyingUnit(env, tenant, companyId) {
  const units = (await s(env, "SELECT * FROM company_units WHERE tenant_id=? AND company_id=? ORDER BY CASE unit_role WHEN 'consumer' THEN 0 WHEN 'receiving' THEN 1 WHEN 'unknown' THEN 2 ELSE 3 END, cnpj", tenant, companyId).all()).results;
  return units[0] ?? null;
}

// Resultado do aviso legal por origem do site (research_cache, fonte "impressum"), cifrado porque traz nomes (P7).
// Serve de evidência das candidatas antes do aceite e evita repetir a consulta depois dele.
export const siteOrigin = (website) => {
  try {
    return new URL(website).origin;
  } catch {
    return null;
  }
};
// Procedência do cache: só a leitura feita pelo leitor seguro (marca IMPRESSUM_READER) e com a página no mesmo host do
// site. Resultado anterior (fetch comum, que seguia redirecionamento e link para outro domínio) ou de outro host não é
// reaproveitado: a próxima pesquisa lê de novo, pelo leitor seguro. Nada é apagado ou reescrito por causa disso.
export const IMPRESSUM_READER = "site-seguro-1";
// Capacidade do transporte (src/site-verification.js, reusableCapability): só IP validado, ou a mesma do transporte atual.
export const usableImpressum = (payload, origin, current) => payload?.reader === IMPRESSUM_READER && reusableCapability(payload.capability, current) && (!payload.url || hostOf(payload.url) === hostOf(origin));
export async function cachedImpressum(env, origin, at, current) {
  const r = await s(env, "SELECT * FROM research_cache WHERE source='impressum' AND external_id=? AND refresh_after>?", origin, at).first();
  if (!r) return null;
  const payload = JSON.parse(await decryptPii(r.result_json, env));
  return usableImpressum(payload, origin, current) ? { ...payload, checkedAt: r.checked_at, fromCache: true } : null;
}
// deps: transporte local (prévia) ou executor autorizado (src/site-reader.js). subject: quem pediu (empresa ou busca).
export async function impressumWithCache(env, website, at, deps, { tenant, subject }) {
  const origin = siteOrigin(website);
  const current = siteCapability(env, deps);
  const hit = origin && (await cachedImpressum(env, origin, at, current));
  // Leitura anterior a 2026-10-27 não guardou a oposição declarada: lida de novo uma vez para não perdê-la.
  if (hit && Array.isArray(hit.objections)) return { result: { ...hit, requests: 0 }, stmt: null };
  let read;
  try {
    read = await siteRead(env, deps, { tenant, kind: "impressum", args: { website }, subject });
  } catch {
    read = { result: await impressumPeople(website, null), capability: null };
  }
  // Pendente (sem executor, aguardando ou impedida): nada foi lido; nada é guardado.
  if (read.pending) return { result: { status: read.pending.status, note: read.pending.note, url: origin, people: [], objections: [], requests: 0, checkedAt: at, fromCache: false }, stmt: null, pending: read.pending };
  const r = read.result;
  const payload = { reader: IMPRESSUM_READER, capability: read.capability, status: r.status, httpStatus: r.httpStatus ?? null, url: r.url, note: r.note ?? null, people: r.people ?? [], email: r.email ?? null, phone: r.phone ?? null, objections: r.objections ?? [], requests: r.requests };
  // Ambiente sem transporte seguro: nada foi lido; nada é guardado (outro ambiente pode ler).
  if (r.status === "unavailable_here") return { result: { ...payload, checkedAt: at, fromCache: false }, stmt: null };
  // Resultado sem aviso legal lido (inacessível ou não achado) expira em 7 dias para nova tentativa; lido, 180 dias.
  const days = r.status === "ok" || r.status === "blocked_by_robots" ? PEOPLE_REFRESH_DAYS.impressum : 7;
  const stmt = s(
    env,
    "INSERT INTO research_cache(source,external_id,url,checked_at,refresh_after,result_json,discard_reason) VALUES ('impressum',?,?,?,?,?,NULL) ON CONFLICT(source,external_id) DO UPDATE SET url=excluded.url,checked_at=excluded.checked_at,refresh_after=excluded.refresh_after,result_json=excluded.result_json",
    origin, r.url ?? origin, at, addDays(at, days), await encryptPii(JSON.stringify(payload), env),
  );
  return { result: { ...payload, checkedAt: at, fromCache: false }, stmt };
}

async function findPeople(c, unit, deps, env, at, { siteOnly = false, commodities = [] } = {}) {
  // f: API oficial (BrasilAPI), contrato próprio. Leitores de site corporativo: só transporte seguro local ou o executor
  // autorizado (src/site-reader.js).
  const f = deps.fetch ?? fetch;
  const subject = { type: "company", id: c.id };
  const out = [];
  if (!siteOnly && (c.country_code === "BR" || unit)) {
    const cnpj = unit?.cnpj ?? null;
    if (!cnpj) out.push({ kind: "registry_qsa", status: "skipped", note: "Sem CNPJ de unidade cadastrado." });
    else {
      const r = await brasilApiCnpj(cnpj, f);
      out.push({ kind: "registry_qsa", ...r, requests: 1, unitId: unit.id, headOnly: r.unit?.headOffice && unit.unit_role !== "consumer" });
    }
  }
  if (!siteOnly && c.website && IMPRESSUM_COUNTRIES.has(c.country_code)) {
    // Site registrado também em outra empresa: o aviso legal pode ser do grupo; não é lido nem atribuído automaticamente
    // (mesma regra dos canais publicados). Domínio permitido não comprova identidade jurídica.
    const h = hostOf(withScheme(c.website));
    const shared = h && (await s(env, "SELECT id,website FROM companies WHERE tenant_id=? AND id<>? AND website IS NOT NULL", c.tenant_id, c.id).all()).results.some((o) => hostOf(withScheme(o.website)) === h);
    if (shared) out.push({ kind: "impressum", status: "shared_site", requests: 0, url: null, people: [], objections: [], note: "o mesmo site está registrado em outra empresa cadastrada: aviso legal do grupo não é atribuído automaticamente" });
    else {
      const { result, stmt, pending } = await impressumWithCache(env, c.website, at, deps, { tenant: c.tenant_id, subject });
      if (stmt) deps.cacheStmts = [...(deps.cacheStmts ?? []), stmt];
      out.push({ kind: "impressum", ...result, capability: pending ? null : result.capability ?? null });
    }
  }
  // Site oficial da empresa, em qualquer país (2026-10-27): equipe, compras, contato e aviso legal; só pessoa com cargo
  // publicado ao lado do nome (src/person-extraction.js).
  const site = officialSite(c.website);
  const stopAtLegalNotice = out.some((x) => (x.objections ?? []).some((o) => o.activities.includes("data_use") && (o.subjects.includes("company") || o.subjects.includes("persons_on_site"))));
  // Aviso legal ainda aguardando o executor: o site não é pedido antes (a oposição do aviso legal interrompe a coleta).
  const impressumWaiting = out.some((x) => x.kind === "impressum" && ["waiting_reader"].includes(x.status));
  if (site && stopAtLegalNotice) out.push({ kind: "company_site", status: "skipped", note: "não lido para pessoas: o aviso legal declara oposição ao uso comercial dos dados" });
  else if (site && impressumWaiting) out.push({ kind: "company_site", status: "waiting_reader", note: "aguarda a leitura do aviso legal (a oposição declarada nele interrompe a coleta)", url: site, people: [], objections: [], requests: 0, capability: null });
  else if (site) {
    const read = await siteRead(env, deps, { tenant: c.tenant_id, kind: "people_site", args: { site, commodity: commodities[0] ?? null }, subject });
    const r = read.pending ? { status: read.pending.status, note: read.pending.note, pages: [], people: [], requests: 0 } : read.result;
    out.push({ kind: "company_site", status: r.status === "none_found" ? "not_found" : r.status, url: r.pages?.[0]?.url ?? site, note: r.note, requests: r.requests, people: r.people, citedPeople: r.citedPeople ?? [], pages: r.pages, objections: r.objections ?? [], capability: read.pending ? null : read.capability });
  } else out.push({ kind: "company_site", status: "skipped", note: c.website ? "O site registrado não é um site de empresa utilizável." : "Empresa sem site oficial registrado." });
  return out;
}

const relevanceOf = (kind, title) =>
  kind === "registry_qsa"
    ? `${titleLabel(title)} no quadro societário da Receita: administra a empresa; função de compras não comprovada (decisor provisório a validar).`
    : `${titleLabel(title)} no aviso legal: representante legal; função de compras não comprovada (decisor provisório a validar).`;
// Papel sugerido para quem vem do site: compras (com alcance não excluído) ou direção → decisor provisório; outra área
// ou compras de outra categoria → outro papel. Autoridade comercial continua não confirmada.
const siteRole = (p) => (["executive", "legal_rep"].includes(p.title.function) || (p.title.purchasing && !["other_category", "other_commodity"].includes(p.scope.scope)) ? "provisional_decision_maker" : "other");

// POST /api/companies/:id/people/research — pesquisa pessoas numa empresa aderente (reaproveita pesquisa ainda válida).
export async function researchCompany(request, env, actor, rid, companyId, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  const c = await company(env, actor, companyId);
  return research(env, actor, rid, c, deps);
}

async function research(env, actor, rid, c, deps) {
  const at = deps.now ?? now();
  const prev = await s(env, "SELECT * FROM people_research WHERE company_id=?", c.id).first();
  const prevSources = prev ? JSON.parse(prev.sources_json) : [];
  // Pesquisa válida: reaproveitada. Exceções: a leitura do site oficial (nova em 2026-10-27) ainda não feita, e fonte de
  // site sem capacidade reaproveitável (lida pelo fetch comum, sem transporte seguro ou por outro transporte): lida de novo.
  const current = siteCapability(env, deps);
  const arrived = { arrived: !!deps.arrived };
  const siteMissing = siteReadDue(prevSources, c.website, current, "company_site", arrived);
  const fresh = !!(prev && prev.refresh_after > at && !siteReadDue(prevSources, c.website, current, "impressum", arrived));
  if (fresh && !siteMissing) return { companyId: c.id, reused: true, researchedAt: prev.researched_at, refreshAfter: prev.refresh_after, sources: prevSources, added: 0 };
  const siteOnly = fresh && siteMissing;
  const adh = await adherence(env, actor.tenant_id, c.id);
  if (!adh.ok) return { companyId: c.id, skipped: true, reason: adh.reason, added: 0 };
  const commodities = (await s(env, "SELECT DISTINCT p.commodity FROM products p WHERE p.id IN (SELECT product_id FROM buyer_profiles WHERE tenant_id=? AND company_id=? UNION SELECT product_id FROM demands WHERE tenant_id=? AND company_id=?)", actor.tenant_id, c.id, actor.tenant_id, c.id).all()).results.map((r) => r.commodity);
  // Restrição ao uso dos dados já conhecida (pessoas ou empresa): nenhuma leitura nova de pessoas; o prazo segue o normal.
  const known = dataUseBlocked(await objectionsFor(env, actor.tenant_id, c.id));
  if (known.persons) {
    const note = known.review ? "pesquisa de pessoas não iniciada: cláusula de oposição ao uso dos dados em revisão" : "pesquisa de pessoas não iniciada: oposição declarada ao uso comercial dos dados (já registrada)";
    await commit(env, [
      s(env, "INSERT INTO people_research(company_id,tenant_id,researched_at,refresh_after,sources_json,requests,duration_ms,researched_by) VALUES (?,?,?,?,?,0,0,?) ON CONFLICT(company_id) DO UPDATE SET researched_at=excluded.researched_at,refresh_after=excluded.refresh_after,sources_json=excluded.sources_json,requests=0,duration_ms=0,researched_by=excluded.researched_by",
        c.id, actor.tenant_id, at, addDays(at, 180), JSON.stringify([...prevSources.filter((x) => x.kind !== "objection"), { kind: "objection", status: "skipped", note }]), actor.id),
      auditStatement(env, actor, rid, "people.research_skipped", "company", c.id, { reason: "data_use_objection" }),
    ]);
    return { companyId: c.id, reused: false, skipped: true, reason: note, added: 0, requests: 0, sources: [{ kind: "objection", status: "skipped", note }] };
  }
  const unit = await buyingUnit(env, actor.tenant_id, c.id);
  const started = Date.now();
  let found;
  try {
    found = await findPeople(c, unit, deps, env, at, { siteOnly, commodities });
  } catch (e) {
    if (e instanceof AdapterError) fail(e.retryable ? 503 : 502, `people_source_${e.kind}`, e.message);
    throw e;
  }
  const existing = (await s(env, "SELECT id,name_hash,status FROM person_candidates WHERE tenant_id=? AND company_id=?", actor.tenant_id, c.id).all()).results;
  const byHash = new Map(existing.map((r) => [r.name_hash, r.id]));
  let room = MAX_PEOPLE - existing.filter((r) => r.status !== "dismissed").length;
  let purchasingRoom = MAX_WITH_PURCHASING - existing.filter((r) => r.status !== "dismissed").length;
  const stmts = [...(deps.cacheStmts ?? [])];
  deps.cacheStmts = [];
  let added = 0, evidence = 0;
  const sources = siteOnly ? prevSources.filter((x) => x.kind !== "company_site") : [];
  const date = at.slice(0, 10);
  // Prioridade ANTES do corte, entre todas as fontes (revisão de 2026-10-27): compras sustentadas, atuação comercial ou
  // compras com a commodity, indícios, direção/representante legal, outras áreas. Assim representantes do aviso legal
  // ou pessoas de outras áreas não ocupam as vagas antes de um responsável pertinente. Todas as extraídas são avaliadas;
  // gravadas: até 5 quando há alguém pertinente (3 sem); as demais ficam contadas na fonte, sem cadastro.
  for (const src of found) sources.push({ kind: src.kind, url: src.url ?? null, status: src.status, found: src.people?.length ?? 0, note: src.note ?? (src.headOnly ? "Só o endereço da sede (matriz) na fonte; a unidade que compra pode ser outra." : null), unit: src.unit ?? null, ...(SITE_SOURCES.has(src.kind) ? { capability: src.capability ?? null } : {}) });
  // Oposição declarada (2026-10-27) nas páginas lidas agora (aviso legal e site): gravada antes de qualquer cadastro.
  const imp = found.find((x) => x.kind === "impressum" && x.status === "ok");
  const objFound = found.flatMap((x) => x.objections ?? []);
  const okUrls = [...new Set([...(imp?.url ? [imp.url] : []), ...found.filter((x) => x.kind === "company_site").flatMap((x) => (x.pages ?? []).filter((pg) => pg.status === 200).map((pg) => pg.url))])];
  const citedNames = found.flatMap((x) => [...(x.people ?? []), ...(x.citedPeople ?? [])].map((p) => p.name));
  await recordObjections(env, actor, rid, c, objFound, { okUrls, legalNotice: imp ? { email: imp.email, phone: imp.phone } : null, at, nameHashOf: (n) => nameHash(env, actor.tenant_id, c.id, n), citedNames });
  const blockedUse = dataUseBlocked(await objectionsFor(env, actor.tenant_id, c.id));
  if (blockedUse.persons) {
    for (const src of found) if ((src.people ?? []).length) { const k = sources.findIndex((x) => x.kind === src.kind); if (k >= 0) sources[k] = { ...sources[k], note: `${blockedUse.review ? "cláusula de oposição em revisão" : "oposição declarada ao uso comercial dos dados"}: ${src.people.length} pessoa(s) lida(s), nenhuma cadastrada` }; }
    for (const src of found) src.people = [];
  }
  const rankOf = (src, p) => {
    if (src.kind !== "company_site") return 3;
    const t = p.title ?? {};
    // Compras de outra categoria ou de outra commodity não são pertinentes a esta pesquisa: última faixa.
    if (["other_category", "other_commodity"].includes(p.scope?.scope)) return 4;
    if (t.purchasing || p.bioBuyResponsible) return 0;
    if ((t.commercial || p.bioBuy || p.bioTrade) && p.scope?.scope === "declared") return 1;
    if (p.bioBuy || p.bioTrade || t.commercial) return 2;
    if (["executive", "legal_rep"].includes(t.function)) return 3;
    return 4;
  };
  const items = found.flatMap((src) => (src.people ?? []).map((p, k) => ({ src, p, rank: rankOf(src, p), k }))).sort((a, b) => a.rank - b.rank || a.k - b.k);
  const pertinentCount = items.filter((x) => x.rank <= 2).length;
  let skipped = 0;
  for (const { src, p, rank } of items) {
    const h = await nameHash(env, actor.tenant_id, c.id, p.name);
    let personId = byHash.get(h);
    const site = src.kind === "company_site";
    // E-mail da pessoa só com associação explícita na entrada dela; ambíguo fica sem escopo (conferir); o do aviso
    // legal segue a regra antiga de escopo, mas a evidência diz que a associação à pessoa não é explícita.
    const email = site ? p.email : src.email;
    const scope = site ? (p.email && !p.emailNote ? "personal" : null) : emailScope(src.email, p.name, src.kind);
    if (!personId) {
      const pertinent = rank <= 2;
      if (pertinent ? purchasingRoom <= 0 : room <= 0) { skipped++; continue; }
      personId = crypto.randomUUID();
      byHash.set(h, personId);
      room--;
      purchasingRoom--;
      added++;
      stmts.push(
        s(
          env,
          "INSERT INTO person_candidates(id,tenant_id,company_id,unit_id,name_encrypted,name_hash,title_encrypted,role_suggestion,relevance,source_kind,source_url,verified_at,refresh_after,email_encrypted,email_source_url,email_scope,phone_encrypted,phone_source_url,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
          personId, actor.tenant_id, c.id, src.unitId ?? null, await encryptPii(p.name, env), h, await encryptPii(site ? p.titleRaw : p.title, env),
          site ? siteRole(p) : "provisional_decision_maker",
          site ? `${p.title.pt} no site oficial da empresa — ${p.scope.pt}.` : relevanceOf(src.kind, p.title),
          src.kind, site ? p.url : src.url, at, addDays(at, PEOPLE_REFRESH_DAYS[src.kind]),
          await encryptPii(email, env), email ? (site ? p.url : src.url) : null, email ? scope : null, await encryptPii(site ? p.phone : src.phone, env), (site ? p.phone : src.phone) ? (site ? p.url : src.url) : null, actor.id,
        ),
      );
    }
    // Evidência por dimensão (histórico: leitura diferente vira outra linha; igual não duplica).
    const person = site ? { ...p, emailBasis: "entry" } : { name: p.name, titleRaw: p.title, email: src.email, emailBasis: "legal_notice", emailScope: scope, phone: null, lang: src.kind === "impressum" ? "de" : "pt" };
    const tenantNameHash = await nameHash(env, actor.tenant_id, "", p.name);
    for (const r of evidenceRows(person, { kind: src.kind, date, commodities })) {
      evidence++;
      stmts.push(s(env, "INSERT OR IGNORE INTO person_evidence(id,tenant_id,company_id,person_id,dimension,state,summary,detail_json,commodity,source_kind,source_url,source_lang,translated,fact_date,recorded_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        crypto.randomUUID(), actor.tenant_id, c.id, personId, r.dimension, r.state, r.summary, JSON.stringify(r.dimension === "identity" ? { ...r.detail, tenantNameHash } : r.detail), r.commodity, src.kind, (site ? p.url : src.url) ?? "", person.lang ?? null, r.translated ? 1 : 0, date, actor.id));
    }
  }
  for (const src of found) {
    // Leitura completa do site sem uma pessoa antes lida nele: vínculo atual não confirmado (o anterior fica no histórico).
    if (src.kind === "company_site" && ["ok", "not_found"].includes(src.status)) {
      const seen = new Set(await Promise.all((src.people ?? []).map((p) => nameHash(env, actor.tenant_id, c.id, p.name))));
      const before = (await s(env, "SELECT DISTINCT pc.id,pc.name_hash FROM person_candidates pc JOIN person_evidence pe ON pe.person_id=pc.id AND pe.source_kind='company_site' WHERE pc.tenant_id=? AND pc.company_id=?", actor.tenant_id, c.id).all()).results;
      for (const b of before.filter((x) => !seen.has(x.name_hash)))
        stmts.push(s(env, "INSERT OR IGNORE INTO person_evidence(id,tenant_id,company_id,person_id,dimension,state,summary,detail_json,commodity,source_kind,source_url,fact_date,recorded_by) VALUES (?,?,?,?,'employment','not_confirmed',?,'{}','','company_site',?,?,?)",
          crypto.randomUUID(), actor.tenant_id, c.id, b.id, `não aparece mais nas páginas do site lidas em ${date} (vínculo atual não confirmado; o anterior fica no histórico)`, src.url ?? "", date, actor.id));
    }
  }
  // Contagem por etapa (extraídas, avaliadas, gravadas, não gravadas pelo limite) fica com a fonte da pesquisa.
  const tally = { extracted: items.length, evaluated: items.length, pertinent: pertinentCount, persistedNew: added, skippedByLimit: skipped };
  if (sources.length) sources[sources.length - 1] = { ...sources[sources.length - 1], tally };
  const requests = found.reduce((n, x) => n + (x.requests ?? 0), 0);
  // Prazo da fonte mais curta que respondeu; sem fonte útil, tenta de novo em 30 dias.
  const okDays = found.filter((x) => ["ok", "not_found"].includes(x.status)).map((x) => PEOPLE_REFRESH_DAYS[x.kind]);
  // Fonte de site sem transporte seguro fica como pendência técnica na fonte; o prazo é o das fontes que responderam. A
  // releitura do site acontece quando houver transporte (siteReadDue), não a cada lote.
  const days = okDays.length ? Math.min(...okDays) : 30;
  stmts.push(
    s(
      env,
      "INSERT INTO people_research(company_id,tenant_id,researched_at,refresh_after,sources_json,requests,duration_ms,researched_by) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(company_id) DO UPDATE SET researched_at=excluded.researched_at,refresh_after=excluded.refresh_after,sources_json=excluded.sources_json,requests=excluded.requests,duration_ms=excluded.duration_ms,researched_by=excluded.researched_by",
      c.id, actor.tenant_id, at, siteOnly ? prev.refresh_after : addDays(at, days), JSON.stringify(sources), requests, Date.now() - started, actor.id,
    ),
    auditStatement(env, actor, rid, "people.researched", "company", c.id, { added, evidence, requests, sources: sources.map((x) => `${x.kind}:${x.status}`), channel: actor.role === "system" ? "automation" : "user" }),
  );
  await commit(env, stmts);
  return { companyId: c.id, reused: false, added, evidence, requests, sources, tally };
}

// Oposição declarada ao uso comercial dos dados (src/objections.js): bloqueia o cadastro abrangido, sem apagar nada.
async function assertDataUseAllowed(env, tenant, companyId, what) {
  const b = dataUseBlocked(await objectionsFor(env, tenant, companyId));
  if (what === "persons" ? b.persons : b.company)
    fail(409, b.review ? "objection_review" : "data_use_objection", b.review ? "Cláusula de oposição em revisão: o cadastro de dados desta empresa fica parado até a revisão (detalhes da empresa)." : "A empresa declarou oposição ao uso comercial dos dados: este cadastro não é feito (fonte, alcance e condições nos detalhes da empresa).");
}

// POST /api/foreign-searches/:id/people/research — lote pequeno das empresas aderentes da busca ainda não pesquisadas.
export async function researchSearchBatch(request, env, actor, rid, searchId, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  const x = await s(env, "SELECT * FROM foreign_searches WHERE tenant_id=? AND id=?", actor.tenant_id, searchId).first();
  if (!x) fail(404, "search_not_found", "Busca não encontrada.");
  const at = deps.now ?? now();
  const rows = (
    await s(
      env,
      `SELECT c.* FROM foreign_search_candidates fc JOIN companies c ON c.id=fc.company_id
       JOIN buyer_profiles bp ON bp.company_id=c.id AND bp.tenant_id=c.tenant_id AND bp.product_id=? AND bp.unit_key=''
       LEFT JOIN people_research pr ON pr.company_id=c.id
       WHERE fc.search_id=? AND fc.status='active' AND c.tenant_id=? AND bp.icp_status IN ('in_icp','pending_size','out_small','out_giant','out_trader') AND (pr.company_id IS NULL OR pr.refresh_after<=? OR (c.website IS NOT NULL AND pr.sources_json NOT LIKE '%"company_site"%'))
       ORDER BY fc.priority='secondary', CASE bp.icp_status WHEN 'in_icp' THEN 0 WHEN 'pending_size' THEN 1 WHEN 'out_small' THEN 2 WHEN 'out_giant' THEN 3 WHEN 'out_trader' THEN 4 ELSE 5 END, fc.added_at LIMIT ?`,
      x.product_id, x.id, actor.tenant_id, at, BATCH,
    ).all()
  ).results;
  const results = [];
  for (const c of rows) {
    try {
      results.push(await research(env, actor, rid, c, deps));
    } catch (e) {
      results.push({ companyId: c.id, error: e.message });
    }
  }
  const remaining = (
    await s(
      env,
      `SELECT COUNT(*) n FROM foreign_search_candidates fc JOIN buyer_profiles bp ON bp.company_id=fc.company_id AND bp.product_id=? AND bp.unit_key='' JOIN companies c ON c.id=fc.company_id LEFT JOIN people_research pr ON pr.company_id=fc.company_id
       WHERE fc.search_id=? AND fc.status='active' AND bp.icp_status IN ('in_icp','pending_size','out_small','out_giant','out_trader') AND (pr.company_id IS NULL OR pr.refresh_after<=? OR (c.website IS NOT NULL AND pr.sources_json NOT LIKE '%"company_site"%'))`,
      x.product_id, x.id, at,
    ).first()
  ).n;
  const failed = results.filter((r) => r.error).length, skipped = results.filter((r) => r.skipped).length;
  const sitePending = results.filter((r) => (r.sources ?? []).some((x) => SITE_PENDING.has(x.status))).length;
  const siteWaiting = results.filter((r) => (r.sources ?? []).some((x) => x.status === "waiting_reader")).length;
  return { researched: results.length - failed - skipped, failed, skipped, sitePending, siteWaiting, added: results.reduce((n, r) => n + (r.added ?? 0), 0), results, remaining };
}

// POST /api/people/research-batch { companyIds, limit } — lote das empresas cadastradas pela rodada ou reaproveitadas
// (nacional e internacional), com a mesma triagem de aderência e o mesmo prazo; reexecutar não consulta de novo.
export async function researchCompaniesBatch(request, env, actor, rid, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  const i = await bodyJson(request);
  const limit = Math.min(Math.max(Number(i.limit) || BATCH, 1), 10);
  const at = deps.now ?? now();
  const ids = [...new Set((Array.isArray(i.companyIds) ? i.companyIds : []).map(String))].slice(0, 500);
  const current = siteCapability(env, deps);
  const due = [];
  let linked = 0;
  for (const id of ids) {
    const c = await s(env, "SELECT * FROM companies WHERE tenant_id=? AND id=?", actor.tenant_id, id).first();
    if (!c) continue;
    const pr = await s(env, "SELECT refresh_after,sources_json FROM people_research WHERE company_id=?", id).first();
    const prevSources = pr ? JSON.parse(pr.sources_json) : [];
    if (pr && pr.refresh_after > at && !siteReadDue(prevSources, c.website, current) && !siteReadDue(prevSources, c.website, current, "impressum")) {
      // Leitura já pedida por outro fluxo e ainda em aberto: esta prospecção passa a ser também solicitante dela.
      if (prevSources.some((x) => x.status === "waiting_reader") && (await siteReadOutstanding(env, actor.tenant_id, id, ["impressum", "people_site"], deps))) linked++;
      continue;
    }
    if (!(await adherence(env, actor.tenant_id, id)).ok) continue;
    due.push(c);
  }
  const results = [];
  for (const c of due.slice(0, limit)) {
    try {
      results.push(await research(env, actor, rid, c, deps));
    } catch (e) {
      results.push({ companyId: c.id, error: e.message });
    }
  }
  // Contagem honesta: pesquisada, com falha, ignorada (sem aderência ou oposição) e com fonte de site pendente.
  const failed = results.filter((r) => r.error).length, skipped = results.filter((r) => r.skipped).length;
  const sitePending = results.filter((r) => (r.sources ?? []).some((x) => SITE_PENDING.has(x.status))).length;
  const siteWaiting = results.filter((r) => (r.sources ?? []).some((x) => x.status === "waiting_reader")).length;
  return { researched: results.length - failed - skipped, failed, skipped, sitePending: sitePending + linked, siteWaiting: siteWaiting + linked, added: results.reduce((n, r) => n + (r.added ?? 0), 0), results, remaining: Math.max(due.length - limit, 0) };
}

// Links de pesquisa assistida (a pessoa abre e registra o que confirmar). Nenhuma chamada automática ao LinkedIn.
import { assistedLinks } from "./people-search.js";
import { latestAuthoritySql } from "./contact-authority.js";
import { assertOriginalPage } from "./web-discovery.js";
import { mailboxProblem, mailboxMessage } from "./email-address.js";
export { assistedLinks } from "./people-search.js";

const STATE_LABEL = { to_validate: "contato de compras a validar", accepted: "contato aceito (cargo a verificar)", dismissed: "descartado" };

// GET /api/companies/:id/people — candidatos, contatos aceitos com o estado de verificação e pesquisa assistida.
export async function listPeople(env, actor, companyId, deps = {}) {
  const c = await company(env, actor, companyId);
  const at = deps.now ?? now();
  const research = await s(env, "SELECT * FROM people_research WHERE company_id=?", c.id).first();
  const rows = (await s(env, "SELECT * FROM person_candidates WHERE tenant_id=? AND company_id=? ORDER BY status='dismissed', created_at", actor.tenant_id, c.id).all()).results;
  // Evidência por dimensão (2026-10-27) e a commodity pedida (produto), para a relação com a commodity.
  const evRows = (await s(env, "SELECT * FROM person_evidence WHERE tenant_id=? AND company_id=?", actor.tenant_id, c.id).all()).results;
  const labels = new Map(commodityList((await s(env, "SELECT * FROM products WHERE tenant_id=?", actor.tenant_id).all()).results).map((x) => [x.code, x.label]));
  const commodity = deps.productId ? (await s(env, "SELECT commodity FROM products WHERE tenant_id=? AND id=?", actor.tenant_id, deps.productId).first())?.commodity ?? null : null;
  // Mesmo nome em outra empresa cadastrada: homônimo ou mudança de empresa — nunca fundido; vai para conferência.
  const tenantHashes = evRows.filter((r) => r.dimension === "identity").map((r) => [r.person_id, JSON.parse(r.detail_json || "{}").tenantNameHash]).filter(([, h]) => h);
  const elsewhere = new Set();
  for (const [, h] of tenantHashes) if ((await s(env, "SELECT 1 x FROM person_evidence WHERE tenant_id=? AND company_id<>? AND dimension='identity' AND detail_json LIKE ?", actor.tenant_id, c.id, `%"tenantNameHash":"${h}"%`).first())) elsewhere.add(h);
  const verifs = (
    await s(env, "SELECT v.contact_id,v.verification_type,v.status FROM contact_verifications v JOIN contacts ct ON ct.id=v.contact_id AND ct.tenant_id=v.tenant_id WHERE v.tenant_id=? AND ct.company_id=? ORDER BY v.verified_at,v.rowid", actor.tenant_id, c.id).all()
  ).results;
  const authorityRows = (await s(env, latestAuthoritySql("ct.tenant_id=? AND ct.company_id=?"), actor.tenant_id, c.id).all()).results;
  const authority = new Set(authorityRows.map((v) => v.contact_id));
  const authorityFor = new Set(authorityRows.map((v) => `${v.contact_id}|${v.product_id}`));
  const confirmed = (cid, type) => { const last = verifs.filter((v) => v.contact_id === cid && v.verification_type === type).pop(); return last?.status === "confirmed"; };
  const contactRows = (await s(env, "SELECT * FROM contacts WHERE tenant_id=? AND company_id=?", actor.tenant_id, c.id).all()).results;
  const contacts = new Map(contactRows.map((r) => [r.id, r]));
  const links = await productLinks(env, actor.tenant_id, contactRows.filter((r) => r.contact_kind !== "company_channel").map((r) => r.id));
  // Destinatário aprovado = aprovação vigente na versão atual de alguma ficha (R18.3); aceitar contato não aprova nada.
  const approvedIds = new Set(
    (
      await s(env, "SELECT DISTINCT a.contact_id FROM ficha_approvals a JOIN ficha_versions v ON v.id=a.version_id JOIN fichas f ON f.id=v.ficha_id WHERE f.tenant_id=? AND f.company_id=? AND a.status='approved' AND v.superseded_at IS NULL", actor.tenant_id, c.id).all()
    ).results.map((r) => r.contact_id),
  );
  const approval = (cid) => (cid && approvedIds.has(cid) ? "destinatário aprovado para abordagem" : "sem aprovação para abordagem");
  const people = [];
  for (const r of rows) {
    const [name, title, email, phone] = await Promise.all([r.name_encrypted, r.title_encrypted, r.email_encrypted, r.phone_encrypted].map((v) => decryptPii(v, env)));
    const ct = r.contact_id ? contacts.get(r.contact_id) : null;
    const decider = ct && authority.has(ct.id);
    const titleOk = ct && (decider || confirmed(ct.id, "job_title"));
    // Quatro estados independentes (pedido de Rogério em 2026-09-30): relevância/aceite, cargo, compra e aprovação.
    const states = {
      relevance: r.status === "accepted" ? "contato relevante aceito" : r.status === "dismissed" ? "descartado" : "contato de compras a validar",
      title: titleOk ? "cargo verificado" : "cargo não verificado",
      purchase: decider ? "decisor de compras confirmado" : "responsabilidade de compra pendente",
      approval: approval(r.contact_id),
    };
    people.push({
      id: r.id, name, title: titleLabel(title, r.source_kind), relevance: r.relevance, roleSuggestion: r.role_suggestion,
      source: { kind: r.source_kind, label: SOURCE_LABEL[r.source_kind], url: r.source_url, verifiedAt: r.verified_at },
      stale: r.refresh_after <= at, staleNote: r.refresh_after <= at ? "Vínculo e cargo verificados há mais que o prazo da fonte: reconfira antes de usar." : null,
      status: r.status, contactId: r.contact_id, states,
      purchaseEvidence: r.purchase_note ? { note: r.purchase_note, sourceUrl: r.purchase_source_url, confirms: false } : null,
      state: decider ? "decisor de compras confirmado" : titleOk ? "cargo verificado" : STATE_LABEL[r.status],
      email: email ? { value: email, scope: r.email_scope, source: r.email_source_url, validation: ct?.email_validation ?? "not_validated",
        // Associação explícita na fonte, não o nome no endereço (revisão de 2026-10-27). Publicado ≠ validado para envio.
        note: r.email_scope === "personal" && r.source_kind === "company_site" ? "E-mail publicado na entrada da pessoa no site (associação explícita na fonte); entrega não validada."
          : r.email_scope === "personal" ? "E-mail com o nome da pessoa publicado na fonte como contato da empresa: associação à pessoa a conferir; entrega não validada."
          : r.email_scope === "registry" ? "E-mail do cadastro da Receita (costuma ser do contador) — não é da pessoa."
          : !r.email_scope && r.source_kind === "company_site" ? "E-mail na entrada da pessoa com associação ambígua (outro domínio ou nome de outra pessoa): conferir; não é contato confirmado."
          : "Caixa geral da empresa — não é da pessoa." } : null,
      phone: phone ? { value: phone, source: r.phone_source_url, note: "Telefone publicado da empresa; não autoriza WhatsApp nem prova que atende a pessoa." } : null,
      dismissReason: r.dismiss_reason,
      // Produto por que responde: autoridade vale só para o produto confirmado; sem vínculo, "produto não informado".
      products: ct ? (links.get(ct.id) ?? []).map((l) => ({ productId: l.productId, label: l.label, role: l.role, authorityConfirmed: authorityFor.has(`${ct.id}|${l.productId}`) })) : [],
      linkedin: ct?.linkedin_url_encrypted ? await decryptPii(ct.linkedin_url_encrypted, env) : linkedinProfile(r),
      employerNote: `Vínculo com a empresa segundo a fonte de ${r.verified_at.slice(0, 10)}; não confirma que continua no cargo hoje.`,
      // Leitura por dimensão: identidade, vínculo, cargo e função, commodity, contato — cada uma com fonte, data e estado.
      buyer: (() => {
        const mine = evRows.filter((e) => e.person_id === r.id);
        if (!mine.length) return null;
        const b = personReading(mine, { commodity });
        const h = tenantHashes.find(([pid]) => pid === r.id)?.[1];
        if (h && elsewhere.has(h)) b.review.push("mesmo nome em outra empresa cadastrada: homônimo ou mudança de empresa — não fundido; conferir");
        // Sem produto pedido: a leitura de cada commodity com evidência, separadas (café não vale para milho).
        const byCommodity = [...new Set(mine.filter((e) => e.dimension === "commodity").map((e) => e.commodity))].map((code) => {
          const x = personReading(mine, { commodity: code });
          return { commodity: code, label: labels.get(code) ?? code, level: x.level, levelLabel: LEVEL_LABEL[x.level], ...x.commodity };
        });
        return { ...b, levelLabel: LEVEL_LABEL[b.level], byCommodity, dimensions: DIMENSION_LABEL, history: mine.sort((x, y) => (x.fact_date < y.fact_date ? 1 : -1)).map((e) => ({ dimension: e.dimension, state: e.state, summary: e.summary, source: e.source_url, sourceKind: e.source_kind, date: e.fact_date, commodity: e.commodity || null, translated: !!e.translated })) };
      })(),
    });
  }
  // Canais gerais publicados da empresa (não são pessoas): só servem à ficha de identificação do responsável.
  const channels = [];
  for (const ct of contactRows.filter((x) => x.contact_kind === "company_channel"))
    channels.push({ contactId: ct.id, label: await decryptPii(ct.full_name_encrypted, env), email: await decryptPii(ct.email_encrypted, env), phone: await decryptPii(ct.phone_encrypted, env), source: ct.source_label, sourceUrl: ct.source_url, timezone: ct.timezone, emailValidation: ct.email_validation ?? "not_validated", approval: approval(ct.id) });
  return {
    companyId: c.id,
    channels,
    research: research ? { at: research.researched_at, refreshAfter: research.refresh_after, stale: research.refresh_after <= at, requests: research.requests, durationMs: research.duration_ms, sources: JSON.parse(research.sources_json) } : null,
    adherence: await adherence(env, actor.tenant_id, c.id),
    people,
    counts: {
      identified: people.filter((p) => p.status !== "dismissed").length,
      titleVerified: people.filter((p) => p.state === "cargo verificado" || p.state === "decisor de compras confirmado").length,
      decidersConfirmed: people.filter((p) => p.state === "decisor de compras confirmado").length,
      acceptedRelevant: people.filter((p) => p.status === "accepted").length,
      approvedRecipients: people.filter((p) => p.states.approval === "destinatário aprovado para abordagem").length + channels.filter((x) => x.approval === "destinatário aprovado para abordagem").length,
      emailsValidated: people.filter((p) => p.email?.validation === "valid").length,
    },
    // O que o Compass executa sozinho × o que depende de você (pesquisa assistida, nunca apresentada como automática).
    automation: {
      executed: "O Compass lê sozinho o site oficial da empresa (equipe, compras, contato, aviso legal), o aviso legal obrigatório (Alemanha, Áustria, Suíça, Liechtenstein) e o quadro societário da Receita (Brasil), em lotes e com prazo de atualização.",
      assisted: "Fora do fluxo automático: os links desta tela (LinkedIn e busca web pelo nome exato da empresa e funções de compras) são abertos por uma pessoa, ou por um agente com ferramenta permitida, identificado no registro. O que for confirmado entra com a fonte, como registro manual.",
      unavailable: "Indisponível no Compass: integração com o LinkedIn (não há acesso autorizado no projeto; nada é consultado lá automaticamente), busca web complementar (Brave bloqueada pela decisão vigente sobre armazenamento) e bases pagas (sem contratação).",
    },
    assisted: assistedLinks(c, { commodities: (await s(env, "SELECT DISTINCT p.commodity FROM products p WHERE p.id IN (SELECT product_id FROM demands WHERE tenant_id=? AND company_id=? UNION SELECT product_id FROM buyer_profiles WHERE tenant_id=? AND company_id=?)", actor.tenant_id, c.id, actor.tenant_id, c.id).all()).results.map((r) => r.commodity) }),
    notice: "Pessoa encontrada em fonte pública é contato a validar. Aceitar um contato não confirma poder de compra nem autoriza envio: cargo e poder de compra só valem com verificação registrada, e cada destinatário precisa de ficha aprovada. Nenhum e-mail é deduzido do domínio; telefone publicado não autoriza WhatsApp. LinkedIn só por consulta manual.",
  };
}

async function candidateOf(env, actor, companyId, id) {
  const r = await s(env, "SELECT * FROM person_candidates WHERE tenant_id=? AND company_id=? AND id=?", actor.tenant_id, companyId, id).first();
  if (!r) fail(404, "person_not_found", "Pessoa não encontrada nesta empresa.");
  return r;
}

// Perfil público do LinkedIn registrado manualmente como fonte: preservado no contato (só o endereço, sem coleta).
function linkedinProfile(r) {
  if (r.source_kind !== "linkedin_manual") return null;
  try {
    const u = new URL(r.source_url);
    return u.protocol === "https:" && /(^|.)linkedin.com$/.test(u.hostname) && u.pathname.startsWith("/in/") ? `https://www.linkedin.com${u.pathname}` : null;
  } catch { return null; }
}

// POST /api/companies/:id/people/:pid/accept — vira contato (dados criptografados); e-mail só se for pessoal e publicado.
export async function acceptPerson(request, env, actor, rid, companyId, pid) {
  requireRole(actor, WRITE_ROLES);
  const c = await company(env, actor, companyId);
  await assertDataUseAllowed(env, actor.tenant_id, c.id, "persons");
  const r = await candidateOf(env, actor, companyId, pid);
  if (r.status !== "to_validate") fail(409, "person_decided", r.status === "accepted" ? "Pessoa já aceita." : "Pessoa descartada.");
  const i = await bodyJson(request);
  const role = oneOf(i.prospectRole ?? r.role_suggestion, ["decision_maker", "influencer", "provisional_decision_maker", "other"], "papel na prospecção");
  const email = r.email_scope === "personal" ? await decryptPii(r.email_encrypted, env) : null;
  // E-mail da pessoa fora do formato de envio: o aceite não copia nem corrige; a pessoa fica para decisão com o motivo.
  if (email && mailboxProblem(email)) fail(422, "invalid_email", mailboxMessage(mailboxProblem(email)), { problem: mailboxProblem(email) });
  // Produto por que a pessoa responde (opcional): o papel vale só para ele, nunca para outra commodity.
  const p = await productFor(env, actor.tenant_id, i.productId);
  const cid = crypto.randomUUID();
  const at = now();
  await commit(env, [
    companyLock(env, actor, c),
    s(
      env,
      "INSERT INTO contacts(id,tenant_id,company_id,full_name_encrypted,job_title_encrypted,email_encrypted,phone_encrypted,linkedin_url_encrypted,source_label,source_url,created_by,prospect_role,email_hash,email_validation) VALUES (?,?,?,?,?,?,NULL,?,?,?,?,?,?,?)",
      cid, actor.tenant_id, c.id, r.name_encrypted, r.title_encrypted, email ? r.email_encrypted : null,
      linkedinProfile(r) ? await encryptPii(linkedinProfile(r), env) : null,
      `${SOURCE_LABEL[r.source_kind]} — verificado em ${r.verified_at.slice(0, 10)}`, r.source_url, actor.id, role,
      email ? await identifierHash(env, actor.tenant_id, "email", email) : null, email ? "pending" : null,
    ),
    s(env, "UPDATE person_candidates SET status='accepted',contact_id=?,decided_by=?,decided_at=? WHERE id=? AND status='to_validate'", cid, actor.id, at, r.id),
    ...(p ? [productLinkStatement(env, actor.tenant_id, { contactId: cid, productId: p.id, role, sourceLabel: `${SOURCE_LABEL[r.source_kind]} — verificado em ${r.verified_at.slice(0, 10)}`, sourceUrl: r.source_url, by: actor.id, at })] : []),
    auditStatement(env, actor, rid, "people.accepted", "contact", cid, { companyId: c.id, personId: r.id, source: r.source_kind, emailCopied: !!email, productId: p?.id ?? null }),
  ]);
  return { contactId: cid, emailCopied: !!email, suppressed: email ? await isSuppressed(env, actor.tenant_id, "email", email) : false };
}

// POST /api/companies/:id/people/:pid/dismiss
export async function dismissPerson(request, env, actor, rid, companyId, pid) {
  requireRole(actor, WRITE_ROLES);
  await company(env, actor, companyId);
  const r = await candidateOf(env, actor, companyId, pid);
  const reason = str((await bodyJson(request)).reason, "motivo", 300);
  await commit(env, [
    s(env, "UPDATE person_candidates SET status='dismissed',dismiss_reason=?,decided_by=?,decided_at=? WHERE id=? AND status='to_validate'", reason, actor.id, now(), r.id),
    auditStatement(env, actor, rid, "people.dismissed", "company", companyId, { personId: r.id }),
  ]);
  return { dismissed: true };
}

// POST /api/companies/:id/people — registro manual (site, diretório ou LinkedIn consultado pela pessoa), sempre com fonte.
export async function addPerson(request, env, actor, rid, companyId) {
  requireRole(actor, WRITE_ROLES);
  const c = await company(env, actor, companyId);
  await assertDataUseAllowed(env, actor.tenant_id, c.id, "persons");
  const i = await bodyJson(request);
  const name = str(i.name, "nome", 200);
  const title = str(i.title, "cargo", 200);
  const kind = oneOf(i.sourceKind, ["company_site", "directory", "linkedin_manual", "manual"], "tipo de fonte");
  const sourceUrl = url(i.sourceUrl);
  if (!sourceUrl) fail(422, "source_required", "Informe a URL da fonte onde a pessoa e o cargo aparecem.");
  // Sugestão da busca de perfis públicos: só depois de a pessoa abrir o perfil original (nada do resultado é fonte).
  if (i.origin === "web_search") {
    requireWebRegistration(env);
    if (kind !== "linkedin_manual") fail(422, "invalid_field", "Sugestão de perfil público entra como LinkedIn (consulta manual).");
    assertOriginalPage(sourceUrl, i.verifiedOnOriginalPage, { profile: true });
  }
  const email = str(i.email, "e-mail", 320, true);
  const emailSource = email ? url(i.emailSourceUrl) : null;
  if (email && mailboxProblem(email)) fail(422, "invalid_email", mailboxMessage(mailboxProblem(email)), { problem: mailboxProblem(email) });
  // Sem inferência pelo padrão do domínio: o e-mail precisa estar publicado numa fonte (URL).
  if (email && !emailSource) fail(422, "email_source_required", "Informe onde o e-mail está publicado; e-mail deduzido do padrão do domínio não é aceito.");
  const phone = str(i.phone, "telefone", 50, true);
  const phoneSource = phone ? url(i.phoneSourceUrl) : null;
  if (phone && !phoneSource) fail(422, "phone_source_required", "Informe onde o telefone está publicado.");
  const h = await nameHash(env, actor.tenant_id, c.id, name);
  const dup = await s(env, "SELECT id,status FROM person_candidates WHERE company_id=? AND name_hash=?", c.id, h).first();
  if (dup) fail(409, "person_duplicate", "Esta pessoa já está registrada nesta empresa.");
  const active = (await s(env, "SELECT COUNT(*) n FROM person_candidates WHERE company_id=? AND status<>'dismissed'", c.id).first()).n;
  if (active >= MAX_PEOPLE) fail(409, "people_limit", `Até ${MAX_PEOPLE} pessoas por empresa: descarte uma antes de incluir outra.`);
  const at = now();
  const id = crypto.randomUUID();
  await commit(env, [
    s(
      env,
      "INSERT INTO person_candidates(id,tenant_id,company_id,unit_id,name_encrypted,name_hash,title_encrypted,role_suggestion,relevance,source_kind,source_url,verified_at,refresh_after,email_encrypted,email_source_url,email_scope,phone_encrypted,phone_source_url,created_by) VALUES (?,?,?,NULL,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      id, actor.tenant_id, c.id, await encryptPii(name, env), h, await encryptPii(title, env),
      oneOf(i.roleSuggestion ?? "influencer", ["decision_maker", "influencer", "provisional_decision_maker", "other"], "papel"),
      str(i.relevance ?? `${title} — cargo ligado a compras segundo a fonte; a validar.`, "relevância", 300), kind, sourceUrl, at, addDays(at, PEOPLE_REFRESH_DAYS[kind]),
      await encryptPii(email, env), emailSource, email ? emailScope(email, name, kind) : null, await encryptPii(phone, env), phoneSource, actor.id,
    ),
    auditStatement(env, actor, rid, "people.added", "company", c.id, { personId: id, source: kind, email: !!email, phone: !!phone }),
  ]);
  return { id };
}

// PATCH /api/companies/:id/people/:pid — indício de responsabilidade de compra (texto e fonte). Nunca confirma:
// "decisor de compras confirmado" só por verificação decision_authority com evidência.
export async function setPurchaseEvidence(request, env, actor, rid, companyId, pid) {
  requireRole(actor, WRITE_ROLES);
  await company(env, actor, companyId);
  const r = await candidateOf(env, actor, companyId, pid);
  const i = await bodyJson(request);
  const note = str(i.purchaseNote, "indício de compra", 1000);
  const sourceUrl = url(i.purchaseSourceUrl);
  if (!sourceUrl) fail(422, "source_required", "Informe a URL da fonte do indício.");
  await commit(env, [
    s(env, "UPDATE person_candidates SET purchase_note=?,purchase_source_url=? WHERE id=?", note, sourceUrl, r.id),
    auditStatement(env, actor, rid, "people.purchase_evidence", "company", companyId, { personId: r.id, previous: r.purchase_note ? "replaced" : "none" }),
  ]);
  return { id: r.id, confirms: false };
}

// POST /api/companies/:id/channels — canal geral publicado da empresa (ex.: info@, contato@). Não é pessoa: não entra como
// decisor; só serve à ficha de identificação do responsável. E-mail só publicado, com a URL da fonte.
export async function addChannel(request, env, actor, rid, companyId) {
  requireRole(actor, WRITE_ROLES);
  const c = await company(env, actor, companyId);
  await assertDataUseAllowed(env, actor.tenant_id, c.id, "company");
  const i = await bodyJson(request);
  const email = str(i.email, "e-mail", 320);
  if (mailboxProblem(email)) fail(422, "invalid_email", mailboxMessage(mailboxProblem(email)), { problem: mailboxProblem(email) });
  const sourceUrl = url(i.sourceUrl);
  if (!sourceUrl) fail(422, "source_required", "Informe a URL onde o canal está publicado.");
  const kind = oneOf(i.sourceKind ?? "company_site", ["company_site", "directory"], "tipo de fonte");
  const timezone = typeof i.timezone === "string" && i.timezone.trim() ? i.timezone.trim() : null;
  if (timezone && !validTimezone(timezone)) fail(422, "timezone_invalid", "Fuso IANA inválido, ex.: Europe/Berlin.");
  const hash = await identifierHash(env, actor.tenant_id, "email", email);
  const dup = await s(env, "SELECT id FROM contacts WHERE tenant_id=? AND company_id=? AND email_hash=?", actor.tenant_id, c.id, hash).first();
  if (dup) fail(409, "channel_duplicate", "Este e-mail já está registrado nesta empresa.", { contactId: dup.id });
  const suppressed = await isSuppressed(env, actor.tenant_id, "email", email);
  const id = crypto.randomUUID();
  const label = kind === "company_site" ? "Canal geral publicado no site da empresa" : "Canal geral publicado em diretório";
  await commit(env, [
    companyLock(env, actor, c),
    s(
      env,
      // source_kind (0042): tipo da fonte gravado como dado estruturado; o rodapé da ficha usa só ele (nunca o rótulo).
      "INSERT INTO contacts(id,tenant_id,company_id,full_name_encrypted,job_title_encrypted,email_encrypted,phone_encrypted,linkedin_url_encrypted,source_label,source_url,created_by,prospect_role,email_hash,email_validation,timezone,contact_kind,source_kind) VALUES (?,?,?,?,NULL,?,?,NULL,?,?,?,'other',?,'pending',?,'company_channel',?)",
      id, actor.tenant_id, c.id, await encryptPii(str(i.label ?? "Canal geral da empresa", "rótulo", 120), env), await encryptPii(email, env), await encryptPii(str(i.phone, "telefone", 50, true), env),
      `${label} (${kind === "company_site" ? "site" : "diretório"}) — verificado em ${now().slice(0, 10)}`, sourceUrl, actor.id, hash, timezone, kind,
    ),
    auditStatement(env, actor, rid, "contact.channel_added", "contact", id, { companyId: c.id, suppressed }),
  ]);
  return { contactId: id, suppressed };
}

// Resultado do executor de leitura chegou (aviso legal ou site oficial): refaz a pesquisa da empresa pelo caminho de
// sempre (aderência, oposição, descarte e exclusão conferidos agora). Empresa removida ou descartada: nada é feito.
export async function researchAfterSiteRead(env, actor, rid, companyId, deps = {}) {
  const c = await s(env, "SELECT * FROM companies WHERE tenant_id=? AND id=?", actor.tenant_id, companyId).first();
  if (!c || c.pipeline_status === "inactive") return false;
  await research(env, actor, rid, c, { ...deps, arrived: true });
  return true;
}
