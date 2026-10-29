-- Conferência SOMENTE DE LEITURA dos passos de envio, antes e depois de uma futura publicação do Worker com a validação
-- de endereço único (DESTINATARIO-APROVADO-20261028.md) e a identidade exata do destinatário (A7-CAIXA-DESTINATARIO-20261028.md).
-- Só contagens por situação e por código de motivo: nenhum endereço, nome, hash ou identificador de contato.
-- Os e-mails ficam cifrados no D1: SQL não decide o formato de um endereço. O formato só aparece quando o Worker confere
-- o passo (pré-envio) ou a aprovação; por isso a parte 2 vale depois da publicação.
-- NÃO EXECUTADO. Execução remota só com autorização, por exemplo:
--   wrangler d1 execute eag_compass --remote --file scripts/conferencia-envio-publicacao.sql
-- Validada em D1 local de teste (bridge/test/destinatario.test.mjs).

-- 1. Antes de publicar: passos aprovados ainda não enviados. Todos vêm de versões geradas antes da identidade exata e,
--    com o Worker novo, ficam bloqueados com recipient_unverified até nova versão e nova aprovação humana.
SELECT 'antes: passos aprovados ainda nao enviados' AS conferencia, status, COUNT(*) AS passos
FROM send_outbox
WHERE channel = 'email' AND status IN ('pending', 'waiting_sequence', 'temp_failed', 'blocked', 'leased')
GROUP BY status;

-- 2. Depois de publicar: passos bloqueados pelas regras de endereço e de destinatário, por código de motivo.
SELECT 'depois: bloqueios de endereco ou destinatario' AS conferencia, block_reason, COUNT(*) AS passos
FROM send_outbox
WHERE channel = 'email' AND status = 'blocked'
  AND (block_reason LIKE 'email_address_unsupported:%' OR block_reason IN ('recipient_not_approved', 'recipient_unverified'))
GROUP BY block_reason;

-- 3. Referência: contatos com e-mail gravado (o formato de cada um só é conferido na aprovação e no pré-envio).
SELECT 'referencia: contatos com e-mail gravado' AS conferencia, COALESCE(contact_kind, 'person') AS tipo, COUNT(*) AS contatos
FROM contacts
WHERE email_encrypted IS NOT NULL
GROUP BY COALESCE(contact_kind, 'person');
