// Leitura de autoridade para apresentação e filtros. Não aprova fichas nem altera os scores.
// Identidade/cargo são evidências independentes (R15.1). A última verificação de autoridade por pessoa e produto
// prevalece, incluindo recusa e pendência. Verificação antiga sem demanda/produto não confirma um produto específico.
// `condition` recebe apenas SQL estático dos módulos internos; valores externos entram por parâmetros vinculados.
export function latestAuthoritySql(condition) {
  return `SELECT * FROM (
    SELECT v.contact_id,v.status,d.product_id,p.commodity,COALESCE(cp.role,ct.prospect_role) role,
      ROW_NUMBER() OVER (PARTITION BY v.contact_id,d.product_id ORDER BY v.verified_at DESC,v.rowid DESC) position
    FROM contact_verifications v
    JOIN contacts ct ON ct.id=v.contact_id AND ct.tenant_id=v.tenant_id
    LEFT JOIN demands d ON d.id=v.demand_id AND d.tenant_id=v.tenant_id AND d.company_id=ct.company_id
    LEFT JOIN products p ON p.id=d.product_id
    LEFT JOIN contact_products cp ON cp.tenant_id=ct.tenant_id AND cp.contact_id=ct.id AND cp.product_id=d.product_id
    WHERE v.verification_type='decision_authority' AND ct.contact_kind='person' AND (${condition})
  ) WHERE position=1 AND status='confirmed'`;
}
