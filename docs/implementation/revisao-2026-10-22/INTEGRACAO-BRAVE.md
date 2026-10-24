# Integração local da Brave como fonte complementar (23/10/2026)

Integração local, a partir da comparação de 23/10 (`COMPARACAO-GRATUITO-BRAVE.md`). Não houve publicação, mudança de produção, exploração contínua nem contato comercial. T11, supressões, sanções, aprovações e as regras de qualificação e contato seguem como estavam.

## Estado de fechamento (resumo único)

> **Atualização após a revisão independente (23/10, `REVISAO-INDEPENDENTE-8d6b889.md`):**
> - **Cadastro web:** exige o executor local (`ENVIRONMENT=local` e `WEB_SEARCH_EXECUTOR=1`) e a confirmação explícita do armazenamento (`BRAVE_STORAGE_RIGHTS=confirmed` mais `BRAVE_STORAGE_REFERENCE`). Sem isso, registro em lote, revisão, pesquisa assistida e pessoa vindos da busca web ficam bloqueados, e a tela retira os controles. No modo real, o padrão é bloqueado. Por isso o domínio só é gravado depois dessa confirmação.
> - **Conferência dos sites:** aceita só HTTPS público; redirecionamentos ficam restritos ao mesmo domínio.
> - **País:** IVA, P.IVA e CIF isolados passam a indício; o endereço exige logradouro, número e formato postal.
> - **Diário de orçamento da prévia:** exclusivo, atômico e persistente.
> - **Suíte:** 641 + 2 + 37. A contagem abaixo vale até `8d6b889`.

**Implementado e testado localmente** no ramo `revisao-compass-20261022`, sem publicação:
- Busca web complementar por segmento comercial, só quando as fontes gratuitas deixam lacuna (seção 1).
- Orçamento reservado antes de cada chamada e executor único, que é a prévia local.
- Conferência automática do site da própria empresa:
  - país da entidade, só por registro oficial ou endereço da entidade (seção 2);
  - identificadores, com o registro de comércio alemão por tipo + tribunal + número (seção 3);
  - razão social, atividade e declarações próprias.
- Identidade determinística, com revisão humana só nas ambiguidades.
- Registro em lote das candidatas sem pendência.
- "Buscar perfis públicos" na tela da empresa.
- Interface no Radar Internacional, nas rodadas e na aba "Contatos e pessoas"; CSP sem atributo `style`; favicon.
- Comparação reproduzível por roteiro genérico.

**Verificações simuladas.** Nada saiu para a rede: Brave, fontes, sites (`.invalid`) e empresas fictícias.
- `tests/web-discovery.test.mjs`: 10 testes.
- `tests/comparacao.test.mjs`: 2 testes.
- Suíte completa no código final: 627 principais, 2 do Worker e 37 da ponte (com as dependências instaladas), sem falhas.
- Edge, na prévia de demonstração: Radar Internacional, rodada e perfis. Os únicos erros são os dois bloqueios provocados (seção 6).

**Verificações reais**, em 23/10, antes das revisões finais e pelo executor único: 2 consultas, com o consumo indo de 28 para 30 de 900. Uma rodada sem fonte gratuita aplicável trouxe 13 sites para conferir; uma busca de perfis não teve correspondência. Nada da resposta foi gravado. Nas revisões finais não houve consulta paga nova.

**Pendências externas:**
- **Direito de armazenamento do plano da Brave, inclusive do domínio.** O domínio obtido pela Brave **é gravado** como site da empresa (`companies.website`) quando uma candidata é registrada, depois de o Compass ler o próprio site. Os demais campos gravados vêm desse site. Título, descrição, link profundo e posição do resultado não são gravados. Se o plano não permitir guardar nem o domínio, é preciso desligar o registro a partir da busca web, que fica num único ponto (`persistForeign` e `roundWebRegister` em `src/web-discovery.js`). Confirmar no painel da conta ou com o suporte (searchapi-support@brave.com).
- **Uso fora da prévia local:** autorizar o segredo e a publicação, e decidir o orçamento por máquina.

## Estado em 24/10 (cobertura das Rodadas e limites persistentes)

