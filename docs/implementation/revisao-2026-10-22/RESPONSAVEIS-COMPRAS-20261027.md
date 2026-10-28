# Responsáveis por compras (27/10/2026)

Continuação de `a0475a9`. Ambiente local e isolado, fontes gratuitas, sem Brave, login, consulta paga, publicação, produção, exploração contínua ou contato.

## 1. O que ficou automático e o que continua assistido

| | Fonte | Como |
|---|---|---|
| **Executado pelo Compass** | Site oficial da empresa, em qualquer país | Página inicial e até 4 páginas do mesmo domínio: equipe, compras, contato, quem somos, aviso legal. Leitor seguro e robots.txt |
| **Executado pelo Compass** | Aviso legal obrigatório (DE, AT, CH, LI) | Já existia; agora grava as dimensões abaixo |
| **Executado pelo Compass** | Quadro societário da Receita (Brasil, por CNPJ) | Já existia; agora grava as dimensões abaixo |
| **Pesquisa assistida, fora do fluxo automático** | LinkedIn e busca web | Links montados pelo nome exato da empresa e pelas funções de compras no idioma do mercado. Quem abre é uma pessoa ou um agente com ferramenta permitida e autorização vigente, e essa intervenção fica identificada no resultado. O que for confirmado entra como registro manual com fonte |
| **Indisponível no Compass** | Integração com o LinkedIn | O projeto não tem acesso autorizado ao LinkedIn (sem API contratada). Automação e extração são vedadas pelo contrato de uso do LinkedIn, e nada é consultado lá automaticamente |
| **Indisponível no Compass** | Busca web complementar (Brave) | Bloqueada pela decisão vigente sobre o direito de armazenamento |
| **Indisponível no Compass** | Bases pagas (registros aduaneiros, diretórios profissionais) | Sem contratação |

- **Revisão de 27/10:**
  - **LinkedIn:** nesta avaliação não houve nenhuma consulta ao LinkedIn, nem manual nem automática. A versão anterior deste relatório dizia que "a busca exige login". O correto é o que está acima: não há integração autorizada, e a automação é vedada. Perfis individuais podem estar públicos, mas não foram abertos aqui.
  - **Ferramentas do agente:** nesta sessão, o agente tem ferramentas de busca e leitura web que poderiam ajudar na pesquisa assistida. Elas não foram usadas nesta etapa. Se forem usadas, o resultado precisa dizer que foi ajuda do agente, não automação do Compass.
- **Na tela e no registro do motor**, as modalidades aparecem separadas: executado pelo Compass, pesquisa assistida e indisponível. Uma busca externa manual nunca é apresentada como funcionalidade da plataforma.

## 2. Regra

Regra em `src/person-extraction.js` e `src/buyer-research.js`.

- **Quem é lido:** só a pessoa com cargo publicado junto do nome, na mesma linha ou na vizinha.
  - Nome solto, assinatura ou depoimento não entram.
  - A descrição da pessoa logo abaixo do cargo serve só de **indício**.
  - Para cargo de outra área, a descrição só conta quando diz o papel ("como trader", "como comprador").
