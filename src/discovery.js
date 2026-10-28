// Radar Internacional — descoberta de candidatos por fontes gratuitas e validação assistida.
// Fluxo: rodar fonte (registra consulta, chamadas e resultado) → candidatos "encontrados" → a pessoa aceita ou descarta →
// empresa na busca com atividade, porte e perfil vindos do cadastro (indícios, com fonte) → evidência própria de compra
// registrada pela pessoa → "potencial compradora" ou "importadora confirmada". MDIC/Comtrade nunca entram aqui.
import { bodyJson, fail, str, oneOf, requireRole, WRITE_ROLES } from "./http.js";
import { statement as s, commit, product, auditStatement, now, company } from "./store.js";
import { ensureForeignCompany, normalizeName } from "./foreign-companies.js";
import { icpStatus } from "./profiles.js";
import { proposalFor, MAP_VERSION } from "./discovery-map.js";
import { osmCandidates, parseOverpass, overpassQuery, frCandidates, noCandidates, clLenaaCandidates, gleifLookup, eoriCheck, sourcesFor, OSM_ATTRIBUTION } from "./adapters/discovery.js";

import { kvSearch, kvProfile, classifyCoffeeProfile, isGermanPlace, REFRESH_DAYS } from "./adapters/kaffeeverband.js";
import { impressumWithCache, cachedImpressum, usableImpressum, siteOrigin, emailScope, titleLabel } from "./people.js";
import { decryptPii } from "./crypto.js";
import { consolidateRoles, mergeSignals, profileClassFor, activitySignal, rolesSummary } from "./commercial-roles.js";
import { roleStatements, syncAutomatedProfile } from "./company-roles.js";
import { reusableCapability, NO_SITE_TRANSPORT } from "./site-verification.js";
import { siteRead, siteCapability } from "./site-reader.js";

const SYSTEM_ID = "system-discovery";
const addDays = (iso, d) => new Date(Date.parse(iso) + d * 86400000).toISOString();
export const SOURCE_LABEL = { de_coffee_assoc: "Deutscher Kaffeeverband — Kaffeekontakte", osm: "OpenStreetMap (Overpass)", fr_registry: "Registro oficial da França (API Recherche d'entreprises)", no_registry: "Registro oficial da Noruega (Brønnøysund)", cl_sag_lenaa: "SAG (Chile) — LENAA, fabricantes de alimentos para animais" };
const NACE_RE = /^\d{2}\.\d{2}$/;

// Papel comercial da candidata (src/commercial-roles.js, 2026-10-27): sinais de cada fonte lida, com a data da leitura.
// roles_json = { signals: [{ ...sinal, sourceKey }], read: { [sourceKey]: data } }; sourceKey = activity | directory | site.
export const candidateSignals = (r) => {
  try {
    const v = JSON.parse(r.roles_json ?? "null");
    return v && Array.isArray(v.signals) ? { signals: v.signals, read: v.read ?? {} } : { signals: [], read: {} };
  } catch {
    return { signals: [], read: {} };
  }
};
// Primária para o agrupamento antigo (processors × traders): com uso da commodity, processadora; só comércio, trader.
const primaryRole = (roles) => (profileClassFor(roles) === "trader_distributor" ? "trader" : "processor");
const commodityOf = async (env, tenant, x) => (await s(env, "SELECT commodity FROM products WHERE tenant_id=? AND id=?", tenant, x.product_id).first())?.commodity ?? null;
const rolesJson = (sourceKey, signals, at) => JSON.stringify({ signals: signals.map((x) => ({ ...x, sourceKey })), read: { [sourceKey]: at } });
// Sinais novos de uma fonte substituem os anteriores da MESMA fonte → candidata e, se já aceita, empresa e perfil criado
// por automação. Nunca muda status, aceite ou descarte.
async function applySignals(env, tenant, c, { commodity, productId, sourceKey, signals, at, by }) {
  const cur = candidateSignals(c);
  const next = { signals: [...cur.signals.filter((x) => x.sourceKey !== sourceKey), ...mergeSignals(signals).map((x) => ({ ...x, sourceKey }))], read: { ...cur.read, [sourceKey]: at } };
  const roles = consolidateRoles(next.signals, commodity);
  const stmts = [s(env, "UPDATE discovery_candidates SET roles_json=?,role=? WHERE id=?", JSON.stringify(next), primaryRole(roles), c.id)];
  if (c.company_id) {
    stmts.push(...roleStatements(env, tenant, c.company_id, next.signals, by));
    const sync = await syncAutomatedProfile(env, tenant, { companyId: c.company_id, productId, roles, by, at });
    if (sync) stmts.push(sync);
  }
  return stmts;
}

async function searchOf(env, actor, id, { open = false } = {}) {
  const x = await s(env, "SELECT * FROM foreign_searches WHERE tenant_id=? AND id=?", actor.tenant_id, id).first();
  if (!x) fail(404, "search_not_found", "Busca não encontrada.");
  if (open && x.status !== "open") fail(409, "search_closed", "Busca encerrada.");
  const country = await s(env, "SELECT iso3,iso2,name_pt,name_en FROM countries WHERE iso3=?", x.iso3).first();
  return { x, country, hs6: JSON.parse(x.hs6_json), target: JSON.parse(x.target_json) };
}

// Departamentos ultramarinos franceses: busca no registro francês pelo departamento.
const FR_OVERSEAS = { GP: "971", MQ: "972", GF: "973", RE: "974", YT: "976" };