**Implementado e testado localmente** (ramo `revisao-independente-8d6b889`, sem publicação):

- **Cobertura das Rodadas** (`src/rodada/coverage.js`): parte dos estabelecimentos consolidados na última execução e das decisões vigentes, não da contagem de candidatas.
  - Um estabelecimento só conta para o segmento quando, ao mesmo tempo:
    - pertence ao segmento;
    - não foi descartado;
    - não está fora da área;
    - não é trader nem revenda;
    - não está em conflito;
    - tem validação cadastral concluída;
    - tem atividade com evidência de origem;
    - tem site próprio válido para conferência. Página de mapa, registro ou diretório não conta como site.
  - Cada motivo de não contar aparece com o número de estabelecimentos e o próximo passo.
  - Cada empresa conta uma vez. Unidades da mesma raiz cadastral ficam separadas, mas somam uma empresa. Domínio compartilhado e nome parecido não juntam nada.
  - Candidatas novas, ainda não consolidadas, pedem a execução da rodada (`execution_first`, gratuita) e não inflam a cobertura. Depois da execução, as incompletas não bloqueiam: a lacuna fica liberada, com o motivo.
  - Compra comprovada aparece à parte. A autorização para contato não é avaliada pela cobertura.
- **Limites persistentes por contexto.**
  - As chaves passam a ser estáveis, pelo conteúdo e não pelo identificador do registro:
    - busca: país + produto + segmento;
    - rodada: país + commodity + produto + origem + raio + segmento;
    - empresa: país + identificador ou razão social normalizada.
  - Recriar a busca ou a rodada, por exemplo depois de reiniciar a prévia com o banco em memória, não zera o limite.
  - Na prévia real, o diário (`scripts/lib/brave-ledger.mjs`) é a fonte autoritativa (`env.WEB_BUDGET`):
    - total do mês e contexto são reservados juntos, sob o mesmo bloqueio e na mesma gravação atômica, antes da chamada;
    - chamada à Brave sem reserva é recusada;
    - reserva feita não é devolvida depois de falha, porque não se sabe se a chamada chegou ao provedor;
    - diário ausente ou corrompido gera um bloqueio 503 explícito, nada é consultado e nada é zerado.
  - O formato existente continua igual na raiz (`{"2026-10":30}`). Os contextos ficam em `_contextos`.
  - O teto de 900 consultas por mês e os limites por segmento (2) e por empresa (3) não mudaram.
  - Sem diário (testes e demonstração), o D1 usa as mesmas chaves estáveis.
- **Alcance:** um diário por máquina. Não coordena outra máquina nem outro diário que usem a mesma chave.

**Testes simulados.** Diários em arquivos temporários; o arquivo real de consumo não foi lido nem alterado.
- `tests/rodada-cobertura.test.mjs`, 5 testes:
  - duplicata entre fontes, unidades da mesma empresa e domínio compartilhado;
  - sem site, site privado, mapa e diretório;
  - validação pendente e inconclusiva;
  - descarte, fora da área, outro papel, conflito e atividade sem fonte;
  - segmentos diferentes;
  - candidata não consolidada;
  - rodada executada em banco isolado com Receita simulada e descarte.
- `tests/brave-limites-contexto.test.mjs`, 6 testes:
  - reinício, troca de mês e diário corrompido;
  - formato antigo;
  - concorrência e segundo executor;
  - chamada sem reserva;
  - falha sem devolução;
  - busca recriada com outro identificador;
  - lista de mercados intocada por falha ou resultado vazio da busca web.
- Suíte completa: 652 + 2 + 37, sem falhas.
- Edge: `ui-smoke`, `ui-rodadas`, `ui-listas`, `ui-web-permissions` e o novo `ui-rodada-cobertura` passaram.
  - O `ui-rodada-cobertura` confere na tela as empresas pertinentes, os motivos, a lacuna, compra e contato à parte, a candidata aguardando execução e as larguras de 390 e 1.440 px.
  - Uma falha única do `ui-smoke`, na captura de tela, ocorreu em 23/10. Não se reproduziu em 8 execuções seguintes e a causa não foi identificada.
