# Endereço único e destinatário aprovado (28/10/2026)

- **Base:** `ad2cf05`, depois da triagem do npm audit (`TRIAGEM-NPM-AUDIT-20261028.md`, §5, proposta mínima).
- **Escopo autorizado:** implementar e testar localmente.
- **Fora do escopo:** publicação, atualização da ponte em uso e envio de mensagens. Nenhum SMTP real foi usado; os endereços são fictícios (`.example`).

## 1. Comportamento encontrado

O montador da mensagem da ponte (`MailComposer` do Nodemailer, `bridge/src/mail.js`) foi comparado em memória, sem transporte, nas versões 10.0.13 e 10.1.4.

| Entrada no campo "para" | 10.0.13 (envelope) | 10.1.4 (envelope) | Situação |
| --- | --- | --- | --- |
| `a@empresa (x (y) b@terceiro)` (comentário aninhado) | `b@terceiro)`, **um único destinatário errado** | `a@empresa` | vulnerabilidade da dependência, **corrigida** na 10.1.4 |
| `grupo: "a;b" <a@empresa>, b@terceiro;` | um endereço montado com partes das duas | dois destinatários | corrigida na 10.1.4 (análise correta). A lista continua resultando em dois destinatários |
| `a@empresa\r\nBcc: b@terceiro` (quebra de linha) | `b@terceiro`, **um único destinatário errado** | `b@terceiro`, **um único destinatário errado** | **ainda reproduzível** na 10.1.4: comportamento do analisador de endereços, não coberto pelos avisos |
| `a…@empresa` com NUL no meio | um destinatário montado em outro domínio | igual | **ainda reproduzível** |
| `a@empresa, b@terceiro` (lista) | dois destinatários | dois destinatários | comportamento esperado do analisador. A ponte já recusava (mais de um destinatário) |
| `"x>@terceiro"@empresa` | parte local entre aspas, domínio da empresa | igual | interpretação ambígua, mantida na 10.1.4 |
| `Compras@Empresa.Example` | domínio gravado em minúsculas | igual | normal; a comparação ignora maiúsculas só no domínio |
| domínio com acento | convertido para `xn--…` | igual | transformação do endereço |

**Antes desta mudança:**
- A regra de cadastro do Worker (`^[^\s@]+@[^\s@]+\.[^\s@]+$`) recusava quebra de linha, tabulação e mais de uma `@`.
- Aceitava NUL e outros caracteres de controle fora de `\s`, aspas, `>`, `;`, parênteses e acentos.
- A ponte só verificava se o envelope tinha um destinatário. Um destinatário único trocado passava.
- No Worker, o pré-envio decifrava o e-mail **atual** do contato e não o conferia com o hash da versão aprovada nem com o da outbox.

**Conclusão:**
- A falha da versão antiga (comentário aninhado) não se reproduz na 10.1.4.
- Ainda havia formas de entrada que geram um destinatário diferente do pedido.
- Não havia vínculo verificado entre o endereço usado e a aprovação.

## 2. Validação de endereço único

Regra única: `src/email-address.js` no Worker e uma cópia em `bridge/src/address.js`. Um teste confere que as duas decidem igual. A regra aceita só um endereço no formato `parte-local@domínio`:

- **Parte local:** dot-atom da RFC 5322. Letras, dígitos e ``! # $ % & ' * + / = ? ^ _ ` { | } ~ -``, com pontos entre os grupos, até 64 caracteres.
- **Domínio:** rótulos ASCII (letras, dígitos e hífen), pelo menos um ponto, terminando em letras ou `xn--…`.
- **Total:** até 254 caracteres.

**Recusa, com motivo:**
- caractere de controle;
- lista (`,` ou `;`);
- nome de exibição ou sinais `<>`;
- aspas, parênteses ou barra invertida;
- espaço, inclusive os espaços Unicode;
- caractere não ASCII;
- mais de uma `@`;
- parte local ou domínio fora do formato;
- excesso de tamanho.

