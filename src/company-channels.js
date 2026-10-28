// Canais corporativos publicados (2026-10-27): leitura automática do site oficial da empresa pela regra única
// (src/channel-extraction.js), para os dois mercados e para empresas já cadastradas. Grava cada canal com empresa, tipo,
// finalidade publicada, fonte e data; nunca deduz endereço, envia, preenche formulário ou usa crédito de validação.
//   - Site oficial = o site registrado na empresa (endereço público de empresa; mapa, diretório, rede social não contam).
//     No nacional, o site que publica o mesmo CNPJ passa a ser o site da empresa quando ela ainda não tem site.
//   - Site compartilhado com outra empresa cadastrada (grupo, filiais): nada é atribuído sozinho — pendência para revisão.
//   - Canal registrado (contacts, contact_kind='company_channel') nunca é substituído: divergência fica visível.
//   - Reexecução não duplica canais nem consulta de novo enquanto a leitura vale (90 dias; falha, 7 dias).
//   - Reaproveitar o canal em outra pesquisa não prova que ele atende à commodity nova; publicado não é validado.
import { bodyJson, fail, requireRole, WRITE_ROLES } from "./http.js";
import { statement as s, commit, company, auditStatement, now } from "./store.js";
import { encryptPii, decryptPii, identifierHash } from "./crypto.js";
import { publicSiteUrl } from "./public-site-url.js";
import { classifyResult } from "./adapters/brave.js";
import { reusableCapability, NO_SITE_TRANSPORT } from "./site-verification.js";
import { siteRead, siteCapability, siteReadOutstanding } from "./site-reader.js";
import { readChannels, PURPOSES, KIND_LABEL, purposeBasis, channelStatus, RESEARCH_LABEL } from "./channel-extraction.js";
import { recordObjections, objectionsFor, dataUseBlocked } from "./objections.js";

const DAYS = { ok: 90, none_found: 90, no_site: 30, shared_site: 30, invalid_site: 30 };
const RETRY_DAYS = 7;
const addDays = (iso, d) => new Date(Date.parse(iso) + d * 86400000).toISOString();
const hostOf = (u) => { try { return new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, "").toLowerCase(); } catch { return null; } };
const sha = async (v) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)))].map((x) => x.toString(16).padStart(2, "0")).join("");
const valueHash = (env, tenant, kind, value) => (kind === "email" ? identifierHash(env, tenant, "email", value) : sha(`${tenant}:${kind}:${String(value).toLowerCase()}`));

