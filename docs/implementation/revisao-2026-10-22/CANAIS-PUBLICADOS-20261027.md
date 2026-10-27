# Canais corporativos publicados fora da Alemanha (27/10/2026)

Continuação de `9726073`. Ambiente local e isolado, fontes gratuitas, sem Brave, sem envio, publicação, produção, exploração contínua ou contato.

## 1. Antes

- **Exterior:** o canal da empresa só era extraído do aviso legal obrigatório, que existe em DE, AT, CH e LI. Na Itália, na Espanha e no Chile, a avaliação de 24/10 não extraiu nenhum canal: `contactEvidence` estava vazio em todas as candidatas desses pares.
- **Nacional:** o site que publica o CNPJ era lido e o e-mail genérico ia direto para os canais registrados da empresa. Não havia finalidade, telefone, página de contato nem pendência quando a leitura falhava.
- **Idioma:** a tela mostrava o termo alemão do aviso legal, o cargo como estava na fonte (em alemão) e um motivo de descarte com a palavra alemã encontrada.

## 2. Correção

### Regra única

`src/channel-extraction.js`, para os dois mercados.

- **Páginas lidas:** a inicial e até 3 páginas pertinentes do mesmo domínio (contato, compras, aviso legal, quem somos).
- **Leitor:** o seguro que já existia, com endereço público e redirecionamento só no mesmo domínio. Respeita o robots.txt.
- **O que extrai:**
  - e-mail do próprio domínio;
  - telefone visível;
  - página de contato;
  - formulário de contato (nunca preenchido).
- **Finalidade:** vem do endereço ou do rótulo imediatamente antes do canal.
  - Compras só com indicação expressa.
  - Imprensa, recrutamento, privacidade, suporte, financeiro e técnico ficam marcados como não comerciais.
- **Fica de fora:**
  - e-mail de outro domínio, tratado como outra entidade;
  - e-mail com nome de pessoa;
  - fax;
  - link `tel:` sem número visível.
- **Falha de leitura:** vira pendência concreta. Os casos são site indisponível, recusa (HTTP 403/429), robots.txt, conteúdo que depende de JavaScript e redirecionamento para outro domínio.
- **Nada é deduzido:** sem e-mail publicado, nenhum canal é criado.

### Gravação

`src/company-channels.js`, migração 0052.

- **O que fica em cada canal:** empresa, unidade (nula quando a fonte não indica), tipo, finalidade, resumo da finalidade em português com o idioma da fonte, URL e data.
- **Prazo da leitura:** 90 dias; quando falha, 7 dias. A reexecução não consulta de novo nem duplica.
- **Canal que sumiu do site:** fica no histórico como "não encontrado na última leitura".
- **Site oficial:** o registrado na empresa, desde que não seja mapa, diretório ou rede social. No nacional, o site que publica o mesmo CNPJ vira o site da empresa quando ela ainda não tem um.
- **Site compartilhado entre empresas cadastradas** (grupo, filiais): nenhum canal é atribuído; fica uma pendência de revisão.
- **Canais registrados** (`contacts`): não são substituídos. Quando a leitura completa do site não os encontra, a divergência aparece para conferência.
- **Garantias:**
  - nada é enviado, validado ou transformado em contato;
  - o aviso diz que o canal publicado não é validado para envio, não identifica o decisor e não comprova que atende à commodity.

### Fluxo automático e tela

- **Fluxo:** a etapa de evidências do motor faz a leitura nos dois mercados, em lotes com retomada. Cobre as empresas da busca, as cadastradas pela rodada e as já cadastradas reaproveitadas.
- **Rotas novas:**
  - `GET /api/companies/:id/channels`;
  - `POST /api/companies/:id/channels/research`;
  - `POST /api/channels/research-batch`.
- **Tela** (cartão do Radar e painel da empresa):
  - uma etiqueta de situação: canal de compras publicado, canal geral, nenhum canal localizado, consulta incompleta ou indisponível, ou canais ainda não pesquisados;
  - etiqueta à parte para pessoa identificada;
  - fonte e finalidade em detalhes;
  - canais não comerciais recolhidos.
  - Falha de leitura não aparece mais como "sem contato".

### Idioma

- **Textos novos:** finalidades, tipos e situações em português, com inglês e espanhol nas finalidades.
- **Termos alemães trocados na tela:**
  - "aviso legal" no lugar do termo alemão;
  - cargo do aviso legal traduzido na exibição ("representante legal", "diretor(a)-geral"), com a marca "cargo traduzido do aviso legal";
  - motivo do descarte do diretório em português;
  - exemplo do formulário com "contato@".
