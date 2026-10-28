-- Leitura de sites corporativos pelo executor local autorizado (2026-10-28, src/site-reader.js). O Worker não lê sites
-- (não há garantia equivalente de destino no fetch); pede a leitura, o executor no computador da ponte a faz com o
-- transporte que valida e fixa o IP, e devolve só o resultado estruturado do leitor (nunca a página).
-- Um trabalho por (tenant, chave estável = tipo + origem + parâmetros): pedir de novo reaproveita; reserva com lease e
-- token (resultado idempotente por lease); resultado cifrado (PII_ENCRYPTION_KEY) com prazo; exclusão e descarte apagam.
CREATE TABLE site_read_jobs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  kind TEXT NOT NULL CHECK (kind IN ('company_site','site_roles','channels','people_site','impressum')),
  job_key TEXT NOT NULL,
  origin TEXT NOT NULL,
  params_json TEXT NOT NULL DEFAULT '{}',
  subject_type TEXT NOT NULL CHECK (subject_type IN ('company','search','round')),
  subject_id TEXT NOT NULL,
  company_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending','leased','done','refused')),
  lease_token INTEGER NOT NULL DEFAULT 0,
  lease_until TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  result_enc TEXT,
  result_capability TEXT,
  result_note TEXT,
  result_expires_at TEXT,
  requested_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, job_key)
);
CREATE INDEX idx_site_read_jobs_queue ON site_read_jobs(tenant_id, status, requested_at);
CREATE INDEX idx_site_read_jobs_company ON site_read_jobs(tenant_id, company_id);
CREATE INDEX idx_site_read_jobs_origin ON site_read_jobs(tenant_id, origin);

-- Última conexão do executor (só data e versão): mostra "aguardando o computador de pesquisa" quando ele não aparece.
CREATE TABLE site_reader_state (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),
  last_claim_at TEXT,
  version TEXT
);
