# Leitura de sites pelo computador de pesquisa (28/10/2026, só local)

- **Autorização:** opção A de `FLUXO-INTEGRADO-20261028.md` §2, para código, migrações e testes locais.
- **Não feito:**
  - publicação;
  - instalação no computador em uso;
  - alteração da ponte ativa.
- **Ambiente de testes:** sites, empresas e pessoas fictícios; transporte controlado; nenhum SMTP real.

## 1. Arquitetura

```
painel / motor (Worker) ──pede──> site_read_jobs (D1, 0056) <──reserva/resultado── executor (computador da ponte)
       ▲                                                          │ scripts/site-reader.mjs (processo próprio)
       └──── aplicação na chegada (código de sempre) <────────────┘ transporte que valida e fixa o IP
```

- **O Worker não lê sites corporativos.** No modo `SITE_READER=remote`, ele pede a leitura. A chave estável do trabalho é tipo + origem + parâmetros: pedir de novo reaproveita o mesmo trabalho.
- **O executor** é `scripts/site-reader.mjs`:
  - processo separado da ponte de e-mail, no mesmo computador;
  - trava, configuração, chave e token do Access próprios;
  - não abre o diário da ponte nem a trava dela.
- **A leitura** é feita por uma lista fechada de 5 tarefas (`src/site-tasks.js`): `company_site` (conciliação), `site_roles`, `channels`, `people_site` e `impressum`.
  - A mesma função roda na prévia local e no executor.
  - O executor confere de novo o tipo e o endereço.
  - O executor recusa um transporte que não seja o de IP validado.
- **Aplicação na chegada:** o Worker refaz a operação de origem pelo código existente:
  - pesquisa de pessoas, canais, papel comercial ou contatos das candidatas;
  - oposição, descarte, exclusão, aderência e site atual são conferidos naquele momento.
- **O motor espera só onde depende do resultado:** conciliação e papel comercial antes do aceite.
  - O intervalo cresce: 2, 5, 15, 30 e 60 minutos, com prazo de 7 dias.
  - A espera é registrada uma vez.
  - Canais e pessoas não seguram a prospecção; são aplicados na chegada.

## 2. Protocolo

| Rota (identidade do leitor) | Faz | Garantias |
| --- | --- | --- |
| `POST /api/site-reader/claim {limit, version}` | reserva até 3 trabalhos (lease de 5 min) | reserva vencida volta à fila; depois de 3 reservas sem resultado, "leitura impedida" com o motivo; devolve o intervalo sugerido (1 s com trabalho, 120 s ocioso) |
| `POST /api/site-reader/result {id, leaseToken, outcome, result, capability}` | guarda o resultado cifrado (7 dias) e aplica | idempotente por reserva; reserva antiga recebe 409; trabalho cancelado recebe 404; só `capability: "validated_ip"`; até 256 KB, sempre estruturado, nunca a página |
| `GET /api/site-reading/status[?job=<id>]` (usuário) | situação geral ou de uma prospecção | só contagens por situação e tipo, e a última conexão |

- **Autenticação:** a mesma da ponte (token de serviço do Access + HMAC do corpo com carimbo e nonce único), com identidade própria: `SITE_READER_ACCESS_CLIENT_ID`, `SITE_READER_ACCESS_AUD` e `SITE_READER_HMAC_KEY`. A chave da ponte não abre o leitor, e a do leitor não abre a ponte (testado).
- **Requisições aos sites:** sem nenhuma credencial do Compass, do Access ou do e-mail. Levam só `Accept` e `User-Agent`.
- **Destino:**
  - só https público;
  - IP resolvido uma vez, validado (IPv4 e IPv6, inclusive mapeados) e fixado na conexão;
  - redirecionamento conferido antes de cada salto, só no mesmo host;
  - limites de 600 kB, 15 s por página e 90 s por trabalho.

## 3. Dados e limpeza

