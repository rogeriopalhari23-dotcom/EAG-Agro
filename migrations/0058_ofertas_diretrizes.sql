-- Ofertas comerciais versionadas e avaliações de empresas por oferta (diretrizes da franquia, 2026-11-17;
-- src/offers.js, src/offer-fit.js, src/franchise-guidelines.js).
-- Oferta: condições informadas e validadas pela EAG (ficha de diretrizes comerciais). Cada versão é uma linha imutável;
-- mudar a oferta cria nova versão e nunca reescreve o fundamento de avaliações anteriores. A validação registra o nome
-- do responsável informado por quem cadastrou: a automação não atribui aprovação a ninguém.
-- Avaliação: fotografia da empresa para uma versão de oferta (ou só para a diretriz, em inteligência de mercado), com
-- fatos, filtros, pontuação, prioridade, estágio e acesso. Também imutável: reavaliar cria nova linha.
-- Sem dados pessoais: funções de decisão referenciam contact_id, nunca nome, e-mail ou telefone.
CREATE TABLE commercial_offers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  code TEXT NOT NULL CHECK (length(code) BETWEEN 3 AND 60),        -- ex.: EAG-MILHO-001
  version INTEGER NOT NULL CHECK (version >= 1),
  product_id TEXT REFERENCES products(id),
  guideline_key TEXT,                                               -- diretriz da franquia (src/franchise-guidelines.js)
  market TEXT CHECK (market IN ('domestic','export')),
  terms_json TEXT NOT NULL,                                         -- condições normalizadas; desconhecido fica ausente
  valid_until TEXT,                                                 -- vigência das condições (AAAA-MM-DD)
  validated_by_name TEXT,                                           -- responsável interno informado (não é usuário do sistema)
  validated_at TEXT,
  content_hash TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, code, version)
);
CREATE INDEX idx_commercial_offers_product ON commercial_offers(tenant_id, product_id, market);
CREATE TRIGGER commercial_offers_no_update BEFORE UPDATE ON commercial_offers BEGIN SELECT RAISE(ABORT, 'commercial_offers: versão imutável; cadastre nova versão'); END;

CREATE TABLE offer_assessments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  offer_id TEXT REFERENCES commercial_offers(id),                   -- NULL = inteligência de mercado só pela diretriz
  guideline_key TEXT,
  company_id TEXT NOT NULL REFERENCES companies(id),
  unit_id TEXT REFERENCES company_units(id),
  facts_json TEXT NOT NULL,
  criteria_json TEXT NOT NULL,
  result_json TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('market_intelligence','offer_linked')),
  priority TEXT NOT NULL CHECK (priority IN ('A','B','C')),
  stage TEXT NOT NULL CHECK (stage IN ('potential_buyer','qualified_buyer','viable_opportunity')),
  outcome TEXT NOT NULL CHECK (outcome IN ('compatible','investigating','incompatible')),
  offer_content_hash TEXT,                                          -- hash da versão usada (conferência do fundamento)
  assessed_by TEXT NOT NULL,
  assessed_at TEXT NOT NULL,
  CHECK (offer_id IS NOT NULL OR guideline_key IS NOT NULL)
);
CREATE INDEX idx_offer_assessments_offer ON offer_assessments(tenant_id, offer_id, company_id, assessed_at);
CREATE INDEX idx_offer_assessments_company ON offer_assessments(tenant_id, company_id, assessed_at);
CREATE INDEX idx_offer_assessments_guideline ON offer_assessments(tenant_id, guideline_key, assessed_at);
CREATE TRIGGER offer_assessments_no_update BEFORE UPDATE ON offer_assessments BEGIN SELECT RAISE(ABORT, 'offer_assessments: avaliação imutável; registre nova avaliação'); END;
CREATE TRIGGER offer_assessments_tenant_company BEFORE INSERT ON offer_assessments WHEN NOT EXISTS (SELECT 1 FROM companies c WHERE c.id=NEW.company_id AND c.tenant_id=NEW.tenant_id) BEGIN SELECT RAISE(ABORT, 'tenant_reference_mismatch'); END;
