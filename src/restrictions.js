// Restrições comuns a todo contato, automático ou manual (P2-T13; R22, R21, R1.2, R25.3, R10.4; errata itens 4 e 6).
// Devolve a lista de motivos que impedem o toque; vazia = liberado por estas regras.
import { statement as s } from "./store.js";
import { complianceStatus } from "./scores.js";
import { objectionsFor, restrictionReasons } from "./objections.js";

export async function restrictionsFor(env, tenant, { companyId, campaignId, commodity, emailHash, phoneHash, contactId = null }) {
  const reasons = [];
  // Lote de restrições e triagem de sanções são independentes: correm em paralelo (latência do D1 em produção).
  const compliance = companyId ? complianceStatus(env, tenant, companyId) : Promise.resolve(null);
  compliance.catch(() => {}); // o erro chega a quem aguarda abaixo; evita rejeição sem tratamento enquanto o lote roda
  const [pauses, campaign, openclaw, sup, phoneSup] = await env.DB.batch([
    s(
      env,
      `SELECT scope,scope_ref,reason FROM pauses WHERE tenant_id=? AND resumed_at IS NULL AND (
         scope='operation' OR (scope='campaign' AND scope_ref=?) OR (scope='company' AND scope_ref=?) OR (scope='commodity' AND scope_ref=?))`,
      tenant, campaignId ?? "", companyId ?? "", commodity ?? "",
    ),
    s(env, "SELECT c.status,p.active,p.identity_status FROM campaigns c JOIN products p ON p.id=c.product_id WHERE c.tenant_id=? AND c.id=?", tenant, campaignId ?? ""),
    s(env, "SELECT retired_in_openclaw FROM openclaw_transfers WHERE tenant_id=? AND company_id=?", tenant, companyId ?? ""),
    s(env, "SELECT 1 x FROM suppression_entries WHERE tenant_id=? AND identifier_hash=? AND channel='email'", tenant, emailHash ?? ""),
    // Ligação: supressão do número que será usado (mesmo HMAC da lista; alcance do canal inteiro, R21.2).
    s(env, "SELECT 1 x FROM suppression_entries WHERE tenant_id=? AND identifier_hash=? AND channel='phone'", tenant, phoneHash ?? ""),
  ]);
  for (const p of pauses.results) reasons.push(`paused_${p.scope}`);
  const c = campaign.results[0];
  if (campaignId && (!c || c.status !== "active")) reasons.push("campaign_not_active");
  if (c && (!c.active || c.identity_status !== "confirmed")) reasons.push("product_identity_pending");
  if (openclaw.results[0] && !openclaw.results[0].retired_in_openclaw) reasons.push("openclaw_active");
  if (emailHash && sup.results.length) reasons.push("suppressed");
  if (phoneHash && phoneSup.results.length) reasons.push("suppressed_phone");
  // Oposição declarada pela empresa (2026-10-27): empresa inteira, pessoas citadas, pessoa ou canal, conforme o alcance.
  if (companyId) {
    const rows = await objectionsFor(env, tenant, companyId);
    if (rows.length) {
      const ct = contactId ? await s(env, "SELECT k.contact_kind,(SELECT name_hash FROM person_candidates pc WHERE pc.contact_id=k.id LIMIT 1) name_hash FROM contacts k WHERE k.tenant_id=? AND k.id=?", tenant, contactId).first() : null;
      reasons.push(...restrictionReasons(rows, contactId || emailHash || phoneHash ? { kind: ct?.contact_kind ?? "person", personNameHash: ct?.name_hash ?? null, emailHash, phoneHash } : null));
    }
  }
  if (companyId) {
    const comp = await compliance;
    if (comp.status !== "clear") reasons.push(comp.status === "unavailable" ? "compliance_unavailable" : `compliance_${comp.status}`);
  }
  return [...new Set(reasons)];
}