- **Defeitos encontrados pela própria verificação na tela, e corrigidos:**
  - página do mapa contava como site da empresa;
  - o motivo da lacuna omitia as candidatas pertinentes vindas de outras entradas.

**Verificações reais:** nenhuma nova. Não houve consulta paga.

**Pendências externas:**
- direito de armazenamento do plano da Brave, inclusive do domínio;
- orçamento entre máquinas;
- uso fora da prévia local.

### Revisão de 24/10: papel por segmento e identidade do limite por empresa

- **Papel por segmento nas Rodadas.** A cobertura agora respeita o papel exigido pelo segmento: `segment.role` na configuração, com `trader`, `distributor`, `importer`, `reseller` ou `wholesaler` para comércio; sem papel declarado, vale consumo.
  - No segmento de consumo, trader ou revenda sem uso da commodity não conta.
  - No segmento de comércio, só conta quem tem evidência de comércio ou revenda.
  - Uma empresa com os dois fundamentos conta nos dois segmentos, uma vez em cada.
  - Antes, trader e revenda ficavam fora de todos os segmentos.
- **Radar Internacional.** A mesma empresa trazida por duas fontes conta uma vez no segmento: pelo cadastro aceito, pelo registro oficial ou, na falta deles, pelo site. É só contagem; nada é fundido.
- **Limite por empresa.** A chave segue as regras de identidade do cadastro:
  - com registro, país + tipo + número (CNPJ só com dígitos);
  - sem registro, a razão social exata, única por país (resumo SHA-256).
  - Nome normalizado e domínio não entram: "Alfa GmbH" e "Alfa AG" têm contadores próprios. Produto, commodity e segmento também não entram: o limite é da empresa.
  - Antes, a razão social normalizada fundia os contadores de nomes parecidos.
  - A limitação desta revisão (o contador recomeçava quando a empresa ganhava registro) foi corrigida em seguida; ver abaixo.
- **Testes:** `tests/cobertura-papel-e-empresa.test.mjs`, com 3 testes. Suíte 655 + 2 + 37. `ui-rodada-cobertura` passou no Edge.

### Revisão de 24/10: empresa que recebe registro e precedência de identidade na cobertura

- **Limite ao receber o registro oficial.**
  - Uma empresa com registro tem como chave o registro. A razão social exata do mesmo cadastro vira identificação antiga vinculada a ele.
  - O vínculo só nasce assim, pelo próprio cadastro (a mesma linha tem a razão social e o registro). Nome parecido, domínio compartilhado e grupo econômico não criam vínculo.
  - O consumo da empresa é a soma do registro e das identificações vinculadas. A nova reserva vai só para o registro; o histórico da razão social fica onde estava. Nada é transferido, zerado ou contado duas vezes.
  - No diário, o vínculo fica em `_vinculos` (`identificação antiga → registro`). É gravado na mesma escrita atômica da reserva, sob o mesmo bloqueio, e vale depois do reinício, mesmo que a empresa seja recriada com outra razão social e o mesmo registro.
  - No D1, a reserva é um único lote atômico que soma as linhas da empresa antes de incrementar.
  - **Conflito:** se a razão social já está vinculada a outro registro, a consulta é recusada com 409 `web_identity_conflict`, nada é reservado e a conciliação continua manual.
  - O total mensal e os limites por busca, rodada e segmento não mudam.
- **Cobertura do Radar Internacional: precedência de identidade.**
  - A identidade vem do cadastro aceito ou do registro oficial. Linhas que compartilham uma dessas chaves são a mesma empresa.
  - Empresas comprovadamente distintas contam separadas, mesmo com o site do grupo em comum.
  - O site só identifica quando não há identidade forte. Linha só com site compartilhado conta uma vez por site e nunca soma a uma empresa já identificada naquele site. As demais linhas ficam como `ambiguous`, com `identityNote`: identidade ambígua, ainda não contam como empresas distintas; próximo passo, conferir o registro oficial de cada uma, porque podem ser compradoras diferentes.
  - Ambiguidade não declara cobertura. Nada é fundido: unidades, papéis, comprovação de compra e decisores continuam por candidata e por commodity.
  - O aviso aparece na linha do segmento na tela do Radar.