// GET /api/foreign-searches/:id/discovery — proposta de atividades, fontes do país e candidatos encontrados.
export async function getDiscovery(env, actor, id) {
  const { x, country, hs6 } = await searchOf(env, actor, id);
  const commodity = await commodityOf(env, actor.tenant_id, x);
  const rows = (await s(env, "SELECT * FROM discovery_candidates WHERE search_id=? ORDER BY role, CASE eori_status WHEN 'valid' THEN 0 WHEN 'not_checked' THEN 1 ELSE 2 END, CASE size_band WHEN 'small' THEN 0 WHEN 'medium' THEN 0 WHEN 'medium_plus' THEN 1 WHEN 'micro' THEN 3 ELSE 2 END, name", x.id).all()).results;
  // Possível duplicata: mesmo nome normalizado de outro candidato ou de empresa já cadastrada no país (nunca funde sozinho).
  const known = (await s(env, "SELECT id,legal_name FROM companies WHERE tenant_id=? AND country_code=?", actor.tenant_id, country.iso2).all()).results;
  const byKey = new Map();
  for (const r of rows) (byKey.get(normalizeName(r.name)) || byKey.set(normalizeName(r.name), []).get(normalizeName(r.name))).push(r.id);
  const view = (r) => ({
    id: r.id, source: r.source, sourceLabel: SOURCE_LABEL[r.source], role: r.role, name: r.name, legalNameHint: r.legal_name_hint, city: r.city, website: r.website,
    activity: r.activity_code ? { code: r.activity_code, label: r.activity_label } : null,
    size: r.size_band ? { band: r.size_band, source: r.size_source } : null,
    registry: r.registry_id ? { id: r.registry_id, type: r.registry_type } : null,
    recordUrl: r.record_url, status: r.status, companyId: r.company_id, dismissReason: r.dismiss_reason,
    importSignal: r.eori ? { eori: r.eori, status: r.eori_status, checkedAt: r.eori_checked_at } : null,
    importStatement: r.import_statement, mentionsBrazil: !!r.mentions_brazil, validatedAt: r.validated_at, validationNote: r.validation_note,
    possibleDuplicate: (byKey.get(normalizeName(r.name)) ?? []).length > 1 || (r.status === "new" && known.some((k) => normalizeName(k.legal_name) === normalizeName(r.name))),
    // Papel comercial para esta commodity, com o estado da evidência e o fundamento (fonte, trecho, data) de cada papel.
    roles: { ...consolidateRoles(candidateSignals(r).signals, commodity), read: candidateSignals(r).read },
  });
  const items = rows.map(view);
  // Evidência de contatos (aviso legal do site), só leitura: não é aceite nem autorização de envio.
  const at = now();
  const cache = new Map((await s(env, "SELECT external_id,url,checked_at,refresh_after,result_json FROM research_cache WHERE source='impressum'").all()).results.map((r) => [r.external_id, r]));
  for (const c of items) {
    const row = c.website ? cache.get(siteOrigin(c.website)) : null;
    if (!row) {
      c.contactEvidence = null;
      continue;
    }
    const hit = JSON.parse(await decryptPii(row.result_json, env));
    // Leitura anterior ao leitor seguro ou de outro host: não é mostrada como evidência da candidata (revalidar).
    if (!usableImpressum(hit, siteOrigin(c.website), siteCapability(env))) {
      c.contactEvidence = null;
      continue;
    }
    c.contactEvidence = {
      status: hit.status, url: hit.url, checkedAt: row.checked_at, stale: row.refresh_after <= at, source: "aviso legal do site da empresa",
      people: (hit.people ?? []).map((p) => ({ name: p.name, title: titleLabel(p.title), kind: "representante legal — contato a validar" })),
      generalEmail: hit.email ? { value: hit.email, scope: hit.people?.length && emailScope(hit.email, hit.people[0].name, "impressum") === "personal" ? "personal" : "generic" } : null,
      phone: hit.phone ?? null,
    };
  }
  const count = (f) => items.filter(f).length;
  return {
    searchId: x.id, country, proposal: proposalFor(hs6), mapVersion: MAP_VERSION,
    // Consulta pronta para o navegador executar no servidor público do OSM (que recusa a Cloudflare).
    osmQuery: proposalFor(hs6)?.processors.osm.length ? overpassQuery(country.iso2, proposalFor(hs6).processors.osm) : null,
    sources: sourcesFor(country.iso2, hs6),
    stage: "empresa encontrada",
    notice: "Candidato encontrado por atividade no cadastro ou no mapa: indício de uso da commodity, não prova de compra nem de importação. EORI ativo (aduana da UE) é sinal próprio de comércio exterior — não prova importação da commodity nem origem Brasil. O dado do país (MDIC/Comtrade) nunca confirma empresa.",
    counts: {
      awaitingValidation: count((c) => c.source === "de_coffee_assoc" && c.status === "new" && !c.validatedAt),
      relevant: count((c) => c.status !== "dismissed" && (c.source !== "de_coffee_assoc" || c.validatedAt)),
      withImportStatement: count((c) => c.status !== "dismissed" && c.importStatement),
      autoDismissed: count((c) => c.status === "dismissed" && (c.dismissReason ?? "").startsWith("[automático]")),
      byRole: { consumer_processor: count((c) => c.status !== "dismissed" && c.roles.roles.some((x) => x.role === "consumer_processor" && x.state !== "conflict")), importer: count((c) => c.status !== "dismissed" && c.roles.roles.some((x) => x.role === "importer" && x.state !== "conflict")), trader: count((c) => c.status !== "dismissed" && c.roles.roles.some((x) => x.role === "trader" && x.state !== "conflict")), distributor: count((c) => c.status !== "dismissed" && c.roles.roles.some((x) => x.role === "distributor" && x.state !== "conflict")), multiple: count((c) => c.status !== "dismissed" && c.roles.multiple), unknown: count((c) => c.status !== "dismissed" && c.roles.unknown), review: count((c) => c.status !== "dismissed" && c.roles.review.length > 0) },
      withEori: count((c) => c.importSignal?.status === "valid"), found: items.length, new: count((c) => c.status === "new"), accepted: count((c) => c.status === "accepted"), dismissed: count((c) => c.status === "dismissed"), processors: count((c) => c.role === "processor"), traders: count((c) => c.role === "trader") },
    processors: items.filter((c) => c.role === "processor"),
    traders: items.filter((c) => c.role === "trader"),
  };
}

