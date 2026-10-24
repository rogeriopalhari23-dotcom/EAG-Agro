-- Lista oficial de identificadores (2026-10-24): referência pública que liga o número do registro de um estabelecimento
-- ao identificador cadastral completo (ex.: lista do MAPA de estabelecimentos de alimentação animal, com CNPJ; o arquivo
-- aberto do SIPEAGRO só traz a máscara). Dado de referência, igual para todos os inquilinos: cada carga é uma versão com
-- fonte, data da lista, endereço e impressão digital do arquivo; a versão mais recente da fonte é a vigente.
CREATE TABLE official_id_lists (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  list_date TEXT NOT NULL,
  source_url TEXT,
  file_sha256 TEXT,
  entries INTEGER NOT NULL DEFAULT 0,
  loaded_by TEXT NOT NULL,
  loaded_at TEXT NOT NULL
);
CREATE INDEX idx_official_id_lists_source ON official_id_lists(source, list_date);
CREATE TABLE official_id_entries (
  list_id TEXT NOT NULL REFERENCES official_id_lists(id),
  registry TEXT NOT NULL,
  registration_id TEXT NOT NULL,
  legal_name TEXT,
  status TEXT,
  PRIMARY KEY (list_id, registry, registration_id)
);
CREATE INDEX idx_official_id_entries_registry ON official_id_entries(registry, list_id);