- **Testes:** `tests/identidade-consumo-e-cobertura.test.mjs`, com 4 testes pelas rotas públicas e diário temporário. Os quatro falham no código de 2f392be. Cobrem empresa que recebe o registro com só o saldo restante, histórico nas duas identificações, reinício, chamadas simultâneas, conflito, empresas distintas no site do grupo, a mesma empresa em duas fontes e site compartilhado sem identidade.
- **Verificação final (24/10).**
  - **Sequência do limite** (limite 3 por empresa), conferida pela rota pública com diário temporário:
    1. 1ª e 2ª consultas sem registro: 200;
    2. o cadastro recebe o registro oficial;
    3. 3ª consulta: 200, usa o saldo restante;
    4. 4ª consulta: 429 `web_search_scope_limit`, sem chamar o provedor e sem alterar o diário;
    5. depois do reinício (banco novo, mesmo diário), a empresa recriada com o registro ou só com a razão social continua em 429.
  - No código anterior, era a 4ª consulta que passava (200): o registro abria cota nova. Na descrição de 3f8aca9, essa reprodução saiu como "a próxima consulta", o que estava impreciso.
  - **Reservas distintas:** cada reserva incrementa uma única chave, a do registro quando existe, e nunca as duas. O histórico de cada identificação corresponde a chamadas diferentes, por isso a soma não conta nada duas vezes. O diário confere isso: 2 na razão social, 1 no registro, total do mês +3.
  - **Tela do Radar Internacional** (`tests/ui-radar-identidade.mjs`, Edge, fora do `npm run check`). O roteiro abre a busca de empresas pelo caminho do usuário e lê a linha do segmento renderizada. Cenário: duas empresas com registros distintos no site do grupo, uma delas repetida por outra fonte, e cinco linhas só com o site.
    - A linha mostra "lacuna — só 2 candidata(s) pertinente(s) … (mínimo 5)", em vez de coberto.
    - Mostra o aviso das 5 ambíguas com o próximo passo.
    - O botão da busca complementar continua disponível.
    - Em 1440 e 390 px: fonte do aviso ≥ 12 px, nada sai da largura, sem rolagem horizontal e sem erros de JavaScript.
  - Durante a verificação, o teste de unidade da cobertura passava com o segmento bloqueado por "rode antes as fontes gratuitas". Agora os dois testes registram as duas fontes gratuitas como executadas e exigem lacuna explícita.

## 1. Quando a Brave complementa a pesquisa (regra única, por segmento)

**Segmentos por família de produto** (`src/commodity-vocab.js`), nunca por país ou pelos pares testados:

| Família | Segmentos |
|---|---|
| Café | torrefações; importadores e traders de café verde |
| Açúcar | indústrias de alimentos e bebidas; importadores e atacadistas |
| Milho e sorgo | fábricas de ração; amido e moagem; destilarias; importadores e atacadistas |
| Farelos e coprodutos | fábricas de ração; importadores e atacadistas |
| Demais | consumidoras/processadoras; importadores e atacadistas |

Nas rodadas, valem os segmentos da própria configuração.

**Avaliação de cada segmento**, na ordem; a primeira regra que se aplica decide:
1. Fonte gratuita que cobre o segmento e ainda não rodou: bloqueado.
2. Validação automática da fonte ainda pendente: bloqueado.
3. Pelo menos 5 candidatas pertinentes ao segmento: coberto.
   - Pertinente = mesmo papel, atividade reconhecida, site para conferir e não descartada.
4. Mesma consulta já feita com sucesso: bloqueado, porque o resultado não é guardado.
5. Nos demais casos, lacuna, com o motivo na tela.

Comprovar compra é etapa de qualificação: aparece à parte e nunca conta como cobertura.

Orçamento:
- reserva atômica antes de cada chamada, com teto de 900 por mês;
- 2 consultas por segmento no mês e 3 por empresa nos perfis;
- falha e retentativa consomem.

## 2. País da entidade