// Site oficial utilizável: endereço público de empresa (não mapa, diretório, rede social ou notícia).
export function officialSite(website) {
  if (!website) return null;
  try {
    const u = publicSiteUrl(/^https?:\/\//i.test(website) ? website : `https://${website}`);
    return classifyResult({ host: u.hostname.replace(/^www\./, "").toLowerCase(), url: u.href }) === "company_site" ? `${u.origin}/` : null;
  } catch {
    return null;
  }
}

// Pesquisa de uma empresa. → { companyId, status, reused, added, updated, missing, requests }
export async function researchChannels(env, actor, rid, c, deps = {}) {
  const at = deps.now?.() ?? now();
  const tenant = actor.tenant_id;
  const site = officialSite(c.website);
  const prev = await s(env, "SELECT * FROM channel_research WHERE tenant_id=? AND company_id=?", tenant, c.id).first();
  // Transporte seguro local (prévia) ou executor autorizado (src/site-reader.js).
  let capability = siteCapability(env, deps);
  // Leitura anterior só é reaproveitada se as páginas lidas registram capacidade de transporte compatível (IP validado ou a
  // mesma do transporte atual). Sem página lida (sem site, inválido, compartilhado), nada depende do transporte.
  const trusted = (row) => JSON.parse(row.pages_json || "[]").every((pg) => reusableCapability(pg.transport, capability));
  if (prev && prev.refresh_after > at && (prev.origin ?? null) === (site ?? null) && trusted(prev)) return { companyId: c.id, status: prev.status, reused: true, added: 0, updated: 0, missing: 0, requests: 0 };
  if (dataUseBlocked(await objectionsFor(env, tenant, c.id)).company) return { companyId: c.id, status: "objection", reused: false, added: 0, updated: 0, missing: 0, requests: 0, note: "oposição declarada ao uso comercial dos dados: canais não lidos nem cadastrados" };
  let r;
  if (!site) r = { status: c.website ? "invalid_site" : "no_site", note: c.website ? "o site registrado não é um site de empresa utilizável (mapa, diretório, rede social ou endereço inválido)" : "empresa sem site oficial registrado", pages: [], channels: [], excluded: [], requests: 0 };
  else {
    const h = hostOf(site);
    const others = (await s(env, "SELECT id,website FROM companies WHERE tenant_id=? AND id<>? AND website IS NOT NULL", tenant, c.id).all()).results.filter((o) => hostOf(o.website) === h);
    r = others.length
      ? { status: "shared_site", note: `o mesmo site está registrado em ${others.length} outra(s) empresa(s) cadastrada(s): canal do grupo não é atribuído automaticamente a cada uma`, pages: [], channels: [], excluded: [], requests: 0 }
      : null;
    if (!r) {
      const read = await siteRead(env, deps, { tenant, kind: "channels", args: { site }, subject: { type: "company", id: c.id } });
      // Sem transporte, aguardando o executor ou leitura impedida: nada é gravado (nem situação nova, nem canal) —
      // pendência técnica, não "sem canal". Na chegada do resultado, esta função roda de novo (researchChannelsAfterSiteRead).
      if (read.pending) return { companyId: c.id, status: read.pending.status, pending: true, state: read.pending.state, reused: false, added: 0, updated: 0, missing: 0, requests: 0, note: read.pending.note };
      r = read.result;
      capability = read.capability;
    }
  }
  r.pages = (r.pages ?? []).map((pg) => ({ ...pg, transport: capability }));
  if (r.objections?.length || (r.pages ?? []).length)
    await recordObjections(env, actor, rid, c, r.objections ?? [], { okUrls: (r.pages ?? []).filter((p) => p.status === 200).map((p) => p.url), at });
  // Leitura interrompida pela oposição ao uso dos dados: só a cláusula foi registrada; nenhum canal, nenhuma situação nova.
  if (r.status === "objection") return { companyId: c.id, status: "objection", reused: false, added: 0, updated: 0, missing: 0, requests: r.requests ?? 0, note: r.note };
  if (r.objections?.length && dataUseBlocked(await objectionsFor(env, tenant, c.id)).company) {
    r.channels = [];
    r.note = "oposição declarada ao uso comercial dos dados encontrada nas páginas lidas: canais não cadastrados";
  }
  const stmts = [];
  let added = 0, updated = 0, missing = 0;
  if (["ok", "none_found"].includes(r.status) && !(r.objections?.length && dataUseBlocked(await objectionsFor(env, tenant, c.id)).company)) {
    const existing = (await s(env, "SELECT id,kind,value_hash,purpose,status FROM company_channels WHERE tenant_id=? AND company_id=?", tenant, c.id).all()).results;
    const byKey = new Map(existing.map((x) => [`${x.kind}|${x.value_hash}`, x]));
    const seen = new Set();
    for (const ch of r.channels) {
      const hash = await valueHash(env, tenant, ch.kind, ch.value);
      const k = `${ch.kind}|${hash}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const cur = byKey.get(k);
      if (cur) {
        if (cur.purpose !== ch.purpose || cur.status !== "published") updated++;
        stmts.push(s(env, "UPDATE company_channels SET purpose=?,purpose_basis=?,source_url=?,source_lang=?,status='published',checked_at=? WHERE id=?", ch.purpose, purposeBasis(ch), ch.url, ch.lang ?? null, at, cur.id));
      } else {
        added++;
        stmts.push(s(env, "INSERT INTO company_channels(id,tenant_id,company_id,unit_id,kind,value_encrypted,value_hash,purpose,purpose_basis,source_url,source_lang,status,first_seen_at,checked_at,recorded_by) VALUES (?,?,?,NULL,?,?,?,?,?,?,?,'published',?,?,?)",
          crypto.randomUUID(), tenant, c.id, ch.kind, await encryptPii(ch.value, env), hash, ch.purpose, purposeBasis(ch), ch.url, ch.lang ?? null, at, at, actor.id));
      }
    }
    // Leitura completa sem o canal antes publicado: fica no histórico como "não encontrado na última leitura".
    for (const x of existing.filter((x) => x.status === "published" && !seen.has(`${x.kind}|${x.value_hash}`))) {
      missing++;
      stmts.push(s(env, "UPDATE company_channels SET status='missing',checked_at=? WHERE id=?", at, x.id));
    }
  }
  // Falha de leitura não mexe nos canais já gravados.
  stmts.push(
    s(env, `INSERT INTO channel_research(tenant_id,company_id,origin,status,note,pages_json,excluded_json,requests,checked_at,refresh_after,researched_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(tenant_id,company_id) DO UPDATE SET origin=excluded.origin,status=excluded.status,note=excluded.note,pages_json=excluded.pages_json,excluded_json=excluded.excluded_json,requests=excluded.requests,checked_at=excluded.checked_at,refresh_after=excluded.refresh_after,researched_by=excluded.researched_by`,
      tenant, c.id, site, r.status, r.note ?? null, JSON.stringify(r.pages ?? []), JSON.stringify(r.excluded ?? []), r.requests ?? 0, at, addDays(at, DAYS[r.status] ?? RETRY_DAYS), actor.id),
    auditStatement(env, actor, rid, "company.channels_researched", "company", c.id, { status: r.status, added, updated, missing, requests: r.requests ?? 0, channel: actor.role === "system" ? "automation" : "user" }),
  );
  await commit(env, stmts);
  return { companyId: c.id, status: r.status, reused: false, added, updated, missing, requests: r.requests ?? 0 };
}

// POST /api/companies/:id/channels/research
export async function researchCompany(request, env, actor, rid, companyId, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  return researchChannels(env, actor, rid, await company(env, actor, companyId), deps);
}

// POST /api/channels/research-batch { searchId? | roundId? | companyIds?, sites?: [{ companyId, website }], limit }
// Lote pequeno das empresas da busca, da rodada ou da lista, sem leitura válida. `sites`: site que publica o mesmo
// CNPJ da empresa (nacional) — vira o site da empresa só se ela ainda não tem site.
export async function researchBatch(request, env, actor, rid, deps = {}) {
  requireRole(actor, WRITE_ROLES);
  const i = await bodyJson(request);
  const limit = Math.min(Math.max(Number(i.limit) || 10, 1), 25);
  const at = deps.now?.() ?? now();
  let ids = [];
  if (i.searchId) ids = (await s(env, "SELECT fc.company_id id FROM foreign_search_candidates fc JOIN foreign_searches x ON x.id=fc.search_id WHERE x.tenant_id=? AND fc.search_id=? AND fc.status='active' ORDER BY fc.priority='secondary', fc.added_at", actor.tenant_id, String(i.searchId)).all()).results.map((r) => r.id);
  if (Array.isArray(i.companyIds)) ids.push(...i.companyIds.map(String).slice(0, 500));
  const setSite = [];
  for (const x of Array.isArray(i.sites) ? i.sites.slice(0, 200) : []) {
    const site = officialSite(x?.website);
    if (!site || !x?.companyId) continue;
    ids.push(String(x.companyId));
    setSite.push([String(x.companyId), site, String(x.basis ?? "site que publica o mesmo identificador cadastral da empresa").slice(0, 200)]);
  }
  for (const [id, site, basis] of setSite) {
    const c = await s(env, "SELECT id,website FROM companies WHERE tenant_id=? AND id=?", actor.tenant_id, id).first();
    if (c && !c.website) await commit(env, [s(env, "UPDATE companies SET website=?,updated_at=? WHERE id=? AND website IS NULL", site, at, id), auditStatement(env, actor, rid, "company.website_set", "company", id, { website: site, basis })]);
  }
  ids = [...new Set(ids)];
  let waiting = 0;
  // Sem transporte seguro: nenhuma leitura possível; encerra na hora, como pendência técnica (sem rodadas repetidas).
  if (ids.length && !siteCapability(env, deps)) return { researched: 0, remaining: 0, pending: NO_SITE_TRANSPORT, pendingCompanies: ids.length, results: [], byStatus: {} };
  const todo = [];
  for (const id of ids) {
    const c = await s(env, "SELECT * FROM companies WHERE tenant_id=? AND id=?", actor.tenant_id, id).first();
    if (!c) continue;
    const prev = await s(env, "SELECT origin,refresh_after FROM channel_research WHERE tenant_id=? AND company_id=?", actor.tenant_id, id).first();
    if (prev && prev.refresh_after > at && (prev.origin ?? null) === (officialSite(c.website) ?? null)) continue;
    if (dataUseBlocked(await objectionsFor(env, actor.tenant_id, id)).company) continue;
    if (await siteReadOutstanding(env, actor.tenant_id, id, "channels", deps)) { waiting++; continue; }
    todo.push(c);
  }
  const results = [];
  for (const c of todo.slice(0, limit)) results.push(await researchChannels(env, actor, rid, c, deps));
  waiting += results.filter((r) => r.pending).length;
  const done = results.filter((r) => !r.pending);
  return { researched: done.length, remaining: Math.max(todo.length - limit, 0), waiting, results, byStatus: done.reduce((m, r) => ((m[r.status] = (m[r.status] ?? 0) + 1), m), {}) };
}

// Visão da empresa: canais publicados, canais registrados, divergências, pendência e situação. Sem dados de envio.
export async function channelsView(env, tenant, companyId) {
  const research = await s(env, "SELECT * FROM channel_research WHERE tenant_id=? AND company_id=?", tenant, companyId).first();
  const rows = (await s(env, "SELECT * FROM company_channels WHERE tenant_id=? AND company_id=? ORDER BY status, kind, purpose", tenant, companyId).all()).results;
  const contacts = (await s(env, "SELECT id,email_encrypted,email_hash,source_url,source_label,email_validation,contact_kind FROM contacts WHERE tenant_id=? AND company_id=?", tenant, companyId).all()).results;
  const registered = contacts.filter((x) => x.contact_kind === "company_channel");
  const regHashes = new Set(registered.map((x) => x.email_hash).filter(Boolean));
  const people = (await s(env, "SELECT COUNT(*) n FROM person_candidates WHERE tenant_id=? AND company_id=? AND status<>'dismissed'", tenant, companyId).first())?.n ?? 0;
  const channels = [];
  for (const r of rows)
    channels.push({
      id: r.id, kind: r.kind, kindLabel: KIND_LABEL[r.kind], value: await decryptPii(r.value_encrypted, env), purpose: r.purpose,
      purposeLabel: PURPOSES[r.purpose]?.pt, purposeLabels: { pt: PURPOSES[r.purpose]?.pt, en: PURPOSES[r.purpose]?.en, es: PURPOSES[r.purpose]?.es },
      commercial: !!PURPOSES[r.purpose]?.commercial, basis: r.purpose_basis, sourceUrl: r.source_url, checkedAt: r.checked_at, firstSeenAt: r.first_seen_at, status: r.status,
      statusLabel: r.status === "missing" ? "não encontrado na última leitura" : regHashes.has(r.value_hash) ? "publicado no site e já registrado na empresa" : "publicado no site (não validado para envio)",
      registered: r.kind === "email" && regHashes.has(r.value_hash), unit: r.unit_id ?? null,
    });
  const reg = [];
  for (const x of registered) reg.push({ contactId: x.id, email: await decryptPii(x.email_encrypted, env), sourceUrl: x.source_url, source: x.source_label, emailValidation: x.email_validation ?? "not_validated" });
  // Divergência: leitura completa do site sem o canal registrado (o registrado não é alterado).
  const found = new Set(rows.filter((r) => r.kind === "email" && r.status === "published").map((r) => r.value_hash));
  const divergences = research && ["ok", "none_found"].includes(research.status)
    ? registered.filter((x) => x.email_hash && !found.has(x.email_hash)).map((x) => ({ contactId: x.id, text: "canal registrado não aparece nas páginas lidas do site; o site publica outros canais — conferir antes de usar" }))
    : [];
  const excluded = JSON.parse(research?.excluded_json ?? "[]");
  const status = channelStatus({ research, channels: channels.filter((c) => c.status === "published"), registered: reg, people });
  return {
    status, research: research ? { status: research.status, label: RESEARCH_LABEL[research.status], note: research.note, site: research.origin, checkedAt: research.checked_at, refreshAfter: research.refresh_after, pages: JSON.parse(research.pages_json), requests: research.requests } : null,
    channels, registered: reg, divergences,
    // A tela só oferece a leitura quando ela é possível neste ambiente; senão mostra o motivo (pendência técnica).
    siteReading: siteCapability(env) ? { available: true } : { available: false, note: NO_SITE_TRANSPORT },
    excluded: { otherEntity: excluded.filter((e) => e.reason === "other_entity").length, personal: excluded.filter((e) => e.reason === "personal").length },
    pending: research && !["ok", "none_found"].includes(research.status) ? `${RESEARCH_LABEL[research.status]}${research.note ? `: ${research.note}` : ""}` : null,
    notice: "Canal publicado no site não está validado para envio e não identifica a pessoa decisora. Canal geral não é canal de compras. Canal da empresa não comprova que atende a esta commodity nem vale para outras unidades ou empresas do grupo.",
  };
}
export async function getChannels(env, actor, companyId) {
  const c = await company(env, actor, companyId);
  return { companyId: c.id, ...(await channelsView(env, actor.tenant_id, c.id)) };
}

// Resultado do executor de leitura chegou: a pesquisa de canais da empresa roda de novo e aplica o resultado, com a
// oposição e o descarte conferidos agora. Empresa removida ou descartada: nada é feito.
export async function researchChannelsAfterSiteRead(env, actor, rid, companyId, deps = {}) {
  const c = await s(env, "SELECT * FROM companies WHERE tenant_id=? AND id=?", actor.tenant_id, companyId).first();
  if (!c || c.pipeline_status === "inactive") return false;
  await researchChannels(env, actor, rid, c, deps);
  return true;
}
