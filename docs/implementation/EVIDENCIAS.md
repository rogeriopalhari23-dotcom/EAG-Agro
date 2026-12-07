# Evidências de execução da fila

Registro curto por tarefa: o que foi feito, como foi verificado e o que continua dependendo de validação externa. `sequence.json` aponta, em `evidence`, para o arquivo de testes ou documento principal de cada item. Resultados locais não comprovam CI remoto, produção nem provedores externos.

Ambiente de verificação: Windows 10, Node 24.15.0, npm 11.12.1, wrangler 4.136.1 (branch `v2-revisao-2`).

## Integração da revisão 2 (2026-09-23)

- Pacote `eag-compass-revisado-0.3.1-review.2.zip` aplicado sobre a árvore local (commit `65251af`); 147 arquivos conferidos por `npm run verify:package`; commit `2aa8429`.
- `npm ci`: 38 pacotes, 0 vulnerabilidades. `npm run check` no Windows: 87 testes de regras/API + 2 workerd/D1 passando; build e validação do site passando.
- Banco local: backup em `C:\Users\Roger\eag-compass-backups\d1-local-20260923-120933` antes de aplicar 0003–0005; 0001–0002 idênticas às já aplicadas. Após aplicar: 28 produtos, 15 parâmetros.
- Numeração de migrações: segue a ordem real de execução a partir de 0006. Os números 0006–0011 citados nos planos eram ilustrativos (errata); as tarefas registram o arquivo efetivamente criado.

## P1-T2 — Harness no Windows

- `npm ci` e `npm run check` executados no Windows desta máquina com sucesso (acima). Falta a execução real do CI remoto (GitHub Actions, matriz Ubuntu/Windows), que depende de push da branch.

## P1-T7 — Catálogo editável

- Migração `0006_catalogo_admin.sql`: revisão otimista por produto; responsável e data em produto, código e característica; gatilhos que recusam código `confirmed` sem fonte ou versão da classificação e identidade `confirmed` sem referência.
- `src/catalog.js`: criação/edição de produto, códigos NCM/HS (formato validado, código imutável, remoção auditada) e características (fonte obrigatória, escopo de amostra). Só `admin`. Motivo obrigatório; auditoria na mesma transação.
- `mentionableCharacteristics`: só característica confirmada e fora do escopo de amostra (R10.6 + errata).
- Testes: `tests/catalog.test.mjs` (8 casos). Nenhum NCM/HS foi cadastrado nos seeds: os códigos reais dependem de fonte que Rogério informar.

## P1-T8 — Parâmetros tipados

- `src/parameter-registry.js`: registro de 18 parâmetros editáveis com escopo e tipo (número, inteiro, lista de raios, rampa, intervalo, janela HH:MM + dias, fuso IANA). Relações validadas: raio inicial dentro da lista; limite de subida de degrau abaixo do limite de parada.
- Nenhum valor padrão no código: `send_window`, `send_timezone`, `period_default_months` (D1), `country_list_refresh_day` e `campaign_review_days` continuam ausentes até decisão (R7.1.1). `open_tracking_enabled` não é editável (K5 depende de T1/T11).
- `GET /api/parameters` devolve também `definitions` (rótulo, escopo, quem depende, escopos configurados) para a interface exibir pendências.
- Testes: `tests/parameters.test.mjs` (7 casos).

## P1-T9 — Campanhas: ICP e declarações versionados

- `PUT /api/campaigns/:id/icp`: edição com versão esperada; campanha sobe de versão; auditoria com ICP anterior e novo. Porte só `medium`/`medium_plus` (K1).
- `POST /api/campaigns/:id/declarations/:declId/revoke` (gestores, motivo obrigatório) e `GET /api/campaigns/:id/declarations` (histórico com revogadas).
- Limite de 2 commodities ativas por mercado continua atômico em SQL; variantes da mesma commodity não ocupam vaga nova.
- Interface: tela de detalhe da campanha com ICP, histórico de declarações, edição do ICP, aprovação e revogação.
- Testes: `tests/campaigns.test.mjs` (5 casos) e o teste de interface.

## P1-T11 — Interface Talhão da fundação

- Catálogo: ficha do produto (identidade, códigos, características) e formulários de admin (identidade, código, característica, remoção de código com motivo).
- Parâmetros: lista pelas definições do registro, com "Pendente" quando não há valor aprovado; formulário com valor JSON tipado.
- Campanhas: detalhe com ICP e declarações (P1-T9).
- Fontes Barlow Condensed, Roboto e IBM Plex Mono servidas do próprio site (OFL 1.1, `@fontsource` 5.3.0; licenças em `public/fonts/LICENSE-*.txt`); `validate-site` confere arquivos e licenças.
- Teste de interface (`npm run test:ui`, Playwright 1.x fora do projeto + Chrome da máquina): cadastro, demanda, gate, catálogo, parâmetros pendentes, edição de ICP, 7 telas e viewport de 390 px sem erros de JS. `npm run check`: 107 testes + 2 workerd/D1.

## P2-T1 — Esquema do piloto nacional

- `0007_piloto_nacional.sql` (a numeração real substitui o "0006" citado no aceite): municípios com fonte/versão; setor→CNAE sem seed; `companies.cnpj_root`; unidades com precisão geográfica; perfil comprador por empresa/unidade/produto; contatos com papel, hash do e-mail e validação com validade; buscas versionadas com partições com lease e candidatos; fichas → versões imutáveis → mensagens com `message_sha256` → aprovação por destinatário e canal; outbox com lease/token; `sender_state` para coordenação por remetente; canais `planned`; respostas IMAP com correlação explícita; tarefas com dono; reuniões; OpenClaw.
- Gatilhos: versão e mensagens da ficha imutáveis; `indeterminate` só sai com resolução registrada (autor e motivo); `accepted` é final; isolamento por tenant nas referências novas; `enabled` exige evidência.
- Testes: `tests/migration-pilot.test.mjs` (6 casos, incluindo banco preenchido antes da 0007); workerd/D1 aplica todas as migrações; banco local migrado (backup antes).

## P2-T2 — Municípios e distância

- Fonte oficial versionada: `scripts/gen-municipios-sql.mjs` gera `0008_seed_municipios.sql` das APIs do IBGE (localidades v1 para nome/UF; malhas v3 para centroide, retângulo envolvente e área), versão `ibge-api-v3-malhas@2026-09-23`, 5.570 municípios. A base `kelvins/municipios-brasileiros` do plano foi descartada: não informa a origem das coordenadas.
- Boa Esperança do Norte/MT (5101837) não tem malha oficial na data: fica fora e registrado no cabeçalho da migração; busca com origem nela responde 422 em vez de coordenada inventada.
- `src/geo.js`: Haversine; municípios com alguma parte dentro do raio pelo retângulo do IBGE (R11.7); classificação: endereço decide pela distância; centroide só vira `confirmed`/`outside` quando o município inteiro está de um lado do raio, senão `estimated`; sem coordenada, `unknown`. Substitui a margem arbitrária de 30 km do plano.
- Efeito de custo registrado: raio de 5 km em Sertãozinho alcança 5 municípios pela borda (mais partições na Casa dos Dados).
- Testes: `tests/geo.test.mjs` (6 casos); suíte 119/119; workerd/D1 aplica a migração de 1 MB.

## P2-T3 — Casa dos Dados e setores usuários

- Contrato lido na documentação oficial (llms.txt → "Pesquisa Avançada de empresas" v5 e esquemas, 2026-09-23). Confirmados: filtros `uf` e `municipio` (nome sem acento em minúsculas), `limite` ≤ 1000, `pagina`, `mei.excluir_optante`; 403 = sem saldo. Achados que o plano não previa: **sem `?tipo_resultado=completo` a resposta não traz endereço**; a resposta **não traz CNAE nem marca de MEI**; traz o quadro societário com nome/CPF de sócios, que o adaptador descarta.
- `src/adapters/casadosdados.js` + `src/adapters/errors.js`: esquema inválido, página incompleta, filtro de município não aplicado, HTML no lugar de JSON, 429/5xx/timeout, 401 e 403 viram erros tipados; nunca lista vazia. Chave só no cabeçalho, fora das mensagens.
- `src/sectors.js` + rotas `/api/sectors`: setor usuário → CNAE (7 dígitos, fonte obrigatória, só admin, auditado). Nada semeado: a lista é decisão de Rogério; setor sem CNAE bloqueia a busca.
- Testes: `tests/casadosdados.test.mjs` (7 casos, fixture na estrutura do esquema oficial).
- **Depende de validação externa:** chamada real com chave e saldo; consumo de saldo por página/resultado e limite de requisições não documentados (medir com o endpoint de saldo na P2-T17).

## P2-T4 — Buscas nacionais versionadas e particionadas

- `src/search.js`, `src/queue.js`, `0009_particoes_por_uf.sql`. Busca exige só campanha nacional ativa (commodity), cidade de origem e raio da lista permitida; nenhum fornecedor é criado (AT15/AT16). Mesma requisição no mesmo dia reaproveita a busca; outro raio cria nova versão com `parent_search_id` e a anterior fica intacta (AT37). Origem e fontes registradas (`source_versions_json`).
- Partições: grupos de até 25 municípios da mesma UF (o filtro `municipio` da Casa dos Dados aceita lista) ou a UF inteira quando todo o estado está no raio. Custo mínimo por busca a partir de Sertãozinho (chamadas antes de páginas extras): 5 km → 1; 100 km → 6; 200 km → 14; 500 km → 59; 1.000 km → 78; 1.500 km → 64 (antes do agrupamento: 1.275 a 1.401).
- Execução: lease atômico no D1 com token de cerca; mensagem repetida ou concorrente não reprocessa; nova tentativa com atraso (`delaySeconds`) até 3 vezes; página seguinte criada de forma idempotente. Sem saldo ou chave recusada encerra as partições pendentes sem gastar chamadas. Fim: `complete`, `partial` com os lugares sem resultado e o motivo (AT67), ou `failed`.
- Empresas por raiz de CNPJ (duas filiais = uma empresa, duas unidades); nome igual com outra raiz não funde (R1.1.4). Endereço já geocodificado não é rebaixado para centroide.
- Candidatos paginados no SQL, ordem por ICP (perfil registrado ou provisório pelo porte, marcado) ou distância com desconhecido no fim.
- Testes: `tests/search.test.mjs` (11 casos). Banco local: 0009 aplicada (versão final reaplicada só no banco de desenvolvimento, sem dados de busca).
- **Depende de validação externa:** limite de nomes por `municipio[]` aceito pela API (usado 25) e consumo de saldo por consulta, na chamada real (P2-T17).

## P2-T5 — Geocodificação (LocationIQ)

- Contrato conferido na documentação (forward geocoding e tabela de erros, 2026-09-23): 404 "Unable to geocode" = não encontrado; 429 por segundo/minuto/dia; 403 serviço não habilitado ou acesso restrito.
- `src/adapters/locationiq.js`, `src/geocoding.js`, `0010_geocode_cache.sql`: só unidades sem endereço preciso e com logradouro; cache por SHA-256 de fonte + endereço normalizado (inclusive "não encontrado"); resposta no nível da cidade continua centroide; coordenada fora do Brasil é erro. Plano `paid` grava a coordenada e recalcula distância e situação no raio em todas as buscas da unidade; plano gratuito (ou sem `LOCATIONIQ_PLAN`) só usa o resultado na hora e guarda o cache por 48 h, conforme o direito de armazenamento da página de preços.
- Busca com raio de até 5 km enfileira a geocodificação de todas as unidades encontradas (Fase 4 §7.6); acima, `POST /api/units/:id/geocode` sob demanda. Fila: erro definitivo do provedor é registrado e descartado; temporário volta à fila.
- Testes: `tests/geocoding.test.mjs` (5 casos).
- **Depende de validação externa:** chave e plano contratados (G9 decidiu plano pago), limites reais da conta.

## P2-T6 — Empresas, unidades, perfil comprador, ICP e contatos

- `0011_perfil_comprador.sql`, `src/profiles.js`, mudanças em `src/companies.js` e rotas `/api/companies/:id/profiles`, `PATCH /api/profiles/:id`, `PATCH /api/contacts/:id`.
- CNPJ manual grava a raiz; outra empresa com a mesma raiz é recusada com o id da existente (unidades pela busca). Ficha da empresa mostra unidades e perfis.
- Perfil por empresa + unidade (opcional) + produto (R14.1). `final_consumer_confirmed` exige evidência empresarial válida da própria empresa e da mesma commodity, ou confirmação direta de demanda; evidência de mercado nunca comprova compra (R14.2).
- ICP determinístico (K1/K3): trader → fora; gigante (marcação manual) → fora; porte Receita 01/03 → fora por porte; 05 → no ICP; sem porte → pendente. Ficha: trader só com exceção de gestor com motivo (R14.7); gigante só com relacionamento registrado com autor e data (R14.6); porte desconhecido só com "qualificar o porte" como objetivo da ligação (R14.8).
- Contatos: papel na prospecção (R15.1), hash HMAC do e-mail, validação `pending`, sinal de supressão no cadastro (R2.1.2), fuso IANA validado, sinal de CEO sem relacionamento e de cargo de operação/RH/logística (R15.6). Dados pessoais continuam cifrados.
- Política da fila alinhada ao teste existente da revisão: tipo desconhecido volta à fila (e vai para a DLQ), nunca é confirmado.
- Testes: `tests/profiles.test.mjs` (7 casos); suíte 150/150.

## P2-T7 — Validação de e-mail (Snov.io)

- Contrato conferido na documentação (`https://snov.io/api`, 2026-09-23): token OAuth `client_credentials` (3.600 s, Bearer); `POST /v2/email-verification/start` com até 10 `emails[]` → `task_hash`; `GET /v2/email-verification/result` → `completed`/`in_progress` (e `not_enough_credits`); `smtp_status` valid/not_valid/unknown com `unknown_status_reason` (catchall, banned); limite de 60 requisições/min. O custo em créditos da verificação **não aparece na página** (o "1 crédito" do levantamento anterior não foi confirmado); o sistema conta chamadas por tarefa (`api_calls`).
- `0012_validacao_email.sql`, `src/adapters/snov.js`, `src/email-validation.js`, rotas `POST /api/contacts/:id/validate-email` e `POST /api/companies/:id/validate-emails` (até 10 por tarefa, uma chamada para vários contatos). Token reaproveitado em KV.
- Estados: `pending`, `valid`, `not_valid`, `unknown`, `catchall`, `error`. Só `valid` confirma (G11); formato válido nunca confirma. Prazo: `email_validation_max_age_days:email` (parâmetro novo, sem valor padrão; sem ele a validade fica sem prazo e a interface deve mostrar). Consulta do resultado pela fila com intervalo crescente e no máximo 8 tentativas; depois, `error` registrado. Contato suprimido não é enviado ao provedor. Créditos esgotados viram falha registrada.
- Testes: `tests/email-validation.test.mjs` (5 casos).
- **Depende de validação externa:** credenciais, custo real por verificação e comportamento com endereços internos (P2-T17).

## P2-T8 — Modelos da `/prospeccao-vendas` e revisor PV

- **Bloqueio resolvido nesta máquina:** a skill original está em `~/.claude/skills/prospeccao-vendas/`, com `SKILL.md` de SHA-256 `33bd093f5dcb87a7d4aa51d31597c6d6ddfc637097693e3830a38f9b219f9dd8`, igual ao do T12.
- `src/templates/prospeccao-vendas.js`: textos copiados de `references/scripts-abordagem.md` (E-mails 1, 2 e 4; LinkedIn; ligações L0/L1/L2), com `[SUA EMPRESA]` → EAG Agro e `[COMMODITY]` pelo nome do catálogo. Geração determinística, sem IA. Cadência da tabela de 2 semanas (e-mails nos dias 0, 4, 10 e 14; LinkedIn dia 2; ligações dias 3, 7, 8 e 11).
- Adaptações registradas para decisão de Rogério: **A-E3** texto do E-mail 3 e do influenciador (a skill não traz texto literal); **A-D14** break movido para a segunda da semana 3, porque a tabela da skill põe E-mail 3 e 4 em dias seguidos, contra a regra da própria skill e o R19.2 item 12 (vale o mais restritivo, T12); **A-K6** volume e prova social só com declaração aprovada; **A-PV4** frase de origem pela fonte registrada; **A-R19** assinatura com endereço físico e saída. O roteiro Level 2 do instrutor fala em "preço competitivo" no teste final: fica como guia de ligação, fora do PV7 dos textos automáticos.
- `src/review.js`: PV1–PV12 e R19.13 determinísticos, com achado por passo e destinatário. `scripts/check-skill.mjs` no `npm run check`: hash diferente da skill para a checagem (AT50); sem a skill na máquina (CI), só avisa.
- Amostras para Rogério (R17.6): `docs/implementation/AMOSTRAS-TEXTOS-PV.md` (gerado por `scripts/gen-amostras-pv.mjs`), revisor sem violações. Faltam a amostra interrompida antes do break (envio real) e a internacional em inglês (Plano 3).
- Regressão de higiene: `tests/source-hygiene.test.mjs` recusa caracteres de controle no código (uma edição automatizada tinha gravado backspace no lugar de `\b`; corrigido).
- Testes: `tests/review.test.mjs` (10 casos).

## P2-T9 — Fichas de aprovação

- `src/fichas.js`, `src/unsub-token.js`, rotas `/api/fichas` (criar, listar, ver, `versions`, `approve`, `defer`, `discard`).
- Criação confere: campanha disponível, identidade do produto, OpenClaw retirado (R25.3), perfil com permissão de ficha (K1/K3/R14.6–R14.8), fuso aprovado (R18.6), endereço físico configurado (R19.13), destinatários da empresa com papel válido, e-mail e fora da supressão, ao menos um decisor.
- Versão imutável: contexto congelado cifrado com hash; mensagens cifradas com `message_sha256` dos bytes exatos (assunto + corpo); relatório PV; hash da skill e versões dos modelos. Link de descadastro determinístico por versão + destinatário (HMAC), então o hash aprovado já inclui o link.
- Aprovação por destinatário e canal (errata): gestor envia o hash agregado que viu; conteúdo diferente → 409. Idempotente (AT26). Exige revisão sem violações (R17.3), campanha ativa e na mesma versão (R22.5), canal de e-mail além de `planned` (R26.2). Cria a outbox com as datas da cadência; mesmo e-mail em outra sequência ativa → `waiting_sequence` (R19.8). Pipeline da empresa não muda (AT39).
- Nova versão (edição de texto, troca de destinatários, regeneração): anterior marcada como substituída, aprovações invalidadas, envios não aceitos → `superseded`; na nova aprovação, as linhas substituídas são reaproveitadas e o passo já aceito fica intacto.
- Mudança comercial invalida aprovação e bloqueia envios pendentes (`approval_invalidated`): ICP da campanha, declaração aprovada ou revogada, papel do contato.
- Testes: `tests/fichas.test.mjs` (8 casos).

## P2-T12 — Descadastro público de um clique

- `src/unsubscribe.js`, rota `/u/:token` antes da autenticação e da checagem de origem; `wrangler.jsonc`: `/u/*` em `run_worker_first` e limitador `UNSUB_LIMITER` (20 por 60 s por token, conforme a doc de Rate Limiting). Build de teste (`wrangler deploy --dry-run`) confirmou o binding.
- Token HMAC da P2-T9 verificado em tempo constante; inválido → 404 genérico. `GET` só confirma (robôs de segurança abrem links); `POST` do botão ou one-click RFC 8058 suprime pelo hash do e-mail já existente (sem decifrar PII), cancela os envios futuros e as tarefas do contato, sem despedida (R21.6), idempotente (AT35). Página sem dado pessoal, com CSP própria restritiva (o Worker agora preserva CSP definida pela resposta), bilíngue.
- `docs/OPERACAO.md`: passo humano do Access (bypass só para `/u/*`), segredos e parâmetros do piloto, e a liberação dos adaptadores como portão humano (o `validate-deploy` recusa `queues`/`triggers`).
- Testes: `tests/unsubscribe.test.mjs` (5 casos).
- **Depende de validação externa:** aplicação do Access com bypass e teste sem login no domínio real.

## P2-T16 — Sanções pré-envio (parcial)

- `src/sanctions.js`, `complianceStatus` em `src/scores.js`, rotas `/api/sanctions/*`, `/api/companies/:id/screening`, `/api/screening-matches/:id/decisions`.
- Fontes: cadastro, listagem e ativação só pelo admin com motivo (a 0.3.1 já semeia OFAC SDN, CGU CEIS e CGU CNEP ativas). Importação por versão em lotes de até 300 registros (limite de 64 KB), com hash do arquivo oficial e contagem declarada; contagem diferente → versão `failed` (lista parcial nunca vale).
- Triagem contra a versão importada mais recente de **todas** as fontes ativas (errata item 5): nome normalizado (sem acento, pontuação e sufixo societário) → revisão (AT8); identificador oficial + país compatível → bloqueio (AT9). Decisão humana auditada (falso positivo, bloqueio confirmado, continuar revisando, alerta de integridade). Lista nova torna a triagem anterior desatualizada.
- `complianceStatus` para o pré-envio: `clear`, `review`, `blocked` ou `unavailable` (sem política, sem lista, sem triagem ou triagem vencida → nunca liberação; R19.3).
- Testes: `tests/sanctions.test.mjs` (7 casos).
- **Bloqueio:** política T11 (quais fontes e validade) e leitores dos arquivos oficiais de cada fonte escolhida (formatos OFAC/CGU). Até lá, nenhuma empresa passa no pré-envio.

## P2-T10 — Envio pela Hostinger (agendador, pré-envio, rampa, idempotência)

- `src/sending.js`, `src/adapters/mailbox.js` (`worker-mailer@1.2.1`, MIT, sem dependências; instalado com versão exata; importação dinâmica porque usa `cloudflare:sockets`), `src/timezone.js`, rotas `GET /api/sending/today` e `POST /api/sending/outbox/:id/resolve`, `scheduled` (5 min: `tick`; diário: `evaluateRamp`). O cron continua **fora** do `wrangler.jsonc` pelo portão do `validate-deploy`.
- Lease do remetente em D1 (`sender_state`) com token; no máximo um envio por execução; teto diário do remetente (soma dos mercados) pela rampa; intervalo aleatório entre o mínimo e o máximo do parâmetro; janela no fuso do destinatário.
- Pré-envio R19.2: supressão (cancela), pausas de operação/campanha/empresa/commodity, campanha e identidade do produto, OpenClaw, triagem de sanções (indisponível segura, AT28), aprovação vigente da versão corrente, e-mail validado e no prazo (AT52), canal habilitado ou teste interno só para `INTERNAL_TEST_RECIPIENTS` (R26.2), nenhum e-mail ao mesmo endereço no dia ou no dia anterior no fuso dele (AT53), data do passo.
- Texto enviado = texto aprovado: decifrado e conferido contra o hash da mensagem e da outbox antes do envio; diferença bloqueia (`content_mismatch`) (AT25). Cabeçalhos `Message-ID` estável, `List-Unsubscribe` e `List-Unsubscribe-Post` (R21.10).
- Resultado: aceito → contagem e próximo horário; 4xx → nova tentativa (até 3); 5xx → `perm_failed`, supressão por bounce e cancelamento do resto (R19.7); resposta não confirmada ou lease vencido → `indeterminate`, **nunca reenviado sem resolução humana** com evidência (gatilho no banco; AT27). Parada automática por hard bounce ≥ limite ou aviso do provedor cria pausa de operação; só a retomada da operação libera (AT69). Subida de degrau após 14 dias com bounce abaixo do limite.
- Harness do workerd: `cloudflare:*` externo no esbuild (como o wrangler). `wrangler deploy --dry-run`: 312 KiB.
- Testes: `tests/sending.test.mjs` (11 casos, com transporte SMTP falso; nenhum e-mail real enviado).
- **Depende de validação externa:** caixa Hostinger real (porta 465, autenticação), mensagens de erro reais do servidor para calibrar 4xx/5xx, teste interno de T1 (P2-T17).

## P2-T13 — Pausas e mudanças comerciais em todos os canais

- `src/restrictions.js` (motivos comuns a envio e tarefas manuais), pausa de commodity pausa as campanhas de todas as variantes (retomar exige reativar cada campanha, R22.3), `src/changes.js`: descarte de empresa (cancela envios, tarefas e fichas, mantém histórico, R23.4) e exclusão de dados pessoais do contato (apaga campos cifrados, mantém o hash para a supressão, auditoria sem PII, aviso sobre a janela de recuperação do D1; R23.5–R23.6). Retomada da operação limpa a parada automática.
- Testes: casos P2-T13 em `tests/sending.test.mjs`.

## P2-T11 — Respostas por IMAP e pausa por resposta

- **Desvio registrado da Fase 4:** em vez do `imapflow` (8 dependências, compatibilidade Node no Worker inteiro), um cliente IMAP só de leitura sobre `cloudflare:sockets` (`src/adapters/imap.js`: LOGIN, EXAMINE, UID SEARCH, UID FETCH `BODY.PEEK[]<0.262144>`, LOGOUT; RFC 9051) e um leitor MIME mínimo (`src/mime.js`: cabeçalhos com dobra e RFC 2047, text/plain em quoted-printable/base64, relatório RFC 3464). Nenhuma dependência nova. `EXAMINE` e `BODY.PEEK` não marcam mensagens como lidas.
- `src/inbound.js`, `0013_cursor_caixa.sql`, `GET /api/inbound` (sem corpo), `scheduled` de 5 min lê a caixa antes de enviar.
- Chave estável caixa + UIDVALIDITY + UID (duplicata não repete efeito); cursor com lease; UIDVALIDITY novo recomeça sem duplicar. `.eml` bruto só é guardado se houver R2 configurado.
- Classificação: bounce 5.x.x/4.x.x, alerta do provedor (Hostinger), resposta automática (Auto-Submitted, X-Autoreply, assunto de ausência), descadastro nas primeiras linhas escritas (citação ignorada; pt e en), humana, ilegível. Correlação: `In-Reply-To`/`References` com o Message-ID do envio; sem thread, pelo remetente com passo aceito nos últimos 60 dias; mais de uma empresa/commodity → `ambiguous` e todas pausadas com tarefa de revisão (errata item 7).
- Efeitos: humana, automática (B1 pendente) e ilegível pausam empresa + commodity em todos os passos, canais e contatos, suspendem ligações/LinkedIn e abrem tarefa (AT29, AT30, AT36); outra commodity da mesma empresa só recebe alerta (R20.5); "sair" suprime antes de tudo, sem despedida (AT31); pedido de preço traz a orientação fixa da skill (AT58); bounce 5.x.x suprime e cancela; alerta do provedor para a operação (R19.12). Nenhuma resposta automática é enviada.
- Testes: `tests/inbound.test.mjs` (11 casos) e helper `tests/helpers/pilot.mjs`. Suíte 208/208 + 2 workerd/D1.
- **Depende de validação externa:** login e leitura reais em `imap.hostinger.com:993`, formato real dos avisos da Hostinger e dos DSN.

## P2-T14 — Tarefas manuais, reuniões, retorno e linha do tempo

- `src/tasks.js`; rotas `GET /api/tasks`, `POST /api/tasks/:id/complete`, `POST /api/companies/:id/level0`, `POST /api/meetings`, `GET /api/companies/:id/timeline`, `GET /api/dashboard/funnel`.
- Aprovar o canal de ligação ou LinkedIn da ficha cria as tarefas com o roteiro congelado e as datas da cadência (dias 3, 7, 8 e 11 para ligações; 2 para LinkedIn), com dono. Roteiro com nome do contato gravado cifrado e decifrado só na listagem autenticada.
- Lista do dia: respostas e confirmações primeiro; ligações dos piores leads para os melhores (skill, R28.8); cada tarefa manual mostra os bloqueios das restrições comuns. Conclusão sempre humana; tarefa suspensa ou bloqueada (pausa, supressão, triagem) não conclui (errata item 6); as 3 perguntas da Level 2 ficam registradas com método e data (R3.1.5); volume em texto é recusado.
- Resposta suspende as ligações da empresa+commodity (AT65). Break aceito cria "retorno sugerido" no ciclo do ICP ou em 182 dias, sem sequência automática (R28.11, R17.7, AT56). Reunião cria confirmação para a manhã do dia (R28.10). Level 0 com o roteiro da skill quando não há e-mail do decisor (R28.6).
- Linha do tempo (auditoria, envios, respostas, tarefas, reuniões) e funil prospectadas → reuniões → negócios, sem dado pessoal.
- Testes: `tests/tasks.test.mjs` (5 casos).

## P2-T15 — Migração do OpenClaw (parcial)

- `src/openclaw.js`, rotas `/api/openclaw/*`, formato normalizado em `docs/OPERACAO.md`. Duas fases obrigatórias: todas as supressões primeiro (contatos antes disso → 409), depois empresas e contatos em lotes; dedup por raiz de CNPJ e hash do e-mail; sem CNPJ com nome existente → pendência, não fusão (R1.1.4). Relatório de conflitos (suprimido marcado ativo, e-mail em outra empresa, descadastrado fora da fase, sem CNPJ). Empresa `ativo` registra transferência pendente, que bloqueia ficha e envio até a retirada ser comprovada com evidência (R25.3, AT34). Reimportação não remove supressão; arquivo repetido (mesmo SHA-256) é recusado.
- Testes: `tests/openclaw.test.mjs` (3 casos).
- **Bloqueio:** exportação real do OpenClaw para escrever o conversor e o inventário do executor antigo para comprovar o corte.

## P2-T17 — Canais, teste interno de T1 e liberação (externo)

- `src/channels.js`, rotas `GET /api/channels` e `POST /api/channels/:canal/state` (só admin; `enabled` exige referência ao registro de T1; WhatsApp e LinkedIn não podem sair de `planned`). Testes: `tests/channels.test.mjs` (2 casos).
- Roteiro humano em `docs/eag-compass-t1-validacao.md` (pré-requisitos, 13 passos, seção de liberação). Estado: não iniciado. Nenhum envio real foi feito nesta sessão.

## P2-T18 — Telas do piloto

- `public/app.js`: telas **Radar** (busca por campanha e raio aprovado, versões, cobertura e nota de parcialidade, candidatos ordenados por ICP ou distância com base da distância explícita — centro do município é estimativa —, "tentar de novo" para parciais, setores → CNAE com cadastro pelo admin), **Fichas** (versões, achados do revisor PV, mensagens por destinatário e canal com nome e papel, aprovação por destinatário+canal enviando o hash das mensagens mostradas, envios da ficha, nova versão, adiar, descartar), **Envios** (estado do canal, degrau da rampa, teto do dia, próximo horário, parada automática, fila com motivo de bloqueio, resolução de indeterminado só pelo admin com evidência, respostas recebidas sem corpo) e **Tarefas** (roteiro, bloqueios das restrições comuns, resultado e as 3 perguntas da Level 2).
- Tela da empresa: unidades (CNPJ, município, precisão da localização, porte), perfil comprador e ICP por commodity com motivo do bloqueio da ficha, exceção de trader (aprovador), relacionamento com gigante, meta de porte na ligação, registro de perfil, validação de e-mails e geração de ficha (campanha + destinatários). Contato mostra papel, validação do e-mail e sinal de cargo fora do alvo.
- Nenhuma tela envia ou simula envio: o envio só acontece pelo cron com o canal liberado.
- Estados de erro e parcial: erro de carga mostra "Tentar novamente"; busca parcial mostra a cobertura; ficha com violação esconde o botão de aprovar.
- Teste: `tests/ui-smoke.mjs` ampliado com o cenário do piloto (Radar, Fichas, Envios, Tarefas, ficha aberta com aprovação e revisor, `send_log` vazio, 11 telas, 390 px sem rolagem horizontal, sem erro JS). `npm run check`: 218/218 + 2 workerd/D1.

## P3-T1 — Esquema da lista mensal e do internacional (parcial: D1/D2)

- `migrations/0014_internacional.sql` (numeração real; o plano chamava de 0009): `countries` (com `iso2` de tabela oficial e `source_version`), `country_mdic_codes`, `trade_list_versions`, `trade_list_status`, `trade_list_current` (com `revision` para CAS), `trade_list_jobs` (lease, fencing token, `next_attempt_at`, resultado por chave e hash — errata itens 4–6), `provider_budget` (reserva diária atômica — errata item 6), `trade_list_manual_refresh`, `country_analyses` (guarda as chaves R2 lidas, para a poda protegê-las — errata item 10), `commodity_selections`, `commercial_validations`, `company_conditions` (confirmada exige evidência; não encontrada exige nota); colunas `companies.size_*`, `campaigns.analysis_id/selection_id`. `contacts.timezone` já existia (0007).
- Parâmetros no registro tipado, **sem valor semeado** (R7.1.1): `agri_classification` (tipo `classification`), `trade_list_mdic_years`, `trade_list_comtrade_years`, `comtrade_calls_per_day`, `trade_list_retention_versions`, `international_enabled` (tipo `release`: liberar exige `evidenceRef` para `docs/…#…`). `period_default_months:international` e `country_list_refresh_day:international` já existiam.
- Testes: `tests/migration-international.test.mjs` (4 casos). Migrações aplicadas no D1 local após cópia em `eag-compass-backups/d1-local-20260924-090054`.
- **Portão humano:** Rogério aprova D1 (período padrão 12 meses) e D2 (`{"version":"sh-01-24@2026-09-23","chapters":["01",…,"24" sem "03"],"excluded":["03"]}`) e os valores de rotina propostos no Plano 3 (MDIC 2 anos, Comtrade 3 anos, 400 chamadas/dia, 3 versões guardadas). Sem eles a rotina mensal não começa.

## P3-T2 — Países com os códigos das duas fontes

- `scripts/gen-paises-sql.mjs` → `migrations/0015_seed_paises.sql` (gerado em 2026-09-24 das URLs oficiais; PAIS.csv `Last-Modified: Fri, 04 Sep 2026 18:06:01 GMT`). 250 países (Brasil e "Não Definido" fora); 32 só no MDIC (territórios, códigos históricos e Taiwan, que não declara à Comtrade); 0 só na Comtrade; 11 com mais de um código MDIC — ARE (Dubai), DEU (Alemanha Oriental), ESP (Alboran, Canárias), GBR (Jersey, Inglaterra, Antártico), GGY, KNA, MYS (Labuan), PNG, PRT (Madeira), UMI, USA (Johnston, Wake) — **para Rogério conferir**: as exportações do Brasil ao país somam todos os códigos.
- Nome do país: entrada do MDIC cujo ISO numérico é o M49 oficial, depois nome inglês igual ao da ONU, depois sem qualificador — a regra "menor código" escolhia Jersey para o Reino Unido e foi descartada.
- ISO-2 (para ligar às empresas e campanhas, que usam duas letras) vem de `Reporters.json` e, para quem não declara, de `partnerAreas.json` — nunca por truncamento (errata item 13). Sem ISO-2: ANT, CSK, GLP, GUF, PCZ, REU, SCG, VIR, YMD (históricos ou departamentos franceses); esses países não recebem campanha.
- Idioma `pt-BR`: AGO, CPV, GNB, MOZ, PRT, STP, TLS. Guiné Equatorial (CPLP) fica em inglês — a conferir por Rogério.
- Testes: `tests/countries.test.mjs` (5 casos: EUA 842 + 249/396/873, Alemanha 276 e não 280, acentos windows-1252, Reino Unido/Espanha pelo nome certo, cabeçalho diferente recusado, duas entradas ativas param a geração).
- **Risco para a T12 (comprovado):** `balanca.economia.gov.br` entrega só o certificado folha (sem o intermediário Sectigo "Public Server Authentication CA OV R36"); `openssl` retorna `Verify return code: 21` e o Node recusa (`UNABLE_TO_VERIFY_LEAF_SIGNATURE`) sem `--use-system-ca`. HTTP redireciona para HTTPS. Se o `fetch` do Worker também recusar, a fonte MDIC não funciona pelo Worker e o item volta à Fase 4 (Plano 3 T12 passo 4).

## P3-T3 — Arquivo completo do MDIC por pedaços

- `src/adapters/mdic-bulk.js`: `headYear` (tamanho, ETag, Last-Modified; 404 = ano não publicado), `chunkRanges` (8 MiB), `processChunk`, `linesOf`, `aggregate`, `loadNcmTable`.
- Errata item 1 (fronteira): pede-se o byte anterior ao início do pedaço; a linha em curso só é descartada quando esse byte não é LF. Última linha sem LF é lida; linha maior que a margem de 64 KB → erro `line_too_long` (nunca truncamento).
- Errata item 2 (versão consistente): cada pedaço exige 206, `Content-Range` com o intervalo pedido e o tamanho registrado, e ETag/Last-Modified iguais aos do início; diferença → `source_changed` (a rotina refaz o ano inteiro). Servidor que ignora Range → `range_unsupported` (o arquivo nunca é baixado inteiro).
- Errata item 3 (memória): o agregado de um pedaço real de 128 KB tinha ~600 chaves para ~1.950 linhas (o arquivo não é ordenado por país); estimativa para 8 MiB: ~36 mil chaves (~2 MB de JSON). `limits.cpu_ms` **não** foi alterado: sem medição no workerd não se presume que resolva algo (medir na T12).
- Métricas: `VL_FOB` e `KG_LIQUIDO` somados; `QT_ESTAT` vazio fica nulo (não vira zero). Só capítulos da classificação vigente, por prefixo de texto.
- Conexão cortada no meio do corpo → erro temporário (observado duas vezes na `NCM.csv` real: `TypeError: terminated`).
- Testes: `tests/mdic-bulk.test.mjs` (9 casos), incluindo a propriedade "soma dos pedaços = arquivo inteiro" para todos os tamanhos de pedaço de 1 byte ao arquivo inteiro, com LF, CRLF e sem LF final.
- **Leitura real (rede doméstica, 2026-09-24, só leitura):** `EXP_2026.csv` → 75.055.366 bytes, ETag `"4794106-65aac1ebd8ade"`, `Last-Modified: Fri, 04 Sep 2026 18:05:56 GMT`, 9 pedaços de 8 MiB; pedaços 0 e 1 de 128 KB lidos por Range (206) com cabeçalho conferido, 1.949 + 1.963 linhas, sem perda nem duplicação na fronteira. `NCM.csv` lida uma vez completa (açúcar 17011400 → SH6 170114, "Outros açúcares de cana"); nas outras duas tentativas a conexão caiu.
- **Depende de validação externa (T12):** leitura pelo Worker (certificado incompleto do servidor, ver P3-T2) e o tempo de CPU por pedaço no workerd.

## P3-T4 — Adaptador da Comtrade

- `src/adapters/comtrade.js`: `loadHsBlocks`, `availableYears`, `fetchImports`, `redact`.
- Chave (`COMTRADE_KEY`) no cabeçalho `Ocp-Apim-Subscription-Key` do gateway, nunca na URL (errata item 11); corpo bruto de falha nunca é registrado; `redact` cobre qualquer URL com `subscription-key`.
- Filtros de total pedidos explicitamente (`partner2Code=0`, `customsCode=C00`, `motCode=0`) e conferidos linha a linha; linha fora do filtro → `filter_not_applied`; duas linhas na mesma chave SH6×ano×origem → `ambiguous_totals` (nunca soma às cegas).
- `count` no limite de 100 mil → `truncated`; `count` diferente das linhas → `incomplete` (errata item 7). Zero declarado em `netWgt` é preservado com o indicador de estimativa; ausência fica nula.
- CIF marcado (`basis: "CIF"`); sem CIF, `primaryValue` com `basis: "primary"` — nunca rotulado FOB.
- Testes: `tests/comtrade.test.mjs` (7 casos).
- **Leitura real sem chave (2026-09-24):** `getDA/C/A/HS?reporterCode=276` → `{elapsedTime,count,data,error}`, `period` numérico, Alemanha com anos 1991–2025; China também respondeu. `HS.json` → 894 SH6 nos capítulos 01–24 sem o 03, em 3 blocos de 298 códigos (2.085 caracteres cada), igual a T6 §8.
- **Hipóteses a confirmar com a chave real (T12 passo 3):** `period` e `partnerCode` com lista; os valores de total de `partner2Code`/`customsCode`/`motCode`; cabeçalho da chave aceito; orçamento de 3 chamadas por país. Até lá é só fixture — não é validação do provedor.

## P3-T5 — Rotina mensal, versões e atualização manual

- `src/trade-list.js`; fila `trade_job` em `src/queue.js`; cron diário `17 2 * * *` chama `daily` (começa a versão do mês a partir de `country_list_refresh_day`, retoma a que está rodando e varre jobs) — não foi criado cron novo; rotas `GET /api/countries`, `GET /api/trade-list/versions`, `POST /api/trade-list/run` (admin, motivo; T12 passo 5), `POST /api/trade-list/refresh/:iso3` (admin, 1 por dia por país, R12.15), `POST /api/trade-list/versions/:id/resume` (admin, depois de corrigir a chave).
- Errata aplicada:
  - item 4: job adquirido por lease com token; tudo o que o job grava em D1 é condicionado ao próprio token no mesmo batch (fencing); resultados em chaves R2 determinísticas; mensagem duplicada ou lease perdido não altera totais (teste).
  - item 5: versão existente é retomada (jobs com `INSERT OR IGNORE` por chave única); transições derivadas do estado (`advance`), então queda entre criar a versão e os jobs, ou durante a consolidação, se recupera na próxima varredura (teste).
  - item 6: orçamento diário persistente (`provider_budget`, reserva atômica antes de cada chamada à Comtrade, inclusive HS.json e getDA); esgotado → `next_attempt_at` no dia seguinte, sem mensagem esperando na fila (teste com teto 5/dia em 4 dias).
  - item 2: arquivo do MDIC republicado no meio da leitura → geração nova do ano, pedaços antigos `superseded`, no máximo 3 gerações (teste).
  - item 9: atualização manual reaproveita o agregado MDIC vigente quando tamanho/ETag/Last-Modified não mudaram (nenhum pedaço relido — teste); senão relê o ano só para o país.
  - item 10: poda guarda as N versões mais novas e, das antigas, tudo o que `trade_list_current` ou `country_analyses` referencia (teste).
- Ponteiro por CAS monotônico (versão que começou antes nunca sobrescreve a mais nova); só avança para fonte completa (`purchase_identified`, `no_record`, `not_declared`). Falha → `data_unavailable` "não atualizada em <mês>", ponteiro anterior e objeto anterior preservados; `GET /api/countries` marca `*_stale` (teste AT72).
- MDIC: junção em 4 grupos de países (memória limitada a ~1/4 do agregado); CO_PAIS de um país somados; CO_PAIS sem país no cadastro anotado na versão. País sem código numa fonte → `data_unavailable` "país sem código nesta fonte" (não conta como falha).
- Comtrade sem chave → rotina da Comtrade bloqueada com motivo `no_key`, MDIC completa, versão `partial`.
- Auditoria: início e fechamento com contagens por estado, chamadas à Comtrade e jobs com falha (R13.5). Staging apagado ao fechar.
- Testes: `tests/trade-list.test.mjs` (10 casos) com `tests/helpers/trade.mjs` (R2 em memória com cursor estável, fontes simuladas, condutor da fila). Suíte: 253/253 + 2 workerd/D1.
- **Portões humanos:** bucket R2 e binding `FILES`, fila/DLQ e cron (bloqueados por `validate-deploy` até liberação); `COMTRADE_KEY`; parâmetros D1/D2 e da rotina. Nada disso foi criado nesta sessão.

## P3-T6 — Análise de país a partir da lista

- `src/country-analysis.js`; rotas `POST /api/country-analyses` (`{iso3, periodMonths?}`) e `GET /api/country-analyses/:id`.
- Lê só os objetos do R2 apontados por `trade_list_current` (teste com `fetch` global que falha se chamado — AT71); grava as versões e as chaves R2 usadas (a poda as protege) e o SHA-256 da parte vinda da lista; `GET` reproduz dos mesmos objetos e informa `reproduced` (R8.2, errata item 10). A correspondência com o catálogo fica fora do hash (muda com o cadastro).
- Por SH6, lado a lado e sem soma (AT74, R12.13): "Compras declaradas pelo país (CIF, anual)" com todas as origens, Brasil e parte do Brasil do mesmo ano e mesma base; "Exportações do Brasil (FOB, mensal)" na janela de N meses que termina no último mês publicado do arquivo, com as NCM de 8 dígitos como detalhe, última ocorrência e quantidade estatística por unidade (mais de uma unidade = `qtyInconsistent`, nunca somada).
- Parte do Brasil desconhecida (nula, com motivo) quando falta a linha de todas as origens ou a do Brasil, bases diferentes, ou total zero/ausente — nunca divisão infinita (errata item 8). Brasil declarado 0 → parte 0.
- Estados R12.6: `compra identificada`, `nenhum registro no período`, `dados indisponíveis`; país que não declara à Comtrade → "sem declaração do país à fonte"; país atrasado → "sem declaração do país desde <ano>" com o último ano e os anos guardados, medido contra o mês da versão (AT73); versão anterior à última rotina → "não atualizado em <mês>" (AT72).
- Catálogo: código `confirmed` destaca a correspondência; `pending` aparece só como pendente (AT22). Várias variantes na mesma linha não duplicam o agregado.
- Aviso literal de R1.4.2 na resposta. Nada é gravado em empresas, evidências, condições ou scores (AT23, teste).
- Período padrão exige `period_default_months:international` aprovado (D1) ou período explícito (1–60).
- Testes: `tests/country-analysis.test.mjs` (8 casos).

## P3-T7 — Seleção de commodities e campanhas

- `src/selections.js`; rotas `POST|GET /api/country-analyses/:id/selections` (gestores) e `POST /api/commercial-validations` (admin).
- Checagem de lista **no serviço** (errata item 12, R12.14, AT75): cada item só entra se **todas** as suas subposições SH6 estiverem na análise com compra identificada; a análise precisa ter ao menos uma fonte `compra identificada` e reproduzir o hash (lista não mudou).
- Seleção gravada antes das campanhas, no mesmo batch; cada item gera campanha `international` em rascunho com `country_code` = ISO-2 oficial, idioma do país, `analysis_id` e `selection_id` (R12.7, R12.8). País sem ISO-2 não recebe campanha.
- Item exige produto do catálogo (novo = cadastrar antes com identidade pendente). Validação comercial obrigatória quando o produto não está confirmado ou não corresponde à linha por código confirmado; sem `approved`, a ativação e a geração de ficha recusam com `commercial_validation_pending` (R12.9). Produto com identidade pendente não ativa mesmo validado (errata item 12).
- Trava comum `internationalGate` na ativação de campanha e na geração/aprovação de ficha: campanha internacional criada fora da seleção não ativa (`selection_required`).
- Aprovação de ficha internacional exige `international_enabled` com evidência (T12); ausência do parâmetro não libera.
- Limite de 2 commodities ativas por mercado reaproveitado do Plano 1 (terceira fica `waiting`; nacionais não contam — teste).
- Testes: `tests/selections.test.mjs` (7 casos).

## P3-T8 — Empresas no exterior e condições R12.10

- `src/foreign-companies.js`; rotas `POST /api/foreign-companies`, `PUT /api/companies/:id/conditions/:productId/:condition`, `PATCH /api/companies/:id/size`.
- Empresa só a partir de campanha internacional com seleção (R12.14); país pelo ISO-2 oficial da campanha. Mesmo registro no país = mesma empresa (só garante as condições da commodity); sem registro, nome normalizado igual (sem acentos e sufixos societários) → 409 `possible_duplicate` com os candidatos, e só cria com `confirmDistinct` — pendência, nunca fusão.
- Três condições nascem `pending`. `confirmed` exige evidência da mesma empresa, categoria diferente de `market` (dado de país nunca confirma — AT23, R1.4.3), `validation_status='valid'` e `metadata.supports` com o nome da condição (R13.4); `not_found` exige nota. Evidência de uma condição não confirma outra (teste).
- Porte no exterior por faixa com fonte (gestores): refaz o ICP dos perfis — médio/médio-mais → no ICP; pequena → fora; gigante → fora (relacionamento prévio como no Plano 2).
- Fuso do contato validado por `Intl` (já existia no `PATCH /api/contacts/:id`; teste com "Europe/Berlim").
- Camada 2: links de pesquisa montados (Google, LinkedIn), nunca executados; sem raspagem e sem fonte nominal paga (R13.7).
- Testes: `tests/foreign-companies.test.mjs` (6 casos).

## P3-T9 — Modelos em inglês e revisor PV em inglês (parcial: aprovação da tradução)

- `src/templates/prospeccao-vendas-en.js` (`pv-en-1.0.0`): tradução frase a frase dos blocos em português (E-mails 1–4, influenciador, LinkedIn, roteiros L1/L2 e Level 0), mesma cadência, passos, canais e objetivos (teste de estrutura idêntica). Assunto `<Commodity> supplier`; assinatura com endereço e `To stop receiving these messages, reply "unsubscribe" or use this link: <URL>`. A skill só diz que o internacional é "o mesmo processo, em inglês" — nada foi inventado além da tradução.
- A-EN1: prova social declarada (texto em português) não entra no texto em inglês. Nomes das commodities em inglês por termo de mercado; commodity sem nome (CSO) → ficha não é gerada.
- `src/review.js` bilíngue: regras por idioma, com as do Plano 3 para o inglês (PV1, PV7, PV9 — aceitando sigla como DDGS —, PV10, R19.13 com "unsubscribe"). PV12: ficha internacional exige a lacuna 🔴 de R28.15 registrada e, em inglês, a tradução aprovada.
- `src/fichas.js`: idioma da campanha escolhe modelo e revisor (Portugal e demais lusófonos em português); versão dos modelos gravada na ficha; nota da lacuna no snapshot.
- Correção no português: sigla preservada no nome da commodity ("DDGS", antes saía "dDGS").
- Portão de tradução: parâmetro `templates_en_approved` no escopo `pv-en-1.0.0` (tipo `release`, exige `evidenceRef`); sem ele, PV12 reprova e a ficha em inglês não é aprovada.
- `scripts/amostras-en.mjs` → `docs/implementation/AMOSTRAS-TEXTOS-EN.md` (português e inglês lado a lado, com as decisões a conferir).
- Testes: `tests/review-en.test.mjs` (7 casos: sequência padrão passa, estrutura igual à do português, AT24 "competitive price", AT55 "70% of manufacturers", PV10, volume sem declaração, PV12 sem lacuna ou sem aprovação, nomes e siglas).
- **Portão humano:** Rogério aprova a tradução lado a lado; só então o admin grava `templates_en_approved`.

## P3-T10 — Envio, respostas e descadastro no fuso e idioma do destinatário

- `src/sending.js`: janela `send_window:<mercado da campanha>` no fuso do destinatário; internacional só envia com `international_enabled` vigente (revogar segura envios já aprovados — `international_not_enabled`) e com fuso do contato (`timezone_pending`); "dia civil anterior" no fuso do contato (já existia); teto diário do remetente contado no dia de São Paulo e somando os dois mercados (teste). Feriados por país não são tratados (limitação declarada no plano).
- `src/fichas.js` (P3-T9/T10): ficha internacional exige fuso de cada destinatário (R18.6; já recusava na geração); nacional continua usando o fuso do mercado.
- `src/inbound.js`: pedido de preço em inglês inclui "proposal" e "presentation" (o resto — unsubscribe/remove me/stop/opt out/take me off, Automatic reply/Out of Office/OOO, price/pricing/quote/quotation/catalog — já existia).
- `src/unsubscribe.js`: todas as páginas de `/u/*` com a frase em inglês e botão "Confirmar descadastro · Unsubscribe"; sem dado pessoal.
- Testes: `tests/international-send.test.mjs` (6 casos de ponta a ponta com a campanha nascida de seleção: sem fuso não gera; ficha em inglês com lacuna e PV12 aguardando a tradução; internacional desligado não aprova (T12); liberado envia só às 10h de Tóquio e não às 22h; revogação segura o envio; Portugal em português; teto único somando mercados; respostas em inglês classificadas).

## P3-T11 — Interface Internacional e Lista mensal

- `public/app.js`: tela **Internacional** (`data-screen="internacional"`): aviso de R1.4.2 fixo; busca de país; estado das duas fontes com "não atualizado em <mês>"; "Analisar" cria a análise só da lista guardada; cadastro de importador de campanha internacional com os links de pesquisa montados (abertos só pela pessoa); painel "Análises, seleções e campanhas" (R24.1/R24.3 — o que cada análise originou).
- **Análise**: dois cartões (Compras declaradas pelo país — CIF, anual; Exportações do Brasil — FOB, mensal) com estado, versão, anos guardados, janela e "sem declaração desde"; tabela por SH6 lado a lado, sem coluna de soma; parte do Brasil em % ou "desconhecida (motivo)"; quantidade estatística inconsistente marcada; "No catálogo EAG" só para código confirmado, "código pendente" para pendente; só linhas com compra identificada têm caixa de seleção; "Escolher commodities" junta linhas do mesmo produto em um item e cria as campanhas (avisa validação comercial e espera da 3ª).
- **Lista mensal**: versões com contagens por estado e fonte, jobs, notas, bloqueio da Comtrade com "Retomar", chamadas do dia; admin roda a rotina do mês ou atualiza um país, sempre com motivo.
- **Empresa no exterior** (tela da empresa): condições R12.10 por commodity com estado e evidência, formulário que só lista evidências que não são de mercado; porte com fonte (gestores). `GET /api/companies/:id` passa a trazer `conditions`; `GET /api/country-analyses` lista as análises.
- Nome da subposição da Comtrade (HS.json oficial) guardado no objeto consolidado do país.
- Texto da tela Hoje atualizado para o estado real (antes dizia que nada estava implementado).
- `scripts/validate-site.mjs` exige `data-screen="internacional"`, `/api/country-analyses`, `/api/trade-list/versions` e `/api/foreign-companies` no `app.js` publicado.
- `tests/ui-smoke.mjs`: lista gerada com fontes simuladas → Internacional → busca "Alemanha" → análise com aviso e "parte do Brasil 30.0%" → seleção do café pela tela → campanha internacional com seleção e país DE → Lista mensal; 13 telas; Internacional sem rolagem horizontal em 390 px (a tabela rola dentro da própria caixa); sem erro JS. Capturas em `review-output/` (ignorado pelo git).

## P2-T16 — Leitores dos arquivos oficiais (continuação, 2026-09-24)

- `src/sanctions-parsers.js`: CSV com aspas (RFC 4180, quebra de linha dentro de campo, aspas dobradas, marca de fim `\x1A`); `parseOfac` (SDN.CSV 12 colunas sem cabeçalho + ALT.CSV 5 colunas; `-0-` = nulo); `parseCgu` (CEIS/CNEP do Portal da Transparência, `;`, windows-1252, cabeçalho conferido por nome); `batches` (≤ 300 registros e < 60 KB por lote).
- `scripts/import-sanctions.mjs --list ofac|ceis|cnep --base <url>`: baixa o arquivo oficial (ou lê de `--dir`), calcula o SHA-256 do arquivo, lê o ZIP do Portal (um CSV, deflate), abre a versão com a contagem, envia os lotes e fecha; contagem diferente → versão `failed`. Produção: `CF_ACCESS_TOKEN=$(cloudflared access token -app=<url>)` (cookie `CF_Authorization` da sessão do admin; o Access exige e-mail, então token de serviço não serve).
- Decisões: número da OFAC (`ent_num`) fica em `raw`, nunca como identificador — OFAC casa por nome e vai para revisão; CNPJ de 14 dígitos da CGU é identificador oficial com país BR — casamento exato bloqueia (teste). Pessoas físicas ficam fora por padrão (a triagem é de empresas; PII aguarda T11) — `includeIndividuals` existe para quando a política decidir. Casamento é pelo CNPJ completo; casar pela raiz (filiais) fica para a política T11.
- **Leitura real (2026-09-24, só leitura, rede doméstica):** OFAC SDN.CSV 5.695.076 bytes / ALT.CSV 1.063.989 bytes → 19.391 registros, 11.857 não individuais (entidades, embarcações, aeronaves), 41 lotes, 0,7 s. CEIS `20260923_CEIS.zip` (CSV de 34 MB) → 23.734 sanções, 14.543 de pessoa jurídica (14.531 com CNPJ), 92 lotes, 3,6 s. CNEP `20260923_CNEP.zip` → 1.811 sanções, 1.783 PJ (1.771 com CNPJ), 11 lotes. Todas as linhas com a contagem de colunas esperada. **Nada foi importado em produção.**
- Testes: `tests/sanctions-parsers.test.mjs` (7 casos, incluindo importação pela API seguida de triagem: CNPJ exato → 2 bloqueios (CEIS e CNEP); nome da OFAC → 1 revisão; contagem divergente → versão falha).
- **Bloqueio restante:** política T11 (fontes exigidas, validade, pessoas físicas, raiz de CNPJ) e a execução da importação em produção pelo admin.

## P1-T3 — Conferência da conta Cloudflare (só leitura, 2026-09-24)

Inventário lido pela integração Cloudflare (apenas GET; nada criado, alterado ou apagado). Conta `Rogeriopalhari23@gmail.com's Account` (tipo `standard`), subdomínio workers.dev `rogeriopalhari23`.

| Recurso | Na conta | No `wrangler.jsonc` | Consequência |
| --- | --- | --- | --- |
| Worker | `eag-compass-production` (alterado em 2026-09-22) | `name: "eag-compass"` | Um deploy como está criaria **um segundo Worker**. Decidir: publicar sobre `eag-compass-production` ou aposentá-lo |
| D1 | `eag_compass` (`d6a5873b-f768-4516-96b8-1f865db8aaa4`, criado em 2026-09-22) | `eag-compass-db` com `LOCAL_REPLACE_AFTER_CREATE` | `db:migrate:remote` não acharia o banco (nome diferente) ou levaria a criar outro. O banco existente pode ter dados e migrações da 0.3.1 — **não foi lido** (leitura de dados de produção negada pela regra de permissões desta sessão) |
| Filas | `eag-sanctions-queue`, `eag-scores-queue` (da 0.3.1); nenhuma DLQ listada | nenhuma (portão do `validate-deploy`); o código usa um binding `ASYNC_QUEUE` | Decidir reaproveitar uma delas ou criar `eag-compass-async` + DLQ na liberação |
| R2 | **não habilitado** na conta ("Please enable R2 through the Cloudflare Dashboard") | não configurado | A lista mensal (P3-T5) precisa do R2 habilitado pelo painel e do binding `FILES` |
| Access (Zero Trust) | **não habilitado** | o Worker exige JWT do Access | Sem Access, a API em produção responde 401 para todos. Habilitar o Zero Trust e criar a aplicação para o hostname workers.dev, com Bypass só em `/u/*` |
| Zonas / domínio próprio | nenhuma | — | URL seria `eag-compass-production.rogeriopalhari23.workers.dev` (ou o nome escolhido) |
| KV | nenhum | nenhum (errata: lease/outbox em D1) | ok |
| Plano | não lido (a assinatura respondeu erro de autenticação ao token) | `limits` não usado | Filas existirem indica Workers Paid; confirmar no painel |

**Estado:** continua `external`. Próximos passos são de Rogério (decisões acima) antes de P1-T12: nome do Worker, banco (reaproveitar `eag_compass` depois de ler/copiar o conteúdo, ou criar novo), fila, habilitar R2 e Access.

- **Decisão de Rogério (2026-09-24):** publicar sobre `eag-compass-production` e reaproveitar o D1 `eag_compass`. `wrangler.jsonc` (produção) e `db:migrate:remote` atualizados; ambiente local mantido (`eag-compass-local`/`eag-compass-db`) para não perder o D1 local. `wrangler deploy --dry-run` lê o binding `DB → eag_compass`. Nada publicado.
- **Decisões de Rogério (2026-09-24):** endereço workers.dev atrás do Access; fila nova `eag-compass-async` + DLQ `eag-compass-dlq`. `workers_dev: true`; `scripts/validate-deploy.mjs` virou função testada (`tests/validate-deploy.test.mjs`, 3 casos) — aceita workers.dev ou rota (um só), exige Access e D1 real, segura fila/cron/R2; antes o portão sempre falhava ao ler o `wrangler.jsonc` por causa dos comentários. Blocos de fila/cron/R2 documentados em `docs/OPERACAO.md`, não aplicados.

## Aprovações de Rogério — 2026-09-24

- Canal: conversa no Claude Code. Mensagem "aprovado"; na confirmação pedida em seguida, Rogério marcou: "D1 e D2", "Valores da rotina mensal", "Tradução em inglês" e "Outra coisa" (sem texto — a esclarecer, nada registrado para ela).
- Registrado em `migrations/0016_parametros_internacional_aprovados.sql` (vigência 2026-09-24, motivo com autor e data): `period_default_months` 12 (D1); `agri_classification` `sh-01-24@2026-09-23`, capítulos 01–24 sem 03 (D2); `trade_list_mdic_years` 2; `trade_list_comtrade_years` 3; `comtrade_calls_per_day` 400; `trade_list_retention_versions` 3; `country_list_refresh_day` 10; `templates_en_approved` no escopo `pv-en-1.0.0` com `evidenceRef` para `docs/implementation/AMOSTRAS-TEXTOS-EN.md#aprovacao` (seção de aprovação preenchida pelo gerador, só para essa versão).
- Continuam sem valor (não aprovados): `international_enabled` (só depois de T12) e `send_window:international`.
- Testes ajustados ao novo estado: os cenários "sem aprovação vigente" agora encerram a vigência do parâmetro em vez de depender da ausência. Migração aplicada no D1 local após cópia em `eag-compass-backups/d1-local-20260924-112922`.
- P3-T1 e P3-T9 passam a `implemented`.

## P1-T2 — CI remoto (2026-09-24)

- Push de `v2-revisao-2` autorizado por Rogério e executado por ele (`git -c http.postBuffer=157286400 push -u origin v2-revisao-2`; a primeira tentativa caiu com HTTP 408). Workflow passou a incluir a branch (`96ccfda`).
- GitHub Actions, run 36021958011 (https://github.com/rogeriopalhari23-dotcom/EAG-Agro/actions/runs/36021958011), commit `96ccfda`: `npm ci` + `npm run check` — **ubuntu-latest: success** (15:41:04–15:41:34 UTC), **windows-latest: success** (15:41:05–15:42:07 UTC).

## Aprovação dos textos em português (R17.6) — 2026-09-24

- Rogério viu os textos na conversa e respondeu "ok"; na confirmação pedida, marcou "Sim, aprovo os textos" e, sobre o break no masculino, "Tirar o gênero da frase".
- Nova adaptação **A-G1**: "…outras prioridades no momento ou com projetos mais urgentes…" (antes "ou envolvido em projetos mais urgentes", literal da skill). Modelos passam a `pv-1.1.0`; fichas já geradas guardam a versão e o texto com que foram criadas. A tradução `pv-en-1.0.0` não muda (o inglês já é neutro).
- Registro em `docs/implementation/AMOSTRAS-TEXTOS-PV.md` (seção Aprovação, gerada só para `pv-1.1.0`) e no item 11 de `docs/eag-compass-t1-validacao.md`. Continua pendente a amostra "sequência interrompida antes do break", que depende do envio real (T1).

## Política de sanções T11 — decidida por Rogério em 2026-09-24

- Canal: conversa no Claude Code (quatro perguntas com as opções; respostas registradas aqui literalmente): listas "OFAC + CEIS + CNEP (Recomendado)"; validade "30 dias"; pessoas físicas "Não, só empresas (Recomendado)"; raiz de CNPJ "Raiz vai para revisão (Recomendado)".
- Aplicação: `migrations/0017_politica_sancoes.sql` (`sanctions_max_age_hours` = 720, vale para a idade de cada lista importada e da triagem; as três fontes ativas); pessoas físicas já ficam fora no `scripts/import-sanctions.mjs` (padrão); `src/sanctions.js`: outra unidade com a mesma raiz de CNPJ → resultado de revisão (registrado como `match_method='substring'`, o valor existente mais próximo — o CHECK da 0001 não tem valor próprio para raiz); CNPJ exato continua bloqueando.
- Consequência operacional: com 30 dias, cada lista precisa ser reimportada ao menos uma vez por mês; lista vencida deixa a triagem indisponível e segura o pré-envio (R19.3).
- Teste: `tests/sanctions-parsers.test.mjs` (filial da mesma raiz → 2 revisões, 0 bloqueio; empresa sem relação → nada; parâmetro 720 e três fontes ativas). Suíte 298 + 2. Migração aplicada no D1 local após cópia em `eag-compass-backups/d1-local-20260924-120332`.
- P2-T16 passa a `external`: falta só o admin rodar a importação das três listas em produção (`docs/OPERACAO.md`, seção Listas de sanções).

## P2-T15 — Busca dos dados do OpenClaw nesta máquina (2026-09-24)

- Autorizado por Rogério a ler `~/.openclaw` e `AppData/Local/EAG-OpenClaw-*` só para descobrir formato e local dos dados; lida apenas a estrutura (nomes, tamanhos e nomes de campos), nenhum conteúdo copiado.
- `~/.openclaw`: configuração da tela Claw3D (`claw3d/settings.json`), skills e o quadro de tarefas dos agentes (`claw3d/task-manager/tasks.json`, 128 tarefas com `title, status, source, channel, externalThreadId, history…`). **Não há empresas, contatos nem supressões.**
- `AppData/Local/EAG-OpenClaw-{AuthClean,Clean,DirectClean,Stable}`: perfis do navegador Edge usados para abrir a tela (cache, uso, estatísticas). **Sem dados de prospecção.**
- Indícios de que o OpenClaw em uso roda na VPS da Hostinger: chave `~/.ssh/eag_openclaw` e o guia de instalação na VPS em Downloads. A base de contatos e descadastros deve estar lá.
- **Bloqueio atualizado:** exportação feita na VPS (ou autorização de Rogério para leitura por SSH, só leitura) e inventário do que ainda roda no executor antigo para comprovar o corte.
- **Tentativa por SSH (2026-09-24, autorizada por Rogério, só leitura):** `srv1644560.hstgr.cloud` não resolve mais no DNS; o IP `2.24.78.149` (mesma chave ed25519 que o nome no `known_hosts`) apresentou **chave de host diferente** (`SHA256:zA4NvA5n8KMmxOVbyKdsgYdRn1I4LQjFREnM6y/1JX8`). Conexão recusada pela verificação estrita; nada foi executado nem lido no servidor e a checagem não foi contornada. Provável reinstalação/troca da VPS — Rogério confere a impressão digital no hPanel e se há backup do OpenClaw antigo.

## P1-T12 — Access configurado (2026-09-24)

- Rogério habilitou o Zero Trust no painel (time `quiet-bird-4d88`); R2 ainda não habilitado (só a lista mensal depende dele).
- Criado pela API, com autorização dele ("pronto" depois de "eu crio os dois apps de Access pela API"): provedor de login **One-time PIN** (`c8166e03-…`); aplicação **EAG Compass** (`5c5864c5-…`) em `eag-compass-production.rogeriopalhari23.workers.dev`, sessão de 24 h, só One-time PIN, política *Allow* para `rogeriopalhari23@gmail.com` (os outros três perfis entram quando Rogério informar os e-mails); aplicação **EAG Compass — descadastro público** (`5c87c934-…`) em `…/u`, política *Bypass — Everyone*.
- `wrangler.jsonc`: `ACCESS_TEAM_DOMAIN` = `https://quiet-bird-4d88.cloudflareaccess.com`, `ACCESS_AUD` = AUD da aplicação principal. `validate-deploy` passa (`workers.dev`); `wrangler deploy --dry-run` lê Access e o D1 `eag_compass`. **Nada publicado; banco remoto não migrado.**

## P1-T12 — Primeira publicação (2026-09-24, autorizada por Rogério)

- Autorização (mensagem de Rogério): consultar o D1 `eag_compass`; se vazio e compatível, aplicar 0001–0017, criar o admin `rogeriopalhari23@gmail.com` e publicar; sem contas fictícias; sem disparos comerciais.
- **Diagnóstico do banco antes:** só a tabela interna `_cf_KV` (12 KB), sem `d1_migrations` → vazio e compatível. Maior instrução das migrações: 75 KB (limite do D1: 100 KB).
- **Migrações aplicadas no remoto:** 0001 a 0017 (conferido em `d1_migrations`).
- **Usuários:** criado `user-rogerio-palhari` (`rogeriopalhari23@gmail.com`, admin, ativo). O usuário de sistema `system-admin` (`admin@local.eag`, criado pela migração 0002 da 0.3.1 e autor dos registros semeados) foi marcado **inativo** — não apagado, porque é referenciado pelos seeds; não consegue entrar (Access só libera o e-mail de Rogério e o login local está desligado). As duas ações estão no `audit_log`.
- **Segredos:** `PII_ENCRYPTION_KEY` e `UNSUB_TOKEN_KEY` gerados aleatoriamente (32 bytes) e enviados ao Worker sem exibição; cópia de segurança em `C:\Users\Roger\eag-compass-backups\segredos-producao-2026-09-24.txt` (fora do repositório; Rogério guarda num gerenciador de senhas e apaga o arquivo). Nenhum segredo de provedor (Hostinger, Snov, Casa dos Dados, LocationIQ, Comtrade) foi configurado.
- **Publicação:** `wrangler deploy` → `https://eag-compass-production.rogeriopalhari23.workers.dev`, versão `efaddf90-5ea6-44bf-85ef-66a7993603a5`; bindings: D1 `eag_compass`, rate limit do descadastro, assets, variáveis de produção com Access. Sem fila, cron nem R2 (portão).
- **Verificações sem login:** `/`, `/api/health`, `/api/session`, `/api/companies`, `/app.js`, `/uxyz`, `/api/u/x` → 302 para `quiet-bird-4d88.cloudflareaccess.com` (Access). `/u/<token inválido>` GET e POST de um clique → 404 com a página "Link inválido ou expirado." servida pelo Worker, sem login; `/u` e `/u/` → 404 vazio. Tentativas de travessia (`/u/../api/session`, `/u/%2e%2e/api/session`, `/u/x/../../api/health`) → Access; `/u/..%2fapi%2fsession` e `/u//api/session` → tratados como token de descadastro (404), nunca chegam à API. Cabeçalhos da página pública: `Cache-Control: no-store`, `x-robots-tag: noindex`, CSP `default-src 'none'`, `frame-ancestors 'none'`, `referrer-policy: no-referrer`, HSTS, `nosniff`.
- **Pendente de Rogério:** entrar pelo Access (código enviado ao e-mail) e confirmar que a tela abre como administrador. Nenhum e-mail comercial foi enviado; o canal de e-mail segue `planned`.
- **Login confirmado (2026-09-24):** log do Access mostra `rogeriopalhari23@gmail.com` com `login` permitido às 18:43 e 18:48 UTC no app do Compass; Rogério respondeu "feito" à instrução de entrar e confirmar a tela como administrador.

## Execução autorizada de 2026-09-24 (tarde) — sanções, fila/cron, e-mail, perfis, domínio

**GitHub:** varredura antes do push — nenhum padrão de segredo nos 8 commits e os valores de `PII_ENCRYPTION_KEY`/`UNSUB_TOKEN_KEY` com 0 ocorrências no histórico e nos arquivos; push `96ccfda..cef9772` sem força; CI verde (run 36046577955).

**P2-T16 — importação em produção:** sessão do Access obtida com `cloudflared access login` (Rogério digitou o código do e-mail); `/api/session` → admin, `production`. `scripts/import-sanctions.mjs` (token lido do cache, nunca exibido):

| Fonte | Arquivo | Registros no arquivo | Importados (empresas) | Versão | Hash |
| --- | --- | --- | --- | --- | --- |
| OFAC SDN | SDN.CSV+ALT.CSV de 2026-09-24 | 19.391 | 11.857 (23.317 aliases) | `00e702fc…` | `37a0f224cbd4…` |
| CGU CEIS | `20260924_CEIS` | 23.684 | 14.503 (32.150 aliases; 9.572 CNPJs distintos) | `279f05dc…` | `65e2623702ba…` |
| CGU CNEP | `20260924_CNEP` | 1.811 | 1.783 (3.866 aliases; 1.007 CNPJs distintos) | `9b743870…` | `986cb26eb9f4…` |

- Persistência conferida no D1 (`record_count` = entradas; `import_status='imported'`). Duplicatas: a mesma empresa pode ter várias sanções — cada uma fica como registro próprio; a triagem agrupa por empresa.
- Falha: o Portal mantém só o arquivo do último dia (o de 23/09 passou a 403); o script agora tenta o dia de hoje e o de ontem em Brasília. Lista incompleta vira versão `failed` (teste).
- Triagem controlada com as consultas do próprio código, só leitura, sem criar empresas em produção: CNPJ exato `00000113000197` → 2 sanções CEIS (**bloqueio**); outra unidade da raiz `00000113` → 2 (**revisão**); CNPJ sem relação → 0; nome repetido em 5 CNPJs diferentes ("TRANSCOPS") → casamento só por nome (**revisão**, nunca bloqueio). Listas vencidas (> 720 h) ou ausentes → triagem indisponível e pré-envio segurado (testes).
- Próxima importação obrigatória: até 2026-10-24.

**Fila e cron:** filas `eag-compass-async` e `eag-compass-dlq` criadas (a DLQ pelo wrangler, a principal pela API depois de o wrangler parar numa pergunta interativa; nenhum arquivo alterado por ele). `wrangler.jsonc` com produtor/consumidor (5 tentativas, lote 10, DLQ) e crons `*/5 * * * *` e `17 2 * * *`; `validate-deploy` agora exige DLQ, limite de tentativas e só os crons aprovados (R2 continua barrado). Antes de publicar: produção sem outbox, fichas nem campanhas ativas; canal `planned`; teste novo do cron sem credenciais (não envia, não quebra, sem R2 não cria versão). Publicado (versão `edbee7ad…`); consumidor = Worker, DLQ `eag-compass-dlq`, 5 tentativas. Verificação: `ping` processado e confirmado uma vez; tipo desconhecido reprocessado até esgotar e **2 mensagens na DLQ** (métrica da fila); fila principal com 0; cron `*/5` executado às 19:45:47 UTC com `ok` (leitura de respostas registrou `auth`, esperado sem senha).

**E-mail (P2-T17):** encontrado nas fontes do projeto — remetente `rogeriopalhari@eagagro.com` (Spec R19.13), endereço físico "Al. Rio Negro, 503 — Alphaville Industrial, Barueri/SP" (`docs/eag-compass-perfil.md`, de eagagro.com/contato), servidores Hostinger SMTP 465 / IMAP 993 (`docs/eag-compass-pesquisa-tecnica.md`). Publicado como variáveis (versão `264820c3…`), com `INTERNAL_TEST_RECIPIENTS` só `rogeriopalhari23@gmail.com`. **Senha da caixa não existe em fonte autorizada** — T1 não executado; nenhum e-mail enviado.

**Perfis:** `tests/roles.test.mjs` (3 casos): matriz leitura/escrita/aprovação/admin para admin, gerente, vendedor e leitor; ativar campanha só admin/gerente; usuário inativo e e-mail desconhecido recusados. Usuários de teste só no banco de teste. Em produção, só o admin de Rogério.

**Recuperação:** Time Travel do D1 disponível (bookmark `0000000e-…-ba4b16395eb650dfad342f0f93930248`); não restaurado.

**Domínio `eagcompass.com`:** RDAP — registrador Hostinger, registrado e alterado em 2026-09-24, expira 2027-09-24, `client transfer prohibited`; DNS em `horizon/orbit.dns-parking.com`; só `www` → `2.57.91.91` (estacionamento), sem MX/TXT. Zona criada no Cloudflare (`5879e506…`, Free, `pending`, sem importar registros) com DNS `joyce.ns.cloudflare.com` e `yoxall.ns.cloudflare.com`. O Access recusou o novo domínio enquanto a zona não estiver ativa ("domain does not belong to zone"). Falta Rogério trocar os DNS no hPanel.

**Reconciliação:** P1-T12 volta a `partial` (quatro perfis e domínio próprio); P2-T16 → `implemented`. `ESTADO-DAS-42-TAREFAS.md` reescrito com implementação, publicação e validação operacional separadas.

## Reconciliação e verificações de 2026-09-25

**Divergência "site publicado" × "zona não ativou":** são endereços diferentes. O Compass está publicado em `eag-compass-production.rogeriopalhari23.workers.dev` (302 para o Access na raiz; `/u/<inválido>` → 404 sem login) — conferido hoje. O domínio próprio `eagcompass.com` é outra coisa: zona `5879e506…` no Cloudflare com status `pending`, `activated_on` nulo, sem registros e com DNS atribuídos `joyce.ns.cloudflare.com` / `yoxall.ns.cloudflare.com` (lidos hoje na própria zona); o registro .com (RDAP) e o DNS público (8.8.8.8 e 1.1.1.1) seguem em `horizon/orbit.dns-parking.com`, última alteração 2026-09-24 19:00 UTC; `https://eagcompass.com` serve a página "Parked Domain name on Hostinger DNS system". O Worker não tem domínio personalizado. Nenhum nameserver foi alterado.

**Caixa `rogeriopalhari@eagagro.com`:** provedor confirmado no DNS público — MX `mx1/mx2.hostinger.com`, SPF `include:_spf.mail.hostinger.com`, DKIM publicado (seletor `default`), DMARC `p=none`. `smtp.hostinger.com:465` e `imap.hostinger.com:993` respondem com TLS válido (certificado `hostinger.com`). O código usa exatamente SMTP 465 SSL e IMAP 993 SSL com o usuário completo da caixa. Observação: a zona DNS de `eagagro.com` está em servidores Cloudflare (`chloe/ed.ns.cloudflare.com`) de **outra conta** — não está na conta do Compass.

**Novo — estado das integrações e conferência da caixa sem envio:** `GET /api/integrations` (admin; só "configurado ou não", nunca valores) e `POST /api/integrations/mailbox/check` (admin; LOGIN + EXAMINE só leitura + LOGOUT, auditado; não lê, não marca e não envia). `src/adapters/imap.js` passou a ter sessão compartilhada. Testes `tests/integrations.test.mjs` (3). Publicado (versão `483dfaa3…`); rotas atrás do Access (302 sem login). Leitura em produção: senha da caixa **não configurada**; Snov, Casa dos Dados, LocationIQ e Comtrade **não configurados**; fila sim; R2 não; sanções OFAC/CEIS/CNEP vigentes (720 h); janela e fuso de envio **ausentes** (não aprovados).

**R2:** conferido de novo pela integração — continua desabilitado ("Please enable R2 through the Cloudflare Dashboard").

**Janela 09:00–17:00 America/Sao_Paulo — proposta, NÃO aprovada.** Efeito conforme o código (`src/sending.js`): a janela `send_window:national` é aplicada no fuso **do destinatário**; para contato nacional sem fuso próprio vale `send_timezone:national` (a proposta: America/Sao_Paulo), então Manaus (UTC−4) receberia entre 08:00 e 16:00 locais e o Acre (UTC−5) entre 07:00 e 15:00, a menos que o contato tenha fuso registrado. O Internacional **não** usa esse fuso: exige fuso por contato e usa `send_window:international` (hoje ausente → envio internacional parado com `window_missing`); se fosse 09:00–17:00, Berlim receberia entre 04:00 e 12:00 de Brasília e Tóquio entre 21:00 e 05:00 de Brasília. O teto diário conta o dia de Brasília e soma os dois mercados; o "dia civil anterior" é no fuso do destinatário; dias úteis segunda a sexta no dia local dele; feriados não tratados.

## 2026-09-25 — DNS de eagcompass.com, regra de horário e método da caixa

**Comparação DNS (antes de trocar os nameservers):** servidores autoritativos atuais (`horizon/orbit.dns-parking.com`, Hostinger, SOA serial `2026092403`): `A eagcompass.com → 2.57.91.91` (estacionamento), `CNAME www → eagcompass.com`, NS e SOA; **nenhum** MX, TXT/SPF, DKIM, DMARC, CAA, AAAA, SRV, `mail`, `autodiscover`. Zona Cloudflare `5879e506…`: `pending`, `activated_on` nulo, **0 registros**, DNS atribuídos `joyce.ns.cloudflare.com` e `yoxall.ns.cloudflare.com`. Conclusão: nenhum registro precisa ser recriado (os dois existentes só servem o estacionamento); o registro do Compass é criado ao ligar o domínio ao Worker; `www` vira redirecionamento. Opcional (não criado): MX nulo, SPF `-all` e DMARC `p=reject` para impedir falsificação de `@eagcompass.com`.

**Regra de horário aprovada por Rogério em 2026-09-25:** "09:00–17:00 no fuso horário confirmado do destinatário, nacional ou internacional. Sem fuso confirmado, mantenha o envio em espera." Registrada em `migrations/0018_janela_envio_aprovada.sql` (`send_window` nacional e internacional, `changed_by = user-rogerio-palhari`); dias **segunda a sexta** assumidos por "horário comercial" (Spec) e sinalizados para confirmação. Aplicada no D1 remoto (antes: nenhuma janela; bookmark de recuperação `000000d4-00000000-000050f1-0fa0ce4c8c0e865858335ab1d0506a0e`) e no local (após cópia de segurança).
- Código: `src/sending.js` deixa de usar o fuso do mercado — sem fuso no contato, o passo fica em espera (`timezone_pending`) nos dois mercados; `send_timezone:national` deixou de ser exigido. `src/fichas.js`: aprovação exige o fuso do destinatário (R18.6); a ficha nacional é gerada sem ele. `src/companies.js`: cadastro de contato aceita fuso (vazio = pendente; inválido recusado). Tela da empresa: campo de fuso no cadastro e botão "Confirmar/Alterar fuso" em cada contato.
- Testes: `tests/send-window.test.mjs` (5: parâmetros vigentes; nacional sem fuso espera mesmo às 10h de Brasília; Manaus 08:30 fora e 09:05 dentro; sábado não envia; fuso vazio/ inválido no cadastro), fixtures confirmam `America/Sao_Paulo`; teste de aprovação R18.6 reescrito. Suíte 311 + 2; UI smoke 13 telas. Publicado (versão `8a0f78c9…`); `/api/integrations` em produção mostra as duas janelas e nenhum fuso de mercado; canal `planned`.
- Nota: a primeira rodada do UI smoke falhou porque ainda esperava a janela "Pendente"; o deploy saiu antes da correção do teste (mudança só no teste, código publicado igual ao validado depois).

**Caixa `rogeriopalhari@eagagro.com` — provedor e autenticação:** Hostinger (MX `mx1/mx2.hostinger.com`, SPF Hostinger, DKIM `default`, DMARC `p=none`). Anúncio dos servidores, sem login: SMTP `smtp.hostinger.com:465` (TLS implícito) oferece `AUTH PLAIN LOGIN`; IMAP `imap.hostinger.com:993` (TLS) oferece `AUTH=PLAIN AUTH=LOGIN`. Método: usuário = endereço completo + senha da própria caixa (não a do hPanel), sem OAuth — o mesmo que o código usa. Nenhuma mensagem enviada.

## 2026-09-25 (tarde) — pendências operacionais

**Domínio `eagcompass.com`:** zona `pending`, DNS atribuídos `joyce.ns.cloudflare.com`/`yoxall.ns.cloudflare.com`; registro .com e DNS público seguem em `horizon/orbit.dns-parking.com` (sem mudança desde 2026-09-24 19:00 UTC); site = página de estacionamento da Hostinger. Sem acesso ao registrador (Hostinger) neste ambiente. **Pré-configurado na zona** (sem efeito até ativar): `AAAA www 100::` com proxy + regra de redirecionamento 301 `www.eagcompass.com` → `https://eagcompass.com` (caminho e query preservados); **domínio personalizado `eagcompass.com` ligado ao Worker** `eag-compass-production` (aceito com a zona pendente) e declarado no `wrangler.jsonc` (`routes` com `custom_domain`); `validate-deploy` aceita a transição workers.dev + domínio personalizado (nunca rota com curinga). Publicado (versões `35786b61…` e seguintes). **Não testado:** login e descadastro em `eagcompass.com` (dependem da ativação; o Access só aceita o hostname com a zona ativa). Até o Access cobrir o novo domínio, a API nele responde 401 (o Worker valida o token do Access).

**Caixa — bloqueio de plataforma encontrado (crítico):** teste novo `POST /api/integrations/mailbox/reach` (só saudação, sem login) a partir do Worker em produção → IMAP e SMTP: `proxy request failed, cannot connect to the specified address`. Causa confirmada: `smtp.hostinger.com` = 172.65.255.143 / `2606:4700:90::…` e `imap.hostinger.com` = 172.65.188.64 / `2606:4700:90::…` estão na faixa da Cloudflare (172.64.0.0/13, 2606:4700::/32), e a documentação oficial de Workers (Runtime APIs → TCP sockets) diz: "Outbound TCP sockets to Cloudflare IP ranges are blocked". Da máquina de Rogério os mesmos servidores respondem normalmente. **Consequência:** o Worker não consegue enviar pela Hostinger nem ler respostas por IMAP; `MAILBOX_PASSWORD` no Worker não resolveria. É o gatilho previsto na Spec ("T1 falhar em autenticação, recebimento ou correlação → canal alternativo"). Nenhum e-mail enviado. Decisão de arquitetura pendente com Rogério (opções em `docs/OPERACAO.md`).

**Método da caixa (confirmado no código):** SMTP `AUTH PLAIN` e IMAP `LOGIN` com `MAILBOX_USER` + `MAILBOX_PASSWORD` (senha da própria caixa), iguais ao que os servidores anunciam.

**Janela:** Rogério confirmou em 2026-09-25 "segunda a sexta, 09:00–17:00 no fuso horário confirmado de cada destinatário, para ambos os mercados; sem fuso confirmado, o envio aguarda" — igual ao já registrado na migração 0018 (dias úteis agora confirmados por ele, não mais presumidos). Testes de fronteira e horário de verão (`tests/send-window.test.mjs`, 20 casos numa tabela): 08:59/09:00/16:59/17:00 em São Paulo (fim exclusivo), sábado/domingo fora, Brasil sem horário de verão em novembro, Manaus e Rio Branco, Berlim antes/depois de 2026-03-29, Nova York antes/depois de 2026-11-01, Tóquio (segunda local = domingo UTC). Nenhuma campanha ativada.

**OpenClaw:** origem da impressão esperada = `~/.ssh/known_hosts` (conexões até maio/2026); as três chaves (ED25519, RSA, ECDSA) apresentadas hoje por `ssh-keyscan` diferem das registradas → padrão de reinstalação. Inventário do executor antigo e plano em `docs/implementation/OPENCLAW-RECONCILIACAO.md` (modo `internal_report_only`, todos os `EAG_ALLOW_*` falsos na cópia validada local; e-mail só de relatório). Sem conexão.

**Snov/Comtrade/R2:** Comtrade `getDA` (público) respondeu de verdade (Alemanha, 35 registros, 1991–2025); `data/v1/get` sem chave → 401 (exige `COMTRADE_KEY`, só a lista mensal). Snov: API alcançável, sem credencial → 400 (não é validação). R2: a API recusa habilitar ("enable R2 through the Cloudflare Dashboard") — ação no painel. Nenhuma dessas APIs foi declarada validada.

**Backup de segredos:** `C:\Users\Roger\eag-compass-backups\segredos-producao-2026-09-24.txt`, 336 bytes, permissões herdadas só para `SISTEMA`, `Administradores` e `ROGERIONOTE\Roger` (não lido). Script `scripts/conferir-backup-segredos.ps1` confere o gerenciador contra o arquivo sem exibir valores e só então mostra o comando de remoção.

## 2026-09-25 (noite) — R2 e Comtrade configurados por Rogério; T12 passo 4 pelo Worker

- Conferido pela API: R2 habilitado (sem buckets) e segredo `COMTRADE_KEY` presente no Worker. Criado o bucket privado `eag-compass-files` (ENAM, Standard); `wrangler.jsonc` com `r2_buckets` → binding `FILES`; `validate-deploy` aceita só esse bucket. Publicado (versões `29015592…`, `1ab5a573…`).
- **Termos da Comtrade (T12 passo 2):** página oficial "Policy on use and re-dissemination" — uso interno ("only for use by staff members of the institutional unit for the benefit of the unit") está entre os usos sem licença; o Compass é interno (só usuários da EAG atrás do Access; nenhum e-mail ou ficha leva os dados a terceiros). Guardar a lista é permitido.
- **Atualização real da Alemanha pelo Worker** (`POST /api/trade-list/refresh/DEU`, versão `2026-09-manual-DEU-608914c6`): `comtrade_ref` (HS.json) e `comtrade_da` (disponibilidade) **ok**; `comtrade:DEU:0` → **401 (chave recusada)**, rotina da Comtrade bloqueada (`comtrade_blocked='auth'`), blocos 1 e 2 em espera; `mdic_ref` → **HTTP 526** (certificado inválido na origem) em novas tentativas.
- Diagnóstico da chave sem expor valor (`GET /api/integrations` → `comtradeKeyShape`): **53 caracteres, não hexadecimal, sem espaço nas bordas** — chaves da Comtrade têm 32 caracteres hexadecimais; o valor gravado não é a chave primária da assinatura. O adaptador passou a usar a chave sem bordas (teste novo).
- **MDIC pelo Worker: bloqueado pelo certificado do servidor** (risco registrado em P3-T2): `balanca.economia.gov.br` não envia o intermediário Sectigo; o `fetch` do Worker não completa a cadeia e responde 526; não há CA personalizada no `fetch`. Conforme o Plano 3 T12 passo 4, o item volta à decisão: (a) coleta do MDIC fora do Worker (GitHub Actions mensal com o intermediário público anexado, gravando no R2/D1 com token de API) ou (b) execução mensal local pelo admin, enviando os agregados pela API do Compass com a sessão do Access. Nenhuma das duas aplicada.

## 2026-09-25 (noite) — MDIC 526: causa demonstrada e job mensal pelo GitHub (decisão "a" de Rogério)

**URL que falha pelo Worker:** `HEAD https://balanca.economia.gov.br/balanca/bd/comexstat-bd/ncm/EXP_2026.csv` (tarefa `mdic_ref` da versão `2026-09-manual-DEU-608914c6`) → **HTTP 526** (Cloudflare: certificado da origem inválido), repetido nas novas tentativas.

**Validação TLS (da máquina de Rogério, verificação sempre ligada):**
- O servidor envia **só o certificado folha**: `CN=*.economia.gov.br`, emissor `Sectigo Public Server Authentication CA OV R36`, válido até 2026-10-03, SHA-256 `70:69:83:47:…:98:04`. `openssl s_client` → `Verify return code: 21 (unable to verify the first certificate)`.
- O próprio certificado indica o intermediário (AIA): `http://crt.sectigo.com/SectigoPublicServerAuthenticationCAOVR36.crt` → SHA-256 `65:42:D1:76:BE:D5:0F:19:3C:0C:E2:97:AE:44:EC:D8:A0:A8:6B:EC:2E:DE:68:27:69:34:40:59:B4:E7:85:30`, válido até 2036-03-21, assinado por `Sectigo Public Server Authentication Root R46`, raiz presente na loja pública do Node (Mozilla).
- `openssl verify` da folha: só com as raízes → falha; com o intermediário como `-untrusted` + raízes → **OK**.
- Node (`https`): só raízes → `UNABLE_TO_VERIFY_LEAF_SIGNATURE`; raízes + intermediário → **HTTP 200**; **só o intermediário** (sem raízes) → `UNABLE_TO_GET_ISSUER_CERT` — o intermediário é elo, não âncora de confiança.

**Causa demonstrada:** configuração do servidor do MDIC (cadeia incompleta). Navegadores completam pelo AIA; o `fetch` do Worker não completa nem aceita CA personalizada, daí o 526. Não é bloqueio de rede nem certificado vencido/revogado.

**Solução aplicada (sem reduzir a segurança TLS):** `scripts/lib/mdic-tls.mjs` usa raízes públicas + o intermediário fixado em `certs/…ov-r36.pem`; a cada execução confere impressão SHA-256, validade e assinatura por raiz pública antes de baixar qualquer coisa (testes: certificado trocado, vencido e loja sem a raiz R46 → recusa). `scripts/mdic-job.mjs` lê e agrega com o mesmo código do Worker (`src/mdic-aggregate.js`, extraído de `mdicMerge`), grava no R2, confere hash e publica no D1 com `complete` por último. Worker com `MDIC_SOURCE=github` (não agenda mais `mdic_ref`; publicado, versão `c4d6847f…`). Workflow `.github/workflows/mdic-mensal.yml` (dias 10–12, 12:00 UTC; `contents: read`; segredos `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID` ainda não cadastrados). Testes `tests/mdic-job.test.mjs` (7); suíte 321 + 2.
- Primeira execução local falhou antes de ler o D1 (o `cmd` do Windows quebrou o SQL passado por `npx`); nada publicado. Corrigido chamando o wrangler direto pelo Node, sem shell.
- **Segunda execução real (DEU):** TLS conferido, D1 lido, 2026 pedaços 1–4 lidos; o pedaço 5 recebeu `ECONNRESET` nas 4 tentativas e o job parou com "FALHA: MDIC: sem resposta (falha de rede)" — **nada gravado no D1**, versão não criada (falha tratada demonstrada). Sondagem direta: resets ao acaso com pedaços de 8 MiB e de 2 MiB, sucesso na repetição (1 MiB em ~0,5 s; 8 MiB em ~10 s). Ajuste: até 8 tentativas por pedaço, espera 5/10/20/40/60 s (teste novo com 5 resets seguidos).
- **Correção sobre a chave da Comtrade:** a frase da entrada anterior "chaves da Comtrade têm 32 caracteres hexadecimais" não tem fonte oficial (é só o padrão do gerenciador de API usado pelo portal) e fica retirada. O único fato demonstrado é a recusa real: `data/v1/get` com o valor gravado → 401. A validação será por chamada real após Rogério regravar a chave.
- **Terceira execução real (DEU) — publicada:** `node scripts/mdic-job.mjs --iso3 DEU` → TLS conferido; 2026 e 2025 lidos inteiros (5 resets recuperados na 2ª tentativa); versão `2026-09-mdic-DEU-1790371550056` (`manual`, `complete`). D1: estado `purchase_identified`, último período `2026-08`, 2.882 linhas, ponteiro `trade_list_current` DEU/mdic revisão 1 com SHA-256 `c5b8154f…4c704f`, igual ao do objeto baixado do R2. Conteúdo: FOB, "exportações do Brasil", 483 NCMs, meses 2025-01..2026-08; FOB agro 2025 US$ 3,30 bi, 2026 (jan–ago) US$ 1,67 bi; maiores SH6: 090111 café não torrado, 230400 farelo de soja, 020714 pedaços de galo/galinha congelados, 020130 carne bovina desossada fresca, 240120 fumo. 4.496 agregados do arquivo inteiro têm CO_PAIS sem país no cadastro (contados na nota da versão, não somados a ninguém).
- **Leitura pelo Worker em produção:** `POST /api/country-analyses {"iso3":"DEU"}` (sessão do Access de Rogério) → 201, fonte MDIC da versão acima, "compra identificada", janela 2025-09..2026-08, 338 linhas, snapshot reproduzido; Comtrade "dados indisponíveis" (chave ainda recusada).

## 2026-09-27 — revisor PV reprovava ao acaso fichas corretas (corrigido antes de levar para main)

**Sintoma:** `npm run check` falhou uma vez em `tests/inbound.test.mjs` ("remetente ligado a duas empresas"): aprovação 409 `review_failed`; isolado, o teste passou 3/3. **Causa demonstrada:** as regras de conteúdo liam o texto com o link de descadastro, cujo token é base64url aleatório; entre dígitos, `-` ou `_`, o token forma por acaso siglas do catálogo (`CGM`, `CSO`, `CGF`, `UCO`) ou palavras vetadas, e PV2/PV7 reprovavam a ficha. Simulação com a sequência real e 200.000 tokens aleatórios: ~50 reprovações (~1 em 4.000 fichas), afetando também produção. **Correção** (`src/review.js`): regras de conteúdo leem o texto sem os links de descadastro da própria ficha; PV2 (só o próprio link) e R19.13 (link e endereço presentes) continuam no texto original. Mesma simulação depois: 0 reprovações. Teste novo em `tests/review.test.mjs` (falha sem a correção; sigla fora do link continua reprovando; link ausente continua reprovando R19.13). Suíte 323 + 2.

## 2026-09-27 — MDIC mensal pelo GitHub em produção (main)

- **main:** `origin/main` (`38eea61`, projeto inicial) era ancestral de `v2-revisao-2` → avanço rápido sem conflitos para `ddc865b`. O `deploy.yml` antigo da main (Node 18, `wrangler.toml` do protótipo) já tinha sido removido na branch e não roda mais. Workflows ativos: "Validate EAG Compass" e "MDIC mensal".
- **Execução manual** (Rogério cadastrou `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`): https://github.com/rogeriopalhari23-dotcom/EAG-Agro/actions/runs/36351899211 — `workflow_dispatch` em `ddc865b`, rotina mensal completa (sem país), 21:29–21:36 UTC, **success**. Testes do job no runner 8/8; TLS conferido (OV R36 ← Root R46); 2026 e 2025 lidos inteiros (24 pedaços, sem reset); segredos só como `***` no log e o ID da conta não aparece.
- **Resultado conferido no D1/R2 (não só pelos testes):** versão `2026-09-mdic` (`monthly`, `complete`), 250 países (229 com compra identificada, 21 sem registro), 250 ponteiros MDIC nessa versão, auditoria `trade_list.mdic_published` por `system-mdic-job`. Alemanha: ponteiro revisão 2 → `trade-src/2026-09-mdic/mdic/DEU.json`, SHA-256 `30c4cf6b…4b5542` igual ao objeto baixado do R2; estado `purchase_identified`, fonte `mdic`, FOB, "exportações do Brasil", meses 2025-01..2026-08, 2.882 linhas — **linhas idênticas** às da importação local de 25/09.
- **Agendamento:** `cron: '0 12 10-12 * *'` no arquivo da main (workflow `active`); próxima execução 2026-10-10 12:00 UTC (09:00 Brasília), com repescagem nos dias 11 e 12 que sai sem mexer se o mês já estiver `complete`.
- **Conferência no EAG Compass (produção, sessão do Access de Rogério):** `POST /api/country-analyses {"iso3":"DEU"}` → 201; Alemanha, fonte "Exportações do Brasil (FOB, mensal, visão do Brasil)", versão **`2026-09-mdic`**, "compra identificada", janela da análise 2025-09..2026-08 (12 meses, D1), 338 linhas, snapshot reproduzido. Comtrade "dados indisponíveis" (chave ainda recusada; integração **não** validada).

## 2026-09-27 — Comtrade: chamada real com a chave regravada por Rogério → 401 (integração NÃO validada)

Diagnóstico novo `POST /api/integrations/comtrade/check` (admin, auditado; devolve só códigos, mensagem do gateway com a chave mascarada — inclusive trechos testados —, metadados da consulta e o formato do valor; testes em `tests/integrations.test.mjs`). Publicado (versão `85475955…`). Execução real em produção (base `https://comtradeapi.un.org`):
- Consulta: `/data/v1/get/C/A/HS`, reporter 276 (Alemanha), partner 76 (Brasil), fluxo M, HS 090111, período 2024, `partner2Code=0`, `customsCode=C00`, `motCode=0`.
- Chave no cabeçalho `Ocp-Apim-Subscription-Key` (forma do Compass) → **401** "Access denied due to invalid subscription key. Make sure to provide a valid key for an active subscription."
- Chave na query `subscription-key` → **401**, mesma mensagem.
- Sem chave → 401 "Access denied due to **missing** subscription key" (o gateway reconhece que o valor é enviado nas duas formas).
- Mesmos parâmetros no endpoint público `/public/v1/preview/C/A/HS` → **200**, 1 registro: 2024, 276 Germany, 76 Brazil, M Import, 090111 "Coffee; not roasted or decaffeinated", CIF US$ 2.023.562.552, 502.695.236 kg — **endpoint e parâmetros corretos**.
- Formato do valor gravado (sem o valor): 53 caracteres, sem espaços nas bordas ou no meio, letras maiúsculas e minúsculas, dígitos e `_` — o mesmo comprimento do valor anterior.
- Conclusão demonstrada: endpoint, parâmetros e forma de autenticação estão corretos; o gateway recusa o valor como chave de uma assinatura ativa para esta API. Fonte oficial (https://uncomtrade.org/docs/api-subscription-keys/): a chave da API é emitida no **Developer Portal** (`comtradedeveloper.un.org`), aparece em `comtradedeveloper.un.org/profile` numa assinatura com estado "Active" → "Show keys"; para assinantes premium é gerada automaticamente depois do primeiro login no Developer Portal (com aviso por e-mail); usuários gratuitos assinam o produto "Free APIs". Hipótese a conferir por Rogério: o valor copiado vem de outra tela/credencial (ex.: conta do portal de dados Comtrade Plus) e não da chave primária da assinatura no Developer Portal, ou a assinatura ainda não está "Active". A versão `2026-09-manual-DEU-608914c6` **não** foi retomada (repetiria o 401 e consumiria cota); a análise da Alemanha segue com Comtrade "dados indisponíveis" e MDIC da versão `2026-09-mdic`.

## 2026-09-27 (noite) — Comtrade validada por chamada real; Alemanha com Comtrade e MDIC separados

- **Chave nova (gravada por Rogério; valor nunca exibido):** `POST /api/integrations/comtrade/check` → **200**, 1 registro: 2024, 276 Germany ← 76 Brazil, M Import, 090111 "Coffee; not roasted or decaffeinated", CIF US$ 2.023.562.552,46, 502.695.236 kg (endpoint `/data/v1/get/C/A/HS`, chave no cabeçalho `Ocp-Apim-Subscription-Key`).
- **Segundo defeito revelado pela chave válida:** retomada da versão `2026-09-manual-DEU-608914c6` → as 3 chamadas de dados falharam com **414**. Medição com a chave real (novo modo `{"cmdCount": n}` do diagnóstico, só código e tamanho): 298 códigos = 2.865 caracteres → 414 "Request URL exceeds maximum allowed length of 2000 characters"; 150 códigos = 1.533 caracteres → 200 (419 registros). O 401 anterior escondia o limite.
- **Correção:** `loadHsBlocks` passa a dimensionar os blocos pelo limite (`MAX_URL` 2000, orçamento de 1.650 caracteres para `cmdCode`) → 894 códigos em **5 blocos** de ~179 (maior URL ~1.800); `fetchImports` recusa URL acima de 2000 antes de chamar (não gasta cota). Efeito na cota: 5 chamadas de dados por país declarante em vez de 3. Jobs do MDIC de versões criadas antes de `MDIC_SOURCE=github` deixam de tentar pelo Worker (falha `superseded` só na versão; ponteiro do MDIC intocado). Testes novos em `tests/comtrade.test.mjs` e `tests/trade-list.test.mjs`; suíte 326 + 2. Publicado (versão `6c3be3f5…`).
- **Nova atualização manual da Alemanha** (`2026-09-manual-DEU-0d4ed1a4`, motivo registrado) → **complete**: HS.json, disponibilidade, 5 blocos e consolidação, todos na 1ª tentativa. Comtrade DEU: `purchase_identified`, anos declarados **2023–2025** (último 2025), 3.051 linhas, 738 SH6, origens mundo e Brasil, CIF, "importações declaradas pelo país"; ponteiro revisão 1, SHA-256 `4b4988b7…29f0b0bc` igual ao objeto do R2. Conferência cruzada: café 090111, 2024, Brasil = **US$ 2.023.562.552,46** no objeto = valor da chamada direta.
- **Análise no EAG Compass** (`POST /api/country-analyses {"iso3":"DEU"}` → 201, snapshot reproduzido, 738 linhas): Comtrade "Compras declaradas pelo país (CIF, anual, visão do importador)", versão `2026-09-manual-DEU-0d4ed1a4`, anos 2023–2025; MDIC "Exportações do Brasil (FOB, mensal, visão do Brasil)", versão `2026-09-mdic`, janela 2025-09..2026-08 — cada linha traz os dois blocos separados (ex.: 090111: Comtrade 2025 mundo US$ 6,50 bi, Brasil US$ 2,43 bi, 37,4%; MDIC 12 meses FOB US$ 2,09 bi).
- **Versão antiga `2026-09-manual-DEU-608914c6`:** retomada de novo só para a varredura (a varredura da lista mensal roda no cron diário 02:17 UTC) → job `mdic_ref` marcado `superseded` ("MDIC lido pelo workflow do GitHub"), versão fechada como `partial` às 23:02 UTC. Ponteiros da Alemanha conferidos depois: Comtrade `2026-09-manual-DEU-0d4ed1a4` (rev. 1), MDIC `2026-09-mdic` (rev. 2) — inalterados.

## 2026-09-27 (noite) — Radar Internacional: lista de países importadores, resumo curto e busca de pequenas e médias importadoras

**Decisão de Rogério (2026-09-27):** "Pequena entra nos dois mercados" — exceção P16/P17 (skill I3, K1) registrada na Constituição; Spec R14.3/R14.6 e T12 (K1) revisados. Pequeno porte (Receita `03`; exterior `small`) entra no ICP e pode ter ficha; micro/MEI (`01`; exterior `micro`) e gigante sem relacionamento continuam fora; trader só com exceção. Migração `0019` (coluna `size_class` com `micro`; porte-alvo da campanha aceita "pequeno ou maior"; perfis `out_small` de pequeno porte voltam ao ICP).

**Implementado e testado:**
- Lista básica de países importadores (`GET /api/radar/importers`, tela Radar Internacional): nome, commodities agrícolas de origem Brasil (até 5 SH6 de maior valor), período e fonte, MDIC e Comtrade lado a lado, sem soma; filtro "com compra identificada" e busca por nome. Lê só resumos guardados (`trade_country_summary`, migração `0020`) com o hash do objeto vigente — resumo antigo nunca aparece como atual. Resumos gravados na publicação (job do GitHub para o MDIC; consolidação da Comtrade no Worker) e completados pelo cron diário/`POST /api/radar/importers/summaries/rebuild` (só R2, sem chamada externa).
- Escolher país: resumo curto por fonte (compra identificada, commodities, período, fonte); análise com a mesma lista e o mesmo período é reaproveitada (`reused: true`, nenhum registro novo); tabela completa só sob demanda.
- Busca de empresas por campanha (migração `0021`; `src/foreign-search.js`): só após seleção registrada e autorização de Gestor/Admin (idempotente); porte-alvo padrão pequenas e médias; resultado em três grupos — consumidoras finais/fábricas/processadoras, perfil a confirmar, traders (prioridade secundária); por empresa: nome, porte com fonte, atividade com fonte, site, "importadora confirmada" só com evidência empresarial validada da própria empresa (fonte e data do fato), senão "potencial compradora a validar" com os indícios (fonte e data), decisores com fonte, pendências e elegibilidade de ficha (aprovação individual mantida). Cobertura (fontes consultadas, com e sem resultado; "nunca integral"), custo (chamadas, US$, minutos, horas) e rendimento. Roteiro de pesquisa com links montados, não executados; base paga só com decisão registrada (R13.7).
- Correções encontradas: a API de evidência não registrava que condição a evidência sustenta (agora `supports`); indício comercial deixou de confirmar condição (só evidência empresarial, P1/R14.2); dado de mercado recusado como suporte.
- Testes: `tests/importers.test.mjs` (4), `tests/foreign-search.test.mjs` (2), `tests/profiles.test.mjs` e `tests/mdic-job.test.mjs` ampliados; fixture da NCM passou a vir em windows-1252 como a fonte real; UI smoke com o fluxo novo (lista → resumo → commodity → autorizar busca → registrar empresa) e 390 px. Suíte 332 + 2.

**Publicado e validado em produção:** bookmark D1 antes das migrações `000003a5-00000000-000050f3-1dbd7ff80c51299a6e5674cd518fbeeb`; migrações 0019–0021 aplicadas; Worker `b154aa61…`. Resumos preparados: 264 (250 MDIC + Comtrade), 0 pendentes, sem falhas. Lista: 219 países com compra identificada (MDIC, janela 2025-09..2026-08); Alemanha MDIC US$ 3,07 bi (café, bagaços de soja, carnes de frango e bovina, tabaco) e Comtrade 2025 US$ 4,65 bi origem Brasil (= total da importação conferida). Escolher Alemanha reaproveitou a análise `2fa02b78…` (nenhuma análise nova). **Não exercitado em produção:** seleção, autorização de busca e cadastro de empresas (criariam campanha e registros reais) — validados por testes e UI smoke.

**Depende de fonte de dados de empresas:** não há fonte automática de empresas no exterior; candidatos vêm de pesquisa registrada (diretórios, registros oficiais, sites). Evidência de importação por empresa (registros aduaneiros/conhecimentos de embarque) é fonte paga e exige decisão de custo e cobertura (R13.7). A Comtrade da lista mensal só existe hoje para a Alemanha (atualização manual); os demais países ganham a Comtrade na primeira rotina mensal completa.

## 2026-09-27/28 — Radar Internacional: descoberta de candidatas importadoras por fontes gratuitas

Pesquisa, testes e comparação completos em `docs/implementation/FONTES-EMPRESAS-EXTERIOR.md`.

- **Requisito de Rogério durante o trabalho:** "as empresas candidatas devem ser importadoras". Aplicado: só empresa com evidência ou **sinal próprio de importação** fica nos grupos principais ("Importadoras — …"); quem apenas usa a commodity fica em "Importação não verificada" (recolhido). Níveis: empresa encontrada → potencial importadora (sinal próprio: EORI ativo, registro de embarque visto, associação de importadores, site da empresa) → importadora confirmada (documento da empresa conferido). MDIC/Comtrade, atividade e EORI nunca confirmam importação da commodity (testado).
- **Implementado:** adaptadores OpenStreetMap, registro oficial da França (atividade NAF + faixa de efetivo INSEE como filtro de porte-alvo), registro da Noruega, EORI da UE (FR+SIRET, sinal automático), GLEIF (identidade); mapa commodity→atividades `descoberta-v1` (proposta NACE Rev.2, editável por busca); candidatos em `discovery_candidates` (migração 0022) até a pessoa aceitar/descartar; aceitar cria a empresa com atividade, porte oficial e perfil de indício, com fontes; formulário no cartão para registrar sinal ou prova; métricas de encontradas, candidatas importadoras, não verificadas e evidência própria; etapas humanas listadas.
- **Achado de produção:** o servidor público do OSM recusa conexões da Cloudflare (521/522 a partir do Worker; do computador 200). Solução: a consulta montada pelo Compass roda no navegador (CSP libera só `overpass-api.de`; CORS `*` conferido; Chrome real de outra origem: 200, 59 elementos, 8,3 s) e o Worker trata o resultado. Demais fontes alcançáveis do Worker: França 200, EORI 200, Noruega 200, GLEIF 200 (`POST /api/integrations/discovery/reach`).
- **Teste ponta a ponta com APIs reais** (banco local temporário, nada em produção): Alemanha/café 58 encontradas, **0** com sinal próprio de importação (não há sinal gratuito por empresa na Alemanha); França/café 204 encontradas, **105 candidatas importadoras** (62 processadoras PME + 43 traders com EORI ativo), 96 não verificadas, 3 possíveis duplicatas retidas, 0 confirmadas.
- **Bases pagas comparadas, nada contratado:** Export Genius (grátis limitado; US$ 1.400–9.000/ano), Volza (desde US$ 1.500/ano; teste de 7 dias), ImportGenius (EUA US$ 229–449/mês; países adicionais desde US$ 159/mês), TradeAtlas (US$ 2.950–9.950/ano), Panjiva (US$ 5–50 mil+/ano, fonte secundária), ImportYeti (grátis, só EUA). Recomendação: amostra "importadores alemães de café verde SH 090111 origem Brasil" antes de qualquer contratação (R13.7).
- Testes: `tests/discovery-adapters.test.mjs` (4), `tests/discovery-flow.test.mjs` (4), `tests/foreign-search.test.mjs` atualizado; UI smoke cobre registrar sinal no cartão → empresa sobe para "Importadoras". Suíte 340 + 2. Publicado: migração 0022 (bookmark antes `000003b9-00000000-000050f4-d228c7892440332c0a46cf726e916853`), Worker `569f492f…`.

## 2026-09-28 — Fontes do governo brasileiro testadas e diretório do Deutscher Kaffeeverband implementado

Detalhes e tabela em `docs/implementation/FONTES-EMPRESAS-EXTERIOR.md` §6.
- Catálogo de Empresas Estrangeiras: indisponível desde a migração para o gov.br (aviso oficial em `…/invest-export-brasil/erro`); BRAEXP no ar com listas de importadores sob demanda por SECOM, **sem serviço do SECOM Berlim**; diretórios alemães da página "Oportunidades de Negócios": IXPOS 404, BDEx fora do alvo (exportadores), Europages/TradersCity/Export Helpdesk bloqueados (202/403). Nenhuma integração baseada em página antiga.
- Fonte nova utilizável: **Deutscher Kaffeeverband — Kaffeekontakte** (grátis, sem chave, termos sem restrição, alcançável do Worker). Implementado: descoberta (2 buscas), descarte automático com motivo (fora do país; prestador), validação por perfil em lotes com **cache por empresa** (`research_cache`, prazo de 180 dias; prazos por fonte definidos), declaração de importação em primeira pessoa vira evidência de sinal (pendente, com URL e data), quatro estados distintos (empresa encontrada, potencial compradora, importadora confirmada — com origem Brasil à parte — e consumidora final confirmada), custo e tempo por candidata válida. Migração 0023 (bookmark antes `000003c6-00000000-000050f4-ee5718723c5b14143f417b481987caa8`), Worker `33a03aa3…`.
- Caso real Alemanha + café verde: 73 encontradas → 60 para revisão (36 torrefações, 16 traders, 8 a classificar) → **6 potenciais compradoras com declaração própria de importação** → **0 com prova individual**. Custo US$ 0; ~14–17 s por candidata válida.
- Achado de produção: o registro francês respondeu 429 a partir do Worker (limite por ASN da API, documentado); tratado como temporário.
- Testes: `tests/kaffeeverband.test.mjs` (casos reais que exigiram ajuste das regras), suíte 342 + 2, UI smoke OK.

### 2026-09-28 — Pessoas de compras nos dois radares

- Implementado: migração `0024_pessoas_de_compras.sql` (`person_candidates` com nome/cargo/e-mail/telefone criptografados e hash do nome; `people_research`), `src/adapters/people.js` (Impressum com robots.txt; BrasilAPI QSA), `src/people.js` (triagem de aderência, até 3 pessoas, lote de 5 por busca, reaproveitamento por prazo, aceite como contato, descarte, registro manual com fonte obrigatória), rotas `/api/companies/:id/people[...]` e `/api/foreign-searches/:id/people/research`, painel "Pessoas de compras" na empresa e na busca, sondas BrasilAPI e Impressum em `/api/integrations/discovery/reach`.
- Teste real: DE 48 empresas → 37 Impressum → 21 com representante (24 pessoas), 0 e-mail pessoal, US$ 0, ≈12 s por empresa útil. BR 3 CNPJs de Franca/SP → 5 sócios-administradores, 0 e-mail. Detalhes em FONTES-EMPRESAS-EXTERIOR.md §7.
- Correções achadas no teste real: robots.txt com curinga (`/*?add-to-cart=`) era lido como bloqueio total (19 falsos bloqueios); falsos nomes ("Systemen. Inhalte", "Radbruch Nachfolger", "Commerzbank Leipzig"); lista de exclusão pegava "ust" dentro de nomes (Muster, Gustav).
- Testes: `tests/people.test.mjs`; suíte 348 + 2; UI smoke OK. Workflow de diagnóstico `receita-velocidade.yml` removido.
- Alcance pelo Worker em produção (versão `07ee88c2`, `POST /api/integrations/discovery/reach`, 2026-09-28, HTTP 200 em 48 s): BrasilAPI QSA 200 (370 ms, 1 administrador), Impressum 24grad 200 (1,4 s, representante encontrado), Kaffeeverband 200 (40), EORI 200, Noruega 200 (110), GLEIF 200 (5); OpenStreetMap 522 (Cloudflare recusada — continua no navegador) e registro da França 429 (limite por ASN — temporário). Só leitura; uma linha de auditoria.

### 2026-09-29 — SUPPRESSION_HMAC_KEY em produção e pesquisa de pessoas retomada

- Verificado: Worker `eag-compass-production` (configuração de topo do `wrangler.jsonc`; o único ambiente nomeado é `local`). Secrets antes: `COMTRADE_KEY`, `PII_ENCRYPTION_KEY`, `UNSUB_TOKEN_KEY` — `SUPPRESSION_HMAC_KEY` nunca havia sido cadastrada.
- Registros dependentes de chave anterior: nenhum (`suppression_entries` 0, `contacts.email_hash` 0, `send_outbox.email_hash` 0, `inbound_messages.from_hash` 0, `person_candidates` 0). Sem recuperação ou migração necessária.
- Corrigido: chave de 32 bytes aleatórios (Base64, formato exigido por `secretKey`) gerada em memória e enviada por stdin ao `wrangler secret put`; o valor não foi exibido nem gravado em arquivo, log ou Git. **Não há cópia fora da Cloudflare**: trocá-la depois invalida os hashes da lista de supressão.
- Validação interna nova (`POST /api/integrations/suppression/check`, só admin, só leitura, endereço reservado `.invalid`): em produção `keyLoaded`, `stableHash` e `lookupOk` verdadeiros; endereço de teste não suprimido; lista com 0 entradas; nada gravado além da linha de auditoria.
- Pesquisa retomada pelo lote da busca DEU/café: só as 3 empresas sem pesquisa válida (as 2 já pesquisadas foram reaproveitadas). 24grad Kaffeerösterei, Azul Kaffee e Black & Yum: 1 representante legal cada no Impressum (2 consultas por empresa), todos "contato de compras a validar". Amori Coffee (Impressum sem nome) e Barista World (sem site) ficam para a pesquisa assistida. Nenhum contato criado, nenhum envio.
- Corrigido: o prazo de nova pesquisa ficava sempre em 30 dias (`Math.min(..., 30)`); agora segue a fonte (Impressum 180 dias, QSA 90). As 5 pesquisas já gravadas mantêm 30 dias (só antecipa a reconferência; não duplica pessoas).
- Testes: 349 + 2. Versões publicadas: `af7d8c55` (diagnóstico) e `3b169dfb` (prazo).

### 2026-09-29 — Pessoas de compras: segunda rodada nas 5 empresas da busca DEU/café

- Fontes testadas por empresa: site próprio (sobre, equipe, origem do café, contato), buscador, registro comercial (North Data), imprensa, perfis públicos do LinkedIn **só como resultado de buscador** (nenhum acesso automatizado ao LinkedIn). Reaproveitado: texto do diretório do Kaffeeverband já em cache.
- 24grad: Markus Glaubitz (já registrado) — retrato da IHK (04/02/2025): diretor-geral único desde 2017 e cuida pessoalmente das relações com produtores e viagens à origem. Cofundador Dr. Jürgen Piechaczek sem vínculo atual comprovado (não registrado). Página de equipe só com primeiros nomes, sem cargos.
- Azul: registrado Nils Kästingschäfer — "Rohkaffee-Einkäufer bei Azul" (página da própria Azul) e procurador (ppa) desde 26/11/2024 (North Data). Jörg Bieß (já registrado) é diretor-geral. **Achado de aderência:** sócia Alois Dallmayr KG (North Data, 2025); Dallmayr comprou a Azul em 1997 (taz), ~150 funcionários — empresa de grupo grande, decisão de ICP pendente com Rogério. Site azul.de recusou conexão daqui; loja shop.azul.de respondeu.
- BLACK & YUM: Reinhold Schmelter (já registrado), dono e fundador ("Über uns"); o site diz que o café verde vem de comércio direto e de importadores de especialidade, sem nomear quem compra; perfil público no LinkedIn localizado pelo buscador. Nenhuma outra pessoa com função de compras encontrada.
- Amori Coffee: registrado Roberto Cascone — "Inh." na página de contato e fundador em "Unsere Story"; compra café verde de importadores parceiros. O leitor de Impressum não reconhecia a abreviação "Inh." — corrigido com teste.
- Barista World: site correto confirmado (barista-world.de: mesma pessoa, cidade e texto do diretório) e gravado na empresa; registrada Nana Holthaus-Vehse, "Vertretungsberechtigte Geschäftsführerin" (página de contato). Atividade: treinamento, eventos e consultoria de barista — compra de café verde não evidenciada. Impressum e outras páginas bloqueadas por Wordfence para a nossa região (não contornado); e-mail citado num diretório de terceiros não registrado (certificado TLS inválido).
- Nenhum e-mail deduzido; nenhum contato aceito; nenhuma ficha, aprovação ou envio (produção: 6 pessoas a validar, 0 contatos, 0 aprovações, fila de envio vazia). Versão publicada `b9bc0c2e`.

### 2026-09-30 — Triagem na busca DEU/café (decisões de Rogério) e evidência da 24grad

- Implementado: migração `0025_triagem_na_busca.sql` — prioridade (principal/secundária), descarte com motivo e retorno por **combinação empresa/produto da busca** (a empresa, pessoas e evidências ficam), e pontos a verificar com conclusão e fonte. Rotas `PATCH /api/foreign-searches/:id/candidates/:companyId`, `POST …/checks`, `PATCH …/checks/:checkId`; o lote de pessoas ignora descartadas e deixa as secundárias por último; tela com seção "Descartadas nesta busca". Teste em `tests/people.test.mjs`; suíte 350 + 2; UI smoke OK. Ponto de restauração D1 antes da migração: `000005f0-00000000-000050f5-a145fe3fe0247dff174991d6c44aceee`; versão `eec926aa`.
- Azul: prioridade secundária; pontos a verificar "Vínculo com grupo" (North Data, publicação de 12/05/2025, a conferir no registro oficial) e "Autonomia de compras de café verde". **Correção da entrada anterior:** a notícia de 1997 (taz) não comprova a composição societária atual e não deve ser usada para isso.
- Barista World: descartada desta busca (café verde) com o motivo registrado; empresa e histórico preservados.
- 24grad: ponto "Responsabilidade de compra de Markus Glaubitz" com as citações do retrato da IHK (04/02/2025). O texto também diz que os grãos são comprados de fornecedores; não afirma que ele decide a compra. Site e blog da 24grad conferidos: sem declaração explícita de quem compra.
- Contatos profissionais: nenhum perfil próprio localizado para Markus Glaubitz ou Roberto Cascone; para Nils Kästingschäfer o buscador cita perfil XING (Head of Procurement/Prokurist desde 11/2024), sem link obtido — registrado como ponto a conferir.

### 2026-09-30 — Estados separados, ficha de identificação do responsável e rascunhos em alemão

- Implementado: migração `0026_ficha_identificacao.sql` — canal geral da empresa como contato não pessoal (`contact_kind=company_channel`), finalidade e idioma por versão da ficha (`meeting`/`identify_buyer`), indício de responsabilidade de compra na pessoa (texto + fonte, nunca confirma). Ficha de identificação: destinatário só canal geral, sem exigir decisor (PV3 "descobrir a pessoa certa"); 2 e-mails (dias 0 e 5), sem reunião, preço, lote ou volume; revisor próprio (ID0 modelo aprovado por Rogério, ID1 pergunta certa, ID2 canal geral e cadência, PV2/3/4/7/9/10/12, R19.13); modelos pt-BR, inglês e alemão (`src/templates/identificacao.js`), cada um com aprovação própria (`templates_ident_approved`). Ficha de reunião recusa canal geral como destinatário. Tela: quatro estados separados por pessoa (contato relevante aceito / responsabilidade de compra pendente ou decisor confirmado / destinatário aprovado para abordagem, e cargo verificado), canais gerais, registro de canal e botão da ficha de identificação na busca. Testes em `tests/ficha-identificacao.test.mjs`; suíte 353 + 2; UI smoke OK. Ponto de restauração D1: `000005f7-00000000-000050f6-f3d2dd1ac57c972f0c96f052969a3b30`; versão `bbcc9848`.
- Produção: indício registrado (sem confirmação) para Markus Glaubitz (retrato IHK) e Nils Kästingschäfer (Prokura na Azul em 26/11/2024 pelo North Data — https://www.northdata.de/K%C3%A4stingsch%C3%A4fer,+Nils,+Bremen; "Head of Procurement" só como indício do buscador). Ponto da 24grad que transferia a confirmação a Rogério foi reformulado como pendência de evidência. Canais gerais registrados com fonte e fuso Europe/Berlin: info@24grad.net, info@amori.coffee, genuss@blackandyum.de (publicado como "genuss ∂ blackandyum.de"). Nenhuma pessoa aceita, nenhuma ficha criada (porte pendente bloqueia a ficha, R14.8), nenhum envio.
- Rascunhos em alemão para revisão: `docs/implementation/RASCUNHOS-IDENTIFICACAO-DEU.md` (gerados por `scripts/rascunhos-identificacao.mjs` com o gerador e o revisor do sistema).

### 2026-09-30 — Revisão das três fichas de identificação (24grad, Amori, BLACK & YUM)

- **Correção de requisitos sem base na Spec:** removidos do revisor da ficha de identificação o ID0 (aprovação extra do modelo por idioma, com o parâmetro `templates_ident_approved`) e o teto "até 2 e-mails". A aprovação individual da ficha já aprova o texto exato (R18.3). Ficam só regras da Spec: PV3 (objetivo "descobrir a pessoa certa"), R19.2 item 12 (dias não seguidos), PV2, PV4, PV7, PV9, PV10, PV12, R19.13; o destinatário ser o canal geral é a definição da ficha pedida por Rogério. E-mail 2 passa ao dia 4 (como o E-mail 2 da skill). PT/EN dizem "commodities agrícolas", igual ao alemão. Versão `0b7ff9f3`.
- **Canal:** os três endereços estão publicados nos sites oficiais (Impressum/contato); o de BLACK & YUM aparece mascarado ("genuss ∂ blackandyum.de"). MX por DNS (DoH Cloudflare, 30/09/2026): 24grad.net → www53.your-server.de; amori.coffee → mx00/mx01.udag.de; blackandyum.de → mail.blackandyum.de. MX só mostra que o domínio recebe e-mail; não prova que o endereço existe nem que entrega. Nenhum teste de SMTP nem envio.
- **Verificador:** a Spec exige "validado por verificador, com data" (R19.2 item 11, skill I6), sem nomear fornecedor; Snov.io é a escolha aprovada na decisão técnica G11 (22/09/2026; catch-all/unknown não validam). Outro verificador exigiria nova decisão e, em geral, contratação; sondagem SMTP direta não foi feita (contato com o servidor da empresa e porta 25 bloqueada em Workers). Sem a chave Snov, os três ficam "não validados".
- **Porte:** desconhecido nas três (North Data mostra só o capital social da 24grad, EUR 25.000; Amori e BLACK & YUM são empresas individuais, sem dado público de funcionários). Nada foi classificado.
- **Fichas não criadas:** o sistema recusaria as três por (1) validação comercial do café na seleção da Alemanha pendente (R12.9) e (2) porte desconhecido sem objetivo de qualificação registrado (R14.8). Revisão lado a lado em `docs/implementation/RASCUNHOS-IDENTIFICACAO-DEU.md`.

### 2026-09-30 — Itens pendentes preparados para decisão (Alemanha/café verde)

- Documento de decisão: `docs/implementation/DECISOES-PENDENTES-DEU.md` (porte/ICP e lacuna do limite numérico no exterior; R14.8 atual × proposta; validação comercial R12.9 explicada — causa: "Café" sem código SH/NCM no catálogo; Snov ausente no Worker de produção, com origem das credenciais e comandos).
- Pesquisa sem decisão: 64 candidatas do diretório do Kaffeeverband validadas em produção (64 chamadas, 0 falhas): 13 prestadores descartados automaticamente, 55 relevantes aguardando aceite, 6 com declaração própria de importação (5 traders/importadores e Dethlefsen & Balk). Nenhuma aceita.
- 24grad: evidência de porte registrada como ponto a verificar, sem classificar — IHK 04/02/2025, "mehr als 20 Festangestellte, plus etwa ebenso viele Minijobber und Werksstudenten", faturamento 2024 "im niedrigen einstelligen Millionenbereich". BLACK & YUM: diretório com "6 funcionários (2011)" não usado (dado antigo e certificado TLS inválido). Amori: perfil LinkedIn público de Roberto Cascone (fundador) registrado como canal para consulta manual.

### 2026-09-30 — Revisão consolidada para decisão (Alemanha/café verde)

- `docs/implementation/DECISOES-PENDENTES-DEU.md` reescrito como revisão única: números reconciliados (73 únicas = 5 aceitas + 13 descartadas [4 em 28/09 fora da Alemanha + 9 nesta rodada, prestadores] + 55 aguardando; o "13 descartadas" do relatório anterior era acumulado), seis autodeclarações de importação com fonte e data (nenhuma menciona o Brasil), Azul com procuração, cargo e autoridade separados (evidência de Kästingschäfer reescrita em produção), efeito exato da validação comercial por etapa (pesquisar: não exige; ficha, ativação e aprovação: exigem), porte (regra vigente, lacuna numérica e proposta UE 2003/361/CE), R14.8 atual × proposta, textos DE/PT, caminho do Snov.
- Pesquisa: aviso legal lido em 6 candidatas ainda não cobertas (CR3, Coffein Compagnie, Utamtsi, Gollücke & Rothfos com representantes; Ecom Kaffee e HACOFCO sem Impressum nos caminhos padrão). Resultado reaproveitado de 28/09 para as outras 43. Nenhum dado gravado para candidatas não aceitas.

### 2026-09-30 — Porte ordena, não exclui (decisão de Rogério) e revisão única da busca Alemanha/café

- Governança: Constituição (nova linha de exceção P16/P17), Spec R14.3, R14.6, K1, AT59, AT63 e registro de decisões; FONTES (registro francês sem filtro de porte).
- Código: `canHaveFicha` — micro com perfil de uso da commodity aceita ficha (prioridade menor), grande/grupo aceita ficha com pendências (unidade, uso, autonomia, acesso); rótulos e ordenação (Radar, tarefas, busca internacional); pesquisa de pessoas inclui micro, grande/grupo e trader (trader por último); registro francês busca faixas-alvo e depois todas. Testes ajustados à regra nova.
- Evidência de contatos das candidatas: `POST /api/foreign-searches/:id/discovery/contacts` lê o aviso legal das candidatas não aceitas e guarda o resultado cifrado em `research_cache` (fonte `impressum`); aparece no painel e é reaproveitado depois do aceite (sem nova requisição). Site que recusa a conexão agora fica "inacessível" (antes "sem aviso legal") e expira em 7 dias. Produção: 49 sites — 23 com representante, 10 sem nome, 12 inacessíveis, 3 sem aviso legal, 1 robots.txt; 6 sem site. Nenhuma candidata aceita.
- 24grad: ponto de porte reescrito — evidência IHK 04/02/2025 ("mehr als 20 Festangestellte…"), sem limite superior, sem classificação.
- Descartes revisados: nenhum em produção foi só por porte ou grupo.
- Revisão para decisão: `docs/implementation/DECISOES-PENDENTES-DEU.md`. Suíte 355 + 2; UI smoke OK; versão `d0ebdeca`.

### 2026-09-30 — Tela "Revisão para decisão" e investigação das candidatas

- Implementado: `GET /api/foreign-searches/:id/review` e tela "Revisão para decisão" (frase da validação comercial com efeito, cumpridos e pendentes; referência de porte UE com regras de grupo e estimado × comprovado; R14.8 atual × proposta; textos DE/PT lado a lado; dez candidatas com atividade, evidência de compra/consumo, porte, contato, pendências e recomendação; classificação a revisar; descartes a reconsiderar; sites inacessíveis com pesquisa assistida e fontes permitidas — North Data, Unternehmensregister, perfil do diretório, busca no site, LinkedIn manual; Snov com passos). Só leitura: não aceita, não aprova, não ativa, não envia. Migração `0027_investigacao_candidatas.sql` (tipo de atividade e vínculo com grupo, com fonte); `PATCH …/discovery/:id` (investigação) e `POST …/discovery/restore` (devolução por Rogério, com motivo). Testes `tests/decision-review.test.mjs`; suíte 357 + 2; UI smoke OK; ponto de restauração D1 `00000603-00000008-000050f6-69f08a2d5a190e7de942d9de02e392a0`; versão `5eef2a40`.
- Investigação registrada em produção (12 empresas; tabela em DECISOES-PENDENTES-DEU.md §7): cache do diretório reaproveitado; leitura nova só de CR3, Coffein Compagnie e ECOM, porque o cache não respondia. Representante legal em comum (Schirmer/Azul) registrado só como indício fraco.
- Correção achada na revisão: a sugestão de devolução confundia fornecedor "für Kaffeeröstereien" com torrefação; agora exige frase em primeira pessoa ou atividade investigada (teste de regressão). "Sem resposta" substitui "HTTP 0" nos sites inacessíveis.

### 2026-09-30 — Nome não descarta; grupo não reduz prioridade; auditoria dos descartes

- Classificador do diretório (`src/adapters/kaffeeverband.js`): descarte automático só com evidência de atividade incompatível no TEXTO (autodescrição de prestador ou predomínio de vocabulário de serviço) e sem torra em primeira pessoa; nome de prestador sozinho → "a triar" com o motivo. Torra genérica ("Rösten", "Röstung") não protege fabricante de máquinas; "eigenen Kaffee zu rösten" e "hauseigene Rösterei" protegem. Testes com textos reais (Haberland, Neuhaus, Röst & Pack).
- Auditoria dos 13 descartes (cache reaproveitado, sem nova consulta): 4 por endereço fora da Alemanha e 6 com evidência no texto mantêm o descarte; 3 foram só pelo nome e ficam para decisão de Rogério — Haberland Getränkesysteme (texto: "unseren eigenen Kaffee zu rösten … Marke „Moin Bohne“"), NKG Kala (texto descreve serviço para clientes — beneficiamento, grupo Neumann) e Guse Transport + Logistik (texto: "Europas führender Transporteur für Rohkaffee"). Nenhum status alterado.
- Ordem: sem redução automática por vínculo com grupo; critérios aderência → evidência de uso/compra → unidade compradora → contatos; porte (pequena/média primeiro) só desempata — revisão (`decision-review.js`), busca internacional (`foreign-search.js`), Radar nacional (aderência → distância → porte) e tarefas. Spec R14.3 atualizada. Suíte 357 + 2; UI smoke OK; versão `11f33fd0`.

### 2026-09-30 — Textos de identificação de Rogério (v1.1.0), acompanhamento sem "Re:", endereço sem confirmação, teste de assinatura

- Modelos `id-de-1.1.0` e `id-pt-1.1.0` com os textos de Rogério, palavra por palavra (teste compara o texto integral). Inglês segue `id-en-1.0.0`.
- Acompanhamento do dia 4 com o mesmo assunto, sem "Re:": o envio (`src/sending.js`) só define `Message-ID`, sem `In-Reply-To`/`References`, então não é resposta encadeada; o revisor passa a barrar "Re:" nesse caso.
- Revisor da ficha de identificação: pergunta pelo responsável reconhece os textos novos; PV9 aplicado a esta ficha como "assunto diz o objetivo do contato" (pt "Responsável pela compra de …", de "Zuständige Person für den …-Einkauf"), porque o assunto de Rogério não segue "Fornecedor [commodity]".
- Parada da sequência: teste `tests/identificacao-parada.test.mjs` — resposta ao primeiro e-mail cancela o acompanhamento (`cancelled`, `reply_human`), mesma regra das demais fichas.
- Endereço da assinatura: "Al. Rio Negro, 503 — Alphaville Industrial, Barueri/SP" vem de `docs/eag-compass-perfil.md` (eagagro.com/contato), configurado em 24/09 na implementação; **sem confirmação registrada de Rogério** — pendência exibida na tela, sem trocar o endereço.
- Assinatura automática do webmail: o teste pelo método do Compass não pôde rodar pelo Worker (sem `MAILBOX_PASSWORD` e sem acesso da Cloudflare ao SMTP da Hostinger, registrado em 25/09). Preparado `scripts/teste-assinatura-smtp.mjs` (mesmo servidor, porta 465 com certificado verificado, AUTH PLAIN, From/Reply-To e corpo do Compass; só para `INTERNAL_TEST_RECIPIENTS`; senha digitada sem eco; `DRY_RUN=1` mostra a mensagem sem conectar). Nenhum envio feito.
- Suíte 358 + 2; UI smoke OK; versão `bb182266`.

### 2026-09-30 — Decisões 1–3 aprovadas por Rogério, fichas de identificação em rascunho

- Decisões registradas: validação comercial do café verde (SH 090111) para a Alemanha (`commercial_validations` aprovada, texto de Rogério); referência de porte — Recomendação UE 2003/361/CE só para priorização (Spec R14.9: vínculo por controle e exceções da norma, não só porcentagem; aprendizes/estudantes com contrato de formação e licenças fora do efetivo; dois exercícios consecutivos; porte estimado × comprovado; referência operacional fora da UE; todos os portes elegíveis; small mid-cap da Recomendação (UE) 2025/1099 registrada), conferida no guia oficial da Comissão (Publications Office); R14.8 revisada (esclarecer o porte na conversa aberta pelo primeiro contato, inclusive por e-mail). Registro de decisões da Spec atualizado.
- Migração `0028_base_do_porte.sql` (`companies.size_basis` estimado/comprovado); ponto de restauração `0000060f-00000000-000050f6-beb84e39eb6796a610c077ea14ecfc3a`; versão `61022725`.
- Produção: objetivo "esclarecer o porte no primeiro contato" registrado nos perfis de 24grad, AMORI e BLACK & YUM; três fichas de identificação criadas (67e48b8b…, 14f46b96…, b299df74…), versão 1, alemão, modelo `id-de-1.1.0`, revisor sem pendências, estado "em aprovação" sem nenhuma aprovação. Conferido em produção: campanha em rascunho, 0 aprovações, fila de envio vazia, nenhum registro de ativação ou aprovação na auditoria.
- Auditoria da R14.6 (sem alteração): a condição "só permitir ficha de microempresa quando o perfil registrar uso da commodity" veio da tradução, na implementação, da frase de Rogério "Microempresas continuam candidatas quando houver aderência comercial à commodity"; diverge da decisão posterior "Micro, pequenas, médias, grandes e empresas de grupos continuam elegíveis" e cria assimetria (só micro tem essa exigência). Apresentada para decisão.

### 2026-09-30 — R14.6, opção A: sem condição própria para microempresa

- Retirada a exigência de perfil "consumidora final confirmada ou possível" só para micro (`src/profiles.js`); todos os portes seguem os mesmos critérios de aderência (perfil comprador registrado; traders por R14.7); porte só desempata (pequenas e médias primeiro). Rótulo "micro — candidata". Spec R14.6, AT59 e registro de decisões; Constituição (linha de exceção de 30/09) sincronizadas.
- Teste novo: microempresa e pequena, ambas com perfil "não confirmado", recebem o mesmo tratamento (ficha permitida) e o perfil continua "não confirmado" — ausência de evidência não vira consumo confirmado.
- `scripts/teste-assinatura-smtp.mjs`: confirmação explícita ("SIM") do destinatário interno antes de pedir a senha; recusa qualquer outro destinatário. Teste ainda não executado (depende de Rogério digitar a senha no próprio terminal); fichas sem nova versão até o resultado.
- Suíte 359 + 2; UI smoke OK.

### 2026-09-30 — Assinatura oficial no envio do Compass (estrutura pronta; HTML original pendente de importação)

- Teste interno recebido por Rogério (Gmail, 30/09 16:51 UTC, marcador ab97b5ee): nada depois de "--- fim do texto gerado pelo Compass ---" — o SMTP da Hostinger não acrescenta a assinatura do webmail. O Compass precisa enviar a assinatura.
- Implementado: `src/templates/assinatura.js` (assinatura única, versão `sig-eag-0.1.0`, dados exatos de Rogério; `html` = HTML original a importar, sem redesenho; status `pending_import` → `imported_pending_visual` → `confirmed`); modelos de identificação com assinatura uma vez e rodapé separado (endereço físico R19.13 e descadastro R21.7); parte HTML (multipart texto + HTML) congelada na ficha (migração `0029_html_da_ficha.sql`, `ficha_messages.body_html_enc`) e incluída no hash aprovado; envio passa `html` ao `worker-mailer`; revisor da ficha de identificação com a regra SIG (assinatura importada, conferida por Rogério e presente uma única vez no texto e no HTML). `worker-mailer` 1.2.1 envia HTML, mas não imagens embutidas (sem Content-ID): logo e bandeiras precisam dos endereços originais da assinatura.
- `scripts/teste-assinatura-smtp.mjs` envia no mesmo formato (texto + HTML quando importado). Print citado por Rogério não chegou a esta sessão (só texto); nenhuma mensagem do webmail com a assinatura encontrada no Gmail interno.
- As três fichas v1 continuam como estavam (texto antigo, sem aprovação; aprovação impossível hoje: campanha em rascunho e internacional não liberado). Nova versão só depois da conferência visual da assinatura.
- Modelos da sequência de reunião (PV, pt/en) ainda com a assinatura antiga — ajustar antes de usá-los.
- Ponto de restauração D1 `000006c3-00000000-000050f6-a524ca28f46355426ed7ef570fa5e3a5`; versão `74647395`; suíte 360 + 2; UI smoke OK.

### Assinatura oficial — HTML de Rogério integrado como fonte única (2026-09-30)
- `src/templates/assinatura.js` (`sig-eag-1.0.0`): HTML fornecido por Rogério, sem alteração de layout, cores, cargo, bandeiras, links e aviso de confidencialidade; texto simples equivalente; `emailParts()` monta corpo + assinatura (uma vez) + rodapé separado (endereço físico e descadastro). Usada pelos modelos de identificação (de/pt/en) e de reunião (PV pt/en) e, via HTML congelado na ficha, pelo envio real.
- Logo: o original tinha URL `blob:` temporária. Não recuperado — nenhum arquivo no projeto, nenhuma mensagem interna com a assinatura no Gmail; os logos de eagagro.com são horizontais (1424×205, WebP), não o original 128×128. Marcador `LOGO_EAG_HTTPS` mantido; status `pending_logo`.
- Bloqueios enquanto houver marcador: regra SIG do revisor (reunião e identificação) reprova a ficha; `scripts/teste-assinatura-smtp.mjs` recusa enviar (testado: "Nada foi enviado", saída 1).
- Regras de conteúdo passam a ler o texto sem a assinatura fixa (conferida só pela SIG): o aviso "third parties" disparava a regra alemã `\bpartie`.
- Pré-visualização (Chrome/Playwright, 1100 px e 375 px): legível, sem rolagem horizontal; ícones icons8 (3), bandeiras flagcdn (2) e eagagro.com respondem 200; só o logo ausente.
- Testes: 360/360 (`npm run check`). Endereço físico "Al. Rio Negro, 503 — Alphaville Industrial, Barueri/SP" continua vindo de eagagro.com/contato, sem confirmação registrada de Rogério.
- Logo original recebido (2026-09-30): `Desktop\EAG Agro\Logotipo EAG AGRO.png` (idêntico ao de `Desktop\Downloads`; o caminho `%USERPROFILE%\Downloads` indicado não existia), PNG 150×150, sha256 `9f20a4749659c96af210ece81bfb1aa3eda73d3749328dea99b41b4899b030d5`, sem redesenho. Copiado para `assinatura-publica/public/assinatura/logo-eag-agro.png`.
- Publicação: Worker estático separado `eag-assinatura` (só arquivos, sem código, banco ou segredo; versão `cbeaef50-3ac7-47f5-8bf2-f9928f1c660c`), fora do Access do Compass — o bypass do Compass continua só em `/u/*`. URL: `https://eag-assinatura.rogeriopalhari23.workers.dev/assinatura/logo-eag-agro.png` → 200 `image/png`, 10 593 bytes, sha256 idêntico, sem login; raiz → 404.
- `LOGO_URL` preenchida; status `imported_pending_visual` (revisor SIG ainda reprova até a conferência de Rogério). Conferência dos modelos pt/en/de de identificação (as três empresas) e de reunião pt/en: 18 e-mails com assinatura uma vez no texto e no HTML, logo, bandeiras e aviso presentes, descadastro e endereço no rodapé separado. Pré-visualização 1100 px/375 px com todas as imagens carregadas.
- Testes 361 + 2 (check). Compass publicado: versão `abb0c5d6-1666-4b89-888d-d8174d388bbb`; `/api/health` → 302 para o Access; `/u/<inválido>` → 404 sem login. Fichas v1 inalteradas; nova versão só após a confirmação visual.
- Conferência visual da assinatura registrada (Rogério, 2026-09-30: "a assinatura recebida está visualmente correta"): `VISUAL_CONFIRMED_AT` em `assinatura.js`, status `confirmed`. Compass publicado: versão `e8446297-9f94-4532-bc76-9ed00a43c1cf`.
- Fichas de identificação v2 (POST `/api/fichas/:id/versions`, sem edições): 24grad `67e48b8b…` (versão `d0dd2606…`), AMORI `14f46b96…` (`24d1f34e…`), BLACK & YUM `b299df74…` (`f606b23d…`); `id-de-1.1.0`, revisor ok (SIG, PV2–PV12, R19.2-12, R19.13). Conferido por GET: 2 e-mails cada (dias 0 e 4), assinatura 1× no texto e no HTML, logo HTTPS, descadastro e endereço no rodapé. Status `in_approval` sem aprovação, `send_outbox` vazio, campanha `defa3ad8…` em rascunho; v1 marcadas como substituídas.
- Pedido de Rogério (2026-09-30) para retirar o endereço físico de assinatura e rodapé: **não aplicado** — Spec R19.13 e AT70 exigem o endereço (base: Hostinger ToS §12, reconferido em 2026-09-30: "messages include a legitimate return address and reply-to address, the sender's physical address"; Constituição P19 cita R19.13 como mitigação do risco assumido). Retirada depende de revisão da Spec decidida por Rogério. Endereço continua pendente de confirmação.
- Endereço físico (Rogério, 2026-09-30): mantido só no rodapé, separado da assinatura; texto validado por Rogério: "Al. Rio Negro, 503 — Alphaville Industrial, Barueri/SP, Brasil" (`EAG_POSTAL_ADDRESS_CONFIRMED` no `wrangler.jsonc`). `src/postal-address.js`: confirmado só se o texto confirmado for idêntico ao configurado. Revisor (reunião e identificação) aponta R19.13 "sem confirmação de Rogério" e reprova; aprovação volta a conferir (`postal_address_unconfirmed`) e recusa versão cujo e-mail não traga o endereço confirmado (`postal_address_outdated` — gerar nova versão). Tela de revisão mostra `confirmedByRogerio` a partir da configuração. Spec R19.13/AT70 e registro de decisões atualizados. Teste novo cobre os três bloqueios, sem aprovação nem fila.
- Fichas v2 preservadas (conteúdo já com o endereço validado, sem nova versão): 3× `in_approval`, 0 aprovações, 0 na fila, campanha `draft`. Compass publicado com o bloqueio (`7badc214…`) e texto da origem ajustado.
- Nome do remetente (Rogério, 2026-09-30): `SENDER_NAME` = "EAG Agro - Brasil", usado só no campo De (`src/adapters/mailbox.js` e teste SMTP). O nome da pessoa no texto dos modelos passou para `SENDER_PERSON_NAME` = "Rogério Palhari" — sem isso o texto diria "mein Name ist EAG Agro - Brasil". Texto das fichas inalterado (sem nova versão); o campo De não entra no hash aprovado. Teste de identificação fixa "Meu nome é Rogério Palhari" com `SENDER_NAME` da empresa. Simulação do teste SMTP: `From: EAG Agro - Brasil <rogeriopalhari@eagagro.com>`.
- Aceite do teste interno SMTP (Rogério, 2026-09-30): e-mail recebido em rogeriopalhari23@gmail.com pelo `scripts/teste-assinatura-smtp.mjs` (Hostinger 465, TLS verificado, multipart texto + HTML) — confirmado correto: campo De "EAG Agro - Brasil", texto, assinatura, logo e rodapé. Aceite visual e técnico do formato de envio. **Não autoriza envio às empresas:** fichas v2 aguardando aprovação individual, campanha `defa3ad8…` em rascunho.
- Bloqueios restantes do piloto (conferidos em produção em 2026-09-30): transporte do Worker até a Hostinger (SMTP/IMAP inalcançáveis a partir da Cloudflare; `MAILBOX_PASSWORD` ausente no Worker); canal `email` = `planned`; validação dos 3 canais = `pending` (Snov sem credenciais); fluxo internacional sem liberação (`international_enabled` ausente); campanha em rascunho; aprovações individuais pendentes. Sanções válidas até 2026-10-24.

### Ponte de e-mail (opção A, decisão de Rogério em 2026-09-30)
- Diagnóstico real (2026-09-30 18:23 UTC, `POST /api/integrations/mailbox/reach` em produção): IMAP 993 e SMTP 465 `stage=open`, "proxy request failed, cannot connect to the specified address"; hosts resolvem para 172.65.x / 2606:4700 (Cloudflare); documentação de TCP sockets: IPs da Cloudflare são endereços proibidos.
- VPS 2.24.78.149: SSH responde com ED25519 `SHA256:zA4NvA5n8KMmxOVbyKdsgYdRn1I4LQjFREnM6y/1JX8` (igual a 25/09); identidade ainda não conferida pelo hPanel; estado do executor antigo desconhecido.
- Proposta em `docs/implementation/PONTE-EMAIL-PROPOSTA.md` (arquitetura, contratos, deduplicação, credenciais, custo, etapas F0–F5 e casos do teste interno). Nada instalado; canal `email` continua `planned`.
- Premissa corrigida (Rogério, 2026-09-30): sem acesso administrativo a domínio, DNS ou servidores da EAG; Compass é ferramenta pessoal; nenhuma VPS Hostinger considerada disponível. OpenClaw: tela local com túnel SSH para `root@2.24.78.149`, rede `HOSTINGER-HOSTING` (RIPE); titular da conta não identificável por dados públicos; não usado pela ponte.
- Ponte implementada e testada localmente: Worker (`src/bridge.js`; `prepareNext`/`reserveForBridge`/`settleFromBridge` e portão `reply_reader_unavailable` em `src/sending.js`; migração `0030_ponte_email.sql`) e processo `bridge/` (`nodemailer` 10.0.13, `imapflow` 2.1.2; `npm audit`: 0). `npm run check`: 362 + 2 + 11 (ponte de ponta a ponta com o Worker real e SMTP/IMAP simulados: portão de leitura, envio único com remetente/assinatura/descadastro e cópia em Sent, resposta pausa empresa + commodity, „abmelden“ suprime, primeira leitura sem histórico, caixa renumerada, queda depois/durante/antes do SMTP, 550, destinatário externo em teste interno, assinatura/repetição/carimbo). Corrigido: „abmelden“/„abbestellen“/„austragen“ e ausência em alemão reconhecidos. Nada publicado, nada contratado, canal `email` segue `planned`.
- Hospedagem para decisão: Hetzner CX23 € 5,49/mês + IPv4 (preço oficial desde 15/06/2026; SMTP 587, pois 465 é bloqueada em contas novas) ou computador de Rogério (R$ 0; envio e leitura só com o computador ligado; portão impede envio sem leitura recente).
- Opção B escolhida (Rogério, 2026-09-30): ponte no computador dele. Publicado o Compass com as rotas da ponte e `SEND_TRANSPORT=bridge` (versão `a1c17f85-f4f5-4803-8dcf-1cec42f57ca8`); migração `0030_ponte_email.sql` aplicada no D1 de produção; `BRIDGE_HMAC_KEY` criada por `configurar-chave-compass.ps1` (Worker + DPAPI, sem exibição). Ajustes: erro de leitura invalida na hora a última leitura boa; passo atrasado empurra os seguintes mantendo os dias entre passos; conteúdo de mensagens da caixa sem relação com envios não é guardado no R2; comandos `bridge\ponte iniciar|parar|estado|registro|conferir-caixa`, tarefa agendada com uma instância e trava por PID, parada entre ciclos. Testes: 362 + 2 + 13.
- Registros do teste interno em produção (marcados "TESTE INTERNO", não comerciais): campanha nacional inativa `5069cc54…` (açúcar), 4 empresas/contatos/fichas (A, B, C: aliases `rogeriopalhari23+ponte-a/b/c@gmail.com`; F: `teste-externo@example.com`, domínio reservado), fuso America/Cuiaba, validação de e-mail marcada `internal_test`, fichas revisadas sem pendência, sem aprovação. Aguardando o token de serviço do Access (criado por Rogério no painel) para ligar a ponte.
- Correção (2026-09-30, relato de Rogério): `iniciar-ponte.ps1` montava `...\bridge\bridge` (a raiz calculada já era a pasta da ponte). Caminhos agora partem da localização do script; validação antes de qualquer senha (pasta e `package.json` da ponte, `src\main.js`, `nodemailer`/`imapflow` instalados, Node.js ≥ 22.5, configuração e segredos exigidos por modo); modo automático não pede senha e, com configuração incompleta, registra o motivo em `ponte.log`/`ultimo-erro.txt` e sai sem reinício em laço; `ponte iniciar` valida antes de registrar a tarefa; `conferir-caixa`/`conferir` devolvem o código real. Testado: `-Validar` (recusa sem token), `conferir-caixa` chega ao Node (caixa apontada para endereço local, sem login real), dependência ausente barrada antes da senha, `estado`, `iniciar` (não registra tarefa sem configuração), `parar`. Configuração existente preservada; nenhuma credencial registrada.
- Access da ponte (2026-09-30): token `eag-compass-ponte-windows` (sem validade) localizado na conta do Compass; criada a aplicação do Access só para `…/api/bridge` com uma única regra Service Auth (`non_identity`, só esse token); `BRIDGE_ACCESS_CLIENT_ID` e `BRIDGE_ACCESS_AUD` gravados como secrets do Worker pela API, sem exibição. Conferido de fora: `/api/bridge/*` sem token → 403; com sessão de usuário do Compass → 403; resto do Compass sem login → 302 para o Access. `ponte conferir` → 403 do Access: o Client ID guardado no computador (DPAPI) não é o deste token (SHA-256 local `e8b454a5…` ≠ `ac3ac0aa…` do token; token nunca usado). Aguardando novo cadastro local. Ajustes: mensagem clara de recusa do Access; saída natural sem asserção do Node no Windows; teste da ponte com janela válida (dias 1–7).
- 403/500 da ponte investigados (2026-09-30): (1) regra do Access correta — aplicação só de `/api/bridge`, uma regra `non_identity` com exatamente o token `eag-compass-ponte-windows`, sem exclusões; log do Access sem registros (credencial não identificava token). Causa do 403: valores guardados com o rótulo do painel (`CF-Access-Client-Id: …`, `CF-Access-Client-Secret: …`); sem o rótulo, SHA-256 do Client ID local = o do token. Correção: `guardar-segredos.ps1` e `iniciar-ponte.ps1` aceitam a linha inteira ou só o valor; valores já guardados normalizados (DPAPI mantido). (2) Depois, 500 no Worker (`InvalidCharacterError` em `atob`) — `BRIDGE_HMAC_KEY` chegava ao Worker alterada pelo pipe de texto do PowerShell 5.1; e uma correção intermediária perdeu a barra de `\s` (removia a letra "s"). Correção: chave em hexadecimal, entregue ao `wrangler` pelo Node byte a byte; Worker tolera espaço/BOM em volta e responde 503 `bridge_not_configured` com diagnóstico sem o valor; log de erro do Worker passa a trazer tipo e mensagem. Resultado: `ponte conferir` → `compass_ok`, `imap_ok`, `smtp_ok`, `check_done` (nenhuma mensagem enviada). Worker `a4f592c2`. Testes 362 + 2 + 14. Canal `email` segue `planned`; nada enviado.
- Teste interno da ponte — parte sem envio (2026-09-30, 22:34–22:37 UTC, produção): canal `email` em `internal_test` (estado anterior: `planned`); campanha "TESTE INTERNO — ponte de e-mail (não comercial)" ativa; fichas de teste A, B, C, F em nova versão (a ativação mudou a campanha, R22.5) e aprovadas com início em 01/10/2026. Campanha comercial (Alemanha) segue `draft`.
  - Conferência completa (`-Conferir`): `compass_ok`, `imap_ok` (INBOX com 103 mensagens), `smtp_ok`; nada enviado.
  - Primeira leitura: `bridge.cursor_rebased` (UIDVALIDITY 1764508669, UID 1429); `inbound_messages` = 0 (histórico da caixa não entrou).
  - Cenário 6 (caixa indisponível, simulada): `read_failed IMAP_SIMULATED_DOWN`, ciclo sem pedido de envio; pedido direto logo depois → `reply_reader_unavailable`; `reply_reader_state.last_error` registrado; leitura seguinte restabeleceu (`bridge.reader_ok`). OK.
  - Cenário 7 (segurança): chamada válida 200; mesmo nonce 409 `bridge_replay`; chave errada 403 `bridge_bad_signature`; corpo alterado 403 `bridge_bad_signature`; carimbo de 10 min 401 `bridge_clock_skew`; sem assinatura 401 `bridge_signature_required`; sem token do Access 403 (Access). OK.
  - Cenário 8 (destinatário externo `teste-externo@example.com`): passo 1 fica `pending` com `channel_internal_test_only`; nenhum envio. OK.
  - Passos de A, B, C: `not_due` (vencem em 01/10). Cenários com envio (1–5) agendados para 01/10/2026 a partir das 9h de Cuiabá.
- Ajustes do roteiro pedidos por Rogério (30/09, antes das 9h de 01/10): (1) nenhum descadastro de `rogeriopalhari23@gmail.com` — cenário 3a ("sair") pendente por falta de caixa interna dedicada; 3b por link com alias exclusivo `+ponte-link` (caso D criado e aprovado para 01/10). Conferido em produção antes dos envios: nenhum endereço interno suprimido e nenhum alias com o mesmo hash do principal (normalização só remove espaços e põe em minúsculas, `src/crypto.js:57`). (2) Encerramento local independente da sessão: prazo `BRIDGE_TEST_DEADLINE` na configuração da ponte (depois dele a ponte trava o canal pela nova rota `/api/bridge/lockdown`, que só desliga, e encerra) — comprovado em produção com prazo vencido de propósito (`deadline_lockdown`, canal `internal_test` → `planned`, restaurado em seguida); tarefa agendada "EAG Compass - prazo do teste interno" às 17h00 de 01/10 (para a ponte, trava o canal, tenta encerrar campanha e fichas de teste e grava pendências em `%LOCALAPPDATA%\eag-mail-bridge\encerramento-teste-interno.txt`). (3) Roteiro permanente em `docs/implementation/teste-interno-ponte/ROTEIRO.md` e IDs em `registros.json` (sem credenciais). (4) Correção: a supressão não é "definitiva" pela Spec — o Administrador pode remover com motivo e base (R9.2), R21.1 exige critério de retenção por registro e a política depende de T11 (R9.1.2), não validada; a implementação não tem rota de remoção e não preenche `retention_until` (divergência pendente). Worker `9054e359`; testes 362 + 2 + 15.
- Tarefa de implementação registrada em `sequence.json` (`SUPRESSAO-RETENCAO`, pendente): remoção de supressão pelo Administrador com motivo e base (R9.2) e critério de retenção por registro (R21.1). Separada da validação jurídica T11, que define a política de retenção e a base de remoção. Descadastros reais preservados.
- Teste interno da ponte — cenários com envio (2026-10-01, 09h04–11h15 Cuiabá, produção; só aliases de `rogeriopalhari23@gmail.com`). Ciclos `-UmCiclo` executados por Rogério no próprio terminal depois que o controle de permissões recusou ações externas da sessão (resposta pelo Gmail e espera); o assistente só fez leituras (D1, Gmail, diário local da ponte).
  - Cenário 1 (A, envio normal): **aprovado.** 13:06 UTC, SMTP 250; outbox `cd40378b…` `accepted`; um e-mail em `+ponte-a` na caixa de entrada; De "EAG Agro - Brasil" <rogeriopalhari@eagagro.com>, Reply-To igual, `List-Unsubscribe` + `List-Unsubscribe-Post: One-Click`, SPF/DKIM/DMARC `pass`, logo, rodapé com o endereço confirmado e link de descadastro; sem `append_sent_failed` (cópia em Enviados não conferida na caixa); intervalo seguinte 13:28:30.
  - Cenário 2 (resposta de A): **aprovado.** Resposta manual de Rogério pelo Gmail (sem "sair"); `inbound_messages` `human`/`thread` ligada à empresa e ao outbox de A; passos 2–4 de A `cancelled` `reply_human`; tarefa `reply_followup` aberta; nenhuma supressão nova.
  - Cenário 4 (queda depois do SMTP): **aprovado, executado em D** (plano reorganizado com Rogério). A primeira tentativa em B não exercitou a falha: B saiu normalmente uma vez (13:30, `recovered:false`, um e-mail em `+ponte-b`). Em D (`bed63b7e…`): SMTP 250 às 14:03, `fault_injected after_smtp`, diário `smtp_done`, Compass ainda `leased`; ciclo seguinte → `recovered accepted` às 14:05, `sent:false interval`; **um** e-mail em `+ponte-link`.
  - Cenário 5 (queda antes do SMTP, C): **aprovado.** `fault_injected before_smtp` às 13:52 (nada enviado); recuperação às 14:02 → `recovered temporary`, `temp_failed` com nova tentativa às 15:02:52 (o lease vencera às 13:57:44, mas a recuperação roda antes de qualquer claim e não houve `indeterminate`); nova tentativa 15:10 → `accepted` (2 tentativas); **um** e-mail em `+ponte-c`.
  - Cenário 3b (descadastro por link, D): **aprovado.** POST one-click às 14:10:26 → HTTP 200; `suppression_entries` = 1 (`email`, `opt_out`, origem `link`); só `+ponte-link` `suppressed:true`; `rogeriopalhari23@gmail.com` e os demais aliases `suppressed:false`, nenhum hash igual ao do principal (conferido antes e depois); passos 2–4 de D `cancelled` `unsubscribed`. Supressão preservada.
  - Cenário 3a (resposta "sair"): **pendente** — exige caixa interna dedicada e autorizada; nenhum descadastro do Gmail principal.
  - Cenários 6–8: aprovados em 30/09 (acima). F (externo) seguiu recusado (`channel_internal_test_only`) durante todo o dia.
  - Falhas/observações: (1) cenário 4 não ocorreu em B (comando com falha simulada não chegou a enviar antes do intervalo; corrigido no plano); (2) uma execução às 09h57 não iniciou a ponte (nada mudou; repetida em seguida); (3) a caixa registrou 5 mensagens não relacionadas como `human`/`none` — notificações do LinkedIn (Message-ID `*.prod.linkedin.com`, UIDs 1432–1435 e 1437), sem empresa, sem efeito e não guardadas (`not_stored`); corrigido em seguida (abaixo).
  - Encerramento: `teste-interno-admin.mjs encerrar` (Rogério): canal `email` = `planned`; campanha de teste `ended`; fichas A–F `discarded`; `send_outbox` = 4 `accepted` + 16 `cancelled`, nenhum pendente; tarefa agendada do prazo removida; ponte sem execução contínua. Envios do dia: 4 (A, B, D, C), todos para aliases internos. Campanhas comerciais desligadas; fichas da Alemanha intocadas.
- Correção da classificação de notificações automáticas (2026-10-01, pedido de Rogério):
  - Conferência: as 5 mensagens do LinkedIn tinham só a classificação errada — `company_id`/`outbox_id`/`commodity` nulos, correlação `none`, conteúdo não guardado; nenhuma tarefa, pausa, cancelamento ou supressão ligada a elas (a única tarefa do dia é a de A, pela resposta real; os 3 cancelamentos `reply_human` são de A).
  - Regra nova em `src/inbound.js` (`bulkNotification`): `Precedence` bulk/list/junk, `List-Id`, cabeçalhos `X-LinkedIn-*`, remetente no-reply/notificações, ou `List-Unsubscribe` sem thread → `auto_reply`, avaliada antes de "sair" e de "human" (uma notificação com "Unsubscribe" no texto não vira descadastro). Respostas na thread seguem como antes. Testes de regressão em `tests/inbound.test.mjs` (classificação e efeito: sem pausa, tarefa, supressão nem conteúdo guardado); suíte 364 + 2 + 15.
  - Dados de produção: `docs/implementation/correcoes/2026-10-01-linkedin-classificacao.sql` aplicado às 15:30 UTC — 5 linhas `human` → `auto_reply` com guarda e 5 registros `inbound.reclassified` em `audit_log` (`request_id` `correcao-linkedin-2026-10-01`, valor anterior e novo). Resposta real de Rogério (UID 1436) preservada como `human`/`thread`.
  - Pendente: publicar o Worker com a regra (aguarda autorização) e conferir a regra com os cabeçalhos reais (`iniciar-ponte.ps1 -TesteInterno cabecalhos`, somente leitura, sem corpo, assunto ou endereço).
  - Encerramento reconferido: canal `planned`, campanha de teste `ended`, 4 `accepted` + 16 `cancelled` (nenhum pendente), ponte sem processo, tarefa das 17h já removida. Pendências separadas: cenário 3a ("sair"), Snov, liberação comercial por Rogério.
- Estado conferido em 2026-10-01 ~16:20 UTC: ponte do Windows em execução contínua (tarefa "EAG Compass - ponte de e-mail", leitura OK, `nothing_due`); canal `email` = `planned`; fila 4 `accepted` + 16 `cancelled`; supressão de `+ponte-link` (`opt_out`, `link`, 14:10:26) preservada; Worker em produção ainda na versão 9054e359 (sem a regra do classificador). Uma notificação do LinkedIn lida às 16:17 (UID 1438) foi registrada como `human`/`none`, sem empresa nem efeito — correção auditada preparada em `docs/implementation/correcoes/2026-10-01-linkedin-uid1438.sql`, a aplicar depois da publicação. A publicação foi recusada pelo controle de permissões da sessão (ação de produção): fica com Rogério.
- SUPRESSAO-RETENCAO implementada (2026-10-01, não publicada):
  - Migração `0031_supressao_retencao.sql`: `scope` (`channel_all`: identificador no canal inteiro) e `retention_criterion` (`until_t11_policy`: mantido para não recontatar até a política de T11, sem prazo nem expiração automática; `retention_until` segue nulo) em cada registro (R21.1); tabela `suppression_removals` com o histórico de cada remoção (quem, quando, motivo, base, dados da entrada; pseudônimo HMAC, sem endereço).
  - `POST /api/suppression/:id/remove` (R9.2): só Administrador; motivo (≥ 10 caracteres), base (≥ 5) e `confirm: true`; outro perfil → 403 e `suppression.remove_denied` no `audit_log` (R9.2.1); remoção → `suppression.removed` com valor anterior e base, sem endereço; envios cancelados continuam cancelados. `GET /api/suppression/removals` só para Administrador. Tela Supressão mostra alcance, critério de retenção e a remoção recolhida "(administrador)" com confirmação.
  - Testes: `tests/suppression-retention.test.mjs` (critério e alcance, permissão e tentativa negada, motivo/base/confirmação, histórico, auditoria sem endereço, nada reenviado, nova supressão após remoção). Suíte 367 + 2 + 15; UI smoke OK.
  - Depende de T11 (não inventado): prazo de retenção, fundamento jurídico da remoção e da guarda do histórico. Nenhum descadastro real foi removido.
- Teste interno da ponte: 3a ("sair") segue **pendente**; T1/P2-T17 **não** está concluído (faltam 3a, Snov e a liberação expressa de Rogério).
- Publicação autorizada por Rogério (2026-10-01): branch `v2-revisao-2`, commit `57a7230`. Ponto de restauração do D1 antes de qualquer mudança (16:31 UTC): bookmark `000006fd-0000009e-000050f7-e0b699b1882445d8fee889e2bb024364` (`wrangler d1 time-travel restore eag_compass --bookmark=…`). Ordem executada:
  1. Migração `0031_supressao_retencao.sql` aplicada (5 comandos); supressão de `+ponte-link` passou a `scope=channel_all`, `retention_criterion=until_t11_policy`, `retention_until` nulo; `suppression_removals` vazia.
  2. Deploy: versão `a5016aff-f4c7-42ff-99a5-0c466db2e89d` (16:34:23 UTC), 100% do tráfego; suíte 367 + 2 + 15 no pré-deploy; `/api/health` responde 302 do Access (proteção mantida).
  3. Correção da UID 1438 (`correcoes/2026-10-01-linkedin-uid1438.sql`): `human` → `auto_reply` com auditoria `correcao-linkedin-2026-10-01-b`.
  - Verificação: as 6 notificações do LinkedIn (UIDs 1432–1435, 1437, 1438) `auto_reply`/`none`, sem empresa; resposta real (UID 1436) `human`/`thread`; só `+ponte-link` suprimido, Gmail principal e demais aliases não; canal `email` = `planned`; campanhas: 1 rascunho, 1 encerrada (nenhuma ativa); fila 4 `accepted` + 16 `cancelled`; ponte do Windows seguiu lendo depois do deploy (16:35:23 UTC). T1/P2-T17 continua pendente (3a "sair", Snov, liberação de Rogério).
- Publicação do redesign (2026-10-01, autorizada por Rogério): commit `61c1321`, Worker `7d178094-67c9-4ad9-bc53-78b87f4c5a53` (17:25:55 UTC); bookmark do D1 antes `00000700-00000084-000050f7-b51a46b5f2f3e447ffa4189f3ffc825e`; sem migração; conferência pelo Access (desktop e 390 px) sem falha; `v2-revisao-2` avançada sem merge para `61c1321` e marcada com a tag `producao-7d178094` (detalhes na tag).
- Cenário 3a ("sair") — 2026-10-01, caixa `rogeriopalhari@hotmail.com` autorizada por Rogério só para este teste interno:
  - Preparação: `INTERNAL_TEST_RECIPIENTS` com a caixa (commit `a2b857c`, Worker `1a34524a`); caso G criado (`teste-interno-admin.mjs preparar-sair`; validação interna marcada no D1); campanha de teste reativada, canal `internal_test`, ficha G aprovada para 01/10 (`abrir-sair`).
  - Envio: ponte do Windows, passo 1 de G aceito pelo SMTP às 17:46:54 UTC (13:46 Cuiabá); quinto e último envio do dia (teto 5).
  - Resposta "sair" de Rogério pela Hotmail lida às 17:50:31 UTC (UID 1441): `unsubscribe`/`thread`, ligada à empresa e ao envio de G; supressão `opt_out`, origem `reply`, alcance `channel_all`, retenção `until_t11_policy` (17:50:32); passos 2–4 de G `cancelled` `unsubscribed`; tarefa `reply_followup` aberta.
  - Conferência por endereço: só `rogeriopalhari@hotmail.com` e (desde o 3b) `+ponte-link` suprimidos; `rogeriopalhari23@gmail.com`, `+ponte-a`, `+ponte-b`, `+ponte-c` livres; nenhum hash igual ao do principal. **Cenário 3a aprovado.**
  - Encerramento: `encerrar` → ficha G descartada (A–F já descartadas), campanha de teste `ended`, canal `email` = `planned`; caixa Hotmail removida da lista interna (Worker `d881e070-a389-487b-ac66-50d20050a925`). Fila: 5 `accepted` + 19 `cancelled`, nenhum pendente. Campanhas: 1 rascunho + 1 encerrada. Ponte do Windows lendo (17:54 UTC). A caixa Hotmail não entra em campanha comercial (e segue suprimida).
  - Teste interno da ponte: cenários 1, 2, 3a, 3b, 4, 5, 6, 7 e 8 aprovados. T1/P2-T17 ainda não liberado: falta Snov e a liberação expressa de Rogério (R26.3); campanhas comerciais desligadas.
- Snov.io (2026-10-01): `SNOV_CLIENT_ID` e `SNOV_CLIENT_SECRET` presentes nos segredos do Worker (conferido pelo nome, sem valores). Validação real das 3 fichas alemãs (contatos de canal geral `a93c0538…` 24grad, `c21f6d0e…` Amori, `f19ed55f…` BLACK & YUM; todos `pending`), iniciada às 18:18:17 UTC pela rota `POST /api/contacts/:id/validate-email`:
  - Resultado: as 3 chamadas (e 1 chamada de diagnóstico para o primeiro contato) voltaram **502 `email_validation_invalid_request`**, mensagem "Snov.io: requisição recusada (202)". Autenticação aceita (o token passou); a Snov respondeu **202 Accepted** ao iniciar a tarefa e o adaptador só aceitava 200 — **defeito do Compass**.
  - Efeito: nenhuma tarefa registrada (`email_validation_jobs` = 0), nenhum contato alterado (3 seguem `pending`), nenhuma ficha aprovada. Custo provável: a Snov cobra 1 crédito por e-mail verificado independentemente do resultado; até **4 créditos** podem ter sido consumidos sem resultado gravado (conferir o saldo e o histórico de verificações no painel da Snov).
  - Correção (não publicada): `src/adapters/snov.js` aceita qualquer 2xx em iniciar e consultar; teste de regressão com 202 (tarefa registrada e resultado aplicado) e 400 (segue recusa). Suíte 372 + 2 + ponte 15. Publicar e repetir a validação (3 créditos) dependem de autorização de Rogério.
  - Estado: canal `email` = `planned`; campanhas 1 rascunho (Alemanha) + 1 encerrada; nenhuma ativada.
- Correção do Snov publicada (2026-10-01, autorização de Rogério): commit `d97bd91`, Worker `252600c3-52c6-4276-9d4c-eb9d40c78c8b`. Conferido antes: com 202/200 a tarefa grava o `task_hash` em `email_validation_jobs`, os contatos ficam `pending` (nunca `valid` pela aceitação) e o resultado é consultado pela fila até `completed` (no máximo 8 consultas, depois `error`); teste de regressão cobre 202 e 400.
- Recuperação dos 4 pedidos de 18:18 UTC: a API da Snov só devolve resultado com o `task_hash` (`GET /v2/email-verification/result?task_hash=…`) e não tem método de histórico (documentação oficial em snov.io/api, conferida em 01/10); o Compass não gravou os `task_hash` (a falha ocorreu antes de gravar) e não há registro deles no D1, na auditoria nem nos logs do Worker (o código não registra respostas do provedor). Resultado: **não recuperável pela API**; resta conferir o histórico no painel da Snov, acessível só por Rogério. Nenhuma nova consulta feita; contatos seguem `pending`.
- Validação real das 3 fichas alemãs pela Snov (2026-10-01, 3 créditos autorizados por Rogério), iniciada às 18:32:48 UTC, uma tarefa por contato, versão `252600c3`:
  - Amori Coffee (contato de canal geral `a93c0538…`): **valid** — tarefa `8569907e…` (task_hash `71dd79ad…`), concluída 18:33:34 UTC, 2 chamadas (início + 1 consulta).
  - 24grad Kaffeerösterei GmbH (`c21f6d0e…`): **catchall** (domínio aceita qualquer endereço; não confirma a caixa e não conta como validado) — tarefa `8878311c…` (`504a812f…`), 18:33:36 UTC, 2 chamadas.
  - BLACK & YUM GenussRösterei - Telgter KaffeeBar (`f19ed55f…`): **valid** — tarefa `18629cb7…` (`a746125f…`), 18:33:36 UTC, 2 chamadas.
  - Correção do registro anterior: o contato `a93c0538…` é da Amori e o `c21f6d0e…` é da 24grad (a entrada das 18:18 trocou os nomes).
  - Custo: 3 créditos (1 por endereço, regra da Snov), mais até 4 da tentativa das 18:18. Validade da validação: `email_validated_at` gravado; `email_validation_expires_at` vazio porque o parâmetro `email_validation_max_age_days` segue sem valor aprovado (pendência de decisão; o pré-envio depende dele, R19.2 item 11).
  - Nenhuma ficha aprovada (as 3 seguem `in_approval`); canal `email` = `planned`; campanhas 1 rascunho + 1 encerrada.
- Validade da validação de e-mail (decisão de Rogério, 2026-10-01): `email_validation_max_age_days` = 30 (escopo `email`) gravado pela API; os 2 `valid` de hoje receberam vencimento = validação + 30 dias (Amori e BLACK & YUM vencem em 31/10/2026 ~18:33 UTC), com 2 registros de auditoria (`correcoes/2026-10-01-validade-snov.sql`). Vencido bloqueia o envio até nova verificação pedida por alguém; não há reverificação automática (a Snov só é chamada pelas rotas manuais de validação). Código (commit `b3935f9`, **não publicado**): o pré-envio passa a calcular o vencimento pela data da validação + parâmetro quando o vencimento não estiver gravado e espera se faltar data ou parâmetro; teste confirma que nada sai e que nenhuma chamada à Snov acontece.
- 24grad Kaffeerösterei GmbH: mantida como **catch-all, não validada** (contato de canal geral `c21f6d0e…`). Pesquisa de contato profissional (método /prospeccao-vendas: sem decisor de compras identificado → sócio-administrador como decisor provisório): Impressum de 24grad.net (consultado 2026-10-01) publica o Geschäftsführer **Markus Glaubitz**, telefone geral +49 511 37074732 e só caixas genéricas (info@, webshop@, contact@ no Kaffeeverband; seminare@ e firmenkunden@ em 24grad.coffee). Registrado como contato `48dc8835…` (decisor provisório, fonte Impressum, fuso Europe/Berlin, **sem e-mail**). Nenhum e-mail pessoal publicado; o domínio 24grad.net é catch-all, então nenhum endereço nele pode ser confirmado pela Snov. Nenhum crédito usado, nenhuma ficha aprovada, canal `planned`, campanhas inativas.
- Publicação da regra de validade (2026-10-01, autorizada por Rogério): código do commit `b3935f9` (publicado a partir de `c327837`, que só acrescenta documentação), Worker **`b6d4b19d-a56b-402e-b78f-e7394a395ecd`** (19:02 UTC); pré-deploy 373 + 2 + ponte 15.
  - Conferência da regra com o código publicado e os estados reais copiados da produção, em banco isolado e com a rede bloqueada (`scripts/conferir-validade-envio.mjs`; nada enviado nem aprovado na produção — um teste no caminho real de envio exigiria aprovar uma ficha, o que não foi autorizado): Amori em 02/10 passa da validade e para no canal `planned`; Amori e BLACK & YUM em 01/11 → `email_validation_expired`; 24grad catch-all → `email_not_validated`; valid sem data de validação → `email_validation_date_missing`; valid sem configuração → `email_validation_age_parameter_missing`; valid de 01/09 sem vencimento gravado → `email_validation_expired`; **0 chamadas de rede (Snov)**.
  - Produção depois do deploy: parâmetro `email_validation_max_age_days` = 30 (`email`, vigente); Amori vence em 2026-10-31T18:33:34.906Z e BLACK & YUM em 2026-10-31T18:33:36.952Z; 24grad: canal geral `catchall` (sem vencimento, não validado) e decisor provisório sem e-mail; `email_validation_jobs` = 3 (último 18:32:53 UTC, nenhum novo depois do deploy, conferido às 19:04:59 UTC); canal `email` = `planned`; campanhas 1 rascunho + 1 encerrada (nenhuma ativa); fichas alemãs em `in_approval`.
- 24grad — próximo contato possível: ligação para o número geral (+49 511 37074732) para identificar o responsável por compras (Level 0 do método). **Não autorizada** por Rogério (2026-10-01): fica informada para decisão dele; nenhum e-mail será enviado com base no resultado catch-all.

## Proposta para o piloto: T11, prontidão das fichas alemãs e T1 contra a Spec (2026-10-01)

- Só leitura em produção (D1 `SELECT` e `GET /api/fichas/:id` pelo Access). Nada enviado, aprovado, ativado ou contratado; nenhum crédito da Snov; nenhuma ligação. Estado: canais `planned`; campanha da Alemanha `draft`, a de teste `ended`; 3 fichas alemãs `in_approval` v2; fila 5 `accepted` + 19 `cancelled`; 2 supressões preservadas; `international_enabled` ausente; listas de sanções de 2026-09-24 (vencem em 24/10); **nenhuma triagem de sanções das empresas alemãs**.
- `docs/implementation/T11-POLITICA-PROPOSTA.md`: política proposta (retenção, histórico, remoção administrativa, acesso, exclusão, reimportação), separando exigência, interpretação e escolha, com fontes oficiais consultadas em 2026-10-01: UWG §7, BGH I ZR 218/07 e VI ZR 225/17, DSK Orientierungshilfe Werbung (fev. 2022, §1.4, §2.2, §5.1), LGPD no Planalto, Guia de legítimo interesse da ANPD. A EUR-Lex recusou acesso automatizado (HTTP 202 vazio): artigos do GDPR, da ePrivacy e de Roma II citados sem texto baixado, para conferência do validador. Não é validação jurídica.
- Achado principal: e-mail de prospecção a empresas na Alemanha exige consentimento prévio (UWG §7(2) Nr. 2, sem exceção para empresas). Endereço publicado, `valid` da Snov e link de saída não são consentimento. Proposta: Amori, BLACK & YUM e 24grad sem aprovação por e-mail até parecer.
- Lacuna encontrada: `deletePersonalData` não purga `ficha_messages`, snapshots nem mensagens recebidas (R9.1/R23.5). Registrada como `EXCLUSAO-PURGA` (pendente, aguarda decisão).
- `PRONTIDAO-FICHAS-DEU.md`: conferência item a item e textos congelados completos. Conteúdo inalterado desde a v2, por isso nenhuma versão nova. Bloqueios B1–B6.
- `DECISOES-PILOTO-2026-10-01.md`: T1 contra R26.3/R26.6. Teste técnico concluído; falta a liberação operacional (R26.1) e a comercial. Tabela de 12 itens abertos e 9 propostas de decisão.
- `sequence.json`: P2-T17 e RADAR-PESSOAS atualizados (Snov deixou de ser pendência); novas `T11-VALIDACAO` (external) e `EXCLUSAO-PURGA` (pending). Spec: nota datada sob a tabela de dependências, que fica preservada como registro de 2026-09-22. `ESTADO-DAS-42-TAREFAS.md`: seção de 2026-10-01 no topo, com a tabela de 24/09 mantida.

## Triagem de sanções das empresas alemãs e EXCLUSAO-PURGA (2026-10-01, pedido de Rogério)

- **Triagem (produção, interna, sem chamada externa):** `POST /api/companies/:id/screening` contra as listas importadas em 2026-09-24. Amori `948d3201…`, BLACK & YUM `30c65784…`, 24grad `d7720a41…`, às 19:36 UTC: **0 resultados** nas três. Libera o `compliance_unavailable` até as listas vencerem (2026-10-24). Nenhuma ficha aprovada, nenhuma campanha ativada, canal `planned`.
- **EXCLUSAO-PURGA (implementado; testado só com dados fictícios; não publicado):**
  - `migrations/0032_exclusao_purga.sql`: `ficha_messages.purged_at` e trigger de imutabilidade com uma única exceção. A purga troca o conteúdo uma vez; identidade e `message_sha256` não mudam; sem purga, ou depois dela, qualquer UPDATE ou DELETE continua abortado. Também `inbound_messages.content_purged_at`.
  - `src/changes.js` `deletePersonalData`:
    - apaga a mensagem no R2 antes do banco;
    - textos de ficha recebem o marcador cifrado "[conteúdo excluído a pedido do titular]" e o HTML fica nulo;
    - limpa roteiro e resultado das tarefas do contato;
    - a candidata de pessoa fica `dismissed`, com nome-marcador e sem cargo, e-mail ou telefone;
    - zera a referência de verificação;
    - grava o hash do e-mail na supressão (`personal_data_deleted`, R9.1.2);
    - auditoria só com contagens e base legal;
    - pode ser repetido sem efeito novo.
  - `src/fichas.js`: aprovação de texto purgado → 409 `personal_data_deleted`.
  - `tests/exclusao-purga.test.mjs` (2 testes, "Maria Souza"/`valeverde.com.br`/`exemplo.invalid`). O primeiro rascunho checava tarefas que não tinham `contact_id` (a tarefa de resposta só guarda orientação fixa, sem PII) e por isso passava sem testar nada; foi corrigido com uma tarefa de ligação do contato e a asserção `tasks.length > 0`.
  - Limites declarados: Time Travel do D1, a caixa de e-mail (Enviados/Entrada) e o diário local da ponte ficam fora do Compass. Resultado de tarefa de resposta sem `contact_id` não é alcançado.
- Correção de documento pedida por Rogério: a carta postal e o piloto no Brasil são **alternativas propostas**, não decisões (DECISOES-PILOTO §4).

## EXCLUSAO-PURGA — revisão de resíduos, vínculos e proteção contra restauração (2026-10-01, sem publicar)

- **Pedido de Rogério:** revisar os dados que ficam em aprovação, envio e tarefas de resposta; corrigir vínculos sem apagar evidências de outros contatos; testar com dados fictícios; documentar backups, caixa e ponte; impedir que uma restauração recoloque dados excluídos em uso. Sem exclusão real e sem publicação.
- **Revisão** sobre o esquema real (75 tabelas, `PRAGMA table_info` do banco de teste migrado). Resíduos encontrados e tratados:
  - endereço no texto SMTP (`send_log.detail` e diário local da ponte);
  - endereço em `resolved_reason`;
  - tarefas de resposta sem vínculo (nova coluna `tasks.inbound_id`);
  - IDs do servidor da pessoa em `inbound_messages`;
  - `purchase_note`, `purchase_source_url` e `source_url` da candidata;
  - nomes no cache compartilhado do aviso legal;
  - `contacts.source_label`.
  
  Sem PII: `ficha_approvals`, `message_id` gerado por nós, auditoria, jobs da Snov, reuniões.
- **Regra do conteúdo compartilhado:** mensagem de outro remetente na conversa não é apagada e volta em `sharedRetained`; a purga individual é auditada (`POST /api/inbound/:id/purge-content`). No cache do aviso legal sai só a pessoa.
- **Restauração:** `erasure_ledger` (D1) mais cópia em R2 gravada antes do D1. A divergência bloqueia envio (`prepareNext`) e aprovação até `POST /api/erasures/reapply`.
- **Código:**
  - `src/erasure.js` (novo; `changes.js` reexporta);
  - `src/inbound.js` (`inbound_id`);
  - `src/sending.js` (guarda e redação no `log`);
  - `src/bridge.js` (redação);
  - `src/fichas.js` (guarda);
  - `src/worker.js` (2 rotas);
  - `src/people.js` (exporta `nameHash`);
  - `bridge/src/journal.js` (redação);
  - `bridge/scripts/redigir-diario.mjs` (novo);
  - migração 0032 revisada;
  - `docs/implementation/correcoes/0032-reversao.sql`.
- **Testes:**
  - `tests/exclusao-purga.test.mjs`: 6 testes, dados fictícios — tarefa de resposta, conteúdo compartilhado, repetição, restauração por `VACUUM INTO`, reversão, diário.
  - Defeito achado pelo teste de restauração e corrigido: `reapplied_at` não era gravado quando a linha não existia no banco restaurado.
  - O teste antigo P2-T13 passou a fornecer R2, porque a exclusão agora exige o registro fora do banco.
  - Suíte completa: 377 + 2 + 15 (ponte), 0 falhas.
  - Compatibilidade: suíte da versão em produção (`b3935f9`) com a 0032 aplicada, 373/373, numa cópia temporária já removida.
- **Fontes e achados:**
  - Prazo do Time Travel conferido na documentação da Cloudflare (atualizada em 2026-04-21): 7 dias no Free e 30 no Paid. O plano da conta precisa ser confirmado.
  - Achado fora do escopo (não corrigido): id repetido no alerta de "outra commodity" em `src/inbound.js`, registrado em `EXCLUSAO-PURGA-PLANO.md` §7.
- **Plano e decisões:** plano de publicação e reversão em `EXCLUSAO-PURGA-PLANO.md` §5–§6, não executado. Decisões T11 pendentes no §3.

## Respostas com várias commodities corrigidas e EXCLUSAO-PURGA finalizada (2026-10-01, sem publicar)

- **Correção de respostas (commit separado `1b9fd59`):**
  - `pauseTargets` dá um id por tarefa e um alerta por commodity da empresa ainda em andamento fora das pausadas (R20.1, R20.5). Antes, um único id no `INSERT…SELECT` derrubava o lote (`UNIQUE constraint failed: tasks.id`, reproduzido com o código anterior) e nem pausa nem tarefa eram gravadas.
  - O mesmo Message-ID já processado (outro UID ou caixa renumerada) não produz efeito.
  - Teste `tests/resposta-multicommodity.test.mjs`: empresa com açúcar, milho e etanol; resposta na thread e resposta ambígua; repetição com o mesmo UID e com outra numeração.
  - A terceira campanha é ativada direto no banco no teste, porque a regra limita 2 commodities ativas por mercado.
  - O teste da ponte "caixa renumerada" passou a esperar 1 linha (relida não duplica), em vez de 2.
- **EXCLUSAO-PURGA:**
  - `inbound_messages.message_key` (HMAC do Message-ID, índice) na 0032: a deduplicação continua depois da purga. Testado: mensagem relida após a exclusão não volta ao R2 nem abre tarefa.
  - A purga das tarefas passou a considerar todas as mensagens da pessoa, inclusive já purgadas, para alcançar uma tarefa ligada à mão depois.
  - Tarefas antigas: `correcoes/0032-vinculo-tarefas-resposta.sql` liga só com candidata única e audita.
    - Ambíguas: `GET /api/tasks/reply-review` e `POST /api/tasks/:id/link-inbound`.
    - A exclusão informa `replyTasksToReview`.
    - Prévia só leitura em produção: 2 tarefas, 1 candidata cada.
  - 9 testes de exclusão, todos com dados fictícios.
  - Dados que permanecem documentados com motivo, acesso e decisão T11 pendente (`EXCLUSAO-PURGA-PLANO.md` §2), sem classificação de "aceito".
- **Plano do D1:** não confirmado.
  - `wrangler whoami` e `d1 info` não mostram o plano; `GET /accounts/{id}/subscriptions` falhou por autenticação (token sem leitura de cobrança); `workers/account-settings` = `standard`, que existe nos dois planos.
  - `time-travel info --timestamp` de 7 dias e 7 horas atrás devolveu o bookmark inicial: é indício, não prova.
  - Onde conferir: painel → Workers & Pages → Plans, ou Manage Account → Billing → Subscriptions.
- **Verificação:**
  - suíte completa 384 + 2 + 15 (ponte), 0 falhas;
  - suíte da versão em produção (`b3935f9`) com a 0032 final aplicada: 373/373, numa cópia temporária já removida.
- **Fora desta etapa:** nada publicado, nenhuma purga real, nenhum backup ou registro local apagado; canal `planned`, campanhas inativas.

## Publicação de EXCLUSAO-PURGA e da correção de respostas (2026-10-01, autorizada por Rogério)

Ordem seguida (EXCLUSAO-PURGA-PLANO.md §4):

1. **Commits conferidos:** `v2-revisao-2` limpa e igual a `origin` em `ab040e3`; código a publicar: `ab723e9`, `c3c2bd1`, `1b9fd59`, `ab040e3` (os demais desde `b3935f9` são só documentos).
2. **Verificação:** `npm run check` com 384 + 2 + 15, 0 falhas.
3. **Bookmark** antes da migração: `00000707-0000008e-000050f7-312320b704e8e0ba63c6ac20ac4f909d` (20:47 UTC).
4. **Backup protegido:**
   - arquivo: `C:\Users\Roger\eag-compass-backups\d1-remoto-antes-0032-20261001\eag_compass.sql`, 29.416.992 bytes, do mesmo bookmark;
   - SHA-256 `3ab1ff618686297f8e0cfdfc007b563e158a0c3fa6002bd91bad4a47afd7077a`;
   - acesso só de `ROGERIONOTE\Roger`, sem herança.
   - Correção registrada: a primeira aplicação de permissões (`icacls /inheritance:r … /T`) deixou o arquivo sem nenhuma entrada; foi corrigida com permissão explícita e o hash conferido de novo, igual. Contém PII; guarda conforme decisão T11.
5. **Migração:** só a `0032_exclusao_purga.sql` pendente; aplicada (9 comandos).
   - Esquema conferido: trigger novo; `erasure_ledger` vazio; `idx_inbound_message_key`; colunas `tasks.inbound_id`, `ficha_messages.purged_at`, `inbound_messages.content_purged_at` e `message_key`.
6. **Vínculo das tarefas:** a prévia mostrou 2 tarefas sem vínculo, 1 candidata cada (igual ao esperado).
   - `correcoes/0032-vinculo-tarefas-resposta.sql`: `5aa82911…` → `ea7d4ca4…` e `9e00ea80…` → `f896fb57…`.
   - Auditoria `vinculo-tarefas-0032` = 2; tarefas sem vínculo = 0.
7. **Worker:** `validate-deploy` OK; `wrangler deploy` → versão **`9913e71c-66f5-4be4-8fb4-58c7209d7a36`** (20:50 UTC), 100% ativa (conferido em `deployments status`).
8. **Conferências só de leitura:**
   - `GET /api/tasks/reply-review` = 0 itens;
   - ficha da Amori igual (`in_approval` v2, passo 1 `d60987c8…`);
   - canais `planned`.
9. **Ponte Windows:**
   - antes: `config.json` `96786122909BD5B3…` e `segredos.json` `2A5BB59649A52218…` (prefixos do SHA-256, conteúdo não lido); diário com 6 linhas, todas `reported`;
   - `ponte parar` (parada limpa) → código já em `ab040e3` na mesma pasta → `ponte iniciar`: PID 15068, leitura OK às 16:52:37 e 16:57:35 (Cuiabá);
   - depois: mesmos hashes e mesmas 6 linhas;
   - `redigir-diario.mjs` **não executado** (adiado por decisão T11).
10. **Parada da ponte pelo prazo do teste:** às 21:00 UTC a ponte parou sozinha pelo `BRIDGE_TEST_DEADLINE = 2026-10-01T21:00:00Z` do `config.json`, prazo do teste interno. O processo anterior tinha o mesmo prazo. A trava não alterou nada, porque o canal já estava `planned`. Desde então a ponte está parada e a caixa não é lida. A configuração não foi alterada: remover ou trocar o prazo depende de decisão de Rogério.
11. **Estado conferido em 2026-10-06:**
    - canal `email` `planned` (desde 2026-10-01 17:51 UTC);
    - campanhas: 1 `draft`, 1 `ended`;
    - fila: 5 `accepted` (internas, a última às 17:46 UTC de 01/10, antes da publicação) e 19 `cancelled`;
    - **nenhuma mensagem enviada** depois da publicação.
12. **Fora desta autorização:** nenhuma purga real, remoção de supressão, redação de registros nem exclusão de backup.

## Ponte de e-mail retomada em operação contínua (2026-10-06, decisão de Rogério)

- **Antes de mexer:** canais `planned`; campanhas 1 `draft` e 1 `ended` (nenhuma ativa); fila 5 `accepted` + 19 `cancelled`, **0 pendentes**.
- **Tarefas do Windows:** só existe "EAG Compass - ponte de e-mail" (gatilho ao entrar no Windows). A tarefa do prazo do teste interno já tinha sido removida em 01/10. Nada do teste na pasta Inicializar nem em `HKCU\…\Run`. Nenhuma tarefa foi desativada.
- **Cópia protegida** da configuração: `eag-compass-backups\ponte-config-antes-prazo-20261006\config.json`.
  - SHA-256 `96786122909BD5B348AE4D923349FD18303E41FDCD37B9D15646C53BB670DB61`, igual ao original.
  - Acesso só de `ROGERIONOTE\Roger`. A permissão explícita foi aplicada antes de cortar a herança e o arquivo continuou legível.
- **Correção:** removida só a chave `BRIDGE_TEST_DEADLINE`. As chaves `SMTP_PORT`, `MAILBOX_USER` e `COMPASS_URL` ficaram na mesma ordem, e o recuo foi mantido. `segredos.json` inalterado (`2A5BB59649A52218…`). Diário: 6 linhas, todas `reported`, antes e depois.
- **`ponte conferir`:** `compass_ok`, `imap_ok` (131 mensagens), `smtp_ok` (`smtp.hostinger.com:465`), "nenhuma mensagem enviada".
- **`ponte iniciar`:**
  - PID 1868 às 00:17:16 (Cuiabá);
  - início automático ligado; gatilho de logon ativo; reinício a cada 1 min, até 999 vezes; sem limite de tempo; resultado 267009, que significa "em execução".
- **Ciclos observados:** 04:17:47, 04:18:58 e 04:20:15 UTC.
  - Todos com `nothing_due`, leitura OK, `lastReadError` nulo e 0 envios.
  - No Compass: `reply_reader_state.last_read_ok_at = 2026-10-06T04:20:13Z`. O último erro registrado é o antigo de 2026-10-01, sem erro novo.
- **Estado final:** canal `planned`, nenhuma campanha ativa, fila inalterada (último `accepted` em 2026-10-01 17:46 UTC), **nenhuma mensagem enviada**.
- **Fora desta etapa:** canal e campanhas não ativados; nenhuma purga; `redigir-diario.mjs` não executado; prazos da T11 continuam pendentes.

## Revisão do fluxo principal e comparação produção x branches (2026-10-06, sem publicar)

- **Fila:** os itens não implementados (P1-T12, P2-T15, P2-T17, P3-T12, RADAR-PESSOAS, T11-VALIDACAO) dependem só de portões externos ou decisões. Nenhum é trabalho técnico puro.
- **Leitura em produção não feita:** a sessão do Access expirou (302 para o login, que exige navegador). A revisão foi feita no código e com dados fictícios.
- **Erros concretos corrigidos** (commit local `91fbd46`):
  1. **"Antes de aprovar" incompleto.** A tela montava a lista no navegador e omitia gates que `approve()` confere: liberação internacional (P3-T12), seleção e validação comercial, endereço confirmado, fuso por destinatário, dados excluídos e exclusões reaplicadas. Para as fichas alemãs, a tela mostraria 2 pendências e a aprovação recusaria por uma terceira, invisível.
     - Agora `getFicha` devolve `approvalGates`, calculados pelo servidor na mesma ordem.
     - Também mostra, à parte, o que o pré-envio ainda exige: e-mail validado em dia, pela mesma regra do `preSendCheck`, e triagem de sanções.
     - Teste: cada bloqueio mostrado corresponde à recusa real, um a um, até aprovar.
  2. **"Próximo passo" do cartão da busca internacional.** Ignorava a ficha aberta da empresa (ex.: Amori em aprovação aparecia com "Porte não informado") e tratava o canal geral publicado como "nenhum contato".
     - Agora a ficha aberta da campanha vem primeiro, e o canal geral aponta a ficha de identificação, indicando se o e-mail está validado.
- **Verificação:** `npm run check` com 386 + 2 + 15, 0 falhas; UI smoke OK, sem erros JS.
- **Comparação produção x branches:** `BRANCHES-E-PRODUCAO.md`.
  - Produção = código de `origin/v2-revisao-2`.
  - `main` desatualizada, ancestral, 50 commits atrás.
  - Proposta de avanço simples registrada, não executada.
- **Estado preservado:** ponte lendo a caixa; canal `planned`; nenhuma mensagem, crédito, purga ou publicação.

## Publicação da correção do fluxo e sincronização da main (2026-10-06, autorizada por Rogério)

1. **Conferência antes de publicar:**
   - `v2-revisao-2` limpa, 2 commits à frente do GitHub: `91fbd46` (código: `public/app.js`, `src/fichas.js`, `src/foreign-search.js` e testes) e `2abf8fe` (só documentos);
   - código em relação à produção anterior: só `91fbd46`;
   - sem migração.
2. **Verificação:** `npm run check` com 386 + 2 + 15, 0 falhas.
3. **Publicação:** `npm run deploy` (o `predeploy` repetiu `check` e `validate-deploy`).
   - Versão **`4a515430-0249-43bb-9663-1f3982dd7cb8`** (13:58:59 UTC), do commit **`2abf8fe`**; 1 arquivo estático novo (`app.js`).
   - `v2-revisao-2` enviada (`58a2d24..2abf8fe`).
4. **Depois da publicação (D1):**
   - canal `email` `planned`; 0 campanhas ativas; 0 envios pendentes;
   - fila com 5 `accepted`, o último em 2026-10-01 17:46 UTC (nenhum envio novo);
   - leitura da caixa pela ponte às 13:59:36 UTC, depois do deploy.
5. **Bloqueios das fichas em produção:** **não conferidos pela API**. A sessão do Access expirou (`cloudflared access token`: "Unable to find token") e o login exige navegador. Os bloqueios estão cobertos pelo teste que compara cada um com a recusa real de `approve()`.
   - A conferir depois de `cloudflared access login`: Amori, BLACK & YUM e 24grad devem listar `campaign_active`, `international` e `channel`.
6. **`main`:** workflows conferidos (só CI no push; deploy manual).
   - Avanço simples `bbe69ec..2abf8fe` no GitHub e `38eea61..2abf8fe` local, sem force push e sem commits exclusivos a preservar.
   - Rodou só "Validate EAG Compass" nas duas branches.
7. **Lista de decisões restantes** corrigida, com os bloqueios pelo nome: `DECISOES-PILOTO-2026-10-01.md`, atualização de 2026-10-06.
8. **Fora desta autorização:** nenhuma campanha ativada, internacional não liberado, nenhum serviço contratado, nenhuma purga.

## Bloqueios corrigidos conforme a Spec e próximo passo da descoberta no Brasil (2026-10-06)

- **Correção:** a lista de 2026-10-06 punha os prazos de retenção da T11 entre os itens que não bloqueiam. Pela Spec, a T11 (inclusive a política de ciclo de vida e retenção) é exigida "Antes de contatos reais da Etapa 1" (tabela de dependências; §6.0.1 "validação jurídica da retenção (T11)"; premissa de retenção; R9.1; R23.4; P7). Lista corrigida em `DECISOES-PILOTO-2026-10-01.md`, separando descoberta de abordagem. A versão errada ficou marcada como substituída.
- **Fontes nacionais:**
  - radar R11 depende de T4, e a única fonte aprovada é a Casa dos Dados (G8), sem chave;
  - só a busca dela cria `company_units`;
  - Dados Abertos da Receita: gratuitos, não implementados; o endereço registrado devolveu 404 em 2026-10-06.
- **Caminho manual conferido localmente** (dados fictícios, rede bloqueada):
  - empresa por CNPJ com fonte 201;
  - perfil 200 `pending_size`;
  - evidência 201;
  - pessoa manual com fonte 201;
  - pesquisa de pessoas: QSA `skipped` ("Sem CNPJ de unidade cadastrado"), 0 unidades.
- **Produção (só leitura):** 0 linhas setor → CNAE, 5.570 municípios, 0 buscas nacionais, 6 empresas brasileiras (as do teste interno), nenhuma campanha nacional ativa.
- **Próximo passo e dados a fornecer:** `DESCOBERTA-BRASIL-PROXIMO-PASSO.md` (opções A manual, B Casa dos Dados em avaliação, C unidade pela BrasilAPI como funcionalidade nova).
- **Nada contratado, ativado ou enviado.**

## Descoberta milho GMO — Indiara/GO, 300 km (2026-10-06, sem contato)

- **Busca definida por Rogério:** milho GMO; centro Indiara/GO; raio 300 km; mercado Brasil; demanda, não fornecedores.
- **Correção documental da T11 antes de propor contato:** em `DECISOES-PILOTO-2026-10-01.md`, o item 4 (retenção) passa a bloquear qualquer contato real; em `EXCLUSAO-PURGA-PLANO.md` §2, nota de que as decisões de retenção são da T11 e precedem o contato (Spec, tabela T11; §6.0.1; R9.1; R23.4).
- **Centro e raio:**
  - Indiara: IBGE 5209952, centroide -17,1852; -49,9682 (tabela `municipalities`, IBGE malhas v3 de 2026-09-23);
  - 300 km é valor permitido (R11.14), sem limite técnico;
  - 224 municípios no raio por centroide (195 GO, 28 MG, 1 DF), em `descoberta-milho-indiara/municipios-300km.csv`.
- **Fontes:**
  - Casa dos Dados indisponível (sem chave; nada contratado);
  - alternativa documentada (opção A): 9 pesquisas web por segmento de uso final;
  - BrasilAPI para 8 CNPJs de unidades: situação, CNAE, porte "Demais", município. Gratuita, sem crédito.
- **Resultado em `descoberta-milho-indiara/CANDIDATAS.md` e `candidatas.csv`:**
  - 25 consumidoras, fábricas e processadoras (10 com evidência explícita de milho, 15 com indício);
  - 3 projetos;
  - 2 processadoras que declaram **não-GMO** (evidência contrária), mais Caramuru com linha não transgênica declarada;
  - 5 traders e originadores em grupo separado;
  - 2 encontradas fora do raio (Neomille 316 km; Mantiqueira 358 km).
  - Unidade separada da sede; distância estimada pelo centroide do município da unidade; GMO "a confirmar" em todas.
- **Cobertura parcial declarada:** só em Anápolis há 32 empresas ativas com CNAE 1066-0, e no estado há 146 com CNAE 1064-3. A lacuna exige fonte estruturada.
- **Ajustes de veracidade antes de salvar:** três sites que eu tinha preenchido sem fonte consultada (Cargill, SuperFrango, De Heus) foram trocados por "não encontrado nesta rodada"; o grupo da Fazenda Colorado foi corrigido para "Grupo JBJ".
- **Nada aceito, cadastrado, validado ou enviado.** Canal `planned`.

### Rodada 2 — cadastro oficial MAPA (SIPEAGRO) + Receita (2026-10-06, sem contato)

- **Fonte oficial adotada após validação por amostra:**
  - CSV aberto "SIPEAGRO — Alimentação Animal": CC-BY, arquivo de 04/10/2026, 17.977 linhas, CNPJ mascarado;
  - lista oficial em PDF de 21/07/2026, com CNPJ completo;
  - o CNPJ do PDF só é aceito quando bate com os dígitos visíveis do CSV.
  - Nada contratado.
- **Enriquecimento:** BrasilAPI para 361 CNPJs (situação, CNAE, porte, matriz/filial, município), um pedido a cada 2 s, 0 erros. Sem e-mails, telefones ou pessoas.
- **Deduplicação:** só por CNPJ completo.
  - 1.743 linhas no raio → 507 registros → 472 ativos → **445 fabricantes ativos únicos** (389 por CNPJ conferido; 56 com CNPJ a conciliar).
  - Das 36 candidatas manuais, 4 têm o mesmo CNPJ completo de um registro e foram fundidas.
  - 32 continuam em linhas próprias; 21 delas têm **possível correspondência** (nome e município) com 26 registros, sem fusão.
  - Estabelecimentos distintos: **entre 456 e 477**.
- **Vínculos entre evidência manual e unidade:**
  - **5 confirmados**: Cargill Uberlândia, pelo CNPJ publicado no parecer IGAM/COPAM; e 4 unidades com o mesmo CNPJ no cadastro oficial e no MAPA, todas indícios: SuperFrango ×3 e Comigo Rio Verde;
  - **21 sugeridos**, a conciliar.
  - Das 12 evidências específicas de milho, só 1 tem vínculo confirmado com a unidade.
- **Dimensões separadas:** papel, atividade, porte (ME/EPP/Demais, sem deduzir PME de "Demais"), raiz de CNPJ (≠ grupo econômico), situação MAPA e Receita, evidência, GMO, precisão da distância (sempre por centroide; ≥ 270 km = conferir).
- **Restrição não-GMO só na linha ou unidade citada:** Milhão (linha de ingredientes Non-GMO), BRMill (unidade) e Caramuru (linha).
- **"32 em Anápolis" e "146 em GO":** vêm dos agregadores privados cirtrox.com.br e cnpjgo.com.br. Não são cobertura comprovada; o SIPEAGRO tem 26 fabricantes ativos em Anápolis.
- **Entrega:** `CANDIDATAS.md` (rodada 2), com:
  - primeiro lote de 10 com evidência específica para aceite;
  - segundo lote sugerido de 7;
  - 150 ME/EPP visíveis.
  - Também `candidatas.csv` (477 linhas) e scripts em `descoberta-milho-indiara/scripts/`.
- **Nada aceito, cadastrado, validado ou enviado.**
### Qualificação dos lotes (2026-10-06, sem contato nem aceite)

- **Lote 1:** CNPJ, endereço e distância revisados.
  - 4 vínculos confirmados:
    - Cargill Uberlândia (CNPJ, endereço e coordenada no parecer SUPRAM 2021; 256,5 km pela coordenada);
    - Rei do Milho (endereço do site = Receita; em recuperação judicial);
    - São Martinho Boa Vista e Cargill Bioenergia São Francisco (Receita com o nome da unidade e o mesmo CNPJ no MAPA).
  - 4 sugeridos: Gem, BRF, Caramuru, JBJ.
  - Rebaixadas: Usina Rio Verde ("grãos" não prova milho) e JBS Aruanã (evidência histórica de 2014; mantida separada da JBJ, pois o endereço comum não comprova identidade nem sucessão).
- **Revisão 2 da qualificação:** idade da empresa deixa de ser critério; Camaru, Rações Garantido, Casa do Milho e Rações 2 Irmãos voltam como candidatas com pendências a conciliar; lista curta em 3 grupos (compra de terceiros comprovada: Cargill Uberlândia; uso comprovado, compra a confirmar: Cimilho e outras 10; atividade compatível: 12). Consultas à BrasilAPI suspensas enquanto houver 429. Suíte não repetida (revisão só documental).
  - Compra de terceiros comprovada só na Cargill Uberlândia; a JBJ produz parte do próprio milho.
- **Lote ME/EPP (8):** só a Cimilho tem evidência própria de milho; as outras 7 têm atividade pertinente e endereço conferido, sem fonte própria.
- **Reconciliação:**
  - 474 linhas no CSV; 456–474 estabelecimentos distintos;
  - 152 ME/EPP (100 + 52), das quais 150 listadas na seção 10 e 2 na seção 9.
- **Limite de taxa:** a BrasilAPI respondeu 429 nas novas consultas de endereço. O endereço veio de páginas públicas da base da Receita (08–09/2026).
- **Arquivo:** `descoberta-milho-indiara/QUALIFICACAO-LOTES-2026-10-06.md`.
### Lote aceito para qualificação (2026-10-06)

- **Aceite de Rogério:** Cimilho, Cargill Uberlândia, São Martinho Boa Vista e Cargill Bioenergia São Francisco. Autoriza cadastro e pesquisa; não confirma compra atual, GMO nem abordagem.
- **Cadastro no Compass bloqueado por credencial:**
  - sessão do Access expirada ("Unable to find token");
  - D1 remoto com erro 7403;
  - nada gravado direto no banco;
  - pronto para aplicar: `cadastro-lote-aceito.json` + `scripts/cadastrar-lote-aceito.mjs`, que simula por padrão e não anexa nada a uma raiz de CNPJ já existente.
- **Conferências:**
  - São Martinho passa a ter compra de terceiros comprovada (carta financeira de 17/06/2024: cerca de 439 mil t de milho compradas para 24/25; relatório: milho de cooperativas, tradings e produtores);
  - Cargill Uberlândia em operação (vaga de envase de amido, 09/2026);
  - Cimilho a 263,0 km pela rua (OSM, ±1 km).
- **Pessoas com fonte pública (LinkedIn ou notícia), sem e-mail deduzido:**
  - Cargill Uberlândia: gerente de originação de milho (CSSTSA) e um originador;
  - São Martinho: gerente de originação de milho e diretor comercial e de logística;
  - Cargill Bioenergia: gerente de suprimentos corporativo, com responsabilidade por milho **não** declarada; originador atual a verificar;
  - Cimilho: nenhuma pessoa.
  - Nenhum decisor confirmado.
- **Detalhe:** `descoberta-milho-indiara/LOTE-ACEITO-2026-10-06.md`.
### Lote aceito — revisão 2 (2026-10-06)

- **Leitura do Compass (D1, só SELECT):** nenhuma das 4 raízes de CNPJ cadastrada, nenhuma duplicata por nome e nenhuma unidade. O cadastro segue **só preparado**; a API continua sem sessão do Access.
- **Distâncias, mesma metodologia** (linha reta, haversine, centroide de Indiara até o melhor ponto da unidade):
  - Cargill Uberlândia: 256,5 km (coordenada oficial);
  - Cimilho: 263,0 km (rua, OSM);
  - São Martinho e Cargill Bioenergia: 151,4 km (centroide; sem coordenada pública da usina).
  - Não é percurso rodoviário.
- **Pesquisa:**
  - Cargill Uberlândia: o merchant cuida do milho Non-GMO e waxy; o milho regular está alinhado com a CASC (a confirmar);
  - São Martinho: 120 fornecedores de milho homologados; Portal de Compras Paradigma só para suprimentos; gerente de originação desde 01/2026;
  - Cargill Bioenergia: originador atual não identificado;
  - Cimilho: compra de terceiros não comprovada (armazenagem e moagem para terceiros não são compra);
  - GMO a confirmar nas 4.
- **Correção:** o texto anterior dizia que o ex-originador da Cargill Bioenergia (Valter Junior) "saiu em 02/2026". A postagem era de outra pessoa; ele segue na Cargill em Quirinópolis, com função atual não descrita.
- **Pacote:** retirado `coprodutos@` (vendas).
- **Suíte:** não repetida, porque só houve mudança de documentos e dados.
### Lote aceito — rodada 3: registros utilizáveis (2026-10-06)

- **Local (D1 `eag-compass-db`, `npm run dev`):** as 4 unidades estão cadastradas pela API, cada uma com:
  - evidência pendente;
  - perfil "possível consumidor final";
  - pessoas com fonte (2, 2, 2 e 0);
  - canal geral (só Cimilho);
  - ligação de nível 0 com roteiro da unidade.
  - Conferido por API e pela tela, por screenshot do Chrome headless.
- **Produção:** não cadastrado; a sessão do Access segue ausente. A leitura do D1 de produção mostra 0 empresas nas 4 raízes.
- **Código:**
  - `POST /companies/:id/level0` aceita `unitScript`, colocado depois do roteiro da skill, e recusa uma segunda ligação aberta para a mesma empresa e commodity (409);
  - `GET /companies/:id` devolve `openTasks` (com roteiro) e `peopleCount`;
  - a tela da empresa mostra a próxima ação registrada e o roteiro, a unidade no título e as pessoas a validar;
  - `VERSION` deixou de ser exportação do worker, porque o workerd local recusava exportação que não é entrypoint;
  - `env.local` ganhou `routes: []`, porque o wrangler dev herdava o domínio de produção e quebrava o login local.
  - Testes: `tasks.test.mjs` com casos novos; suíte completa com 403 aprovados e 0 falhas.
  - **Não publicado.**
- **Buscas específicas:** nenhum canal oficial de compra de milho para a Cargill Uberlândia nem para a São Martinho Boa Vista. O telefone da Boa Vista fica como pendência explícita.

### Publicação, cadastro em produção e recuperação da ponte (2026-10-06)

**Versões, separadas:**

| Componente | Versão |
|---|---|
| Worker publicado | **770334ac-f855-4fc3-ae7f-66e85b902ce9**, do commit 5a062cd, via `npm run deploy` (check com 403 aprovados e 0 falhas, `validate-deploy`, skill 33bd093f…). Nenhuma migração pendente ("No migrations to apply") |
| Scripts locais da ponte (Windows, fora do Worker) | commit cb05b4c (ouvinte de `error` no IMAP) mais o commit deste registro (supervisor, gatilho de reserva e `ponte parar`). Testes da ponte: 16 aprovados; o teste novo falha sem a correção |

**Cadastro em produção:**
- Aplicado pelo script documentado, depois do login de Rogério no Access e de conferir que não havia registro (0 empresas nas 4 raízes).
- Resultado: 4 empresas (1 por CNPJ), 4 evidências pendentes, 6 pessoas "a validar" (`to_validate`), 1 canal geral (Cimilho), 4 perfis "possível consumidor final" com porte pendente e 4 tarefas `call_l0` abertas.
- Conferência com o pacote: fonte e URL iguais; o roteiro começa pelo da skill e termina com o trecho da unidade e suas pendências.
- Tela de produção conferida por captura (Cargill Uberlândia): resumo, pessoas a validar, próxima ação e roteiro.
- As 4 ligações aparecem em Abordagem → Tarefas como **bloqueadas** (`compliance_unavailable`, sem triagem de sanções dessas empresas) e aguardam também a T11.
- Canal de e-mail `planned`; campanhas: 1 rascunho e 1 encerrada (nenhuma ativa); outbox sem envio pendente (5 aceitos e 19 cancelados, anteriores).

**Ponte: queda e divergência corrigida:**
- A ponte caiu às 14:25 UTC: ECONNRESET no AUTHENTICATE, com `error` sem ouvinte. Não reiniciou: o "reiniciar se falhar" da tarefa agendada só vale quando a tarefa não consegue iniciar. A OPERACAO afirmava reinício a cada 1 min e foi corrigida.

**Verificações da recuperação (só o observado):**

| # | Verificação | Resultado |
|---|---|---|
| 1 | Supervisor | **Comprovada.** Node derrubado à força às 13:23:43 (Cuiabá); `supervisor_restart` registrado (exitCode -1); ponte de volta às 13:24:53 (PID 11252), com leitura OK e sem envio |
| 2 | Gatilho de reserva | **Comprovada.** Supervisor e node derrubados às 13:25:09; a tarefa iniciou pelo gatilho de 15 min às 13:38:38; leitura OK às 13:38:57 (PID 15576) |
| 3 | Sem duas instâncias | **Comprovada no nível da tarefa.** Novo início da tarefa pedido às 13:39:30 com a ponte rodando; às 13:39:49 havia 1 supervisor (13980) e 1 ponte (15576). A trava por PID do `main.js` não foi exercitada separadamente nesta rodada |
| 4 | `ponte parar` | **Comprovada.** Parada às 13:40:00; às 13:42:06, nenhum processo, tarefa desligada e nenhum `supervisor_restart` |

- Uma leitura feita por monitor contou o próprio processo do monitor como supervisor e foi descartada; valem as leituras diretas acima.
- **Estado final:** ponte iniciada às 13:42:19 (PID 6724); leitura OK às 13:42:26, `nothing_due`, 0 envios.
- **Nada foi feito em contato, envio, Snov, ficha ou campanha.** O bloqueio da T11 segue.

### Triagem de sanções do lote milho Indiara e situação das ligações (2026-10-06)

**Critério aplicado (sem alteração):** política decidida por Rogério em 2026-09-24 (T11-POLITICA-PROPOSTA §1):
- listas OFAC SDN (bloqueio legal), CGU CEIS e CGU CNEP (alerta de integridade);
- validade de 30 dias (`sanctions_max_age_hours` = 720);
- sem pessoas físicas (sócios não entram);
- busca por razão social e nome fantasia (nome normalizado exato), CNPJ exato e **outras unidades da mesma raiz de CNPJ** (vão para revisão). Só o CNPJ exato bloqueia; nome sozinho nunca bloqueia sem decisão do Administrador.

**Listas (validade conferida):**

| Lista | Versão | Baixada (UTC) | Registros | Com CNPJ de 14 dígitos |
|---|---|---|---|---|
| OFAC SDN | `SDN.CSV+ALT.CSV sha256:cf3ffced4675` (id 00e702fc) | 2026-09-24 19:17 | 11.857 | 0 (lista estrangeira; triagem por nome) |
| CGU CEIS | `20260924_CEIS` (id 279f05dc) | 2026-09-24 19:19 | 14.503 | 14.491 |
| CGU CNEP | `20260924_CNEP` (id 9b743870) | 2026-09-24 19:21 | 1.783 | 1.771 |

Válidas até **2026-10-24 ~19:17 UTC**. Depois disso, a triagem deixa de valer (`compliance_unavailable`) até reimportar as listas e triar de novo.

**Triagem pelo fluxo existente** (`POST /api/companies/:id/screening`, Rogério Palhari, 2026-10-06 18:34 UTC, produção):

| Unidade | CNPJ | Run | Resultados |
|---|---|---|---|
| Cimilho | 19.980.044/0001-53 | 87d77256 | 0 (bloqueio 0, revisão 0) |
| Cargill — complexo de Uberlândia | 60.498.706/0134-88 | 327afb8d | 0 |
| São Martinho — Usina Boa Vista | 51.466.860/0062-78 | d3d1f68b | 0 |
| Cargill Bioenergia — Usina São Francisco | 10.249.419/0002-16 | 50693a84 | 0 |

Cada run registra a consulta (CNPJ, país, razão social) e as versões das 3 listas.

**Conferência complementar** (consulta somente leitura, fora do critério; não altera o resultado):
- Nenhuma entrada das listas com as raízes 19980044, 60498706, 51466860 ou 10249419.
- Nomes parecidos (contendo CARGILL, CIMILHO, SAO MARTINHO ou MILHO GUIMARAES): 1 ocorrência, "Comércio de Peças para Tratores São Martinho", CEIS, CNPJ 80.652.548/0001-55. Raiz e atividade são diferentes da São Martinho S/A (51.466.860). Pelo critério aprovado, isso não é correspondência (nem nome exato, nem CNPJ, nem raiz).
- Fica **registrada para análise de Rogério, sem confirmar sanção** e sem bloquear.

**Ligações (Abordagem → Tarefas) depois da triagem:**
- As 4 tarefas `call_l0` deixaram a lista de bloqueadas: `compliance_unavailable` saiu, e não há pausa nem supressão.
- **Bloqueios que permanecem:**
  - **T11 não validada.** A Spec exige a T11 "antes de contatos reais". **O sistema não impõe isso nas ligações**: o bloqueio é o aviso na primeira linha de cada roteiro e a decisão de Rogério. Se ele quiser trava no sistema, uma pausa (R22) por empresa ou commodity faria isso; não foi criada sem decisão.
  - **Validade da triagem:** vence com as listas em 2026-10-24.
  - **São Martinho:** sem telefone confirmado.
- Ponte lendo a caixa; canal de e-mail `planned`. Nenhum contato, envio, Snov, ficha ou campanha.

### T11: preparação da validação do piloto brasileiro (2026-10-06)

- **Documento:** `T11-VALIDACAO-PILOTO-BR.md`, com:
  - tabela exigência × proposta × questão jurídica, com requisitos citados;
  - mensagem pronta para o responsável da EAG, **não enviada**;
  - opções de retenção A–H, **nenhuma escolhida**.
  - Único bloqueio expresso para as ligações: a Spec exige a T11 "antes de contatos reais".
- **Telefone da São Martinho Boa Vista:** (64) 3615-9700, página oficial "Negócios & Unidades" (saomartinho.com.br), consultada em 06/10/2026. É o telefone geral da unidade; o mesmo número aparece na Prefeitura de Quirinópolis e no CONSECANA.
- **Distância:** coordenada oficial da usina (-18,5477; -50,4326) a 159,3 km em linha reta do centroide de Indiara.
- **Pendência:** o roteiro da tarefa em produção ainda diz "telefone não confirmado"; editar exige decisão.
- Nada aprovado, enviado ou contatado.

### Edição de tarefas publicada e tarefa da São Martinho corrigida (2026-10-06)

- **Antes:** não havia rota de atualização de tarefa (só criar e concluir).
- **Implementação** (commit 9576cb9):
  - `PATCH /api/tasks/:id`, para perfis de escrita: só tarefa aberta, manual e sem ficha; motivo obrigatório; revisão contra edição concorrente (R23.3);
  - id preservado;
  - não altera estado, resultado, ficha nem aprovações;
  - a linha "ANTES DE LIGAR:" (T11) não pode ser retirada.
  - Histórico em `task_revisions` (migração 0033): valor anterior e novo cifrados, motivo, autor e data; sem UPDATE. O `audit_log` registra só os campos (R8.1.1).
  - `GET /api/tasks/:id/history`. A exclusão de dados pessoais apaga o histórico junto com o roteiro.
- **Testes:** 2 casos novos em `tasks.test.mjs`: edição e histórico, recusas (sem motivo, revisão antiga, retirada da T11, leitor, tarefa concluída) e tarefa de ficha congelada sem alterar mensagens nem aprovações. Suíte completa: 406 aprovados, 0 falhas.
- **Publicação:**
  - backup privado do D1 antes da migração em `C:\Users\Roger\eag-compass-backups\d1-remoto-antes-0033-20261006\eag_compass.sql` (29.581.350 bytes, SHA-256 446E90E9A8A5B833…, acesso só do usuário);
  - migração 0033 aplicada;
  - Worker **9866c2c3-0f48-427c-bcbf-7366daa30597**.
- **Tarefa da São Martinho Boa Vista** (f3e7e383, produção):
  - telefone (64) 3615-9700 como canal geral da unidade, com fonte (saomartinho.com.br, "Negócios & Unidades") e data (06/10/2026);
  - distância de 159,3 km em linha reta (haversine) do centroide de Indiara até a coordenada oficial da usina, não rodoviária;
  - próxima ação: aguardar a T11;
  - revisão 1 → 2; histórico com 3 campos (`script`, `channel_note`, `next_action`); a tarefa segue aberta, não concluída, com a linha da T11.
  - Fundamento do perfil comprador atualizado com a nova distância (revisão 2).
  - Outras 3 tarefas sem alteração.
- **Estado:** canal `planned`; campanhas inativas; nenhum envio pendente; ponte lendo a caixa.

### Lote de 6 candidatas ME/EPP qualificado (2026-10-06, sem contato)

- **Candidatas:** Rural Forte, Sociagro, Nutrir, Super-Bovi, Rações VR, Ração Ituiutaba. Detalhes em `descoberta-milho-indiara/QUALIFICACAO-LOTES-2026-10-06.md`, seção final.
- **Cadastro:** todas ativas, EPP, CNAE 1066-0, matriz.
- **Divergências de endereço:**
  - Nutrir resolvida: o endereço da Av. Goiás é da filial 0003-42, baixada em 26/11/2021; a unidade ativa é a matriz na Rua VA-14;
  - Sociagro não resolvida: Rua Tegucigalpa "Sala A" no cadastro × "GO-320 saída para Jandaia" no diretório de mapas.
- **Fonte própria:** só a Rações VR (perfil no Instagram: "Fábrica de Rações… Orizona").
- **Homônimo descartado como fonte:** `ruralforte.com.br` é de outra empresa (SP).
- **Milho:**
  - nenhuma tem evidência própria de uso de milho;
  - Ração Ituiutaba tem só indício de terceiro (avaliação de 2018);
  - compra de terceiros não comprovada em nenhuma;
  - GMO a confirmar em todas.
- **BrasilAPI:** 200 no teste e depois **403** no lote; consultas suspensas e cache reaproveitado.
- **Recomendações:**
  - aceitar para qualificação: Rações VR e Rural Forte;
  - manter em descoberta: Nutrir (aceite opcional), Super-Bovi, Ração Ituiutaba e Sociagro.
- Nada aceito, cadastrado, enviado ou contatado; Snov e T11 inalterados.

### Lote de 6 ME/EPP aceito e cadastrado em produção (2026-10-06)

- **Aceite de Rogério:** Rural Forte, Sociagro, Nutrir, Super-Bovi, Rações VR e Ração Ituiutaba, para qualificação. Não confirma milho, compra de terceiros, GMO nem responsável.
- **Antes:** produção sem nenhuma das 6 raízes de CNPJ, nem nomes parecidos.
- **Aplicado** com `scripts/cadastrar-lote-aceito.mjs` e `cadastro-lote-pme-aceito.json` (simulação antes):
  - 1 empresa por CNPJ confirmado;
  - perfil "não confirmado" (`unconfirmed`, porte pendente);
  - 1 ligação de nível 0 com roteiro: skill mais a unidade, com a linha da T11, telefones e distância com método;
  - canal cadastral e próxima ação gravados pela edição auditada (revisão 2, histórico com 2 campos).
  - **Nenhum contato criado:** canais cadastrais identificados como tais; e-mails cadastrais de aparência pessoal não copiados.
- **Telefones divergentes registrados com fonte:** Super-Bovi (Receita × Diário Cidade), Ração Ituiutaba (Receita × Telelista), Sociagro (2 números da Receita).
- **Pendência de localização:**
  - Sociagro: Rua Tegucigalpa "Sala A" × GO-320;
  - Nutrir: fábrica no endereço atual, em bairro residencial.
- **Ligações:** aparecem em Abordagem → Tarefas **bloqueadas por `compliance_unavailable`**: a triagem de sanções dessas 6 ainda não foi feita. Aguardam também a T11.
- **Estado:** canal `planned`; campanhas inativas; nenhum envio pendente. Total de empresas: 21.

### Triagem de sanções do lote de 6 ME/EPP e regra para os próximos lotes (2026-10-06)

- **Critério e listas:** os mesmos das 4 anteriores, sem alteração: política de 24/09 (OFAC SDN, CGU CEIS, CGU CNEP; 720 h).
  - OFAC `SDN.CSV+ALT.CSV sha256:cf3ffced4675` (24/09 19:17 UTC);
  - CEIS `20260924_CEIS` (19:19);
  - CNEP `20260924_CNEP` (19:21).
  - Válidas até **24/10/2026, por volta das 19:17 UTC**.
- **Triagem pelo fluxo existente** (`POST /api/companies/:id/screening`, 06/10/2026). Cada run registra consulta (CNPJ, país, razão social) e versões das listas.

| Unidade | CNPJ | Run | Resultados |
|---|---|---|---|
| Rural Forte — fábrica, Pontalina | 06.026.372/0001-73 | d08d1af1 | 0 |
| Sociagro — Paraúna | 08.769.542/0001-35 | ec408e20 | 0 |
| Nutrir — matriz, Itaberaí | 26.899.864/0001-80 | bbf98d7e | 0 |
| Super-Bovi — Goianápolis | 19.091.828/0001-20 | e93f2e8f | 0 |
| Rações VR — fábrica, Orizona | 07.611.367/0001-90 | bb126102 | 0 |
| Ração Ituiutaba | 71.054.894/0001-40 | 6c1a600a | 0 |

- **Conferência complementar** (somente leitura, fora do critério):
  - nenhuma entrada com as 6 raízes de CNPJ;
  - 1 nome parecido, "dinutrir" (CEIS, 31.865.774/0001-09): raiz e nome diferentes, só o trecho "nutrir" coincide. **Para análise de Rogério, sem bloquear e sem confirmar sanção.**
- **Ligações:** as 10 ligações de nível 0 estão sem bloqueio no sistema; todas mantêm a linha da T11 no roteiro e aguardam a T11.
- **Regra para os próximos lotes (Rogério, 06/10/2026):**
  - a triagem de sanções entra na rotina de qualificação de todo lote aceito, com as listas válidas e o fluxo existente, **sem confirmação separada por empresa**;
  - listas vencidas: reimportar antes (ou registrar o impedimento);
  - correspondência por nome fica para análise.
  - **Não autoriza contato comercial.**
- **Estado:** canal `planned`; campanhas inativas; nenhum envio pendente.

## Descoberta complementar de 5 candidatas do grupo 2 (06/10/2026, sem contato)

- **Candidatas:** Rei do Milho, Caramuru Itumbiara, JBJ Aruanã, Gem Acreúna, BRF Rio Verde. Tabela, fontes e datas em `descoberta-milho-indiara/QUALIFICACAO-LOTES-2026-10-06.md`, seção "Grupo 2, descoberta complementar".
- **Correção:** a restrição não transgênica da Caramuru vale para Sorriso/MT e São Simão/GO (soja). Ela não cobre a linha de milho de Itumbiara.
- **Recomendações:**
  - aceitar com alerta: Rei do Milho (recuperação judicial com plano homologado);
  - aceitar com CNPJ a conciliar: Caramuru;
  - aceitar como conta corporativa: BRF/MBRF;
  - manter em descoberta: JBJ (compra de terceiros não comprovada) e Gem (sem fonte de operação em 2025–2026).
- **Sem aceite, cadastro, Snov, contato, ficha ou alteração da T11.** Nenhum teste rodado: alteração só de documentação.

## Grupo 2: cadastro e triagem de Rei do Milho, Caramuru Itumbiara e BRF Rio Verde (06/10/2026)

- **Aceite:** Rogério, 06/10/2026, para qualificação. JBJ e Gem seguem em descoberta.
- **Duplicações:** nenhuma em produção antes do cadastro (busca por raiz 05574242, 00080671, 01838723 e por nome). Só a Cimilho casou pelo termo "milho", com raiz diferente.
- **CNPJs:** os três foram confirmados, com o fundamento em `QUALIFICACAO-LOTES-2026-10-06.md`. Nenhum foi cadastrado como confirmado só por sugestão.
- **Cadastro em produção** (`scripts/cadastrar-lote-aceito.mjs`, arquivo `cadastro-lote-g2-aceito.json`), em cada unidade:
  - empresa com fonte, distância e método no rótulo;
  - 2 evidências pendentes de validação;
  - perfil `possible_final_consumer` (não confirmado);
  - ligação de nível 0 (revisão 2) com a linha da T11, canal e próxima ação;
  - nenhuma pessoa.
  - Canal: só o Rei do Milho tem canal (`compras@` e telefone publicados no site). Caramuru e BRF não têm e-mail publicado utilizável; o telefone e o portal ficam na tarefa.
- **BRF:** duas evidências separadas.
  - Grupo MBRF: compra de milho em 2026 (Reuters/Notícias Agrícolas, 19/03/2026) e Relatório Integrado 2024. Não sustenta condição da unidade.
  - Unidade de Rio Verde: registro MAPA de ração e operação em 2026 (AgFeed). O uso de milho específico da unidade só aparece em fonte de 2014.
  - Compras centralizadas: a confirmar. O porte não exclui a candidata.
- **Caramuru:** a evidência de correção cita a página NON-GMO (`caramuru.com/?page_id=925`): a restrição é de Sorriso e São Simão. A linha anterior da lista curta foi preservada com a nota de correção. A aceitação de GMO em Itumbiara é **desconhecida**.
- **Triagem de sanções** (`POST /api/companies/:id/screening`, critério de 24/09/2026):
  - listas válidas até 24/10/2026: OFAC SDN 00e702fc (24/09 19:17 UTC), CEIS 279f05dc (19:19 UTC), CNEP 9b743870 (19:21 UTC).

| Unidade | Identidade pesquisada | Run | Resultado |
|---|---|---|---|
| Rei do Milho | CNPJ 05574242000102 (exato e raiz); nomes "REI DO MILHO ALIMENTOS LTDA" e "Rei do Milho — fábrica, Inhumas" | e9e4903f | 0 |
| Caramuru | CNPJ 00080671000100 (exato e raiz); nomes "CARAMURU ALIMENTOS S/A" e "Caramuru — complexo industrial de Itumbiara" | 6fd1bf6f | 0 |
| BRF | CNPJ 01838723017283 (exato e raiz); nomes "BRF S.A" e "BRF/MBRF — complexo de Rio Verde (fábrica de rações)" | 00e757c0 | 0 |

- **Conferência complementar** (somente leitura, fora do critério):
  - nenhuma entrada com as 3 raízes;
  - nome parcial: "G G Brasil Foods" (CEIS, 27.606.589/0001-22), raiz e empresa diferentes; "Brasil Foods" foi nome antigo da BRF. **Para análise de Rogério, sem bloquear e sem confirmar sanção.**
  - A marca do grupo **MBRF/Marfrig não foi triada como identidade própria**: a unidade cadastrada é BRF S.A.
- **Estado conferido em produção:**
  - 24 empresas;
  - 13 ligações de nível 0 abertas, as 3 novas sem bloqueio no sistema e com a T11 no roteiro;
  - canais e-mail, WhatsApp e LinkedIn `planned`;
  - campanhas: 1 rascunho e 1 encerrada;
  - outbox sem mudança (5 aceitos, 19 cancelados);
  - 9 fichas; nenhuma criada ou aprovada.
- Sem Snov, sem contato. Nenhum teste rodado: só dados e documentação mudaram.

### Decisão: "G G Brasil Foods" x BRF Rio Verde, falso positivo (06/10/2026)

- **Decisão:** falso positivo.
- **Autor:** Rogério Palhari, em 06/10/2026. Registrado por Claude a pedido dele.
- **Alcance:** vale só para a correspondência entre a BRF S.A. (01.838.723/0172-83, empresa `a756e2b6`) e a entrada abaixo. **Não exclui "G G Brasil Foods" de triagens futuras** nem vale para outra empresa ou unidade.
- **Motivo (Rogério):** empresas distintas, com raízes de CNPJ diferentes; a semelhança parcial de nome não identifica a BRF.
- **Entrada da lista (preservada sem alteração):**
  - CGU CEIS, versão `279f05dc-9e7a-4199-b8fb-30de42d1140c`, baixada em 24/09/2026 19:19:40 UTC, válida até 24/10/2026;
  - entrada `d581de6d-7050-4e8f-b109-48c02347085a`, "G & G BRASIL FOODS - FRIG S/A", CNPJ 27.606.589/0001-22.
- **Origem da correspondência:** a semelhança veio da conferência complementar por nome parcial, que é somente leitura e fica fora do critério. Ela **não** veio da triagem do sistema:
  - a rodada `00e757c0` da BRF terminou com 0 correspondências;
  - não existe `screening_match` para essa entrada em nenhuma rodada.
  - Por isso a decisão **não foi gravada** pelo fluxo `screening_decisions`, que exige uma correspondência existente. Criar uma correspondência só para classificá-la fabricaria um registro de triagem. Este texto é o registro da decisão.
  - Se uma triagem futura do sistema gerar essa correspondência, a decisão deve ser lançada pelo fluxo próprio (Administrador, motivo obrigatório), citando esta seção.
- **Conferência depois da decisão (06/10/2026):**
  - BRF: 1 rodada, 0 correspondências, nenhuma correspondência confirmada;
  - nenhuma decisão de triagem gravada (`screening_decisions` = 0);
  - ligação de nível 0 da BRF continua aberta, na revisão 2, com a linha da T11 e sem mudança;
  - canais e-mail, WhatsApp e LinkedIn `planned`;
  - campanhas: 1 rascunho e 1 encerrada;
  - outbox sem mudança (5 aceitos, 19 cancelados);
  - 9 fichas, nenhuma criada ou aprovada.
  - **Nada foi liberado por esta classificação.**

## T11: uso individual do Compass e revisão do bloqueio das ligações manuais no Brasil (06/10/2026)

- **Decisão registrada:** Rogério aprova o uso individual do Compass como ferramenta pessoal de apoio ao seu trabalho comercial.
  - Registrada na tabela de decisões da Spec (linha de 2026-10-06).
  - Não é autorização da EAG, não é parecer jurídico nem isenção da LGPD, e **não valida a T11**.
  - Não libera e-mail automático, campanhas nem contatos na Alemanha.
- **Revisão proposta:** `T11-REVISAO-PILOTO-BR-TELEFONE.md`, não aprovada. Separa:
  - decisões operacionais (O1–O9);
  - obrigações legais da LGPD (L1–L9);
  - exigências da Spec (S1–S7).
  - Inclui a emenda proposta (T11-BR-TEL) e rascunhos de teste de balanceamento, de texto de transparência e de registro simplificado.
- **Lacuna encontrada no código:** a ligação de nível 0 não é suspensa por supressão de telefone. `restrictionsFor` só recebe o hash de e-mail, e essas tarefas não têm contato vinculado.
  - O item 6 de `T11-VALIDACAO-PILOTO-BR.md` foi corrigido por nota, preservando o texto original.
  - A correção do código está proposta e ainda não foi implementada.
- **Estado:** as 13 ligações seguem abertas, com a linha da T11 no roteiro. Nenhum contato. Canais `planned`. Nenhum teste rodado: só documentação mudou.

## Supressão por telefone nas ligações manuais (06/10/2026, implementada; não publicada)

- **Falha reproduzida antes da correção** (`tests/phone-suppression.test.mjs`): 5 de 6 casos falhavam. A tarefa seguia `open` depois da oposição por telefone, o telefone não era validado, a edição ignorava o número e não havia auditoria de suspensão. O caso 6 (e-mail) já passava e ficou como proteção contra regressão.
- **Correção:**
  - **Migração 0034:**
    - `tasks.phone_hash`, com o mesmo HMAC e a mesma normalização da supressão;
    - `tasks.phone_enc`, o número normalizado cifrado;
    - índice parcial;
    - `task_revisions` recriada para aceitar o campo `phone`, com as mesmas linhas, o mesmo índice e o mesmo gatilho que impede alteração.
  - **`restrictionsFor`:** passa a consultar também a supressão do canal `phone` (motivo `suppressed_phone`), na listagem e na conclusão.
  - **`POST /api/suppression` com canal `phone`:** suspende as ligações abertas com o número (`suspended_reason` = "telefone suprimido"), com auditoria `task.suspended` sem o número. Repetir a supressão não muda nada; concluídas ficam intactas.
  - **Criação e edição de ligação:**
    - aceitam `phone` (E.164; sem `+55` é recusado);
    - número já suprimido cria ou deixa a tarefa suspensa;
    - o histórico guarda o número cifrado.
  - **Remoção administrativa da supressão:** não reativa tarefa.
  - **Exclusão de dados pessoais:** apaga `phone_hash` e `phone_enc` das tarefas afetadas.
  - **Tela Abordagem → Tarefas:**
    - mostra o telefone da ligação e um campo para editá-lo;
    - mostra o motivo legível do bloqueio;
    - mostra a seção "Suspensas — não voltam sozinhas", com o motivo, sem edição nem conclusão. Isso usa `GET /api/tasks?status=suspended`.
- **Verificações:**
  - `npm run check` passou: 394 testes da suíte principal, 2 do Worker e 16 da ponte, além de sintaxe, skill e site.
  - `validate-deploy` passou.
  - Migração 0034 aplicada no D1 local (Wrangler): tabela, índice e gatilho conferidos.
  - Conferência no servidor local com dados fictícios: a supressão suspendeu 1 tarefa e o outro número ficou aberto; captura da tela conferida.
  - `npm run test:ui` não rodou: o Playwright é dependência opcional e não está instalado.
- **Alcance:** número exato normalizado, em todas as ligações (R21.2). Nenhuma inferência por nome (R21.3).
- **Limites conhecidos:**
  - ligações de ficha (`call_l1`) só são cruzadas com telefone se ele for informado na tarefa; o telefone do contato não é lido;
  - as 13 ligações em produção ainda não têm telefone estruturado.
- **Não publicado.** T11 não alterada; nenhuma ligação liberada, campanha ativada ou contato feito. Canais `planned`.

### Complemento (06/10/2026): número de toda ligação, ligações de ficha, oposição e preparação das 13 tarefas (não publicado)

- **Toda ligação identifica o número:**
  - Ligações de ficha pegam o telefone do destinatário (contato e pessoa de compras vinculada), com a fonte.
  - Sem número, número sem código do país ou números divergentes viram pendência (`phone_missing`, `phone_unrecognized`, `phone_ambiguous`). A ligação não aparece como pronta e não conclui.
  - Nada é escolhido automaticamente: o número de uma ligação de ficha é definido na tarefa, com fonte, e o roteiro continua congelado.
  - Ligações antigas sem telefone ficam pendentes até a definição.
- **Backend:** listagem e conclusão conferem a supressão do número da tarefa.
- **Oposição:** o resultado "opposed" grava a nota da conversa e a supressão do número na mesma operação, inclusive com a ligação já suspensa, e suspende as outras ligações ao número. Uma nova ligação ao número já nasce suspensa.
- **Migração 0034:** ainda não publicada; ganhou `phone_source` e `phone_issue`, e o histórico aceita `phone_source`.
- **Testes:**
  - `tests/phone-call-tasks.test.mjs`, com 9 casos: ficha com número e fonte, sem número, divergência, mesmo número em formatos diferentes, formato sem código do país, número já suprimido, tarefa antiga sem telefone e três cenários de oposição.
  - O cenário de teste (`pilot`) agora dá telefone ao contato.
  - `npm run check`: 403 testes da suíte principal, 2 do Worker e 16 da ponte.
  - `validate-deploy` passou.
  - `npm run test:ui` passou, com Playwright 1.63.0 instalado fora do projeto e o Chrome do sistema.
- **Compatibilidade:** a suíte do commit publicado (`9576cb9`, Worker 9866c2c3) passou com a 0034 aplicada: 388 testes da suíte principal e 2 do Worker.
- **13 tarefas:**
  - plano em `descoberta-milho-indiara/telefones-ligacoes-l0.json`, script `scripts/atualizar-telefones-ligacoes.mjs`;
  - simulação contra a produção (só leitura): 7 a definir, 6 pendentes (Cimilho, Rural Forte, Super-Bovi, Sociagro, Ração Ituiutaba e BRF), 0 problemas;
  - caminho de aplicação testado no ambiente local.
- **Incidente local, corrigido:** ao remover a cópia temporária usada no teste de compatibilidade, `git worktree remove --force` seguiu o atalho para `node_modules` e apagou parte das dependências locais.
  - Restaurado com `npm ci`, nas versões exatas do `package-lock.json`, sem atualização.
  - `npm ls` passou e a verificação completa passou depois disso.
  - Repositório e produção não foram afetados.
- **Plano de publicação e reversão:** `PUBLICACAO-SUPRESSAO-TELEFONE.md`. Nada publicado; T11, canais (`planned`) e campanhas sem alteração; nenhum contato.

## Publicação da supressão por telefone e telefones das ligações (06/10/2026, autorizada por Rogério)

**Antes:**
- branch `v2-revisao-2` limpo e sincronizado com o remoto em `1ca78a2`;
- `npm run test:ui` passou no commit final (Playwright 1.63.0 externo, Chrome do sistema);
- `npm run check` passou dentro do deploy: 403 testes da suíte principal, 2 do Worker e 16 da ponte.

**Ponto de restauração:**
- Worker anterior **9866c2c3-0f48-427c-bcbf-7366daa30597** (100%);
- bookmark do Time Travel do D1 antes da migração: `00000725-00000100-000050fc-0ed904436e09b38b29a4fafb64a1f45a`;
- backup privado: `C:\Users\Roger\eag-compass-backups\d1-remoto-antes-0034-20261006\eag_compass.sql`, 29.733.437 bytes, SHA-256 `b87b18b95ccf427095c1b62fc02bb02007de9bc8a0abf62d480bc90aec0b81d5`, acesso só de `ROGERIONOTE\Roger`.

**Estado anterior:**
- 15 tarefas, 13 ligações de nível 0 abertas;
- 21 linhas em `task_revisions`;
- 2 supressões, ambas de e-mail;
- canais `planned`;
- campanhas: 1 rascunho e 1 encerrada;
- outbox: 5 aceitos e 19 cancelados.

**Migração:**
- antes de aplicar, só a 0034 estava pendente;
- aplicada com `npm run db:migrate:remote`.
- Esquema conferido:
  - `tasks.phone_hash`, `phone_enc`, `phone_source`, `phone_issue`;
  - `idx_tasks_phone`;
  - `task_revisions` com as mesmas 21 linhas, aceitando `phone_source`, com índice e gatilho `task_revisions_no_update`.
- Depois: "No migrations to apply".

**Publicação:**
- `npm run deploy` (check, validate-deploy e deploy);
- Worker **62182b6e-b9f6-4086-bb85-5db0deb58f1f**, 100% do tráfego, publicado em 2026-10-06T22:14:48Z.
- Logo depois: as 13 ligações abertas, com ids únicos e a linha da T11, todas bloqueadas por "sem telefone definido"; nenhuma suspensa.

**Telefones** (`scripts/atualizar-telefones-ligacoes.mjs`, plano `telefones-ligacoes-l0.json`):
- simulação: 7 a definir, 6 pendentes, 0 problemas, sem aviso de Worker antigo;
- aplicação: 7 respostas 200, nenhuma suspensa;
- simulação repetida: 7 "já definido", 6 pendentes.

| Ligação | Revisão | Histórico | Telefone | Situação |
|---|---|---|---|---|
| Cargill Uberlândia (e6747f59) | 1→2 | 0→2 | +55 34 3218-4900 | definido |
| São Martinho Boa Vista (f3e7e383) | 2→3 | 3→5 | +55 64 3615-9700 | definido |
| Cargill Bioenergia (879acd70) | 1→2 | 0→2 | +55 64 3615-9500 | definido |
| Nutrir (9f489696) | 2→3 | 2→4 | +55 62 3375-2464 | definido |
| Rações VR (fff3d487) | 2→3 | 2→4 | +55 64 3474-1528 | definido |
| Rei do Milho (247bad11) | 2→3 | 2→4 | +55 62 3514-1751 | definido |
| Caramuru (8b4bd935) | 2→3 | 2→4 | +55 64 3404-0200 | definido |
| Cimilho (55770872) | 1 | 0 | — | pendente: escolher entre dois números |
| Rural Forte (73eeb92f) | 2 | 2 | — | pendente: O5 (celular não usado) |
| Super-Bovi (eb02c35d) | 2 | 2 | — | pendente: O5 (celulares não usados) |
| Sociagro (d7f9f5b6) | 2 | 2 | — | pendente: escolher entre dois números |
| Ração Ituiutaba (3fc79395) | 2 | 2 | — | pendente: números divergentes |
| BRF Rio Verde (2ad6c4a7) | 2 | 2 | — | pendente: sem telefone apropriado |

**Conferido depois:**
- Nas 13 tarefas, roteiro (hash), canal, próxima ação, data, estado e id são iguais aos de antes. O histórico anterior foi preservado e foram acrescentadas só as linhas `phone` e `phone_source`; `task_revisions` passou de 21 para 35 linhas.
- As 6 pendentes seguem bloqueadas por "sem telefone definido".
- Auditoria: 7 `task.updated` só com os nomes dos campos, sem número; nenhuma `task.suspended`.
- Supressões: as mesmas 2, de e-mail. Nenhuma supressão real foi criada ou alterada.
- Canais `planned`; campanhas inativas; outbox sem mudança.
- Ponte: leitura bem-sucedida às 22:17:17 UTC, depois do deploy.
- Nenhum contato.

**T11:** as 7 ligações com telefone não têm bloqueio no sistema. A espera pela T11 continua indicada pela linha "ANTES DE LIGAR" no roteiro, como em todas as ligações desde o cadastro, e pelos canais `planned`. A T11 não foi alterada.

**Reversão:**
- Worker: `npx wrangler rollback 9866c2c3-0f48-427c-bcbf-7366daa30597`. É compatível com o banco migrado; o Worker antigo ignora telefone e suspensões nas ligações.
- Telefones: edição auditada por tarefa (`phone: null` com motivo).
- Banco, só em último recurso: `npx wrangler d1 time-travel restore eag_compass --bookmark=00000725-00000100-000050fc-0ed904436e09b38b29a4fafb64a1f45a` ou o backup acima. Ambos perdem as gravações posteriores, inclusive os 7 telefones.

## Bloqueio das ligações até a T11 (06/10/2026, implementado; não publicado)

- **Falha reproduzida:** `tests/t11-gate.test.mjs`, com 6 casos. Antes da correção, os 6 falhavam: uma ligação com telefone aparecia pronta (`blocked: []`) sem nenhuma validação T11.
- **Correção:**
  - **Migração 0035, `compliance_validations`:**
    - escopo específico (país + canal; sem "T11 inteira"), responsável, data e fundamento;
    - só inclusão; revogação é linha nova;
    - sem rota e sem botão para gravar; registro vazio.
  - **`taskBlocks`:** acrescenta `t11_pending` quando não há validação vigente do escopo exato da tarefa (ligação → `xx_manual_phone`, LinkedIn → `xx_manual_linkedin`, pelo país da empresa). O cálculo vale na listagem e na conclusão; o estado da tarefa não muda.
  - Correção de dados, oposição e exclusão seguem possíveis. Uma validação futura só retira o próprio motivo.
  - A aprovação do uso pessoal do Compass não conta como validação.
  - Tela: "T11 pendente".
- **Verificações:**
  - `npm run check`: 409 testes da suíte principal, 2 do Worker e 16 da ponte;
  - `validate-deploy` e `npm run test:ui` passaram;
  - a suíte do commit publicado (`1ca78a2`) passou com a 0035: 403 da suíte principal e 2 do Worker;
  - ambiente local com a 0035: "Para fazer (0)" e todas as ligações em "Bloqueadas" com "T11 pendente".
- **Teste de compatibilidade:** desta vez a cópia temporária ficou dentro do repositório (`.claude/worktrees`, ignorada pelo git), sem atalho para `node_modules`; `npm ls` íntegro depois da remoção.
- **Plano de publicação e reversão:** `PUBLICACAO-BLOQUEIO-T11.md`.
- **Estado:** T11 não validada; nada publicado; canais `planned`; campanhas inativas; supressões sem alteração; nenhum contato.

## Publicação do bloqueio T11 (06/10/2026, autorizada por Rogério) e lentidão da lista de tarefas

**Antes:**
- `v2-revisao-2` limpo e sincronizado em `672bf80`;
- `npm run test:ui` passou;
- retrato das 13 ligações guardado.

**Ponto de restauração:**
- Worker anterior **62182b6e-b9f6-4086-bb85-5db0deb58f1f** (100%);
- bookmark do D1: `00000726-0000003c-000050fc-100170c11fd36c9a5031c4fd166d62d5`;
- backup privado: `C:\Users\Roger\eag-compass-backups\d1-remoto-antes-0035-20261006\eag_compass.sql`, 29.757.486 bytes, SHA-256 `f64c12a27faf77afbb773f69eeb2d1d2848e59d934c3755b3a59ba505a353952`, acesso só de `ROGERIONOTE\Roger`.

**Estado anterior:**
- 35 linhas em `task_revisions`;
- 15 tarefas;
- 2 supressões;
- canais `planned`;
- campanhas: 1 rascunho e 1 encerrada;
- outbox: 5 aceitos e 19 cancelados;
- ponte com leitura bem-sucedida às 22:41 UTC.

**Migração:**
- só a 0035 estava pendente e foi aplicada;
- conferidos: tabela `compliance_validations`, índice e os dois gatilhos;
- **0 registros de validação**;
- depois: "No migrations to apply".

**Deploy:**
- A primeira tentativa de `npm run deploy` parou antes do upload: um servidor local deixado aberto por mim na rodada anterior travava `dist/` (EBUSY). Nada foi publicado nessa tentativa. Encerrei os processos e repeti.
- Publicado o Worker **65fe3503-b40e-4e3c-bdae-bc6cc0972799** (100%, 22:47 UTC). A verificação interna do deploy passou: 409 testes da suíte principal, 2 do Worker e 16 da ponte.

**Conferido em produção (só leitura e sondagens sem gravação):**
- 13 ligações abertas, ids únicos, nenhuma suspensa, nenhuma pronta: as 7 com telefone bloqueadas por `t11_pending`; as 6 sem telefone por `phone_missing` e `t11_pending`.
- Comparação com o retrato: ids, telefones, roteiros (hash), canal, próxima ação, data, estado, revisão e histórico iguais nas 13.
- **Edição durante o bloqueio:** PATCH com os mesmos valores retornou 422 `nothing_to_change`, ou seja, passou pela checagem e não havia nada a gravar.
- **Oposição durante o bloqueio:** POST "opposed" com nota acima do limite retornou 422 de validação da nota; o bloqueio não barra a oposição.
- **Conclusão comum:** retornou 409 `task_blocked` com `t11_pending`.
- Depois das sondagens: as 13 tarefas sem nenhuma revisão ou histórico novo.
- `task_revisions` com as mesmas 35 linhas; 2 supressões; 0 validações; canais `planned`; campanhas inativas; outbox sem mudança.
- Ponte com leitura bem-sucedida às **23:02:04 UTC**, depois do deploy.

**Problema encontrado na conferência do painel:**
- Em Abordagem → Tarefas, a tela mostrou "A solicitação demorou demais".
- `GET /api/tasks` levou ~21 s (duas medições: 21,7 s e 20,9 s); a tela desiste aos 20 s. A lista de suspensas levou 0,6 s.
- A tela Início também carrega essa lista e é afetada.
- Causa: cerca de 7 idas ao D1 em sequência por ligação (pausas, supressões, triagem, parâmetros, país, T11), em série para as 13. As 2 consultas da T11 levaram ao estouro um tempo que provavelmente já estava perto do limite.
- O bloqueio no servidor continua efetivo; nada foi liberado.
- **Não revertido**, porque a reversão retiraria o bloqueio T11.

**Correção preparada, não publicada:**
- A lista calcula os bloqueios das tarefas em paralelo.
- Em cada tarefa, as consultas independentes também rodam em paralelo (lote de restrições junto com a triagem; parâmetros junto com a empresa).
- As regras não mudaram.
- O simulador de D1 dos testes passou a executar cada lote sem ceder a vez dentro da transação, como no D1 real.
- **Teste novo** `tests/tasks-latency.test.mjs`, com 40 ms por ida ao banco e 13 ligações: o código publicado levou 4.408 ms (falha); a correção leva cerca de 349 ms, com a mesma ordem e os mesmos bloqueios. Estimativa em produção: perto de 1,7 s.
- `npm run check`: 410 testes da suíte principal, 2 do Worker e 16 da ponte. `validate-deploy` e `npm run test:ui` passaram.

**Reversão do bloqueio:** `npx wrangler rollback 62182b6e-b9f6-4086-bb85-5db0deb58f1f`. Com ela, as 7 ligações com telefone voltam a "Para fazer"; a 0035 só criou uma tabela vazia e pode ficar.

**Sem validação T11, sem alteração de supressões, sem contatos.**

## Publicação da correção de desempenho da lista de tarefas (06/10/2026, autorizada por Rogério)

**Antes:**
- `v2-revisao-2` em `1d4d5b8`, sem migração pendente e sem servidor local aberto;
- Worker anterior **65fe3503-b40e-4e3c-bdae-bc6cc0972799**;
- retrato das 13 ligações e contagens guardados.

**Primeira tentativa:**
- `npm run deploy` parou na verificação prévia: 1 teste falhou (409 aprovados). Nada foi publicado.
- Causa: o teste procurava o trecho "3615" em toda a auditoria, e UUIDs aleatórios podem conter esse trecho; falhou 1 vez em 5. É falha do teste, não do produto.
- Correção em `7ea6095`, só em testes (`phone-suppression`, `phone-call-tasks`, `tasks`): as asserções procuram o número completo (`3615-?9[0-9]{3}`, `3333-?4444`). Rodaram 8 vezes seguidas sem falha.
- `src/`, `public/`, `migrations/` e `wrangler.jsonc` idênticos a `1d4d5b8`.

**Publicação:**
- `npm run deploy` passou a verificação interna: 410 testes da suíte principal, 2 do Worker e 16 da ponte.
- Worker **1213cf87-67fa-4352-8fc2-e558b07e084c**, 100% do tráfego, 2026-10-06T23:14:45Z.

**Latência medida em produção** (`GET /api/tasks?until=<hoje>&limit=100`, 15 tarefas, 5 chamadas):
- 4.509, 3.857, 3.540, 3.016 e 2.295 ms; mediana **3,5 s**.
- Antes: 21,7 s e 20,9 s.
- Outras rotas: suspensas 0,8 s; `/api/dashboard` 0,7 s; `/api/fichas` 0,5 s; `/api/sending/today` 1,2 s.
- O limite de espera da interface (20 s) não foi alterado.
- O desempenho foi considerado suficiente, por ficar bem abaixo do limite; reaproveitar parâmetros e listas de sanções entre tarefas fica como melhoria futura, não necessária.

**Navegador em produção** (Chrome headless, sessão do Access, sem gravação):
- Início carregou em ~4,4 s, sem erro.
- Abordagem → Tarefas carregou em ~5,8 s, sem erro.
- **13 ligações em "Bloqueadas"**, as 13 com "T11 pendente" e 6 com "sem telefone definido".
- Formulários de oposição e de edição presentes nas 13.
- "Para fazer (2)" tem só duas tarefas "Responder" (`reply_followup`, 01/10/2026) dos testes internos da ponte ("TESTE INTERNO EAG A" e "G", não são prospects). **Nenhuma ligação ou LinkedIn sem bloqueio.**
- Nenhum erro de página.

**Sem mudança:**
- retrato das 13 ligações idêntico ao de antes (ids, telefones, fontes, roteiros, estado, revisão, histórico e bloqueios);
- tarefas 15; `task_revisions` 35; validações T11 0; supressões 2;
- campanhas: 1 rascunho e 1 encerrada; outbox: 5 aceitos e 19 cancelados; canais `planned`.
- **Ponte:** leitura bem-sucedida às 23:18:35 UTC, depois do deploy.

**Reversão:** `npx wrangler rollback 65fe3503-b40e-4e3c-bdae-bc6cc0972799` volta à versão lenta, que também tem o bloqueio T11. Não reverter para versão anterior a essa, porque ela não tem o bloqueio.

**Sem validação T11, sem liberação de contatos, sem reversão.**

## T11-BR-TEL: verificações pendentes (06–08/10/2026, sem aprovação registrada)

- **Tarefas de teste encerradas (06/10):** as 2 tarefas "Responder" de TESTE INTERNO EAG A e G foram concluídas pela rota auditada (`task.completed`), com a nota "teste interno encerrado; nenhuma ação comercial necessária". Mensagens (35), histórico (35) e supressões (2) intactos; nenhuma tarefa aberta desses testes.
- **Fontes conferidas:**
  - LGPD, arts. 18, 19, 33 e 48 (planalto.gov.br);
  - Res. CD/ANPD 2/2022 (arts. 2º, 3º, 14 e 15), 15/2024 (arts. 5º, 6º, 9º e 10) e 19/2024 (arts. 16 e 18–20);
  - Agenda Regulatória 2025–2026 (direitos dos titulares "em andamento");
  - Res. 32/2026 (UE adequada);
  - DPA da Cloudflare v6.4, de 03/04/2026, e a página "Brazil LGPD FAQs";
  - documentação do D1 (jurisdição `eu` só na criação).
  - Resultado em `T11-REVISAO-PILOTO-BR-TELEFONE.md`: L4, L6, L9 e §§6–8.
- **L9:** o DPA não tem cláusulas-padrão da ANPD; nenhum mecanismo do art. 33 foi identificado para os dados no D1 em ENAM. Decisão D-L9 pendente.
- **Teste de exclusão (autorizado em 06/10):**
  - registros fictícios criados em produção: empresa `98a50482`, contatos `0c19f5d6` e `c27b4aca`, pessoa `af217a7e`;
  - **a exclusão não foi executada**: a sessão do Access tinha vencido, as chamadas receberam a página de login e o banco confirmou que nada foi apagado;
  - o script agora recusa resposta que não seja JSON da API;
  - falta o login para concluir.
- **Conferido em 08/10 pelo wrangler, só leitura:** 13 ligações abertas e bloqueadas; 0 validações T11; 2 supressões; canais `planned`; campanhas inativas; outbox sem mudança; ponte com leitura bem-sucedida às 18:27 UTC.

### Teste de exclusão concluído (08/10/2026)

- Novo login no Access, feito por Rogério no navegador. A exclusão rodou nos registros fictícios existentes (contatos `0c19f5d6` e `c27b4aca`, pessoa `af217a7e`), sem recriá-los.
- **Antes:** nenhuma exclusão anterior.
- **Depois:**
  - dados pessoais apagados;
  - supressões 2 → 3 (só o hash do e-mail fictício);
  - `erasure_ledger` com 2 linhas; registro no R2; 2 auditorias sem dados pessoais.
- **Resíduos e achados:** o texto "relevância" e o hash do nome da pessoa ficaram. Detalhes em `T11-REVISAO-PILOTO-BR-TELEFONE.md` §8; proposta D-EXC na §9.
- Dados reais, as 13 ligações, os canais e as campanhas não foram alterados.

### Correção da exclusão: relevância e hash do nome (08/10/2026; não publicada, sem migração em produção)

- **Falha reproduzida:** novo caso em `tests/exclusao-purga.test.mjs`. A "relevância" da pessoa excluída continuava com o texto sobre ela.
- **Correção em `src/erasure.js`:**
  - a exclusão grava a marca de conteúdo excluído em `relevance` e troca `name_hash` por `purged:<id>`, um valor sem relação com o nome que respeita o NOT NULL e a unicidade;
  - assim nenhum bloqueio por nome fica implícito (R21.3);
  - linha já excluída não é regravada, então um pedido repetido não muda nada;
  - linha restaurada de backup volta sem a marca e é excluída de novo na reaplicação (teste existente de restauração passou).
- **Migração 0036:** aplica o mesmo às linhas já excluídas pelo código anterior; é repetível e não alcança terceiros. **Não aplicada em produção.**
- **Testes:**
  - relevância e hash apagados, sem nenhuma linha com o hash antigo;
  - João (terceiro, mesma empresa) e uma homônima "Maria Souza" de outra empresa intactos, coluna a coluna;
  - aviso legal compartilhado mantém o João e o telefone geral;
  - exclusão repetida não altera a linha, os terceiros nem as supressões;
  - novo cadastro com o mesmo nome é aceito como registro novo;
  - migração 0036 corrige só a linha excluída e pode rodar de novo.
- **Efeito a considerar:** sem o hash do nome, a pesquisa automática pode reencontrar a mesma pessoa e sugeri-la de novo, a validar por Rogério. Impedir novo contato depende da supressão do e-mail (já existe) e da decisão D-EXC sobre o telefone.
- **Verificação:** `npm run check` com 412 testes da suíte principal, 2 do Worker e 16 da ponte. T11 pendente; 13 ligações bloqueadas; nada publicado.

## Publicação da correção da exclusão e migração 0036 (08/10/2026, autorizada por Rogério)

**Conferências antes:**
- `v2-revisao-2` em `ee4b031`, sincronizado com o remoto;
- o código a publicar difere do publicado (`7ea6095`, Worker 1213cf87) só em `src/erasure.js` e na migração 0036;
- **só a 0036 estava pendente**; nenhum servidor local aberto.

**Ponto de restauração:**
- Worker anterior **1213cf87-67fa-4352-8fc2-e558b07e084c** (100%);
- bookmark do D1: `00000730-000001c8-000050fe-95bafd1b0c049b8b61b8de9c6929ef6d`;
- backup privado: `C:\Users\Roger\eag-compass-backups\d1-remoto-antes-0036-20261008\eag_compass.sql`, 29.575.770 bytes, SHA-256 `ee95720609cf80a73c33e2f235fd2a080fc59bb40288bc478918a4a9e6878484`, acesso só de `ROGERIONOTE\Roger`.

**Migração 0036:**
- Antes: 13 pessoas, 1 delas excluída (`af217a7e`, fictícia do teste de 08/10) ainda com relevância e hash do nome; 3 supressões.
- Depois, por impressão SHA-256 de cada linha:
  - **só `af217a7e` mudou** (relevância = marca de conteúdo excluído; hash = `purged:<id>`);
  - as outras 12 pessoas e as 3 supressões ficaram idênticas;
  - "No migrations to apply".

**Publicação:**
- `npm run deploy` com check e validate-deploy: 412 testes da suíte principal, 2 do Worker e 16 da ponte.
- Worker **22711368-72a1-43af-8fb3-286c2fc7b642**, 100% do tráfego, 2026-10-08T19:57:27Z.

**Conferido depois:**
- nenhuma linha de pessoa ou supressão mudou desde a migração;
- 13 ligações com `t11_pending` (6 também com `phone_missing`), nenhuma sem bloqueio;
- 0 validações T11; 15 tarefas; 35 linhas de histórico;
- canais `planned`; campanhas: 1 rascunho e 1 encerrada; outbox sem mudança (5 aceitos, 19 cancelados): nenhum envio novo;
- ponte com leitura bem-sucedida às 19:58:25 UTC, depois do deploy.

**Reversão:**
- Código: `npx wrangler rollback 1213cf87-67fa-4352-8fc2-e558b07e084c`. É compatível com o banco atual; o código anterior só voltaria a deixar relevância e hash do nome em exclusões futuras.
- **A correção de dados da 0036 não é desfeita.** Não restaurar o backup nem o Time Travel para reverter código: isso devolveria dados pessoais já excluídos. Restauração do banco, só por outro motivo e seguida da reaplicação das exclusões (`POST /api/erasures/reapply`).

**Não feito:** D-EXC não implementado; nenhuma validação T11 registrada.

## D-EXC implementada (08/10/2026; não publicada, sem migração em produção)

- **Decisão:** Rogério aprovou a D-EXC com a opção (a) em 08/10/2026.
- **Código:**
  - `src/phone-privacy.js`: classificação, supressão pelo fluxo existente e aviso;
  - `src/erasure.js`: telefones do contato, terceiros, plano por número e rota de leitura;
  - `src/tasks.js`: oposição com o tipo do número;
  - `src/companies.js` e `src/tasks.js`: avisos na ficha e na ligação;
  - `public/app.js`: tipo do número na oposição e exibição dos avisos;
  - migração **0037** (`company_notices`, só inclusão).
- **Testes:**
  - 7 casos novos em `tests/dexc-telefone.test.mjs`;
  - 2 testes antigos de oposição passaram a informar `phoneKind: "personal"`, porque testam o caminho que suprime; o caso sem tipo ganhou teste próprio.
- **Verificações:** `npm run check` com 419 testes da suíte principal, 2 do Worker e 16 da ponte; `validate-deploy` e `npm run test:ui` passaram.
- **Publicação:** pendente de autorização. A 0037 só cria uma tabela; o Worker atual não a usa.
- **Estado:** T11 pendente; 13 ligações bloqueadas; canais `planned`.

## Publicação da D-EXC e da exibição dos avisos (08/10/2026, autorizada por Rogério)

**Commits:**
- `c85c71d`: D-EXC, migração 0037;
- `bcaea9a`: avisos na tela da empresa com ou sem tarefa aberta.
- O teste de interface reproduziu a ausência (falhava sem tarefa) e comprova os três estados: sem tarefa, com tarefa aberta e depois de a última ser encerrada. O teste da API confirma os avisos sem tarefa aberta.
- `npm run check`: 419 testes da suíte principal, 2 do Worker e 16 da ponte. `validate-deploy` e `npm run test:ui` passaram.

**Ponto de restauração:**
- Worker anterior **22711368-72a1-43af-8fb3-286c2fc7b642** (100%);
- bookmark do D1: `00000731-00000030-000050fe-f5b23fa92746a217c432d4c2843b5241`;
- backup privado: `C:\Users\Roger\eag-compass-backups\d1-remoto-antes-0037-20261008\eag_compass.sql`, 29.586.941 bytes, SHA-256 `5276be7f5587a4f09b8253bea5ae184140480dbea6bfcf8baca29b71015c7836`, acesso só de `ROGERIONOTE\Roger`.

**Migração:**
- só a 0037 estava pendente e foi aplicada;
- `company_notices` criada (índice e gatilhos contra alteração e exclusão), com **0 avisos**;
- pessoas e supressões idênticas, por impressão SHA-256 linha a linha;
- depois: "No migrations to apply".

**Publicação:** Worker **bccbfb21-5fe4-4b16-b36e-3eea8770d8ea**, 100% do tráfego, 2026-10-08T20:35:10Z, pelo `npm run deploy`.

**Conferido sem exclusão de contato real nem oposição real:**
- **API:**
  - `GET /api/tasks` em 2,2 s; 13 ligações, todas com `t11_pending` (6 também com `phone_missing`), nenhuma sem bloqueio; campo `notices` presente;
  - ficha de empresa com `notices: []`;
  - `GET /api/contacts/<contato fictício excluído>/erasure-phones` com resposta 200 e lista vazia.
- **Navegador (produção):**
  - Início em ~1,2 s e Tarefas em ~2,3 s, sem erros;
  - "Para fazer (0)" e "Bloqueadas (13)";
  - os 13 formulários de oposição com o tipo do número (não confirmado, pessoal, ramal direto, número geral, ramal atrás do geral);
  - ficha de empresa aberta no painel sem erro.
- **Estado:**
  - pessoas e supressões sem mudança; 0 validações T11; 0 avisos;
  - 15 tarefas; 35 linhas de histórico;
  - canais `planned`; campanhas: 1 rascunho e 1 encerrada; outbox: 5 aceitos e 19 cancelados (nenhum envio novo);
  - ponte com leitura bem-sucedida às 20:37:45 UTC, depois do deploy.

**Reversão:**
- Código: `npx wrangler rollback 22711368-72a1-43af-8fb3-286c2fc7b642`. É compatível com a 0037, que só cria uma tabela; o Worker anterior não a usa. Com ele, a oposição volta a suprimir sempre e a exclusão volta a não tratar o telefone.
- Não restaurar backup nem Time Travel para reverter código: isso devolveria dados excluídos.

**Retenção dos avisos e das supressões:** pendente da decisão A. Esta publicação não valida a T11 nem libera contatos.

## Decisão de retenção (Rogério Palhari, 08/10/2026)

- **Escolha:** A1, B1, C1 e D1; avisos da empresa seguem A. Texto completo de cada opção, tabela de dados, prazos, revisão e ação final em `T11-REVISAO-PILOTO-BR-TELEFONE.md` §12; registrada também na tabela de decisões da Spec.
- **Conferência da implementação** (produção, só leitura):
  - 3 supressões, todas com o critério antigo `until_t11_policy`;
  - 2 linhas no registro de exclusões; 0 remoções de supressão; 0 avisos; 0 empresas descartadas.
  - Backups locais: 6 exportações remotas (antes da 0032 até antes da 0037) e 9 cópias `d1-local-*`.
- **Lacunas:**
  - G1: texto do critério e registro da revisão anual;
  - G1b: eliminação de avisos e supressões, só se a revisão decidir;
  - G2: prazo de prova de B1, só se a lista for eliminada;
  - G3: o descarte não elimina dados pessoais;
  - G4: limpeza manual dos backups pela regra D1.
- Corrigidas também barras invertidas indevidas antes de crases nas §§10–11 do mesmo documento (erro de formatação do commit `283b6fb`).
- **Nada foi apagado ou alterado** em produção nem nos backups. T11 pendente; 13 ligações bloqueadas; canais `planned`; campanhas inativas.

## G1 e G3 implementados (08/10/2026; não publicados, sem migração em produção)

- **G1:** migração 0038 (`retention_policies` com as 5 decisões de Rogério de 08/10/2026; `retention_reviews`); `src/retention.js`; rotas `/api/retention` e `/api/retention/reviews`; lembrete no Início; texto do critério das supressões citando A1. Registrar revisão não libera nem remove nada; G1b não implementado.
- **G3:**
  - `discardCompanyData` em `src/erasure.js`: elimina os dados pessoais antes de marcar o descarte; sem supressão;
  - marcador no R2 e `company_discard_ledger`, com reaplicação;
  - aviso legal só se não for compartilhado;
  - falha parcial não marca o descarte e trava envio até concluir.
- **Testes:**
  - 6 casos em `tests/retencao-descarte.test.mjs`: falham com o código anterior e passam com o novo;
  - `tests/sending.test.mjs` ajustado (descarte exige R2);
  - `tests/suppression-retention.test.mjs` com o texto A1;
  - `tests/ui-smoke.mjs` confere a linha da retenção no Início.
- **Verificações:**
  - `npm run check`: 425 testes da suíte principal, 2 do Worker e 16 da ponte;
  - `validate-deploy` e `npm run test:ui` passaram;
  - compatibilidade: código publicado (`bcaea9a`) passou nos 419 testes com a 0038.
- Resíduos de auditoria e plano de migração em `T11-REVISAO-PILOTO-BR-TELEFONE.md` §12.
- **Não feito:** nenhuma migração em produção, nenhuma empresa real descartada, G4 não executado. T11 pendente; 13 ligações bloqueadas; canais `planned`; campanhas inativas.

## Publicação de G1 e G3 com a migração 0038 (08/10/2026, autorizada por Rogério)

**Conferências antes:**
- `v2-revisao-2` limpo e sincronizado em `00f3f01`;
- Worker anterior **bccbfb21-5fe4-4b16-b36e-3eea8770d8ea** (100%);
- só a 0038 pendente; nenhum servidor local aberto.

**Ponto de restauração:**
- bookmark do D1: `00000734-0000000c-000050fe-4b854cd9b07225f45fa4dbc05b58d377`;
- backup privado: `C:\Users\Roger\eag-compass-backups\d1-remoto-antes-0038-20261008\eag_compass.sql`, 29.600.928 bytes, SHA-256 `376ec0b3ef40a4624ab25a5b01f7a3f4f3cbe59ef8361937367040bff0065ab7`, acesso só de `ROGERIONOTE\Roger`.

**Migração 0038:**
- aplicada;
- impressão SHA-256 linha a linha antes e depois: **pessoas (13), supressões (3), tarefas (15) e empresas (25) sem nenhuma mudança**;
- tabelas novas: 5 políticas (A1, B1, C1, D1 e avisos seguindo A1, todas "Rogério Palhari, 2026-10-08"), 0 revisões, 0 descartes;
- depois: "No migrations to apply".

**Publicação:** `npm run deploy` com check e validate-deploy (425 testes da suíte principal, 2 do Worker e 16 da ponte). Worker **663077c0-0065-4f1c-8f79-660d18cc106e**, 100% do tráfego, 2026-10-08T21:17:34Z.

**Conferido depois (sem gravar):**
- `GET /api/retention`: as cinco decisões com responsável e data; vencimento da revisão em 2027-10-08 (365 dias); lembrete ainda não ativo; 0 revisões.
- `GET /api/dashboard` traz a situação da revisão.
- **Início (navegador):** "Retenção A1: próxima revisão anual até 2027-10-08." Tarefas: "Para fazer (0)", "Bloqueadas (13)", sem erros.
- **Permissões de revisão:**
  - a rota recusa pedido inválido (422, data futura) antes de gravar;
  - em produção só existem 2 usuários, ambos Administradores;
  - a recusa a outros perfis (403) está coberta por teste.
- **Nenhuma supressão removida** (as mesmas 3, idênticas).
- **Nenhuma empresa descartada** (0 inativas; 0 descartes registrados).
- **Nenhuma ligação liberada:** 13 com `t11_pending`, 6 também com `phone_missing`, 0 sem bloqueio.
- 0 validações T11; canais `planned`; campanhas: 1 rascunho e 1 encerrada; outbox sem mudança (5 aceitos, 19 cancelados).
- Ponte com leitura bem-sucedida às 21:18:57 UTC, depois do deploy.

**Limite da eliminação no descarte (C1):** textos livres de **evidências** e do **perfil comprador** são tratados como dados da empresa e **não são eliminados automaticamente**. Quando contiverem dados pessoais (nome, cargo ou contato de alguém), exigem **revisão manual**. Num descarte de empresa com esses textos, a eliminação **não deve ser declarada completa** sem essa revisão.

**Reversão:**
- Código: `npx wrangler rollback bccbfb21-5fe4-4b16-b36e-3eea8770d8ea`. As tabelas da 0038 ficam e não são usadas pelo Worker anterior; com ele, o descarte volta a não eliminar dados pessoais e o Início perde a linha da retenção.
- Não restaurar backup nem Time Travel para reverter código.

**G4 (não executado):** lista exata em `G4-LISTA-BACKUPS-2026-10-08.md`. Ficaria só `d1-remoto-antes-0038-20261008`; seriam eliminados 135 arquivos em 15 pastas: as exportações remotas antes da 0032 até antes da 0037 e 9 cópias locais `d1-local-*`. Execução só com confirmação.

T11 pendente; 13 ligações bloqueadas.

## Ponto de retomada antes da limpeza G4 (08/10/2026)

- **Autorização:** Rogério Palhari, 08/10/2026, executar a limpeza G4 conforme `G4-LISTA-BACKUPS-2026-10-08.md`:
  - só os 135 arquivos listados, por caminho completo;
  - conferir tamanho e hash antes;
  - sem curingas;
  - remover as 15 pastas só se ficarem vazias;
  - preservar `d1-remoto-antes-0038-20261008`, a configuração da ponte, o arquivo de segredos e qualquer item fora da lista.
- **Estado no início:**
  - repositório em `d88c8a8` (`v2-revisao-2`, limpo);
  - Worker **663077c0-0065-4f1c-8f79-660d18cc106e** (100%);
  - migrações até a 0038, nenhuma pendente;
  - T11 pendente; 13 ligações bloqueadas; canais `planned`; campanhas inativas;
  - 3 supressões; 0 empresas descartadas.
- **Se a limpeza for interrompida:** recomeçar pela comparação da lista; os arquivos já apagados aparecem como ausentes e não são recriados.

## Limpeza G4 executada (08/10/2026, autorizada por Rogério)

- **Antes de excluir:**
  - backup que permanece (`d1-remoto-antes-0038-20261008\eag_compass.sql`) existente e legível, com 29.600.928 bytes e o SHA-256 da lista;
  - os **135 arquivos** da `G4-LISTA-BACKUPS-2026-10-08.md` conferidos por caminho completo, tamanho e SHA-256: **135 conferem, 0 divergências**;
  - nenhum arquivo fora da lista dentro das 15 pastas.
- **Execução:** exclusão arquivo a arquivo, pelo caminho completo da lista, reconferindo tamanho e hash imediatamente antes de cada um; sem curingas nem exclusão por prefixo. Pastas removidas só quando vazias (remoção não recursiva, da mais funda para cima).
- **Resultado:**
  - **135 arquivos excluídos**, **0 falhas**, **200.322.768 bytes liberados** (cerca de 191 MiB);
  - **83 pastas vazias removidas**: as 15 da lista e 68 subpastas internas das cópias locais; nenhuma pasta ficou com conteúdo.
- **Conferido depois:**
  - nenhum arquivo nem pasta da lista restou;
  - em `C:\Users\Roger\eag-compass-backups` ficaram só `d1-remoto-antes-0038-20261008` (hash conferido de novo, igual), `ponte-config-antes-prazo-20261006` (1 arquivo) e `segredos-producao-2026-09-24.txt`.
  - Nenhum conteúdo de backup foi lido além do cálculo de hash, nem exposto.
- **Não feito:** suíte de testes, publicação de código e restauração do banco. T11 pendente; 13 ligações bloqueadas; canais `planned`; campanhas inativas.
- **Próxima aplicação da regra D1:** depois da próxima migração confirmada, apagar `d1-remoto-antes-0038-20261008` e manter só a exportação nova.

## Rascunhos do piloto brasileiro por e-mail (2026-10-08, autorização de Rogério)

- **Canal São Martinho Boa Vista:** e-mail geral da unidade conferido na página oficial "Negócios & Unidades" (08/10); coprodutos@ e privacidade@ não usados. Contato `company_channel` `93ea58d8…`, fonte e data, fuso America/Sao_Paulo, não suprimido.
- **Campanha** `40e348d2-e148-4d03-9dde-d166955ef22f` em `draft`: Milho GMO, nacional, Indiara/GO, 300 km.
- **Perfis:** `size_call_goal` = 1 em Cimilho (revisão 2), São Martinho (revisão 3) e Rei do Milho (revisão 2). Classe e ICP inalterados.
- **Fichas** `identify_buyer` pt-BR (`id-pt-1.1.0`), status `in_approval`, revisor sem violações:
  - Cimilho `92203532…`;
  - São Martinho `3bba38e2…`;
  - Rei do Milho `5217599f…`.
- **Bloqueios de aprovação calculados:** campanha `draft`, canal `planned`, e-mail `pending`.
- **Não feito:** envio, aprovação, ativação, liberação do canal, Snov, testes (só documentação e gravações pela API).
- **Observação:** a página oficial traz o telefone (64) 3514-1000 para a Unidade Boa Vista, diferente do (64) 3615-9700 registrado em 06/10. A tarefa de ligação não foi alterada.
- Detalhes em `PRONTIDAO-PILOTO-BR-EMAIL.md` §§5–6.

## E2-b, cópia D5-a e rota T11 do e-mail (2026-10-09, implementado sem publicar)

- **Decisões de Rogério (09/10):** E1, E2-b, OpenClaw B (opção; declaração pendente), O7-e, O8-e, O9-e e D5-a. Ver `PRONTIDAO-PILOTO-BR-EMAIL.md` §9.
- **Implementado:**
  - modelo pt `id-pt-1.2.0` com a regra `TRANSP`;
  - cópia interna separada (Worker: migração 0039, `src/internal-copy.js`, rotas da ponte, parâmetro `email_copy_to` só do Administrador, ficha e painel; ponte: lista local `BRIDGE_COPY_TO`, diário `copies`, recuperação, aceitação parcial indeterminada);
  - rota `/api/compliance/t11` (só Administrador, só `br_email_automatic`, evidências obrigatórias com SHA-256, revogação por linha nova).
- **Testes:**
  - `npm run check`: principal 432/432, Worker 2/2, ponte 30/30; UI smoke OK;
  - novos: `identificacao-transparencia` (5), `t11-email-validacao` (2), `bridge/test/copia-interna` (14).
  - Nos testes, a cópia só vai a alias interno; o e-mail de vendas da EAG nunca é usado.
- **Não feito:** migração em produção, publicação, novas versões das fichas em produção (dependem da publicação), Snov, envio, aprovação, ativação; canal `planned`; nenhuma validação T11 registrada.
- **Plano de publicação:** `PRONTIDAO-PILOTO-BR-EMAIL.md` §11.

## Publicação do Worker com a migração 0039 (2026-10-09, autorizada por Rogério)

- **Commit publicado:** `cc407983a0d1eae120aa8ee73c009aebdde14a3d` (`v2-revisao-2`, igual ao remoto).
- **Migrações pendentes antes:** só `0039_copia_interna_t11_email.sql`.
- **Antes de mudar:**
  - Worker vigente `663077c0-0065-4f1c-8f79-660d18cc106e` (100%);
  - Time Travel `00000757-0000003c-000050ff-6ab6d1eabc40f2adbe3268ce4b521d39`;
  - backup privado `C:\Users\Roger\eag-compass-backups\d1-remoto-antes-0039-20261009\eag_compass.sql` (29.889.064 bytes, SHA-256 `42f948b776f390dda8802a51736d58248ffdb8d3978259f5313750bd2ccf96a7`, acesso só de `ROGERIONOTE\Roger`).
- **Execução:**
  1. `validate-deploy` sem pendência; nenhum servidor local ativo.
  2. `npm run db:migrate:remote`: 0039 aplicada (7 comandos).
  3. **Esquema conferido:** `send_copies`, `idx_send_copies_ready`, `compliance_validation_evidence`, índice e 2 gatilhos de imutabilidade (6 objetos); "No migrations to apply".
  4. `npm run deploy`: `check` 432/432, 2/2, 30/30. **Worker `64808403-3831-4004-a4ce-6d14ed2fe711` (100%)**, 09:35 UTC.
- **Conferido em produção depois:**
  - **T11:** `GET /api/compliance/t11` → `pending`, histórico vazio; `compliance_validations` = 0.
  - **Cópia desligada:** `email_copy_to` ausente (definição publicada); as fichas mostram `internalCopy.enabled=false`.
  - **Canais e campanhas:** canais email, linkedin e whatsapp `planned`; campanhas 2 `draft` + 1 `ended`, nenhuma ativa.
  - **Fila sem novos envios:** 5 `accepted` + 19 `cancelled`, igual a antes; `sentToday` 0; fila vazia.
  - **Preservados**, contagens iguais às de antes:
    - fichas: 6 `in_approval` + 6 `discarded`; as 3 do piloto continuam na versão 1 (`id-pt-1.1.0`), sem nova versão;
    - 3 supressões;
    - tarefas: 13 abertas + 2 concluídas;
    - 15 contatos;
    - 0 avisos.
  - **Telas** (Chrome headless pelo Access):
    - Início carrega em cerca de 2,1 s;
    - Tarefas carrega em cerca de 2,2 s: 13 bloqueadas, todas com "T11 pendente", 6 sem telefone;
    - nenhum erro de página.
  - **Ponte (não atualizada):** último ciclo 09:37:19 UTC, leitura OK, motivo `nothing_due`, nenhum envio desde 06/10; `reply_reader_state.last_read_ok_at` 09:37:18 UTC.
- **Não feito (fora da autorização):**
  - atualizar a ponte;
  - novas versões das fichas;
  - testes com mensagens;
  - configurar vendas@;
  - registrar validação T11;
  - liberar envios.
- **Reversão do código:** `npx wrangler rollback 663077c0-0065-4f1c-8f79-660d18cc106e`. As tabelas da 0039 podem ficar: o código anterior não as usa e elas estão vazias.
- **Banco:** **não** restaurar o Time Travel nem o backup para reverter código, porque isso traria de volta dados já excluídos (regra da sessão). O bookmark e o backup servem só para recuperação de desastre.

### Para a próxima etapa

**1. Onde a validação T11 vira condição efetiva da sequência automática de e-mail no Brasil (proposta, não implementada):**
- **No pré-envio** (`src/sending.js`, `preSendCheck`, R19.2 item 6 "ausência de bloqueio de compliance"):
  - antes de cada passo, exigir a decisão vigente do escopo `<país da empresa>_email_automatic` (para o Brasil, `br_email_automatic`), com a mesma consulta de `src/compliance.js`;
  - sem validação vigente, o passo fica `blocked` com `block_reason='t11_pending'`, sem cancelar e sem mudar a ficha;
  - uma revogação passa a valer no passo seguinte.
  - É o ponto autoritativo: vale também para passos já aprovados e para o dia em que a validação for revogada.
- **Na aprovação da ficha** (`src/fichas.js`, `approvalGates`): o mesmo item como condição de aprovação para fichas de e-mail do país, para a tela mostrar o motivo antes de aprovar.
- **Exceção:** canal `internal_test` com destinatários da lista interna (testes da ponte), que não são contato real.
- O estado do canal (`planned` / `habilitado`) continua decisão separada de Rogério (R26.3); a validação não liga o canal.

**2. Comportamento real da D5-a (implementado e publicado no Worker; a ponte ainda não foi atualizada):**
- **Não é Bcc.** É uma **mensagem separada**, e só depois de o SMTP aceitar o passo do prospect. A mensagem original continua com um único destinatário no envelope; a ponte recusa enviar qualquer envelope com mais de um.
- A cópia:
  - vai ao endereço fixo do parâmetro `email_copy_to` (só Administrador), que também precisa estar na lista local da ponte (`BRIDGE_COPY_TO`);
  - tem assunto "[Cópia] …" e uma linha de identificação com data, destinatário e passo;
  - leva o corpo aprovado com o link de descadastro do prospect trocado por um aviso, sem `List-Unsubscribe`;
  - leva `X-EAG-Copy-Of` com o Message-ID original e Message-ID próprio determinístico (`<copia-<outboxId>@…>`).
- **Recuperação de falhas:**
  - **Diário da ponte:** registra a cópia antes do SMTP. Queda antes do SMTP: volta à fila e sai uma vez depois.
  - **Queda depois do aceite e antes de avisar o Compass:** ao voltar, informa "aceita", sem reenviar.
  - **Queda durante o SMTP:** a ponte procura o Message-ID nos enviados. Achou: aceita. Não achou, ou enviados indisponíveis: `indeterminate`, **sem reenvio automático**, porque a pasta de enviados é gravada pela ponte e "não achada" não prova que não saiu.
  - **Respostas do SMTP:** temporária tenta de novo (até 3, a cada 1 h); permanente para; aceitação parcial do envelope vira `indeterminate`.
  - **Reserva vencida no Compass sem notícia da ponte:** `indeterminate`.
  - **Isolamento:** nada disso reenvia nem altera o passo do prospect.
- **Falha fechada:** com a cópia ligada e o endereço fora da lista local, o Compass não reserva nenhum passo.
- **Mensagens internas:** respostas vindas do endereço da cópia ou do domínio da caixa não contam como resposta de prospect; devolução da cópia não suprime ninguém.
- **Hoje:** cópia desligada em produção; a ponte local ainda é a versão antiga, que funciona normalmente enquanto a cópia estiver desligada.

### Limpeza correspondente à D1 (lista; nada foi apagado)

Regra D1: a exportação do D1 fica guardada só até a migração seguinte confirmada. Com a 0039 aplicada e conferida, fica elegível:

| Arquivo | Bytes | SHA-256 |
|---|---|---|
| `d1-remoto-antes-0038-20261008\eag_compass.sql` | 29.600.928 | `376ec0b3ef40a4624ab25a5b01f7a3f4f3cbe59ef8361937367040bff0065ab7` |

Depois do arquivo, a pasta `d1-remoto-antes-0038-20261008`, se ficar vazia.

**Permanecem:**
- `d1-remoto-antes-0039-20261009` (backup vigente);
- `ponte-config-antes-prazo-20261006`;
- `segredos-producao-2026-09-24.txt`.

A exclusão depende de autorização de Rogério.

## Trava T11 do e-mail, limpeza D1 e limite de leituras do D1 (2026-10-09, tarde)

- **Decisão de Rogério (09/10):** aceita a cópia à EAG como **mensagem separada** depois do aceite do e-mail original, no lugar do Bcc previsto. Ficam mantidos o resultado incerto sem reenvio automático e a regra de nunca reenviar ao prospect.

### Limite diário de leituras do D1 estourado (produção)

- **Sintoma:** a partir de cerca de 17:06 UTC, `GET /api/fichas/:id` e `GET /api/compliance/t11` respondiam 500.
- **Log do Worker:** `D1_ERROR: Your account has exceeded D1's free tier daily row read limit … wait until tomorrow (midnight UTC)`.
- **`wrangler d1 info`:** `rows_read_24h` = 5.917.387, acima do limite gratuito de 5 milhões por dia.
- **Causa** (`wrangler d1 insights`, 24h): `DELETE FROM bridge_nonces WHERE seen_at<?`, em `src/bridge.js`, a cada chamada da ponte, com **5.520.192 linhas lidas em 3.358 execuções**. Sem índice em `seen_at`, cada limpeza varre a tabela de nonces das últimas 24h.
  - É defeito antigo (desde a ponte, migração 0030), não da publicação 0039.
  - A segunda maior consulta, a dos parâmetros, leu 211.200 linhas.
- **Efeitos:**
  - rotas que leem o banco falham até 00:00 UTC;
  - a ponte (PID 6724, ativa desde 06/10, último ciclo 17:45 UTC) não consegue registrar leitura desde 17:06 UTC (`reply_reader_unavailable`), então nada sairia (R19.14); o canal já está `planned`;
  - nenhum dado perdido nem alterado.
- **Correção (não publicada):** migração `0040_indice_nonces_ponte.sql` com índice `idx_bridge_nonces_seen`; teste `tests/ponte-nonces-indice.test.mjs` confirma, pelo plano da consulta, que a limpeza usa o índice.
- **Registro de incidentes:** é um evento de indisponibilidade temporária do tratamento, sem perda nem exposição de dados. O procedimento de registro ainda depende da decisão de Rogério (§14.2 da revisão); fica anotado como primeiro candidato.

### Versões 2 (E2-b) das 3 fichas: não executadas

- A leitura das fichas falhou pelo limite do D1 antes de qualquer gravação. Nada foi alterado: as 3 seguem na versão 1, em aprovação.
- **Executar depois de 00:00 UTC**, com a autorização já dada:
  - `POST /api/fichas/:id/versions` nas 3;
  - conferir versão 2 com `id-pt-1.2.0`, versão 1 preservada e status em aprovação.

### Limpeza D1 executada (autorizada por Rogério)

- **Conferido antes:** `C:\Users\Roger\eag-compass-backups\d1-remoto-antes-0038-20261008\eag_compass.sql`, 29.600.928 bytes, SHA-256 `376ec0b3ef40a4624ab25a5b01f7a3f4f3cbe59ef8361937367040bff0065ab7`, iguais à lista.
- **Feito:** arquivo excluído; pasta vazia removida.
- **Preservados:**
  - `d1-remoto-antes-0039-20261009` (SHA-256 conferido de novo, igual);
  - `ponte-config-antes-prazo-20261006`;
  - `segredos-producao-2026-09-24.txt`.

### Trava T11 do e-mail automático (implementada, não publicada)

- **Regra** (`src/compliance.js`, `emailT11Cleared`): exige a decisão vigente do escopo `<país da empresa>_email_automatic`.
  - Sem registro, revogada ou de outro país (escopo incompatível): bloqueia.
  - Vale a decisão mais recente cuja data já chegou.
- **Na aprovação** (`src/fichas.js`):
  - nova condição "Validação T11 vigente (<país>_email_automatic)" na ficha;
  - `approve` recusa com `t11_pending`.
- **Antes de cada envio** (`src/sending.js`, `preSendCheck`, R19.2 item 6): o passo fica em espera com `block_reason='t11_pending'`, sem cancelar nem mudar a ficha. Revogação vale no passo seguinte.
- **Exceção única** (`internalTestException`): canal `internal_test` **e** destinatário em `INTERNAL_TEST_RECIPIENTS`. Fora disso não há exceção, inclusive destinatário da lista com canal `enabled`.
- **Não muda:** os demais bloqueios e a liberação separada do canal. A validação não liga canal nem campanha.
- **Testes:**
  - `tests/t11-email-trava.test.mjs` (5): aprovação recusada e liberada; pré-envio sem validação, com revogação e com nova validação; escopo incompatível (DE); exceção só para teste interno reconhecido; canal continua `planned`;
  - testes antigos cujo assunto é outro usam uma validação de teste em memória (`tests/helpers/t11.mjs`), e o teste internacional passou a esperar a condição `t11` com canal `planned`.
- **Totais:** `npm run check` 438/438 (principal), 2/2 (Worker), 30/30 (ponte); UI smoke OK.
- **Não feito:** publicação, atualização da ponte, mensagens de teste ou comerciais, vendas@, Snov e registro de validação T11. Canais `planned`, campanhas inativas.

## Versões 2 das fichas e publicação da trava T11 com a migração 0040 (2026-10-10, autorizada por Rogério)

- **Condições conferidas antes de gravar (01:05 UTC):**
  - limite diário do D1 restabelecido (consultas respondem);
  - API respondendo: `GET /api/compliance/t11` 200;
  - ponte com leitura bem-sucedida às 01:04:54 UTC.
  - A sessão do Access tinha expirado; Rogério refez o login no navegador.
- **Versões 2 (E2-b) das 3 fichas** (`POST /api/fichas/:id/versions`):
  - Cimilho `92203532…`, São Martinho `3bba38e2…` e Rei do Milho `5217599f…` estão na versão 2 com `id-pt-1.2.0`: revisor sem achados, linha "Encontrei este endereço no site da empresa. Pedidos sobre dados pessoais: …" nos dois passos, status `in_approval`, 0 aprovações, 0 envios;
  - versões 1 (`id-pt-1.1.0`) preservadas como substituídas, conferido no D1.
- **Antes da publicação:**
  - commit `ee970c6d3d26fad28d84ecadc5b795a6c1c6a6b1` (igual ao remoto);
  - Worker anterior `64808403-3831-4004-a4ce-6d14ed2fe711`;
  - Time Travel `0000077a-00000152-00005100-8152de3c41a7d1751d129ccb46d05eed`;
  - backup privado `C:\Users\Roger\eag-compass-backups\d1-remoto-antes-0040-20261010\eag_compass.sql` (30.036.348 bytes, SHA-256 `8da54c6dcd0923998517eb6d863d7b403dc7c4510578de792a9ea3db637c5479`, acesso só de `ROGERIONOTE\Roger`).
- **Migração:** só a `0040_indice_nonces_ponte.sql` estava pendente. Aplicada às 01:10 UTC (2 comandos).
  - Índice conferido: `CREATE INDEX idx_bridge_nonces_seen ON bridge_nonces(seen_at)`.
  - Plano da limpeza: `SEARCH bridge_nonces USING INDEX idx_bridge_nonces_seen (seen_at<?)`.
- **Primeira tentativa de publicação (01:12 UTC) abortada pela própria verificação:** 25 testes da ponte falharam com `invalid_start`.
  - Os testes usam a data de São Paulo como início, e `approve()` compara com a data UTC. Entre 00:00 e 03:00 UTC as duas diferem.
  - Defeito de teste e do produto, **não** da trava. No produto, aprovar entre 21:00 e 24:00 de Brasília com início "hoje" seria recusado. Fica registrado para correção.
  - Nada foi publicado nessa tentativa. O mesmo commit foi publicado depois de 03:00 UTC, sem pular a verificação.
- **Publicação (03:11 UTC):** `npm run deploy` com `check` 438/438, 2/2 e 30/30. **Worker `4e6b14fc-9ec3-46da-985f-ebadce13cc53` (100%).**
- **Conferido em produção depois:**
  - **T11:** `GET /api/compliance/t11` → `pending`, histórico vazio.
  - **Trava ativa:** nas 3 fichas (API e painel), "Validação T11 vigente (br_email_automatic)" **pendente**.
  - **Painel:** a ficha da Cimilho abre na versão 2, com a linha E2-b. Início em cerca de 2,7 s e Tarefas em cerca de 2,3 s (13 bloqueadas, todas com T11 pendente, 6 sem telefone), sem erros de página.
  - **Canais e campanhas:** canais email, linkedin e whatsapp `planned`; campanhas 2 `draft` + 1 `ended`.
  - **Envios:** `sentToday` 0, fila vazia; `send_outbox` 5 `accepted` + 19 `cancelled`, igual a antes.
  - **Contagens iguais às de antes da publicação:**
    - fichas: 6 `in_approval` + 6 `discarded`;
    - 3 supressões;
    - tarefas: 13 abertas + 2 concluídas;
    - 15 contatos; 0 avisos; cópia interna não configurada.
  - **Ponte (scripts não atualizados):** leitura bem-sucedida às 03:20:29 UTC; Compass registrou 03:20:25 UTC.
- **Reversão do código:** `npx wrangler rollback 64808403-3831-4004-a4ce-6d14ed2fe711`. O índice pode ficar.
- **Não feito:** aprovação de fichas, registro de validação T11, atualização da ponte, envio de mensagens. Canais `planned`, campanhas inativas.
- **Consumo de leituras observado (não declara resolvido o limite):**
  - **Painel às 03:20 UTC:** `rows_read_24h` 5.863.471. É janela móvel de 24h e ainda inclui o período sem índice.
  - **Duas amostras de `wrangler d1 insights` (03:21 e 03:32 UTC):**
    - a limpeza de nonces rodou 27 vezes e leu 39 linhas, **média 1,4** por execução (antes: 1.914);
    - consulta de parâmetros: 128 linhas por execução;
    - total das 20 maiores consultas no intervalo: cerca de 770 linhas.
  - Amostra curta e sujeita ao atraso de agregação do painel.
  - **A confirmar:** `rows_read_24h` bem abaixo de 5 milhões depois de 24h completas com o índice (a partir de 10/10 cerca de 03:12 UTC).

## Conferência de consumo, ponte e estado (2026-10-14, só leitura) e correção das datas de início (não publicada)

### Consumo do D1 (fuso: UTC; limite gratuito: 5 milhões de linhas lidas por dia UTC)

Por dia UTC, pela API GraphQL de análise (`d1AnalyticsAdaptiveGroups`, dimensão `date`):

| Dia UTC | Linhas lidas | Consultas |
|---|---|---|
| 08/10 | 643.540 | 7.743 |
| 09/10 | 5.853.510 | 16.342 |
| 10/10 | 875.142 | 21.744 |
| 11/10 | 857.721 | 18.062 |
| 12/10 | 1.158.891 | 8.801 |
| **13/10 (último dia completo, 00:00–24:00 UTC)** | **1.509.606** | 11.263 |
| 14/10 (em curso, até cerca de 20:34 UTC) | 1.367.477 | 13.240 |

- **Janela móvel de 24h** (`wrangler d1 info`, até 14/10 20:34 UTC): 1.367.196 linhas.
- **Total do banco × limpeza das chaves (`wrangler d1 insights`):**
  - **7 dias:** a limpeza (`DELETE FROM bridge_nonces`) leu 6.450.791 linhas em 8.886 execuções, quase tudo antes do índice (09–10/10);
  - **1 dia:** 3.212 linhas em 32 execuções (cerca de 100 por execução);
  - **total das 100 maiores consultas em 1 dia:** 2.449.924 linhas.
  - O `insights` e o `d1 info` usam janelas e agregações diferentes: os números não somam entre si.
  - A contagem de execuções do `insights` de 1 dia (32) é muito menor que a de ciclos da ponte, então não serve para medir a frequência.
- **Maiores leitores atuais:** consultas da fila da lista mensal internacional (`trade_list_jobs`), com cerca de 1.240 linhas por execução, e 4.985 atualizações `data_unavailable` em `trade_list_status` em 1 dia.
  - Não é a limpeza das chaves.
  - Risco de custo a investigar à parte, porque a lista mensal ainda parece em repetição em 14/10.
- **Recusas por limite:** nenhum dia desde 10/10 passou de 1,51 milhão de linhas, abaixo dos 5 milhões. Não houve condição para recusa por limite.
  - Os logs do Worker não puderam ser consultados: o token do `wrangler` não tem permissão de observabilidade (403).
- **Limitações:**
  - a série por hora não ficou disponível (a API devolveu um ponto por dia);
  - a amostra de 11 minutos de 10/10 não é usada como prova de um dia inteiro.

### Ponte

- **Estado:** processo PID 6724 ativo desde 06/10; tarefa agendada "EAG Compass - ponte de e-mail" em execução.
- **Última leitura:** bem-sucedida às 20:35:42 UTC; o Compass registrou 20:35:32 UTC.
- **Período sem leitura:** de antes de 19:40 até 20:16 UTC, com 31 de 47 ciclos com falha de leitura.
  - O erro é do lado da ponte (`TypeError`, sem resposta HTTP), compatível com perda de rede no computador.
  - Às 20:17 a ponte registrou 13 mensagens acumuladas, todas notificações automáticas (`auto_reply`, sem correlação), e voltou a ler a cada cerca de 70 s.
  - **Início da falha não determinado:** o log local começa em 19:40 UTC (arquivo rotacionado) e o Compass guarda só o último erro (`TypeError` às 20:16:05 UTC).

### Estado da produção (14/10 cerca de 20:40 UTC)

- **Canais e campanhas:** canais email, linkedin e whatsapp `planned`; campanhas 2 `draft` + 1 `ended`.
- **T11:** 0 validações.
- **Envios:** `send_outbox` 5 `accepted` + 19 `cancelled`; último aceite em 01/10 (teste interno); nenhum envio novo.
- **Fichas:** 6 `in_approval` + 6 `discarded`.
- **Outros:** 3 supressões; tarefas 13 abertas + 2 concluídas; 15 contatos; cópia interna não configurada.
- **Worker em produção:** `4e6b14fc-9ec3-46da-985f-ebadce13cc53`, com a trava T11.

### Correção do descompasso de datas (implementada, não publicada)

- **Regra aplicável:** a de 2026-09-25 — datas da sequência no **fuso confirmado do destinatário**. É a mesma do pré-envio, que compara `planned_date` com `localDate(agora, fuso do contato)`.
- **Defeito:** `approve()` comparava o início com a data UTC (`at.slice(0, 10)`) e calculava a próxima segunda-feira pelo dia UTC. À noite no Brasil (00:00–03:00 UTC), "hoje" era recusado como passado. Foi o que barrou a publicação de 10/10.
- **Correção** (`src/fichas.js`):
  - "hoje" = `localDate(agora, fuso confirmado do destinatário)`, exigido antes (R18.6);
  - o início padrão é a próxima segunda-feira desse dia;
  - a data tem de existir (ida e volta), o que recusa, por exemplo, 30/02;
  - a mensagem de erro informa o dia e o fuso.
  - A trava T11 e os demais bloqueios não mudaram.
- **Testes:**
  - `tests/inicio-fuso-destinatario.test.mjs` (5, relógio simulado):
    - noite no Brasil com "hoje" de São Paulo aceito e enviado no mesmo instante;
    - ontem recusado; futuro aceito; formatos e datas inválidos recusados;
    - início padrão domingo à noite em São Paulo dá 12/10 (pelo dia UTC daria 19/10);
    - Tóquio à frente do UTC;
    - meio do dia sem mudança.
  - **Contra o código antigo:** 4 dos 5 falham. **Suíte da ponte com o relógio deslocado para 01:30 UTC:** código antigo 25 falhas; código novo 30/30.
  - Os testes da ponte já usavam a data de São Paulo, o mesmo critério do produto agora: não precisaram mudar.
  - `npm run check`: 443/443, 2/2, 30/30.
- **Não feito:** publicação, atualização da ponte, aprovação de fichas, registro de validação T11, envio de mensagens, rollback.

## Publicação da correção das datas de início (2026-10-14, autorizada por Rogério)

- **Antes:**
  - commit `a951f08` (igual ao remoto). Diferença de código em relação ao publicado (`ee970c6`): só `src/fichas.js`; o resto são documentos e o teste novo;
  - nenhuma migração pendente;
  - Worker vigente `4e6b14fc-9ec3-46da-985f-ebadce13cc53`;
  - Time Travel `000007f7-00000182-00005104-2f2d5cbae87fc698166b522587875014`;
  - sem backup novo (sem migração; regra D1).
  - **Conferido:** API respondendo depois de novo login do Access feito por Rogério; T11 pendente nas 3 fichas; canais `planned`; nada enviado; ponte com leitura bem-sucedida às 20:50:02 UTC.
- **Publicação (20:55 UTC):** `npm run deploy` com `check` 443/443, 2/2 e 30/30. **Worker `21d31f2b-8d02-409f-a667-820880f1a463` (100%).**
- **Conferido depois:**
  - **Contagens idênticas às de antes:**
    - fichas: 6 `in_approval` + 6 `discarded`; 22 versões de ficha; 6 aprovações (todas antigas, do teste interno);
    - `send_outbox`: 24 (5 `accepted` + 19 `cancelled`);
    - 15 contatos; 3 supressões; tarefas 13 abertas + 2 concluídas;
    - canais `planned`; campanhas 2 `draft` + 1 `ended`;
    - 0 validações T11; cópia interna não configurada.
  - **API:** as 3 fichas na versão 2 com "Validação T11 vigente (br_email_automatic)" pendente, 0 aprovações, 0 envios; `sentToday` 0; fila vazia.
  - **Painel (Chrome headless):**
    - Início em cerca de 2,2 s; Tarefas em cerca de 2,9 s (13 bloqueadas, todas com T11 pendente, 6 sem telefone);
    - ficha da Cimilho na versão 2 com a condição T11 pendente e a linha E2-b;
    - nenhum erro de página.
  - **Correção das datas:**
    - Em produção ela não pode ser exercitada sem aprovar ficha real: a checagem do início vem depois do canal, da campanha e da T11, que hoje bloqueiam antes. Nada foi aprovado nem criado.
    - **Validação:** os 5 testes de `inicio-fuso-destinatario` rodaram no `check` da publicação.
    - O script implantado (lido pela API da Cloudflare, 777.572 bytes) contém a regra nova ("…a partir de hoje no fuso do destinatário…" e a checagem de ida e volta da data), não contém a comparação antiga com a data UTC (`start < at.slice(0, 10)`) e mantém a trava T11.
  - **Ponte (scripts não atualizados):** leitura bem-sucedida às 20:57:33 UTC; Compass registrou 20:57:23 UTC.
    - O último erro registrado continua o `TypeError` das 20:16:05 UTC.
    - O início da falha de leitura de hoje continua **desconhecido**: o log local começa às 19:40 UTC.
    - A causa não está comprovada. O erro é do lado da ponte, sem resposta HTTP, o que é compatível com problema de rede, mas não o prova.
  - **Consumo do D1:** dia UTC 14/10 até 20:57 UTC = 1.379.937 linhas lidas (13.997 consultas); `rows_read_24h` = 1.381.809. Abaixo do limite diário de 5 milhões.
- **Reversão:** `npx wrangler rollback 4e6b14fc-9ec3-46da-985f-ebadce13cc53`, que mantém a trava T11. Não voltar para `64808403`, que não tem a trava.
- **Não feito:** atualização da ponte, migração, registro de validação T11, aprovação de fichas, envios.

## Atualização da ponte (0.2.0) e teste interno da cópia D5-a (2026-10-14, autorizados por Rogério)

**Versões:**
- Worker em produção: `21d31f2b-8d02-409f-a667-820880f1a463` (sem mudança nesta etapa).
- Ponte local: `eag-mail-bridge/0.2.0` (antes 0.1.0). Versão marcada em `bridge/src/main.js` e `bridge/package.json`.
  - A tarefa agendada roda os scripts direto de `C:\Users\Roger\eag-compass\bridge`. "Atualizar" foi parar o processo antigo (PID 6724, rodando desde 06/10 com o código 0.1.0) e iniciar o novo.

**Antes:**
- Sessão do Access válida.
- Ponte parada por `ponte.ps1 parar`, ao fim do ciclo.
- Cópias em `C:\Users\Roger\eag-compass-backups\ponte-antes-0.2.0-20261014` (acesso só de `ROGERIONOTE\Roger`): `config.json`, `segredos.json` (segredos cifrados pela DPAPI do Windows), `journal.sqlite` e `estado.json`. Sem WAL/SHM depois da parada limpa.
- Testes da ponte: 30/30.

**Início da 0.2.0:**
- PID 4848, leitura OK às 21:07:05 UTC.
- O diário ganhou a tabela `copies` sozinho.
- Os ciclos registram `copyReason: copy_not_configured_locally`.

**Teste** (destinatários da lista interna, não suprimidos, conferidos por `/api/integrations/suppression/check`):
- **Valores guardados antes:** janela nacional `{"start":"09:00","end":"17:00","weekdays":[1,2,3,4,5]}`; `email_copy_to` ausente; campanha de teste `5069cc54…` `ended`; canal `planned`.
- **Registro fictício:** empresa "TESTE INTERNO EAG H — cópia interna D5-a (não é prospect)" (`362bdd5c…`); contato `b3dd4d36…` com `rogeriopalhari23+ponte-a@gmail.com`, fuso America/Cuiaba. Validação interna marcada no D1 só para esse contato (`email_validation_provider='teste-interno'`), sem Snov.
- **Script:** `bridge/scripts/teste-copia-d5a.mjs` (preparar/abrir/estado/encerrar); IDs em `teste-interno-ponte/registros.json`, caso H.
- **Abertura (decisão de Rogério: alargar a janela, porque eram 17:07 em Cuiabá):**
  - `send_window` nacional temporário 00:00–23:59, todos os dias;
  - `email_copy_to` = `rogeriopalhari23+ponte-b@gmail.com` (alias interno; não é vendas@);
  - `BRIDGE_COPY_TO` com o mesmo alias no `config.json` da ponte, que foi reiniciada (PID 17680);
  - campanha de teste ativa e canal `internal_test`;
  - ficha `a6feeea4-5a8a-4b43-9dd6-675bf0527b2b` aprovada só no e-mail, início 14/10.
  - A trava T11 não foi registrada: valeu a exceção de teste interno reconhecido (canal `internal_test` + lista interna).
- **Resultado:**
  - **Original:** passo 1 (`a2a769a7-5083-4906-b204-321771327d4d`) aceito pelo SMTP às 21:13:19 UTC (250); chegou ao Gmail às 21:13:11 UTC, para `+ponte-a`.
  - **Cópia:** mensagem separada "[Cópia] Fornecedor açúcar", aceita às 21:14:56 UTC (250 "queued as 4j4kVc3QC6zyNl"); chegou às 21:14:48 UTC, para `+ponte-b`. Traz o aviso de link de descadastro omitido.
  - **Diário da ponte:** `sends` 1 linha (reserva 1, `reported`/`accepted`, 250); `copies` 1 linha (reserva 1, `reported`/`accepted`, 250). Sem duplicidade.
  - **Compass:** passo 1 `accepted`; `send_copies` `accepted`, 1 tentativa.
  - **Painel:** a ficha mostra "Cópia interna: rogeriopalhari23+ponte-b@gmail.com — Mensagem separada, sem o link de descadastro…" e, no passo 1, "Cópia interna: aceita pelo servidor — 250 …".
- **Ocorrência durante o teste:**
  - Às 21:13:33 UTC o ciclo falhou com `TypeError`, sem resposta HTTP, ao avisar o Compass do aceite do original, 14 s depois do SMTP.
  - No ciclo seguinte (21:14:40) a ponte recuperou pelo diário ("recovered … accepted") **sem reenviar**, e a cópia saiu em seguida. É o cenário de queda já coberto pelos testes.
  - A causa da falha de rede não está comprovada: mesmo padrão das falhas de leitura do fim da tarde, início ainda desconhecido.
  - **Efeito visível:** a linha da cópia diz "enviado em 21:14 UTC", porque usa o horário em que o Compass registrou o aceite, não o do SMTP (21:13). Fica para ajuste: usar o horário do SMTP informado pela ponte, quando houver.
- **Resposta interna:**
  - Enviada pelo Gmail de Rogério (`rogeriopalhari23@gmail.com`, endereço principal; o Gmail não envia pelo alias `+ponte-b`) em resposta à cópia, para `rogeriopalhari@eagagro.com`, com texto neutro, sem "sair".
  - Lida pela ponte às 21:21 UTC: `human`, correlação `none`, sem `outbox_id` nem empresa. 0 tarefas criadas; supressões continuam 3.
  - Não passou pela regra de remetente interno (que reconhece o endereço da cópia ou o domínio da caixa). Ficou sem efeito porque não se liga a nenhum envio.
- **Encerramento:**
  - ficha de teste descartada (passos 2–4 `cancelled`);
  - `email_copy_to` = `{"enabled":false}`;
  - janela restaurada a 09:00–17:00, de segunda a sexta (conferido);
  - campanha de teste `ended` (versão 7);
  - canal `planned`;
  - `BRIDGE_COPY_TO` retirado do `config.json` e ponte reiniciada (PID 2220).
- **Estado final** (conferido no D1 e na API):
  - nenhum envio pendente;
  - `send_outbox` 6 `accepted` + 22 `cancelled`; `send_copies` 1 `accepted`;
  - fichas 6 `in_approval` + 7 `discarded`; 0 aprovações nas 3 fichas comerciais;
  - 0 validações T11; 3 supressões; tarefas 13 + 2;
  - canais `planned`; campanhas 2 `draft` + 1 `ended`.
- **Ponte depois do encerramento:** leitura bem-sucedida às 21:24:21 UTC (motivo `interval`, intervalo depois do envio do teste).
- **Não feito:** vendas@, Snov, aprovação de fichas comerciais, validação T11, remoção de supressões. Os testes de falha não foram repetidos: a recuperação real funcionou como testado.

## Novo E-mail 1 das fichas de identificação (2026-10-14, texto de Rogério; não publicado)

- **Pedido:** corrigir só a primeira mensagem das fichas de Cimilho, São Martinho Boa Vista e Rei do Milho, com o texto escrito por Rogério.
- **Modelo:** `src/templates/identificacao.js`, versão pt `id-pt-1.3.0` (A-ID7).
  - Saudação "Boa tarde, {{nome}}, tudo bem?" só quando o destinatário é pessoa com nome confirmado; canal geral recebe "Boa tarde, tudo bem?", sem nome inventado.
  - `{{empresa}}` vem do nome fantasia cadastrado, sem o rótulo interno da unidade (`companyDisplayName`); ponto final do nome não gera ponto duplo.
  - E-mail 2, assinatura, linha de transparência (E2-b), endereço e descadastro sem mudança.
- **Revisor** (`src/review.js`):
  - pedido aceito com "quem cuida dessa área… melhor canal";
  - `SAUDACAO`: canal geral sem nome, nenhum `{{…}}` sobrando, nome da empresa presente;
  - `AFIRMACAO`: sem GMO/transgênico. Preço, volume e condição continuam barrados pela PV7.
- **Testes:** `tests/identificacao-saudacao.test.mjs` (novo) e os dois testes de identificação atualizados. `npm run check`: 449 + 2 + 30, 0 falhas.
- **Produção:** nada publicado, nenhuma ficha nova gerada, nada aprovado, 0 validações T11, nada enviado; canais `planned`, campanhas inativas, cópia desligada.
- **Próximo passo, se Rogério autorizar a publicação:**
  1. publicar o Worker;
  2. gerar as versões 3 das três fichas (`POST /api/fichas/:id/versions`), preservando as versões 1 e 2;
  3. deixar as três aguardando revisão.

## Publicação do novo E-mail 1 e versões 3 das fichas (2026-10-14, autorizada por Rogério)

- **Antes de publicar:**
  - commit `de0acf3` conferido: 10 arquivos (modelo, revisor, fichas, prévias, 3 testes, EVIDENCIAS, sequence); árvore limpa;
  - produção em `21d31f2b`; nenhuma migração pendente;
  - foto do estado tirada.
- **Publicação:**
  - `npm run deploy`, com o predeploy completo: `check` 449 + 2 + 30, 0 falhas, e `validate-deploy` ok;
  - Worker **`a2ecdb7d-e9f0-4e5c-adbd-9f5463f8a496`**;
  - reversão, se precisar: `wrangler rollback 21d31f2b-8d02-409f-a667-820880f1a463` (nunca 64808403, sem a trava T11).
- **Versões 3** (`POST /api/fichas/:id/versions`, ~22:11 UTC):
  - Cimilho `92203532`, São Martinho `3bba38e2`, Rei do Milho `5217599f`: v3 `id-pt-1.3.0`;
  - revisor sem violações; v1 (`id-pt-1.1.0`) e v2 (`id-pt-1.2.0`) preservadas como substituídas;
  - todas `in_approval`, 0 aprovações, 0 envios.
- **Conferência dos textos** (API e painel, Chrome sem interface, só leitura):
  - E-mail 1 com "Boa tarde, tudo bem?", "…compra de milho na Cimilho." / "na São Martinho." / "na Rei do Milho." e o pedido "quem cuida dessa área…";
  - nenhum `{{…}}`, `[empresa]` ou `[nome]`;
  - E-mail 2 (dia 4) igual ao da v2;
  - linha de transparência E2-b e descadastro nos dois passos; assinatura, aviso de confidencialidade e endereço mantidos;
  - painel: "versão 3", "0 de 1" aprovações, "Validação T11 vigente: pendente"; nenhum erro na página.
- **Estado depois** (igual à foto de antes, fora as versões novas):
  - 0 validações T11;
  - canais `planned`; campanhas 2 `draft` + 1 `ended`;
  - cópia `{"enabled":false}` (`send_copies` continua 1, a do teste);
  - `send_outbox` 28, o último de 21:12 UTC (teste D5-a); nenhum envio novo;
  - supressões 3.
- **Ponte:** leituras bem-sucedidas depois da publicação, a última conferida às 22:15:02 UTC (`readOk`, `nothing_due`, cópia não configurada).
- **Não feito:** janela de envio e saudação não alteradas; nenhuma validação T11; nenhuma aprovação; Snov não usado.
- **Revisão de Rogério:** painel → Abordagem → Fichas → "Revisar e aprovar" em cada uma das três.

## Saudação pelo horário do envio (2026-10-14, pedido de Rogério; não publicado)

- **Pedido:** E-mail 1 com "Bom dia" quando o envio for antes das 12:00 no horário local, "Boa tarde" a partir das 12:00.
- **Como ficou (A-ID8, modelo pt `id-pt-1.4.0`):**
  - **Geração:** o E-mail 1 que começa com "Boa tarde" ganha a variante "Bom dia", com texto e HTML idênticos fora a saudação (`morningVariant`).
  - **Revisão:** o revisor confere as duas variantes. O que falhar só na variante "Bom dia" aparece marcado assim.
  - **Painel:** mostra os dois textos no passo 1.
  - **Aprovação:** cobre os dois. O hash de aprovação inclui a variante (`approvalItem`), e a outbox congela os dois hashes.
- **No envio:**
  - **Escolha:** `greetingVariant` decide só entre os dois textos aprovados: antes das 12:00 no fuso do destinatário sai "Bom dia"; nada é regenerado.
  - **Integridade:** o hash da variante é conferido como o do texto principal (`approvedMessage`). A ponte recebe e devolve o hash do texto que saiu, e o resultado aceita qualquer um dos dois hashes aprovados.
  - **Registro:** o passo grava a variante (`greeting_variant`), e a cópia interna reproduz a mesma saudação.
  - **E-mail 2:** começa com "Olá", não tem variante e não muda.
- **Migração 0041** (não aplicada):
  - colunas da variante em `ficha_messages` e `send_outbox`;
  - trigger de imutabilidade passa a proteger também o hash da variante;
  - a exclusão de dados pessoais apaga a variante junto.
- **Testes:**
  - `tests/saudacao-horario.test.mjs` (12): 09:00, 11:59, 12:00 e 16:30 em São Paulo; fuso de Manaus; aprovação sem a variante recusada; variante adulterada bloqueada; imutabilidade; cópia interna; exclusão;
  - `bridge/test/saudacao-horario.test.mjs` (2): a ponte real às 10:00 e às 14:00, com hash conferido e remetente sem parada.
  - `npm run check`: 461 + 2 + 32, 0 falhas; `validate-deploy` ok.
- **Produção:** nada publicado nem aplicado. As fichas continuam na v3 (`id-pt-1.3.0`, só "Boa tarde"), aguardando revisão; 0 aprovações, T11 pendente, nada enviado.
- **Próximo passo, se Rogério autorizar:**
  1. aplicar a 0041 (antes do código);
  2. publicar o Worker (a ponte não muda);
  3. gerar as versões 4 das três fichas, preservando v1–v3;
  4. deixar as três aguardando revisão.

## Publicação da saudação pelo horário, migração 0041 e versões 4 das fichas (2026-10-14, autorizada por Rogério)

- **Conjunto publicado (de `792f07b` para `f34a14c`):**
  - saudação pelo horário (`fe4b1e2`): modelo, revisor, fichas, envio, ponte (rota do Worker), cópia interna, exclusão, painel, migração 0041 e testes;
  - `f34a14c` só traz documentação e comentários nos modelos, conferido linha a linha. A implementação internacional de idiomas **não** entrou.
- **Antes:**
  - Worker vigente `a2ecdb7d-e9f0-4e5c-adbd-9f5463f8a496`;
  - Time Travel `000007ff-000001d4-00005104-be41f78d4682638bb0aad532d17dde8c` (22:51 UTC);
  - backup privado `C:\Users\Roger\eag-compass-backups\d1-remoto-antes-0041-20261014\eag_compass.sql`: 30.725.811 bytes, SHA-256 `9bc71f3f5956226327240a8b64ad6b8072ba310edf69fd55fd320748e5c702a5`, acesso só de `ROGERIONOTE\Roger`.
- **Pendências e compatibilidade:**
  - só a `0041_saudacao_por_horario.sql` estava pendente;
  - compatibilidade conferida: o código publicado (`de0acf3`), com a 0041 acrescentada, passou a própria suíte inteira (449 + 2 + 30).
- **Migração** (22:56 UTC, 8 comandos), esquema conferido:
  - `ficha_messages`: `body_am_enc`, `body_html_am_enc`, `message_am_sha256`;
  - `send_outbox`: `message_am_sha256`, `greeting_variant` (CHECK `'am'`);
  - trigger `ficha_messages_immutable` protegendo também `message_am_sha256`;
  - "No migrations to apply" depois.
- **Publicação:** `npm run deploy` (22:59 UTC), com o predeploy completo: `check` 461 + 2 + 32, 0 falhas, e `validate-deploy` ok.
  - Worker **`22ec08e9-9a4d-4abb-ae9c-c98ae83db56b`**.
  - **Reversão do código:** `wrangler rollback a2ecdb7d-e9f0-4e5c-adbd-9f5463f8a496`. O código anterior é compatível com o esquema novo (suíte acima). Nunca `64808403`.
  - **Banco:** Time Travel e backup só para desastre, nunca para reverter código.
- **Versões 4** (`POST /api/fichas/:id/versions`, 23:00 UTC):
  - Cimilho `92203532`, São Martinho `3bba38e2`, Rei do Milho `5217599f`: v4 `id-pt-1.4.0`, revisor sem violações;
  - v1 (`1.1.0`), v2 (`1.2.0`) e v3 (`1.3.0`) preservadas como substituídas;
  - todas `in_approval`, 0 aprovações, 0 envios.
- **Textos** (API e painel, Chrome sem interface, só leitura):
  - passo 1 com "Boa tarde, tudo bem?" (a partir das 12:00) e "Bom dia, tudo bem?" (antes das 12:00), idênticos fora a saudação;
  - nome da empresa nos dois; nenhum `{{…}}`, `[empresa]` ou `[nome]`;
  - transparência E2-b e descadastro nos dois textos do passo 1 e no passo 2; passo 2 sem variante;
  - painel com "versão 4", "0 de 1" e a frase "incluindo as duas saudações"; nenhum erro na página.
- **Estado depois** (igual à foto de antes, fora as versões novas):
  - T11 `pending` com histórico vazio (API), 0 validações;
  - canais `planned`; campanhas 2 `draft` + 1 `ended`;
  - cópia `{"enabled":false}`, `send_copies` 1 (a do teste);
  - `send_outbox` 28, nenhum pendente, último de 21:12 UTC; nenhum envio novo; supressões 3.
- **Ponte** (não atualizada; continua 0.2.0): leituras bem-sucedidas às 23:00:15 e 23:01:40 UTC (`readOk`, `nothing_due`).
- **Não feito:** atualizar a ponte, aprovar fichas, registrar T11, enviar, implementar idiomas internacionais.
- **Regra D1, só a lista, nada excluído:** com a 0041 aplicada e conferida, ficam elegíveis à limpeza:
  - `d1-remoto-antes-0039-20261009\eag_compass.sql` (29.889.064 bytes, SHA-256 `42f948b7…f96a7`, igual ao registro);
  - `d1-remoto-antes-0040-20261010\eag_compass.sql` (30.036.348 bytes, SHA-256 `8da54c6d…c5479`, igual ao registro).

  Fica o backup vigente `d1-remoto-antes-0041-20261014`. As cópias da ponte (`ponte-antes-0.2.0-20261014`, `ponte-config-antes-prazo-20261006`) não são exportações do D1 e ficam fora desta regra.

## Limpeza D1 dos backups anteriores à 0039 e à 0040 (2026-10-14, autorizada por Rogério)

- **Autorização:** exclusivamente `d1-remoto-antes-0039-20261009\eag_compass.sql` e `d1-remoto-antes-0040-20261010\eag_compass.sql` em `C:\Users\Roger\eag-compass-backups`. Regra D1: a 0041 foi aplicada e conferida.
- **Conferência antes de excluir** (caminho completo, tamanho e SHA-256 completo contra este arquivo):

| Arquivo | Tamanho | SHA-256 | Resultado |
| --- | --- | --- | --- |
| `C:\Users\Roger\eag-compass-backups\d1-remoto-antes-0039-20261009\eag_compass.sql` | 29.889.064 bytes | `42f948b776f390dda8802a51736d58248ffdb8d3978259f5313750bd2ccf96a7` | Conferiu; excluído, pasta vazia removida |
| `C:\Users\Roger\eag-compass-backups\d1-remoto-antes-0040-20261010\eag_compass.sql` | 30.036.348 bytes | `8da54c6dcd0923998517eb6d863d7b403dc7c4510578de792a9ea3db637c5479` | Conferiu; excluído, pasta vazia removida |

- **Nenhuma divergência.**
- **Preservados:** `d1-remoto-antes-0041-20261014`, `ponte-antes-0.2.0-20261014` (4 arquivos), `ponte-config-antes-prazo-20261006` (1 arquivo) e `segredos-producao-2026-09-24.txt`.
- **Backup vigente conferido depois:**
  - `d1-remoto-antes-0041-20261014\eag_compass.sql`: 30.725.811 bytes, SHA-256 `9bc71f3f5956226327240a8b64ad6b8072ba310edf69fd55fd320748e5c702a5` (igual ao registro), acesso só de `ROGERIONOTE\Roger`;
  - carregado num banco só em memória (chaves estrangeiras desligadas só na carga, porque a exportação cria as tabelas fora de ordem): `PRAGMA integrity_check` = ok, 0 violações de chave estrangeira, 87 tabelas, última migração `0040`, 13 fichas, 26 versões, 28 envios.
- **Produção sem mudança:**
  - fotos iguais;
  - fichas brasileiras na v4 com 0 aprovações;
  - T11 pendente, canais `planned`, campanhas inativas.
- **Idiomas** (só documentação, nada implementado):
  - textos em espanhol e inglês para revisão em `TEXTOS-ES-EN-PARA-REVISAO.md`;
  - L2 e L3 registradas como decididas (inglês), com as fichas alemãs inalteradas;
  - L1 e L4 só com propostas.

## Idiomas da ficha de identificação: espanhol, inglês, saudação, rodapé e descadastro (2026-10-14, autorizada por Rogério; não publicado)

- **Escopo:** só a ficha de identificação. Textos de reunião fora. L1 e L4 continuam **pendentes**, sem registro como aprovadas.
- **Idioma pelo país** (`src/language.js`, R28.20):
  - BR → português;
  - os 18 países de língua oficial espanhola da América Latina → espanhol;
  - demais → inglês, incluindo Portugal, os lusófonos fora da América Latina e a Alemanha (L2 e L3);
  - casos geográficos de dúvida da L1 → sem idioma (`language_pending_l1`): a ficha não é gerada.
  - Origem do país: a empresa cadastrada (regra vigente até a L4) e registrada no retrato da versão (`languageBasis`).
  - Escolha manual divergente → `language_by_country`. Nome e domínio nunca contam.
  - Fichas alemãs existentes: nova versão recusada (`language_by_country`) até nova instrução; nada alterado.
- **Modelos** (`id-es-1.0.0`, `id-en-2.0.0`, `id-pt-1.5.0`):
  - textos de `TEXTOS-ES-EN-PARA-REVISAO.md` (commit `dc73a29`);
  - espanhol e inglês são **rascunhos**: sem o parâmetro `ident_templates_approved:<versão>` (aprovação expressa de Rogério), o revisor reprova (achado `MODELO`) e a aprovação é recusada.
  - O texto português com fonte no site não muda.
- **Saudação por horário nos três idiomas:**
  - variante da manhã gerada, revisada e aprovada junto (Bom dia/Boa tarde, Buenos días/Buenas tardes, Good morning/Good afternoon);
  - escolhida no envio pelo horário local do destinatário (0041);
  - a cópia interna reproduz a saudação enviada.
- **Rodapé pelo tipo de fonte cadastrado** (`contacts.source_kind`, migração **0042**, não aplicada):
  - site da empresa → frase do site;
  - diretório → "diretório de empresas <domínio da URL registrada>";
  - sem tipo ou sem URL → nenhuma origem;
  - o rótulo livre não é mais lido.
  - A 0042 converte só o rótulo exato gerado pela rota de canais a partir do tipo escolhido. Em produção são 6 canais, todos com o rótulo de site: as fichas brasileiras manteriam a frase do site em versões futuras.
- **Descadastro:**
  - "baja", "darme de baja", "dar de baja", "cancelar suscripción" e "desuscribirme" suprimem; frase comum com "baja" no meio não suprime;
  - página `/u/*` em português, espanhol e inglês, com o mesmo funcionamento.
- **Revisor por idioma** (pt, es, en):
  - saudação sem nome no canal geral; marcador `{{…}}` sobrando; empresa citada; GMO;
  - PV7 (preço, volume, condição) e PV10 (desculpas) em espanhol;
  - rodapé igual ao calculado do cadastro (TRANSP).
- **Testes:**
  - novo `tests/idioma-identificacao.test.mjs` (10);
  - transparência, saudação e descadastro atualizados.
  - `npm run check`: **471 + 2 + 32**, 0 falhas; `validate-deploy` ok.
  - **Compatibilidade:** o Worker em produção (`12040b1`, versão `22ec08e9`) com a 0042 acrescentada passou a suíte inteira (461 + 2 + 32).
- **Produção sem mudança:**
  - fichas brasileiras na v4 (`id-pt-1.4.0`), sem aprovação;
  - nenhuma ficha internacional gerada;
  - T11 pendente, nada enviado;
  - ponte não alterada.

## Publicação dos idiomas da identificação e migração 0042 (2026-10-14/15, autorizada por Rogério)

- **Commit publicado:** `75c3d1255da98a85686f15d50cb4e0d8e5d79a9f`.
  - Inclui, desde o código em produção (`f34a14c`): idiomas da identificação, rodapé pelo tipo de fonte, descadastro em espanhol, página trilíngue, migração 0042 e testes.
  - Não inclui nenhum arquivo da ponte, nenhum texto de reunião e nenhuma alteração do painel.
- **Antes:**
  - Worker vigente `22ec08e9-9a4d-4abb-ae9c-c98ae83db56b`;
  - Time Travel `00000800-00000740-00005105-e64033e22ac1dd6b67cfccc9081a9f98` (02:04 UTC de 15/10);
  - backup privado `C:\Users\Roger\eag-compass-backups\d1-remoto-antes-0042-20261014\eag_compass.sql`: 30.876.835 bytes, SHA-256 `d36512526a9420a21d7955adbff04340d62608870565bd672c170f64f6601259`, acesso só de `ROGERIONOTE\Roger`.
- **Pendências:** só a `0042_tipo_fonte_canal.sql`.
- **Primeira tentativa de aplicação (02:06 UTC) recusada pelo D1:** "LIKE or GLOB pattern too complex".
  - Nada foi aplicado: a 0042 continuou pendente, a coluna não existia e o estado ficou igual.
  - Correção no commit `75c3d12`: a mesma regra (só o rótulo exato gerado pela rota de canais), comparando o início do rótulo sem `LIKE`, e um teste novo que roda os comandos da migração contra rótulos reais e livres.
  - Antes de reaplicar, o filtro foi rodado como consulta só de leitura em produção: os 6 canais previstos como site.
- **Migração aplicada** (02:09 UTC, 4 comandos):
  - os 6 canais gerais classificados `company_site`, cada URL de fonte registrada no domínio da própria empresa: cimilho.com.br, reidomilho.com.br, saomartinho.com.br, 24grad.net, amori.coffee, blackandyum.de;
  - 0 pessoas classificadas;
  - "No migrations to apply" depois.
- **Publicação:** `npm run deploy` (02:12 UTC), com o predeploy completo: `check` **472 + 2 + 32**, 0 falhas (envios só com transportes simulados, sem mensagem externa), e `validate-deploy` ok.
  - Worker **`abdabdc2-85af-437f-8f2a-98f51cc05ea4`**.
  - **Reversão do código:** `wrangler rollback 22ec08e9-9a4d-4abb-ae9c-c98ae83db56b`. Esse código é compatível com a 0042: a suíte do código em produção com a 0042 passou com 461 + 2 + 32.
  - Nunca `64808403`. Banco: Time Travel e backup só para desastre.
- **Conferido em produção depois:**
  - **Fichas brasileiras:** Cimilho, São Martinho e Rei do Milho na v4 (`id-pt-1.4.0`), nenhuma v5, 0 aprovações, `in_approval`. A API devolve as duas saudações, sem marcador.
  - **Fichas alemãs:** 3 na v2 (`id-de-1.1.0`), sem alteração.
  - **Página de descadastro:** link inválido de conferência → 404 com as três frases (português, espanhol, inglês). Nenhum token real usado; supressões continuam 3.
  - **Modelos em espanhol e inglês:** 0 parâmetros `ident_templates_approved` (rascunhos).
  - **T11:** `pending`, histórico vazio.
  - **Canais e campanhas:** canais `planned`; campanhas 2 `draft` + 1 `ended`.
  - **Cópia:** `{"enabled":false}`.
  - **Envios:** `send_outbox` 28, nenhum pendente, último de 21:12 UTC de 14/10; foto igual à de antes.
  - **Ponte** (não alterada): leituras bem-sucedidas às 02:10:24, 02:11:41 e 02:12:53 UTC.
- **Pendências preservadas:** L1 e L4 (Spec §6.0.1).
- **Não feito:** fichas internacionais, mudança nas fichas alemãs, aprovação de modelos ou fichas, validação T11, envio.
- **Regra D1, só a lista, nada excluído:** com a 0042 aplicada e conferida, fica elegível `d1-remoto-antes-0041-20261014\eag_compass.sql` (30.725.811 bytes, SHA-256 `9bc71f3f5956226327240a8b64ad6b8072ba310edf69fd55fd320748e5c702a5`).
  - Fica o backup vigente `d1-remoto-antes-0042-20261014`.
  - As cópias da ponte e os segredos estão fora da regra.

## Limpeza D1 do backup anterior à 0041 (2026-10-14, autorizada por Rogério)

- **Autorização:** exclusivamente `C:\Users\Roger\eag-compass-backups\d1-remoto-antes-0041-20261014\eag_compass.sql`.
- **Conferência antes de excluir:**
  - caminho completo igual;
  - 30.725.811 bytes;
  - SHA-256 `9bc71f3f5956226327240a8b64ad6b8072ba310edf69fd55fd320748e5c702a5`, igual ao registro.
- **Execução:** arquivo excluído e pasta vazia removida. Nenhuma divergência.
- **Preservados:** `d1-remoto-antes-0042-20261014`, `ponte-antes-0.2.0-20261014` (4 arquivos), `ponte-config-antes-prazo-20261006` (1 arquivo) e `segredos-producao-2026-09-24.txt`.
- **Backup vigente conferido depois:**
  - 30.876.835 bytes, SHA-256 `d36512526a9420a21d7955adbff04340d62608870565bd672c170f64f6601259` (igual ao registro);
  - carregado num banco só em memória: `integrity_check` ok, 0 violações de chave estrangeira, 87 tabelas, última migração `0041`, 13 fichas, 29 versões, 28 envios.
- Alteração só documental; a suíte não foi rodada.

## T11 do piloto brasileiro e horário da cópia (2026-10-15; nada publicado)

- **Cloudflare:** envio da consulta informado por Rogério; aguardando resposta. Mecanismo não comprovado.
- **Incidentes:**
  - procedimento para aprovação (`REGISTRO-INCIDENTES-PROCEDIMENTO.md`);
  - rascunho fora do Git, com acesso só de `ROGERIONOTE\Roger`;
  - evento de 09/10 "em avaliação", sem classificação.
- **OpenClaw:** rascunho da declaração (`DECLARACAO-OPENCLAW-RASCUNHO.md`).
  - Conferido em produção: 0 importações do OpenClaw; 3 supressões (link e resposta do teste de 01/10, manual da exclusão de 08/10).
- **Evidências T11:** `t11-evidencias/INDICE.md`.
  - SHA-256 conferidos contra o Git no commit `ad858f3`: `decisions` `2335da59…d184`, `legal_basis` `2eb23810…08f6`, `erasure_test` `7a497e3e…0dc`.
  - Faltam `transfer_mechanism` e `incident_register`.
- **Horário da cópia (commit `e60b328`):**
  - migração 0043 (`send_outbox.smtp_accepted_at`);
  - ponte 0.2.1 grava o instante do SMTP no diário antes de qualquer chamada de rede e o informa no resultado e na recuperação;
  - o Compass valida o horário (não no futuro, até 30 dias) e mantém `accepted_at` como registro;
  - a cópia diz "aceito pelo servidor de envio em … (aceite registrado no Compass em …)" ou, sem o horário SMTP, só o registro, sem apresentá-lo como envio.
  - Testes: aceite normal; queda depois do SMTP com o relógio 95 s adiante (instante original preservado, sem reenvio, uma cópia); ponte antiga; aceite achado só nos enviados (sem horário inventado); horário no futuro ignorado; diário antigo migrado sem perda. `npm run check`: 472 + 2 + 37, 0 falhas.
  - Publicação futura exige aplicar a 0043, publicar o Worker e atualizar a ponte para 0.2.1. A ponte em produção (0.2.0) continua funcionando: sem o horário, a cópia mostra só o registro.
- **Piloto:**
  - 3 fichas brasileiras na v4, 0 aprovações;
  - relação para o CRM da EAG entregue no relatório (razão social, nome fantasia, CNPJ, unidade e município, das fontes do lote aceito);
  - Snov não usado.

## Registro de incidentes: procedimento aprovado e estrutura criada (2026-10-15)

- **Decisão de Rogério:** procedimento aprovado, opção A (cópia cifrada no Google Drive dele).
- **Estrutura** (fora do Git, acesso só de `ROGERIONOTE\Roger`):
  - `C:\Users\Roger\eag-compass-registros\incidentes\REGISTRO-INCIDENTES.md`: modelo e entrada 1;
  - `INDICE-SHA256.txt`: linha 1, SHA-256 `4363ebd9…791b`;
  - o rascunho anterior foi substituído.
- **Entrada 1** (indisponibilidade do D1 em 09/10): fatos comprovados, impacto observado e lacunas. As lacunas são: início exato, integridade sem conferência independente, logs de acesso não revisados, leitura da caixa no período não conferida e número de titulares.
  - **Classificação pendente de avaliação.** Nenhuma afirmação de perda, vazamento ou ausência de impacto.
- **Cópia cifrada:**
  - 7-Zip 26.04 instalado pelo winget, com o hash do instalador verificado;
  - script `C:\Users\Roger\eag-compass-registros\gerar-copia-cifrada.ps1`: 7z, AES-256, `-mhe=on`;
  - a senha é pedida pelo próprio 7-Zip; o script testa a abertura, recupera numa pasta temporária, compara os SHA-256 e grava só o resultado;
  - mecanismo conferido com dados e senha fictícios (`7zAES`, nomes ocultos, recuperação idêntica).
  - **Cópia real, verificação, envio ao Drive e local da senha: pendentes de Rogério.**
- **OpenClaw:** as três respostas continuam pendentes; nada registrado como "nenhuma" nem como "base irrecuperável".
- **Não feito:** validação T11, publicação, aprovação de fichas, envio.

## Cópia cifrada do registro de incidentes: conferência (2026-10-15)

- **Informado por Rogério:** script rodado, cópia verificada e arquivo cifrado enviado ao Google Drive.
- **Verificado por Claude (só leitura), sem resultado:**
  - `C:\Users\Roger\eag-compass-registros\copia-cifrada\` não existe;
  - busca recursiva em `C:\Users\Roger` por `eagc-ri-*.7z` e `verificacao-*.txt`: nada;
  - Drive do conector (`rogeriopalhari23@gmail.com`, confirmado pela listagem de arquivos próprios): nenhum `.7z` (MIME `application/x-7z-compressed`), nenhum título com `eagc` e nenhum arquivo próprio criado desde 15/10.
- **Conclusão:** a cópia, o relatório e a integridade **não foram confirmados**. Hipóteses a esclarecer com Rogério: script rodado em outro computador ou usuário do Windows, envio para outra conta Google ou nome de arquivo diferente.
- A evidência `incident_register` continua incompleta. O local da senha continua pendente.

## Cópia cifrada: segunda conferência (2026-10-15)

- **Informado por Rogério:** `.7z` e relatório copiados para `C:\Users\Roger\eag-compass-registros\copia-cifrada\`.
- **Verificado por Claude (só leitura), sem resultado:**
  - computador `ROGERIONOTE`: a pasta não existe (`Test-Path` = False);
  - a pasta `eag-compass-registros` contém só `contrato`, `incidentes` e o script;
  - nenhum `.7z` modificado nas últimas 48 h no disco C: (o único disco);
  - nenhum `verificacao*.txt` recente;
  - Drive de `rogeriopalhari23@gmail.com`: nenhum `.7z`, nenhum título com `eagc` ou `verificacao`.
- **Nada verificado:** relatório, SHA-256 e correspondência com o Drive. A evidência `incident_register` continua incompleta; o local da senha continua pendente.
- **Hipótese principal:** os arquivos estão em outro computador ou em outra conta Google; o Compass e o Claude rodam em `ROGERIONOTE`.

## Cópia cifrada do registro de incidentes: verificada (2026-10-15)

- **Local:**
  - `C:\Users\Roger\eag-compass-registros\copia-cifrada\eagc-ri-20261015T0307Z.7z`, 2.655 bytes, SHA-256 `409b7fcaf0a27786f6b8c9e0fae35f40e0f82db142c24c8607c9c2fca7eab8be`, igual ao registrado no relatório;
  - relatório `verificacao-20261015T0307Z.txt` (03:07:33Z): criar, testar e recuperar com código 0, "CÓPIA VERIFICADA";
  - SHA-256 recuperados iguais aos originais e aos arquivos atuais (registro `4363ebd9…791b`, índice `04ceb868…3db5`).
  - A abertura e a recuperação foram feitas por Rogério com a senha dele; Claude conferiu o relatório e os hashes, sem decifrar.
- **Drive** (só leitura): `eagc-ri-20261015T0307Z.7z`, ID `1qkTlcIhfNSzhyOYILcyAJmjyTn8OTszq`, 2.655 bytes, enviado em 03:13:01Z.
  - Conteúdo cifrado baixado: bytes idênticos ao local (`cmp`), mesmo SHA-256;
  - permissão só do dono (`rogeriopalhari23@gmail.com`);
  - cópia temporária apagada; nada no Git.
- **Pendente:** local da senha (Rogério). Evidência `incident_register` incompleta só por isso.
- **Continuam pendentes:** Cloudflare (aguardando resposta) e declaração do OpenClaw.
- **Não feito:** validação T11, aprovação de fichas, liberação de envios.

## Evidência `incident_register` concluída (2026-10-15)

- **Local da senha, informado por Rogério:** gerenciador de senhas pessoal, separado do arquivo cifrado no Drive. Só o local foi registrado; nem a senha nem o acesso ao gerenciador foram pedidos.
- **`incident_register`:** concluída no escopo do procedimento aprovado: procedimento, estrutura fora do Git, entrada 1 (classificação pendente de avaliação), cópia `eagc-ri-20261015T0307Z.7z` verificada (local e Drive idênticos, privada) e local da senha.
- **Evidências T11:** 4 de 5. Falta `transfer_mechanism` (Cloudflare, aguardando resposta). A declaração do OpenClaw continua pendente.
- Alteração só documental; a suíte não foi rodada. Validação T11 não registrada.

## OpenClaw: busca só de leitura na caixa de e-mail (2026-10-15, autorizada por Rogério)

- Pastas Entrada, Enviados, Lixeira, Spam e Rascunhos abertas em modo somente leitura; só envelopes e datas.
- Até 24/09/2026: nenhum contato com `cimilho.com.br`, `reidomilho.com.br` ou `saomartinho.com.br`, nem menção aos nomes; nenhum pedido de descadastro de prospect.
- Alcance: Entrada desde 30/11/2025, Enviados desde 30/01/2026, Lixeira desde 14/09/2026.
- Achado: 6 envios de `eagagro.com` a empresas do exterior em 09/05/2026, com origem não identificada e sem relação com o piloto brasileiro.
- Detalhe e limites em `DECLARACAO-OPENCLAW-RASCUNHO.md` §6. O item 1 (base no servidor) continua desconhecido.
- A declaração B continua sem registro na Spec. Nenhum envio liberado; validação T11 não registrada.

## OpenClaw: correção da descrição da busca e exceção operacional (2026-10-15)

- **Correção da entrada anterior "OpenClaw: busca só de leitura na caixa de e-mail":**
  - a busca por assunto e texto foi feita **pelo servidor de e-mail** (IMAP `SEARCH`); Claude leu só envelopes e datas;
  - por isso **não** foi verificado se "unsubscribe" estava em rodapé, nem a finalidade das 6 mensagens de 09/05/2026;
  - "nenhum pedido de descadastro de prospect" vale só como "a busca pelos termos listados não devolveu mensagem de domínio de empresa prospectada";
  - contagem refeita: 80 mensagens com termos de descadastro (não 84).
  - Descrição completa e limites em `DECLARACAO-OPENCLAW-RASCUNHO.md` §6.
- **Exceção operacional com incertezas conhecidas**, autorizada por Rogério em 15/10/2026, só para Cimilho, Rei do Milho de Inhumas e São Martinho Boa Vista:
  - registrada na Spec (tabela de decisões e notas em R21.8 e R25.2) e na declaração §7;
  - base desconhecida; contatos e supressões não confirmados; busca de alcance limitado; sem extensão a outras empresas, contas ou canais; supressões válidas e oposição futura aplicada antes de novo contato.
  - Não é recuperação nem importação.
- **Continua:** T11 não registrada, Cloudflare pendente, fichas sem aprovação, envios não liberados.

## Descoberta e qualificação, rodada de 15/10/2026 (milho GMO, Indiara, 300 km; sem contato)

- **Candidatas:** 11 sem qualificação aprofundada (10 no pedido mais 1 excluída), em `descoberta-milho-indiara/QUALIFICACAO-RODADA-2026-10-15.md`.
- **Fontes:**
  - Receita via `publica.cnpj.ws` (3 consultas por minuto; a BrasilAPI respondeu 500 e não foi usada);
  - sites próprios;
  - imprensa com data;
  - diretórios marcados como indício.
- **Melhor evidência de compra:** **Usina Rio Verde (DECAL)**, 02.043.917/0001-07, 129,2 km (centroide).
  - O site próprio diz "Compramos milho de agricultores da região"; capacidade de 1.000 t de milho por dia [JornalCana, 11/12/2025]; WhatsApp comercial publicado.
  - GMO não confirmado. Recuperação judicial de 2015, com situação atual não verificada.
- **Compra comprovada, mas com restrição:** Milhão Ingredients é não transgênica desde 2006, com certificações [TheAgriBiz, 15/02/2024]; não recomendada para GMO.
- **Mantidas em descoberta, com evidência insuficiente:** 8 candidatas (LF, Camaru, Casa do Milho, Extrafort, Multigrãos, Rações 2 Irmãos, Ração da Fazenda, Rações Garantido).
- **Excluída:** Rações Ipê, suspensa na Receita.
- **Não feito:** contato, Snov, e-mails deduzidos, aceite, cadastro, fichas, T11, canais ou campanhas.

## Descoberta e qualificação, rodada B de 15/10/2026 (consumidoras de milho; sem contato)

- **Detalhe:** `descoberta-milho-indiara/QUALIFICACAO-RODADA-2026-10-15-B.md`.
- **Avanço concreto em 3 candidatas:**
  - **Usina Caçu** (07.996.345/0001-96, 60,7 km): planta de milho FLEX 360 de 1.200 t/dia instalada; operação atual do milho não comprovada;
  - **Araguaia S.A., fábrica BAIA** (03.306.578/0055-51, 173,8 km): ração própria "apenas milho e farelo de soja"; fábrica de 12 mil t/ano;
  - **Rialma Agropecuária, confinamento** (raiz 09.097.534, unidade a conciliar, 224,4 km): 30 mil cabeças; milho moído e silagem na dieta [TCC IF Goiano, 2025].
- **Compra de terceiros:** nenhuma comprovada nesta rodada. A melhor continua sendo a Usina Rio Verde, da rodada anterior.
- **Verificadas sem avanço:** SuperFrango, Fazenda Tropical, Denusa, Nova Gália, Goiás Bioenergia, Comigo.
- **Rações Ipê:** registro mantido com a situação "Suspensa" (Receita, 15/10/2026), sem presumir encerramento.
- **Não feito:** contato, Snov, aceite, cadastro, fichas, T11, canais ou campanhas.

## Lista curta consolidada e aprofundamento de BAIA e Rialma (15/10/2026, sem contato)

- **Consolidada em** `descoberta-milho-indiara/LISTA-CURTA-CONSOLIDADA-2026-10-15.md`:
  - compra de terceiros comprovada: Usina Rio Verde;
  - uso comprovado, sem compra comprovada: BAIA/Araguaia e Rialma;
  - instalação para milho com uso atual não comprovado: Caçu;
  - fora para GMO: Milhão, com restrição não transgênica.
- **Araguaia/BAIA:** o site oficial só tem canais de clientes; nenhum canal de suprimentos ou de compra de grãos. Depende de contato.
- **Rialma:** o CNPJ da unidade do confinamento não foi conciliado (2 filiais ativas em Luziânia; nenhuma fonte liga o confinamento a uma delas). Canal corporativo geral do grupo: `contato@gruporialma.com.br`, (61) 3298-8800 (site oficial). Depende de contato.
- **Distâncias:** recalculadas por haversine entre centroides IBGE; conferem com a base. Nenhuma usa a coordenada da unidade.
- **Comigo:** continua candidata; o porte não exclui.
- **Não feito:** aceite, cadastro, contato, Snov, fichas, T11, canais ou campanhas.

## Araguaia/BAIA aceita e cadastrada (15/10/2026, sem contato)

- **Aceite de Rogério** para cadastro e qualificação, sem contato.
- **Cadastro:** empresa `4dbff19c-7dc3-4534-94ae-a4a5f28aa2c1` (CNPJ 03.306.578/0055-51), com 2 evidências e perfil "possível consumidora final" (ICP pendente de porte).
- **Registrado como não confirmado:** compra de terceiros e aceitação de GMO. Distância registrada como estimativa entre centroides; canais registrados como de atendimento, não de compras.
- **Triagem de sanções:** 0 ocorrências (execução `a2d2898d…`, 15/10/2026). Listas de 24/09/2026, válidas até cerca de 24/10/2026, 19:17 UTC.
- **Não criados:** canal, pessoa, tarefa de ligação ou ficha. A ficha fica pendente por falta de endereço apropriado publicado.
- **Estado geral sem mudança:** T11 0, canais `planned`, campanhas 2 `draft` + 1 `ended`, fichas e envios inalterados.
- Rialma e Caçu continuam em descoberta.
- Detalhe em `descoberta-milho-indiara/LISTA-CURTA-CONSOLIDADA-2026-10-15.md` §5.

## Fluxo geral de rodadas de descoberta e qualificação (15/10/2026, sem publicar)

- **O que mudou:** descoberta e qualificação viraram um fluxo reutilizável: `src/rodada/` (biblioteca) e `scripts/rodada.mjs` (validar, executar, lote). Milho GMO, Indiara e 300 km agora são só a configuração `rodadas/exemplos/milho-gmo-indiara-300km.json`.
- **Perto do limite:** o corte fixo de 270 km foi trocado por uma faixa derivada do raio configurado.
- **Novos exemplos:** soja (Rio Verde, 150 km), sorgo (Uberlândia, 300 mi) e café verde (Hamburgo, 200 km, sem fonte cadastral). Todos passam na validação.
- **`scripts/cadastrar-lote-aceito.mjs`:** sem produto padrão (o lote precisa declarar `produto`) e nova opção `--triagem`.
- **Testes:** `tests/rodada-fluxo.test.mjs`, 12 testes. Suíte completa: 484 + 2 + 37, 0 falhas.
- **Bug corrigido:** na reexecução, um estabelecimento que só estava no estado anterior perdia nome e município.
- **Não feito:** nada publicado, nenhuma migração aplicada, nenhum registro real alterado, nenhum contato, crédito ou Snov. T11, fichas, canais e campanhas sem mudança.
- Lacunas e uso em `rodadas/FLUXO-RODADAS.md`.

## Rodadas: lacunas operacionais fechadas (15/10/2026, sem publicar)

- **Geografia:** qualquer município brasileiro serve de origem pelo conjunto oficial do IBGE (migração 0008). A área é calculada pela origem, pelo raio e pela unidade, com municípios inteiros e parciais.
  - Não há CSV montado à mão. O CSV antigo do piloto está contido na área calculada: 258 municípios contra 224.
  - O critério perto do limite aparece por extenso e gera conferência, não exclusão.
- **Painel (tela Rodadas):** criar e configurar, ver a área e as limitações, registrar ciência, trazer candidatas, executar, revisar exceções e conferências, decidir em lote, cadastrar e exportar.
  - As decisões guardam responsável, data, observação e a foto do resultado avaliado, com histórico.
  - O cadastro usa as rotas existentes, é idempotente, é feito em partes e fica ligado à decisão que o autorizou.
- **Descoberta integrada, com o modo de entrada visível em cada resultado:**
  - automática: OpenStreetMap, pelo navegador; Receita, com limite de taxa entre execuções;
  - importação: SIPEAGRO, CSV e JSON;
  - pesquisa assistida: URL obrigatória.
  - Fonte paga, país ou segmento sem fonte aparecem antes da execução, e executar exige ciência.
- **Conciliação:** candidata provisória junta na unidade identificada quando nome e município batem, conferindo também a máscara de CNPJ do SIPEAGRO.
- **Formatos antigos:** há adaptação explícita, sem reescrever o original. Quem adapta precisa informar o produto, e a ligação de nível 0 é retirada e registrada.
- **Triagem de sanções:** o cadastro em descoberta pode vir antes dela. Qualificar a empresa sem triagem continua bloqueado (409 `sanctions`), e isso está testado.
- **Testes:**
  - novos: `rodada-fontes` (8) e `rodadas-worker` (2, fluxo completo pelo Worker, com lote de revisão não vazio e 3 empresas cadastradas);
  - de tela, opcional: `tests/ui-rodadas.mjs`, no Chrome headless.
  - Suíte completa: 494 + 2 + 37, 0 falhas. O teste workerd aplica a migração 0044.
- **Não feito:** migração 0044 aplicada em produção, publicação, uso de serviço pago, chamada real a fontes externas (os testes usam respostas simuladas), contato, ou alteração de registros reais do piloto.
- Matriz completa (operacional, parcial, dependência externa) em `rodadas/FLUXO-RODADAS.md`.

## Publicação das rodadas com as migrações 0043 e 0044 (2026-10-16 UTC, autorizada por Rogério)

- **Commit publicado:** `f05ab0a83cbbc191d2ea55b2d48a95a5ea401b03` (opção 1).
  - Inclui, desde o código em produção (`75c3d12`):
    - correção do horário da cópia: `e60b328`, migração 0043, no Worker (`src/sending.js`, `src/bridge.js`, `src/internal-copy.js`);
    - fluxo geral de rodadas: `006b208` e `f05ab0a`, com migração 0044, `src/rodada/`, `src/rounds.js`, rotas `/api/rounds` e tela Rodadas;
    - o restante é documentação.
  - A ponte em produção continua **0.2.0**. A 0.2.1 do mesmo commit não foi instalada; sem ela, `smtp_accepted_at` fica nulo.
  - Com `smtp_accepted_at` nulo, a cópia diz "com aceite registrado no Compass em … (horário do aceite pelo servidor de envio não informado pela ponte)". Ela nunca apresenta o horário do registro como horário comprovado do aceite SMTP (teste em `bridge/test/copia-interna.test.mjs`).
- **Pendências antes da aplicação** (`wrangler d1 migrations list --remote`): 0043 e 0044. A 0043 foi informada antes de aplicar e autorizada.
- **Pontos de restauração (antes):**
  - Worker vigente `abdabdc2-85af-437f-8f2a-98f51cc05ea4`;
  - Time Travel `0000080a-0000033b-00005106-60508ce163e7d541fbcd2e2766b1a287` (00:08 UTC);
  - backup privado `C:\Users\Roger\eag-compass-backups\d1-remoto-antes-0043-0044-20261016\eag_compass.sql`: 31.077.312 bytes, SHA-256 `9010e2b1e83f59190b3a9e9faa3e2d6d88e6de29d46a98569ffd731862e14a08`, acesso só de `ROGERIONOTE\Roger`;
  - backup carregado num banco só em memória: `integrity_check` ok, 0 violações de chave estrangeira, 84 tabelas, última migração 0042, 27 empresas, 13 fichas, 29 versões, 28 envios.
- **Compatibilidade:**
  - o código em produção (`75c3d12`) com a 0043 e a 0044 acrescentadas passou a própria suíte: 472 + 2, 0 falhas (a suíte da ponte não roda nesse pacote);
  - a 0043 só acrescenta uma coluna que aceita nulo; a 0044 só cria tabelas novas.
- **Reversão:**
  - **código:** `wrangler rollback abdabdc2-85af-437f-8f2a-98f51cc05ea4`, compatível com o esquema novo (suíte acima). As tabelas novas ficam sem uso e a coluna nova fica nula. Nunca `64808403`.
  - **banco:** Time Travel e backup só para desastre, nunca para reverter código.
- **Migrações aplicadas** (00:09 UTC; 0043 com 2 comandos, 0044 com 12):
  - "No migrations to apply" depois;
  - esquema conferido: `send_outbox.smtp_accepted_at`, as 6 tabelas (`discovery_rounds`, `round_candidates`, `round_establishments`, `round_decisions`, `round_registrations`, `round_source_calls`) e os 5 índices.
- **Publicação:** `npm run deploy` (00:12 UTC), com o predeploy completo: `check` **494 + 2 + 37**, 0 falhas, e `validate-deploy` ok.
  - Worker **`4d7cfa4c-5511-4b3c-82e0-2e2cf5dec7d0`**.
- **Conferido no banco depois** (retrato só de leitura, comparado com o de antes):
  - conteúdo idêntico (SHA-256) em empresas, fichas, versões, aprovações, envios, cópias, supressões, canais, campanhas, tarefas, validações T11, contatos, parâmetros, evidências, perfis e pessoas;
  - contagens iguais, exceto `audit_log` (+1) e `bridge_nonces` (rotação normal da ponte);
  - tabelas das rodadas vazias.
- **Fichas brasileiras:** Cimilho `92203532`, São Martinho `3bba38e2` e Rei do Milho `5217599f` na v4, `in_approval`, 0 aprovações. As fichas alemãs continuam na v2, sem aprovação.
- **T11:** 0 validações.
- **Canais e campanhas:** email, linkedin e whatsapp `planned`; campanhas 2 `draft` + 1 `ended`.
- **Cópia:** `{"enabled":false}` vigente.
- **Envios:** `send_outbox` 28 (6 aceitos, 22 cancelados), o último de 21:12 UTC de 14/10. Nenhum envio novo.
- **Ponte 0.2.0:** leituras bem-sucedidas às 00:11:13 UTC (antes da publicação, já com o esquema novo) e às 00:18:56 UTC (depois da publicação).
- **Página pública de descadastro:** link inválido → 404.
- **Conectores externos:** publica.cnpj.ws, Overpass e o arquivo do SIPEAGRO foram testados **só com respostas simuladas**. A disponibilidade real não foi comprovada nesta etapa.
- **Não feito:** rodada real, cadastro de empresas, aprovação de fichas, validação T11, liberação de envio, atualização da ponte.

## Limpeza D1 do backup anterior à 0042 (2026-10-16, autorizada por Rogério)

- **Autorização:** exclusivamente `C:\Users\Roger\eag-compass-backups\d1-remoto-antes-0042-20261014\eag_compass.sql`.
- **Conferência antes de excluir:**
  - 30.876.835 bytes;
  - SHA-256 completo `d36512526a9420a21d7955adbff04340d62608870565bd672c170f64f6601259`, igual ao registro.
- **Execução:** arquivo excluído e pasta vazia removida. Nenhuma divergência.
- **Preservados:**
  - `d1-remoto-antes-0043-0044-20261016\eag_compass.sql`: 31.077.312 bytes, SHA-256 `9010e2b1e83f59190b3a9e9faa3e2d6d88e6de29d46a98569ffd731862e14a08`, conferido depois;
  - `ponte-antes-0.2.0-20261014`;
  - `ponte-config-antes-prazo-20261006`;
  - `segredos-producao-2026-09-24.txt`.

## Primeira rodada real (milho GMO, Indiara/GO, 100 km): preparação e conectores reais (2026-10-16 UTC)

- **Configuração:** `rodadas/rodada-1-milho-indiara-100km/config.json`.
  - Raio de 100 km; faixa proporcional de 10% (90–100 km), que gera conferência.
  - Fontes: Receita (publica.cnpj.ws), OpenStreetMap e SIPEAGRO. Casa dos Dados e Snov ficam fora.
  - Área pelo IBGE: 63 municípios (28 inteiros, 35 parciais), só em GO.
- **Conectores reais, gratuitos** (resultado real, distinto dos testes simulados):
  - **SIPEAGRO, dados abertos do MAPA:** download feito (00:23 UTC), HTTP 200, 2.319.869 bytes, 18.003 linhas, `Last-Modified` 11/10/2026, SHA-256 `b168131883b04a59ddae0d5df80c61fddeadb8c780fd81061fc983b920964818`.
    - Filtrado pela área: 101 estabelecimentos ativos com regra do segmento. Ficaram de fora 17.377 linhas fora da área, 41 inativas, 273 sem regra e 1 de pessoa física.
    - O CNPJ vem mascarado nos dados abertos.
  - **Lista oficial do MAPA em PDF** (`ListadeEstabelecimentosSIPEAGRO21.07.2026.pdf`, gov.br): download feito, HTTP 200, 1.415.065 bytes, SHA-256 `fb21e78d2117241a8cd549ad5c5b396eadb4034a8fbfeadf34b32bd71aaee526` (igual à cópia de 06/10).
    - Traz o CNPJ completo por registro: 40 dos 101 tiveram CNPJ compatível com a máscara.
    - A coluna de município do PDF não é lida com segurança; o município da unidade fica para a Receita.
  - **OpenStreetMap (Overpass):** HTTP 502 às 00:22 e às 00:26 UTC (2 tentativas, sem insistir). Nenhuma candidata por essa fonte. Registrado como falha real do serviço público.
- **Seleção das 10 candidatas**, por critérios objetivos e sem completar com dados presumidos:
  - critérios: CNPJ oficial casado por registro e máscara; centroide até 100 km; fabricante ativo; fora do Compass; fora de grandes grupos e de atacadistas;
  - fora pelos critérios: Milhão (restrição não transgênica já registrada) e Fazendão, que diverge entre fontes (ativo nos dados abertos de 11/10, "SUSPENSO A PEDIDO" no PDF de 21/07);
  - já no Compass e preservadas: Nutrir, Rural Forte, Sociagro, BRF Rio Verde e Rei do Milho;
  - escolhidas:

| Empresa | Município | CNPJ | Registro SIPEAGRO |
|---|---|---|---|
| Campo Rações | Acreúna | 05.621.758/0001-60 | GO0010090 |
| SIAP Rações | Acreúna | 43.177.285/0001-43 | GO0017779 |
| Cooperativa Mista dos Produtores Rurais de Pontalina | Pontalina | 17.802.890/0002-39 | GO0008702 |
| P&S Produtos Agropecuários | Abadia de Goiás | 09.276.439/0002-05 | GO0010286 |
| Yabagata | Trindade | 21.196.572/0001-68 | GO0012351 |
| Rural Cria | Trindade | 54.478.827/0001-34 | GO0022799 |
| VF Rações | Hidrolândia | 11.595.239/0001-78 | GO0014010 |
| Cooperativa Agropecuária de Aurilândia | Aurilândia | 01.225.945/0001-74 | GO0014729 |
| Rações Herlan | Caturaí, 91 km (conferência) | 50.478.250/0001-00 | GO0022594 |
| Rações Pérola | Adelândia, 93,6 km (conferência) | 41.809.266/0001-67 | GO0013994 |

  - Entradas em `candidatas-identificadas.csv` (importação) e `sipeagro-recorte-10.csv` (linhas oficiais das 10, para o importador do SIPEAGRO e a conciliação).
  - Evidência por candidata: registro oficial do MAPA, que é **indício de atividade**; não prova uso de milho nem compra.
- **Pendente:** conferência da tela e execução no painel. O login do Access (cloudflared) expirou e o novo login exige o navegador de Rogério. Nada foi gravado em produção nesta etapa. Concluído na seção seguinte.

## Primeira rodada real: execução, cadastro em descoberta e triagem (2026-10-16 UTC, autorizada por Rogério)

- **Correção de redação.** Na preparação, Nutrir, BRF Rio Verde e Rei do Milho foram descritas como "na área", o que estava errado. O filtro está certo.
  - A área de 100 km inclui de propósito os municípios **cortados** pelo raio, para nenhuma unidade possível ficar de fora. Itaberaí (Nutrir), Rio Verde (BRF) e Inhumas (Rei do Milho) são municípios assim: centroides a 123,8, 129,2 e 108,8 km; alcance mínimo de 82,5, 41,3 e 89,1 km.
  - Pelas distâncias registradas, as três unidades ficam **fora** dos 100 km. A Rei do Milho está a 106,5 km pelo endereço da unidade.
  - Dentro dos 100 km pelo centroide estão só Rural Forte (Pontalina, 59,7 km) e Sociagro (Paraúna, 72,8 km).
  - Origem conferida: centroide IBGE de Indiara/GO (-17,1852; -49,9682), haversine, faixa de 90 a 100 km.
- **"Fora de grandes grupos"** foi critério de prioridade **deste lote**, não regra do sistema. O código não exclui grupos; a configuração só ordena por porte.
- **Login do Access renovado por `cloudflared access login`.** A sessão do navegador de Rogério estava ativa, e o token não foi exibido.
- **Tela conferida em produção** (Chrome sem interface):
  - Início carregou em ~2,9 s e Tarefas em ~2,6 s, sem aviso de erro;
  - na tela Rodadas, a rodada `dee25927-b941-48aa-a74f-7bc78a278fea` mostrou a configuração ("milho GMO · origem Indiara/GO (BR) · raio 100 km · revisão 1"), 4 itens suportados e 8 parciais, a área (63 municípios: 28 inteiros, 35 parciais) e o critério da faixa;
  - **ciência registrada pelo botão da tela** (00:36:50 UTC), antes de qualquer execução; nenhum erro na página.
- **Importação** pelas rotas do painel:
  - 10 candidatas identificadas, pelo CNPJ da lista oficial do MAPA;
  - 10 estabelecimentos do recorte SIPEAGRO, todos conciliados com a unidade identificada pela máscara do CNPJ, sem duplicar.
  - Uma linha oficial ficou fora da área: a VF Rações (registro GO0014010) aparece nos dados abertos em Hidrolândia **e** em Nova Fátima. A Receita confirmou Hidrolândia; fica registrado como divergência da fonte.
- **Consultas à Receita** (publica.cnpj.ws, reais; limite compartilhado entre execuções):

| Execução (UTC) | Consultas | Resultado |
|---|---|---|
| 00:37 | 3 | 2 ok; **429** na terceira, fonte bloqueada no resto da execução |
| 00:42 | 3 | 3 ok; 5 adiadas pelo limite |
| 00:45 | 1 | **429**; fonte bloqueada |
| 00:46 | 3 | 3 ok; 2 adiadas |
| 00:49 | 2 | 2 ok |

  - Total: 12 consultas, 10 ok e 2 com 429. As esperas foram de 1 a 2 minutos; nenhuma repetição fora do limite.
  - O 429 apareceu mesmo dentro de 3 por minuto. O endereço de saída da Cloudflare é compartilhado, e o serviço gratuito pode limitar antes.
  - Lacuna de exibição: o resumo da execução conta como "adiadas" só as do limite interno. As bloqueadas pelo 429 aparecem como pendência por estabelecimento, mas não nesse número.
- **Resultado final:** 10 de 10 **ativas** na Receita, 0 exceções, todas em "Descoberta".

| Empresa | CNPJ | Município (Receita) | Distância (centroide, ESTIMADA) | Atividade principal (Receita) | Tipo |
|---|---|---|---|---|---|
| Cooperativa Mista dos Produtores Rurais de Pontalina | 17.802.890/0002-39 | Pontalina | 59,7 km | 5211-7/01 armazéns gerais | Filial |
| P&S Produtos Agropecuários | 09.276.439/0002-05 | Abadia de Goiás | 70,6 km | 1066-0/00 alimentos para animais | Filial |
| Yabagata Nutrição Animal | 21.196.572/0001-68 | Trindade | 75,5 km | 1066-0/00 | Matriz, micro |
| Rural Cria Ind. e Com. de Rações | 54.478.827/0001-34 | Trindade | 75,5 km | 1066-0/00 | Matriz, pequena |
| VF Ind. e Com. de Rações | 11.595.239/0001-78 | Hidrolândia | 77,0 km | 1066-0/00 | Matriz, micro |
| Cooperativa Agropecuária de Aurilândia | 01.225.945/0001-74 | Aurilândia | 80,5 km | 4692-3/00 atacado geral | Matriz |
| Campo Rações | 05.621.758/0001-60 | Acreúna | 48,2 km | 1066-0/00 | Matriz |
| SIAP Rações | 43.177.285/0001-43 | Acreúna | 48,2 km | 1066-0/00 | Matriz |
| Ind. e Com. de Rações Herlan | 50.478.250/0001-00 | Caturaí | 91,0 km, **conferir** | 1066-0/00 | Matriz |
| Rações Pérola | 41.809.266/0001-67 | Adelândia | 93,6 km, **conferir** | 1066-0/00 | Matriz |

  - Fonte de cada uma:
    - CNPJ: lista oficial do MAPA SIPEAGRO de 21/07/2026 (gov.br), casado pelo registro e pela máscara;
    - atividade: dados abertos SIPEAGRO de 11/10/2026;
    - situação, atividade principal e município: Receita (publica.cnpj.ws), consultas de 16/10/2026.
  - Distâncias pelo centroide são **estimativas**.
  - Herlan e Pérola ficam em municípios só em parte dentro do raio (alcance de 80,4–103,7 e 81,6–103,0 km). Elas **mantêm a pendência de localização real** da unidade, que segue no cadastro.
- **Atividade × uso × compra, em todas as 10:**
  - atividade cadastrada como fabricante (MAPA) é **indício**;
  - uso de milho **não comprovado**;
  - compra de terceiros **sem evidência**;
  - aceitação de GMO **não confirmada**;
  - papel indefinido. As duas cooperativas têm atividade principal de atacado ou armazém, mas registro de fabricante no MAPA. Pelas regras, o código de atividade não define revenda.
- **Cadastro em descoberta** (rota da rodada, produto `product-03` Milho GMO, com triagem):
  - 10 empresas criadas, sem duplicidade: nenhuma raiz de CNPJ existia antes;
  - cada uma com 1 evidência (registro do MAPA, sem `consumes_as_input`) e o perfil "possível";
  - nenhum canal, pessoa, contato, ficha, ligação ou envio.
  - Ids: Pontalina `f46c0e88`, P&S `34f3f6eb`, Yabagata `697a7287`, Rural Cria `fd3bb583`, VF `b3fb678b`, Aurilândia `0c80efda`, Campo `bc68d221`, SIAP `e41f2793`, Herlan `9bb408cd`, Pérola `6c404026`.
- **Triagem de sanções:** 10 execuções concluídas às 00:52 UTC, **0 ocorrências**. Listas de 24/09/2026 (OFAC SDN, CEIS, CNEP…), válidas até cerca de 24/10/2026.
- **Estado preservado** (retratos antes e depois do cadastro):
  - mudaram só `companies` (+10), `evidence` (+10), `buyer_profiles` (+10), `screening_runs` (+10), `round_registrations` (+10) e `audit_log`;
  - as 27 empresas, 12 evidências e 26 perfis anteriores estão idênticos linha a linha (SHA-256);
  - contatos, fichas, versões, aprovações, tarefas, envios, cópias, supressões, canais, campanhas, validações T11 e parâmetros: idênticos;
  - T11 com 0 validações; canais `planned`; campanhas 2 `draft` + 1 `ended`; cópia `{"enabled":false}`;
  - ponte lendo com sucesso (00:54:45 UTC);
  - Rialma, Caçu e Rações Ipê sem alteração.
- **Reais × simulados:**
  - nesta etapa, SIPEAGRO (dados abertos e PDF oficial) e Receita foram chamados **de verdade**;
  - o OpenStreetMap falhou de verdade (502 duas vezes) e **nenhuma conclusão sobre ausência de empresas** foi tirada dessa falha;
  - os testes automatizados do código continuam com respostas simuladas.
- **Relatório e exportação:** `rodadas/rodada-1-milho-indiara-100km/relatorio.md` e `exportacao.json`.
- **Caminho no painel:** menu lateral → **Rodadas** → "Rodada 1 — milho GMO, Indiara/GO, 100 km (16/10/2026)" → Abrir; resultados no filtro "Todos" ou "Cadastrados". As empresas também aparecem em **Empresas**, com situação "Descoberta".
- **Pendências:**
  - prova de uso de milho e de compra de terceiros, por fonte própria ou oficial, para cada uma;
  - localização real de Herlan e Pérola;
  - papel das duas cooperativas (fabricação própria ou armazenagem e revenda);
  - canal de compras de todas;
  - porte não informado pela Receita em 4 delas;
  - OpenStreetMap a testar de novo pelo navegador em outro horário.

## Rodada 1: contagem das consultas adiadas e qualificação assistida das 10 empresas (2026-10-16 UTC)

- **Contagem das consultas adiadas** (commit `a469203`, **não publicado**; produção continua com o Worker `4d7cfa4c`).
  - Cada estabelecimento passa a ter a situação estruturada da consulta (`lookup`): `fetched`, `cached`, `deferred`, `failed`, `not_found`, `unavailable` ou `not_applicable`.
  - Contam como `deferred`: o limite interno, o **HTTP 429** e as consultas bloqueadas depois de um 429. Erro de servidor (500) é `failed`.
  - O resumo da execução (`deferred` e `lookups`) é calculado dessas situações, não do texto das pendências.
  - Teste novo no Worker: o caso real de produção (1 ok, 429, 3 bloqueadas) dá resumo igual aos estabelecimentos (`deferred` = 4, `failed` = 0). O teste de lote também foi atualizado.
  - Suíte: 495 + 2 + 37, 0 falhas.
- **Qualificação assistida.** Script genérico novo, `scripts/qualificar-lote.mjs`, que vale para qualquer commodity, origem ou rodada.
  - Simulação por padrão. Localiza a empresa pelo CNPJ e usa só as rotas existentes: evidência, canal, site e atividade, porte e perfil.
  - Põe as mesmas fontes na rodada como pesquisa assistida e não duplica evidência, canal, porte nem perfil.
  - Entrada: `rodadas/rodada-1-milho-indiara-100km/lote-qualificacao.json`, com fontes, conflitos e pendências.
- **Achados por empresa** (fontes públicas gratuitas, sem contato; atividade, uso de milho e compra de terceiros separados):

| Empresa | Operação atual | Uso de milho | Compra de terceiros | Papel | Canal publicado (finalidade) | GMO | Porte |
|---|---|---|---|---|---|---|---|
| Campo Rações | **comprovada** (site próprio: fábrica automatizada em Acreúna) | não comprovado (o site só cita núcleo "para dietas com inclusão de subprodutos do milho", de uso do pecuarista) | sem evidência | fabricante de suplementos para bovinos | telefone e formulários no site; sem e-mail | nada encontrado | não comprovável ("mais de 250 colaboradores diretos e indiretos") |
| SIAP Rações | indício | não comprovado | sem evidência | **conflito**: fabricante (Receita/MAPA) × grupo SIAP com comércio de insumos e armazém de 76 mil t (siap.com.br), possivelmente outra pessoa jurídica (CNPJ 13.822.441) | telefone no site do grupo | nada | não informado |
| COMPROP (Pontalina) | indício (OCB-GO: REGULAR) | não comprovado | sem evidência | indefinido: armazéns gerais (Receita) × fabricante (MAPA) | financeiro.comprop@hotmail.com (OCB-GO; **financeiro**, não compras) | nada | não informado |
| P&S / Nutripec | indício | não comprovado | sem evidência | misto: filial fabricante; matriz em atacado de insumos (Econodata) | telefone em diretório | nada | EPP (estimado) |
| Yabagata (Rações Garantido) | indício | não comprovado | sem evidência | fabricante; possível ligação com Agropecuária Yabagata (outro CNPJ, varejo veterinário), não comprovada | nenhum | nada | ME (estimado) |
| Rural Cria | indício | não comprovado | sem evidência | fabricante | nenhum | nada | EPP (estimado) |
| VF Rações | indício | não comprovado | sem evidência | fabricante | telefone genérico em diretório, não registrado | nada | ME (estimado) |
| Coop. de Aurilândia | indício (OCB-GO: REGULAR) | não comprovado | sem evidência | indefinido: atacado (Receita) × fabricante (MAPA) | coop_capal@hotmail.com (OCB-GO; contato geral) | nada | não informado |
| Herlan | indício | não comprovado | sem evidência | fabricante | telefone em diretório, não registrado | nada | EPP (estimado) |
| Rações Pérola | indício | não comprovado | sem evidência | fabricante | nenhum | nada | ME (estimado) |

  - O porte vem da Receita (ME → micro, EPP → pequena), com base "estimada" por ser classificação por faturamento, sem efetivo.
  - Porte desconhecido não eliminou ninguém. O status `out_small` é o nome antigo de "micro — candidata" (regra de 30/09). Ficaram 4 `in_icp`, 3 `out_small` e 3 `pending_size`.
  - Conflitos preservados com as fontes, sem escolher versão:
    - SIAP: evidência gravada como `conflicting`;
    - Aurilândia: a "Capal" do Paraná (capal.coop.br) **não** foi atribuída à cooperativa de Aurilândia, cujo e-mail usa a sigla local CAPAL. Os telefones divergem entre fontes;
    - P&S: matriz e filial com papéis diferentes.
- **Localização de Herlan e Pérola** (Nominatim/OpenStreetMap, 5 consultas, todas HTTP 200):
  - as ruas dos dois endereços urbanos não estão no OSM, então não há coordenada da unidade;
  - as sedes municipais ficam a ~96,4 km (Caturaí) e ~88,2 km (Adelândia) da origem, o que indica que as duas estão dentro do raio;
  - sem a coordenada da unidade, **a conferência do limite continua pendente** nas duas.
  - VF: Nova Fátima é **distrito de Hidrolândia** (OSM, relação 6664233, ~75 km). Isso explica o registro do SIPEAGRO em "Nova Fátima": a divergência anterior fica conciliada.
- **OpenStreetMap (descoberta):** não houve nova tentativa. A falha anterior (502) continua registrada e não foi tratada como ausência de empresas.
- **Triagens de sanções:** as 10 previstas foram concluídas às 00:52 UTC, com **0 ocorrências** (listas de 24/09/2026, válidas até cerca de 24/10). Não foram repetidas.
- **Aplicação em produção:**
  - 1ª passada: rodada +6 pesquisas assistidas; Campo +1 evidência (`company_document`, operação) e site/atividade; SIAP +1 evidência (`conflicting`); COMPROP e Aurilândia +1 canal cada (`company_channel`, fonte diretório); 6 portes; 4 perfis.
  - Os outros 6 perfis foram recusados (`edit_conflict`): gravar o porte atualiza a revisão do perfil, e o script usava a revisão lida antes. O script foi corrigido para reler a revisão; na 2ª passada entraram só esses 6 perfis, e o resto foi reconhecido como já registrado.
  - Rodada reexecutada às 01:22 UTC **sem consultas** (dados da Receita reaproveitados): 5 estabelecimentos alterados, todos ainda em "Descoberta". Campo tem agora **operação comprovada** por fonte própria; uso e compra seguem sem prova.
- **Comparação antes/depois:** `rodadas/rodada-1-milho-indiara-100km/qualificacao-antes-depois.json` (cadastro, empresa por empresa), `exportacao.json` e `relatorio.md` (rodada).
- **Estado preservado:**
  - o retrato global de antes do lote falhou por erro transitório de autenticação do wrangler; a comparação usou o retrato logo depois do cadastro, que é a última linha de base válida;
  - mudaram só empresas, perfis e evidências das 10, 2 canais, 6 candidatas da rodada e `audit_log`;
  - as 27 empresas, 12 evidências, 26 perfis e 16 linhas de `contacts` anteriores estão idênticas linha a linha;
  - nenhuma pessoa (os 2 canais são `company_channel` de diretório);
  - fichas, versões, aprovações, tarefas, envios, cópias, supressões, canais de envio, campanhas, T11 e parâmetros: idênticos;
  - ponte lendo (01:23:40 UTC).
- **Pública esgotada, contato futuro necessário:**
  - uso de milho e compra de terceiros nas 10;
  - responsável e canal de compras nas 10;
  - papel das duas cooperativas e da SIAP;
  - localização exata de Herlan e Pérola;
  - porte de Campo, SIAP, COMPROP e Aurilândia.
- **Não feito:** contato, Snov, fichas, T11, canais de envio, campanhas e publicação.

## Rodada 1: pesquisa pública encerrada e fechamento consolidado (2026-10-16 UTC; nada publicado)

- **Pesquisa pública da Rodada 1 encerrada.** Nenhuma busca foi repetida: o fechamento usa só o que já estava registrado.
- **Fechamento geral por estabelecimento** (`src/rodada/closure.js`, regras gerais; detalhes em `rodadas/FLUXO-RODADAS.md`, seção "Fechamento da pesquisa"):
  - mostra verificado, conflitos de fonte, dados desconhecidos, contato futuro e triagem com validade;
  - aparece no painel (resultado da rodada), na exportação e no relatório;
  - nas próximas rodadas, os desconhecidos vão para uma lista única, sem confirmação campo a campo. Com a fase pública encerrada (campo novo no formulário da rodada), viram pendência de contato futuro.
- **Relatório consolidado da Rodada 1:** `rodadas/rodada-1-milho-indiara-100km/relatorio-consolidado.md` e `fechamento.json`.
  - Gerado por `rodada.mjs consolidar ... --encerrar`, que **só lê** o banco de produção: 0 consultas externas, os 10 cadastros salvos reaproveitados.
  - A produção não foi alterada: a configuração da rodada no Compass continua com a fase aberta, e o encerramento vale só para este relatório até a publicação.
  - **Verificado:** cadastro oficial ativo nas 10 (Receita, 16/10/2026); operação atual da Campo (fonte própria).
  - **Conflitos:**
    - SIAP: evidência do cadastro marcada como conflitante (grupo SIAP × esta pessoa jurídica);
    - COMPROP: armazenagem na CNAE × fabricante no MAPA;
    - Aurilândia: comércio atacadista na CNAE × fabricante no MAPA.
  - **Desconhecidos e contato futuro, nas 10:**
    - uso de milho, compra de terceiros, aceitação de GMO, papel, responsável e canal de compras, localização exata;
    - operação atual em 9;
    - porte em 4.
    - Herlan e Pérola com "conferência do limite pendente".
  - **Triagens:** 10 concluídas às 00:52 UTC, 0 ocorrências, 3 listas cada, **válidas até 24/10/2026 19:17 UTC**. A validade segue a regra do Compass: download mais antigo mais `sanctions_max_age_hours`, 720 h.
- **Contagem das consultas adiadas por 429:** commit `a469203`, só no repositório e **não publicada**. Testes e resultado na seção anterior ("Rodada 1: contagem das consultas adiadas e qualificação assistida").
- **Ressalva preservada da comparação antes/depois do enriquecimento:** a linha de base global foi a **última fotografia válida depois do cadastro** (`estado-pos-cadastro-r1`). A fotografia imediatamente anterior ao enriquecimento falhou por erro transitório de autenticação do wrangler. A comparação empresa por empresa (`qualificacao-antes-depois.json`) foi tirada imediatamente antes.
- **Testes:**
  - novo `tests/rodada-fechamento.test.mjs` (5), com o Worker cobrindo triagem, validade, conflito `conflicting` e relatório;
  - guarda contra valores do piloto estendida a `closure.js`;
  - tela conferida no Chrome sem interface (`tests/ui-rodadas.mjs`);
  - suíte completa: **500 + 2 + 37**, 0 falhas.
- **Não feito:** publicação, contato, alteração de T11, canais, campanhas ou fichas.

## Publicação da consolidação das rodadas, validade das triagens, contagem por 429 e campo "Pesquisa pública" (2026-10-16, autorizada por Rogério)

- **Conjunto publicado** (de `f05ab0a` para `896ef25`). Arquivos de código: `src/rodada/{batch,closure,config,report,acceptance}.js`, `src/rodada/sources/import.js`, `src/rounds.js`, `public/app.js`.
  - `a469203`: contagem das consultas adiadas por HTTP 429.
  - `b952e7d`: fechamento por estabelecimento, triagens com validade, fase da pesquisa pública e comando `consolidar`.
  - `896ef25`: ajustes antes da publicação (abaixo).
  - `2c17afe` só traz script local e documentos.
  - **Nenhuma migração**: produção já estava sem pendências ("No migrations to apply"). Ponte não alterada (0.2.0).
- **Ajustes antes da publicação** (`896ef25`):
  - **COMPROP e Aurilândia não têm incompatibilidade real.** Cooperativa pode ter atividade principal de armazenagem ou atacado (Receita) e fábrica de ração registrada no MAPA. A regra deixou de chamar isso de conflito e mostra "papel comercial a confirmar: atividades distintas nas fontes (cadastro oficial: …; registro: fabricante)". O conflito real da SIAP (evidência do cadastro `conflicting`) continua como conflito.
  - **Papel comercial × atividade industrial.** A atividade industrial registrada em fonte comprovante (registro oficial ou fonte própria dizendo "fabricante") entra como **verificada**. O **papel comercial** (consome, revende, armazena ou origina) fica desconhecido até haver prova e vai para contato futuro.
  - **Pesquisa pública encerrada não é qualificação comercial completa.** O fechamento mostra as duas coisas separadas, e o painel diz que encerrar a pesquisa "não conclui a qualificação nem promove a empresa".
  - **"Sem suporte" com ciência não dispensa verificação.** A ciência só autoriza executar a rodada. Aceitar, incluir ou cadastrar exige consulta cadastral concluída, e sem ela a decisão é recusada com o motivo. Teste novo: rodada da Alemanha sem fonte cadastral, com ciência registrada, não aceita, não inclui e não cadastra nada.
- **Testes:** `rodada-fechamento` (6); tela conferida no Chrome sem interface (`ui-rodadas`, com espera da renderização); suíte completa **501 + 2 + 37**, 0 falhas.
- **Antes:**
  - Worker vigente `4d7cfa4c-5511-4b3c-82e0-2e2cf5dec7d0`;
  - Time Travel `00000814-0000012a-00005106-ea40b70d29add305c09a189297755e93`;
  - retrato do estado.
  - Sem migração, não houve backup novo; o vigente continua `d1-remoto-antes-0043-0044-20261016`.
- **Publicação:** `npm run deploy` (16:33 UTC), com o predeploy completo: 501 + 2 + 37 e `validate-deploy` ok.
  - Worker **`aefbf8b7-5c99-439c-8da2-356cf258b79f`**.
  - **Reversão:** `wrangler rollback 4d7cfa4c-5511-4b3c-82e0-2e2cf5dec7d0`. Mesmo esquema; o código anterior ignora os campos novos (`closure`, `lookup`, `research`). Nunca `64808403`. Time Travel e backup só para desastre.
- **Encerramento da pesquisa pública da Rodada 1**, pelo mecanismo previsto: campo "Pesquisa pública: Encerrada" no formulário da rodada, no painel de produção.
  - Configuração revisão 1 → 2, e só `research.publicPhase` mudou (o resto é idêntico).
  - Ciência da revisão 2 registrada pelo botão da tela.
  - Reexecução com 0 consultas externas: 10 cadastros reaproveitados, 0 adiadas, 0 falhas, 0 alterados.
  - Nenhuma empresa promovida: as 10 seguem em "Descoberta". Nenhuma pendência eliminada: 73 pendências de contato futuro.
- **Conferido no painel de produção:**
  - Início e Tarefas sem aviso de erro; nenhum erro na página;
  - linha "Pesquisa pública: encerrada. Qualificação comercial incompleta em 10 de 10…";
  - linha das consultas: 0 feitas, 10 reaproveitadas, 0 adiadas (limite interno ou HTTP 429), 0 com falha;
  - **10 triagens** "completed, 0 ocorrência(s); válida até 24/10/2026" (19:17 UTC);
  - fechamento nas 10;
  - pela API: atividade industrial verificada nas 10; operação comprovada na Campo; conflito só na SIAP; "atividades distintas nas fontes" na COMPROP e na Aurilândia; conferência do limite pendente em Herlan e Pérola.
- **Preservação** (retratos antes e depois):
  - conteúdo idêntico (SHA-256) em empresas, evidências, perfis, contatos, fichas, versões, aprovações, envios, cópias, supressões, canais, campanhas, tarefas, T11 e parâmetros;
  - só mudaram `audit_log` (+3: configuração, ciência e execução) e `bridge_nonces` (rotação normal);
  - os 10 cadastros e a ausência de decisões da rodada se mantêm (0 antes e 0 depois).
- **Estado mantido:** T11 com 0 validações; canais `planned`; campanhas 2 `draft` + 1 `ended`; cópia `{"enabled":false}`; `send_outbox` 28, o último de 14/10, nenhum envio novo.
- **Ponte:** leitura bem-sucedida às 16:38:24 UTC, depois da publicação.
- **Relatório e exportação de produção:** `rodadas/rodada-1-milho-indiara-100km/relatorio.md` e `exportacao.json`, gerados pelo painel. Eles trazem as cinco seções do fechamento. O `relatorio-consolidado.md` anterior fica como a versão gerada localmente antes da publicação.
- **Caminho no painel:** menu lateral → **Rodadas** → "Rodada 1 — milho GMO, Indiara/GO, 100 km (16/10/2026)" → Abrir → Resultados. A linha da fase e a das consultas ficam no topo; em cada estabelecimento estão "Fechamento: pesquisa pública encerrada · qualificação comercial incompleta" e a linha da triagem com validade.

## Rodada 1: rastreabilidade dos 10 cadastros e encerramento da etapa (2026-10-16; só leitura e documentação)

- **Conferência só por leitura do banco**, sem alterar dados. O detalhe por empresa está em `rodadas/rodada-1-milho-indiara-100km/rastreabilidade.md`.
- **Vínculo comprovado:**
  - cada uma das 10 empresas tem linha em `round_registrations` (rodada → estabelecimento → `company_id`; modo `discovery`; `decision_id` vazio);
  - as candidatas são as do arquivo (CNPJ da lista oficial do MAPA) mais as do SIPEAGRO (registro e máscara), importadas às 00:37:09 e 00:37:10 UTC;
  - **uma única operação de cadastro**, requisição `a77a0236-8994-4cbb-b2e4-369d30931dae`, liga `round.registered` (00:52:31) aos 10 `company.created`, 10 `evidence.created`, 10 `profile.saved` e 10 `sanctions.screened`.
- **"Nenhuma decisão" está correto:** o modo descoberta cadastra sem decisão individual, e `round_decisions` da rodada = 0. Os campos `decidedBy` e `decidedAt` do `trace` são o operador e o instante do lote, não uma decisão.
- **Autoria:**
  - as operações foram executadas **por Claude**, pelo script `r1.mjs`, nas rotas do painel e com a sessão do Access de Rogério. Só a ciência saiu do botão da tela, por automação do navegador;
  - o banco registra `user-rogerio-palhari` sem distinguir clique de script;
  - a autorização (instrução de Rogério em 16/10/2026) está só neste arquivo, não no banco.
- **Correção proposta, não aplicada:**
  - gravar a autorização e a origem da operação (painel ou script) no cadastro da rodada;
  - renomear os campos do `trace`;
  - acrescentar uma única anotação de auditoria nova para a Rodada 1, com a data em que for gravada, sem reescrever linhas nem criar decisões retroativas.
  - Exige rota nova e publicação.
- **Versão e testes:**
  - Worker em produção `aefbf8b7-5c99-439c-8da2-356cf258b79f` (commit `896ef25`, 16:33 UTC);
  - testes da publicação: 501 + 2 + 37, 0 falhas, e `validate-deploy` ok;
  - a rodada foi executada e cadastrada no Worker anterior, `4d7cfa4c`.
- **Etapa da Rodada 1 encerrada.** As empresas seguem em "Descoberta"; as pendências de contato aguardam a liberação aplicável. Bloqueios mantidos: T11 pendente, canais `planned`, campanhas inativas, cópia desligada, nenhum envio. Sem suíte (alteração só documental).

## Rastreabilidade geral das operações (2026-10-16; no repositório, não publicado)

- **Implementado** (regra geral para painel, API e scripts; detalhes em `rodadas/FLUXO-RODADAS.md`, seção "Rastreabilidade das operações"):
  - identidade autenticada (Access), canal de execução, executor e autorização ficam separados; canal, executor e autorização são **declarados** por quem chama, e o momento vem do servidor;
  - sessão do Access e uso de botão **não** são apresentados como prova de ação humana; o painel declara só o canal;
  - cadastro em descoberta: "cadastro sem decisão comercial individual", com a operação (data, identidade, canal, executor, autorização) e sem campos de decisão;
  - aceite e inclusão de exceção: vínculo com a decisão real, separado da operação que cadastrou;
  - anotações complementares: registro novo na auditoria, com a data do servidor; não reescrevem nada;
  - scripts com canal `script` e opções de executor e autorização.
- **Testes:**
  - novo `tests/rodada-rastreabilidade.test.mjs` (4): procedência declarada; descoberta sem decisão; reexecução sem duplicar nem reescrever; aceite e inclusão ligados à decisão com histórico preservado; anotação com data real sem alterar cadastros nem criar decisões; cadastro antigo mostrado como gravado;
  - testes antigos ajustados à regra nova: `rodadas-worker` (descoberta não liga decisão) e `rodada-fluxo` (aceite ou inclusão exigem quem decidiu; aceite sem nada aceito dá lote vazio);
  - suíte completa: **505 + 2 + 37**, 0 falhas; tela conferida no Chrome sem interface (`ui-rodadas`).
- **Rodada 1:**
  - anotação complementar **preparada, não gravada**: `rodadas/rodada-1-milho-indiara-100km/anotacao-complementar.json`. Ela cita a requisição `a77a0236`, os 10 estabelecimentos, a execução por Claude (automação) com a sessão de Rogério e a autorização de 16/10/2026;
  - será gravada só depois da publicação da rota, com a data real da gravação;
  - os 10 cadastros não foram reescritos; nenhuma decisão foi criada; nenhuma pesquisa foi repetida; nenhuma empresa, ficha ou liberação foi alterada.
- **Plano de publicação** (para autorizar):
  1. conferir o conjunto de commits desde `896ef25`;
  2. registrar o Worker vigente `aefbf8b7`, o marcador do Time Travel e um retrato do estado;
  3. **sem migração**;
  4. `npm run deploy` com o predeploy completo;
  5. no painel, conferir que a Rodada 1 mostra "cadastro sem decisão comercial individual" e "canal e executor não registrados (cadastro anterior…)" nos 10, sem mudar dados (retratos iguais), e uma leitura da ponte;
  6. com autorização, gravar a anotação (`rodada.mjs anotar … --executor "<quem grava>" --apply`) e conferir a data do servidor, os cadastros intactos e 0 decisões;
  7. reversão: `wrangler rollback aefbf8b7-5c99-439c-8da2-356cf258b79f`. O código anterior ignora os campos novos; a anotação continua na auditoria, sem efeito sobre ele.

## Publicação da rastreabilidade e anotação complementar da Rodada 1 (2026-10-16, autorizada por Rogério)

- **Conjunto publicado:** de `896ef25` para `c456b74`.
  - Só `c456b74` traz código: `src/provenance.js`, `src/worker.js`, `src/store.js`, `src/rounds.js`, `src/rodada/acceptance.js`, `src/rodada/report.js`, `public/app.js`.
  - `440d173` e `5af1e66` são documentação. Os scripts mudados rodam fora do Worker.
  - **Sem migração** ("No migrations to apply").
- **Antes:**
  - Worker vigente `aefbf8b7-5c99-439c-8da2-356cf258b79f`;
  - Time Travel `00000814-000002ca-00005106-4a8f8d5457ce83b69dde6091bed2dc68`;
  - retrato do estado.
- **Publicação:** `npm run deploy` (17:15 UTC), com o predeploy completo: **505 + 2 + 37**, 0 falhas, e `validate-deploy` ok.
  - Worker **`23b985fd-3dbc-4a6b-9cfc-e48a90418da3`**.
  - **Reversão:** `wrangler rollback aefbf8b7-5c99-439c-8da2-356cf258b79f`. O código anterior ignora os campos novos e a anotação, que fica na auditoria sem efeito sobre ele. Nunca `64808403`. Time Travel e backup só para desastre.
- **Rótulos dos 10 cadastros antigos, conferidos pela API e pelo painel:**
  - "cadastro sem decisão comercial individual";
  - operação "identidade autenticada: user-rogerio-palhari (não prova ação humana); canal e executor não registrados (cadastro anterior à regra de rastreabilidade)".
  - Nenhum canal ou executor inferido; nenhum rótulo de decisão.
- **Duplicidade conferida antes de gravar:** 0 anotações na rodada (API e auditoria).
- **Anotação gravada:** `rodada.mjs anotar … --apply`.
  - Identificador **`aaf609f8-5e25-4045-aee0-b1d1532d564a`** (`audit_log`, `round.annotated`).
  - Requisição `2ae22d31-f969-4a3e-9465-a2b17df8cfa7`; **data do servidor 2026-10-16T17:20:25 UTC**.
  - **Referências:** operação original `a77a0236-8994-4cbb-b2e4-369d30931dae` e os 10 estabelecimentos.
  - **Autorização dos cadastros:** de Rogério, 16/10/2026 (citada no corpo).
  - **Autorização desta gravação:** de Rogério, 16/10/2026 ("Autorizo publicar a rastreabilidade e gravar a anotação complementar…").
  - **Operação desta anotação:**
    - canal `script`;
    - executor "Claude (automação, comando scripts/rodada.mjs anotar)";
    - identidade autenticada: sessão do Access de Rogério.
  - O texto registra que Rogério **não** executou cliques nem a operação manualmente, e que o canal original foi script, não registrado na época.
- **Conferido depois:**
  - anotação acessível pela API e pelo painel ("Anotações complementares", com texto, operação citada e executor);
  - **10 cadastros idênticos** aos de antes (hash);
  - **0 decisões**;
  - rodada **encerrada** (pesquisa pública `closed`, revisão 2);
  - Início e Tarefas sem erro; nenhum erro na página.
- **Estado:**
  - conteúdo sensível idêntico (SHA-256);
  - só `audit_log` +1 (a anotação) e `bridge_nonces` (rotação normal);
  - T11 com 0 validações; canais `planned`; campanhas 2 `draft` + 1 `ended`; cópia `{"enabled":false}`;
  - `send_outbox` 28, o último de 14/10, nenhum envio novo.
  - **Ponte:** leitura bem-sucedida às 17:23:42 UTC, depois da publicação.

## Publicação do redesign da interface (2026-10-20, autorizada por Rogério)

- **Autorização:** Rogério aprovou o visual e a organização da prévia (branch `redesign-interface`, commit `c3fe727`) e autorizou concluir as verificações e publicar ("Aprovo o visual e a organização demonstrados…"). A aprovação é da interface: nenhuma ficha aprovada, nenhuma validação T11, nenhuma campanha ativada, cópia não habilitada, nenhum envio.
- **Compatibilidade:** o código em produção (`c456b74`, documentado em `87e47c9`, Worker `23b985fd`) está contido na branch; `origin/main` e `origin/redesign-ui` não têm commits fora dela. Diferença para produção:
  - `public/` (visual);
  - 11 linhas somente leitura em `src/worker.js` (`prospectPipeline`, `internalTests`) e `src/sending.js` (`reader`).
  - Sem migração (remoto: "No migrations to apply"), sem mudança em `wrangler.jsonc` nem em regra de negócio.
- **Verificações antes de publicar:**
  - `npm run check`: 507 testes da suíte principal, 2 do Worker e 37 da ponte, 0 falhas; inclui `tests/painel-redesign.test.mjs`.
  - Um teste antigo instável (`P2-T12: token forjado…`, que falhava quando a assinatura já terminava em "AA") foi tornado determinístico no commit `c3fe727`.
  - `npm run test:ui` (`tests/ui-smoke.mjs`) **passou**, com Playwright 1.63.0 instalado fora do projeto e o Chrome do sistema, dados fictícios. Não precisou de correção de comportamento; só a mensagem final foi atualizada (`683e6db`).
  - `tests/ui-rodadas.mjs` (CDP) passou pelo assistente de 4 passos.
  - `validate-deploy` passou.
  - Matriz de preservação conferida (`docs/implementation/redesign/MATRIZ-PRESERVACAO.md`).
- **Worker vigente antes:** `23b985fd-3dbc-4a6b-9cfc-e48a90418da3`.
- **Publicado:** Worker **`5c993fec-0c67-47b6-b59a-56250a6d6d72`** (2026-10-20T17:42:59Z), código do commit `683e6db`.
- **Reversão:** `npx wrangler rollback 23b985fd-3dbc-4a6b-9cfc-e48a90418da3`.
  - O código anterior não usa os campos novos de leitura; não há dado a desfazer.
  - Nunca `64808403`.
  - No repositório: `git revert 683e6db c3fe727`, ou `git checkout 87e47c9 -- public/`.
- **Conferência em produção (só leitura, Chrome sem interface com a sessão do Access; 0 requisições de gravação registradas):**
  - **Visão geral:**
    - menu agrupado e jornada em 6 etapas;
    - canal "Planejado";
    - T11 em "Bloqueado", com "Não são contatos prontos";
    - testes internos separados;
    - ponte "Em dia".
  - **Rodadas:** lista e assistente presentes. Na Rodada 1:
    - faixa de progresso ("Pesquisa pública: Encerrada", 10 cadastradas);
    - anotação complementar visível.
  - **Empresas:** 37 cadastradas; o resumo mostra a unidade e "O que está comprovado".
  - **Fichas:** carregaram sem erro; 0 fichas aprovadas.
  - **Tarefas:** "Bloqueadas (13)".
  - **Compliance e auditoria:** T11 pendente, canais, listas de sanções, 30 eventos na primeira página.
  - Nenhum erro de página nem resposta HTTP ≥ 400.
- **Estado depois:**
  - T11 `pending`; canais e-mail, LinkedIn e WhatsApp `planned`; cópia `enabled:false`; 0 fichas aprovadas;
  - fila de envio vazia; 0 envios hoje; sem parada automática.
  - Campanhas: 3 `draft` + 1 `ended`. A contagem de 16/10 era 2 `draft` + 1 `ended`; esta publicação e as conferências não criaram campanha (só leitura).
- **Ponte:** leitura bem-sucedida às 17:45:06 UTC, depois da publicação.
- **Incidente de exposição, sem efeito em dados:** ao renovar a sessão com `cloudflared access login`, o token do Access (aplicação do Compass, validade de 24 h) apareceu na saída do terminal desta sessão de trabalho. Não foi gravado em Git, documento ou serviço externo; o arquivo temporário foi apagado. Recomendação: revogar as sessões do Access do Compass no painel Zero Trust.

## Contenção do token do Access exposto e origem da campanha adicional (2026-10-20, autorizadas por Rogério)

- **Revogação (mecanismo oficial):**
  - `POST /accounts/…/access/apps/5c5864c5-9233-4c2a-9c6f-cd0e8ff3c574/revoke_tokens` (aplicação "EAG Compass", a da política `d73f5c77` que emitiu o token);
  - 2026-10-20T17:49:43Z, resposta 202.
  - **Não alterados:** a aplicação da ponte (`3213e655…`, token de serviço `eag-compass-ponte-windows`), as políticas, as credenciais e as aplicações de descadastro e do Workers.
- **Conferência:**
  - token antigo em cache → 302 em `/api/session` (antes: 200);
  - acesso renovado com a saída descartada (nenhum token, cookie ou cabeçalho exibido) → novo token 200;
  - ponte: leituras bem-sucedidas às 17:49:52Z e 17:51:06Z, depois da revogação (consulta `SELECT` em `reply_reader_state`).
- **Registro privado** (fora do Git):
  - entrada 2 em `C:\Users\Roger\eag-compass-registros\incidentes\REGISTRO-INCIDENTES.md`, classificação **pendente de avaliação**, sem o token e sem presumir acesso indevido;
  - índice linha 2, SHA-256 `956c59c0…8914`.
  - Lacunas registradas: a transcrição local da sessão contém o texto do token, agora revogado; os logs do Access de 17:44Z a 17:49Z não foram revisados.
- **Campanha adicional (investigação só de leitura, `SELECT` em `campaigns` e `audit_log`):**
  - **Campanha:** `ae80e57a-02de-437e-b215-2d883ef3f77b`, "Coffee not roasted or decaffeinated, in grain · Estados Unidos", internacional, `draft`, versão 1, produto `product-05`, criada em 2026-10-16T18:05:18.590Z por `user-rogerio-palhari`, sem alteração depois.
  - **Histórico:**
    - 18:04:33Z `country_analysis.created` (EUA, 12 meses, MDIC 2026-09), requisição `ca2269c5…`;
    - 18:05:18Z `commodity_selection.created` e `campaign.created` na **mesma requisição** `6a97710a…`, café em grão HS 090111, `needsCommercialValidation: true`.
  - **Evidência:**
    - a campanha nasceu da rota de seleção de commodity do Radar Internacional (`src/selections.js` cria uma campanha `draft` por item selecionado, R12.8);
    - o canal declarado é `panel` (o cabeçalho que o cliente web `public/app.js` envia em toda chamada) e a identidade autenticada é a sessão do Access de Rogério;
    - nenhuma chamada desta sessão de trabalho do Claude foi a produção entre 17:58 e 18:08 de 16/10 (todas locais, na prévia); nenhuma outra sessão do Claude registrada nesse intervalo;
    - nenhum script do repositório chama `/selections`.
  - **Inferência, não comprovada:** ação manual pelo painel, no navegador com a sessão de Rogério (o Edge havia sido aberto em produção para ele naquela tarde). O canal `panel` é declarado pelo cliente e não prova clique humano.
  - Não é teste fictício (nome real de commodity e país; sem "TESTE").
  - A campanha não foi alterada, encerrada nem excluída.
- **Não feito:** nova publicação; nenhuma alteração em fichas, T11, canais, campanhas ou envios.
- **Cópia cifrada da entrada 2: não concluída.** Duas execuções do script aprovado (`gerar-copia-cifrada.ps1`), com a senha digitada por Rogério:
  - `eagc-ri-20261020T1752Z.7z` (SHA-256 `fb28cdd9…9159`) e `eagc-ri-20261020T1755Z.7z` (SHA-256 `01c8d8cd…8387`), 3.791 bytes cada;
  - nas duas, criar 0, testar 2 e recuperar 2: resultado "FALHA — não use esta cópia".
  - **Diagnóstico sem a senha:** abrir o arquivo com uma senha errada proposital dá o mesmo código 2 ("Cannot open encrypted archive. Wrong password?"). O arquivo é reconhecido como cifrado. Isso é **compatível** com uma senha diferente no teste e na recuperação da que foi usada na criação, mas **não comprova** a causa.
  - Originais intactos (registro `956c59c0…8914`, índice `e756a77f…e106`). A cópia verificada de 15/10 continua válida para a entrada 1.
  - As duas cópias com falha ficaram na pasta, sem envio ao Drive; nada foi apagado.
  - **Pendente de Rogério:** nova execução com a mesma senha nas quatro solicitações e envio da cópia verificada ao Drive.
- **Correção do script da cópia cifrada e cópia da entrada 2 verificada (2026-10-20):**
  - **Causa comprovada** com dados e senha fictícios, num console real:
    - no 7-Zip 26.04, `t -p` e `x -p` com `-p` vazio significam senha vazia: não pedem a senha e terminam em cerca de 60 ms com código 2;
    - sem `-p`, pedem a senha e funcionam;
    - a criação gravou a senha correta.
    - Não foi erro de digitação.
  - Agravantes no script antigo: pedidos do 7-Zip ocultos (`| Out-Null`); instrução de 4 senhas para 3 pedidos; códigos de saída não interrompiam o procedimento. O histórico do PowerShell não foi alterado nas tentativas (última modificação às 17:11Z; conteúdo não lido).
  - **Script corrigido:** `C:\Users\Roger\eag-compass-registros\gerar-copia-cifrada.ps1`, fora do Git; o original está preservado em `gerar-copia-cifrada.anterior-20261020.ps1`, SHA-256 `b357e38e…520e`.
    - teste e recuperação sem `-p`, pedidos visíveis, entrada pendente descartada antes de cada pedido;
    - a senha só no pedido mascarado do 7-Zip, nunca em argumento, variável, log ou relatório;
    - qualquer falha interrompe;
    - nomes únicos (segundos e sufixo aleatório) e recusa se o nome já existir;
    - instrução de envio só depois da recuperação e dos hashes conferidos.
  - **Laboratório** (dados e senha fictícios): sucesso verificado; senha errada no teste interrompe com FALHA antes da recuperação e sem instrução de envio; senha fictícia ausente dos relatórios.
  - **Cópia real** (senha digitada por Rogério):
    - arquivo `eagc-ri-20261020T181214Z-4427e9.7z`, 3.791 bytes, SHA-256 `76cc0af96c2d22b4cf9561e440d1ad9f3d4ca0aa09d1632305b5eeed4f20d276`;
    - criar, testar e recuperar com código 0, "CÓPIA VERIFICADA";
    - recuperados iguais aos originais antes e depois (registro `956c59c0…8914`, índice `e756a77f…e106`).
    - Claude conferiu o relatório e os hashes de forma independente, sem decifrar.
  - **Preservados:** documentos originais e a cópia de 15/10 (`409b7fca…b8be`). As duas cópias de 20/10 sem verificação continuam na pasta, sem uso; nada foi apagado nem enviado automaticamente.
  - **Pendente de Rogério:** envio de `eagc-ri-20261020T181214Z-4427e9.7z` ao Google Drive.
- **Cópia no Drive conferida (2026-10-20, só leitura, sem decifrar):**
  - Rogério informou o envio. No Drive: `eagc-ri-20261020T181214Z-4427e9.7z`, ID `1kxBF62j4wQa6Zt-EfediK8Dz1RAgJ0Sh`, criado no Drive às 18:18:36Z, 3.791 bytes, `application/x-7z-compressed`.
  - Conteúdo baixado pelo conector: SHA-256 completo `76cc0af96c2d22b4cf9561e440d1ad9f3d4ca0aa09d1632305b5eeed4f20d276`, igual ao local; `cmp` idêntico byte a byte.
  - Permissão só do dono (`rogeriopalhari23@gmail.com`); compartilhamento não alterado.
  - Cópia temporária apagada; nenhuma cópia excluída; nada no Git.
  - **Cópia cifrada da entrada 2: concluída** (local verificada pelo procedimento e Drive idêntico).
- **Estado comprovado das pendências (2026-10-20, ~18:20Z):**
  - **Revogação da sessão exposta: concluída com comprovação.**
    - Resposta 202 do endpoint oficial;
    - log de auditoria da conta: `access_revoke_application_tokens` às 17:49:44Z, sucesso, nenhuma outra alteração do Access no intervalo;
    - token antigo recusado (302) às 17:50Z; sessão nova de Rogério ativa (200);
    - token de serviço `eag-compass-ponte-windows` e aplicação/política da ponte sem alteração desde 30/09 (`updated_at`), último uso 18:19:11Z;
    - ponte leu às 18:20:23Z.
    - Lacuna mantida no registro: logs de acesso do Access entre 17:44Z e 17:49Z não revisados.
  - **Campanha adicional: identificada; autoria não comprovada.**
    - Comprovados: identificador, nome, criação em 16/10 às 18:05:18Z pela rota de seleção do Radar Internacional, sessão do Access de Rogério e canal declarado `panel`, sem alterações depois.
    - **Não comprovado:** clique humano. O canal é declarado pelo cliente. A inferência de ação manual de Rogério no painel depende da confirmação dele.

## Rodadas: origem sem campos técnicos, produto preso à commodity e tela por seções (2026-10-20, na branch, não publicado)

- **Investigação da rodada "cafe" em produção (só leitura, `SELECT`):**
  - rodada `16261787-3226-4140-8969-bda16e303cac`, criada por `user-rogerio-palhari` pelo painel em 2026-10-20T18:28:36Z;
  - `draft`, revisão 1, sem ciência, sem execução;
  - 0 candidatas, 0 decisões, 0 cadastros.
  - Configuração gravada: commodity digitada livremente como `cafe` (o catálogo usa `coffee`, produto `product-05`), cidade `guaxupé` sem código IBGE, nenhum segmento e as três fontes do modelo.
- **Causa do "Produto: Soja GMO":** o seletor do cadastro listava o catálogo inteiro e mostrava o primeiro item (`product-01`), sem relação com a rodada. Nada foi cadastrado com ele.
- **Correção proposta para a rodada real, não aplicada:** depois da publicação, em "Editar configuração":
  - escolher Café e o produto `product-05`, e Guaxupé/MG na lista;
  - escolher o segmento torrefação ou outro segmento comprador.
  - Isso gera a revisão 2, que exige nova ciência; nenhum registro é alterado retroativamente.
- **Implementado** (branch `redesign-interface`):
  - **Origem:**
    - campos Código IBGE, Latitude e Longitude retirados da tela;
    - país pelo nome (lista pesquisável; o Brasil foi incluído porque a tabela de países é a de importadores), estado e cidade com busca na base oficial;
    - no Brasil, o servidor resolve e grava código IBGE, nome e UF oficiais;
    - homônimo sem estado recusado (`origin_ambiguous` com as UFs); código e estado divergentes recusados (`origin_mismatch`);
    - fora do Brasil sem coordenada, a rodada é salva com geografia "sem suporte", e área e execução são recusadas com explicação simples; coordenada de versão anterior é preservada.
  - **Produto:**
    - `commodity.productId` na configuração, conferido na criação e na edição;
    - o cadastro recusa produto de outra commodity ou diferente do configurado (`product_mismatch`);
    - o painel mostra só produtos da commodity (fixo quando definido) e, sem correspondência no catálogo, pede a definição antes do cadastro.
  - **Segmentos:**
    - sugestões por commodity iguais às configurações de exemplo (milho, soja, sorgo, café: torrefação);
    - trocar de commodity retira os segmentos sugeridos da anterior;
    - fontes que dependem de regra mostram quando nenhum segmento a tem;
    - sem segmento, o assistente explica e permite segmento nomeado sem regra.
  - **Tela da rodada:**
    - resumo com objetivo, commodity e produto, área, etapa atual, resultados, pendências e próxima ação;
    - seções Configuração → Buscar/importar → Conferir → Cadastrar, e "Anotações e detalhes técnicos";
    - limitações em linguagem de uso, com o texto técnico na expansão;
    - mesmos formulários, confirmações e bloqueios (ciência, triagem, decisões, cadastro em partes).
- **Verificações** (dados fictícios):
  - `npm run check`: 513 + 2 + 37, 0 falhas, com `tests/rodada-origem-produto.test.mjs` (6 testes) e `rodadas-worker` atualizado à regra nova;
  - `tests/ui-rodadas.mjs` passou pelas seções;
  - `npm run test:ui` passou (Playwright 1.63.0 externo);
  - roteiro na prévia local: café em Guaxupé/MG, 150 km, com 209 municípios (MG e SP), em 15 conferências OK:
    - sem campos técnicos;
    - café sem herdar soja;
    - segmentos sem ração;
    - troca café ↔ soja;
    - edição e reabertura;
    - local internacional sem suporte;
    - celular sem rolagem horizontal;
    - sem erro de JavaScript.
- **Não feito:** publicação, migração remota (não há migração nova), alteração de registros ou liberações de produção.
- **Ajustes antes da publicação (2026-10-20, pedido de Rogério):**
  - **Commodity:** seleção pesquisável por nome, com as commodities do catálogo (sem código nem digitação livre).
    - O produto só é pedido quando há mais de um compatível (milho e soja); com um só (café), é resolvido.
    - Trocar de commodity descarta produto, especificação e segmentos sugeridos da anterior.
  - **Saíram do percurso principal:**
    - código IBGE, latitude e longitude;
    - "Variedade ou especificação";
    - faixa perto do limite;
    - fase da pesquisa pública;
    - idioma, fuso e escopo de compliance;
    - escolha de fontes (caixas);
    - bloco JSON;
    - nome da rodada nos passos iniciais (vai para a revisão, calculado e editável).
  - **Resolvidos internamente:**
    - código IBGE, nome e UF oficiais da cidade;
    - variedade pelo produto escolhido (GMO / não GMO; café sem variedade);
    - idioma e fuso: no Brasil, pt-BR e America/Sao_Paulo; fora dele, o idioma do país e UTC;
    - escopo de compliance: `br_email_automatic` no Brasil (o mesmo padrão anterior); fora dele, `<país>_email_automatic`. Não valida nem libera nada;
    - fontes pelos segmentos: Receita no Brasil, mapa colaborativo e registros do MAPA só quando algum segmento tem regra. Na edição, nenhuma fonte já registrada é retirada;
    - faixa perto do limite: padrão de 10% só em rodada nova;
    - nome da rodada calculado na revisão.
  - **Continuam acessíveis na própria rodada, fora do percurso, cada um gravando uma nova revisão** (com nova ciência):
    - "Ajustar a faixa perto do limite" (Configuração);
    - "Fase da pesquisa pública" (Conferir);
    - "Idioma, fuso e escopo de compliance" e "Editar a configuração técnica (JSON)" (Detalhes técnicos);
    - "Citar autorização (opcional)" no cadastro;
    - "Adicionar outro segmento".
  - **Nenhuma escolha com efeito comercial é adotada sozinha:**
    - produto com variantes exige escolha;
    - triagem após o cadastro continua opcional e explícita;
    - modo de cadastro continua escolhido.
  - **Tela da rodada:** área numa frase, com uma expansão; limitações resumidas (sem suporte em destaque, parciais numa linha), com uma expansão; "Próximo:" ao fim de cada seção.
  - **Sem perda de dados:** configuração antiga de milho (variedade, especificação, indícios, faixa perto do limite e pesquisa encerrada) reaberta e salva sem mudanças. Configuração idêntica, exceto o produto escolhido; revisão 2 → 3.
- **Verificações finais:**
  - `npm run check`: 513 + 2 + 37, 0 falhas;
  - `tests/ui-rodadas.mjs`, `npm run test:ui` e `validate-deploy` passaram;
  - roteiro da prévia com 18 conferências OK (2 execuções): seleção de commodity, dependências milho → café, troca de rodadas, reabertura sem perda, internacional sem suporte, celular, sem erro de JavaScript.
- **Antes de publicar:** Worker vigente `5c993fec-0c67-47b6-b59a-56250a6d6d72`; nenhuma migração pendente; o publicado (`683e6db`) está contido na branch.
- **Publicado (autorizado por Rogério: "Conclua os testes e a publicação já autorizada somente depois desses ajustes"):**
  - Worker **`4933fc92-71b6-4163-8b24-41035e0a88b3`** (2026-10-20T19:14:31Z), código do commit `e58b7ed` (inclui `2e15481`); sem migração.
  - **Reversão:** `npx wrangler rollback 5c993fec-0c67-47b6-b59a-56250a6d6d72` (versão anterior: redesign sem a simplificação). Nunca `64808403`.
  - As rotas novas são só leitura. Rodadas criadas com a versão nova continuam válidas na anterior (`commodity.productId` é ignorado lá).
- **Conferência em produção (só leitura; Chrome sem interface com gravações bloqueadas no navegador, 0 tentativas):**
  - **Rodada real "cafe":** mostra "Commodity \"cafe\" sem correspondência no catálogo" e "Nenhum segmento comprador escolhido".
    - Área calculada: 209 municípios (MG, SP).
    - No cadastro: sem seletor de produto e com o aviso para definir a commodity; Soja GMO não aparece.
    - No formulário de edição (aberto, não salvo): commodity vazia com o aviso, sem campos técnicos, lista por nome.
  - **Rodada 1:** as 4 seções e os detalhes; o cadastro oferece só Milho GMO e Milho não GMO; anotação complementar visível.
  - Celular sem rolagem horizontal; nenhum erro de página nem HTTP ≥ 400.
  - **Estado:**
    - canais `planned`; campanhas 3 `draft` + 1 `ended`;
    - 0 validações T11; 0 fichas aprovadas; `send_outbox` 28 (sem novos); cópia `{"enabled":false}`;
    - 2 rodadas.
  - **Ponte:** leitura bem-sucedida às 19:18:04Z, depois da publicação.
- **Incidente operacional, sem efeito:** durante a conferência, um script antigo de 16/10 com o mesmo nome do novo foi executado por engano (a gravação do novo arquivo foi recusada). Ele tentava criar um rascunho de rodada em produção.
  - Sem o token na variável de ambiente que ele esperava, o navegador não estava autenticado: as telas não carregaram e a criação não aconteceu.
  - Conferido no banco (`SELECT`): 2 rodadas, a mais recente de 18:28:36Z; 0 eventos de auditoria desde 19:00Z.
  - A conferência correta usou um arquivo de nome único, com bloqueio de gravação no próprio navegador.

## Prospecção automática (2026-10-20, na branch, não publicada)

- **Pedido de Rogério:** reestruturar o fluxo para a pessoa informar só produto, mercado, local e alcance e o Compass executar o resto em segundo plano, com política persistente de autorização, sem simular decisões humanas. Pediu também: não publicar, não aplicar migração remota, não alterar registros do piloto e não enviar mensagens.
- **Implementado:**
  - **Migração** `0045_prospeccao_automatica.sql` (só local): perfil versionado, política, prospecções e eventos.
  - **Motor** `src/prospect/engine.js`: chama as rotas existentes com a identidade de quem iniciou e o canal `automation` + a política como autorização. A ciência é registrada como `policy:<id>@vN`.
  - **Conciliação pelo site** `src/prospect/site.js`: CNPJ com dígitos válidos e e-mail geral do próprio domínio; respeita robots.txt.
  - **Execução:** fila `prospect_job` e cron de 5 minutos.
  - **Interface:** Prospecção, e os hubs em Radar Nacional, Radar Internacional e Rodadas, com o manual em "Recursos complementares"; Configurações → Prospecção automática.
  - **Documentos:** `docs/implementation/prospeccao/MATRIZ-E-LIMITACOES.md` e `EMENDA-PROSPECCAO-AUTOMATICA.md` (R12.7, ciência por política e aceite internacional: **proposta, não aprovada**).
- **Testes (fontes simuladas):**
  - `tests/prospeccao.test.mjs`, 8 testes:
    - política ausente e concedida;
    - limite e 429 com espera;
    - reaproveitamento sem duplicar;
    - mapa recusado (navegador ou seguir sem);
    - pausa, cancelamento e lease;
    - escopo e revogação;
    - milho GMO em Indiara;
    - perfil v2;
    - internacional com fonte pendente;
    - cron.
  - `npm run check`: 521 + 2 + 37, 0 falhas; `tests/ui-rodadas.mjs` e `npm run test:ui` passaram, adaptados à seção complementar.
- **Roteiro pela interface na prévia local** (fontes simuladas, sem terminal entre as etapas), 15 conferências OK:
  - formulário mínimo;
  - parada por autorização e concessão pela tela;
  - café em Guaxupé/MG, 150 km: 3 cadastradas em descoberta e 3 na fila (site fora do ar, sem CNPJ, sem site);
  - milho GMO em Indiara/GO, 100 km, avançou com a interface fechada por 25 s, aguardando o limite da Receita compartilhado com a prospecção anterior;
  - internacional café/Alemanha: o diretório alemão ficou pendente e o mapa seguiu;
  - ciência pela política na rodada;
  - celular;
  - sem erro de JavaScript.
- **Verificações reais** (deste computador, gratuitas):
  - Overpass, etiquetas de torrefação a 150 km de Guaxupé: HTTP 200, **0 objetos**;
  - busca por nome: estourou 90 s e não foi repetida;
  - SIPEAGRO: portal respondeu 403 a acesso automatizado.
  - Nenhuma consulta à Receita foi feita de verdade.
- **Não feito:** publicação, migração remota, alteração de registros reais, fichas, T11, canais, campanhas ou envios. A política não foi concedida em produção.

## 2026-10-20 — Correções da prospecção automática (listas, catálogo, decisores, cobertura)

- **Lista de países ("argentina" não aparecia):** causa na prévia: `tests/preview-server.mjs` deixava só Alemanha e China na tabela de países (corte usado pela lista mensal simulada). Agora a tabela completa volta depois da lista simulada (250 países). Na interface, país, commodity e cidade usam uma só seleção pesquisável:
  - abre no clique; filtra ao digitar, sem diferenciar maiúsculas nem acentos; aceita o nome em inglês;
  - teclado (setas, Enter, Esc), mouse e toque, com opção de 44 px no celular;
  - nome completo com correspondência única é reconhecido ao sair do campo; texto ambíguo pede escolha, sem seleção invisível;
  - falha de carregamento mostra o erro e "Tentar de novo"; o código do país fica interno;
  - lista inteira com altura máxima e rolagem interna; nenhum país escondido por falta de conector. A cobertura aparece abaixo do formulário (`GET /api/prospect/coverage`).
- **Catálogo:** Farelo de milho (product-29, commodity `corn_bran`, migração 0046 local):
  - identidade pendente; HS 2302.10 e característica de origem entram como sugestão a confirmar pelo administrador;
  - CGF, CGM e DDGS seguem distintos, sem sinônimo cruzado; nomes comerciais por extenso, com a sigla como complemento;
  - uma lista única (`src/catalog-names.js`, em `GET /api/catalog`) serve radares, prospecção e rodadas. O mapa de nomes duplicado no código foi removido.
- **Decisores junto às empresas** (`src/decisors.js`):
  - cada pessoa traz nome, cargo, e-mail, telefone, situação (confirmado, identificado ou a validar) e fonte;
  - o canal geral da empresa fica à parte e nunca é contado como pessoa (o nome dele não entra na busca, só o e-mail e o telefone);
  - a busca encontra a empresa por nome, e-mail ou telefone da pessoa; filtros de decisor, commodity e estado combinam sem duplicar;
  - aparece na lista, no resumo da empresa ("Mais N pessoa(s)") e nos resultados da prospecção; sem decisor, mostra "Decisor ainda não identificado";
  - nada deduzido, nenhum crédito de validação; o leitor vê, mas não cadastra.
- **Correção da conclusão "cobertura de café no Brasil é zero":** era a falta de candidatas numa consulta e numa fonte (mapa), mais um tempo esgotado.
  - Fonte complementar implementada: ABIC, produtos certificados (nome e estado da fábrica, sem CNPJ). As torrefadoras entram como "compradores prováveis a identificar".
  - O relatório mostra a situação de cada fonte e marca a pesquisa como parcial (`MATRIZ-E-LIMITACOES.md`, item 2).
- **Decisões pendentes (não aprovadas):** texto exato da emenda R12.7 em `EMENDA-PROSPECCAO-AUTOMATICA.md`; plano de consultas fora da Cloudflare pela ponte, com fila e diário próprios e o ciclo de e-mail intacto, em `PLANO-CONSULTAS-FORA-DA-CLOUDFLARE.md`. A ponte não foi alterada.
- **Testes:**
  - `tests/decisores-catalogo.test.mjs` (6) e `tests/ui-listas.mjs`, ambos ok;
  - `tests/ui-listas.mjs` cobre: Argentina digitada e escolhida; Alemanha, Portugal, Japão ("japao"), México ("MEXICO") e Germany; falha com nova tentativa; Farelo de milho; troca de commodity sem herdar o produto; busca por pessoa; celular;
  - `ui-rodadas` e `ui-smoke` ok; suíte completa ok;
  - as contagens antigas de 28 produtos passaram a 29.
- **Prévia** (fontes simuladas): 11 conferências ok pela interface:
  - Argentina com cobertura;
  - Farelo de milho;
  - café em Guaxupé com 3 cadastradas, a ABIC trazendo 3 a identificar e o relatório parcial com as fontes;
  - decisores;
  - celular.
- **Fontes reais consultadas** (deste computador): Overpass ×2 (0 objetos; uma consulta passou de 90 s), ABIC ×5 (página inicial ×2, associados, certificações, robots.txt) e SIPEAGRO ×1 (403). Nenhuma consulta real à Receita. Tudo o mais nos testes e na prévia foi **simulado** (`tests/helpers/simulated-world.mjs`).
- **Não feito:** publicação, migração remota (0045 e 0046 só locais), atualização da ponte, contatos, fichas, T11, canais e campanhas.

## 2026-10-20 — Pesquisa restrita ao contexto e indicadores do país resolvidos pelo Compass

- **Fontes aplicáveis (regra única, `src/sources-applicable.js`):** a mesma regra serve ao planejamento do motor, à rota de descoberta, à cobertura (`/api/prospect/coverage`), à configuração manual de rodada (`/api/sources/applicable`) e às telas.
  - Fonte de outro país ou de outra commodity não aparece nem é consultada. Na França ficam o registro francês e o mapa com a regra do produto; o diretório alemão do café só aparece em Alemanha × café.
  - O mapa colaborativo só conta quando a commodity tem regra de etiquetas. O rótulo traz a regra (ex.: "química, bebidas destiladas…" para o álcool), e uma regra só pela etiqueta de produto é dita "muito irregular".
  - Fonte pertinente sem condição de rodar vira pendência com motivo: produto sem SH confirmado no catálogo, commodity sem atividades mapeadas, SIPEAGRO recusando acesso.
  - O inventário completo de conectores fica em Configurações → Prospecção automática (Administrador).
  - Ao trocar país ou commodity, o painel limpa a informação anterior na hora e descarta a resposta atrasada (teste com atraso proposital de 1,5 s). A página da prospecção também descarta resposta de outra tela.
- **"A lista mensal deste país ainda não foi gerada" (Milho GMO — França):**
  - **Causa:** o motor tratava o 409 `trade_list_missing` da análise do país como decisão genérica do usuário, sem acionar o fluxo de indicadores. Na prévia, a França ficava sem lista porque a rotina simulada só gera Alemanha e China.
  - **O que o motor faz agora:** consulta a situação dos indicadores (`countryIndicators`): pronto, vencido, em fila, processando, aguardando limite da fonte, falha na consulta, sem fonte ou não gerado.
  - **Pedido automático:** sem lista, ou com falha da fonte do importador, ele pede a geração pelo fluxo existente de atualização por país (R12.15). O pedido é feito sob a política concedida por Administrador, acompanhado e retomado sozinho.
  - **Sem duplicidade:** uma geração por país por dia; uma segunda prospecção do mesmo país reaproveita a versão.
  - **Falhas e limites:** falha de hoje espera o dia seguinte; depois de 2 falhas, vira pendência técnica com a ação "Pedir a geração de novo" (Administrador). O orçamento diário da Comtrade esgotado aparece como "aguardando limite da fonte".
  - **Indisponível nunca vira ausência:** com a fonte do importador indisponível e só os dados do Brasil, o motor pede nova geração em vez de concluir "nenhum registro". "Nenhum registro no período" só aparece quando a fonte respondeu.
  - **Política de gestor:** concedida por gestor, a política não inclui o pedido (R12.15 é do Administrador). Aparece a ação "Gerar os indicadores de <país>", só para o Administrador.
- **Emenda R12.7 não considerada aprovada (`AMENDMENT.approved = false` em `src/prospect/defaults.js`):**
  - Seleção e autorização da busca no exterior (R12.7), aceite das candidatas internacionais e ciência das limitações da rodada passaram a parar numa ação concreta da pessoa, executada com a identidade dela e o canal do painel. Antes, o código da branch fazia esses passos pela política, sem a emenda aprovada.
  - A política nova já não lista a seleção R12.7 entre o que cobre.
  - O botão genérico "Retomar depois de resolver" saiu. Cada pendência diz se é técnica (sistema ou Administrador resolve) ou da regra vigente (pessoa) e traz a ação.
- **Correção encontrada na prévia:** o aceite internacional procurava `registryId`, mas a candidata traz `registry.id`. Empresas de registro oficial (SIREN) não entravam na lista de aceite; agora entram.
- **Testes:**
  - `tests/prospeccao-contexto.test.mjs` (6): álcool × França, café × Alemanha, mercado sem cobertura, milho × França sem lista (pedido, acompanhamento, retomada, sem duplicidade, R12.7), falha com nova tentativa diária, e limite da fonte com política de gestor;
  - `tests/prospeccao.test.mjs` (9): ações da pessoa e caso com a emenda aprovada;
  - `tests/ui-listas.mjs`: troca rápida e café × Alemanha;
  - `discovery-adapters` atualizado.
- **Prévia** (Edge; fontes simuladas: lista mensal da França, registro francês, EORI, mapa e sites fictícios): 19 conferências ok:
  - inventário de conectores;
  - álcool × França só com fontes da França;
  - lista pedida, processada e retomada sozinha;
  - milho × França reaproveitando a lista, R12.7 com ação concreta e aceite pela pessoa;
  - sem texto cortado nem rolagem horizontal no celular, sem erro de JavaScript.
- **Respostas reais nesta etapa:** nenhuma. Todas as respostas de fontes nos testes e na prévia foram simuladas (`tests/helpers/simulated-world.mjs`, `tests/helpers/trade.mjs`).
- **Não feito:** publicação, migração remota, ponte, fichas, T11, canais, campanhas e mensagens.

## 2026-10-20 — Evidência de mercado antes da busca de empresas ("Milho GMO — Egito")

- **Causa do print** (prévia, dados conferidos no próprio banco da prévia):
  - (1) o Egito não tinha lista, e o motor pediu a geração corretamente; mas a Comtrade **simulada** não tinha configuração para o Egito. Ela respondeu "nenhum ano disponível", gravado como `not_declared` sem data. O MDIC simulado não tinha linhas do Egito e gravou `no_record`. A lacuna da simulação virou "fato";
  - (2) o motor tratava `not_declared` como resposta final: pulava para o relatório e marcava a pesquisa como **Concluída**, com zeros que pareciam "nada encontrado", "sem declaração desde —" e a recomendação de "escolher outro país".
- **Evidência por fonte, sem misturar as séries:**
  - importações declaradas pelo destino (Comtrade, CIF, anual) e exportações do Brasil para o destino (MDIC, FOB, mensal), cada uma com origem, direção, período e filtros (SH e produto);
  - estados distintos: consulta não realizada, falha ou limite, sem declaração no período ("data não informada" quando falta a data), resposta válida sem registros para os filtros (sem extrapolar), evidência positiva, país sem código na fonte;
  - só em teste ou prévia, "sem simulação configurada" (`SIMULATED_TRADE`, que a produção nunca define).
- **Alternativas permitidas, nesta ordem:**
  - fonte com falha → nova geração (uma por país por dia, tentativas controladas);
  - sem evidência no período padrão → período guardado mais longo das exportações do Brasil (até 60 meses; 24 com os parâmetros atuais), identificado no registro;
  - exportações do Brasil como fonte própria de evidência (R12.14: compra identificada em ao menos uma das fontes).
- **Sem evidência:**
  - a pesquisa fica **"Aguardando evidência de mercado"**, com motivo, na etapa de indicadores. Não é concluída;
  - a busca de candidatas aparece como "não executada" (diferente de zero encontrado) e a lacuna entra nas pendências;
  - o Compass confere de novo todo dia e retoma sozinho; o botão "Conferir a evidência de mercado agora" faz a mesma verificação na hora;
  - iniciar a mesma pesquisa reaproveita a que já está em andamento, sem duplicar. A seleção R12.7 continua da pessoa.
- **Outras correções:**
  - aviso de que dado agregado não comprova aceitação de GMO nem identifica compradores;
  - respiro interno da faixa "Próxima ação";
  - painel vazio aparecia como o texto "null" (relatórios sem "compradores prováveis a identificar", desde o commit anterior).
- **Testes:**
  - `tests/prospeccao-evidencia.test.mjs` (6 casos parametrizados; nenhuma exceção fixa por país):
    - Milho GMO — Egito sem declaração e sem exportação, com retomada quando os dados chegam;
    - Milho GMO — Egito com exportação do Brasil;
    - Soja — Japão com resposta válida sem registros;
    - Milho GMO — Marrocos pelo período ampliado;
    - Café — Marrocos com falha da fonte;
    - Soja — Vietnã sem simulação configurada.
  - Ajustes em `prospeccao-contexto` (mensagem de evidência por fonte).
- **Prévia** (Edge; Egito configurado de forma fictícia: o país não declarou à Comtrade e o Brasil exportou milho em jan/2025): 19 conferências ok.
  - Milho GMO — Egito segue até a R12.7 pela série de exportações do Brasil, com o período ampliado identificado.
  - Soja GMO — Egito fica "Aguardando evidência de mercado", com os estados por fonte, sem "Concluída" e sem duplicar.
- **Respostas reais:** nenhuma nesta etapa. Tudo foi simulado.

## 2026-10-20 — Política consolidada, autorização delimitada (R12.7), classificação automática, pesquisa automática e empresa em várias commodities

- **Autorização** (instrução escrita de Rogério Palhari nesta data), registrada sem aprovação genérica:
  - o Compass escolhe commodity, mercado, segmentos e fontes;
  - faz a seleção R12.7 e autoriza a busca no exterior pela política;
  - encaminha candidatas com identificador ou site para descoberta;
  - registra a ciência das limitações já aceitas.
  - Ficam fora: custos novos, ampliação de escopo, ambiguidade comercial, contato, fichas, T11, canais, campanhas ativas, envios e a ponte.
  - Documentos: Spec R12.7 (revisão pós-aprovação 6), `FLUXO-RODADAS.md`, `EMENDA-PROSPECCAO-AUTOMATICA.md` (aprovada em parte) e a política consolidada `prospeccao/POLITICA-DE-PESQUISA.md`. No código: `AMENDMENT` e `POLICY_TEMPLATE` em `src/prospect/defaults.js`.
- **Classificação** (`src/classification.js`, `prospeccao/CLASSIFICACAO-PRODUTOS.md`):
  - fontes oficiais consultadas de verdade em 20/10: tabela NCM do Portal Único Siscomex ("Vigente em 20/10/2026", Resolução Gecex nº 926/2026) e Nota de subposição 1 do Cap. 17 (Res. Gecex nº 272/2021; texto do SH 2022);
  - a polarização do açúcar vem da ficha técnica interna da EAG, lida localmente e fora do Git;
  - "Açúcar ICUMSA 45 — África do Sul": 1701.99.00, porque a polarização mínima de 99,80% não é "inferior a 99,5°";
  - VHP (99,30% a 99,60%): pergunta só a polarização do lote;
  - café, álcool, trigo e óleos de canola e de algodão perguntam a única característica que muda o código;
  - UCO e CSO ficam com o Administrador;
  - código gravado como automação (`system-classification`, auditoria `catalog.code_auto_classified`, canal `automation`); resposta da pessoa gravada com a autoria dela e fora das características citáveis em mensagens.
- **Pesquisa automática** (`src/prospect/rotation.js`, `POST /api/prospect/auto`, botões "Pesquisa automática nacional" e "Pesquisa automática internacional"):
  - nacional: commodity com busca automática × origem configurada para ela (campanha, rodada ou prospecção anterior), com o raio padrão dentro do limite da política;
  - internacional: produto classificado × país com comércio oficial com o Brasil (resumo da lista mensal: 5 maiores SH6 de origem Brasil por fonte) e com fonte de empresas;
  - ordem: nunca pesquisada, depois 30 dias ou mais, depois a menos pesquisada; combinação em andamento é reaproveitada;
  - a justificativa fica na prospecção; "nenhuma elegível" nunca vira conclusão sobre compradores.
- **Empresa em várias commodities** (`src/relations.js`):
  - **Lacuna encontrada:** o cadastro pela rodada marcava "já existe" e não acrescentava nada para o produto novo.
  - **Agora** a empresa é reaproveitada; a unidade (outro CNPJ da mesma raiz), a relação unidade × produto (perfil comprador) e as evidências desse produto são acrescentadas quando faltam. A relação com outra commodity não é substituída.
  - Nova pesquisa da mesma combinação não duplica (mesma evidência = mesmo tipo, página e trecho). No exterior, a evidência EORI ou de autodeclaração não se repete.
  - Pausas, supressões e exclusões seguem valendo para qualquer commodity e aparecem na relação nova.
- **Testes:**
  - `tests/prospeccao-automatica.test.mjs` (4): duas commodities, rotação nacional, rotação internacional e classificação;
  - atualizados para a autorização: `prospeccao` (9, com o caminho sem a autorização mantido), `prospeccao-contexto` (6), `prospeccao-evidencia` (6).
- **Prévia** (Edge, dados e fontes simulados): botões nos dois mercados com justificativa; ciência pela política sem pedir de novo; ICUMSA 45 classificado sozinho; VHP com pergunta e resposta; celular; sem erro de JavaScript.
- **Respostas reais:** só as consultas às fontes oficiais de classificação (Siscomex NCM e busca da nota do Cap. 17) e a leitura local da ficha da EAG. O resto foi simulado.
- **Migrações:** nenhuma nova (sem mudança de esquema). Continuam só locais 0045 e 0046. Na publicação, a política precisa ser concedida uma vez por Administrador, em Configurações.

## 2026-10-21 — Antes da publicação: todas as subposições, empresas reaproveitadas em todo o Compass, classificação reutilizada

- **Cinco maiores:** o resumo do país guarda todas as subposições com valor de origem Brasil (`hs6_json`, migração 0047, local). A pesquisa automática internacional cruza o produto com qualquer uma delas. Resumo ausente ou antigo é refeito do objeto oficial já guardado no R2, sem chamada externa. Evidência de mercado e fonte de empresas são separadas: mercado sem conector aparece como limitação de cobertura na pesquisa automática e na prospecção iniciada.
- **Reaproveitamento:** nova etapa "Empresas já cadastradas com atividade compatível" nos dois mercados, antes da busca de novas. Fontes de compatibilidade: CNAE da unidade (subclasses conferidas na API de dados do IBGE em 21/10), atividade publicada da empresa no exterior e relação com commodity de uso só em ração. A relação entra não confirmada, com trader separado, como automação (`system-prospect`). Também em Rodadas (`GET /api/rounds/:id/existing`, só leitura) e na importação de lote (`POST /api/companies/:id/relations`, usado por `scripts/cadastrar-lote-aceito.mjs` no 409). O cadastro pela rodada passa a registrar a unidade com município, coordenada do município e CNAE.
- **Decisor por produto:** `contact_products` (0047). O decisor de uma commodity não conta para outra; o contato sem vínculo aparece como "produto não informado". Ficha de reunião recusa destinatário vinculado só a outra commodity (restrição a mais; nada liberado). Compra confirmada (`company_conditions`) não é copiada.
- **Classificação:** pesquisa × lote. VHP (faixa 99,30–99,60% da ficha) e álcool (desnaturante do lote) usam as duas subposições na pesquisa, `scope = research`, sem pergunta. Características guardadas com fonte e data (`verified_at`). A mesma pergunta pendente em duas prospecções destrava as duas com uma resposta. Código removido é refeito da característica guardada, sem nova pergunta.
- **Verificação:** `npm run check` (ver o commit); `tests/reaproveitamento.test.mjs` (5), todo simulado. Roteiro pela tela na prévia local com dados fictícios: 17 de 17 conferências, inclusive a seção recolhida "Conceder a política" aberta pelo resumo e a política lida na tela sem script abrir nada.
- **Consulta real:** só a API de dados do IBGE para conferir as subclasses CNAE. O resto é simulado.

## 2026-10-21 — Lista de países dependente da commodity e do produto

- **Regra única** (`src/destinations.js`): só países com evidência oficial de comércio DO PRODUTO com o Brasil. As fontes são o MDIC (exportações do Brasil, FOB) e a Comtrade (importações declaradas pelo país, só a linha de origem Brasil). Usa as classificações verificadas e todas as subposições de cada produto. Cada país indica o produto que o fundamenta, a fonte e o período. Período padrão e, sem registro nele, o período guardado mais longo das exportações do Brasil (identificado). O conector de empresas é separado: o país fica, com a limitação indicada.
- **Onde vale:** formulário do Radar Internacional e da Prospecção (`POST /api/prospect/destinations`), criação da pesquisa (422 `destination_not_eligible`) e pesquisa automática internacional. Pesquisas existentes e o histórico não mudam. Os testes que exercitam o motor para pesquisas antigas criam a pesquisa como antes (`tests/helpers/legacy-job.mjs`).
- **Estados:** "Verificando mercados compradores" (resumos em preparação ou lista em geração, com nova consulta automática); "Nenhum destino identificado nos dados disponíveis", que distingue consulta válida sem registros de cobertura incompleta (motivos e "Tentar de novo"). Nunca a lista inteira de países. Dado vencido de destino comprovado: atualização pedida pelo fluxo R12.15, quando a política foi concedida por Administrador (um por país por dia).
- **Seleção consistente:** trocar commodity ou produto recalcula a lista. O país que deixa de ser elegível é retirado, com aviso. A resposta atrasada da escolha anterior é descartada. O início com combinação incompatível é impedido na tela e no servidor.
- **Testes:** `tests/destinos.test.mjs` (5, simulados), cobrindo:
  - "Derivados de soja — Canadá" sem e com exportação de lecitina;
  - soja em grão e farelo que não comprovam lecitina nem óleo;
  - importação do mundo que não conta;
  - óleo de soja pela segunda classificação;
  - açúcar com o produto que fundamenta;
  - dados ausentes, resumos refeitos, dado vencido, falha da fonte e recusa no servidor.
- **Tela:** roteiro na prévia local fictícia, 18 de 18. Inclui a troca rápida, o país retirado e o Canadá que só aparece depois da exportação simulada de lecitina (rota `/__previa/simular-lecitina-canada`, só da prévia).

## 2026-10-21 — Inicialização da pesquisa internacional ("Açúcar": sem classificação, 238 países sem lista, sem política)

- **Causa:** três falhas juntas, todas da mesma origem.
  1. A prévia guarda tudo em memória e começa sem política a cada reinício. A política só existia quando o roteiro de demonstração a concedia pela tela. Sem política, a classificação automática não se aplica (a regra exige a política), por isso ICUMSA 45, ICUMSA 150 e VHP apareciam sem classificação, embora as regras documentais existissem.
  2. A prévia rodava a rotina mensal só com três países (recorte de velocidade) e depois devolvia os outros 238 à tabela. Esses países ficavam sem nenhum registro numa versão já concluída, e nada os atualizaria antes do mês seguinte.
  3. Numa base vazia real, a rotina mensal só começa no dia configurado (cron), e não havia preparação a partir da tela.
- **Correção:**
  - política delimitada preparada da autorização escrita, como automação (revogação prevalece);
  - classificação documental aplicada sob ela;
  - `prepareMarketData`, com o mesmo código e os mesmos limites do cron: o MDIC lê o arquivo anual **agregado** (todos os países numa leitura) e a Comtrade segue na fila persistente, com orçamento diário, lease e retomada. Nenhum limite ou custo novo.
- **Estados na tela:**
  - "Preparando os mercados compradores", com progresso por fonte e motivo de espera (limite diário, chave);
  - destinos acrescentados conforme chegam;
  - sem lista vazia final enquanto há classificação ou cobertura pendente; "bloqueado" com o motivo concreto;
  - "Tentar de novo" com recuperação concreta.
- **Prévia:** começa como base nova (sem política, sem classificação, sem lista) e com todos os países. A preparação acontece ao abrir os destinos, registrada como automação.
- **Testes** (`tests/preparacao-destinos.test.mjs`, simulados, base completa de países):
  - base vazia;
  - preparação, retomada após lease vencido sem duplicar e limite diário mantido;
  - falha da fonte com novo pedido único no dia;
  - política revogada.
- **Tela:** 14 de 14 na prévia a partir da base vazia.
- **Consultas reais, gratuitas e só de leitura (2026-10-21):**
  - MDIC (`HEAD …/comexstat-bd/ncm/EXP_2026.csv`): **certificado TLS do servidor vencido em 03/10/2026** (`*.economia.gov.br`, `CERT_HAS_EXPIRED`). A verificação não foi contornada. A rotina real do MDIC falharia até o certificado ser renovado ou a rotina passar pelo job externo (`MDIC_SOURCE=github`), que também verifica o certificado.
  - UN Comtrade, disponibilidade pública (`getDA`, Canadá, sem chave): respondeu com os anos declarados de 1989 a 2025, em 2,7 s.

## 2026-10-21 — "Sem política" na tela e "Óleo de soja" sem destinos: causa, cobertura por produto e caminho real dos dados

- **Versão demonstrada:** a porta 8790 era servida pelo processo 7816 (`tests/preview-server.mjs`), iniciado às 13:35:34. O commit `40fb20a` foi gravado às 13:35:35, então o código era o atual. A prévia agora mostra no rodapé e em `/api/session` o commit, as alterações locais, o início e o PID. Conferido: porta → PID = API = rodapé. O serviço `src\main.js` (PID 996) não foi tocado.
- **Causa 1 (política):** o formulário lia `GET /api/prospect/policy` ao abrir, e essa rota não prepara nada. A preparação automática só acontecia depois, na consulta de destinos, e a linha "Sem política" nunca era atualizada. O roteiro anterior conferia só o bloco de destinos, por isso não pegou. Correção: `POST /api/prospect/policy/prepare` ao abrir o formulário e as Configurações, com os estados pronto, preparada, revogada (continua revogada), não autorizada e falha (com motivo e nova tentativa). A linha também é atualizada quando a consulta de destinos traz a política.
- **Causa 2 (óleo de soja):** "as fontes responderam" se baseava em haver lista vigente e algum resumo, não em a consulta ter incluído o produto. Na prévia:
  - a tabela SH da Comtrade simulada não continha 1507.10 nem 1507.90, então o produto nunca foi consultado;
  - 234 países não tinham resposta simulada no MDIC.

  Correção (`productCoverage`): estado por produto, país e fonte (positivo, sem registro válido, sem declaração, sem código, sem simulação, consulta sem os códigos, falha, pendente, sem lista). A ausência só é afirmada quando todas as consultas válidas incluíram o produto. A tela mostra "Como esta lista foi montada": produto, SH, fonte, direção (contraparte Brasil), período, países cobertos e trabalhos pendentes.
- **Verificação parametrizada** (`tests/cobertura-produtos.test.mjs`, simulada): 27 produtos classificados (UCO e CSO ficam com o Administrador), em seis casos:
  - resposta positiva pelo próprio código;
  - ausência válida;
  - cobertura parcial ou simulação ausente;
  - falha da fonte;
  - código fora da consulta;
  - checagem de que o catálogo está classificado.
- **Consultas REAIS (gratuitas, só de leitura, ambiente separado em memória):**
  - **Relógio local** conferido com Comtrade, Google e gov.br: diferença de ≤ 9 s (2026-10-21T17:53Z).
  - **MDIC, host antigo** `balanca.economia.gov.br:443`, às 17:52:54Z: `CERT_HAS_EXPIRED`. Folha `*.economia.gov.br` (SERPRO), emissor Sectigo Public Server Authentication CA OV R36, válida de 01/10/2025 a 03/10/2026, SHA-256 `70:69:83:47:…:98:04`, série `E40AD4160134707813868CC267A6EC8F`.
  - **MDIC, endereço oficial vigente** (página de dados abertos): `balanca.mdic.gov.br`. A folha `*.mdic.gov.br` vai até 22/10/2026 e é emitida pela AC SERPRO AR46 OV TLS CA 2025. O servidor envia só a folha. O intermediário foi baixado pelo endereço AIA, a assinatura conferida pela GlobalSign Root R46 da loja do Node e a TLS verificada. Resultados:
    - `HEAD EXP_2026.csv`: 84.646.313 bytes, modificado em 06/10/2026;
    - um pedaço de 8 MB (`scripts/verificar-mdic-real.mjs`) com 933 linhas do capítulo 15;
    - exportações do Brasil de NCM 1507 no pedaço: Índia US$ 95,1 mi, Peru US$ 8,1 mi, Moçambique, Bangladesh, Egito, Venezuela, China e outros.
    - Job e padrão atualizados para o host e o intermediário novos.
  - **Comtrade, do adaptador à lista de destinos** (`scripts/verificar-comtrade-real.mjs`): Canadá, capítulo 15, endpoint público de prévia, sem chave.
    - Uma primeira tentativa com 2 anos foi recusada (400, "Maximum number of periods for preview is 1") e limitada (429). O Compass registrou falha da fonte, não ausência.
    - Com 1 ano: `HS.json`, `getDA` e 3 blocos de dados, um deles com nova tentativa; 6 chamadas no orçamento de 10.
    - Consolidado: 74 linhas de 2025. O óleo de soja só tem linhas de origem "mundo" (1507.10: US$ 2,74 mi; 1507.90: US$ 413 mi), sem linha do Brasil em 2025.
    - Lista de destinos: Canadá ausente, com "1 de 241 países com resposta válida que inclui o produto" (cobertura incompleta, não "nenhum comércio").
    - Consulta avulsa: em 2024 a Comtrade registrou Canadá ← Brasil, 1507.90, US$ 43.149 (valor primário; CIF ausente). O resumo da Comtrade usa só o último ano declarado.
- **Tela (Edge, prévia vazia, sem roteiro auxiliar):** 16 de 16:
  - política preparada e mostrada como automação;
  - açúcar com EUA (VHP) e Alemanha;
  - óleo de soja com a Índia (exportação SIMULADA de 1507.10/1507.90);
  - "Como esta lista foi montada" com os países sem simulação identificados;
  - destino escolhido e prospecção iniciada.

## 2026-10-21 — Base de mercados compradores reaproveitada: relação única commodity × países

**Diagnóstico da base** (somente leitura). Onde se procurou: D1 `eag_compass` (tabelas da lista mensal), R2 `eag-compass-files` (objetos vigentes), repositório (`migrations/`, `docs/`, `tests/`), pasta de trabalho local e o workflow `mdic-mensal.yml`.

| Conjunto | Onde | Período | Cobertura | Natureza |
| --- | --- | --- | --- | --- |
| MDIC, exportações do Brasil (FOB) | D1 `trade_list_current` (versão `2026-09-mdic`) + R2 `trade-src/2026-09-mdic/mdic/<ISO3>.json` | 2025-01 a 2026-08 | 250 países; 219 com compra na janela de 12 meses e 31 sem registro; 183 com registro de commodity do catálogo | **evidência real** |
| UN Comtrade, importações declaradas (origem Brasil) | D1 (versões `2026-10`, parcial, e `2026-09-manual-DEU-0d4ed1a4`) + R2 `trade-src/2026-10/comtrade/<ISO3>.json` | últimos 3 anos declarados por país (1999 a 2025; só conta como atual a partir de 2022) | 99 países (81 com compra, 17 sem declaração, 1 sem registro); 120 países "não atualizada em 2026-10"; 32 sem código na fonte | **evidência real, parcial** |
| Tabela de países | `migrations/0015_seed_paises.sql` (`countries`, `country_mdic_codes`) | — | 250 países, códigos MDIC e Comtrade | cadastro, não evidência |
| Fixtures (`tests/helpers/trade.mjs`: DEU, USA, PRT, CHN…) e cenários da prévia anterior | repositório | — | poucos países | **simulação**, não base |

- **Leitura:** 349 objetos vigentes baixados (`wrangler r2 object get`, só GET), com SHA-256 igual ao de cada ponteiro (349 de 349).
- **Classificação da lista de produção:** `sh-01-24@2026-09-23`, capítulos 01–24 sem 03. O capítulo 29 (lecitina, SH 2923.20) **nunca foi consultado**, por isso "Derivados de soja" não tem cobertura na base, e não "nenhum comércio".
- **MDIC de outubro não atualizado:** o workflow `mdic-mensal.yml` falhou em 10, 11 e 12/10/2026 no passo "Importar MDIC" (o log completo exige login no GitHub). O host antigo serve certificado vencido desde 03/10/2026, e o commit `2b8ce85` passou o job para o endereço oficial com o intermediário novo. A causa exata no log não foi lida.

**Relação única commodity × países** (`src/destinations.js`, a mesma no formulário, na criação da pesquisa e na pesquisa automática):
- **Seleção sem perguntas:** variedade, lote ou especificação comercial não são pedidos para escolher o mercado (café cru ou torrado, trigo duro, óleo bruto ou refinado, VHP, desnaturante). A seleção usa todas as subposições documentadas do produto (escopo `research`). A característica fica para a etapa comercial; uma já registrada continua refinando.
- **Histórico na janela autorizada:**
  - MDIC: período padrão e, sem registro nele, o período guardado mais longo.
  - Comtrade: resumo dos anos guardados a partir do ano inicial da janela (ano corrente menos 3, menos 1 de defasagem), linha a linha. A ausência no último ano não apaga a evidência anterior, e declaração antiga (ex.: 2019) não vira evidência atual.
- **Precisão dos valores:** registros abaixo de US$ 1 são mantidos com centavos (ex.: óleo de palma × Romênia).
- **Tela:** commodity → país → iniciar. A caixa mostra só o nome do país; o produto que fundamenta o país é escolhido sozinho, e a troca fica em "Detalhes" junto com fonte, período e códigos. Sem campo de produto no fluxo internacional.

**Prévia:** extrato `tests/fixtures/mercados-publicos.json` (470 KB), gerado por `scripts/extrair-mercados-publicos.mjs`:
- só as 28 subposições das commodities do catálogo, dados agregados por país, sem empresas e sem dados pessoais;
- passa pela mesma rotina, com a mesma classificação da produção;
- país sem dado no extrato aparece como "fora do extrato da base pública";
- o orçamento da Comtrade da prévia é 5.000, porque é reprodução em memória, sem rede e sem custo; na produção continua 400.

**Verificação do catálogo inteiro** (`tests/base-mercados.test.mjs`): destinos do formulário comparados com destinos calculados diretamente do extrato, sem o código do Compass. Zero diferença nas 22 commodities:

| Commodity | Países |
| --- | --- |
| Soja | 68 |
| Milho | 116 |
| Café | 153 |
| Açúcar | 163 |
| Etanol | 90 |
| Álcool industrial | 90 |
| Trigo | 38 |
| Sorgo | 7 |
| Farelo de soja | 79 |
| Farelo de canola | 6 |
| Farelo de algodão | 23 |
| Óleo de soja | 103 |
| Óleo de canola | 36 |
| Óleo de algodão | 24 |
| Óleo de palma | 40 |
| DDGS | 18 |
| CGF | 15 |
| CGM | 15 |
| Farelo de milho | 46 |
| Lecitina de soja | 0 (fora da classificação da lista) |
| UCO | 0 (sem classificação) |
| CSO | 0 (sem classificação) |

Etanol e álcool industrial têm a mesma lista porque usam as mesmas subposições, 2207.10 e 2207.20. Também foram testados: o histórico da Comtrade, a ausência sem cobertura e a pesquisa automática, que escolhe só combinações da relação.

## 2026-10-21 — Descoberta real de empresas no Chile, sem simulação (commit 8975371)

**Causa.** As empresas "(fictivo)" com zero evidência vinham do servidor de prévia (`tests/preview-server.mjs`). O `simulatedWorld` interceptava o OpenStreetMap, a consulta cadastral e os sites, e devolvia nomes inventados. O código publicado (`src/`) não tem alternativa simulada; um teste confere isso.

**Correção.**
- Modo real da prévia (`PREVIEW_REAL=1`): rede real para as fontes de empresas, banco em memória isolado da produção e nenhum dado fictício semeado. Os indicadores de mercado vêm do extrato real da produção. A simulação fica só no modo de demonstração identificado.
- Nova fonte oficial do Chile, a LENAA do SAG (planilha pública: https://www.sag.gob.cl/ambitos-de-accion/alimentacion-animal/registros):
  - integrada na regra única de fontes; vale só para o Chile e para commodities de ração (soja, farelos, milho);
  - uma candidata por RUT, com dígito verificador conferido; pessoa física (RUT mascarado) fica fora;
  - entra só atividade compatível (alimento ou ingrediente para animais de produção ou aquicultura).
- Atividade de empresa com muitas plantas cabe no cadastro. Antes, 3 empresas eram recusadas com "Campo inválido: atividade".
- OpenStreetMap: moinho de azeite de oliva fica fora da soja (7 dos 8 resultados chilenos eram azeite). Fábrica de ração entra.
- Migração 0048, só local: fonte `cl_sag_lenaa` nas candidatas.

**Execução real** (Edge, formulário "Soja — Chile", mesmo motor):
- Comtrade: importações chilenas de SH 120190 do Brasil em 2023–2025. MDIC: sem registros no período.
- LENAA (planilha de 09/10/2026): 147 empresas com RUT válido, todas cadastradas em descoberta, país CL. A fonte é a URL da planilha, e a atividade traz as plantas SAG com o número da resolução.
- OpenStreetMap: 1 resultado (Nutrikelef), sem identificador; fica na fila de exceções.
- Repetição e outra commodity (Milho — Chile): as mesmas empresas reaproveitadas, sem RUT duplicado, com relação nova "a investigar".

**Limitações.**
- A LENAA prova a fabricação de ração autorizada pelo SAG. Ela não prova compra de soja, importação do Brasil nem aceitação de GMO; tudo isso fica "não confirmado".
- Triagem de sanções pendente: o banco isolado não tem listas importadas, e o que depende da triagem continua bloqueado.
- Pessoas e canais: 5 empresas pesquisadas, sem registro novo.

**Testes.** `tests/lenaa.test.mjs` (6): RUT, agrupamento e limite de atividade, filtro de país e commodity, falha da fonte sem simulação, azeite fora da soja, repetição sem duplicar. Suíte completa: 613 testes passaram, 0 falharam, e a UI smoke também passou.

## 2026-10-22 — Publicação da prospecção automática e da descoberta real (0045–0048), autorizada por Rogério

Executado conforme `PUBLICACAO-PROSPECCAO-PLANO.md`. Nenhuma pesquisa foi iniciada e as 147 empresas do Chile não foram cadastradas.

**Antes:**
- Worker vigente `4933fc92-71b6-4163-8b24-41035e0a88b3` (código `e58b7ed`), 100%.
- Pendentes só 0045, 0046, 0047 e 0048.

**Backup privado** (fora do Git), em `C:\Users\Roger\eag-compass-backups\d1-remoto-antes-0045-0048-20261022\`:
- `eag_compass.sql`, 31,7 MB, SHA-256 `f8a12b7a2a25aa9b9f131a14293c674117658fa29dfa40bea66627f02fd0edc5`, conferido com `sha256sum -c`;
- marcador do Time Travel em 2026-10-22T02:24:42Z: `0000083d-0000084c-0000510c-de217cc5abea93cf13e67c3a34f46f2b`.

Carregado localmente, o backup bateu com a produção: 37 empresas, 73 candidatas, campanhas 3 `draft` + 1 `ended`, 44 migrações, `integrity_check` ok, 0 pendências de chave estrangeira.

Para carregar a exportação fora do D1, é preciso desligar as chaves estrangeiras durante a carga: há referências a tabelas que aparecem depois no arquivo.

**0048 (reconstrução de `discovery_candidates`)**, ensaiada sobre a cópia com os dados reais:
- as 73 candidatas ficaram idênticas campo a campo;
- 0 pendências de chave estrangeira;
- os 3 índices recriados;
- UNIQUE `(search_id, source, external_id)` mantida;
- chaves estrangeiras para `foreign_searches`, `foreign_search_sources` e `companies` mantidas;
- `cl_sag_lenaa` aceita na restrição de fonte.

**Compatibilidade do Worker anterior com o esquema final.** A suíte do commit `e58b7ed` foi rodada com 0045–0048 numa cópia temporária, fora do repositório: 513 testes mais 2 de integração `workerd` + D1, 0 falhas.

Mudaram só três expectativas sobre os dados semeados do catálogo: 29 produtos em vez de 28, um código novo (Farelo de milho, 0046) e a busca do CSO pelo nome. Nenhuma mudança de comportamento. Por isso `4933fc92` é a reversão de código válida.

**Migrações:**
- `npm run db:migrate:remote`, 02:26:41–02:26:46Z;
- depois: "No migrations to apply", 48 migrações, 37 empresas, 73 candidatas, índices e restrições conferidos e 0 pendências de chave estrangeira.

**Publicação:**
- `npm run deploy`; o `predeploy` rodou 574 + 2 + 37 testes, 0 falhas, e `validate-deploy`;
- publicado o Worker **`a74acf8e-79ef-4e01-94b9-3f5ca3d21e60`** (2026-10-22T02:30:22Z), código `1e7be00`, 100%.

O `wrangler` terminou com código 1 por causa da atualização do consumidor da fila `eag-compass-async`: "only partially updated", erro 10013 da API. Os crons foram atualizados.

A consulta de leitura à API mostrou o consumidor existente intacto: `eag-compass-production`, lote 10, 5 tentativas, `eag-compass-dlq`, igual ao `wrangler.jsonc`, que não mudou. O deploy não foi repetido.

**Conferência.** Foi feita pelo Chrome sem interface, com a sessão do Access obtida sem exibir o token; o arquivo do token foi apagado depois. Houve só navegação e escolha nas listas, sem iniciar prospecção e sem enviar formulário. **Não foi só leitura.** Ao abrir as telas Prospecção e Radar Internacional, o código publicado gravou (gravações cobertas pela autorização):
- 02:35:29Z: política delimitada v1 (`research_policy.granted_from_authorization`, ator `system-authorization`, a partir da autorização escrita de 2026-10-20);
- 02:35:41–42Z: classificação fiscal automática da soja em `product-01` e `product-02`, NCM 1201.90.00, fonte oficial (`catalog.code_auto_classified`, ator `system-classification`);
- 02:36–02:38Z: resumos da lista de países refeitos a partir dos dados oficiais já guardados no R2. A Comtrade passou de 60 para 92 de 99 países com detalhe por subposição; o MDIC continua com 0 de 250. Sem consulta externa nova: nenhuma versão nova de lista e nenhum pedido manual.

**Estado depois:**
- canais e-mail, LinkedIn e WhatsApp `planned`;
- T11 sem validação;
- cópia `enabled:false`;
- campanhas 3 `draft` + 1 `ended`;
- fichas: 6 `in_approval` e 7 `discarded`;
- aprovações e `send_outbox` (6 aceitos, 22 cancelados) iguais às de 14/10, 21:12Z (teste D5-a), nada novo;
- 37 empresas, 0 no Chile, 73 candidatas, 0 trabalhos de prospecção, 1 busca internacional.

**Ponte:** leitura bem-sucedida às 02:38:58Z, depois da publicação. O último erro, ECONNRESET, foi às 02:12Z, antes dela.

**Limitações:**
- **Lista de países ainda em preparo.** Commodity → países mostrou "Preparando os mercados compradores…": os resumos por subposição (coluna nova da 0047) são refeitos 60 por chamada, a cada abertura da tela e pelo cron diário das 02:17Z, Comtrade antes do MDIC. Até completar, a lista de destinos fica incompleta. Isso não é ausência de destino.
- **SAG (LENAA) no Worker publicado: ainda não comprovado.** Nenhuma pesquisa foi iniciada nesta etapa. Se o SAG recusar a Cloudflare, aparece como fonte indisponível.
- **OpenStreetMap: depende do navegador aberto** (o Overpass recusa a Cloudflare).

**Reversão de código:** `npx wrangler rollback 4933fc92-71b6-4163-8b24-41035e0a88b3`, compatível com o esquema final, conforme o teste acima. Não restaurar o banco automaticamente. Antes de qualquer restauração:
- determinar o estado efetivo;
- considerar que restaurar descarta gravações posteriores (ponte, política, classificação);
- considerar que pode trazer de volta dados pessoais excluídos depois do backup; os registros de eliminação posteriores teriam de ser reaplicados.

**Pendente para a etapa seguinte:** filtro de disponibilidade da prospecção, nos dois sentidos (commodity → países e país → commodities), com:
- resultado vazio válido distinto de falha, falta de cobertura, pesquisa incompleta e simulação ausente;
- seção recolhida com motivo e histórico;
- reavaliação por atualização ou vencimento;
- investigação dos casos Etanol — África do Sul e Milho — Albânia.

## 2026-10-22 — Filtro de disponibilidade país × commodity e retomada automática dos resumos (na branch, não publicado)

**Regra.** Há uma relação só (`src/availability.js`), nos dois sentidos: commodity → países e país → commodities ("Começar por: País"). Ela vale para o formulário, o Radar Internacional, a criação da pesquisa e a pesquisa automática. Cada pesquisa internacional grava uma avaliação (`market_assessments`, migração 0049) com motivo, fontes, data e prazo:

| Resultado | Efeito |
| --- | --- |
| Empresas encontradas, inclusive já cadastradas de outra commodity com atividade compatível | Disponível |
| Busca real concluída sem candidatas (todas as fontes aplicáveis responderam) | Retirada temporariamente da seleção principal. Fica na seção recolhida, com "Reavaliar agora" |
| Falha, fonte pendente, pesquisa incompleta ou busca não aberta | Pendência técnica: continua disponível. A automática espera 24 h antes de nova tentativa |
| Ainda não pesquisada, com evidência e fonte de empresas | Disponível |
| Evidência sem fonte de empresas | Seção "Sem fonte de empresas coberta" (limitação de cobertura) |
| Execução simulada | Registrada como `simulated`, sem efeito |

**Reinclusão** de uma combinação retirada acontece em quatro casos:
- prazo de 90 dias vencido;
- fonte ou regra nova (impressão da consulta);
- empresa compatível cadastrada;
- pedido de pessoa.

Nada é apagado: a avaliação nova encerra a anterior.

Produtos da mesma commodity com a **mesma consulta** no país compartilham o resultado, com a origem indicada (ex.: Milho GMO e não GMO). Esse defeito foi achado na própria demonstração: Albânia aparecia retirada e, ao mesmo tempo, na lista do milho pelo outro produto.

**Resumos (produção tinha 21 de 250 do MDIC às 02:48Z):**
- retomada no cron de 5 minutos, em lotes de 20, com lease, cursor e falha registrada (`maintenance_leases`);
- objeto ausente no R2 não interrompe o lote;
- sem pendência, nova verificação a cada 6 horas ou com lista nova, para proteger o limite de leituras do D1;
- resumo ausente é "em preparação", nunca ausência.

**Erro 10013 da publicação anterior.** O consumidor da fila `eag-compass-async` continua ligado ao Worker, com as mesmas configurações (consulta de leitura à API). A fila leva `trade_job` e `prospect_job`. O último trabalho foi processado em 20/10, então nada passou pela fila desde a publicação. O cron de 5 minutos retoma prospecção cuja mensagem se perdeu. A comprovação por execução real fica para a primeira prospecção ou rotina mensal.

**Casos dos prints** (os dois aconteceram só na execução local real; produção tem 0 prospecções e nada é retirado lá):
- **Milho — Albânia:** a única fonte aplicável é o OpenStreetMap (`industrial=feed` e etiquetas de produto). Em 22/10, a consulta registrada respondeu de novo com HTTP 200 e 0 elementos (base OSM 2026-10-22T03:03Z). É busca real válida, sem candidatas.
- **Etanol — África do Sul:** a regra consulta só etiquetas de produto (`product=ethanol|alcohol|…`). Respondeu com HTTP 200 e 0 elementos. Uma consulta de controle fora da regra encontrou 10 destilarias mapeadas como `craft=distillery`.
  - O vazio é real para a regra vigente, que tem cobertura fraca.
  - Uma regra nova reabre a combinação pela impressão da consulta. A regra não foi mudada nesta etapa.

**Demonstração no Edge** (execução local REAL, commit `f49af40`, banco em memória isolado, fontes reais), pelo formulário:
- Milho GMO — Albânia: 0 candidatas, retirada.
- Etanol — África do Sul: 0 candidatas, retirada.
- Soja GMO — Chile: 148 candidatas (LENAA 147, OpenStreetMap 1), "empresas encontradas".
- Milho → países: sem Albânia, que aparece em "Retiradas temporariamente" (GMO e não GMO). Etanol → países: sem África do Sul.
- Albânia → commodities: sem milho. Chile → commodities: com soja, e o país já vem escolhido.
- Sem erro de JavaScript.
- No relatório da execução, o OpenStreetMap respondeu 502 e foi retentado; essa falha aparece como tal.

**Testes:**
- `tests/disponibilidade.test.mjs` (9);
- testes de destinos ajustados à regra nova: destino sem fonte de empresas sai para a seção recolhida, com a evidência mantida;
- suíte completa 583 + 2 + 37, 0 falhas;
- `npm run test:ui` OK.

**Publicação:** plano em `PUBLICACAO-DISPONIBILIDADE-PLANO.md`, não executado. A 0049 só cria tabelas; ensaio na cópia da produção ok; reversão para `a74acf8e`, compatível.

## 2026-10-22 — Mercado comprador × empresas identificadas; mercados a investigar; Café — Martinica (na branch, não publicado)

**Café — Martinica, investigação da execução do print** (execução local real, banco isolado):
- **Fundamento da inclusão:** o MDIC registra exportações do Brasil para a Martinica de SH 090111, 090112, 090121 e 090122 em 2025-09 a 2026-08.
- **Comtrade "sem simulação configurada":** a Martinica não está no extrato da produção usado pela prévia, que tem 99 países na Comtrade. É lacuna do extrato, não resultado. O texto passou a dizer isso.
- **Consultas de empresas realmente feitas:** uma só, no OpenStreetMap.
  - A consulta exigia `admin_level=2`, e a Martinica está nos níveis 3 e 4 (`ISO3166-2=FR-972`, conferido no mapa em 22/10). A consulta buscou numa área inexistente e respondeu 0 sem erro.
  - **Motivo do resultado vazio:** defeito da consulta, não ausência de estabelecimentos.
  - Fonte pertinente não consultada: o registro oficial francês, que cobre os departamentos ultramarinos. Em 22/10, a API mostrava 15 empresas ativas com NAF 10.83Z e 8 com 46.37Z com estabelecimento no departamento 972.
- **Depois da correção** (mesma prévia real, pelo "Pesquisar agora" do item em "Mercados a investigar"):
  - 15 candidatas do registro francês, cada uma com SIREN, cidade do estabelecimento na Martinica e página pública (`annuaire-entreprises.data.gouv.fr/entreprise/<SIREN>`). Ex.: La Tivolienne (Fort-de-France), Café Antilles (Le Lamentin), Rama Global (Le Carbet), Soprocaf (Fort-de-France).
  - OpenStreetMap com a área correta: 0 torrefações mapeadas; os 2 estabelecimentos `shop=coffee` são varejo e ficam de fora.
  - O registro francês respondeu "indisponível" duas vezes (limite por IP) e respondeu na terceira.
  - A combinação passou para a seleção principal como "empresas identificadas" (candidatas, não compradoras), nos dois sentidos.

**Regras** (`src/availability.js`, `src/prospect/explore.js`, `src/prospect/rotation.js`):

| Situação | Onde fica |
| --- | --- |
| Candidatas reais, ou empresa já cadastrada relacionada ou compatível (inclusive de outra commodity) | Seleção principal ("empresas identificadas") |
| Comércio comprovado sem candidata | "Mercados a investigar", com fundamento, fontes consultadas (cobertura e qualidade), resultado e próxima tentativa |
| Consulta sem estabelecimentos | Nova tentativa em 90 dias com registro ou diretório, 30 dias só com o mapa, ou já com fonte ou regra nova |
| Falha técnica | Espera crescente, de 24 h até 30 dias |
| Execução simulada | Registrada como tal, sem efeito |

**Exploração em segundo plano** (cron):
- só com política vigente;
- uma pesquisa por vez, até 6 por dia;
- identidade de automação `system-exploration`, sem conta de acesso;
- progresso e falha registrados.

Na demonstração, a exploração iniciou sozinha 4 pesquisas, entre elas Soja × Noruega.

**Pesquisa automática:** empresas identificadas sem pesquisa própria vêm primeiro, depois os mercados nunca pesquisados, por qualidade da fonte e valor de comércio. A classificação fiscal automática acontece antes de escolher.

**Demonstração no Edge:** execução local real, commit `33c41da` mais os ajustes de texto de `b83622f`, banco em memória isolado, fontes reais. Todas as verificações OK, sem erro de JavaScript.

**Testes:**
- `tests/disponibilidade.test.mjs` (12);
- testes de destinos, de pesquisa automática e de reaproveitamento ajustados à regra nova;
- teste da ficha de identificação sem o falso positivo do token aleatório do descadastro;
- suíte completa 586 + 2 + 37, 0 falhas;
- `npm run test:ui` OK.

**Publicação:** `PUBLICACAO-DISPONIBILIDADE-PLANO.md`, revisado e não executado. Para revisão: depois de publicada, a exploração começa sozinha, até 6 pesquisas por dia, com consultas externas gratuitas e cadastro em descoberta dentro da política.

## 2026-10-22 — Seleção: todos os destinos compradores; exploração com chave persistente desligada (na branch)

**Problema:** na prévia, Soja mostrava só a Noruega, porque a caixa principal exigia empresa identificada e só a Noruega tinha candidatas da exploração.

**Regra definitiva** (`src/availability.js`):
- a caixa principal ("Selecione um país comprador") mostra todo destino com evidência de comércio da commodity com o Brasil na base existente;
- empresas identificadas só ordenam (primeiro) e informam o progresso;
- pesquisa vazia, falha ou ainda não feita nunca retira o destino;
- "Mercados a investigar" continua registrando fontes, resultado e limitações, sem esconder destino;
- a mesma regra vale no sentido país → commodities, nos dois radares (formulário compartilhado) e na criação da pesquisa.

**Comparação com a base** (`tests/base-mercados.test.mjs`, extrato da produção, conta independente do código): caixa = destinos comprovados em todas as 22 commodities.
- Soja: 68 = 68 (SH 120190).
- Milho 117, café 154, açúcar 164, etanol 91, álcool industrial 91, trigo 38, sorgo 7, farelo de soja 79, farelo de canola 6, farelo de algodão 23, óleo de soja 104, óleo de canola 36, óleo de algodão 24, óleo de palma 41, DDGS 18, CGF 15, CGM 15, farelo de milho 46.
- Lecitina, UCO e CSO: 0 destinos no extrato.
- Exclusões pela regra vigente (declaração da Comtrade anterior ao ano mínimo, sem MDIC): café WLF, TJK, YEM; açúcar KIR, ERI, TJK, TKM.
- Guiana Francesa ficava fora por falta de alpha-2 no seed de países (não é restrição). A 0049 grava o alpha-2 dos territórios atuais sem código (GP, GF, RE, VI); códigos históricos continuam sem.

**Demonstração no Edge** (execução local real, banco isolado):
- Soja com 68 países no campo, nenhum com empresa identificada;
- Alemanha (Soja GMO e não GMO ainda não pesquisadas) selecionável e também acompanhada em "Mercados a investigar";
- Alemanha → commodities com Soja;
- exploração desligada no servidor e na tela, sem pesquisa de exploração;
- sem erro de JavaScript.

**Exploração em segundo plano:** chave persistente `automation_switches` (0049) gravada desligada. Sem linha ou com `enabled=0` não lê nem grava nada. Nenhuma rota, tela, reinício ou preparação da política grava nela. A política, as pesquisas por pessoa e a pesquisa automática dos botões continuam.

**Testes:** `tests/disponibilidade.test.mjs` (14); suíte completa 588 + 2 + 37, 0 falhas; teste de interface OK.

## 2026-10-22 — Publicação da disponibilidade (0049), com a exploração em segundo plano desligada

Autorizada por instrução escrita de 22/10, com a correção da seleção antes (commit `7f7a612`).

**Antes:**
- produção estava no Worker `a74acf8e`, migrações até a 0048;
- única migração pendente: 0049.

**Backup** em `C:\Users\Roger\eag-compass-backups\d1-remoto-antes-0049-20261022\eag_compass.sql`:
- SHA-256 `138652798e0a52e2da381eb4ab5b5aeca76ef41ec4891e436bef3711b78f4de2`;
- marcador do Time Travel `0000084f-00000104-0000510c-19129be6978fc13432f0efc538a03ed0`.

**Ensaio na cópia do backup:**
- só três tabelas novas e o alpha-2 de GP, GF, RE e VI;
- chave `market_exploration=0`;
- `integrity_check` ok e 0 pendências de chave estrangeira.

**Migração 0049 aplicada** (`npm run db:migrate:remote`). A chave da exploração estava gravada desligada antes do deploy.

**Publicação:**
1. Versão `a9ee20eb` (código `7f7a612`).
2. Na conferência, a lista de destinos foi cancelada aos 20,6 s (log do Worker). Com 558 resumos pendentes, cada consulta refazia até 30 resumos do R2, cerca de 1,3 s cada.
3. Correção `719b444`: orçamento de tempo de 4 s comum à consulta e 6 s para "Tentar de novo"; o restante fica com a retomada do cron. Teste novo com R2 lento; suíte completa 589 + 2 + 37, 0 falhas.
4. Publicada como versão `12e3c465`.

**Conferência depois da publicação:**
- **Exploração:** `automation_switches.enabled=0`. Nenhuma linha `market_exploration` em `maintenance_leases` e nenhum `prospect_jobs` com `created_by='system-exploration'`. Nenhuma pesquisa criada depois da publicação.
- **Na tela:** "Exploração em segundo plano: desligada". A data mostrada é a do registro gravado na migração (`2026-10-22T00:00Z`, que aparece como 21/10 20:00 no horário de Brasília).
- **Radar Internacional → Soja:** campo "Selecione um país comprador" com 63 países, enquanto os resumos ainda estão em preparação; "Mercados a investigar (126)" acessível.
- **Tempo da lista:** 16,0 s e 12,9 s; dentro do limite de 20 s da tela, mas perto dele.
- **Resumos:** a retomada avançou 558 → 538 → … → 341, 20 por ciclo, sem erro.
- **Estado comercial:** igual.
  - 37 empresas, 13 fichas, 29 versões, 7 aprovações, 28 envios, 3 supressões, T11 0;
  - canais planejados; campanhas: 3 em rascunho e 1 encerrada;
  - conteúdo sensível com o mesmo hash;
  - só as tabelas novas diferem.
- **Ponte:** lendo; última leitura bem-sucedida às 16:06:25Z.

**Gravações feitas pelas conferências** (registradas como tal):
- a abertura de Prospecção e do Radar Internacional leu a política vigente e refez resumos dos dados guardados;
- pediu a atualização de listas vencidas de destinos comprovados, no fluxo existente (R12.15, até 3 por consulta): 7 versões manuais (DEU, DZA, BEL, CMR, CHN, CYP, KOR);
- nenhuma pesquisa iniciada; nenhum lote local importado.

**Reversão:**
- código: `npx wrangler rollback a74acf8e-79ef-4e01-94b9-3f5ca3d21e60`, compatível (o código anterior ignora as tabelas da 0049; o alpha-2 novo só acrescenta destinos comprovados);
- banco: nada a desfazer; restauração nunca automática.

## 2026-10-22 — Revisão do Codex aplicada e conciliada; maturidade da oportunidade; decisores por idioma e produto (branch `revisao-compass-20261022`, não publicado)

**Patch da revisão** (`Compass-Revisao-Inicial-20261022.zip`, base `843d321`):
- SHA-256 de `alteracoes.patch` igual ao manifesto;
- `git apply --check` limpo; nenhum commit posterior à base para conciliar;
- revisão do código antes de aplicar: toda verificação pela API exige a demanda, então a regra "autoridade vigente por produto" não esconde confirmações já registradas pela tela; nenhum identificador sanitizado entrou no código;
- os 7 testes novos falham no código anterior e passam com o patch;
- commit `25eb184`.

**Melhorias deste lote:**
- `c059edd`: maturidade da oportunidade (procedimento de qualificação e checklists interno/externo). Fases 1, 2, 2 avançada e 3 no internacional; pré-qualificação e preço indicativo no Brasil. Perguntas só sobre o que falta, no idioma da política; documentos só na fase em que o procedimento os admite; lembrete do CRM da EAG sem bloqueio. Só leitura: nada é aprovado, gravado ou enviado.
- `fba0436`: pesquisa assistida com termos de compras nos idiomas dos principais mercados e cargo de comprador por commodity. O aceite preserva o perfil do LinkedIn registrado manualmente, e a lista de pessoas mostra produto, poder de compra por produto e a data do vínculo segundo a fonte.
- `revisao-2026-10-22/FERRAMENTAS-PAGAS.md`: avaliação com preços consultados em 22/10. Nada contratado.

**Testes:** suíte completa 610 + 2 + 37, 0 falhas (era 589 + 2 + 37 antes do lote).

**Edge** (prévia de DEMONSTRAÇÃO, commit `fba0436`, banco em memória, sem rede; empresa e pessoa fictícias criadas pela API da prévia): 14 de 14 verificações OK, sem erro de JavaScript.
- fase 2 com perguntas em espanhol, sem repetir o Incoterm já informado;
- LOI/KYC listados só para fase posterior;
- link do LinkedIn assistido com cargos em espanhol;
- aceite pela tela com escolha do produto: "poder de compra a confirmar" e perfil preservado;
- largura de celular conferida.

**Dados reais:** nenhuma consulta a produção, fontes externas, LinkedIn ou e-mail nesta etapa; não houve amostra real de fontes. Os anexos (procedimento, checklists, prompts e rodadas de junho/julho) foram lidos como método; nenhuma empresa ou contato deles foi importado nem tratado como atual.

**Limitações:**
- após aceitar uma pessoa, o resumo da empresa e a seção "Contatos" só se atualizam ao reabrir a empresa (comportamento anterior);
- busca web automática depende de decisão de fornecedor e gasto (FERRAMENTAS-PAGAS.md);
- o "volume extraordinário" do procedimento só é detectado pela unidade fora de tonelada e pelo comprador efetivo, porque não existe limite de volume decidido.

## 2026-10-22 — Amostra pequena da Brave Search API (decisão de Rogério)

- Chave criada por Rogério e gravada em `.dev.vars.local`; conferida só a presença e o formato, sem exibir o valor.
- 28 consultas, cerca de US$ 0,14, dentro do crédito mensal. Resultados brutos fora do Git, em `%LOCALAPPDATA%\eag-compass-amostra-brave\`.
- Números e avaliação em `revisao-2026-10-22/AMOSTRA-BRAVE.md`:
  - descoberta no idioma do país: cerca de metade dos domínios corporativos são compradores plausíveis;
  - consultas em inglês ignoram o país;
  - `pt` recusado (422), corrigido para `pt-br`;
  - pessoas pela pesquisa por domínio: falso positivo; pelo nome exato da empresa, 3 + 2 perfis pertinentes em médias/grandes e nenhum na pequena.
- Correções no adaptador e no roteiro, com regressões em `tests/brave-adapter.test.mjs`.
- Nada cadastrado no Compass; nenhum contato; produção intocada.

## 2026-10-23 — Motor gratuito × amostra da Brave nos mesmos cinco pares

- Execução local com fontes reais e sem consulta paga nova:
  - Kaffeeverband;
  - OpenStreetMap, com uma falha 504 em Goiás refeita;
  - SIPEAGRO aberto do MAPA para Goiás.
- 157 sites abertos nos dois métodos, avaliados pelas mesmas regras fixas. Revisei os trechos de todas as candidatas da Brave e das candidatas do gratuito com sinal de compra, importação ou Brasil.
- Resultados agregados e limitações em `revisao-2026-10-22/COMPARACAO-GRATUITO-BRAVE.md`. A lista nominal e os brutos ficam fora do Git, em `%LOCALAPPDATA%\eag-compass-comparacao\`.
- Candidatas compatíveis: 360 no gratuito e 21 na Brave, sendo 17 exclusivas da Brave (Itália 4, Chile 4, Alemanha 6, Espanha 3, Goiás 0).
- Compra declarada: 25 no gratuito e 8 na Brave. Importação do Brasil comprovada: 0 nos dois.
- Perfis de pessoas: 6 títulos citam a empresa; 5 são da empresa certa; 1 vínculo e cargo confirmado pelo Impressum; nenhum cargo de compras confirmado por fonte independente.
- Nenhuma mudança de código; nada cadastrado; nenhum contato; produção intocada.

## 2026-10-23 — Integração local da Brave como fonte complementar

- Detalhe em `revisao-2026-10-22/INTEGRACAO-BRAVE.md`.
- Código:
  - `src/web-discovery.js`: lacuna, orçamento, executor único, descoberta, registro e perfis;
  - rotas no Worker;
  - interface em três lugares: busca do Radar Internacional, rodadas e "Contatos e pessoas";
  - checagem da página original em `rounds.addCandidates` (pesquisa assistida) e `people.addPerson`;
  - falha do Kaffeeverband agora registrada como falha;
  - lista de países da Brave no adaptador;
  - roteiro da amostra só como ensaio;
  - comparação reproduzível em `scripts/comparar-gratuito-brave.mjs`.
- Testes simulados: `tests/web-discovery.test.mjs` (9) e `tests/comparacao.test.mjs` (2).
- Edge, na prévia de demonstração: 13 de 14 verificações OK e nenhuma exceção de JavaScript. A 14ª acusou só mensagens esperadas ou anteriores: aviso de CSP do estilo inline da barra de etapas da Visão geral, 404 do favicon e o 422 da tentativa de registro recusada de propósito.
- Verificação real pelo executor único: 2 consultas. Consumo de 28 para 30 de 900. Nada gravado da resposta.
- Comparação refeita pelo roteiro, com as fontes gratuitas reais e sem consulta nova à Brave.
- Persistência de resultados bloqueada: a Brave condiciona o armazenamento a plano com direito de armazenamento, ainda não confirmado na conta.
- Nenhuma publicação, mudança de produção, exploração contínua ou mensagem.

## 2026-10-23 — Revisão final da integração local da Brave

- Detalhe em `revisao-2026-10-22/INTEGRACAO-BRAVE.md`.
- **Lacuna por segmento** comercial (`src/commodity-vocab.js`), com pertinência das candidatas, fontes e validação pendentes e consulta repetida. Teste: 12 torrefações gratuitas e importadores de café verde ainda descobertos.
- **Identidade determinística:**
  - mesmo identificador oficial no país = mesma empresa;
  - HR só com a mesma razão social;
  - domínio igual sem corroboração, de outro país ou de várias empresas vai para revisão;
  - cadastro existente nunca é alterado.
- **Dados gravados:**
  - da Brave, só o domínio;
  - o Compass lê o site (página inicial e páginas internas) e grava razão social, identificador, atividade e declarações próprias, com página e data;
  - condições pendentes e evidências pendentes;
  - sugestão de pessoa sem pré-preenchimento.
- **Automação:**
  - validação do diretório e conferência dos sites automáticas;
  - registro em lote das candidatas sem pendência;
  - revisão humana só nas ambiguidades, com motivo obrigatório.
- **Interface:**
  - CSP corrigida pelo CSSOM, mantendo `style-src 'self'`;
  - favicon SVG;
  - a busca recarrega depois de falha de fonte.
- **Testes simulados:** `tests/web-discovery.test.mjs` (7) e `tests/comparacao.test.mjs` (2). Suíte: 624 + 2 + 37, 0 falhas.
- **Edge**, na prévia de demonstração com dados fictícios: 33 de 33.
  - Coberto: Radar Internacional (lista mensal, Alemanha × café, fontes, lacuna, conferência, conciliação e registro), rodada e perfis.
  - Só ocorreram os dois bloqueios provocados (503 do diretório e 422 da decisão sem motivo).
  - Nenhum outro erro HTTP, de script ou de CSP.
- Nenhuma consulta paga nova; nenhuma publicação, mudança de produção, exploração contínua ou contato.

## 2026-10-23 — Fechamento da integração local da Brave

- Estado único em `revisao-2026-10-22/INTEGRACAO-BRAVE.md`, seção "Estado de fechamento".
- **País da entidade:** confirmado só por identificador oficial do país ou pelo endereço da própria entidade (trecho que vai da razão social até o fim da frase). Domínio e menções são indício; sem confirmação, a candidata vai para revisão. Teste com página que cita vários países, sede em outro país e IVA estrangeiro em domínio `.de`.
- **Registro de comércio alemão:** identidade por tipo + tribunal + número. Mesmo número em outro tribunal é outra empresa; sem tribunal, o número não compara nem funde; razão social diferente vai para revisão; cadastros existentes ficam intactos.
- **Contagem rastreada:** 615 → 626 (`d79a9c7`/`85a0cf2`) → 624 (`146c2de`, testes reorganizados e duas coberturas perdidas: erro 402 e custo da consulta) → 627 (coberturas restauradas e duas regressões novas).
- **Correção do registro anterior:** o domínio obtido pela Brave **é gravado** como site da empresa quando a candidata é registrada. A entrada anterior dizia que nenhum dado vindo da Brave era persistido, e isso não era exato. A pendência de armazenamento inclui o domínio.
- **Testes:** suíte 627 + 2 + 37, com a ponte e suas dependências, 0 falhas. Edge 33/33 na prévia de demonstração.
- Nenhuma consulta paga nova, publicação ou contato.


## 2026-10-23 — Revisão independente do pacote sanitizado 8d6b889 (Codex, local)

- Original conferido: SHA-256 `703405bc8fb46ab4926e088a906632841ab1974435face0c64807a4a04d60f27`; inventário de 1.339 arquivos íntegro.
- Falhas reproduzidas: cadastro web sem executor/armazenamento; acesso a endereço local pela conferência de sites; IVA prevalecendo sobre endereço de outro país; conflito de registros dependendo da ordem; frase comercial confundida com endereço.
- Correções locais: permissões de registro e interface coerentes; transporte HTTPS com DNS público fixado e redirecionamento restrito; conciliação de país; diário exclusivo, atômico e persistente do total mensal, sem reinício silencioso.
- Suíte original: 627 + 2 Worker + 37 ponte. Suíte corrigida: 641 + 2 + 37, zero falhas. Os 14 testes novos são determinísticos; 8 falhas foram reproduzidas antes das correções.
- Chromium local 153: `ui-smoke`, `ui-rodadas`, `ui-listas` e `ui-web-permissions` passaram. Migrações 0001–0049 aplicadas apenas em banco local vazio; nenhuma nova.
- Armazenamento real não confirmado, portanto bloqueado por padrão. Fixtures habilitam apenas uma condição fictícia. Nenhuma chave real, consulta paga, publicação, contato ou alteração de produção.
- Limitação funcional encontrada por leitura e ainda aberta: a contagem de cobertura em `roundSegments` usa apenas `hints.segment`, sem verificar site/validação/descartes.
- Escopo, reprodução, limites e instruções em `revisao-2026-10-22/REVISAO-INDEPENDENTE-8d6b889.md`. Esta entrada descreve o patch na cópia de revisão, não afirma aplicação no repositório original.

## 2026-10-23 — Integração da revisão independente no repositório original

- **Pacote recebido:** `Compass-Revisao-8d6b889-20261023.zip`, com as 31 somas de `SHA256SUMS.txt` conferidas.
  - O patch foi lido por inteiro antes de aplicar. Não traz chamadas de rede novas, dependências nem processos externos.
  - A confirmação de armazenamento existe só no modo de demonstração da prévia e é fictícia.
- **Aplicação:** ramo `revisao-independente-8d6b889`, criado a partir de `8d6b889` (sem commits posteriores). `git apply --check` e `git apply` passaram sem conflito.
  - Os 14 arquivos de código e testes ficaram idênticos aos de referência do pacote; a única diferença é o fim de linha (CRLF no Windows).
  - Em `EVIDENCIAS.md` e `sequence.json` as diferenças são só as da sanitização: os trechos alterados pelo patch entraram sobre o conteúdo real, sem marcadores.
- **Testes executados aqui:**
  - `npm ci` na raiz e em `bridge/`;
  - `npm run check`: 641 + 2 + 37, 0 falhas;
  - roteiros de navegador no Edge local: `ui-rodadas`, `ui-listas` e `ui-web-permissions` passaram.
  - **Falha intermitente:** a primeira execução do `ui-smoke` falhou na captura de tela (`Page.captureScreenshot`), antes de qualquer verificação. O mesmo roteiro passou na base `8d6b889` e em duas novas tentativas na versão conciliada.
- **Diferenças em relação ao patch:** nenhuma no código. Só este registro e a próxima ação em `sequence.json`.
- **Pendências mantidas:**
  - cobertura das Rodadas: `roundSegments` ainda conta só `hints.segment`;
  - direito de armazenamento da Brave não confirmado, então o cadastro web segue bloqueado por padrão no modo real;
  - orçamento entre máquinas;
  - limites por contexto, que não persistem entre reinícios da prévia.
- Nenhuma consulta paga, publicação, contato ou alteração de produção.

## 2026-10-24 — Cobertura das Rodadas e limites persistentes por contexto

- **Cobertura das Rodadas** (`src/rodada/coverage.js`): estabelecimentos consolidados e decisões vigentes substituem a contagem por `hints.segment`.
  - Para contar, o estabelecimento precisa de site próprio válido, atividade com evidência de origem e validação cadastral concluída. Descarte, fora da área, trader ou revenda e conflito ficam de fora.
  - Cada empresa conta uma vez, e unidades da mesma raiz somam uma empresa.
  - Candidatas não consolidadas pedem a execução da rodada.
  - Compra comprovada e contato ficam à parte.
- **Limites persistentes:** chaves estáveis por conteúdo (busca, rodada, segmento, empresa). O diário da prévia real é a fonte autoritativa, com reserva atômica antes da chamada, chamada sem reserva recusada e falha sem devolução. O formato existente continua na raiz e os contextos ficam em `_contextos`. Teto de 900 e limites por contexto sem mudança.
- **Testes simulados** (diários temporários; o arquivo real de consumo não foi lido nem alterado):
  - `tests/rodada-cobertura.test.mjs`: 5;
  - `tests/brave-limites-contexto.test.mjs`: 6;
  - suíte completa: 652 + 2 + 37, 0 falhas;
  - Edge: `ui-smoke`, `ui-rodadas`, `ui-listas`, `ui-web-permissions` e o novo `ui-rodada-cobertura`.
- **Correções durante a verificação:**
  - página do mapa contava como site da empresa;
  - o motivo da lacuna omitia as pertinentes vindas de outras entradas;
  - diário corrompido gerava erro 500 na leitura do estado (agora é bloqueio 503 explícito);
  - teste com data fixa dependia do relógio real (o registro agora usa o relógio injetado).
- **`ui-smoke`:** a falha única de 23/10, na captura de tela, não se reproduziu em 8 execuções; causa não identificada.
- Nenhuma consulta paga, publicação, contato ou alteração de produção.

## 2026-10-24 — Revisão: papel por segmento e identidade do limite por empresa

- **Divergências confirmadas na leitura do código, e corrigidas:**
  - nas Rodadas, trader e revenda ficavam fora de todos os segmentos;
  - no Radar Internacional, a mesma empresa por duas fontes contava duas vezes no segmento;
  - a chave do limite por empresa usava a razão social normalizada, o que fundia empresas de nomes parecidos.
- **O que já estava correto:** o limite por empresa não dependia de produto nem de segmento, e a reserva continua atômica e anterior à chamada.
- **Correção:**
  - papel exigido por segmento (`segment.role`): cada vínculo com fundamento próprio, e cada empresa uma vez em cada segmento;
  - no Radar Internacional, identidade única por segmento (cadastro, registro ou site), só para contar;
  - chave da empresa por país + tipo + número (CNPJ só com dígitos) ou pela razão social exata.
- **Testes:** `tests/cobertura-papel-e-empresa.test.mjs` (3); suíte 655 + 2 + 37, 0 falhas; `ui-rodada-cobertura` no Edge.
- Nenhuma consulta paga, publicação ou alteração de produção.

## 2026-10-24 — Revisão: empresa que recebe registro e precedência de identidade na cobertura

- **Falhas reproduzidas pelas rotas públicas no código anterior (2f392be):**
  - empresa sem registro usava 2 de 3 consultas, recebia o registro oficial e ganhava cota nova (200 onde deveria ser 429 `web_search_scope_limit`);
  - no Radar Internacional, a mesma empresa por uma fonte com registro e outra só com site contava duas vezes no segmento, e linhas só com site compartilhado não ficavam marcadas como ambíguas.
- **Correção:**
  - consumo da empresa = registro + identificações antigas vinculadas pelo próprio cadastro; reserva só no registro; vínculo `_vinculos` gravado atomicamente no diário e persistente após reinício; no D1, soma e incremento num lote atômico;
  - identificação já vinculada a outro registro: 409 `web_identity_conflict`, nada reservado;
  - cobertura: identidade forte (cadastro, registro) precede o site; site compartilhado sem identidade conta no máximo uma vez e o restante fica `ambiguous`, com aviso na linha do segmento; nada é fundido.
- **Testes:** `tests/identidade-consumo-e-cobertura.test.mjs` (3, diário em arquivo temporário; falham no código anterior); suíte 658 + 2 + 37, 0 falhas; `ui-smoke` no Edge.
- O diário real não foi lido nem alterado. Nenhuma consulta paga, publicação, contato ou alteração de produção.

## 2026-10-24 — Verificação final: sequência do limite e aviso de ambiguidade na tela do Radar

- **Sequência do limite (limite 3 por empresa)**, pela rota pública, com diário temporário:
  - 1ª e 2ª sem registro: 200;
  - registro oficial acrescentado; 3ª: 200 (saldo restante);
  - 4ª: 429 `web_search_scope_limit`, sem chamada ao provedor e com o diário inalterado;
  - reinício (banco novo, mesmo diário): a empresa recriada com registro, ou só com a razão social, segue em 429.
  - No código de 2f392be, a 4ª passava (200). A descrição de 3f8aca9 ("a próxima consulta") estava imprecisa; o teste já verificava a sequência correta.
  - Reservas distintas: cada chamada incrementa uma única chave (diário: 2 na razão social, 1 no registro, total +3).
- **Tela do Radar Internacional:** `tests/ui-radar-identidade.mjs` (novo, Edge). Lê a linha renderizada do segmento:
  - "lacuna — só 2 candidata(s) pertinente(s) com site neste segmento (mínimo 5)" para duas empresas de registros distintos no site do grupo, uma repetida por outra fonte;
  - aviso das 5 linhas só com o site: identidade ambígua e próximo passo (conferir o registro oficial; podem ser compradoras diferentes);
  - 1440 e 390 px sem rolagem horizontal nem erros de JavaScript.
- **Alterações:**
  - texto do aviso com o próximo passo explícito (`src/web-discovery.js`);
  - teste de unidade da cobertura agora registra as duas fontes gratuitas como executadas e exige lacuna (antes passava com o segmento bloqueado por fonte pendente);
  - nova regressão da sequência com diário e reinício.
- **Execução:** `tests/identidade-consumo-e-cobertura.test.mjs` 4/4 (os 4 falham no código de 2f392be); suíte completa com a ponte 659 + 2 + 37, 0 falhas; `ui-radar-identidade` no Edge.
- **Estado:** etapa técnica concluída no escopo testado. A eficácia comercial depende de avaliação real posterior.
- O diário real não foi lido nem alterado. Nenhuma consulta paga, publicação, contato ou alteração de produção.

## 2026-10-24 — Avaliação real, pequena e gratuita, da descoberta e da qualificação pública

- **Execução:** commit 8cc3985, modo real da prévia em worktree isolado, sem chave da Brave (diário real não aberto), banco em memória, exploração contínua desligada. Prospecção automática nos 5 pares; lista mensal montada pela rotina a partir do extrato público; SIPEAGRO importado na rodada de Goiás (etapa assistida).
- **Fluxo:** no exterior, 172 candidatas: 114 aceitas em descoberta (114 empresas únicas), 55 exceções e 3 descartadas automaticamente. Em Goiás, 285 estabelecimentos consolidados (277 do SIPEAGRO e 8 do mapa), todos em exceção por CNPJ mascarado. *(Corrigido em 24/10: a versão anterior somava as 172 candidatas aos 285 estabelecimentos como "457 candidatas ou unidades", categorias diferentes; ver AVALIACAO-REAL-20261024.md §8.)* Porte desconhecido em 100%; nenhum trader separado; triagem de sanções pendente em todas (ambiente sem listas importadas).
- **Amostra:** 9 empresas, critério fixado antes da conferência; Chile com 1, sem preenchimento forçado.
  - 7 pertinentes;
  - 2 com compra declarada;
  - 0 com importação do Brasil comprovada;
  - 0 responsáveis por compras identificados;
  - 2 vínculos de representante legal confirmados pelo Impressum;
  - 4 com canal geral publicado;
  - 1 falso positivo do mapa (Espanha);
  - 1 domínio inexistente (Chile);
  - 1 unidade de Goiás conciliada por CNPJ assistido e consulta automática à Receita.
- **Próxima prioridade:** conciliação do CNPJ completo das unidades do SIPEAGRO por fonte pública aberta.
- **Relatório:** `docs/implementation/revisao-2026-10-22/AVALIACAO-REAL-20261024.md`. Nominal e bruto em `%LOCALAPPDATA%\eag-compass-avaliacao-20261024\`, fora do Git.
- Nenhuma consulta paga, contato, envio, publicação ou alteração de produção; T11, sanções, supressões e aprovações preservadas.

## 2026-10-24 — Conciliação automática do CNPJ das unidades do SIPEAGRO pela lista oficial do MAPA

- **Fonte reaproveitada:**
  - a mesma da Rodada 1 de milho: lista oficial do MAPA em PDF, de 21/07/2026, baixada em 06/10/2026 (sha256 `fb21e78d…aee526`), com 5.681 registros com CNPJ válido;
  - em 24/10/2026 a página do MAPA pediu autenticação, e não houve confirmação de versão mais nova.
- **Implementação:** commits `9b98432` e `01ba7b0`.
  - lista versionada (migração 0050) e rota de carga de Administrador;
  - `scripts/carregar-lista-mapa.mjs`;
  - regra em `src/rodada/official-ids.js`, aplicada na execução da rodada.
- **Testes simulados:** `tests/conciliacao-lista-oficial.test.mjs`, com 3 testes:
  - correspondência única;
  - vários CNPJs;
  - máscara divergente;
  - razão social divergente, também quando é a Receita que diverge;
  - situação não ativa;
  - matriz e filial;
  - município divergente;
  - registro fora da lista;
  - sem lista carregada;
  - carga repetida;
  - reexecução sem consulta nem alteração.
  - A regressão da origem da conciliação falha sem a correção de `01ba7b0`.
- **Suíte:** 661 + 2 + 37 em `9b98432`; final 662 + 2 + 37, 0 falhas.
- **Real, isolado, sem chave da Brave:** commit `01ba7b0`; 10 unidades da avaliação, com critério fixado antes.
  - 4 conciliadas automaticamente e 4 com cadastro ativo na Receita;
  - 6 em exceção com motivo: 2 fora da lista, 2 com máscara divergente, 2 com razão social divergente;
  - nenhuma intervenção manual;
  - 4 consultas à Receita feitas, 1 adiada pelo limite de 3 por minuto, reaproveitadas nas reexecuções;
  - 2ª e 4ª execuções sem consulta nova e sem alteração.
  - Antes da correção, a mesma amostra também foi executada em `9b98432`, com mais 4 consultas.
- **Universo:** pela regra e sem consulta, 214 das 277 unidades (77%) têm CNPJ consistente na lista.
- **Contagem corrigida no relatório da avaliação:** separadas as 172 candidatas do exterior e os 285 estabelecimentos de Goiás.
- Nenhuma consulta paga, Brave, diário real, publicação, produção, exploração contínua ou contato. T11, sanções, supressões e aprovações preservadas.

## 2026-10-27 — Papel comercial (importador, trader, distribuidor) no fluxo automático

- **Causa:**
  - a prospecção automática aceitava os membros do diretório alemão sem ler o perfil, então todos ficavam "processor";
  - a validação não corrigia candidatas já aceitas;
  - o classificador do diretório tinha um papel só;
  - o papel estava no site da própria empresa, que o fluxo não lia;
  - o grupo de atacado dos registros oficiais nunca era pedido.
- **Correção:**
  - taxonomia única (`src/commercial-roles.js`), com papéis múltiplos, fundamento por papel, atividade declarada, indício ou conflito, e filtro por commodity;
  - leitura por frase (`src/role-signals.js`);
  - migração 0051;
  - nova rota `discovery/roles`;
  - o motor lê perfil e site antes do aceite;
  - lacuna por segmento conta por papel;
  - Rodadas e reaproveitamento pela mesma regra;
  - etiquetas, fundamento e filtro na tela.
  - Prioridade, ICP, ficha, T11, sanções, supressões e aprovações sem mudança.
- **Testes simulados:**
  - `tests/papel-comercial.test.mjs`, 4 testes;
  - asserções novas em `tests/prospeccao.test.mjs`;
  - suíte completa com a ponte 666 + 2 + 37, 0 falhas;
  - `ui-papel-comercial`, `ui-radar-identidade` e `ui-smoke` no Edge, em 1440 e 390 px.
- **Real (6 empresas de Café–Alemanha, critério fixado antes):**
  - 2 leituras de 6 perfis e 15 páginas, a 3ª só com o texto guardado; nenhuma busca web;
  - os 6 perfis do diretório vieram vazios;
  - dos 4 que a comparação de 23/10 chamou de trader: 2 com papel de comércio declarado no site (1 importador + trader, 1 trader) e 2 desconhecidos (site sem frase de papel; redirecionamento recusado);
  - as 2 torrefações continuam consumidoras.
  - Detalhe anônimo em `revisao-2026-10-22/PAPEL-COMERCIAL-20261027.md`; nomes só na pasta local.
- **Contagens de Goiás:**
  - 285 = 277 unidades com origem na importação do SIPEAGRO (base da conciliação) + 8 estabelecimentos só do mapa (9 objetos);
  - linhas brutas do SIPEAGRO: 600, não 420. Divergência comprovada pelo log preservado e corrigida no relatório de 24/10.
- Nenhuma consulta paga, Brave, diário real, publicação, produção, exploração contínua ou contato.

## 2026-10-27 — Canais corporativos publicados fora da Alemanha (regra única, dois mercados)

- **Implementação:**
  - regra única de extração (`src/channel-extraction.js`) sobre o leitor seguro do site, com robots.txt;
  - gravação por empresa com tipo, finalidade, fonte e data (`src/company-channels.js`, migração 0052);
  - leitura automática na etapa de evidências do motor, nos dois mercados e nas empresas reaproveitadas;
  - tela com situação e fonte;
  - textos de interface em português ("aviso legal", cargos traduzidos na exibição).
  - Canais registrados preservados, com divergência visível. Site do grupo não atribuído.
  - Nada enviado, validado ou preenchido.
- **Testes simulados:**
  - `tests/canais-publicados.test.mjs` (5);
  - asserções novas em `tests/prospeccao.test.mjs` e `tests/people.test.mjs`;
  - suíte completa com a ponte 671 + 2 + 37, 0 falhas;
  - `ui-canais`, `ui-papel-comercial` e `ui-smoke` no Edge, em 1440 e 390 px.
- **Real, critério fixado antes** (Itália 2, Espanha 2, Chile 0 sem site oficial utilizável, Alemanha 1 de regressão):
  - 21 requisições só às empresas da amostra;
  - antes, nenhum canal nos 4 de fora da Alemanha; depois, canal em 3 (página de contato; e-mail e página; e-mail, telefone, formulário e página) e 1 com consulta incompleta (HTTP 403);
  - nenhum canal de compras publicado;
  - Alemanha sem perda em relação ao aviso legal.
  - Três defeitos achados na 1ª leitura foram corrigidos com teste. Detalhe anônimo em `revisao-2026-10-22/CANAIS-PUBLICADOS-20261027.md`.
- Nenhuma consulta paga, Brave, diário real, publicação, produção, exploração contínua ou contato.

## 2026-10-27 — Responsáveis por compras (evidência por pessoa e por dimensão)

- **Automático:**
  - site oficial em qualquer país (pessoa só com cargo publicado ao lado), mais o aviso legal (DE/AT/CH/LI) e o quadro societário (BR), em lotes no fluxo e com prazo;
  - evidência separada por identidade, vínculo, cargo e função, commodity e contato, com fonte, data e estado (migração 0053);
  - cargos e resumos em português;
  - homônimo não fundido;
  - fundamento de uma commodity não copiado para outra.
  - LinkedIn e busca web só como pesquisa assistida, separada na tela e no registro.
- **Testes simulados:**
  - `tests/responsaveis-compras.test.mjs` (3);
  - asserções em `tests/prospeccao.test.mjs` e `tests/people.test.mjs`;
  - suíte completa com a ponte 674 + 2 + 37, 0 falhas;
  - `ui-responsaveis`, `ui-canais`, `ui-papel-comercial` e `ui-smoke` no Edge, em 1440 e 390 px.
- **Real (5 empresas, critério fixado antes; 9 requisições só às empresas da amostra):**
  - pessoa identificada em 2, vínculo sustentado em 2, função de compras pelo cargo em 1, commodity declarada em 1, contato pessoal publicado em 0;
  - Itália e Espanha sem pessoa com cargo no site;
  - a pequena alemã só com o representante legal;
  - 4 empresas dependem de pesquisa assistida.
  - Três ajustes da regra vieram da 1ª leitura. Detalhe anônimo em `revisao-2026-10-22/RESPONSAVEIS-COMPRAS-20261027.md`.
- Nenhuma consulta paga, Brave, LinkedIn automatizado, diário real, publicação, produção, exploração contínua ou contato.

## 2026-10-27 — Revisão dos responsáveis por compras (trader, e-mail, limite, pesquisa assistida)

- **Corrigido:**
  - o cargo de trader passou a contar como atuação comercial pertinente, com a responsabilidade por compras não confirmada. A compra só fica sustentada com cargo de compras ou responsabilidade dita na fonte;
  - o e-mail passou a valer pela associação explícita na entrada da pessoa, e não pelo nome no endereço. Caixa de setor continua canal do setor;
  - a prioridade agora é aplicada antes do corte, entre todas as fontes;
  - os textos distinguem o que é automático, o que é pesquisa assistida e o que está indisponível (sem afirmar que todo perfil do LinkedIn exige login).
- **Totais corrigidos da amostra de 27/10** (mesmas páginas guardadas, sem consulta nova; 8 pessoas avaliadas):
  - compra sustentada: 0;
  - indício de compra: 1;
  - só atuação comercial pertinente: 2;
  - contato publicado da pessoa: 0;
  - na trader: 7 extraídas e avaliadas, 3 gravadas e exibidas, 4 não gravadas pelo limite.
  - O relatório anterior contava 1 função de compras comprovada; o erro foi corrigido.
- **Achado:** o aviso legal da trader declara oposição ao uso comercial dos dados das pessoas do site. O reconhecimento automático fica como próxima melhoria; nenhum contato foi criado.
- **Testes:**
  - `tests/responsaveis-compras.test.mjs` (6);
  - `ui-responsaveis` no Edge;
  - suíte completa com a ponte 677 + 2 + 37, 0 falhas.
- Nenhuma publicação, produção, consulta paga, Brave, exploração contínua ou contato.

## 2026-10-27 — Oposição declarada ao contato ou ao uso comercial dos dados

- **Implementado:**
  - reconhecimento por frase em 7 idiomas (`src/contact-objection.js`), com exclusões (direito do visitante, newsletter, direitos autorais, prática da empresa);
  - registro com alcance, condições, trecho original cifrado, resumo traduzido, interpretação, URL e datas (migração 0054, `src/objections.js`);
  - aplicação no servidor: `restrictionsFor` (envio como bloqueio definitivo, sem chamar o provedor; tarefas), ficha (inclusive a de identificação pelo canal geral), cadastro de pessoa e canal, pesquisa de pessoas e leitura de canais, `standingRestrictions`;
  - tela no cartão do Radar e no painel da empresa.
  - Cláusula ausente não desbloqueia; falha não altera; domínio compartilhado vai para revisão; nada apagado.
- **Caso real (trader da amostra, só páginas guardadas, sem rede):**
  - 2 frases identificadas: dados de contato do aviso legal para publicidade, com 2 condições; empresa e pessoas do site contra qualquer uso comercial dos dados, sem condição;
  - 7 pessoas lidas, nenhuma cadastrada;
  - contato e leitura de canais bloqueados.
  - Não dá para decidir se as condições da 1ª frase alcançam a 2ª.
- **Testes:**
  - `tests/oposicao-declarada.test.mjs` (3);
  - suíte completa com a ponte 680 + 2 + 37, 0 falhas;
  - `ui-oposicao`, `ui-responsaveis`, `ui-canais` e `ui-smoke` no Edge.
- Nenhuma publicação, produção, consulta paga, Brave, exploração contínua, liberação ou contato.

## 2026-10-27 — Revisão de alcance da oposição declarada

- **Corrigido:**
  - frase de terceiro ou de sujeito indeterminado vira dúvida registrada, sem bloquear a empresa;
  - "pessoas citadas no site" só abrange as pessoas identificadas nas páginas lidas; as demais ficam "alcance a confirmar", sem bloqueio;
  - o cadastro de canal (operação interna) não é bloqueado por oposição só a contato;
  - com a restrição de uso já conhecida, nenhuma leitura nova de pessoas ou canais é feita, e os leitores param ao encontrar a restrição;
  - condições são lidas pelo parágrafo, com "alcance a confirmar";
  - a reclassificação não reescreve a restrição gravada.
  - Migração 0055 só local.
- **Caso real (páginas guardadas, sem rede):**
  - bloqueio empresarial mantido pela oposição da própria empresa;
  - contato pelos dados do aviso legal bloqueado, com as 2 condições;
  - cláusula de pessoas com 0 pessoas identificadas;
  - condições da frase 1 sobre a frase 2: a confirmar;
  - página de equipe não lida.
- **Testes:**
  - `tests/oposicao-declarada.test.mjs` (3, pelas rotas reais);
  - suíte completa com a ponte 680 + 2 + 37, 0 falhas;
  - `ui-oposicao` no Edge.
- Nenhuma publicação, produção, consulta paga, Brave, exploração contínua, liberação ou contato.

## 2026-10-28 — Triagem do npm audit (dependências)

- **Antes** (pacote `df7de60`, `e1b1885e…6da381`):
  - raiz com 4 altas, que formam uma cadeia só de desenvolvimento: `wrangler` → `miniflare` → `sharp` (1 aviso) e `undici` (18 avisos);
  - ponte com 2 moderadas: `nodemailer` (3 avisos do `addressparser`) e `ip-address` (via `imapflow` → `socks`).
  - Produção do Worker (`jose`, `worker-mailer`) sem aviso.
- **Exposição:**
  - `sharp` e `undici`: só nos testes e no desenvolvimento local, sem binding de imagens e sem uso direto;
  - `nodemailer`: parcial na ponte. O cadastro manual aceita caracteres que o `addressparser` interpreta; o envelope com um só destinatário barra destinatário extra, não troca;
  - `ip-address`: não usado, sem proxy.
- **Correção:**
  - `wrangler` 4.153.0, `miniflare` 5.20261023.0-beta, `nodemailer` 10.1.4;
  - `ip-address` 10.7.5, só no lock.
  - Sem `--force` e sem supressão.
- **Testes:**
  - `worker.integration` 2/2;
  - ponte 37/37;
  - migrações 0001–0055 no D1 local temporário;
  - `deploy --dry-run` sem publicar.
- **Depois:** `npm audit` com 0 na raiz e 0 na ponte. Isso não prova segurança.
- **Proposta pendente:** restringir o e-mail do cadastro manual e conferir o envelope contra o endereço aprovado.
- **Detalhe:** `revisao-2026-10-22/TRIAGEM-NPM-AUDIT-20261028.md`.
- Nenhuma publicação, produção, consulta comercial, Brave, exploração contínua ou contato.

## 2026-10-28 — Endereço único e destinatário aprovado (local)

- **Comportamento:**
  - o comentário aninhado (aviso do Nodemailer) não se reproduz na 10.1.4;
  - CRLF e NUL no campo "para" ainda geram um único destinatário diferente do pedido;
  - a ponte só conferia "um destinatário";
  - o pré-envio não conferia o endereço atual contra a versão aprovada.
- **Correção:**
  - regra única de endereço (`src/email-address.js`, cópia em `bridge/src/address.js`) nos cadastros de contato, pessoa e canal, no aceite, na importação do OpenClaw e no parâmetro da cópia;
  - registro antigo fora da regra é bloqueado com o motivo, sem reescrita;
  - o pré-envio e a aprovação conferem o HMAC do endereço contra o destinatário do retrato aprovado e contra a outbox (`recipient_not_approved`, `recipient_changed`);
  - a ponte 0.3.0 confere formato, envelope, `To`, ausência de `Cc`/`Bcc` e reservas anteriores do passo (etiqueta HMAC no diário).
- **Contrato Worker × ponte:** sem mudança.
- **Testes:**
  - `bridge/test/destinatario.test.mjs` (9) e `tests/endereco-email.test.mjs` (3);
  - SMTP falso sem chamada nos casos recusados;
  - contraprova: sem a conferência do Worker, 2 falham; sem a da ponte, 1 falha.
- **Detalhe:** `revisao-2026-10-22/DESTINATARIO-APROVADO-20261028.md`.
- Nenhuma publicação, atualização da ponte em uso, SMTP real, contato ou produção.

## 2026-10-28 — Revisão de `4fed1a5`: A1 corrigido (exclusão alcança `person_evidence`)

- **Revisão:** feita pelo mesmo agente que implementou parte do código, sem participação externa. O relatório fica fora do repositório (`eag-compass-rev-indep-20261028\RELATORIO-REVISAO-4fed1a5.md`). Só o A1 foi corrigido; A2–A7 e os inconclusivos continuam abertos.
- **Causa:** a exclusão pedida pelo titular e o descarte da empresa (`src/erasure.js`) tratavam só `person_candidates`. As linhas de `person_evidence` (migração 0053) da mesma pessoa ficavam com:
  - a URL da página dela;
  - cargo, função, commodity e estado do contato;
  - o `tenantNameHash` em `detail_json`, que continuava sendo usado na comparação de homônimos (`src/people.js`, `listPeople`).
- **Correção:** `DELETE FROM person_evidence` no mesmo lote atômico da purga.
  - **Pedido do titular:** as evidências das pessoas ligadas ao contato (`person_candidates.contact_id`).
  - **Descarte:** as de todas as pessoas da empresa (`company_id` ou `person_candidates.company_id`).
  - A ligação é só por identificador, nunca por nome ou domínio.
  - A reaplicação depois de restauração (`/api/erasures/reapply`) passa pelos mesmos caminhos.
  - A auditoria registra só a contagem (`personEvidenceDeleted`).
- **Preservados:**
  - pessoas de nome parecido na mesma empresa;
  - o homônimo de outra empresa;
  - a supressão do e-mail (`suppression_entries`, HMAC do endereço), que impede novo contato e é outro identificador, diferente do hash do nome;
  - as supressões existentes;
  - os registros de oposição. A retenção do nome cifrado em `contact_objections` continua **pendente de decisão**, sem mudança nesta etapa.
- **Testes:** `tests/exclusao-evidencias.test.mjs` (3), pelas rotas `delete-personal-data`, `discard`, `people` e `erasures/reapply`. Cobrem:
  - ausência da evidência, da URL e do hash;
  - fim do apontamento de homônimo pelo dado excluído;
  - preservação do que não foi abrangido;
  - supressões;
  - auditoria sem dados pessoais;
  - repetição sem efeito;
  - `foreign_key_check` limpo;
  - falha simulada do lote: resposta de erro, nada alterado, reaplicação concluindo a purga.
- **Contraprova** no código anterior: sobram 5 linhas de evidência na exclusão pelo titular e 10 no descarte (esperado: 0).
- **Suíte:** `npm run check` com 686 + 2 + 46, sem falhas.
- **Resíduos antigos:** a 0053 nunca foi aplicada em produção, então não há resíduo real. Nenhuma limpeza retroativa foi executada. Bancos locais antigos podem ter linhas de pessoas já excluídas: elas ficam até uma decisão explícita.
- Nenhuma publicação, produção, migração remota, Brave, consulta paga, contato, alteração da ponte em execução ou pacote novo.

## 2026-10-28 — Revisão de `4fed1a5`: A3 e A4 (leitura de sites corporativos pelo leitor seguro)

- **Escopo:** só A3 (aviso legal, `src/adapters/people.js`) e A4 (conciliação pelo site, `src/prospect/site.js`). O A1 continua encerrado. A2, A5, A6, A7 e os inconclusivos continuam abertos. A revisão foi feita pelo mesmo agente, sem participação externa.
- **Causa:**
  - os dois leitores usavam o fetch comum com `redirect: "follow"`;
  - o aviso legal seguia link para outro domínio;
  - a conciliação aceitava `http`, IP literal e `localhost`;
  - nenhum dos dois usava o transporte com IP validado do executor local.
- **Correção** (reutiliza `fetchPage` de `src/site-verification.js` e `publicSiteUrl`):
  - URL inicial, links e cada redirecionamento passam pelas regras antes da requisição:
    - só `https`, sem credenciais, porta, IP literal nem nome local;
    - redirecionamento só no mesmo host, até 3 saltos;
    - 600 kB lidos por fluxo e 15 s de tempo limite.
  - **Host:** igual sem distinção de maiúsculas e sem um `www.` inicial. Subdomínio, domínio-pai e nome que contém o original contam como outro host.
  - **Aviso legal:**
    - link ou redirecionamento para outro host termina em `other_domain`, com o motivo, sem requisição e sem pessoa, e-mail ou oposição;
    - site registrado em outra empresa termina em `shared_site`, sem leitura.
  - **Conciliação:**
    - redirecionamento para outro domínio vira pendência, sem CNPJ nem canal;
    - site publicado por mais de uma candidata vira pendência ("identidade a conferir").
  - **Cache do aviso legal:** só é reaproveitada a leitura com a marca do leitor seguro (`reader: "site-seguro-1"`) e no mesmo host; o resto é lido de novo. A tela da descoberta também não mostra cache sem essa procedência.
  - **API oficial:** o BrasilAPI mantém o leitor próprio.
- **Garantias por ambiente** (`siteTransport`):

  | Ambiente | Transporte | Garantia |
  | --- | --- | --- |
  | Executor local (prévia em Node, `WEB_SITE_FETCH`) | resolve uma vez e conecta ao IP validado | IPv4 e IPv6 não públicos recusados, inclusive mapeados; TLS validado |
  | Worker publicado | fetch da plataforma | só as regras de URL e de redirecionamento. **O IP resolvido e o conectado não são verificáveis no Worker:** essa parte do A3/A4 continua **pendente** nesse ambiente |
  | Local sem esse transporte (ex.: `wrangler dev`) | nenhum | a leitura é recusada (`unavailable_here`), sem fetch comum |

  A prévia em demonstração liga o transporte ao fetch simulado, porque nela toda a rede é fictícia.
- **Testes:** `tests/leitura-site-segura.test.mjs` (12), com o transporte real e resolvedor e conexão controlados. O fetch comum simulado segue redirecionamento como o real. Os testes passam pelos fluxos reais (`researchCompany` e o motor de prospecção) e conferem a lista de conexões. Cobrem:
  - https público normal;
  - `http`, `localhost`, IP literal (v4, v6 e decimal), credenciais, porta, nome com IP privado (v4, v6, mapeado e misto);
  - redirecionamento para IP privado, outro host, subdomínio e nome que contém o original;
  - `www` aceito;
  - link do aviso legal para outro domínio, com pessoa e oposição;
  - site compartilhado;
  - troca de resolução entre validação e conexão;
  - limite de saltos e de tamanho;
  - cache sem procedência ou de outro host;
  - ambientes;
  - motor sem conciliar o CNPJ da outra entidade.
- **Contraprova** no código anterior: 9 dos 12 falham, por conexão ao destino proibido, pessoa vinda do cache ou CNPJ de outra entidade. Os 3 que passam são o caso normal e dois casos que o transporte seguro já protegia quando chamado direto.
- **Suíte:** `npm run check` com 698 + 2 + 46, sem falhas. Navegador não executado, porque a interface não mudou.
- **Limitações restantes:**
  - No Worker, a validação do IP continua pendente.
  - Outros leitores de site, fora do A3/A4 (pessoas do site oficial, canais, papel comercial), ainda caem no fetch comum quando falta o transporte seguro no ambiente local.
  - A conciliação aceita e-mail geral de domínio-pai ou subdomínio (`extractGenericEmails`), sem mudança aqui.
- **Registros antigos:** sem limpeza nem alteração retroativa. Convém conferir, em leitura somente:
  - as pessoas `source_kind='impressum'` cujo `source_url` tem host diferente do site da empresa (o código fazia isso desde 28/09, já em produção);
  - os CNPJs conciliados pelo site (`source: company-site`) de candidatas cujo site redireciona.
- Nenhuma publicação, produção, migração remota, Brave, consulta paga, contato, alteração da ponte em execução ou pacote novo.

## 2026-10-28 — Política única de transporte para todos os leitores de sites corporativos

- **Escopo:** fechar a lacuna registrada no A3/A4. Pessoas, canais, papel comercial e a conferência da busca web ainda podiam usar o fetch comum. A1, A3 e A4 seguem como estavam. A2, A5, A6, A7 e os inconclusivos continuam abertos.
- **Leitores mapeados**, todos agora em `siteTransport` (`src/site-verification.js`):
  - aviso legal: `src/people.js` e `src/discovery.js`;
  - conciliação: `src/prospect/engine.js`;
  - pessoas do site oficial: `src/people.js`;
  - canais: `src/company-channels.js`;
  - papel comercial: `src/discovery.js`;
  - conferência da busca web: `src/web-discovery.js`.

  As APIs com contrato próprio ficam fora: BrasilAPI, Receita, diretórios, mapa e comércio exterior.
- **Política:**
  - só o transporte seguro do ambiente (`env.WEB_SITE_FETCH`) ou um transporte passado pelo código (`deps.siteFetch`);
  - sem ele, a leitura é recusada antes de qualquer requisição (`unavailable_here`), sem fetch comum;
  - os leitores não têm mais `fetch` como padrão implícito;
  - `fetchPage` também recusa sem transporte.
- **Worker:** consultei a documentação oficial da Cloudflare pelo Context7. Ela traz:
  - fetch para IP literal não suportado;
  - recusa de `localhost` e de rede privada documentada só para sockets TCP;
  - `global_fetch_strictly_public`, que trata do roteamento da própria zona;
  - roteamento para rede privada oferecido como recurso.

  Não há garantia equivalente à do IP validado e fixado. **Comportamento previsto no Worker:** os leitores de site ficam indisponíveis. Não foi verificado no Worker, e nada foi publicado.
- **Capacidade registrada com o resultado:**
  - `validated_ip` (transporte de `scripts/lib/public-site-fetch.mjs`), `simulated` (demonstração) ou `unspecified` (testes);
  - fica no aviso legal (cache), nas fontes da pesquisa de pessoas, em cada página da pesquisa de canais e no cache do papel comercial;
  - **reaproveitamento:** só de resultado com IP validado ou com a mesma capacidade do transporte atual. Resultado sem capacidade registrada (lido pelo fetch comum) é lido de novo; nada é apagado.
- **Interpretação dos resultados:**
  - pessoas: fonte `unavailable_here`, com a pesquisa vencida na hora para ser refeita;
  - estado do comprador: "pesquisa incompleta", nunca "nenhuma pessoa". `INCOMPLETE_SOURCE` agora inclui `unreachable`, `unavailable_here`, `other_domain`, `shared_site` e `invalid_site`;
  - canais: nada é gravado, e a empresa continua "não pesquisada";
  - papel comercial e contatos: `pending`, sem candidata marcada como lida;
  - conciliação: etapa `pending`;
  - busca web: `503 site_transport_unavailable` antes da consulta paga, sem reserva no orçamento.
- **Demonstração:** o transporte simulado (`tests/helpers/site-transport.mjs`) aceita só hosts `.invalid` e `.example`. Ele é ligado só pelo código da prévia em demonstração e dos testes. Campos da requisição não o ligam (testado).
- **Testes:** `tests/leitores-site-transporte.test.mjs` (17), pelas rotas reais e com o transporte do ambiente. Por leitor:
  - transporte seguro, com IP público conectado;
  - sem transporte: nenhuma chamada, nada gravado, pendência;
  - nome com IP privado: nenhuma conexão;
  - cache sem capacidade: lido de novo.

  Também cobrem a demonstração isolada, a busca web recusada antes da consulta paga e o motor sem transporte.

  Os testes antigos passaram a ligar o transporte explicitamente, sem mudar asserções. A exceção é o cache válido em `leitura-site-segura`, que agora declara a capacidade.
- **Contraprova** no código anterior: 9 falham pelo acesso de rede (chamada ao site pelo fetch comum, cache reaproveitado, consulta paga sem recusa, sites lidos pelo motor). O caso dos contatos das candidatas já estava protegido pelo A3; ali só muda a pendência explícita.
- **Suíte:** `npm run check` com 715 + 2 + 46, sem falhas. Navegador não executado: a interface não mudou. Os novos estados aparecem com o código e a nota, sem rótulo traduzido (limitação).
- **Impacto numa futura publicação:** pesquisa de pessoas pelo site e pelo aviso legal, canais, papel comercial pelo site, conciliação pelo site e conferência da busca web ficariam indisponíveis no Worker até existir transporte com garantia equivalente. Continuariam as fontes oficiais, o cadastro, as fichas e o envio.
- Nenhuma publicação, produção, migração remota, alteração da ponte em uso, consulta comercial, Brave, gasto ou contato.

## 2026-10-28 — Verificação integrada do fluxo; desperdícios e estados da ponte

- **Detalhe:** `revisao-2026-10-22/FLUXO-INTEGRADO-20261028.md`, com a matriz por etapa e ambiente, o impacto no Worker e as alternativas, o lote misto, as medições, a tela e a ponte.
- **Correções:**
  - `e259bbd`, fluxo:
    - sem transporte, nenhuma repetição: pessoas de 150 para 12 consultas por execução, e 0 depois; canais de 20 para 1 rodada; papel comercial de 12 para 1;
    - a pendência técnica é registrada uma vez e o relatório não diz "ok";
    - consulta à Receita reaproveitada entre rodadas.
  - `32e4e88` e `2ef938e`, tela, conferida no Edge a 1440 e 390 px: "Concluída com pendência técnica", rótulos em português, motivo no lugar da leitura impossível e sem "null".
  - `2e85e35`, ponte 0.3.1: A2, A5 e A6.
- **Atenção:** `32e4e88` entrou com 2 testes integrados falhando, por texto. A correção está no commit seguinte, `2ef938e`.
- **Testes:**
  - `tests/fluxo-integrado.test.mjs` (3): nacional misto com 429, retomada, restrição, reexecução e outra commodity; nacional sem transporte; internacional com e sem transporte;
  - `bridge/test/estados-ponte.test.mjs` (5);
  - `leitores-site-transporte` atualizado.
  - **Contraprova:** falham no código anterior pelo comportamento.
  - **Compatibilidade** com o Worker e a ponte 0.2.1 do pacote `ad2cf05`: confirmada.
  - **Suíte:** `npm run check` com 718 + 2 + 51, sem falhas.
- **Decisão necessária antes de publicar:** a leitura de sites corporativos no Worker. A recomendação é a opção A, pelo computador da ponte; nada foi implementado. Sem ela, o fluxo nacional pelo mapa não cadastra empresas no ambiente publicado.
- **Continuam abertos:** A7 e os inconclusivos. A1, A3 e A4 seguem encerrados (A3/A4 parciais no Worker, conforme a decisão acima).
- Nenhuma publicação, produção, migração remota, Brave, gasto, contato, envio real ou alteração da ponte em execução.

## 2026-10-28 — Leitura de sites pelo computador de pesquisa (opção A, só local)

- **Detalhe:** `revisao-2026-10-22/LEITOR-SITES-20261028.md`, com arquitetura, protocolo, segurança, dados, medições, testes e a sequência de instalação e reversão.
- **Implementado:**
  - migração 0056 (`site_read_jobs`, `site_reader_state`);
  - `src/site-reader.js`: pedido, reserva, resultado idempotente, aplicação na chegada, cancelamento na exclusão e no descarte, limpeza diária e situação para a tela;
  - `src/site-tasks.js`: lista fechada de 5 tarefas;
  - executor separado da ponte: `scripts/site-reader.mjs` e `scripts/lib/site-reader-cycle.mjs`;
  - autenticação de serviço generalizada em `src/bridge.js`, com identidade própria do leitor;
  - leitores integrados: conciliação, papel comercial, canais, pessoas, aviso legal, contatos e oposição;
  - espera crescente e limitada no motor;
  - rótulos e situação atual na tela.
- **Testes:**
  - `tests/leitura-remota.test.mjs` (9), pelo protocolo real;
  - `bridge/test/leitor-separado.test.mjs` (1);
  - tela no Edge local nas fases "aguardando" e "ligado";
  - roteiros de interface existentes: passaram;
  - `npm run check`: 727 + 2 + 52, sem falhas.
- **Medido:**
  - ocioso: 30 consultas, 31 linhas gravadas;
  - prospecção nacional: 8 trabalhos e 21 requisições a sites;
  - reexecução: 0 requisições;
  - reinício: lido de novo uma vez e aplicado uma vez.
  - **Custo:** sem assinatura nova, mas com consumo de máquina, rede, D1 e armazenamento.
- **Ativação:** nada foi ativado. `SITE_READER` não está no `wrangler.jsonc`.
- Nenhuma publicação, produção, migração remota, alteração da ponte ativa, Brave, gasto, contato ou envio real. A7 e os inconclusivos continuam abertos.

## 2026-10-28 — Integração do executor de leitura de sites (só local)

- **Detalhe:** `revisao-2026-10-22/LEITOR-SITES-20261028.md` §5–§9; resumo vigente em `RESUMO-VIGENTE.md`.
- **Defeitos demonstrados e corrigidos:**
  - a tela anunciava "feitas e aplicadas" pela fila geral vazia; agora a situação vem dos pedidos da prospecção (migração 0057, `site_read_requests`);
  - a aplicação na chegada avisava só o último solicitante; agora cada um recebe;
  - "recebido" e "aplicado" se confundiam, e a falha de aplicação não tinha nova tentativa; agora são limitadas e registradas;
  - o resultado tardio era aceito com reserva vencida; agora é recusado (409);
  - o relatório prometia aplicar a conciliação vencida (7 dias) que ninguém aplicava; o texto foi corrigido, e a nova execução reaproveita o resultado;
  - o tempo limite do executor não cancelava a conexão; agora aborta e recusa leituras novas do trabalho.
- **Já estava correto:**
  - idempotência por reserva;
  - cancelamento por exclusão e descarte;
  - limites de reservas;
  - espera do motor com prazo;
  - transporte respeitando o sinal de cancelamento.
- **Testes:**
  - `tests/leitura-remota.test.mjs`, de 9 para 16;
  - contraprova do tempo limite com o executor anterior: falha;
  - tela no Edge local nos casos de sucesso, falha e simultâneas;
  - `npm run check`: 734 + 2 + 52, sem falhas.
- **Medido:** a recuperação acrescenta 1 leitura por chamada do executor; a falha persistente parou em 4 tentativas em 50 chamadas.
- Nenhuma publicação, produção, migração remota, alteração da ponte ativa, Brave, gasto, contato ou envio. A7 e os inconclusivos continuam abertos.

## 2026-10-28 — A7: identidade do destinatário com a parte local exata (só local)

- **Detalhe:** `revisao-2026-10-22/A7-CAIXA-DESTINATARIO-20261028.md`.
- **Reproduzido:** o vínculo do Worker com a versão aprovada e a etiqueta do diário ignoravam a caixa da parte local; a ponte não ignorava. Trocar só essa caixa depois da aprovação chamava o transporte 1 vez para o endereço alterado, e a retentativa também passava pelo diário.
- **Corrigido:**
  - regra única nas duas validações (`recipientIdentity`);
  - `recipientHash` no retrato das versões novas, exigido na aprovação e no pré-envio;
  - etiqueta `t2` no diário (ponte 0.3.2).
- **Registros anteriores:** sem reescrita.
  - Versão sem a identidade exata fica bloqueada (`recipient_unverified`) ou recusa a aprovação.
  - Etiqueta `t1` não comprova a caixa e recusa antes do SMTP.
- **Testes:**
  - `bridge/test/destinatario.test.mjs`, de 9 para 13;
  - contraprova com o código de `fe7bdd3`: 3 falhas pelo comportamento (transporte chamado);
  - A2, A5, A6, retentativa e cópia sem mudança de comportamento; só o formato da etiqueta mudou no teste do A5.
- O pacote `fe7bdd3` antecede esta correção. Nenhum ZIP novo, publicação, migração, instalação da ponte, Brave, gasto, contato ou envio real.

## 2026-10-28 — Inconclusivos da revisão e compatibilidade do A7 (só local)

- **Detalhe:** `revisao-2026-10-22/INCONCLUSIVOS-20261028.md` e `A7-CAIXA-DESTINATARIO-20261028.md` §3.
- **Corrigidos (reproduzidos antes, com contraprova no código anterior):**
  - a oposição de pessoa nomeada guardava o nome em texto claro (resumo, interpretação), além do nome e do trecho cifrados, depois da exclusão e do descarte; agora sai o nome, e o hash que bloqueia fica;
  - o CNPJ de outra entidade publicado no próprio site da candidata era cadastrado com o site dela; agora a razão social ou o nome fantasia precisa ser o da candidata, senão vira exceção;
  - a trava da ponte: saída apagando trava de outro, trava vazia apagada e dois ativos na retomada concorrente; ponte 0.3.3 com `bridge/src/lock.js`.
- **Já correto:** registros fora do formato bloqueados com motivo e intactos; acrescentado o teste da recusa na aprovação e a consulta `scripts/conferencia-envio-publicacao.sql` (só leitura, não executada).
- **Compatibilidade do A7 testada:** Worker `719b444` + ponte 0.2.1 → Worker novo → ponte 0.3.3 → reversão, num só D1.
- **Suíte:** `npm run check` com 736 + 2 + 62, sem falhas.
- Nenhuma publicação, produção, migração remota, instalação da ponte, Brave, gasto, contato, SMTP real ou ZIP novo.

## 2026-10-28 — Correções da revisão do pacote 823262c (só local)

- **Detalhe:** `revisao-2026-10-22/REVISAO-PACOTE-823262c.md`.
- **D1:** exclusão alcança a sugestão da mesma empresa com o e-mail do contato cadastrado à mão (antes ficava nome, e-mail, página e evidência).
- **D2:** fonte da oposição atingida reduzida à origem do site, com nota.
- **C1:** reserva da ponte sem pré-envio de passos de depois de amanhã e sem regravar o mesmo motivo; reserva ociosa com 20 passos futuros: 351 → 11 instruções e 22 → 2 linhas alteradas (medido em D1 em memória).
- **Contraprova:** as regressões falham no código de `823262c` pelo comportamento.
- **Suíte:** `npm run check` com 739 + 2 + 62, sem falhas.
- O pacote `823262c` antecede estas correções. Nenhum ZIP, publicação, produção, migração, ponte instalada, Brave, gasto, contato ou SMTP real.

## 2026-11-17 — Diretrizes da franquia, ofertas e avaliação por oferta (só local)

- **Material lido:** planilha `EAG_Agro_Diretrizes_Prospecao_2026 .xlsm` (GUIA de 12/11/2026 e 11 abas; sem macros no arquivo) e `PROMPT PESQUISA DE COMPRADORES - FRANQUEADOS EAG R01.pdf` (24 p.). Abas 01 Açúcar MI e 11 Soja EX não vieram.
- **Reaproveitado:** catálogo de produtos, cadastro de países e do IBGE, `company_units` (unidade de recebimento), canais publicados e verificações de autoridade (nível de acesso), formato mínimo/máximo do potencial, auditoria, classificação de resultados da busca.
- **Novo:** `src/franchise-guidelines.js`, `src/offer-fit.js`, `src/offers.js`, migração 0058 (`commercial_offers`, `offer_assessments`, imutáveis), `calculateFranchisePotential` em `src/scoring.js`, B2Brazil como fonte proibida.
- **Testes:** `tests/diretrizes-ofertas.test.mjs` (10): perfis e abas pendentes, países e municípios contra os cadastros, condições sem propagação, unidades e equivalência só do óleo, filtros com desconhecido pendente, matriz × unidade, duas ofertas do milho com regiões e pagamentos diferentes, versão nova sem perda do histórico, oferta vencida ou incompleta como inteligência, pontuação alta sem liberação, Irã, B2Brazil.
- **Suíte:** `npm run check` com 750 + 2 + 62, sem falhas.
- Nenhuma publicação, produção, migração remota, ponte, Brave, consulta paga, contato, SMTP real ou ZIP.

## 2026-11-17 — Oferta no fluxo da prospecção e nas telas (só local)

- **Conferência pedida:** as duas regras divergiam e foram corrigidas: (1) a validação era o nome digitado no cadastro; agora é ação de gestor ou Administrador, com usuário, papel e data (0059); (2) qualquer fonte confirmava ponto; agora só evidência válida da empresa e da commodity.
- **Fluxo:** oferta e versão na criação da prospecção, destino conferido antes das consultas, versão em `input_json` e na rodada; avaliação no relatório (nacional e internacional) e na leitura tardia de site, com a versão guardada; grava só o que muda.
- **Telas:** Radar Nacional/Internacional (seletor, resumo, polos, cadastro e validação), prospecção (compatibilidade, fundamentos, unidade, informação confirmada) e empresa. Prévia local com dados fictícios: computador (Chrome) e 390 px (Edge headless pelo Playwright de QA): sem transbordo, alvos ≥ 44 px, sem erro no console.
- **Testes:** `tests/diretrizes-fluxo.test.mjs` (3) e `tests/diretrizes-ofertas.test.mjs` (10). Medido: destino não autorizado recusado sem consulta externa; mesma quantidade de consultas externas com e sem oferta; relatório refeito sem nova gravação nem auditoria.
- **Suíte:** `npm run check` com 753 + 2 + 62, sem falhas.
- Nenhuma publicação, produção, migração remota, ponte, Brave, consulta paga, contato, SMTP real ou ZIP.

## 2026-11-17 — Perfil de comprador na pesquisa, Rodadas e fluxo ponta a ponta (só local)

- **Perfil de comprador:** `buyerSegments` nas 11 abas recebidas (papéis do Compass e, no interno, chaves de segmento). Nacional: segmentos da rodada pelo perfil, com limitação registrada para segmento sem regra; internacional: grupo de consumo só se o perfil o pede, limitação registrada quando a fonte não separa atacado/importação; cobertura por papel na avaliação. Rodadas nacionais passam a gravar o papel comercial (uso, comércio, revenda, importação) com fonte e data.
- **Pontos de entrada:** prospecção nacional e internacional (oferta e versão guardadas); Rodada direta (referência conferida — produto, versão, destino — e avaliação no cadastro direto); exploração em segundo plano sem oferta = inteligência de mercado.
- **Correções achadas:** tela da reexecução vazia quando as avaliações não mudavam (a lista usava só o `job_id`); empresa reaproveitada fora da reexecução da mesma área.
- **Ponta a ponta** (`tests/diretrizes-ponta-a-ponta.test.mjs`, `tests/ui-ofertas.mjs`): mapa → site → Receita → cadastro → unidade → avaliação na versão, sem avaliação gravada à mão. Resultado: fábricas de ração "em investigação" (B), uma incompatível por exclusão nominal da oferta (C, mantida no cadastro), uma reaproveitada só pela atividade com evidência de produto insuficiente (C, pendente).
- **Esforço medido (mesma área e oferta):** coleta externa na 1ª execução: mapa 1, site 21, Receita 3; na reexecução: mapa 1, site 15, Receita 0 (cache). As leituras de site da reexecução são da conciliação já existente, não da avaliação. Gravações de avaliação: 4 na 1ª (uma por empresa, com auditoria); 0 na reexecução e 0 ao refazer o relatório (conteúdo igual). Necessárias e esperadas: 1 linha + auditoria por versão de oferta, 1 + auditoria por validação, 1 + auditoria por avaliação nova ou alterada (inclusive cada registro feito por uma pessoa). A avaliação não faz consulta externa (mesma coleta com e sem oferta).
- **Suíte:** `npm run check` com 755 + 2 + 62, sem falhas.
- Nenhuma publicação, produção, migração remota, ponte, Brave, consulta paga, contato, SMTP real ou ZIP.

## 2026-12-07 — Conferência da produção e do banco remoto (só leitura, autorizada por Rogério)

- **Motivo:** o último estado conhecido da produção era de 22/10; antes de qualquer decisão de publicação, confirmar a versão ativa e as migrações pendentes.
- **Consultas** (por volta de 15:45 UTC, no terminal do Rogério com o login do wrangler 4.136.3; nenhuma gravação):
  - `npx wrangler deployments list --name eag-compass-production`: última implantação em 2026-10-22T16:04:37Z, versão **`12e3c465-d34b-4e84-aacd-3a64df51eb38` com 100% do tráfego**; nenhuma implantação posterior. As anteriores (`a9ee20eb`, `a74acf8e`, `4933fc92`, `5c993fec`, `23b985fd`…) seguem a ordem já registrada neste arquivo.
  - `npx wrangler d1 migrations list eag_compass --remote --config C:\Users\Roger\eag-compass\wrangler.jsonc`: pendentes **exatamente 0050 a 0059** (dez migrações); 0049 e anteriores aplicadas.
- **Resultado:** os registros de 22/10 se confirmam: produção no código `719b444` (versão `12e3c465`), banco até a 0049.
- **Divergência registrada:** `revisao-2026-10-22/LEITOR-SITES-20261028.md` §8 e o resumo vigente citavam as migrações 0050–0057; publicar o código atual (`a23f1b4`) exige 0050–0059 (0058 e 0059 vêm das diretrizes da franquia).
- **Não conferido nesta consulta:** aplicação do Access do leitor, secrets `SITE_READER_*`, executor instalado e estado da ponte de e-mail.
- **Observação:** o wrangler desta sessão de agente não usou o login do terminal (pede `CLOUDFLARE_API_TOKEN` em modo não interativo); as consultas rodaram no terminal interativo. O wrangler do projeto é 4.153.0; publicação deve usar `npm run deploy`.
- Nenhuma publicação, migração, alteração na Cloudflare, ponte, Brave, contato ou SMTP real.