O país da entidade só é **confirmado** por um de dois caminhos (`entityCountry`, em `src/site-verification.js`):
- **identificador oficial do país:** IVA com o prefixo do país, P.IVA, CIF, RUT, CNPJ, ou registro de comércio alemão com tribunal;
- **endereço da própria entidade:** na página onde está a razão social, o trecho que vai do nome até o fim da frase. Esse trecho precisa ter o nome do país, o código postal no formato do país quando ele é conhecido, e nenhum outro país.

Os demais casos não confirmam:
- identificador ou endereço de outro país: **conflito**;
- domínio de topo ou menção ao país em qualquer parte do site (clientes, filiais, mercados atendidos): só **indício**;
- sem nenhum desses sinais: **não confirmado**.

Sem confirmação, a candidata vai para revisão e não entra sozinha como empresa daquele país. Na revisão, a decisão exige motivo.

Testado com quatro páginas:
- uma página que cita vários países e filiais: indício;
- uma entidade sediada na Áustria que entrega na Alemanha: conflito;
- um domínio `.de` com IVA austríaco: conflito;
- um endereço alemão logo depois da razão social: confirmado.

## 3. Identidade das empresas

| Situação | Decisão |
|---|---|
| Identificador nacional (IVA, P.IVA, CIF, RUT, CNPJ) igual no mesmo país | mesma empresa: só se acrescenta a relação com a commodity |
| Registro de comércio alemão com o mesmo tipo, tribunal e número | mesma empresa; razão social diferente vai para revisão, porque o nome só confere |
| Mesmo número em outro tribunal | outra empresa |
| Número sem tribunal na fonte | incompleto: não compara nada e não funde |
| Mesmo site com razão social ou identificador coincidente | mesma empresa |
| Mesmo site sem coincidência, de outro país ou de várias empresas | revisão |
| Razão social igual sem site ou identificador em comum | revisão |
| Nenhuma coincidência | empresa nova |

Uma empresa nova sem identificador nacional guarda o registro de comércio como "Tribunal Número", com o tipo. Cadastros existentes nunca são alterados: o teste confere razão social, identificador e site antes e depois. A relação com a commodity fica no nível da empresa, e a unidade compradora é definida na qualificação.

## 4. O que é gravado, e de onde vem cada dado

Da resposta da Brave, o Compass usa só o domínio. O link profundo do resultado nunca é aberto. Ao registrar uma candidata, o domínio é gravado como site da empresa. Essa é a pendência de armazenamento do resumo.

| Campo | Origem |
|---|---|
| Site (`website`) | Domínio que veio da Brave e foi aberto pelo Compass |
| Razão social e página de origem (`source_url`) | Texto do site com a forma jurídica. Na revisão, a razão social é informada pela pessoa |
| Identificador oficial e tipo | Página do site, com validação de dígitos quando há regra pública. Registro de comércio só com tribunal |
| Atividade (`activity_text`, `activity_source`) | Trecho do site, com a URL e a data |
| Perfil comprador | Classe "possível" pelo segmento; é indício |
| Condições | Sempre pendentes |
| Evidência | Declaração própria de compra ou importação no site, gravada como evidência pendente |
| Vínculo com a busca | Rótulo "Site da própria empresa, lido pelo Compass em DATA (domínio encontrado por busca web complementar)" |
| Consulta | Texto da consulta, país, idioma, contagem, custo e lacuna, em `foreign_search_sources` ou `round_source_calls`. Sem os resultados |
| Decisão de revisão | Na auditoria: quem decidiu, a decisão e o motivo |

**Nunca gravado:** título, descrição, link profundo e posição do resultado, nem a associação entre consulta e resultado.

**Pessoas:** nada vem pré-preenchido do resultado. A pessoa copia do perfil aberto o endereço, o nome e o cargo, e entra como contato a validar.

## 5. Automação e revisão por exceção

