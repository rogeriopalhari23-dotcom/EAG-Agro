// Oposição declarada (2026-10-27): gravação, leitura e aplicação no servidor. O reconhecimento é de
// src/contact-objection.js; aqui:
//   - grava uma linha por frase (sem duplicar na reexecução), com alcance, condições, trecho e datas;
//   - site compartilhado com outra empresa cadastrada → revisão (a frase pode ser de outra entidade do grupo); nada é
//     estendido a outras empresas do mesmo domínio;
//   - leitura completa da mesma página sem a frase → missing_since (revisão), sem desbloquear; falha não mexe;
//   - restrictionReasons: motivos para restrictionsFor (envio e tarefas), ficha e cadastro;
//   - dataUseBlocked: interrompe pesquisa e cadastro de pessoas/canais quando a oposição alcança o uso dos dados.
// Consentimento ou relação comercial nunca são presumidos; liberação não existe nesta etapa.
import { statement as s, commit, auditStatement } from "./store.js";
import { encryptPii, decryptPii, identifierHash, personNameHash } from "./crypto.js";
import { operationalEffect } from "./contact-objection.js";

const sha = async (v) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)))].map((x) => x.toString(16).padStart(2, "0")).join("");
const hostOf = (u) => { try { return new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, "").toLowerCase(); } catch { return null; } };
const J = (x, d = []) => { try { return JSON.parse(x ?? "null") ?? d; } catch { return d; } };

// found: [{ ...detectObjections }]; read: { okUrls: [url lidas com sucesso] }; legalNotice: { email, phone } publicados
// no aviso legal (para o alcance "dados de contato do aviso legal"); nameHashOf(name) → hash da pessoa nesta empresa.
export async function recordObjections(env, actor, rid, company, found, { okUrls = [], legalNotice = null, at, nameHashOf = null }) {
  const tenant = actor.tenant_id;
  const stmts = [];
  const shared = company.website ? (await s(env, "SELECT id,website FROM companies WHERE tenant_id=? AND id<>? AND website IS NOT NULL", tenant, company.id).all()).results.filter((o) => hostOf(o.website) === hostOf(company.website)).length : 0;
  const ids = [];
  if (legalNotice?.email) { try { ids.push(await identifierHash(env, tenant, "email", legalNotice.email)); } catch { /* e-mail fora do formato */ } }
  if (legalNotice?.phone) { try { ids.push(await identifierHash(env, tenant, "phone", legalNotice.phone)); } catch { /* telefone sem código do país */ } }
  const seen = new Set();
  let added = 0;
  for (const o of found) {
    const hash = await sha(`${hostOf(o.url) ?? ""}|${o.quote.replace(/\s+/g, " ").trim().toLowerCase()}`);
    if (seen.has(hash)) continue;
    seen.add(hash);
    const status = shared ? "review" : o.status;
    const reason = shared ? `${o.reason}; site compartilhado com ${shared} outra(s) empresa(s) cadastrada(s): a frase pode ser de outra entidade do grupo — revisar antes de aplicar a esta empresa` : o.reason;
    const identifierHashes = o.channels.includes("legal_notice_contacts") ? ids : [];
    const interpretation = `${operationalEffect(o).join("; ")}.${identifierHashes.length || !o.channels.includes("legal_notice_contacts") ? "" : " Os dados de contato do aviso legal não foram lidos: o canal exato fica a conferir."} Interpretação operacional automatizada, não parecer jurídico.`;
    const cur = await s(env, "SELECT id FROM contact_objections WHERE tenant_id=? AND company_id=? AND sentence_hash=?", tenant, company.id, hash).first();
    if (cur) stmts.push(s(env, "UPDATE contact_objections SET last_seen_at=?,missing_since=NULL,missing_note=NULL,identifier_hashes_json=CASE WHEN ?<>'[]' THEN ? ELSE identifier_hashes_json END WHERE id=?", at, JSON.stringify(identifierHashes), JSON.stringify(identifierHashes), cur.id));
    else {
      added++;
      stmts.push(s(env, `INSERT INTO contact_objections(id,tenant_id,company_id,sentence_hash,status,subjects_json,person_name_encrypted,person_name_hash,activities_json,channels_json,identifier_hashes_json,conditions_json,quote_encrypted,quote_lang,summary_pt,interpretation,reason,source_url,first_seen_at,last_seen_at,detected_by,recorded_by)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'automation',?)`,
        crypto.randomUUID(), tenant, company.id, hash, status, JSON.stringify(o.subjects), o.person ? await encryptPii(o.person, env) : null, o.person ? await (nameHashOf ?? ((n) => personNameHash(env, tenant, company.id, n)))(o.person) : null,
        JSON.stringify(o.activities), JSON.stringify(o.channels), JSON.stringify(identifierHashes), JSON.stringify(o.conditions), await encryptPii(o.quote, env), o.lang ?? null, o.summary, interpretation, reason, o.url ?? "", at, at, actor.id));
    }
  }
  // Página lida de novo, sem a frase: a restrição continua; a mudança fica registrada para revisão.
  if (okUrls.length) {
    const prev = (await s(env, "SELECT id,sentence_hash,source_url FROM contact_objections WHERE tenant_id=? AND company_id=? AND missing_since IS NULL", tenant, company.id).all()).results;
    for (const p of prev.filter((x) => okUrls.includes(x.source_url) && !seen.has(x.sentence_hash)))
      stmts.push(s(env, "UPDATE contact_objections SET missing_since=?,missing_note=? WHERE id=?", at, `cláusula não encontrada na leitura de ${at.slice(0, 10)} da mesma página: restrição mantida até revisão (a página pode ter mudado ou a leitura ter sido parcial)`, p.id));
  }
  if (stmts.length) {
    stmts.push(auditStatement(env, actor, rid, "company.objection_detected", "company", company.id, { found: found.length, added, shared: !!shared, channel: "automation" }));
    await commit(env, stmts);
  }
  return { found: found.length, added };
}