- **`site_read_jobs`:** tipo, chave, origem, parâmetros mínimos, quem pediu, situação, reserva e resultado cifrado com prazo.
- **`site_reader_state`:** só a última conexão e a versão, gravadas no máximo a cada 5 min quando o executor está ocioso.
- **Limpeza diária (cron):**
  - resultado vencido é apagado;
  - trabalho encerrado há mais de 30 dias é removido.
- **Exclusão de pessoa e descarte de empresa:** apagam os trabalhos da empresa (e do site dela), no mesmo lote atômico. Um resultado que chegue depois recebe 404 e é descartado (testado).
- **Registro do executor:** só o tipo, o resultado e o início do id. Sem URL, contato ou página.

## 4. O que passa a funcionar (prévia com o executor; Worker: comportamento previsto, não verificado)

| Etapa | Sem executor | Com o executor |
| --- | --- | --- |
| Conciliação do CNPJ pelo site | pendência; nacional pelo mapa não cadastrava | espera e segue: 3 de 3 cadastradas, como na leitura local |
| Papel comercial pelo site | pendência | lido antes do aceite (espera limitada) |
| Canais publicados | pendência | aplicados na chegada |
| Pessoas (site oficial e aviso legal) | pendência | aplicadas na chegada; o site só é pedido depois do aviso legal (a oposição interrompe a coleta) |
| Oposição declarada no site | não lida | lida e registrada na chegada |
| Conferência da busca web (Brave) | só na prévia local | sem mudança: continua só no executor local da Brave, bloqueada |

## 5. Situação por prospecção, retomada e aplicação (revisão de 28/10)

- **Solicitantes (migração 0057, `site_read_requests`):** uma leitura pode servir a vários solicitantes. Cada um tem a própria situação: a prospecção que pediu, mais a empresa, a busca ou a rodada. A versão anterior avisava só o último.
- **Recebido não é aplicado.**
  - O resultado guardado só vira "aplicado" depois que a operação de origem termina sem erro com ele, para aquele solicitante.
  - Se a operação rodou e não usou a leitura (empresa descartada, site trocado, oposição, dados já atualizados), o pedido termina "encerrado sem aplicação", com o motivo.
- **Falha na aplicação:**
  - novas tentativas em 5 min, 30 min e 2 h, na consulta seguinte do executor (sem processo novo), cada uma registrada (`site_reader.apply_failed`, `site_reader.apply_retry`);
  - depois da 4ª falha, "não aplicada";
  - uma interrupção entre guardar e aplicar é recuperada da mesma forma;
  - a operação de origem rodada por outro caminho também usa o resultado guardado.
- **Conciliação:**
  - a chegada do resultado acorda a prospecção que espera, sem aguardar o intervalo inteiro;
  - depois do prazo de 7 dias, os pedidos daquela prospecção se encerram. A prospecção concluída não é reaberta: o relatório dela é histórico e reabri-la refaria etapas e decisões;
  - o resultado que chegar depois fica guardado 7 dias, e uma nova execução da mesma área o usa sem requisitar o site de novo (testado).
- **Reserva vencida:** um resultado tardio é recusado (409 `lease_expired`); antes, ele era aceito enquanto ninguém reservasse de novo.
- **Exclusão e descarte:** os pedidos ficam marcados "cancelados", só com identificadores, e a leitura é apagada.
- **Tela:**
  - o relatório histórico continua como foi gravado;
  - abaixo dele, a **situação atual** vem de `GET /api/site-reading/status?job=<id>` e resume "N de M ainda não aplicadas", "todas aplicadas" ou "X aplicadas; Y encerradas sem aplicação";
  - os detalhes por tipo de leitura ficam recolhidos;
  - sem pedido registrado, a tela não afirma a aplicação.
  - A versão anterior contava a fila inteira e anunciava "feitas e aplicadas" com a fila vazia, inclusive depois de recusa, cancelamento ou limpeza.
- **Tempo limite do executor:** além de parar a espera, aborta a conexão em curso (o transporte respeita o sinal) e recusa leituras novas daquele trabalho. Só então o próximo trabalho começa. A versão anterior (`Promise.race`) deixava a conexão aberta: contraprova com o código anterior falha no teste.

