# Ferramentas pagas — avaliação (22/10/2026)

Consulta de páginas públicas em 22/10/2026. Nenhuma ferramenta foi contratada, ativada ou testada com crédito. Preços de terceiros (blogs, comparadores) estão marcados como tal e precisam de confirmação na página do fornecedor antes de qualquer orçamento.

## Lacuna real do Compass

A descoberta de empresas usa registros oficiais, mapa (OSM), sites e fontes por país já integradas. A busca web programática não existe no Worker: a "busca web" é só link assistido. A identificação de decisores fora do Brasil e dos países com Impressum depende de pesquisa manual (LinkedIn assistido, R15.3). A prova de compra/importação por empresa só existe onde há registro nominal público.

## Opções

| Ferramenta | Lacuna que resolve | Cobertura | API/integração | Preço consultado | Limitações | Alternativa gratuita |
|---|---|---|---|---|---|---|
| [Brave Search API](https://brave.com/search/api/) | Busca web no Worker: sites, associações, páginas de equipe e perfis públicos, por idioma e atividade | Índice web global; qualidade varia por país e idioma | API REST; cabe no Worker com orçamento e cache | US$ 5 por 1.000 consultas, com US$ 5 de crédito mensal (≈1.000 consultas/mês sem custo), pré-pago, cartão exigido (página oficial) | Guardar resultados exige plano com "storage rights", não detalhado na página: o cache do Compass depende dessa confirmação. Cartão de crédito = decisão de gasto | Links assistidos atuais (Google/LinkedIn) abertos por você |
| [LinkedIn Sales Navigator](https://business.linkedin.com/sell/sales-navigator) | Filtros de pessoas por empresa, função e senioridade; comprador atual | Global, forte em EUA/Europa, menor em parte da Ásia e África | **Sem API para novos clientes**: o programa SNAP não aceita novos parceiros (documentação do LinkedIn). Assinatura não autoriza extração nem automação | Core ≈ US$ 119,99/mês ou ≈ US$ 89,99/mês anual (blogs de 2026, não confirmado na página do LinkedIn) | Uso só manual, como o LinkedIn assistido atual (R15.2/R15.3) | Busca pública e links assistidos |
| [Snov.io](https://snov.io/pricing) (já integrado) | Verificação de e-mail e busca por domínio | Global; melhor em empresas com presença web | API a partir do Starter | Trial 50 créditos/mês sem API; Starter US$ 29,25/mês (1.000 créditos); Pro S US$ 74,25 (5.000) — valores exibidos na página | E-mail deduzido do domínio continua proibido; crédito novo exige autorização | Validação já existente no Compass |
| [Panjiva (S&P Global)](https://www.spglobal.com/market-intelligence/en/solutions/products/panjiva-supply-chain-intelligence) | Prova de importação por empresa (embarques) | Forte onde há registro aduaneiro aberto (EUA, parte da América Latina); fraco ou ausente em outros | Licença/API sob cotação | Sem preço público; comparador concorrente cita "a partir de US$ 159/mês anual" e outros "quatro dígitos" | Custo alto; cobertura desigual por país | Comex Stat/Comtrade (país, não empresa) e registros nominais públicos |
| Volza / ImportGenius | Igual ao Panjiva | Variável; o fornecedor anuncia muitos países | Plataforma web; API em planos superiores | Volza ≈ US$ 1.500–3.000/ano no início (avaliações de terceiros, divergentes); ImportGenius a partir de US$ 125/mês anual (Capterra) | Dados de terceiros, nem sempre com o Brasil como origem identificável | Idem |

## Recomendação

1. **Primeiro, Brave Search API** em amostra pequena e medida: é o menor custo por ganho e resolve a lacuna principal (descoberta e páginas de equipe). Antes: confirmar as condições de armazenamento e decidir cartão e limite mensal. Dentro do crédito mensal o custo seria zero, mas o cadastro do cartão já é decisão sua.
2. **Sales Navigator** só se o volume de pesquisa manual de decisores justificar a assinatura; ele não muda a regra de LinkedIn assistido.
3. **Dados de embarque** (Panjiva/Volza) só depois de a amostra mostrar que falta prova de compra em compradores aderentes, e com amostra do país e da commodity pedida ao fornecedor.

Nenhum gasto, assinatura ou consumo de crédito está autorizado por esta avaliação.

Fontes complementares: [Sales Navigator — preços 2026 (blog)](https://www.joinvalley.co/blog/linkedin-sales-navigator-cost-explained-2026); [SNAP/API (Microsoft Learn)](https://learn.microsoft.com/pt-br/linkedin/shared/authentication/getting-access); [ImportGenius × Panjiva (fornecedor concorrente)](https://w3.importgenius.com/comparison/panjiva); [Volza (avaliação de terceiro)](https://dupple.com/reviews/volza); [ImportGenius (Capterra)](https://www.capterra.com/p/10032153/ImportGenius/reviews/).