export async function objectionsFor(env, tenant, companyId) {
  if (!companyId) return [];
  return (await s(env, "SELECT * FROM contact_objections WHERE tenant_id=? AND company_id=?", tenant, companyId).all()).results.map((r) => ({ ...r, subjects: J(r.subjects_json), activities: J(r.activities_json), channels: J(r.channels_json), identifierHashes: J(r.identifier_hashes_json), conditions: J(r.conditions_json) }));
}
const prefix = (o) => (o.status === "review" ? "objection_review" : "objection");

// Motivos que impedem um contato (empresa inteira, pessoas citadas, pessoa, canal). Sem contato: só os da empresa.
// contact: { kind: 'person'|'company_channel', personNameHash?, emailHash?, phoneHash? }
export function restrictionReasons(rows, contact = null) {
  const out = [];
  for (const o of rows) {
    if (!o.activities.includes("contact") && !o.activities.includes("data_use")) continue;
    if (o.subjects.includes("company") && o.channels.includes("all")) out.push(`${prefix(o)}_company`);
    if (!contact) continue;
    if (o.subjects.includes("persons_on_site") && contact.kind === "person") out.push(`${prefix(o)}_persons`);
    if (o.subjects.includes("person") && o.person_name_hash && contact.personNameHash === o.person_name_hash) out.push(`${prefix(o)}_person`);
    const chan = o.channels.filter((c) => c !== "all");
    if (chan.length && o.subjects.includes("company")) {
      const hit = (contact.emailHash && o.identifierHashes.includes(contact.emailHash)) || (contact.phoneHash && o.identifierHashes.includes(contact.phoneHash));
      const kindHit = (chan.includes("email") && contact.emailHash) || (chan.includes("phone") && contact.phoneHash);
      if (hit || kindHit) out.push(`${prefix(o)}_channel`);
    }
  }
  return [...new Set(out)];
}
// Uso dos dados para prospecção: { persons, company } bloqueados.
export function dataUseBlocked(rows) {
  const du = rows.filter((o) => o.activities.includes("data_use"));
  return { persons: du.some((o) => o.subjects.includes("persons_on_site") || o.subjects.includes("company")), company: du.some((o) => o.subjects.includes("company")), review: du.some((o) => o.status === "review") };
}
export const REASON_LABEL = {
  objection_company: "oposição declarada pela empresa ao contato comercial",
  objection_persons: "oposição declarada pelas pessoas citadas no site",
  objection_person: "oposição declarada por esta pessoa",
  objection_channel: "oposição declarada ao uso deste canal (dados do aviso legal)",
  objection_review_company: "cláusula de oposição em revisão (empresa)",
  objection_review_persons: "cláusula de oposição em revisão (pessoas citadas)",
  objection_review_person: "cláusula de oposição em revisão (pessoa)",
  objection_review_channel: "cláusula de oposição em revisão (canal)",
};
export const NEXT_ACTION = "Próxima ação permitida: manter o cadastro, a atividade e a evidência de mercado. Contato, ficha e uso dos dados abrangidos ficam bloqueados; liberação só com evidência de consentimento prévio ou relação comercial existente, registrada pelas permissões previstas (não há liberação nesta etapa).";
export const NEXT_ACTION_REVIEW = "Próxima ação permitida: revisar a cláusula (trecho e alcance nos detalhes). Até a revisão, as ações abrangidas ficam bloqueadas.";

// Visão para a tela e a API (sem dado de envio).
export async function objectionsView(env, tenant, companyId) {
  const rows = await objectionsFor(env, tenant, companyId);
  const items = [];
  for (const o of rows)
    items.push({
      id: o.id, status: o.status, statusLabel: o.status === "identified" ? "oposição identificada" : "cláusula que exige revisão",
      summary: o.summary_pt, interpretation: o.interpretation, reason: o.reason, conditions: o.conditions, subjects: o.subjects, activities: o.activities, channels: o.channels,
      person: o.person_name_encrypted ? await decryptPii(o.person_name_encrypted, env) : null,
      quote: await decryptPii(o.quote_encrypted, env), quoteLang: o.quote_lang, sourceUrl: o.source_url, firstSeenAt: o.first_seen_at, lastSeenAt: o.last_seen_at,
      missingSince: o.missing_since, missingNote: o.missing_note, detectedBy: o.detected_by === "automation" ? "identificada automaticamente pelo Compass" : o.detected_by,
    });
  const active = items.length > 0;
  const identified = items.some((x) => x.status === "identified");
  const blocks = [...new Set(rows.flatMap((o) => operationalEffect(o)))];
  return {
    active, identified, review: items.some((x) => x.status === "review"), items, blocks,
    label: !active ? null : identified ? "oposição declarada ao contato ou ao uso comercial dos dados" : "cláusula de oposição em revisão",
    nextAction: !active ? null : identified ? NEXT_ACTION : NEXT_ACTION_REVIEW,
    notice: active ? "Interpretação operacional automatizada da cláusula publicada pela empresa, não parecer jurídico. Não altera atividade, papel comercial, evidência de mercado nem a seleção de países." : null,
  };
}
export async function standingObjectionText(env, tenant, companyId) {
  const v = await objectionsView(env, tenant, companyId);
  return v.active ? [`${v.label} (vale para qualquer commodity e pesquisa): ${v.blocks.join("; ")}`] : [];
}
