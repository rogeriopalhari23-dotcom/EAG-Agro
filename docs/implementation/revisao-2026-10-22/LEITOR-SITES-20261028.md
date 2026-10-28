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
| `GET /api/site-reading/status` (usuário) | situação para a tela | só contagens e a última conexão |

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

## 5. Medido (`artefatos\medicao-leitor.mjs`, mundo simulado, Node local, D1 em memória)

| Cenário | Executor | D1 | Sites |
| --- | --- | --- | --- |
| Ocioso, 30 consultas | 30 reservas vazias | 60 leituras, **31 linhas gravadas** (1 nonce por chamada + 1 última conexão) | 0 |
| Prospecção nacional completa | 8 trabalhos (5 conciliações, 3 canais); 3 reservas com trabalho e 2 vazias | 279 leituras, 169 linhas gravadas | 21 requisições, 15 páginas distintas (as mesmas da leitura local) |
| Reexecução da mesma área | 0 trabalhos | 175 leituras, 57 linhas gravadas | **0** (resultados válidos reaproveitados) |
| Reinício com reserva vencida | 1 trabalho relido | resultado aplicado 1 vez | 2 requisições |
| Tamanho do resultado guardado | — | cerca de 0,3 a 0,7 KB por leitura, cifrado | — |

**Ritmo do executor ocioso:** começa em 120 s e cresce até 600 s, ou seja, cerca de 144 consultas por dia, com uma linha gravada em cada.

**Custo:** não há assinatura nova. Há consumo:
- do computador (processo Node ligado);
- da rede (as páginas lidas e as chamadas ao Worker);
- do D1 (as leituras e gravações acima, dentro do plano gratuito no volume medido);
- de armazenamento, pequeno e com prazo.

As 6 requisições repetidas entre conciliação e canais continuam como estavam; não foi criado cache para elas.

## 6. Testes

- **`tests/leitura-remota.test.mjs` (9):** Worker e executor separados pelo protocolo real. Cobrem:
  - nacional;
  - computador desligado: intervalo crescente, um trabalho por site, retomada sem perda;
  - internacional;
  - reserva vencida e resposta duplicada;
  - resultado antigo depois de descarte, exclusão de pessoa e troca de site;
  - destino privado e redirecionamento;
  - oposição interrompendo a coleta;
  - autenticação;
  - executor ocioso e tipo ou endereço fora da regra.
- **`bridge/test/leitor-separado.test.mjs` (1):** com leituras pendentes e um executor travado, a ponte envia normalmente. O diário da ponte continua só com `copies` e `sends`.
- **Tela, no Edge local:** "Aguardando — Conciliação pelo site" com "retoma sozinha, sem aprovação"; depois, "Concluída", e a tela mostra que as leituras já foram aplicadas. Roteiros `ui-canais`, `ui-responsaveis` e `ui-radar-identidade`: passaram.
- **Suíte:** `npm run check` com 727 + 2 + 52, sem falhas.

## 7. Futura publicação, instalação, ativação e reversão (não executado; cada passo depende de decisão)

1. **Preparar sem ativar.**
   - Aplicar no D1 remoto as migrações 0050–0056, nessa ordem, com backup antes.
   - Publicar o Worker **sem** `SITE_READER`. Os leitores de site ficam como pendência técnica, e o restante funciona.
   - Com a produção atual (`719b444`) os leitores ainda usam o fetch comum; esta publicação os desliga até a ativação, então os passos 2–4 devem vir em seguida.
2. **Identidade do leitor.**
   - No Access: aplicação só de `/api/site-reader/*` e um token de serviço novo, só para ela.
   - No Worker: `SITE_READER_HMAC_KEY`, `SITE_READER_ACCESS_CLIENT_ID` e `SITE_READER_ACCESS_AUD`.
   - Nada da ponte muda.
3. **Instalar o executor** no computador da ponte, com a ponte em funcionamento normal e sem tocá-la:
   - cópia do repositório (o executor usa `src/` e `scripts/`);
   - Node 24;
   - segredos no cofre do sistema (DPAPI ou `CREDENTIALS_DIRECTORY`);
   - tarefa agendada própria: `node scripts/site-reader.mjs`, contínuo, ou `--once` a cada poucos minutos;
   - configuração conforme `scripts/site-reader.env.example`.
4. **Ativar.** `SITE_READER="remote"` no Worker.
   - **Conferir:** uma prospecção pequena; `GET /api/site-reading/status` com `online: true`; trabalhos sendo concluídos.
5. **Executor indisponível depois da ativação:**
   - o painel mostra "aguardando o computador de pesquisa";
   - o motor espera com intervalo crescente por até 7 dias e depois segue com a pendência;
   - nada é repetido sem parar;
   - nenhuma aprovação é pedida;
   - quando o computador volta, as leituras seguem e são aplicadas.
6. **Reverter.**
   - Remover `SITE_READER` do Worker: os leitores voltam a ser pendência técnica, sem perder dado; os trabalhos pendentes ficam e vencem.
   - Parar a tarefa do executor.
   - Revogar o token do leitor no Access.
   - Código: `wrangler rollback` para a versão anterior.
   - A 0056 só acrescenta tabelas; pode ficar.

## 8. Limitações e pendências

- **Disponibilidade:** depende do computador da ponte ligado. Não há segundo executor nem coordenação entre máquinas.
- **Executor:** confere o tipo e o endereço, mas confia no Compass para a escolha dos trabalhos. Um Compass comprometido pediria leituras de sites públicos, nunca de rede privada (o transporte recusa).
- **Ordem das leituras:** a aplicação na chegada avisa só o último fluxo que pediu um mesmo site. Os demais leem o resultado guardado quando rodam.
- **Pessoas no Brasil:** dependem também do BrasilAPI. Não medido no mundo simulado, que não responde por ele.
- **Continuam abertos:** A7, os inconclusivos e a regra de pertencimento de e-mail de domínio-pai ou subdomínio.