- **Evidência por dimensão** (migração 0053, `person_evidence`), cada uma com fonte, data e estado (sustentado pela fonte, indício, não confirmado, indício de vínculo encerrado, fontes divergentes):
  - **identidade e correspondência com a empresa:** página do domínio oficial, aviso legal ou registro;
  - **vínculo:** atual na data da fonte. "Ex-", "former" e "até 2021" são indício de vínculo encerrado. Quem sumiu de uma leitura completa fica como vínculo atual não confirmado, e o vínculo anterior continua no histórico;
  - **cargo e função:** normalizados em português, com inglês e espanhol (compras, gerente de compras, matérias-primas, importação, categoria, trader, direção, representante legal, outra área). Sem regra segura, "função não confirmada";
  - **responsabilidade por compras** (revisão de 27/10), em três estados distintos, iguais para qualquer commodity e idioma:
    - **sustentada:** cargo de compras publicado, ou descrição da pessoa que lhe atribui a responsabilidade atual de comprar. Exemplos: "verantwortlich für den Einkauf", "responsible for purchasing", "se encarga de las compras", "è responsabile degli acquisti";
    - **indício:** a descrição menciona atuação em compras, como "viele Jahre im Ein- und Verkauf", sem atribuir a responsabilidade atual;
    - **só atuação comercial pertinente:** cargo de trader ou descrição de comércio. O cargo sustenta a relação com a commodity quando a cita ("Coffee-Trader"), mas não diz se a pessoa compra, vende ou faz os dois. A pessoa fica "atuação comercial com esta commodity (responsabilidade por compras não confirmada)": não é descartada, e a relação com a commodity não se perde;
    - palavra composta solta não conta. Exemplo: "Einkaufszeitpunkte", o momento de compra dos clientes;
    - a autoridade para negociar ou aprovar compra é outra dimensão e continua "não confirmada";
  - **relação com a commodity,** uma por commodity:
    - declarada na linha do cargo;
    - indício pela descrição ou por "matérias-primas";
    - outra categoria (informática, embalagens…) ou outra commodity: não vale;
    - sem categoria: alcance desconhecido;
  - **contato profissional**, pela associação explícita publicada na fonte (revisão de 27/10; antes valia o nome no endereço):
    - vale o e-mail publicado na **entrada da pessoa**, isto é, na linha do nome e nas seguintes, até o próximo nome. Vale mesmo sem o nome no endereço;
    - o nome no endereço, sozinho e fora da entrada, não associa;
    - endereço compartilhado ou de setor (info@, compras@, ventas…@) continua canal do setor, mesmo junto do nome de um funcionário;
    - o e-mail geral nunca vira contato pessoal;
    - outro domínio ou nome de outra pessoa no endereço: conferência, sem dedução;
    - e-mail do aviso legal com o nome da pessoa é contato da empresa, com a associação à pessoa a conferir;
    - telefone na entrada da pessoa é indício (pode ser o da empresa);
    - "publicado" não é identidade confirmada nem endereço validado para envio. As três coisas continuam separadas.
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
  - **limite por empresa** (revisão de 27/10):
    - todas as pessoas extraídas, de todas as fontes, são avaliadas e ordenadas **antes** do corte: compras sustentadas; atuação comercial ou compras com a commodity; indícios; direção e representante legal; outras áreas e compras de outra categoria;
    - são gravadas até 5 quando há alguém pertinente e até 3 nas demais faixas;
    - as não gravadas ficam só contadas na fonte (extraídas, avaliadas, pertinentes, gravadas, não gravadas pelo limite);
    - a tela exibe as gravadas;
    - antes, a ordem considerava só o cargo de compras dentro de cada fonte. Um representante do aviso legal, ou alguém de outra área citado antes na página, podia tomar a vaga de uma pessoa com atuação comercial pertinente;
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

### Revisão de 27/10: duas inferências corrigidas

A revisão reaproveitou as páginas guardadas da mesma amostra: nenhuma consulta nova, nenhum mercado repetido. O resultado acima foi mantido como registro; a tabela abaixo o substitui.

- **"Coffee-Trader" contado como função de compras comprovada: errado.**
  - A descrição dessa pessoa diz que ela negocia café de várias origens e abastece torrefações. É atuação comercial, sem atribuição explícita de compra.
  - O diretor tem "por muitos anos em compra e venda" no comércio de café verde: experiência passada, que fica como indício de compras.
  - Na pessoa de "comércio e logística", a descrição diz "como trader" e cita "momentos de compra" dos clientes. A regra anterior tomaria isso como compras dela; agora é atuação comercial.
- **"Só entra o e-mail com o nome da pessoa": critério errado.** O critério passou a ser a associação explícita na entrada da pessoa (seção 2). Na amostra, nenhuma entrada de pessoa publica e-mail. O site da trader só mostra o endereço geral no rodapé.

| # | Mercado | Pessoas avaliadas | Compra sustentada | Indício de compra | Só atuação comercial pertinente | Commodity declarada | Contato publicado da pessoa |
|---|---|---|---|---|---|---|---|
| 4 | Alemanha, pequena (café) | 1 (representante legal) | 0 | 0 | 0 | 0 | 0 (só o e-mail geral, no aviso legal) |
| 5 | Alemanha, trader (café) | 7 | 0 | 1 (diretor, experiência passada) | 2 (trader com café no cargo; trader pela descrição) | 1 | 0 |
| 1–3 | Itália e Espanha | 0 | — | — | — | — | — |

**Totais corrigidos** (5 empresas, 8 pessoas avaliadas):
- função de compras **sustentada**: 0 pessoas;
- **indício** de compras: 1;
- **só atuação comercial** pertinente: 2, uma com a relação com o café sustentada pelo cargo;
- contato profissional publicado da própria pessoa: 0;
- autoridade comercial confirmada: 0.

**Limite na trader**, medido pela pesquisa do Compass num banco local, com as páginas guardadas:

