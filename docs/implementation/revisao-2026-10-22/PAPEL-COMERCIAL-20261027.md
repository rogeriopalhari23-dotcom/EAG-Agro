# Papel comercial: importadores, traders e distribuidores no fluxo automático (27/10/2026)

Continuação de `81bf7ec`. Ambiente local e isolado, fontes gratuitas, sem chave da Brave, sem publicação, produção, exploração contínua ou contato.

## 1. Onde a informação se perdia

Na comparação de 23/10, o diretório alemão rendeu 11 traders. Na avaliação automática de 24/10, nenhum (111 candidatas, todas "processor"). O caminho fonte → extração → candidata → segmento → empresa tinha quatro perdas:

1. **Motor sem a validação do diretório.** A prospecção automática descobria os membros do Kaffeeverband, gravados como `processor` por padrão, e aceitava todos sem chamar a validação de perfil. Só a tela manual fazia isso.
   - Nos arquivos preservados de 24/10, nenhuma das 53 candidatas do diretório tem `validatedAt`.
   - As 44 aceitas viraram "possível consumidora final".
2. **Validação só para candidata nova.** A atualização exigia `status='new'`. Depois do aceite, o papel não podia mais ser corrigido.
3. **Um papel por empresa.** O classificador do diretório devolvia um papel só. A torrefação que também importa virava apenas "processor", e o importador ficava sem registro.
4. **O papel estava no site, não no diretório.**
   - Em 23/10, 26 dos 50 perfis vieram sem texto. Os 11 traders da comparação saíram do site da própria empresa.
   - O fluxo automático só lia o aviso legal (Impressum), para contatos.
   - Nos registros oficiais (França e Noruega), o motor pedia só o grupo de processamento e nunca o de atacado (NACE 46).

## 2. Correção

- **Taxonomia única** (`src/commercial-roles.js`), igual para todo o Compass:
  - papéis: consumidor/processador, importador, trader/comercializadora, distribuidor/atacadista e desconhecido;
  - vários papéis por empresa, cada um com o próprio fundamento: fonte, trecho e data;
  - estados: atividade declarada, indício e conflito;
  - o sinal vale só para a commodity dele. O de outra commodity aparece como "em outra commodity" e não conta;
  - declaração genérica, sem a commodity, é indício;
  - sinal positivo e negativo para o mesmo papel é conflito: não conta e vai para revisão;
  - a mesma empresa em várias fontes tem o papel uma vez.
- **Leitura por frase** (`src/role-signals.js`), sem LLM:
  - nome da empresa (inclusive o curto), domínio, e-mail, menu e título saem antes da leitura;
  - termo do papel sem a commodity e sem primeira pessoa não gera sinal;
  - fornecedor ou cliente citado ("aus dem Großhandel", "für den Rohkaffeehandel") não é papel;
  - negação vale só na oração, e "nicht nur" soma em vez de negar;
  - ser cooperativa não decide o papel.
- **Radar Internacional** (`src/discovery.js`):
  - sinais da fonte na candidata (`roles_json`, migração 0051): atividade do registro ou do mapa como indício, perfil do diretório e site da própria empresa;
  - nova rota `POST /api/foreign-searches/:id/discovery/roles`: lê o site uma vez por site e commodity, em lote, com cache de 90 dias (7 se o site não responde);
  - a validação do diretório agora também corrige candidatas já aceitas;
  - os papéis vão para a empresa (`company_commercial_roles`).
  - O perfil comprador criado por automação acompanha o papel; o mapeamento está na tabela abaixo.
  - O perfil confirmado, com evidência, com exceção registrada ou decidido por pessoa não muda.
- **Prospecção automática** (`src/prospect/engine.js`):
  - antes do aceite, lê os perfis do diretório e os sites, em lotes e com retomada;
  - nos registros oficiais com regra de atacado, pede também esse grupo;
  - tudo em fontes gratuitas, sem busca web.
- **Busca complementar por segmento** (`src/web-discovery.js`):
  - a lacuna conta quem tem o papel com fundamento;
  - torrefação não preenche o segmento de importadores;
  - a empresa de dois papéis conta uma vez em cada segmento;
  - orçamento, limites e Brave sem mudança.
- **Rodadas** (`src/rodada/qualify.js`, `coverage.js`):
  - tipo de evidência `import`;
  - `assessment.roles` pela mesma regra;
  - evidência marcada com outra commodity não entra;
  - o segmento de comércio aceita importador.
- **Reaproveitamento de empresas** (`src/compatibility.js`):
  - o papel registrado na mesma commodity é motivo para investigar, com o trader separado;
  - o de outra commodity não torna a empresa compatível.
- **Tela:**
  - etiquetas por papel com o estado da evidência, na descoberta e no resumo da empresa;
  - "Fundamento do papel comercial" recolhido;
  - contagem por papel;
  - filtro por papel, mais de um papel, desconhecido e em revisão;
  - nenhuma pergunta nova ao usuário.

**Prioridade e elegibilidade não mudam.** O mapeamento para o perfil antigo mantém a regra aprovada:

| Papéis | Perfil antigo | Efeito |
|---|---|---|
| Com uso da commodity | Possível consumidora final | Mesmo se também importa |
| Só comércio | Trader/distribuidor | Classificação à parte (K3); ficha só com exceção registrada |
| Desconhecido | Perfil não confirmado | — |

Papel não confirma compra, importação do Brasil nem decisor. T11, sanções, supressões, fichas, aprovações e regras de envio ficam como estavam.