- **Registros antigos:** não foram reescritos. O texto da fonte continua gravado como foi lido.
- **Trechos de papel comercial:** aparecem como "trecho original da fonte", e não como tradução.

## 3. Verificação real

**Critério**, fixado antes da consulta em `selecionar.mjs` (pasta local `%LOCALAPPDATA%\eag-compass-canais-20261027\`, fora do Git):
- empresas aceitas em 24/10 com site que passa na regra de site oficial;
- Itália, Espanha e Chile, até 2 por país, em ordem de nome;
- mais 1 empresa alemã como regressão.

O Chile não tinha nenhuma empresa com site oficial utilizável (0 de 1), e a amostra não foi completada à força.

**Consultas:**
- 21 requisições, todas às empresas da amostra: 20 na 1ª leitura e 1 na 2ª, para a página de contato que a regra inicial não reconhecia;
- a 3ª execução usou só as respostas guardadas;
- nenhuma busca web, validação de e-mail, envio ou formulário.

**A 1ª leitura mostrou três defeitos reais**, corrigidos e cobertos por teste simulado:
- um rótulo distante ("Privacidad … Aviso Legal CONTACTO") classificava o e-mail geral como privacidade;
- um link `tel:` vazio de modelo era tomado como telefone;
- a página "contattaci" não era reconhecida como página de contato.

**Resultado:**

| # | País | Antes (24/10) | Depois | Finalidade e fonte | Intervenção restante |
|---|---|---|---|---|---|
| 1 | Itália | nenhum canal | consulta incompleta: o site recusou a leitura (HTTP 403) | — | Conferência manual do site ou outra fonte |
| 2 | Itália | nenhum canal | página de contato | canal geral, página de contato do site (resumo traduzido do italiano) | Formulário não reconhecido na página; e-mail não publicado |
| 3 | Espanha | nenhum canal | e-mail e página de contato | e-mail com finalidade não indicada; página de contato geral | Confirmar o setor responsável |
| 4 | Espanha | nenhum canal | e-mail, telefone, formulário e página de contato | canal geral (rótulo "contato" junto do e-mail); 2 endereços de outro domínio desconsiderados, um deles de provedor público | Nenhuma para o canal geral |
| 5 | Alemanha (regressão) | e-mail geral e telefone do aviso legal | os mesmos e-mail e telefone, mais um segundo e-mail geral | canal geral (resumo traduzido do alemão) | Nenhuma; sem perda em relação ao fluxo antigo |

- Nenhum canal de compras publicado na amostra.
- Nenhuma ambiguidade de grupo e nenhuma intervenção pedida pelo fluxo.
- A amostra é pequena e não mede cobertura.

## 4. Testes

- **Simulados:**
  - `tests/canais-publicados.test.mjs`, com 5 testes: finalidade, compras só expressa, não comerciais, canal de outra entidade, e-mail pessoal, ausência de canal, leitura incompleta (robots, 403, rede, JavaScript, redirecionamento), repetição sem duplicação, canal registrado preservado com divergência, site do grupo, falha posterior, lote nacional e idioma dos rótulos;
  - `tests/prospeccao.test.mjs`: a leitura de canais no motor;
  - `tests/people.test.mjs`: rótulo em português.
- **Suíte completa com a ponte:** 671 + 2 + 37, 0 falhas.
- **Navegador (Edge, uma prévia em memória por teste, encerrada):** `tests/ui-canais.mjs` OK em 1440 e 390 px. `ui-papel-comercial` e `ui-smoke` também OK.

## 5. Migração e limitações

- **Migração 0052** (`company_channels`, `channel_research`): aplicada só no banco local dos testes. Em produção, só com decisão de publicar.
- **O que fica sem canal ou incompleto:**
  - site em JavaScript, bloqueado ou fora do ar fica como pendência;
  - formulário montado por script não é reconhecido.
- **Provedor público:** e-mail de provedor público (gmail etc.) usado pela própria empresa fica fora, como outro domínio. É uma escolha conservadora, que pode esconder o único e-mail de empresa pequena.
- **Telefone:** só conta com rótulo de telefone ou link `tel:` visível. Número solto no texto não é lido.
- **Idiomas da finalidade:** alemão, inglês, português, espanhol, italiano, francês e neerlandês. Outras línguas ficam como "finalidade não indicada".
- **Cargo:** a tradução existe só para os cargos do aviso legal alemão. Cargo informado manualmente em outro idioma aparece como foi digitado.
- **Antes da busca de decisores:** canal publicado não é validado para envio e não identifica decisor. T11, sanções, supressões, fichas, aprovações e regras de envio ficam como estavam.