| Etapa | Pessoas |
|---|---|
| Extraídas | 7 (aviso legal lido, sem nome de pessoa; 7 na página de equipe) |
| Avaliadas | 7 |
| Pertinentes | 3 |
| Gravadas e exibidas | 3 (as pertinentes) |
| Não gravadas pelo limite | 4 (finanças, logística, qualidade, contabilidade) |

Com a ordem anterior, a pessoa de comércio e logística, que se descreve como trader, teria perdido a vaga para a de finanças. A correção está na regra e tem teste.

**Achado da evidência preservada:** o aviso legal da trader declara oposição ao uso comercial dos dados da empresa e das pessoas citadas no site, salvo consentimento ou relação comercial existente.
- Esta etapa não cria contato e os bloqueios ficam como estão. A declaração precisa ser respeitada em qualquer abordagem futura.
- O Compass ainda não reconhece essas cláusulas sozinho. Fica registrado como próxima melhoria (seção 5), não implementado agora.

**O que ainda depende de pesquisa assistida ou confirmação futura:**
- Itália, as 2 da Espanha e a pequena alemã: nenhuma pessoa de compras nas fontes automáticas;
- na trader:
  - confirmar com a própria empresa quem compra o café (a trader ou o diretor);
  - o canal profissional da pessoa;
  - a autoridade comercial;
  - o respeito à oposição declarada no aviso legal.

## 4. Testes

- **Simulados:**
  - `tests/responsaveis-compras.test.mjs`, com 3 testes: cargos em seis idiomas, compras de outra categoria e de outra commodity, representante legal e diretor sem função de compras, vínculo encerrado, e-mail pessoal × geral × outro domínio, trader e descrição como indício, duas commodities com fundamento próprio, vínculo antigo preservado no histórico, homônimo em outra empresa, fontes conflitantes, reexecução sem consulta nem duplicação, idioma e bloqueios;
  - `tests/prospeccao.test.mjs`: o motor;
  - `tests/people.test.mjs`: contagens de requisição atualizadas para a leitura do site.
- **Suíte completa com a ponte:** 674 + 2 + 37, 0 falhas.
- **Navegador (Edge, uma prévia em memória por teste, encerrada):** `tests/ui-responsaveis.mjs` OK em 1440 e 390 px. `ui-canais`, `ui-papel-comercial` e `ui-smoke` também OK.
- **Ajuste de tela feito pelo teste:** a etiqueta longa passou a quebrar linha, em vez de estourar a largura no celular.
- **Revisão de 27/10:**
  - **Testes simulados** (`tests/responsaveis-compras.test.mjs`, agora com 6 testes):
    - trader sem atribuição de compras (relação com a commodity mantida, compra não confirmada, autoridade à parte);
    - responsabilidade explícita em alemão, inglês, espanhol e italiano;
    - trader de grãos em espanhol;
    - palavra composta solta;
    - associação de e-mail: entrada sem o nome no endereço, caixa de setor, nome de outra pessoa, outro domínio e nome fora da entrada;
    - prioridade antes do corte entre as fontes, com a contagem por etapa.
  - **Suíte completa com a ponte, uma vez no código final:** 677 + 2 + 37, 0 falhas.
  - **Tela:** `ui-responsaveis` no Edge, em 1440 e 390 px. O texto da atuação comercial, o do contato e o de pesquisa assistida/indisponível mudaram.

## 5. Migração e limitações

- **Migração 0053** (`person_evidence`): aplicada só no banco local dos testes. Em produção, só com decisão de publicar.
- **Site:** equipe montada por JavaScript, em imagem ou em PDF não é lida.
- **Ordem dos nomes:** nomes com ordem incomum (sobrenome antes) ou com uma palavra só não são reconhecidos.
- **Idiomas dos cargos:** alemão, inglês, português, espanhol, italiano, francês e neerlandês. Fora disso, a função fica não confirmada.
- **Registros oficiais de dirigentes** (França, Noruega) e fontes profissionais públicas além do site: não integrados nesta etapa.
- **Limite por empresa:** 5 pessoas quando há alguém pertinente (3 nas demais faixas), com prioridade antes do corte. As não gravadas ficam só contadas.
- **Oposição ao uso comercial declarada no aviso legal** (achado da revisão de 27/10): ainda não é reconhecida automaticamente como restrição. É próxima melhoria, e até lá vale a conferência humana prevista nas fichas.
- **Responsabilidade descrita na página:** só é reconhecida em frases como "responsável por compras" nos idiomas da regra. Outras formulações ficam como indício ou não reconhecidas.
- **Nada aqui libera contato:** T11, sanções, supressões, fichas, aprovações e regras de envio continuam valendo.
