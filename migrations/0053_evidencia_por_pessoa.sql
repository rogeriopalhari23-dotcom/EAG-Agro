-- Evidência por pessoa, separada por dimensão (2026-10-27): identidade e correspondência com a empresa, vínculo
-- profissional, cargo e função de compras, relação com a commodity e contato profissional publicado. Cada linha tem
-- resumo em português (fonte em outro idioma é marcada como tradução), fonte, data e estado de confirmação.
-- Histórico preservado: leitura nova com conteúdo diferente cria outra linha; nada é apagado nem reescrito.
-- commodity '' = dimensão que não depende da commodity. Nenhuma linha libera contato ou altera bloqueios.
CREATE TABLE person_evidence (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  company_id TEXT NOT NULL REFERENCES companies(id),
  person_id TEXT NOT NULL REFERENCES person_candidates(id),
  dimension TEXT NOT NULL CHECK (dimension IN ('identity','employment','role','commodity','contact')),
  state TEXT NOT NULL CHECK (state IN ('confirmed_source','indication','not_confirmed','ended_indication','conflict')),
  summary TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  commodity TEXT NOT NULL DEFAULT '',
  source_kind TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source_lang TEXT,
  translated INTEGER NOT NULL DEFAULT 0 CHECK (translated IN (0,1)),
  fact_date TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (person_id, dimension, commodity, source_url, summary)
);
CREATE INDEX idx_person_evidence_person ON person_evidence(tenant_id, company_id, person_id, dimension);
