# Inconclusivos da revisão de 4fed1a5 (28/10/2026, só local)

- **Base:** `4a2b90d`.
- **Origem:** `RELATORIO-REVISAO-4fed1a5.md` §6, fora do repositório.
- **Ambiente:** dados, empresas, pessoas e sites fictícios; SMTP, IMAP e Compass falsos; processos temporários. Nenhuma produção, ponte instalada, SMTP real ou consulta paga.

## Resultado

| Item | Evidência | Conclusão | Pendência |
| --- | --- | --- | --- |
| Nome cifrado na oposição depois da exclusão | Regressão em `tests/oposicao-declarada.test.mjs`. No código anterior, depois da exclusão a pedido e do descarte, a linha guardava o nome **em texto claro** no resumo e na interpretação, além do nome e do trecho cifrados | **Defeito reproduzido e corrigido** | nenhuma de código |
| CNPJ por site redirecionado | Redirecionamento para outro host e site compartilhado: já cobertos (A3/A4, `tests/leitura-site-segura.test.mjs`). Caminho que faltava, reproduzido: o próprio site, sem redirecionamento, publica o CNPJ de outra entidade (agência ou controladora), e ela era cadastrada com o site da candidata | **Defeito reproduzido e corrigido**; o resto já estava resolvido | a regra recusa também nome fantasia muito diferente da razão social (vai para revisão) |
| Corrida na trava da ponte | `bridge/test/trava-instancia.test.mjs`, com processos reais da ponte. No código anterior: a saída de um processo apagava a trava válida de outro; a trava vazia (instante entre criar e gravar o PID) era apagada; com 5 inícios sobre trava abandonada, houve 2 ativos (rodada 6 de 40) | **Defeito reproduzido e corrigido** | o início simultâneo com trava livre não se reproduziu por tempo (40 rodadas × 5); a janela foi fechada assim mesmo |
| Registros antigos fora do formato | Bloqueio antes do transporte, com motivo e registro intacto; recusa da aprovação (`409 email_address_unsupported`); importação recusada (`bridge/test/destinatario.test.mjs`, `tests/endereco-email.test.mjs`) | **Comportamento correto já implementado**; faltava só o teste da aprovação, acrescentado | quantos registros reais existem: **depende de consulta à produção**, não feita |

## Oposição depois da exclusão

**O que fica, porque bloqueia novo contato** (regra da própria oposição, R9.1.2):
- hash do nome da pessoa nesta empresa;
- sujeito, atividades e canais;
- situação;
- fonte (URL);
- datas.

**O que sai** (R23.5 na exclusão a pedido; C1 no descarte):
- nome cifrado;
- nome gravado no resumo e na interpretação;
- trecho original que contém o nome, trocado pelo marcador de conteúdo excluído.

**Alcance e limites:**
- Afeta só as linhas da pessoa excluída, ligadas pelo hash que o próprio bloqueio usa (pessoa pesquisada ligada ao contato ou nome do contato nesta empresa). Outras pessoas e homônimos de outras empresas ficam intactos.
- No descarte, saem os nomes de todas as pessoas citadas da empresa.
- Releitura da mesma frase não traz o nome de volta: a linha existente só atualiza datas e hashes.
- Leituras pendentes do executor já eram canceladas na exclusão.
- **Limite:** o detector só extrai o nome no sujeito "pessoa nomeada". Um nome citado no trecho de uma oposição da empresa, ou de "pessoas citadas no site", não é identificado e fica no trecho cifrado.
- **Limite:** uma frase nova, diferente, que cite de novo a pessoa num site público, entra como leitura nova.

## CNPJ publicado no site

O CNPJ lido no site só vale para a candidata quando a razão social ou o nome fantasia da Receita é o nome dela. A regra é a mesma já usada para o CNPJ da lista oficial (`sameLegalName`).

Se não bate, a candidata fica como exceção com o motivo "o CNPJ pode ser de outra entidade (agência, controladora); conciliar":
- não é cadastrada sozinha;
- não recebe o site nem o canal.

**O que o teste confere:**
- o CNPJ da própria candidata segue cadastrado;
- uma nova execução que reaproveita a leitura passa pela mesma regra.

**Já cobertos antes:**
- outro host, subdomínio ou domínio-pai no redirecionamento;
- site compartilhado por candidatas diferentes;
- leitura guardada por site, que não vale para outro endereço.

## Trava da ponte (0.3.3, `bridge/src/lock.js`)

- A trava nasce já com o PID: arquivo temporário e link, que falha se ela já existe.
- A retomada de trava abandonada só acontece sob uma trava de recuperação exclusiva, conferindo o PID de novo.
- A liberação só apaga a trava do próprio processo.
- Trava sem PID legível, ou recuperação abandonada, não é apagada sozinha: o início recusa com o motivo, para conferência e remoção à mão.
- A queda comum (processo encerrado) continua sendo retomada sozinha (testado).
- **Limite:** PID reaproveitado pelo sistema faz a trava parecer viva. O início recusa; não gera dois ativos.

## Registros fora do formato: conferência futura

`scripts/conferencia-envio-publicacao.sql`: **só leitura, agregada, sem endereço, nome ou hash; não executada.**

- **Antes de publicar:** passos aprovados ainda não enviados, por situação. Todos ficarão `recipient_unverified` (A7).
- **Depois de publicar:** passos bloqueados por `email_address_unsupported:*`, `recipient_not_approved` e `recipient_unverified`.
- **Referência:** contatos com e-mail gravado.

Os e-mails ficam cifrados: SQL não decide o formato, que só aparece quando o Worker confere a aprovação ou o passo. A consulta foi validada num D1 local de teste.
