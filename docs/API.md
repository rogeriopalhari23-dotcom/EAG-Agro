# API da fundação

Todas as rotas `/api/*`, exceto GET health, exigem identidade autenticada e usuário ativo. Mutações exigem `Content-Type: application/json`, `Origin` igual ao endereço da plataforma e corpo até 64 KB. IDs opacos não substituem autorização. Falhas usam `{error:{code,message,details},requestId}`. Paginação: `limit` 1–100, padrão 50; `offset` 0–100000; `nextOffset` ou paginação por coleção no detalhe.

| Rota | Contrato principal |
| --- | --- |
| GET /api/health | Liveness/versão, sem dados da operação. |
| GET /api/session | Usuário, ambiente e capacidades implementadas. |
| GET /api/dashboard | Contagens reais de pipeline e exceções. |
| GET/POST /api/companies | Lista por q (nome, CNPJ, ou nome/e-mail/telefone de pessoa vinculada; canal geral só por e-mail/telefone), status, country, contact, profile, decisor (confirmado/identificado/a_validar/sem), commodity e uf; cada empresa traz `decisors` (pessoas com situação e fonte; canais gerais à parte). Cria com legalName, countryCode ISO2, sourceLabel; registro com tipo opcional. |
| GET /api/companies/decisors?ids=a,b | Decisores e canais de até 100 empresas do próprio inquilino (resultados da prospecção). Só leitura; nada deduzido nem validado. |
| GET /api/companies/:id | Coleções paginadas e contatos decriptados; campos de cada demanda da página. |
| POST /api/companies/:id/evidence | Categoria/tipo/referência, consultedAt; prova empresarial exige productId e market, validationStatus; factDate opcional não pontua atualidade quando ausente. |
| POST /api/companies/:id/contacts | fullName, sourceLabel; campos opcionais jobTitle/email/phone/linkedinUrl criptografados. |
| POST /api/companies/:id/contact-verifications | contactId, demandId, type, status, method, sourceReference; append-only de decisões. |
| PUT /api/companies/:id/demand | productId, market, fields; edição exige id + expectedVersion. Campo: key, status, value, sourceReference (confirmado) ou reason (não aplicável). Volume: `{amount,unit}`; booleano real. Campos omitidos preservados. |
| POST /api/companies/:id/risk-observations | component, severity 0–20, sourceReference, observedAt. |
| POST /api/companies/:id/approvals | demandId, approvalType, status, reason; gestor/admin, decisão vinculada aos dados atuais. |
| POST /api/companies/:id/scores/recalculate | demandId; resultados/gate atuais, scoresReused indica ausência de nova gravação igual. |
| POST /api/companies/:id/qualify | demandId; gestor/admin; gate e revisões conferidos no commit. |
| GET /api/catalog[/id] | Produtos e `commodities` (lista única para radares, prospecção e rodadas: nome comercial, sigla como complemento, aliases sem sinônimos entre commodities); detalhe com códigos e características. Não existe edição de catálogo nesta entrega. |
| GET /api/parameters | Valores atualmente vigentes por chave:escopo. |
| PUT /api/parameters/:key | Admin, scope/value/reason. Apenas chaves explicitamente suportadas em operations.js. |
| GET/POST /api/campaigns | Lista/criação: name, productId, market, localização, ICP obrigatório. |
| GET/PATCH /api/campaigns/:id | Detalhe; edição de name/status/reviewDueAt com expectedVersion. ICP ainda não editável. |
| POST /api/campaigns/:id/activate | Gestor/admin, expectedVersion; active ou waiting por limite de commodities. |
| POST /api/campaigns/:id/declarations | Gestor/admin, expectedVersion, kind, valueBool ou text, reviewDueAt; substitui aprovação anterior do mesmo tipo. |
| GET/POST /api/suppression | Leitura admin; escrita operacional com channel/value/reason enumerado, idempotente. Não há DELETE. |
| GET/POST /api/pauses | Lista/escrita com scope/scopeRef/reason. Operação global exige gestor/admin. |
| POST /api/pauses/:id/resume | Motivo obrigatório; operação global exige gestor/admin; segunda retomada dá 409. |
| GET /api/audit | Eventos paginados; filtro opcional entityId. |
| GET/POST /api/prospect/profile | Perfil comprador padrão, versionado (POST: gestor/admin, com motivo e expectedVersion). |
| GET/POST /api/prospect/policy, POST /api/prospect/policy/revoke | Política de pesquisa de rotina: concessão (gestor/admin, confirm + referência; fonte paga recusada) e revogação. |
| POST /api/prospect/jobs/:id/act | { action } — a pessoa executa a ação concreta da pendência (select_authorize, accept_candidates, ack_limitations, request_indicators, retry), com a própria identidade e canal do painel; perfil exigido por ação (Administrador, aprovador ou escrita). |
| POST /api/prospect/auto | { market } — pesquisa automática: escolhe a combinação elegível pela rotação (perfil, origens e limites, evidência oficial com o Brasil, cobertura), reaproveita a em andamento e inicia sob a política, com a justificativa; sem política, 409. Sem contato. |
| POST /api/prospect/destinations | { commodity } ou { productId } — destinos com evidência oficial de comércio DO PRODUTO com o Brasil (MDIC: exportações do Brasil; Comtrade: importações declaradas com origem Brasil), pelas classificações verificadas e todas as subposições; cada país indica o produto que o fundamenta, fonte e período, e se há conector de empresas. Estados: ready, checking ("Verificando mercados compradores"), none_valid, none_incomplete (com motivos e nova tentativa). Refaz resumos do R2, pede a atualização de destino vencido (política de Administrador, R12.15) e classifica produto sem código sob a política. Nunca devolve todos os países. |
| POST /api/prospect/destinations { recover: true } | "Tentar de novo" com recuperação concreta: retoma a fila (jobs devidos e leases vencidos), refaz resumos dos dados guardados e pede de novo, pelo fluxo R12.15, os países cuja última consulta falhou (até 3 por vez, um por país por dia); devolve o que foi feito. Antes de responder, a rota prepara os pré-requisitos sob a política: política delimitada da autorização escrita (se não houver nenhuma e nenhuma revogada), classificação documental e rotina mensal (base sem lista ou dia de atualização alcançado), com os limites existentes. |
| POST /api/prospect/policy/prepare | Chamado pela tela ao abrir: devolve a política vigente ou a prepara a partir da autorização escrita (automação, sem clique de pessoa). Estados: ready, prepared, revoked (continua revogada), not_authorized, failed (com o motivo). |
| POST /api/prospect/characteristic | { productId, key, value } — característica do produto que muda a classificação, respondida fora de uma prospecção; destrava as prospecções paradas na mesma pergunta. |
| POST /api/prospect/jobs (internacional) | Recusa (422 destination_not_eligible) país sem evidência oficial de comércio do produto com o Brasil; guarda a evidência do início. Pesquisas existentes e o histórico não mudam. |
| POST /api/companies/:id/relations | { productId, unit?, evidence?, channels?, profile? } — empresa já cadastrada encontrada de novo (importação de lote, outra commodity): acrescenta só o que falta para o produto (unidade, evidências, canal, relação), sem duplicar nem substituir; não cria pessoas. |
| POST /api/contacts/:id/products | { productId, role, sourceLabel, sourceUrl? } — a pessoa responde também por este produto (papel próprio, com fonte); repetido → 409. |
| GET /api/rounds/:id/existing | Empresas já cadastradas com atividade compatível com a commodity da rodada, no raio, ainda sem relação com o produto (só leitura). |
| GET /api/companies/decisors?ids=&productId= | Com productId, só conta como decisor quem está vinculado ao produto; os demais aparecem como "responde por outro produto" ou "produto não informado". |
| GET /api/prospect/connectors | Inventário completo dos conectores e quando cada um se aplica (só Administrador). |
| POST /api/sources/applicable | Fontes aplicáveis: { market: "national", segments } → items e config da rodada; { market: "international", iso2, productId } → items. Mesma regra do motor e das telas. |
| GET /api/prospect/coverage | Fontes aplicáveis à escolha (market + productId, + iso2 no internacional): só as do país, da commodity e dos segmentos; pertinente sem condição de rodar vem `pending` com nota; inclui a situação dos indicadores do país (pronto, vencido, aguardando geração, processando, aguardando limite, falha, sem fonte, não gerado). Não esconde país. |
| GET/POST /api/prospect/jobs | Prospecções; criar com market, productId e local (nacional: region, municipality, radius; internacional: iso3). Executa em segundo plano (fila e cron). |
| GET /api/prospect/jobs/:id; POST …/pause, …/resume, …/cancel, …/skip-browser, …/browser-osm, …/run | Andamento, etapas e registro; controles da pessoa; resposta do mapa obtida pelo navegador; execução imediata (diagnóstico). |
| GET /api/round-catalog | Fontes das rodadas (o que fazem, limites, regra por segmento) e segmentos sugeridos por commodity. Só leitura. |
| GET /api/geo/regions?country= | Estados com municípios na base oficial (só BR); fora do Brasil, `supported:false` e a limitação em texto. |
| GET /api/geo/municipalities?uf=&q= | Municípios oficiais (código IBGE, nome, UF) por estado e trecho do nome; sem estado, exige 3 letras. Só leitura. |

