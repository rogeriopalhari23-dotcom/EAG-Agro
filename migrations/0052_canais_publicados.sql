-- Canais corporativos publicados no site oficial (2026-10-27): e-mail, telefone, página e formulário de contato, com a
-- finalidade publicada (geral, compras, comercial; imprensa, recrutamento, privacidade, suporte, financeiro e técnico
-- marcados como não comerciais), a fonte e a data da verificação (src/channel-extraction.js, src/company-channels.js).
-- Separado dos canais registrados (contacts com contact_kind='company_channel'), que não são substituídos: "publicado
-- no site" não é "validado para envio". unit_id nulo = canal da empresa, unidade não indicada pela fonte.
CREATE TABLE company_channels (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  company_id TEXT NOT NULL REFERENCES companies(id),
  unit_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('email','phone','contact_page','contact_form')),
  value_encrypted TEXT NOT NULL,
  value_hash TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('general','purchasing','sales','unknown','press','recruiting','privacy','support','finance','technical')),
  purpose_basis TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source_lang TEXT,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','missing')),
  first_seen_at TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  UNIQUE (tenant_id, company_id, kind, value_hash)
);
CREATE INDEX idx_company_channels_company ON company_channels(tenant_id, company_id);
-- Última leitura de canais por empresa: situação (inclusive falha concreta), páginas lidas, exclusões e prazo.
CREATE TABLE channel_research (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  company_id TEXT NOT NULL REFERENCES companies(id),
  origin TEXT,
  status TEXT NOT NULL CHECK (status IN ('ok','none_found','unavailable','blocked','blocked_by_robots','js_required','redirect_other_domain','invalid_site','shared_site','no_site')),
  note TEXT,
  pages_json TEXT NOT NULL DEFAULT '[]',
  excluded_json TEXT NOT NULL DEFAULT '[]',
  requests INTEGER NOT NULL DEFAULT 0,
  checked_at TEXT NOT NULL,
  refresh_after TEXT NOT NULL,
  researched_by TEXT NOT NULL,
  PRIMARY KEY (tenant_id, company_id)
);