Nada é corrigido. O endereço aceito é gravado exatamente como veio: maiúsculas, pontos e sufixo `+` ficam. O recusado volta com `invalid_email` e o motivo (`details.problem`). Sintaxe aceita **não** significa caixa existente, identidade confirmada nem autorização para contato: a validação de e-mail, T11, as supressões, as sanções, a oposição e a aprovação continuam valendo como antes.

**Onde se aplica:**

| Caminho de entrada | Comportamento |
| --- | --- |
| `POST /api/companies/:id/contacts` | recusa com o motivo |
| `POST /api/companies/:id/people` (e-mail publicado da pessoa) | recusa com o motivo |
| `POST /api/companies/:id/channels` (canal geral) | recusa com o motivo |
| Aceite de pessoa sugerida com e-mail pessoal | recusa com o motivo. A extração automática já só produz o formato aceito |
| Importação do OpenClaw | não cria o contato; registra o conflito `email_formato_nao_suportado`, com o motivo |
| Parâmetro `email_copy_to` | recusa com o motivo |

O hash usado nas supressões (`normalizeIdentifier`) **não** mudou: a supressão continua reconhecendo qualquer endereço já registrado.

**Formatos aceitos antes e não suportados agora** (todos eram aceitos pela regra anterior):
- **parte local entre aspas** (`"a.b"@x`) e **comentários** (`a(b)@x`): o analisador da ponte interpreta aspas e parênteses e pode mudar o destinatário. É o próprio mecanismo dos avisos;
- **`<`, `>`, `,` e `;`:** delimitam nome de exibição, endereço e lista;
- **caracteres de controle** (NUL e outros fora de `\s`): geram destinatário montado (§1);
- **acentos ou outros caracteres não ASCII**: o montador converte o domínio para `xn--…` (o envelope deixa de ser o endereço informado), e a parte local não ASCII exige SMTPUTF8, sem suporte neste envio. O domínio pode ser informado na forma ASCII publicada (`xn--…`);
- **domínio literal** (`[192.0.2.1]`).

**Registros antigos fora da regra:** nada é reescrito.
- A aprovação de nova ficha para esse contato é recusada: `409 email_address_unsupported`, com o motivo.
- Um passo já aprovado fica `blocked`, com `email_address_unsupported:<motivo>`, antes do transporte.
- O registro e o histórico ficam como estavam. Para resolver, é preciso cadastrar o endereço como publicado na fonte e aprovar uma nova versão; a automação não aprova de novo.

## 3. Destinatário aprovado

**Vínculo reaproveitado:**
- O retrato imutável da versão da ficha (`ficha_versions.snapshot_enc`, com o próprio `snapshot_sha256`) já lista cada destinatário com o hash HMAC do e-mail no momento da geração.
- A aprovação é presa a essa versão (`ficha_approvals.version_id`).

**Worker (`src/sending.js`, `approvedRecipient`):**
- Em todo pré-envio, inclusive nas retentativas, que passam pelo mesmo `prepareNext` no transporte direto e na ponte, o HMAC do endereço que vai ao transporte tem de ser igual:
  - ao do destinatário dessa versão aprovada;
  - ao da linha da outbox.
- Alterar juntos o e-mail do contato, o hash do contato e o hash da outbox não basta, porque o retrato aprovado não muda.
- Divergência: `blocked`, com `recipient_not_approved`, antes do transporte. Nenhum outro endereço é tentado e nada é aprovado de novo.
- Na aprovação (`src/fichas.js`), o mesmo vínculo é conferido: e-mail diferente do registrado na versão leva a `409 recipient_changed` ("gere nova versão").

**Ponte (`bridge/src/cycle.js`, `recipientProblem`):** antes de qualquer chamada ao SMTP, o destinatário entregue pelo Compass precisa estar no formato de envio. Depois de montada a mensagem:
- o envelope tem exatamente esse endereço (parte local idêntica, domínio sem distinção de maiúsculas);
- o cabeçalho `To` contém só ele;
- não há `Cc`, `Bcc`, `Resent-*` ou cabeçalho equivalente;
- o remetente do envelope é o da mensagem.