Perfis operacionais: admin, commercial_manager, seller_analyst. Auditor_viewer consulta e não altera. Parâmetros só admin; exceções/qualificação/declarações gestor ou admin. `finalBuyerRequired` é condição comercial da demanda: alterar exige gestor/admin e `conditionReason`.

Campanhas, fichas e mensagens planejadas não devem ser confundidas: não há endpoints de envio, ficha, pesquisa automatizada, geocodificação ou lista mensal nesta fundação. Os consumidores futuros devem aplicar os contratos atuais de autenticação, pausa, supressão, revisões e auditoria.

## Acréscimos de 2026-10-09 (não publicados)

| Rota | Contrato |
| --- | --- |
| GET /api/compliance/t11?scope=br_email_automatic | Admin, gestor e auditor: histórico, decisão vigente (`pending` sem registro) e evidências exigidas. |
| POST /api/compliance/t11 | Só admin; só `br_email_automatic`. `decision` validated/revoked, `responsible`, `decidedOn` (não futura), `basis`, `confirm: true` e `evidence[]` (`kind`, `reference`, `sha256`). Validar exige decisions, legal_basis, transfer_mechanism, incident_register e erasure_test. Só inclusão: revogação é linha nova. Não libera canal, campanha nem ficha. |
| PUT /api/parameters/email_copy_to | Admin, escopo `email`: `{"enabled":true,"address":"…","contractRef":"…"}` ou `{"enabled":false}`. Cópia interna separada (D5-a). |
| POST /api/bridge/claim | Ponte: corpo `{ copyAllow: [...] }`; com cópia ligada e endereço fora da lista, devolve `copy_target_not_allowed` sem reservar. |
| POST /api/bridge/copy-claim · /api/bridge/copy-result | Ponte: próxima cópia de passo aceito (sem link de descadastro do prospect, Message-ID determinístico) e resultado idempotente (accepted/temporary/permanent/indeterminate). Lease vencido vira indeterminado. |

