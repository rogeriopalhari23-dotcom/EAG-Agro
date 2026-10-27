// Papel comercial gravado por empresa e commodity (tabela company_commercial_roles, migração 0051). Leitura consolidada
// pela regra única (src/commercial-roles.js) e atualização do perfil comprador SÓ quando ele foi criado por automação a
// partir de indício (diretório, mapa, registro ou papel): perfil confirmado, com evidência, exceção registrada ou
// decidido por pessoa nunca muda aqui.
import { statement as s } from "./store.js";
import { consolidateRoles, mergeSignals, profileClassFor, rolesSummary } from "./commercial-roles.js";
import { icpStatus } from "./profiles.js";

export const rowToSignal = (r) => ({ role: r.role, state: r.state, ...(r.negates ? { negates: true } : {}), commodity: r.commodity || null, source: r.source_label, url: r.source_url || null, date: r.fact_date, quote: r.quote });

// Sinais → INSERT/UPDATE (um por papel, sentido, commodity e endereço da fonte; o mais forte prevalece).
export function roleStatements(env, tenant, companyId, signals, by) {
  return mergeSignals(signals ?? []).map((sg) =>
    s(env, `INSERT INTO company_commercial_roles(tenant_id,company_id,commodity,role,negates,state,source_label,source_url,quote,fact_date,recorded_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(tenant_id,company_id,commodity,role,negates,source_url) DO UPDATE SET
        state=CASE WHEN excluded.state='declared' OR company_commercial_roles.state='indication' THEN excluded.state ELSE company_commercial_roles.state END,
        source_label=excluded.source_label,
        quote=CASE WHEN excluded.state='declared' OR company_commercial_roles.state='indication' THEN excluded.quote ELSE company_commercial_roles.quote END,
        fact_date=excluded.fact_date`,
      tenant, companyId, sg.commodity ?? "", sg.role, sg.negates ? 1 : 0, sg.state, sg.source ?? "fonte não identificada", sg.url ?? "", sg.quote ?? null, sg.date ?? null, by));
}

// → Map(companyId → consolidado para a commodity)
export async function rolesByCompany(env, tenant, companyIds, commodity) {
  const out = new Map();
  const ids = [...new Set(companyIds.filter(Boolean))];
  for (let k = 0; k < ids.length; k += 90) {
    const part = ids.slice(k, k + 90);
    const rows = (await env.DB.prepare(`SELECT * FROM company_commercial_roles WHERE tenant_id=? AND company_id IN (${part.map(() => "?").join(",")})`).bind(tenant, ...part).all()).results;
    const by = new Map();
    for (const r of rows) (by.get(r.company_id) ?? by.set(r.company_id, []).get(r.company_id)).push(rowToSignal(r));
    for (const id of part) out.set(id, consolidateRoles(by.get(id) ?? [], commodity));
  }
  return out;
}
export async function companyRoles(env, tenant, companyId, commodity) {
  return (await rolesByCompany(env, tenant, [companyId], commodity)).get(companyId);
}

// Perfil comprador criado por automação a partir de indício: acompanha o papel consolidado (ex.: membro do diretório que
// o perfil próprio mostra ser importador deixa de ser "possível consumidora final"). Prioridade e ICP continuam pela regra
// aprovada (icpStatus): trader segue classificação à parte; ninguém vira prioritário ou qualificado por isso.
const AUTOMATED_BASIS = ["Atividade no cadastro/mapa:", "Papel comercial:"];
export async function syncAutomatedProfile(env, tenant, { companyId, productId, roles, by, at }) {
  const p = await s(env, "SELECT * FROM buyer_profiles WHERE tenant_id=? AND company_id=? AND unit_key='' AND product_id=?", tenant, companyId, productId).first();
  if (!p || p.profile_class === "final_consumer_confirmed" || p.evidence_id || p.exception_by || !AUTOMATED_BASIS.some((b) => String(p.basis).startsWith(b))) return null;
  const cls = profileClassFor(roles);
  const basis = `Papel comercial: ${rolesSummary(roles)} — fontes: ${[...new Set(roles.roles.flatMap((r) => r.basis.map((b) => b.source)).filter(Boolean))].join("; ") || "nenhuma"}. Indício ou atividade declarada, não prova de compra nem de importação do Brasil (P1).`;
  if (cls === p.profile_class && basis === p.basis) return null;
  const co = await s(env, "SELECT size_class FROM companies WHERE id=?", companyId).first();
  return s(env, "UPDATE buyer_profiles SET profile_class=?,basis=?,icp_status=?,revision=revision+1,updated_by=?,updated_at=? WHERE id=? AND revision=?", cls, basis, icpStatus({ profileClass: cls, sizeBand: co?.size_class ?? null, isGiant: !!p.is_giant }), by, at, p.id, p.revision);
}