## 6. Medido (`artefatos\medicao-leitor.mjs`, mundo simulado, Node local, D1 em memória)

Unidades:
- requisições ao Worker feitas pelo executor;
- consultas ao D1 (instruções executadas, leitura e gravação);
- linhas alteradas;
- requisições a sites.

Linhas lidas, que o D1 também cobra, não foram medidas.

| Cenário (medido) | Worker | Consultas D1 (leitura + gravação) | Linhas alteradas | Sites |
| --- | --- | --- | --- | --- |
| Ocioso, 30 consultas | 30 | 211 (90 + 121) | 31 (30 nonces + 1 última conexão) | 0 |
| Prospecção nacional completa (5 conciliações, 3 canais) | 13 | 523 (305 + 218) | 191 | 21 (15 páginas distintas) |
| Reexecução da mesma área | 1 | 241 (176 + 65) | 57 | 0 |
| Reinício com reserva vencida | — | — | aplicado 1 vez | 2 (relido 1 vez) |
| Falha persistente na aplicação, 50 consultas seguidas | 50 | 404 (180 + 224) | 62 | 0; 4 tentativas e parou |

- **Diferença da recuperação:** a consulta de recuperação acrescenta 1 leitura por chamada do executor (ocioso: 90 leituras em 30 chamadas, antes 60).
- **Gravações que não mudam nada:** as instruções de gravação incluem conferências (reserva vencida, retomada) que normalmente não alteram linhas.
- **Proteções mantidas:** o nonce por chamada (autenticação e prevenção de repetição) e a última conexão continuam; nada foi removido para reduzir contagens.
- **Estimativa por dia, não medida:** o executor ocioso consulta a cada 120–600 s, cerca de 144 a 720 chamadas por dia, o que dá aproximadamente 1.000 a 5.000 consultas ao D1 e 150 a 750 linhas alteradas.
- **Resultado guardado:** 0,3 a 0,7 KB cifrados por leitura, por 7 dias.
- **Repetições:**
  - as 6 requisições repetidas entre conciliação e canais continuam (sem cache novo);
  - falhas e retomadas não repetem sem limite: 3 reservas por leitura, 4 tentativas de aplicação e espera do motor com prazo de 7 dias.

## 7. Testes

- **`tests/leitura-remota.test.mjs` (16):** pelo protocolo real. Os 9 anteriores e mais 7:
  - duas prospecções simultâneas (uma aplicada, outra aguardando; a fila vazia por recusa não vira "aplicada");
  - volta depois de 7 dias (sem reabrir, duplicar nem alterar o relatório; nova execução reaproveita);
  - chegada acorda a prospecção, com "recebida" antes de "aplicada";
  - soja e milho dependendo das mesmas leituras (um trabalho por site; cada uma recebe; sem empresa nem canal duplicado);
  - falha na aplicação (recuperada, esgotada em 4 e interrupção);
  - reserva vencida e cancelamento rastreável;
  - tempo limite cancelando a conexão.
- **`bridge/test/leitor-separado.test.mjs` (1):** sem mudança.
- **Tela, no Edge local a 1440 e 390 px** (`artefatos\ui-situacao.mjs`, capturas `ui-situacao-*`):
  - sucesso: "as 8 leitura(s) … foram aplicadas";
  - falha (vencida): "0 aplicada(s); 5 encerrada(s) sem aplicação";
  - simultâneas: a pendente mostra "3 de 8 ainda não aplicada(s)", enquanto a outra fica com 7 de 7 aplicadas pela API;
  - nenhum erro no console.
- **Suíte:** `npm run check` com 734 + 2 + 52, sem falhas, com as dependências da ponte instaladas.

## 8. Ativação controlada (não executada; cada passo depende de decisão)

