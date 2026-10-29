# Resumo vigente do projeto (atualizado em 28/10/2026)

**Leia este primeiro.** Este é o retrato atual do projeto e é substituído a cada atualização.

O histórico fica em `EVIDENCIAS.md`. O detalhe técnico fica nos documentos citados.

- **Ramo:** `revisao-independente-8d6b889`.
- **Produção:** `719b444`, sem mudanças desde então.
- **Nada foi publicado.**

## Finalidade

Prospecção simples:
- encontrar empresas pertinentes;
- qualificar com evidências;
- identificar responsáveis;
- preparar contato autorizado.

A infraestrutura serve a esse fluxo.

## Funciona localmente (testado; mundo simulado e dados fictícios)

**Seleção de mercado e descoberta:**
- seleção de mercado com comércio oficial;
- descoberta pelo mapa, no navegador, e pelas fontes oficiais e diretórios;
- cadastro em descoberta sem duplicar entre rodadas e commodities;
- Receita reaproveitada.

**Leitura de sites corporativos, só com transporte que valida e fixa o IP:**
- conciliação do CNPJ;
- papel comercial;
- canais;
- pessoas do site e do aviso legal;
- oposição declarada.

Isso funciona na prévia local e, pelo executor do computador da ponte, no modo `SITE_READER=remote` (`revisao-2026-10-22/LEITOR-SITES-20261028.md`).

**Situação das leituras de site no painel:** a situação é por prospecção (aguardando, recebida, aplicada ou encerrada sem aplicação), sem confundir com a fila geral.

**Compliance, contato e envio:**
- compliance: sanções, supressões, T11, oposição e exclusão pelo titular (inclusive evidências);
- fichas com aprovação por hash;
- envio pela ponte com os estados A2, A5 e A6 corrigidos; ponte 0.3.2, que não foi instalada;
- identidade do destinatário (A7): parte local exata e domínio sem maiúsculas no Worker, na ponte e no diário. Versões geradas antes da correção ficam bloqueadas (`recipient_unverified`) até nova versão e aprovação (`revisao-2026-10-22/A7-CAIXA-DESTINATARIO-20261028.md`).

**Verificação:** suíte completa `npm run check` com 734 + 2 + 56, sem falhas (28/10, depois do A7).

## Ainda não verificado no Worker

**Comportamento previsto, não demonstrado:**
- o executor de leitura falando com o Worker publicado, pelo Access e com o HMAC;
- a fila (`ASYNC_QUEUE`) acordando a prospecção na chegada de uma leitura; o cron de 5 min serve de reserva;
- o consumo real do D1, em linhas lidas, com o executor ocioso: as contagens de consultas e de linhas alteradas foram medidas em D1 em memória.

**Sem o executor ativo, o Worker não lê sites:** é pendência técnica explícita, e o fluxo nacional pelo mapa não cadastra empresas.

## Dependências para ativar (decisão e ação humana; nada executado)

1. Aplicação no Access só de `/api/site-reader/*`, com o token de serviço do leitor.
2. Secrets do leitor no Worker: `SITE_READER_HMAC_KEY`, `SITE_READER_ACCESS_CLIENT_ID` e `SITE_READER_ACCESS_AUD`.
3. Executor instalado no computador da ponte como tarefa própria, desligada até a transição, sem tocar na ponte.
4. Backup do D1 e migrações 0050–0057.
5. Publicação já com `SITE_READER="remote"`, seguida da conferência.

A sequência completa, com detecção de falha e reversão do código sem restaurar o banco, está em `LEITOR-SITES-20261028.md` §8.

A ponte 0.3.2 depende de outra ordem: primeiro o Worker, depois a ponte (`FLUXO-INTEGRADO-20261028.md` §6).

## Achados

**Encerrados localmente:**
- A1: exclusão de `person_evidence`.
- A3 e A4: aviso legal e conciliação pelo leitor seguro.
- A2, A5 e A6: estados da ponte (não instalada).
- A7: caixa da parte local na identidade do destinatário (28/10). Ao publicar o Worker, passos aprovados em versões antigas ficam bloqueados até nova aprovação.
- Política única de transporte.
- Desperdícios de lotes sem transporte.
- **Integração do executor (28/10):**
  - situação por prospecção;
  - aplicação por solicitante, com recuperação limitada;
  - reserva vencida recusada;
  - tempo limite cancelando a conexão.

**Abertos:**
- **Leitura de sites:** conciliação recebida depois do encerramento de 7 dias exige nova execução.
- **Lote internacional de pessoas:** ainda não acompanha uma leitura pendente pedida por outro fluxo.
- **Inconclusivos:**
  - nome cifrado na oposição depois da exclusão (decisão pendente);
  - CNPJ por site redirecionado (a Receita não foi conferida);
  - corrida na trava da ponte;
  - registros reais fora do formato.
- **Regra de pertencimento de e-mail** de domínio-pai ou subdomínio.
- **Externos:**
  - direito de armazenamento da Brave e orçamento entre máquinas;
  - lista do MAPA mais nova que 21/07/2026;
  - fontes oficiais de dirigentes (França, Noruega).

## Próxima ação

Decidir se e quando ativar a leitura de sites (§8 de `LEITOR-SITES-20261028.md`). Até lá, as tarefas locais independentes são os inconclusivos que dependem só de código.

O fluxo não está integralmente resolvido enquanto as pendências acima existirem. O pacote `fe7bdd3` antecede a correção do A7: nenhum ZIP novo foi gerado.
