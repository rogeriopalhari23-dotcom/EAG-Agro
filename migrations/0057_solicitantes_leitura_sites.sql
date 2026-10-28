-- Quem pediu cada leitura de site (2026-10-28, src/site-reader.js). Uma leitura (site_read_jobs) pode servir a vários
-- solicitantes: duas prospecções que dependem do mesmo site, ou a mesma empresa pesquisada para outra commodity. Cada
-- solicitante tem a própria situação: aguardando, aplicado, falha na aplicação (com tentativas limitadas), vencido ou
-- cancelado. "Recebido" (resultado guardado) não é "aplicado" (a operação de origem rodou com ele).
-- Sem conteúdo: só identificadores, situação e contagem de tentativas.
CREATE TABLE site_read_requests (
  read_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  subject_type TEXT NOT NULL CHECK (subject_type IN ('company','search','round')),
  subject_id TEXT NOT NULL,
  requester TEXT NOT NULL DEFAULT '', -- prospecção que pediu ('' quando o pedido veio do painel)
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','applied','failed','expired','cancelled')),
  apply_attempts INTEGER NOT NULL DEFAULT 0,
  next_apply_at TEXT,
  note TEXT,
  requested_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (read_id, subject_type, subject_id, requester)
);
CREATE INDEX idx_site_read_requests_requester ON site_read_requests(tenant_id, requester);
CREATE INDEX idx_site_read_requests_subject ON site_read_requests(tenant_id, subject_type, subject_id, status);
CREATE INDEX idx_site_read_requests_retry ON site_read_requests(tenant_id, status, next_apply_at);
