# Responsáveis por compras (27/10/2026)

Continuação de `a0475a9`. Ambiente local e isolado, fontes gratuitas, sem Brave, login, consulta paga, publicação, produção, exploração contínua ou contato.

## 1. O que ficou automático e o que continua assistido

| | Fonte | Como |
|---|---|---|
| **Executado pelo Compass** | Site oficial da empresa, em qualquer país | Página inicial e até 4 páginas do mesmo domínio: equipe, compras, contato, quem somos, aviso legal. Leitor seguro e robots.txt |
| **Executado pelo Compass** | Aviso legal obrigatório (DE, AT, CH, LI) | Já existia; agora grava as dimensões abaixo |
| **Executado pelo Compass** | Quadro societário da Receita (Brasil, por CNPJ) | Já existia; agora grava as dimensões abaixo |
| **Pesquisa assistida, feita por você** | LinkedIn e busca web | Links montados pelo nome exato da empresa e pelas funções de compras no idioma do mercado, abertos por você. O que você confirmar entra como registro manual com fonte |

- **LinkedIn fora do automático:** não há meio permitido. A busca exige login, e o contrato do LinkedIn proíbe automação e extração.
- **Brave:** continua bloqueada.
- **Na tela e no registro do motor**, as duas modalidades aparecem separadas. Uma busca externa manual nunca é apresentada como funcionalidade da plataforma.

## 2. Regra

Regra em `src/person-extraction.js` e `src/buyer-research.js`.

- **Quem é lido:** só a pessoa com cargo publicado junto do nome, na mesma linha ou na vizinha.
  - Nome solto, assinatura ou depoimento não entram.
  - A descrição da pessoa logo abaixo do cargo serve só de **indício**.
  - Para cargo de outra área, a descrição só conta quando diz o papel ("como trader", "como comprador").
- **Evidência por dimensão** (migração 0053, `person_evidence`), cada uma com fonte, data e estado (sustentado pela fonte, indício, não confirmado, indício de vínculo encerrado, fontes divergentes):
  - **identidade e correspondência com a empresa:** página do domínio oficial, aviso legal ou registro;
  - **vínculo:** atual na data da fonte. "Ex-", "former" e "até 2021" são indício de vínculo encerrado. Quem sumiu de uma leitura completa fica como vínculo atual não confirmado, e o vínculo anterior continua no histórico;
  - **cargo e função:** normalizados em português, com inglês e espanhol (compras, gerente de compras, matérias-primas, importação, categoria, trader da commodity, direção, representante legal, outra área). Sem regra segura, "função não confirmada";
  - **relação com a commodity,** uma por commodity:
    - declarada na linha do cargo;
    - indício pela descrição ou por "matérias-primas";
    - outra categoria (informática, embalagens…) ou outra commodity: não vale;
    - sem categoria: alcance desconhecido;
  - **contato profissional:**
    - só o e-mail com o nome da pessoa, publicado junto dela; o geral da empresa nunca vira contato pessoal;
    - e-mail com o nome em outro domínio fica para revisão;
    - telefone no bloco da pessoa é indício (pode ser o da empresa).
- **Representante legal, sócio ou diretor:** a função de compras fica "não comprovada". O papel sugerido continua "decisor provisório", pela regra já aprovada da skill.
- **Autoridade comercial:** sempre "não confirmada", até verificação registrada. Não se exige declaração pública de poder de decisão.
- **Identidade:**
  - a mesma pessoa na mesma empresa é reaproveitada pelo nome exato, sem duplicar;
  - o mesmo nome em outra empresa cadastrada não é fundido e vai para conferência (homônimo ou mudança de empresa);
  - nome parecido não junta nada.
- **Commodities:** o fundamento de café não é copiado para milho. Cada commodity tem a própria linha.
- **Idioma:**
  - resumos, pendências e cargos em português, com marca de tradução quando a fonte é de outro idioma;
  - o texto original fica gravado só como fonte;
  - o cargo do aviso legal é traduzido só para quem veio dele; o resto usa a regra única.
- **Fluxo:**
  - a etapa de evidências do motor pesquisa em lotes de 5, com retomada: na busca internacional, nas empresas cadastradas pela rodada e nas reaproveitadas;
  - a mesma triagem de aderência e o mesmo prazo (180 dias) se aplicam;
  - empresas pesquisadas antes desta etapa recebem só a leitura do site, uma vez;
  - reabrir a tela não pesquisa nada, e o detalhe por empresa carrega só quando aberto.
- **Tela** (cartão do Radar e painel da empresa):
  - situação da empresa para a commodity da busca;
  - por pessoa: cargo normalizado, vínculo, cargo e função, relação com a commodity, contato profissional, pendências e itens para conferir;
  - fontes e histórico recolhidos.
  - Pessoa encontrada continua "a validar". Nada vira contato, ficha ou envio, e nenhuma campanha é criada.