- **Sem clique da pessoa:** validação dos perfis do diretório, conferência dos sites, país da entidade, identidade e classificação.
- **Registro em lote:** um botão registra todas as candidatas sem pendência. O servidor lê os sites de novo e não aceita dados vindos do navegador.
- **Revisão humana** só para identidade ambígua, país não confirmado ou em conflito, atividade não reconhecida, razão social ausente e sinal de atividade não compradora.
- **Nada** confirma compra, importação do Brasil, GMO, vínculo ou poder de decisão, nem libera contato.

## 6. Verificações

**Contagem dos testes principais**, rastreável pelos commits:

| Momento | Total | Testes da busca web | O que mudou |
|---|---|---|---|
| Antes da integração (`b4052b9`) | 615 | 0 | — |
| `d79a9c7` + `85a0cf2` | 626 | 9 + 2 da comparação | Entrada da integração |
| `146c2de` | 624 | 7 + 2 | Reorganização com a mudança de critério (detalhe abaixo) |
| Fechamento | 627 | 10 + 2 | Restaurados os testes de custo, tipo e erro 402; acrescentados os de país da entidade e de registro de comércio |

Os 615 testes que já existiam antes da integração não mudaram.

Em `146c2de`, os 9 testes da busca web foram reorganizados assim:
- **Substituídos, porque o critério mudou:**
  - "lacuna... 10 candidatas" passou a ser "lacuna por segmento";
  - "resultado não é gravado" e "registro só pela página original" (endpoint manual retirado) viraram "conferência automática e registro em lote", que verifica no banco que nada do resultado foi gravado.
- **Agrupados:**
  - "orçamento" e "falha e retentativa" viraram um teste só;
  - "consulta para todas as commodities" foi para "segmentos por família".
- **Mantidos:** executor único, perfis e rodada.
- **Coberturas perdidas, agora restauradas:** o erro 402 (sem crédito) e a conferência de tipo, custo e chamadas da consulta registrada voltaram no teste "consulta registrada e falhas da Brave".

**Edge**, na prévia de demonstração, com dados marcados "(fictícia)" e sem rede:
- **Radar Internacional:**
  - lista mensal gerada e busca "Alemanha × café" aberta;
  - diretório e mapa oferecidos como fontes gratuitas; antes deles, busca web bloqueada;
  - 12 torrefações fictícias; o diretório falhou e a falha apareceu como falha;
  - torrefações cobertas e importadores com lacuna;
  - conferência: 1 sem pendência, 2 para revisar, 1 sem resposta;
  - registro em lote; decisões de revisão com motivo; nada do resultado gravado.
- **Rodada:** lacuna por segmento, conferência e registro pela pesquisa assistida.
- **Perfis:** contagens, incertezas e formulário sem pré-preenchimento; a pessoa entra a validar.
- **Erros:** o teste exige os dois bloqueios provocados, o diretório fora do ar na prévia (503 `source_unavailable`) e a decisão sem motivo (422 `invalid_field`). Qualquer outro erro HTTP, de script ou de CSP reprova.
- **CSP:** o estilo é aplicado pelo CSSOM e a política continua `style-src 'self'`. Favicon `public/favicon.svg`.

**Reais:** ver o resumo no topo.

## 7. Comparação reproduzível

- Roteiro: `scripts/comparar-gratuito-brave.mjs`.
- Regras: `scripts/lib/comparacao.mjs`, que reutiliza `src/site-verification.js`.
- Exemplo de pares, sem empresas: `scripts/comparacao/pares.exemplo.json`.
- O roteiro não chama a Brave. Recebe por arquivo externo os resultados já obtidos e a revisão manual.
- A pasta de saída fica fora do Git.
- O roteiro ainda usa o indício simples de país (domínio ou menção). Isso basta para a análise agregada, mas não serve para cadastro.

## 8. Limitações

- **Conferência por regra fixa:**
  - site só em JavaScript ou sem aviso legal cai em revisão;
  - a razão social depende da forma jurídica escrita na página;
  - o endereço precisa vir logo depois da razão social, até o fim da frase. Abreviações com ponto, como "Str.", cortam o trecho e mandam a candidata para revisão.
- **Pertinência:** depende da atividade informada pela fonte gratuita.
- **Unidade compradora:** é definida na qualificação.
- **Pendências externas:** as do resumo.
