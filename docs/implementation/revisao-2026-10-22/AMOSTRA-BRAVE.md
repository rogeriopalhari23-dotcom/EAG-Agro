# Amostra da Brave Search API (22/10/2026)

Decisão de Rogério em 22/10: seguir com a Brave em amostra pequena. Chave criada por ele e gravada só em `.dev.vars.local`. Execução local (`scripts/amostra-brave.mjs` e um teste corrigido), sem contato com ninguém e sem gravar nada no Compass.

Resultados brutos ficam só em `%LOCALAPPDATA%\eag-compass-amostra-brave\`, fora do Git, porque os termos da Brave condicionam o armazenamento ao plano. Este documento traz só números e a avaliação; não traz nomes de pessoas.

## Consumo

28 consultas, todas dentro do crédito mensal de US$ 5: 21 na primeira execução e 7 no teste corrigido. Custo equivalente: cerca de US$ 0,14. Nenhuma recusa por limite ou crédito.

## Descoberta de empresas

Uma consulta por par, no idioma do país, com o parâmetro de país; atividade compradora por família de produto. Relevância avaliada por leitura do título e do domínio (sem abrir as páginas):

| Par | Domínios corporativos únicos | Compradores plausíveis (importador, torrefação, indústria, cooperativa) | Ruído |
|---|---|---|---|
| Café–Alemanha | 13 | 8 | revista, fórum, atlas, diretório |
| Café–Itália | 10 | 7, mais a associação nacional de torrefadores e importadores | diretório, notícia, fornecedor |
| Açúcar–Chile | 13 | 6 | apresentações, bases de comércio pagas, lei, blog |
| Milho–Espanha | 9 | 3 | fabricante de equipamentos, notícias, diretório |
| Milho–Goiás (`pt-br`) | 6 | 5 cooperativas e indústrias de ração | classificados e equipamentos |

Cerca de metade dos domínios corporativos são compradores plausíveis, em torno de 3 por consulta. Isso não prova compra nem importação: cada empresa ainda passa pela qualificação existente (identidade, atividade, evidência de compra).

Problemas encontrados e corrigidos:
- **Consultas em inglês:** ignoram o país e devolvem empresas dos EUA e globais. Saíram da amostra internacional.
- **Português:** a API recusa `search_lang=pt` com erro 422; exige `pt-br`. O adaptador converte.
- **Diretórios e bases pagas:** os novos que apareceram foram incluídos na classificação de ruído.

## Pessoas de compras

- **Pesquisa pelo nome do domínio:** inútil. Em 120 perfis, praticamente nenhum era da empresa; a métrica inicial de "perfis com cargo de compras" era falso positivo.
- **Pesquisa pelo nome real da empresa, com `site:linkedin.com/in`:**
  - empresa média/grande de café na Alemanha: 3 perfis da própria empresa, um deles trader de café verde;
  - indústria de açúcar no Chile: 1 gerente de supply chain e, na busca aberta, 1 chefe de compras;
  - importadora pequena na Itália: nenhum.
- Só conta o perfil cujo **título** cita a empresa: a descrição costuma listar empregos anteriores. Mesmo assim, o vínculo atual e o cargo continuam a confirmar (R15.1); o resultado de busca não tem data do perfil.

## Avaliação

- **Descoberta:** ganho real e barato. Fontes locais por idioma e país encontram importadores e indústrias que o mapa não classifica, e também associações setoriais, que servem como fonte de listas.
- **Pessoas:** ajuda em empresas médias e grandes quando já se sabe o nome exato. Não substitui a confirmação. Para empresas pequenas, o caminho continua sendo o site, o canal geral e a ficha de identificação do responsável.
- **Comparação com o motor gratuito:** feita em 23/10 nos mesmos pares, com os sites abertos. Está em `COMPARACAO-GRATUITO-BRAVE.md`. A avaliação por título e domínio acima superestimava os compradores: das 21 candidatas compatíveis, 8 declaram compra e nenhuma tem importação do Brasil comprovada.

## Próximo passo proposto

1. Integrar a Brave como fonte complementar da descoberta, no motor existente:
   - consulta no idioma do país, com orçamento mensal persistente (`provider_budget`) e retomada;
   - estados de falha, vazio e não executada separados;
   - candidatas "a validar", com a URL como fonte.
2. Na tela de pessoas, uma ação "buscar perfis públicos" pelo nome exato da empresa, cujos resultados aparecem para Rogério aceitar ou descartar, sem gravação automática. Respeita R15.2/R15.3: é busca web, sem acesso ao LinkedIn, cookies ou automação de conta.
3. Antes de usar em produção:
   - confirmar com a Brave se o plano permite guardar URL e título como fonte;
   - instalar a chave como segredo do Worker e publicar, o que exige autorização própria.
