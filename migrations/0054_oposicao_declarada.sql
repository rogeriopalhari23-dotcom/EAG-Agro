-- Oposição declarada pela empresa ao uso comercial dos dados ou ao contato comercial (2026-10-27), reconhecida
-- automaticamente na leitura do site oficial e do aviso legal (src/contact-objection.js, src/objections.js).
-- Uma linha por frase da fonte: alcance (empresa, pessoas citadas, pessoa, canal), atividades restringidas, condições
-- citadas, trecho original (cifrado: pode citar pessoas), resumo em português, interpretação operacional, URL e datas.
-- status: identified (oposição identificada) | review (cláusula que exige revisão). Ambos bloqueiam as ações abrangidas.
-- Nada sai daqui sozinho: leitura posterior sem a frase só marca missing_since para revisão; falha não mexe.
CREATE TABLE contact_objections (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  company_id TEXT NOT NULL REFERENCES companies(id),
  sentence_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('identified','review')),
  subjects_json TEXT NOT NULL,
  person_name_encrypted TEXT,
  person_name_hash TEXT,
  activities_json TEXT NOT NULL,
  channels_json TEXT NOT NULL,
  identifier_hashes_json TEXT NOT NULL DEFAULT '[]',
  conditions_json TEXT NOT NULL DEFAULT '[]',
  quote_encrypted TEXT NOT NULL,
  quote_lang TEXT,
  summary_pt TEXT NOT NULL,
  interpretation TEXT NOT NULL,
  reason TEXT NOT NULL,
  source_url TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  missing_since TEXT,
  missing_note TEXT,
  detected_by TEXT NOT NULL DEFAULT 'automation',
  recorded_by TEXT NOT NULL,
  UNIQUE (tenant_id, company_id, sentence_hash)
);
CREATE INDEX idx_contact_objections_company ON contact_objections(tenant_id, company_id);