// POST /api/foreign-searches/:id/discover — roda uma fonte gratuita (só quando a pessoa pede).
export async function discover(request, env, actor, rid, id, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  const { x, country, hs6, target } = await searchOf(env, actor, id, { open: true });
  const i = await bodyJson(request);
  const source = oneOf(i.source, ["osm", "fr_registry", "no_registry", "de_coffee_assoc", "cl_sag_lenaa"], "fonte");
  const role = oneOf(i.role ?? "processor", ["processor", "trader"], "grupo");
  if (!sourcesFor(country.iso2, hs6).find((z) => z.key === source)?.available) fail(422, "source_not_available", "Fonte não cobre este país ou esta commodity.");
  if (source === "de_coffee_assoc") return discoverKaffeeverband(env, actor, rid, x, deps);
  const proposal = proposalFor(hs6);
  const nace = i.nace ?? proposal?.[role === "trader" ? "traders" : "processors"]?.nace;
  // Registro oficial por atividade (sem NACE): a regra de atividade vem do mapa da commodity.
  if (source === "cl_sag_lenaa" && role === "trader") fail(422, "registry_traders_unsupported", "A LENAA lista fabricantes de ração; não é fonte de atacadistas.");
  if (source !== "cl_sag_lenaa" && (!Array.isArray(nace) || !nace.length || nace.length > 12 || !nace.every((c) => NACE_RE.test(String(c)))))
    fail(422, "nace_required", "Informe as atividades NACE (formato NN.NN) — não há proposta para esta commodity.");
  if (source === "osm" && role === "trader") fail(422, "osm_traders_unsupported", "O OpenStreetMap não distingue atacadistas; use um registro oficial para traders.");
  const f = deps.fetch ?? fetch;
  let r;
  const started = Date.now();
  try {
    if (source === "osm") {
      if (!proposal?.processors.osm.length) fail(422, "osm_map_missing", "Sem etiquetas do OpenStreetMap para esta commodity.");
      if (i.overpass !== undefined) {
        // Resultado obtido pelo navegador da pessoa com a consulta montada aqui; tratado pelo mesmo código.
        if (!Array.isArray(i.overpass?.elements) || i.overpass.elements.length > 600) fail(422, "invalid_overpass", "Resultado do OpenStreetMap inválido (máximo 600 elementos).");
        r = { query: overpassQuery(country.iso2, proposal.processors.osm), calls: 0, browser: true, ...parseOverpass(i.overpass) };
        const informed = Number(i.overpass.totalElements);
        if (Number.isInteger(informed) && informed > r.candidates.length) Object.assign(r, { truncated: true, total: informed });
      } else r = await osmCandidates({ iso2: country.iso2, filters: proposal.processors.osm }, f);
      // Matéria-prima diferente (ex.: azeite de oliva na etiqueta genérica oil_mill): fora, contado na nota.
      if (proposal.processors.exclude) {
        const before = r.candidates.length;
        r.candidates = r.candidates.filter((c) => !proposal.processors.exclude.test(`${c.name} ${c.legalNameHint ?? ""}`));
        r.excluded = before - r.candidates.length;
      }
    } else if (source === "cl_sag_lenaa") {
      if (!proposal?.processors.feedRegistry) fail(422, "registry_rule_missing", "Sem regra de atividade para esta commodity no registro de fabricantes de ração.");
      r = await clLenaaCandidates({ activity: proposal.processors.feedRegistry }, f);
    } else if (source === "fr_registry") {
      // Porte ordena, não exclui (2026-09-30): primeiro as faixas prioritárias da busca; depois todas as outras (micro,
      // grandes e sem faixa) na mesma execução. Cada candidata guarda a faixa informada pelo INSEE com a fonte.
      const departement = FR_OVERSEAS[country.iso2] ?? null;
      r = await frCandidates({ nace, sizes: role === "processor" ? target.sizes : null, departement }, f);
      if (role === "processor" && target.sizes?.length) {
        const rest = await frCandidates({ nace, sizes: null, departement }, f);
        const seen = new Set(r.candidates.map((c) => c.externalId));
        r = { ...r, query: `${r.query} + todas as faixas`, calls: (r.calls ?? 1) + (rest.calls ?? 1), total: rest.total, truncated: rest.truncated, candidates: [...r.candidates, ...rest.candidates.filter((c) => !seen.has(c.externalId))] };
      }
      // Sinal de importação gratuito: EORI = FR + SIRET da sede, validado no serviço público da Comissão Europeia.
      try {
        const e = await eoriCheck(r.candidates.map((c) => c.eori).filter(Boolean), f);
        r.calls = (r.calls ?? 1) + e.calls;
        r.eoriAt = new Date().toISOString();
        for (const c of r.candidates) c.eoriStatus = c.eori ? e.results.get(c.eori) ?? "not_valid" : "not_checked";
      } catch (err) {
        if (err?.name !== "AdapterError") throw err;
        r.eoriNote = `EORI não conferido: ${err.message}`;
      }
    }
    else r = await noCandidates({ nace }, f);
  } catch (e) {
    if (e?.name !== "AdapterError") throw e;
    // Falha registrada como fonte consultada sem resultado confiável — nunca "nenhuma empresa".
    const sid = crypto.randomUUID();
    await commit(env, [
      s(env, "INSERT INTO foreign_search_sources(id,search_id,source_label,source_kind,query_text,result_count,api_calls,cost_usd,minutes,note,recorded_by) VALUES (?,?,?,'adapter',?,0,1,0,NULL,?,?)", sid, x.id, SOURCE_LABEL[source], `${role}; NACE ${nace.join(",")}`, `FALHA: ${e.message}`, actor.id),
      auditStatement(env, actor, rid, "foreign_search.discovery_failed", "foreign_search", x.id, { source, kind: e.kind }),
    ]);
    fail(503, "source_unavailable", `${e.message} Nada foi descartado; tente de novo mais tarde.`, { retryable: e.retryable });
  }
  const runId = crypto.randomUUID();
  const note = [source === "osm" ? OSM_ATTRIBUTION : null, r.browser ? "consulta executada no navegador (o servidor público do OSM recusa conexões da Cloudflare)" : null, r.truncated ? `lidos ${r.candidates.length} de ${r.total} (primeiras páginas)` : null, r.eoriAt ? `EORI conferido: ${r.candidates.filter((c) => c.eoriStatus === "valid").length} ativo(s)` : null, r.eoriNote ?? null, r.excluded ? `${r.excluded} fora por matéria-prima diferente (ex.: azeite de oliva)` : null, r.attribution && source === "cl_sag_lenaa" ? `${r.attribution}; ${r.url}; RUT inválido ${r.skipped.invalidRut}, outra atividade ${r.skipped.otherActivity}` : null, `mapa ${MAP_VERSION}`].filter(Boolean).join(" · ");
  const stmts = [
    s(
      env,
      "INSERT INTO foreign_search_sources(id,search_id,source_label,source_kind,query_text,result_count,api_calls,cost_usd,minutes,note,recorded_by) VALUES (?,?,?,'adapter',?,?,?,0,?,?,?)",
      runId, x.id, SOURCE_LABEL[source], `${role === "trader" ? "traders" : "consumidoras/processadoras"}; ${r.query}`.slice(0, 500), r.candidates.length, r.browser ? 1 : r.calls ?? 1, Math.max(0, Math.round((Date.now() - started) / 60000)), note, actor.id,
    ),
  ];
  // Papel pela atividade da fonte (código do registro, etiqueta do mapa): indício para esta commodity. Atacado (NACE 46)
  // é distribuidor/atacadista; processamento, consumidor/processador. Importação só com fonte própria (EORI é sinal à parte).
  const commodity = await commodityOf(env, actor.tenant_id, x);
  const at = now();
  for (const c of r.candidates)
    stmts.push(
      s(
        env,
        `INSERT OR IGNORE INTO discovery_candidates(id,search_id,run_id,source,external_id,role,name,legal_name_hint,city,website,activity_code,activity_label,size_band,size_source,registry_id,registry_type,record_url,eori,eori_status,eori_checked_at,roles_json)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        crypto.randomUUID(), x.id, runId, source, c.externalId, role, c.name, c.legalNameHint, c.city, c.website, c.activity?.code ?? null, c.activity?.label ?? null,
        c.size?.band ?? null, c.size?.source ?? null, c.registry?.id ?? null, c.registry?.type ?? null, c.recordUrl,
        c.eori ?? null, c.eoriStatus ?? "not_checked", c.eoriStatus && c.eoriStatus !== "not_checked" ? r.eoriAt : null,
        rolesJson("activity", [activitySignal(role === "trader" ? "distributor" : "consumer_processor", { commodity, source: SOURCE_LABEL[source], url: c.recordUrl, date: at.slice(0, 10), quote: `atividade na fonte: ${c.activity?.label ?? c.activity?.code ?? (role === "trader" ? "atacado" : "processamento")}${c.activity?.code ? ` (${c.activity.code})` : ""}` })], at),
      ),
    );
  stmts.push(auditStatement(env, actor, rid, "foreign_search.discovered", "foreign_search", x.id, { source, role, nace: source === "cl_sag_lenaa" ? null : nace, found: r.candidates.length, total: r.total }));
  for (let k = 0; k < stmts.length; k += 90) await commit(env, stmts.slice(k, k + 90));
  return { runId, source, role, found: r.candidates.length, totalInSource: r.total, truncated: !!r.truncated, discovery: await getDiscovery(env, actor, x.id) };
}

// POST /api/foreign-searches/:id/discovery/accept — candidatos viram empresas da busca (sem confirmar compra).
export async function accept(request, env, actor, rid, id) {
  requireRole(actor, WRITE_ROLES);
  const { x } = await searchOf(env, actor, id, { open: true });
  const i = await bodyJson(request);
  if (!Array.isArray(i.ids) || !i.ids.length || i.ids.length > 100) fail(422, "invalid_ids", "Selecione de 1 a 100 candidatos.");
  const p = await product(env, actor.tenant_id, x.product_id);
  const results = [];
  for (const cid of i.ids.map(String)) {
    const c = await s(env, "SELECT * FROM discovery_candidates WHERE id=? AND search_id=?", cid, x.id).first();
    if (!c) {
      results.push({ id: cid, ok: false, reason: "Candidato não encontrado nesta busca." });
      continue;
    }
    if (c.status !== "new") {
      results.push({ id: cid, ok: c.status === "accepted", companyId: c.company_id, reason: c.status === "accepted" ? "Já aceito." : "Descartado." });
      continue;
    }
    let companyId;
    try {
      const created = await ensureForeignCompany(env, actor, rid, {
        campaignId: x.campaign_id, legalName: c.legal_name_hint || c.name, tradeName: c.legal_name_hint && c.legal_name_hint !== c.name ? c.name : undefined,
        registrationId: c.registry_id ?? undefined, registrationIdType: c.registry_type ?? undefined,
        sourceLabel: SOURCE_LABEL[c.source], sourceUrl: c.record_url, website: c.website ?? undefined,
        activityText: c.activity_label ? `${c.activity_label}${c.city ? ` · ${c.city}` : ""}` : undefined, activitySource: c.activity_label ? `${SOURCE_LABEL[c.source]} (${c.record_url})` : undefined,
        confirmDistinct: i.confirmDistinct === true,
      });
      companyId = created.id;
    } catch (e) {
      // Nome parecido com empresa já cadastrada: a pessoa confere; nada é fundido automaticamente (P13).
      results.push({ id: cid, ok: false, reason: e.message, code: e.code ?? null });
      continue;
    }
    const at = now();
    const co = await s(env, "SELECT size_class FROM companies WHERE id=?", companyId).first();
    const stmts = [
      s(env, "UPDATE discovery_candidates SET status='accepted',company_id=?,decided_by=?,decided_at=? WHERE id=? AND status='new'", companyId, actor.id, at, c.id),
      s(env, "INSERT OR IGNORE INTO foreign_search_candidates(search_id,company_id,source_id,source_label,source_url,added_by) VALUES (?,?,?,?,?,?)", x.id, companyId, c.run_id, SOURCE_LABEL[c.source], c.record_url, actor.id),
    ];
    // Porte oficial do registro, com a fonte, quando a empresa ainda não tem porte.
    if (c.size_band && !co?.size_class) stmts.push(s(env, "UPDATE companies SET size_class=?,size_source=?,size_basis='estimated',size_checked_at=?,updated_at=? WHERE id=? AND size_class IS NULL", c.size_band, c.size_source, at, at, companyId));
    // Perfil pela atividade (indício): processadora → possível consumidora final; atacado → trader (R14.2 permite só "possível").
    // Papel comercial (src/commercial-roles.js): os sinais da candidata passam para a empresa, nesta commodity; o EORI
    // ativo é indício genérico de importação (não diz a commodity nem a origem). Candidata sem papel lido (linha antiga):
    // o grupo da fonte, como antes.
    const sig = candidateSignals(c);
    const eoriSig = c.eori_status === "valid" ? [{ role: "importer", state: "indication", commodity: null, source: "EORI ativo (validação EOS da Comissão Europeia)", url: "https://ec.europa.eu/taxation_customs/dds2/eos/eori_validation.jsp", date: c.eori_checked_at?.slice(0, 10) ?? null, quote: `EORI ${c.eori} ativo: registrada na aduana para importar/exportar` }] : [];
    const roles = consolidateRoles([...sig.signals, ...eoriSig], p.commodity);
    if (c.roles_json || eoriSig.length) stmts.push(...roleStatements(env, actor.tenant_id, companyId, [...sig.signals, ...eoriSig], actor.id));
    const profile = await s(env, "SELECT id FROM buyer_profiles WHERE tenant_id=? AND company_id=? AND unit_key='' AND product_id=?", actor.tenant_id, companyId, p.id).first();
    if (!profile) {
      const cls = c.roles_json ? profileClassFor(roles) : c.role === "trader" ? "trader_distributor" : "possible_final_consumer";
      const band = co?.size_class ?? c.size_band ?? null;
      stmts.push(
        s(
          env,
          "INSERT INTO buyer_profiles(id,tenant_id,company_id,unit_key,product_id,profile_class,basis,icp_status,is_giant,updated_by) VALUES (?,?,?,'',?,?,?,?,0,?)",
          crypto.randomUUID(), actor.tenant_id, companyId, p.id, cls,
          `Atividade no cadastro/mapa: ${c.activity_label ?? c.activity_code} — ${SOURCE_LABEL[c.source]} (${c.record_url}).${c.roles_json ? ` Papel comercial: ${rolesSummary(roles)}.` : ""} Indício, não prova de compra (P1).`,
          icpStatus({ profileClass: cls, sizeBand: band }), actor.id,
        ),
      );
    }
    // Empresa já cadastrada por outra busca ou commodity: a mesma evidência (tipo + referência) não se repete.
    const hasEv = async (type, ref) => !!(await s(env, "SELECT 1 x FROM evidence WHERE tenant_id=? AND company_id=? AND evidence_type=? AND reference=?", actor.tenant_id, companyId, type, ref).first());
    const selfRef = c.import_statement ? `A própria empresa declara, no diretório ${SOURCE_LABEL[c.source]}: "${c.import_statement}". Sinal próprio de importação (origem e produto a confirmar).` : null;
    const eoriRef = c.eori_status === "valid" ? `EORI ${c.eori} ativo na União Europeia (validação EOS da Comissão Europeia): empresa registrada na aduana para importar/exportar. Não prova importação da commodity nem origem Brasil.` : null;
    if (c.import_statement && !(await hasEv("self_declaration", selfRef)))
      stmts.push(
        s(
          env,
          "INSERT INTO evidence(id,tenant_id,company_id,category,evidence_type,reference,source_url,fact_date,consulted_at,validation_status,validated_by,validated_at,metadata_json,created_by) VALUES (?,?,?,'commercial_signal','self_declaration',?,?,NULL,?,'pending',NULL,NULL,?,?)",
          crypto.randomUUID(), actor.tenant_id, companyId,
          `A própria empresa declara, no diretório ${SOURCE_LABEL[c.source]}: "${c.import_statement}". Sinal próprio de importação (origem e produto a confirmar).`,
          c.record_url, c.validated_at ?? at, JSON.stringify({ supports: ["imports"], mentionsBrazil: !!c.mentions_brazil }), actor.id,
        ),
      );
    if (c.eori_status === "valid" && !(await hasEv("customs_registration", eoriRef)))
      stmts.push(
        s(
          env,
          "INSERT INTO evidence(id,tenant_id,company_id,category,evidence_type,reference,source_url,fact_date,consulted_at,validation_status,validated_by,validated_at,metadata_json,created_by) VALUES (?,?,?,'commercial_signal','customs_registration',?,?,NULL,?,'valid',?,?,?,?)",
          crypto.randomUUID(), actor.tenant_id, companyId,
          `EORI ${c.eori} ativo na União Europeia (validação EOS da Comissão Europeia): empresa registrada na aduana para importar/exportar. Não prova importação da commodity nem origem Brasil.`,
          "https://ec.europa.eu/taxation_customs/dds2/eos/eori_validation.jsp", c.eori_checked_at, actor.id, at, JSON.stringify({ supports: ["imports"] }), actor.id,
        ),
      );
    stmts.push(auditStatement(env, actor, rid, "foreign_search.candidate_accepted", "foreign_search", x.id, { candidateId: c.id, companyId, source: c.source, eori: c.eori_status }));
    await commit(env, stmts);
    results.push({ id: cid, ok: true, companyId });
  }
  return { results, accepted: results.filter((r) => r.ok).length };
}

// POST /api/foreign-searches/:id/discovery/dismiss
export async function dismiss(request, env, actor, rid, id) {
  requireRole(actor, WRITE_ROLES);
  const { x } = await searchOf(env, actor, id, { open: true });
  const i = await bodyJson(request);
  if (!Array.isArray(i.ids) || !i.ids.length || i.ids.length > 200) fail(422, "invalid_ids", "Selecione de 1 a 200 candidatos.");
  const reason = str(i.reason, "motivo", 300);
  const at = now();
  const stmts = i.ids.map((cid) => s(env, "UPDATE discovery_candidates SET status='dismissed',dismiss_reason=?,decided_by=?,decided_at=? WHERE id=? AND search_id=? AND status='new'", reason, actor.id, at, String(cid), x.id));
  stmts.push(auditStatement(env, actor, rid, "foreign_search.candidates_dismissed", "foreign_search", x.id, { count: i.ids.length, reason }));
  await commit(env, stmts);
  return { dismissed: i.ids.length };
}

// GET /api/companies/:id/gleif — identidade jurídica no GLEIF (nome legal, registro, LEI). Não é evidência de compra.
export async function companyGleif(env, actor, companyId, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  const c = await company(env, actor, companyId);
  if (c.country_code === "BR") fail(422, "national_company", "Use o CNPJ para empresas brasileiras.");
  try {
    return { matches: await gleifLookup({ name: c.legal_name, iso2: c.country_code }, deps.fetch ?? fetch), note: "Só empresas com LEI aparecem; pequenas empresas costumam não ter. Ausência aqui não indica nada." };
  } catch (e) {
    if (e?.name !== "AdapterError") throw e;
    fail(503, "source_unavailable", e.message);
  }
}

// Validação assistida: links montados (abertos pela pessoa) para achar evidência própria de compra/importação.
export function validationLinks(card, commodityTerm, country) {
  const g = (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;
  const links = [];
  let domain = null;
  try {
    domain = card.website ? new URL(card.website).hostname.replace(/^www\./, "") : null;
  } catch {
    domain = null;
  }
  if (domain) links.push({ label: "Site da empresa: menções a Brasil e à commodity", url: g(`site:${domain} (Brasil OR Brazil OR Brasilien OR Brésil OR Brasile) ${commodityTerm}`) });
  links.push({ label: "Notícias e documentos: empresa + commodity + Brasil", url: g(`"${card.name}" ${commodityTerm} Brazil`) });
  if (country.iso2 === "US") links.push({ label: "ImportYeti (registros de embarque dos EUA, gratuito)", url: `https://www.importyeti.com/search?q=${encodeURIComponent(card.name)}` });
  links.push({ label: "LinkedIn: compras da empresa (sem login automatizado)", url: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${card.name} purchasing`)}` });
  return links;
}

// ---------- Deutscher Kaffeeverband: descoberta (1 busca por termo) e validação por empresa (1 perfil cada, com cache) ----------
async function cached(env, source, externalId, at) {
  const r = await s(env, "SELECT * FROM research_cache WHERE source=? AND external_id=? AND refresh_after>?", source, externalId, at).first();
  return r ? { ...JSON.parse(r.result_json), checkedAt: r.checked_at, url: r.url } : null;
}
const ROLE_LABEL = { processor: "torrefação/processadora", trader: "importador/trader", non_buyer: "não comprador", unclassified: "não classificado", empty: "a classificar (perfil sem texto)" };
// Perfil do diretório lido (ou reaproveitado do cache) → candidata nova OU já aceita. Papel comercial pelos sinais do
// texto (src/commercial-roles.js); o cache anterior a 2026-10-27 guardou o texto do perfil, e os sinais são recalculados
// dele sem nova consulta. Descarte automático continua só para candidata nova com prestador declarado.
const withSignals = (c, v) => (v && !v.signals && typeof v.profileText === "string" ? { ...v, ...classifyCoffeeProfile(c.name, v.profileText) } : v);
async function applyValidation(env, tenant, x, c, v0, at, commodity) {
  const v = withSignals(c, v0);
  const stmts = [legacyValidation(env, c, v, at)];
  if (v.signals) {
    const date = (v.checkedAt ?? at).slice(0, 10);
    const signals = v.signals.map((sg) => ({ ...sg, source: `${SOURCE_LABEL.de_coffee_assoc} — perfil da própria empresa`, url: c.record_url, date }));
    stmts.push(...(await applySignals(env, tenant, { ...c, company_id: c.company_id }, { commodity, productId: x.product_id, sourceKey: "directory", signals, at, by: SYSTEM_ID })));
  }
  return stmts;
}
function legacyValidation(env, c, v, at) {
  // Descarte automático só para prestador (critério claro); perfil vazio ou sem indicação fica para revisão humana.
  const dismiss = v.role === "non_buyer" && c.status === "new" ? 1 : 0;
  const note = `papel: ${ROLE_LABEL[v.role]}${v.importStatement ? "; declara importação" : ""}${v.mentionsBrazil ? "; menciona Brasil" : ""}`;
  return s(
    env,
    `UPDATE discovery_candidates SET role=?,import_statement=?,mentions_brazil=?,validated_at=?,validation_note=?,
       status=CASE WHEN ?=1 THEN 'dismissed' ELSE status END,
       dismiss_reason=CASE WHEN ?=1 THEN ? ELSE dismiss_reason END,
       decided_by=CASE WHEN ?=1 THEN ? ELSE decided_by END,
       decided_at=CASE WHEN ?=1 THEN ? ELSE decided_at END
     WHERE id=? AND status IN ('new','accepted')`,
    v.role === "trader" ? "trader" : "processor", v.importStatement ?? null, v.mentionsBrazil ? 1 : 0, v.checkedAt ?? at, note,
    dismiss, dismiss, `[automático] ${v.reason}`, dismiss, SYSTEM_ID, dismiss, at, c.id,
  );
}

async function discoverKaffeeverband(env, actor, rid, x, deps) {
  const f = deps.fetch ?? fetch;
  const at = deps.now?.() ?? now();
  const started = Date.now();
  const byId = new Map();
  let calls = 0;
  try {
    for (const term of ["Rohkaffee", "Rösterei"]) {
      calls++;
      for (const e of await kvSearch(term, f)) if (!byId.has(e.externalId)) byId.set(e.externalId, e);
    }
  } catch (e) {
    if (e?.name !== "AdapterError") throw e;
    // Falha registrada como fonte consultada sem resultado confiável (como nas demais fontes) — nunca "nenhuma empresa".
    await commit(env, [
      s(env, "INSERT INTO foreign_search_sources(id,search_id,source_label,source_kind,query_text,result_count,api_calls,cost_usd,minutes,duration_ms,note,recorded_by) VALUES (?,?,?,'public_directory',?,0,?,0,0,?,?,?)", crypto.randomUUID(), x.id, SOURCE_LABEL.de_coffee_assoc, "busca ?s=Rohkaffee e ?s=Rösterei", calls, Date.now() - started, `FALHA: ${e.message}`, actor.id),
      auditStatement(env, actor, rid, "foreign_search.discovery_failed", "foreign_search", x.id, { source: "de_coffee_assoc", kind: e.kind }),
    ]);
    fail(503, "source_unavailable", `${e.message} Nada foi descartado; tente de novo mais tarde.`);
  }
  const runId = crypto.randomUUID();
  const list = [...byId.values()];
  const stmts = [
    s(
      env,
      "INSERT INTO foreign_search_sources(id,search_id,source_label,source_kind,query_text,result_count,api_calls,cost_usd,minutes,duration_ms,note,recorded_by) VALUES (?,?,?,'public_directory',?,?,?,0,0,?,?,?)",
      runId, x.id, SOURCE_LABEL.de_coffee_assoc, "busca ?s=Rohkaffee e ?s=Rösterei (https://www.kaffeeverband.de/de/kaffeekontakte/)", list.length, calls, Date.now() - started,
      "diretório público de membros; fora da Alemanha descartado automaticamente; validação por perfil em lotes, com cache de 180 dias", actor.id,
    ),
  ];
  for (const e of list) {
    const foreign = !isGermanPlace(e.place);
    const city = e.place ? e.place.replace(/^\d{4,5}\s+/, "") : null;
    stmts.push(
      s(
        env,
        `INSERT OR IGNORE INTO discovery_candidates(id,search_id,run_id,source,external_id,role,name,city,website,activity_code,activity_label,record_url,status,dismiss_reason,decided_by,decided_at,roles_json)
         VALUES (?,?,?,'de_coffee_assoc',?,'processor',?,?,?,?,?,?,?,?,?,?,'{"signals":[],"read":{}}')`,
        crypto.randomUUID(), x.id, runId, e.externalId, e.name, city, e.website, "Kaffeeverband", "membro do Deutscher Kaffeeverband", e.profileUrl,
        foreign ? "dismissed" : "new", foreign ? `[automático] fora da Alemanha (${e.place ?? "sem endereço"})` : null, foreign ? SYSTEM_ID : null, foreign ? at : null,
      ),
    );
  }
  stmts.push(auditStatement(env, actor, rid, "foreign_search.discovered", "foreign_search", x.id, { source: "de_coffee_assoc", found: list.length }));
  for (let k = 0; k < stmts.length; k += 90) await commit(env, stmts.slice(k, k + 90));
  // Empresas já pesquisadas e dentro do prazo da fonte: validação reaproveitada sem nova consulta.
  const commodity = await commodityOf(env, actor.tenant_id, x);
  const pending = (await s(env, "SELECT * FROM discovery_candidates WHERE search_id=? AND source='de_coffee_assoc' AND status IN ('new','accepted') AND validated_at IS NULL", x.id).all()).results;
  const reuse = [];
  let reusedCount = 0;
  for (const c of pending) {
    const v = await cached(env, "de_coffee_assoc", c.external_id, at);
    if (v) { reusedCount++; reuse.push(...(await applyValidation(env, actor.tenant_id, x, c, v, at, commodity))); }
  }
  if (reuse.length) await commit(env, reuse);
  return { runId, source: "de_coffee_assoc", role: "processor", found: list.length, totalInSource: list.length, truncated: false, reusedFromCache: reusedCount, discovery: await getDiscovery(env, actor, x.id) };
}

// POST /api/foreign-searches/:id/discovery/validate — segunda etapa, só para as candidatas ainda relevantes.
export async function validateCandidates(request, env, actor, rid, id, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  const { x } = await searchOf(env, actor, id, { open: true });
  const i = await bodyJson(request);
  const limit = Math.min(Math.max(Number(i.limit) || 20, 1), 40);
  const f = deps.fetch ?? fetch;
  const pause = deps.pause ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const at = deps.now?.() ?? now();
  // Também as já aceitas sem perfil lido (aceite anterior à validação): o papel delas é corrigido sem novo aceite.
  const commodity = await commodityOf(env, actor.tenant_id, x);
  const todo = (await s(env, "SELECT * FROM discovery_candidates WHERE search_id=? AND source='de_coffee_assoc' AND status IN ('new','accepted') AND validated_at IS NULL ORDER BY status='accepted', name LIMIT ?", x.id, limit).all()).results;
  const started = Date.now();
  let calls = 0, reused = 0, failed = 0;
  const stmts = [];
  for (const c of todo) {
    let v = await cached(env, "de_coffee_assoc", c.external_id, at);
    if (v) reused++;
    else {
      if (calls) await pause(500);
      try {
        calls++;
        const text = await kvProfile(c.external_id, f);
        v = { ...classifyCoffeeProfile(c.name, text), checkedAt: at };
        stmts.push(
          s(
            env,
            "INSERT INTO research_cache(source,external_id,url,checked_at,refresh_after,result_json,discard_reason) VALUES ('de_coffee_assoc',?,?,?,?,?,?) ON CONFLICT(source,external_id) DO UPDATE SET url=excluded.url,checked_at=excluded.checked_at,refresh_after=excluded.refresh_after,result_json=excluded.result_json,discard_reason=excluded.discard_reason",
            c.external_id, c.record_url, at, addDays(at, REFRESH_DAYS.de_coffee_assoc),
            JSON.stringify({ role: v.role, importStatement: v.importStatement, mentionsBrazil: v.mentionsBrazil, reason: v.reason, profileText: text.slice(0, 1500) }), v.reason,
          ),
        );
      } catch (e) {
        if (e?.name !== "AdapterError") throw e;
        failed++;
        continue;
      }
    }
    stmts.push(...(await applyValidation(env, actor.tenant_id, x, c, v, at, commodity)));
  }
  const runId = crypto.randomUUID();
  stmts.unshift(
    s(
      env,
      "INSERT INTO foreign_search_sources(id,search_id,source_label,source_kind,query_text,result_count,api_calls,cost_usd,minutes,duration_ms,note,recorded_by) VALUES (?,?,?,'public_directory',?,?,?,0,0,?,?,?)",
      runId, x.id, `${SOURCE_LABEL.de_coffee_assoc} — validação de perfis`, `${todo.length} perfil(is)`, todo.length - failed, calls, Date.now() - started,
      `${reused} reaproveitado(s) do cache${failed ? `; ${failed} falha(s) de rede (tentar de novo)` : ""}`, actor.id,
    ),
  );
  stmts.push(auditStatement(env, actor, rid, "foreign_search.validated", "foreign_search", x.id, { checked: todo.length, calls, reused, failed }));
  for (let k = 0; k < stmts.length; k += 90) await commit(env, stmts.slice(k, k + 90));
  return { checked: todo.length, calls, reusedFromCache: reused, failed, discovery: await getDiscovery(env, actor, x.id) };
}

// POST /api/foreign-searches/:id/discovery/contacts — lê o aviso legal do site das candidatas ainda não aceitas (lote de até
// 25), reaproveitando o cache de 180 dias. Guarda o resultado como evidência cifrada; não aceita empresa, não cria contato.
export async function researchCandidateContacts(request, env, actor, rid, id, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  const { x, country } = await searchOf(env, actor, id, { open: true });
  if (!["DE", "AT", "CH", "LI"].includes(country.iso2)) fail(422, "impressum_not_applicable", "Aviso legal padronizado só existe em DE, AT, CH e LI.");
  const i = await bodyJson(request);
  const limit = Math.min(Math.max(Number(i.limit) || 25, 1), 25);
  return contactsBatch(env, actor, rid, x, limit, deps);
}
// Resultado do executor de leitura chegou: o lote da busca roda de novo e aplica o que já estiver pronto.
export async function contactsAfterSiteRead(env, actor, rid, searchId, deps = {}) {
  const x = await s(env, "SELECT * FROM foreign_searches WHERE tenant_id=? AND id=? AND status='open'", actor.tenant_id, searchId).first();
  if (!x) return false;
  await contactsBatch(env, actor, rid, x, 25, deps);
  return true;
}
async function contactsBatch(env, actor, rid, x, limit, deps) {
  const current = siteCapability(env, deps);
  const at = deps.now?.() ?? now();
  const rows = (await s(env, "SELECT id,name,website FROM discovery_candidates WHERE search_id=? AND status='new' AND website IS NOT NULL ORDER BY name", x.id).all()).results;
  // Sem transporte seguro nem executor: nada é lido nem gravado; pendência técnica (não "sem pessoas").
  if (!current) return { checked: 0, reusedFromCache: 0, requests: 0, withPeople: 0, remaining: new Set(rows.map((c) => siteOrigin(c.website)).filter(Boolean)).size, pending: NO_SITE_TRANSPORT };
  let checked = 0, reused = 0, requests = 0, withPeople = 0, waiting = 0, waitingNote = null;
  const stmts = [];
  const seen = new Set();
  for (const c of rows) {
    const origin = siteOrigin(c.website);
    if (!origin || seen.has(origin)) continue;
    seen.add(origin);
    if (await cachedImpressum(env, origin, at, current)) {
      reused++;
      continue;
    }
    if (checked >= limit) continue;
    const { result, stmt, pending: wait } = await impressumWithCache(env, c.website, at, deps, { tenant: actor.tenant_id, subject: { type: "search", id: x.id } });
    if (wait) {
      waiting++;
      waitingNote ??= wait.note;
      continue;
    }
    checked++;
    requests += result.requests ?? 0;
    if (result.people?.length) withPeople++;
    if (stmt) stmts.push(stmt);
  }
  const pending = [...new Set(rows.map((c) => siteOrigin(c.website)).filter(Boolean))].length - reused - checked;
  stmts.push(auditStatement(env, actor, rid, "discovery.contacts_researched", "foreign_search", x.id, { checked, reused, requests, withPeople, waiting }));
  await commit(env, stmts);
  return { checked, reusedFromCache: reused, requests, withPeople, remaining: Math.max(pending, 0), waiting, ...(waiting ? { pending: waitingNote } : {}) };
}

// ---------- Papel comercial pelo site da própria empresa (2026-10-27) ----------
// O diretório e o mapa dizem pouco sobre o papel (26 de 50 perfis do diretório alemão vieram sem texto em 23/10): o
// Compass lê a página inicial e até duas páginas internas do site publicado pela fonte, uma vez por site e commodity
// (cache de 90 dias; site sem resposta, 7 dias), e grava os sinais por frase (src/role-signals.js). Fonte gratuita, sem
// busca web e sem orçamento; o lote é pequeno e a reexecução reaproveita o que já foi lido.
const SITE_ROLE_DAYS = 90, SITE_ROLE_RETRY_DAYS = 7;
export async function readCandidateRoles(request, env, actor, rid, id, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  const { x } = await searchOf(env, actor, id, { open: true });
  const i = await bodyJson(request).catch(() => ({}));
  const limit = Math.min(Math.max(Number(i?.limit) || 10, 1), 25);
  return rolesBatch(env, actor, rid, x, limit, deps);
}
// Resultado do executor chegou: o lote de papel comercial da busca aplica o que já estiver pronto.
export async function readRolesAfterSiteRead(env, actor, rid, searchId, deps = {}) {
  const x = await s(env, "SELECT * FROM foreign_searches WHERE tenant_id=? AND id=? AND status='open'", actor.tenant_id, searchId).first();
  if (!x) return false;
  await rolesBatch(env, actor, rid, x, 25, deps);
  return true;
}
async function rolesBatch(env, actor, rid, x, limit, deps) {
  const at = deps.now?.() ?? now();
  const commodity = await commodityOf(env, actor.tenant_id, x);
  const capability = siteCapability(env, deps);
  const rows = (await s(env, "SELECT * FROM discovery_candidates WHERE search_id=? AND status IN ('new','accepted') AND website IS NOT NULL ORDER BY status='accepted', name", x.id).all()).results;
  const todo = rows.filter((r) => siteOrigin(r.website) && !candidateSignals(r).read.site);
  // Sem transporte seguro nem executor: nenhuma leitura, nenhum sinal, nenhuma candidata marcada como lida — pendência técnica.
  if (!capability) return { read: 0, fetchedSites: 0, pages: 0, reusedFromCache: 0, withRoles: 0, remaining: todo.length, pending: NO_SITE_TRANSPORT };
  const batch = todo.slice(0, limit);
  let fetchedSites = 0, pages = 0, reused = 0, withRoles = 0, waiting = 0, waitingNote = null;
  const stmts = [];
  for (const c of batch) {
    const origin = siteOrigin(c.website);
    const key = `${origin}|${commodity}`;
    let hit = await cached(env, "site_roles", key, at);
    // Cache sem capacidade de transporte compatível (leitura pelo fetch comum ou outro transporte): lido de novo.
    if (hit && !reusableCapability(hit.capability, capability)) hit = null;
    if (hit) reused++;
    else {
      // Mesma tarefa do executor (src/site-tasks.js): local (prévia) ou pelo computador de pesquisa.
      let read;
      try {
        read = await siteRead(env, deps, { tenant: actor.tenant_id, kind: "site_roles", args: { origin, commodity, names: [c.name, c.legal_name_hint].filter(Boolean) }, subject: { type: "search", id: x.id } });
      } catch {
        // Site fora da regra (http, IP, local): tentativa registrada sem leitura, como o leitor seguro faria.
        read = { result: { reach: false, signals: [], pages: [] }, capability };
      }
      if (read.pending) {
        // Aguardando: candidata NÃO é marcada como lida; a leitura é aplicada na chegada do resultado.
        waiting++;
        waitingNote ??= read.pending.note;
        continue;
      }
      fetchedSites++;
      pages += read.result.pages.length;
      const reach = read.result.reach;
      hit = { ...read.result, checkedAt: at, capability: read.capability };
      stmts.push(s(env, "INSERT INTO research_cache(source,external_id,url,checked_at,refresh_after,result_json,discard_reason) VALUES ('site_roles',?,?,?,?,?,?) ON CONFLICT(source,external_id) DO UPDATE SET url=excluded.url,checked_at=excluded.checked_at,refresh_after=excluded.refresh_after,result_json=excluded.result_json,discard_reason=excluded.discard_reason",
        key, `${origin}/`, at, addDays(at, reach ? SITE_ROLE_DAYS : SITE_ROLE_RETRY_DAYS), JSON.stringify(hit), reach ? null : "site sem resposta ou sem texto"));
    }
    const date = (hit.checkedAt ?? at).slice(0, 10);
    const signals = (hit.signals ?? []).map((sg) => ({ ...sg, source: `Site da própria empresa, lido pelo Compass em ${date}`, date }));
    if (consolidateRoles(signals, commodity).roles.length) withRoles++;
    stmts.push(...(await applySignals(env, actor.tenant_id, c, { commodity, productId: x.product_id, sourceKey: "site", signals, at, by: actor.id })));
  }
  if (batch.length) {
    stmts.unshift(s(env, "INSERT INTO foreign_search_sources(id,search_id,source_label,source_kind,query_text,result_count,api_calls,cost_usd,minutes,duration_ms,note,recorded_by) VALUES (?,?,?,'company_website',?,?,?,0,0,NULL,?,?)",
      crypto.randomUUID(), x.id, "Sites das próprias empresas — papel comercial", `${batch.length} site(s)`, withRoles, pages, `${reused} reaproveitado(s) do cache; ${fetchedSites} lido(s) agora; papel identificado em ${withRoles}`, actor.id));
    stmts.push(auditStatement(env, actor, rid, "discovery.roles_read", "foreign_search", x.id, { sites: batch.length, fetchedSites, pages, reused, withRoles }));
  }
  for (let k = 0; k < stmts.length; k += 90) await commit(env, stmts.slice(k, k + 90));
  return { read: batch.length - waiting, fetchedSites, pages, reusedFromCache: reused, withRoles, remaining: todo.length - batch.length, waiting, ...(waiting ? { pending: waitingNote } : {}) };
}