## 3. Amostra real (Café–Alemanha)

**Critério**, fixado antes da consulta em `selecionar.mjs` (pasta local `%LOCALAPPDATA%\eag-compass-papel-20261027\`, fora do Git):
- universo: 44 candidatas do diretório aceitas e com site na avaliação de 24/10;
- até 4 das 14 que a comparação de 23/10 chamou de trader, em ordem de nome;
- depois as demais, até 6.

**Consultas:** só as 6 empresas da amostra, em fontes públicas gratuitas.

| Leitura | Perfis do diretório | Páginas de site | Para quê |
|---|---|---|---|
| 1ª | 6 | 15 | Regra inicial |
| 2ª | 6 | 15 | Regra endurecida; textos guardados localmente |
| 3ª | 0 | 0 | Mesmo resultado, só com o texto guardado |

A 1ª leitura mostrou dois trechos de título e menu tomados como papel ("[nome curto da empresa] – Dein Rohkaffeehandel STARTSEITE…"). Isso equivale a classificar por nome ou palavra solta. A regra foi endurecida e os dois casos viraram teste simulado.

Os 6 perfis do diretório vieram sem texto. O papel saiu só do site da própria empresa, lido em 27/10/2026:

| # | Papel anterior (24/10, automático) | Comparação 23/10 | Papel resultante | Fundamento | Desconhecido |
|---|---|---|---|---|---|
| 1 | processor | trader | desconhecido | site abriu, sem frase de papel | papel, compra, importação |
| 2 | processor | trader | importador + trader (declarados) | site: "Wir importieren Euren Kaffee im Rohzustand…"; "…Erfahrungen im Handel von Rohkaffee…" | compra atual, origem Brasil, decisor |
| 3 | processor | trader | desconhecido | site redireciona para outro domínio (recusado por segurança) | papel, compra, importação |
| 4 | processor | trader | trader (declarado) | site: "We are a social green coffee trading company from the coffee capital Hamburg." | importação própria, origem, decisor |
| 5 | processor | final | consumidor/processador (declarado) | site: "…ist eine kleine Rösterei mit Cafébetrieb in Hannover."; "…rösten wir den Großteil unseres Angebotes." | importação, compra de terceiros |
| 6 | processor | final | consumidor/processador (declarado) | site: "…Kaffees aus unserer Rösterei…" | importação, compra de terceiros |

**Resultado:**
- 2 dos 4 que a comparação chamou de trader passam a ter papel de comércio com fundamento;
- os outros 2 ficam desconhecidos, por falta de evidência;
- as 2 torrefações continuam consumidoras;
- nenhum conflito nesta amostra;
- nada foi forçado. Os 2 desconhecidos são limite de evidência, não descarte.

A amostra é pequena e não mede a cobertura do diretório nem a da Alemanha.

## 4. Testes

- **Simulados:**
  - `tests/papel-comercial.test.mjs`, com 4 testes: ausência de evidência, papéis múltiplos, conflito, repetição entre fontes, outra commodity, nome, domínio, menu e palavra solta, negação, fornecedor, aceite antes da leitura, reexecução sem nova consulta, reaproveitamento em outra commodity, Rodadas e bloqueios comerciais intactos;
  - `tests/prospeccao.test.mjs`: o motor lê perfil e site antes do aceite.
- **Suíte completa com a ponte:** 666 + 2 + 37, 0 falhas.
- **Navegador (Edge, uma prévia em memória, encerrada):** `tests/ui-papel-comercial.mjs` OK em 1440 e 390 px; `ui-radar-identidade` e `ui-smoke` OK.

## 5. Contagens de Goiás (só arquivos preservados)

- **285 × 277.** A rodada de 24/10 tem 285 estabelecimentos consolidados:
  - 277 vieram da importação do arquivo do SIPEAGRO (276 só dela, mais 1 que também recebeu a fonte assistida e absorveu a chave provisória);
  - 8 vieram só do mapa colaborativo: 9 objetos do mapa, dos quais 2 com o mesmo nome e município formaram um estabelecimento.
  - A conciliação de 24/10 filtrou as unidades com origem na importação do SIPEAGRO (`intake` com `import`), porque só elas têm registro do MAPA para cruzar com a lista. Daí 277.
- **Linhas brutas: 600, não 420.** O log preservado (`sipeagro-importacao.json`) soma 600 candidatas adicionadas (180 + 181 + 178 + 61), das 1.554 linhas de GO.
  - O relatório de 24/10 dizia 420: divergência comprovada, corrigida em `AVALIACAO-REAL-20261024.md`.
  - O log não detalha 272 das 1.554 linhas: 1.282 ficam explicadas, com 600 adicionadas, 93 fora da área, 101 inativas, 487 sem regra e 1 com CPF. Isso fica registrado como limite, sem estimativa.

## 6. Limitações

- O site é a fonte principal quando o diretório vem vazio.
  - Site que não abre, redireciona para outro domínio ou não descreve a atividade deixa o papel desconhecido.
  - Busca web não é usada para isso.
- Regras por frase em alemão, inglês, português, espanhol, francês e italiano. Outras línguas ficam desconhecidas.
- O menu é reconhecido por 5 ou mais palavras com inicial maiúscula seguidas. Título curto pode escapar; nos testes e na amostra, não escapou.
- O registro oficial de atacado (NACE 46) existe só para França e Noruega no Compass.
- Identificar trader não o torna prioritário nem qualificado. Nada aqui prova compra atual, importação do Brasil ou poder de decisão.