**Diário da ponte:**
- Guarda uma etiqueta do destinatário (HMAC com a chave da ponte), nunca o endereço.
- Uma nova reserva do mesmo passo (outro lease, numa retomada ou retentativa) com outro destinatário é recusada.
- Na recusa, o diário registra "não enviado" e o resultado vai ao Compass como `indeterminate`, que não volta à fila sem decisão humana. O transporte não é chamado.

**Cópia interna (D5-a):**
- Continua só para o endereço do parâmetro `email_copy_to` e da lista local da ponte (`BRIDGE_COPY_TO`).
- Passa pelas mesmas conferências de formato, envelope, `To` e reserva anterior.
- Valor antigo do parâmetro fora da regra: o Compass não reserva nem o passo do prospect nem a cópia (`copy_address_unsupported`). A cópia continua exigida e não é desligada.
- Não há exceção genérica: a cópia não aceita outro destinatário.

## 4. Compatibilidade e ordem de uma futura atualização

**O contrato entre o Worker e a ponte não mudou:** mesmas rotas e mesmos campos (`to`, `from`, `sha256`…).

| Combinação | Efeito |
| --- | --- |
| Worker novo + ponte 0.2.1 (em uso) | funciona. O Worker passa a recusar destinatário fora da aprovação; a ponte antiga mantém só a conferência de um destinatário |
| Worker antigo + ponte 0.3.0 | funciona. A ponte recusa endereço fora do formato ou envelope divergente, mas o vínculo com a aprovação depende do Worker novo |
| Diário antigo aberto pela 0.3.0 | ganha a coluna `recipient_tag`, vazia nos registros antigos, sem perder nada. A comparação com reservas anteriores vale só para as gravadas pela 0.3.0 |

**Ordem recomendada** (nenhuma destas etapas foi feita; cada uma depende de decisão):
1. Publicar o Worker. Não há migração de D1 nesta mudança; as 0050–0055 continuam pendentes à parte.
2. Conferir que nenhum passo aprovado ficou `blocked` por `email_address_unsupported` ou `recipient_not_approved`. Se ficou, tratar caso a caso com novo cadastro e nova aprovação.
3. Atualizar a ponte para a 0.3.0 com a ponte parada e sem passo `leased` (ver `bridge/deploy`). `BRIDGE_HMAC_KEY` já existe e passa a ser usada também na etiqueta do diário.

## 5. Testes (sem envio real)

- **`bridge/test/destinatario.test.mjs`** (9 testes), com o Worker real em D1 em memória e SMTP e IMAP falsos. Cenários:
  - endereço válido e aprovado sai uma vez, sem alteração (maiúsculas, ponto e `+`);
  - endereço diferente do aprovado é bloqueado, inclusive com os hashes alterados juntos;
  - mudança antes da aprovação leva a `409`;
  - cadastro histórico fora do formato fica bloqueado com o motivo e com o registro intacto;
  - retentativa mantém o destinatário, e a troca entre tentativas é barrada;
  - lista, grupo, nome de exibição, CRLF + `Bcc`, tabulação, NUL, comentário, aspas e `Cc`/`Bcc` nos cabeçalhos são recusados antes do SMTP, com o resultado `indeterminate`;
  - nova reserva com outro endereço é recusada pelo diário;
  - a cópia interna segue a regra (parâmetro recusado, valor antigo falha fechado, destinatário extra ou fora da lista não sai);
  - o Worker e a ponte decidem igual, e todo endereço aceito sai no envelope com a parte local intacta.
- **Prova de que o transporte não é chamado:** em todo caso recusado, o SMTP falso fica sem nenhuma chamada.
- **Contraprova:** sem a conferência do Worker, 2 testes falham; sem a da ponte, 1 falha.
- **`tests/endereco-email.test.mjs`** (3 testes): os caminhos de entrada do Worker, o parâmetro da cópia e a importação do OpenClaw.
- **Testes existentes:** ponte (37), T11, supressões, sanções, fichas, aprovação, cópia interna e envio passaram sem alteração.
