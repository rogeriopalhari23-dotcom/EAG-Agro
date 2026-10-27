-- Papel comercial por empresa e commodity (2026-10-27): consumidor/processador, importador, trader/comercializadora e
-- distribuidor/atacadista, cada um com a fonte, o trecho e a data (src/commercial-roles.js). Uma linha por sinal: a
-- mesma empresa em várias fontes acumula fundamentos, e a consolidação conta o papel uma vez. commodity '' = sinal
-- genérico (sem a commodity na fonte), que só vale como indício. Sinal negativo (negates=1) marca conflito.
-- Não é perfil comprador nem prova de compra: buyer_profiles, condições, fichas e aprovações seguem como estão.
CREATE TABLE company_commercial_roles (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  company_id TEXT NOT NULL REFERENCES companies(id),
  commodity TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('consumer_processor','importer','trader','distributor','any')),
  negates INTEGER NOT NULL DEFAULT 0 CHECK (negates IN (0,1)),
  state TEXT NOT NULL CHECK (state IN ('declared','indication')),
  source_label TEXT NOT NULL,
  source_url TEXT NOT NULL DEFAULT '',
  quote TEXT,
  fact_date TEXT,
  recorded_by TEXT NOT NULL,
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (tenant_id, company_id, commodity, role, negates, source_url)
);
CREATE INDEX idx_company_roles_company ON company_commercial_roles(tenant_id, company_id);
-- Sinais da candidata (antes e depois do aceite), na mesma forma.
ALTER TABLE discovery_candidates ADD COLUMN roles_json TEXT;
