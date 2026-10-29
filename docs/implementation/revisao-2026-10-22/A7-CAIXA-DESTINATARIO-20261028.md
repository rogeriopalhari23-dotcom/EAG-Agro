# A7: caixa da parte local na identidade do destinatário (28/10/2026, só local)

- **Base:** `fe7bdd3`.
- **Relatório de origem:** `RELATORIO-REVISAO-4fed1a5.md`, fora do repositório, seção A7.
- **Fora do escopo e não feito:** publicação, migração, instalação da ponte e envio real. Endereços fictícios (`.example`); SMTP e IMAP falsos.

## 1. Defeito reproduzido

| Camada | Comparação antes | Regra |
| --- | --- | --- |
| Worker, vínculo com a versão aprovada (`approvedRecipient`, aprovação em `fichas.js`) | HMAC do endereço **todo em minúsculas** (`normalizeIdentifier`) | ignorava a caixa da parte local |
| Ponte, envelope e cabeçalho `To` (`sameMailbox`) | parte local exata, domínio sem maiúsculas | distinguia `Ana@` de `ana@` |
| Diário da ponte, etiqueta entre reservas (`recipientTag`) | HMAC do endereço todo em minúsculas | ignorava a caixa da parte local |

**Consequências práticas, com aprovação, pré-envio e ponte reais (D1 em memória):**
- Depois da aprovação, trocar só a caixa da parte local do contato (`Teste.Interno+ponte@…` → `teste.interno+ponte@…`) não bloqueava o passo, mesmo trocando o hash junto. O transporte era chamado **1 vez**, para um endereço que a própria regra da ponte considera outro destinatário.
- Na retentativa do mesmo passo com só essa caixa trocada, o diário não recusava, e o SMTP era chamado de novo.

**Limites do efeito:**
- O Compass não tem rota que altere o e-mail de um contato depois do cadastro. A troca exige alteração fora do aplicativo, o mesmo modelo de ameaça dos testes de destinatário.
- Os provedores costumam ignorar a caixa, por isso o impacto prático é baixo. Nunca houve envio a outro domínio nem a outro nome.

## 2. Regra única e mudança mínima

**Identidade do destinatário no envio:** parte local exata (sem mudar maiúsculas, remover pontos ou sufixo `+`) e domínio sem distinção de maiúsculas.
- No Worker, `recipientIdentity` em `src/email-address.js`.
- Na ponte, `recipientIdentity` em `bridge/src/address.js`, que `sameMailbox` passou a usar.
- O teste que confere que as duas validações decidem igual agora confere também essa identidade.

**Worker:**
- **Retrato das versões novas:** passa a gravar `recipientHash` (HMAC da identidade) ao lado do `emailHash`, sem coluna ou migração nova.
- **Aprovação e pré-envio:** exigem os dois hashes. Divergência continua `409 recipient_changed` na aprovação e `blocked` com `recipient_not_approved` no pré-envio.

**Ponte 0.3.2:**
- A etiqueta do diário passa a ser `t2:<id da chave>:<HMAC da identidade>`.
- Troca de chave continua sem parecer troca de destinatário (A5).

**Não mudou:** o hash de supressões, descadastro, oposição e duplicidade (`normalizeIdentifier`, sem maiúsculas no endereço todo).
- Ele reconhece também a outra caixa: é proteção mais ampla, não prova do destinatário aprovado.
- T11, a lista de teste interno e a lista da cópia interna também ficaram como estavam. Essas listas só decidem se um endereço já conferido exatamente contra a aprovação está nelas.

## 3. Registros anteriores à correção

Nada é reescrito, reaprovado nem enviado a outro endereço.

| Registro | Comportamento |
| --- | --- |
| Versão gerada antes (retrato só com `emailHash`), já aprovada | passo `blocked` com `recipient_unverified` antes do transporte. Aprovação e retrato intactos. Caminho: nova versão e aprovação humana |
| Versão gerada antes, ainda não aprovada | aprovação recusada com `409 recipient_unverified` ("gere nova versão") |
| Endereço com outro domínio ou outro nome | como antes, `recipient_not_approved` ou `recipient_changed` |
| Reserva do diário gravada pela 0.3.0/0.3.1 (etiqueta `t1:`, mesma chave) | etiqueta diferente: `recipient_changed`. Etiqueta igual não comprova a caixa: `recipient_unverified`. As duas recusam antes do SMTP e vão ao Compass como recusa anterior ao SMTP |
| Diário da 0.2.1 (sem etiqueta) ou etiqueta de outra chave | não comparado, como já documentado |

**Efeito ao publicar o Worker (não feito):** todo passo aprovado em versão gerada antes desta correção fica `recipient_unverified` até que haja nova versão e nova aprovação. O código não distingue um retrato antigo correto de um alterado, porque o hash antigo não guarda a caixa. Antes de decidir a publicação, é preciso conferir quantos passos aprovados ainda pendentes existem.

**Ordem:** a mesma de `FLUXO-INTEGRADO-20261028.md` §6, primeiro o Worker e depois a ponte. Combinações, pela leitura do código (não testadas nesta etapa):
- **Ponte 0.2.1 com Worker novo:** a conferência exata é do Worker.
- **Ponte 0.3.2 com Worker antigo:** o código `recipient_unverified` chega como `indeterminate`, sem reenvio.

## 4. Testes

- **`bridge/test/destinatario.test.mjs`:** de 9 para 13 testes.
  - Só a caixa da parte local trocada depois da aprovação, com e sem os hashes, fica bloqueada; a aprovação dessa versão recusa.
  - Só a caixa do domínio trocada sai uma vez, com a parte local intacta.
  - Versão anterior à correção: já aprovada, fica bloqueada; ainda não aprovada, a aprovação recusa.
  - No diário, a parte local exata é comparada entre reservas, inclusive contra etiqueta `t1`.
  - Endereço realmente diferente: os testes existentes continuam passando.
  - Em todo caso recusado, o SMTP falso não recebe chamada.
- **Contraprova:** com o código de `fe7bdd3` e o mesmo teste, as 3 regressões de recusa falham pelo comportamento.
  - Duas porque o transporte foi chamado 1 vez.
  - Uma porque a retentativa chegou ao SMTP (`temporary` em vez de `recipient_changed`).
  - A do domínio passa nas duas versões.
- **Correções anteriores, pelos testes existentes, sem mudança de comportamento:**
  - A2: recusa antes do SMTP sem teto nem intervalo;
  - A5: troca de chave; só a expectativa do formato da etiqueta mudou de `t1` para `t2`;
  - A6: passo aceito nunca vira "não enviado";
  - retentativa sem duplicação;
  - envelope, `To` e cópia interna.