**Antes, sem efeito na produção (preparar tudo o que não muda o comportamento):**
1. No Access, criar a aplicação só de `/api/site-reader/*` e o token de serviço do leitor.
2. Gravar no Worker os secrets `SITE_READER_HMAC_KEY`, `SITE_READER_ACCESS_CLIENT_ID` e `SITE_READER_ACCESS_AUD`. Sem `SITE_READER`, as rotas respondem 503 e nada muda.
3. No computador da ponte, instalar o executor como tarefa própria, **desligada**:
   - Node 24 e cópia do repositório na versão a publicar;
   - segredos no cofre do sistema;
   - `scripts/site-reader.env.example` preenchido.
   A ponte não é tocada.
4. Backup do D1 remoto (exportação), registrado com data.

**Transição (uma janela só, com o executor pronto):**
5. Depois de confirmar o backup do D1 remoto, consultar quais migrações estão pendentes. Aplicar somente as pendentes entre 0050 e 0059, em ordem numérica, e confirmar o resultado antes de publicar o Worker. As migrações 0056 e 0057 dão suporte à leitura remota de sites. As migrações 0058 e 0059 dão suporte às ofertas e à validação no fluxo de prospecção.
6. Publicar o Worker **já com `SITE_READER="remote"`**. Não há intervalo com os leitores desligados: o código novo nasce pedindo ao executor.
7. Ligar a tarefa do executor e rodar `node scripts/site-reader.mjs --once`.

**Conferir em seguida (critério de sucesso):**
- `GET /api/site-reading/status` com `online: true`;
- uma prospecção pequena, nacional e com mapa, com `GET /api/site-reading/status?job=<id>` mostrando os pedidos passando a "aplicada";
- nenhuma requisição a site corporativo vinda do Worker (registros do Worker);
- a ponte de e-mail enviando normalmente.

**Detectar falha:**
- `online: false` por mais de 15 min;
- pedidos em "aguardando" sem diminuir;
- pedidos "não aplicada" (falha registrada) no painel;
- `site_reader.apply_failed` no registro de auditoria;
- erros `site_reader_apply_failed` nos registros do Worker;
- 401/403 no registro do executor (token ou chave).

**Reverter o código, sem restaurar o banco:**
- Parar a tarefa do executor.
- `wrangler rollback` para a versão anterior.
- As tabelas 0056 e 0057 ficam sem uso: a versão anterior não as lê.
- Leituras guardadas vencem em 7 dias e são limpas pela rotina diária da versão nova, quando ela voltar. Se a volta não acontecer, as tabelas podem ser esvaziadas à mão, sem efeito no restante.
- Nenhum dado de empresa, pessoa, canal, supressão, sanção, aprovação ou envio depende dessas tabelas.
- Restaurar o backup só em caso de dano comprovado, por decisão à parte.

**Desligar sem voltar o código:**
- Remover `SITE_READER`: os leitores viram pendência técnica explícita, sem requisitar sites.
- Revogar o token do leitor no Access.

**Executor indisponível depois da ativação:**
- o painel mostra "aguardando o computador de pesquisa";
- o motor espera por até 7 dias, com intervalo crescente, e depois segue com a pendência, sem reabrir a prospecção;
- nada é repetido sem limite e nenhuma aprovação é pedida;
- quando o computador volta, canais, pessoas e papel são aplicados, e a conciliação das prospecções ainda em espera retoma.

## 9. Limitações e pendências

- **Disponibilidade:** depende do computador da ponte ligado. Não há segundo executor.
- **Executor:** confere o tipo e o endereço, mas confia no Compass para escolher os trabalhos. Mesmo assim, o transporte recusa rede privada.
- **Prospecção concluída:** uma leitura que chega depois do prazo não reabre a prospecção. Exige nova execução, que reaproveita o resultado.
- **Pedidos pelo painel** (sem prospecção) entram como solicitante sem prospecção; a situação deles aparece na própria empresa.
- **Lote de pessoas internacional:** não se vincula a uma leitura em aberto pedida por outro fluxo. Ele a encontra no resultado guardado quando roda.
- **Pessoas no Brasil:** dependem também do BrasilAPI, não medido.
- **Continuam abertos:** A7, os inconclusivos e a regra de pertencimento de e-mail de domínio-pai ou subdomínio.