## 3. Verificação real

**Critério**, fixado antes da consulta em `selecionar.mjs` (pasta local `%LOCALAPPDATA%\eag-compass-responsaveis-20261027\`, fora do Git):
- empresas aceitas em 24/10 com site oficial que respondeu nas leituras de 27/10;
- Itália e Espanha primeiro;
- na Alemanha, 1 empresa pequena (que se descreve assim no site) e 1 trader de café verde.

**Amostra:** 5 empresas, sem completar à força. Fontes: site oficial em todas e aviso legal nas alemãs.

**Consultas:**
- 9 requisições de rede, todas às empresas da amostra; o resto veio das respostas guardadas na etapa de canais;
- a última execução usou só o texto guardado;
- nenhuma busca web, LinkedIn, login ou fonte paga.

**Ajustes na regra a partir da 1ª leitura**, cobertos por teste simulado:
- o cargo "Coffee-Trader" não era reconhecido;
- a descrição de uma pessoa de contabilidade virava indício de compras;
- a descrição lida em outra página da mesma pessoa não era juntada.

**Resultado:**

| # | Mercado | Fontes | Pessoas | Função de compras | Commodity | Contato da pessoa |
|---|---|---|---|---|---|---|
| 1 | Itália (café) | site lido; nenhuma pessoa com cargo publicado | 0 | — | — | — |
| 2 | Espanha (milho) | site lido; nenhuma pessoa com cargo publicado | 0 | — | — | — |
| 3 | Espanha (milho) | site lido; nenhuma pessoa com cargo publicado | 0 | — | — | — |
| 4 | Alemanha, pequena (café) | site sem pessoa com cargo; aviso legal com representante | 1 representante legal | não comprovada | não comprovada | só o e-mail geral da empresa |
| 5 | Alemanha, trader (café) | página de equipe e aviso legal | 7 | 1 com cargo de trader da commodity; 2 com indício pela descrição (inclusive o diretor) | 1 declarada no cargo; 2 indícios | nenhum publicado por pessoa |

**Totais nas 5 empresas:**
- pessoa identificada em 2;
- vínculo sustentado pela fonte em 2;
- função de compras comprovada pelo cargo em 1;
- escopo da commodity conhecido (declarado) em 1;
- contato profissional da pessoa publicado em 0.

**Buscas inconclusivas e esforço manual:**
- as 3 empresas de fora da Alemanha e a pequena alemã ficaram sem pessoa de compras nas fontes automáticas;
- o próximo passo é a pesquisa assistida (LinkedIn e busca web pelos links da tela) ou a ficha de identificação pelo canal geral;
- na trader, falta confirmar com a própria empresa quem compra e o canal da pessoa;
- nenhuma autoridade comercial foi confirmada.

A amostra é pequena e não mede cobertura.

## 4. Testes

- **Simulados:**
  - `tests/responsaveis-compras.test.mjs`, com 3 testes: cargos em seis idiomas, compras de outra categoria e de outra commodity, representante legal e diretor sem função de compras, vínculo encerrado, e-mail pessoal × geral × outro domínio, trader e descrição como indício, duas commodities com fundamento próprio, vínculo antigo preservado no histórico, homônimo em outra empresa, fontes conflitantes, reexecução sem consulta nem duplicação, idioma e bloqueios;
  - `tests/prospeccao.test.mjs`: o motor;
  - `tests/people.test.mjs`: contagens de requisição atualizadas para a leitura do site.
- **Suíte completa com a ponte:** 674 + 2 + 37, 0 falhas.
- **Navegador (Edge, uma prévia em memória por teste, encerrada):** `tests/ui-responsaveis.mjs` OK em 1440 e 390 px. `ui-canais`, `ui-papel-comercial` e `ui-smoke` também OK.
- **Ajuste de tela feito pelo teste:** a etiqueta longa passou a quebrar linha, em vez de estourar a largura no celular.

## 5. Migração e limitações

- **Migração 0053** (`person_evidence`): aplicada só no banco local dos testes. Em produção, só com decisão de publicar.
- **Site:** equipe montada por JavaScript, em imagem ou em PDF não é lida.
- **Ordem dos nomes:** nomes com ordem incomum (sobrenome antes) ou com uma palavra só não são reconhecidos.
- **Idiomas dos cargos:** alemão, inglês, português, espanhol, italiano, francês e neerlandês. Fora disso, a função fica não confirmada.
- **Registros oficiais de dirigentes** (França, Noruega) e fontes profissionais públicas além do site: não integrados nesta etapa.
- **Limite por empresa:** 5 pessoas quando há compras (3 sem). Equipes grandes podem ficar parcialmente lidas.
- **Nada aqui libera contato:** T11, sanções, supressões, fichas, aprovações e regras de envio continuam valendo.