## Acréscimos de 2026-11-17 — diretrizes da franquia e ofertas (não publicados)

| Rota | Contrato |
| --- | --- |
| GET /api/guidelines | Diretrizes da franquia (planilha de 12/11/2026): 13 perfis por produto e mercado, abas recebidas, pendências (01 Açúcar MI e 11 Soja EX), países com decisão de compliance e fontes proibidas. Só leitura; orienta a busca, não autoriza operação. |
| GET/POST /api/offers; GET /api/offers/:id | Oferta da EAG (ficha de diretrizes): `code` (ex.: EAG-MILHO-001), `productId`, `guidelineKey`, `market`, `authorizedRegions`/`excludedRegions` (`country` ISO-2, `uf`, `municipality` IBGE), `minLot` (`value`+`unit` t/kg/sc60/L/m3/container ou só `raw` pendente), `payment` (`approved`+`terms` ou `pending`+`raw`), `credit`, `logistics`, `documents`, `regulatoryRequirements`, `excludedBuyers`, `equivalences`, `validUntil`. Criar: perfis operacionais (gestor, admin, vendedor); `validatedByName`/`validatedAt` no cadastro são recusados (`validation_is_separate_action`). Cada POST com o mesmo código cria nova versão imutável; nada é presumido. GET aceita `productId` e `market` e lista todas as versões com a situação de hoje (`status.mode`, `reasons`, `gaps`). |
| POST /api/offers/:id/validate | Só gestor ou admin. `confirm: true`, `responsibleName`, `basis`. Grava usuário, papel e data (registro imutável, uma validação por versão); recusa oferta sem produto, mercado, região autorizada ou vigência válida. Sem validação, vencida ou incompleta, a oferta só serve para inteligência de mercado. |
| GET /api/offers/focus?productId=&market=&offerId= | Polos e países da diretriz em ordem de foco (principal, complementar), municípios resolvidos no IBGE, áreas como texto, e o que a oferta autoriza ou exclui. Só leitura. |
| POST /api/prospect/jobs (`offerId`) | Opcional. Confere produto, mercado e destino autorizado/excluído antes de qualquer consulta externa (`offer_region_not_authorized`, `offer_region_excluded`). Guarda `input.offer` (id, código, versão, hash) e `input.mode`; a rodada recebe a mesma referência. Sem oferta (ou sem validação), `market_intelligence`. GET da prospecção traz `fit` (última avaliação de cada empresa, situação atual da oferta). |
| POST/PUT /api/rounds (`config.offer`) | Opcional `{ id, version? }`: conferida (produto da rodada, versão, destino autorizado) e guardada como `{ id, code, version, contentHash, guidelineKey }` com `mode`; sem oferta, `mode: market_intelligence` e a diretriz do produto. O cadastro direto (`/register`, fora da prospecção) devolve `fit` com a avaliação de cada empresa nessa versão e grava o papel comercial pela classificação da rodada. |
| POST /api/companies/:id/units/:unitId/receiving | Perfis operacionais. `source` obrigatória; marca a unidade de recebimento (auditoria). A matriz não substitui a unidade. |
| GET /api/companies/:id/offer-assessments | Última avaliação da empresa em cada oferta e diretriz. Só leitura. |
| POST /api/offer-assessments | Avaliação de uma empresa para uma versão de oferta (`offerId`), para a versão guardada numa prospecção (`jobId`) ou só pela diretriz (`guidelineKey`). Fatos do cadastro são lidos pelo sistema; o informado soma ao já informado para a mesma oferta. Ponto e produto confirmado exigem `evidenceId` (evidência válida da própria empresa e da commodity); URL ou texto sozinhos viram indício. Grava só quando o conteúdo muda. `companyId`, `unitId` (unidade de recebimento) ou `facts.unit`, `facts` (product, volume, payment, logistics, regulatory, com `status` e `source`), `qualification`, `criteria` (7 critérios da franquia), `decisionPath`. Devolve filtros (compatível/incompatível/não confirmado), pontuação mínima–máxima, prioridade A/B/C, estágio, nível de acesso e funções de decisão. Imutável; `contactAuthorized` sempre falso. B2Brazil recusado como fonte. |
| GET /api/offers/:id/report · GET /api/guidelines/:key/report | Relatórios da franquia sobre a última avaliação de cada empresa: perfil de comprador, empresas, até 5 melhores, até 3 para abordagem (só recomendáveis) e descartadas com motivo. Não preenche nem apaga lista. |
