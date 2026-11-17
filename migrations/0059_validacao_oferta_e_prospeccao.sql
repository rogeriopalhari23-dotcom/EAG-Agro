-- Validação da oferta como ação própria e vínculo das avaliações à prospecção (2026-11-17; src/offers.js).
-- Validar é um ato registrado de gestor comercial ou Administrador (usuário, papel e data gravados pelo sistema), com o
-- nome do responsável interno declarado e a base. Preencher um nome no cadastro da oferta não valida nada; as colunas
-- validated_by_name/validated_at de commercial_offers deixam de ser usadas (ficam nulas).
-- Uma validação por versão; a versão continua imutável. Sem atualização nem exclusão.
CREATE TABLE offer_validations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  offer_id TEXT NOT NULL REFERENCES commercial_offers(id),
  validated_by TEXT NOT NULL,        -- usuário que validou (identidade autenticada)
  validated_role TEXT NOT NULL,
  responsible_name TEXT NOT NULL,    -- responsável interno da EAG declarado na validação
  basis TEXT NOT NULL,               -- base da validação (ex.: e-mail do fornecedor de 17/11)
  validated_at TEXT NOT NULL,
  UNIQUE (tenant_id, offer_id)
);
CREATE TRIGGER offer_validations_no_update BEFORE UPDATE ON offer_validations BEGIN SELECT RAISE(ABORT, 'offer_validations: registro imutável'); END;
CREATE TRIGGER offer_validations_no_delete BEFORE DELETE ON offer_validations BEGIN SELECT RAISE(ABORT, 'offer_validations: registro imutável'); END;

-- Prospecção que produziu a avaliação (NULL quando registrada na tela da empresa) e hash do conteúdo avaliado, para
-- não gravar de novo a mesma avaliação em retomadas, retentativas e reexecuções.
ALTER TABLE offer_assessments ADD COLUMN job_id TEXT;
ALTER TABLE offer_assessments ADD COLUMN content_hash TEXT;
CREATE INDEX idx_offer_assessments_job ON offer_assessments(tenant_id, job_id);
