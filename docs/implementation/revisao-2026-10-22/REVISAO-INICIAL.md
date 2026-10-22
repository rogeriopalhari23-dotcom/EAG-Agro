# Revisão inicial — correções e limites

Data: 22/10/2026. Autor da execução: Codex. Ambiente isolado, a partir do ZIP sanitizado recebido. Nenhuma alteração no computador de Rogério ou na produção.

## Base

- Commit de origem informado no pacote: `843d321224cbe4a941be490519dea67c8f955306`.
- SHA-256 conferido do ZIP: `be168c5492c0b7ece580af79dda52b2d1a7b6e6a158b92fc5f54a955b31972b4`.
- Estado de produção descrito no pacote: Worker `12e3c465-d34b-4e84-aacd-3a64df51eb38`, código `719b444`, migrações até 0049 e exploração desligada. Essas informações foram lidas no pacote, não consultadas na produção nesta revisão.
- A regra definitiva já preserva na caixa de países todos os destinos com comércio comprovado. Não foi refeita nem trocada pela regra antiga que exigia empresa identificada.
- Baseline local: 589 testes principais, 2 de Worker e 37 de ponte passaram, sem falhas.

## Corrigido no código desta entrega

| Achado | Correção | Evidência |
|---|---|---|
| Busca assistida usava cargos alemães para todo país fora do Brasil. | Módulo de pesquisa por idioma local com inglês complementar, empresa entre aspas e combinação explícita dos cargos. Inclui pesquisa de perfis públicos do LinkedIn. CEO/direção saíram da consulta padrão de compras. | Regressão com Brasil, Chile, França, Martinica, Alemanha e Japão. Não houve consulta real de pessoas. |
| Identidade confirmada bastava para apresentar e filtrar “decisor confirmado”. | Só autoridade de compra confirmada fundamenta esse estado. Identidade continua sendo evidência independente. | Teste demonstra identidade confirmada sem autoridade e depois autoridade confirmada. |
| Uma confirmação antiga prevalecia mesmo após recusa ou nova pendência. | Consulta compartilhada usa a verificação mais recente por pessoa e produto, com desempate pela ordem de inserção. Lista, filtro e tela de pessoas usam a mesma regra de autoridade. | Regressão de confirmação seguida de recusa e pendência, inclusive com a mesma data. |
| Confirmação de um produto aparecia no decisor de outro. | Exibição por produto exige confirmação daquele produto. Filtro combinado de commodity e decisor confirmado exige autoridade na mesma commodity. | Milho confirmado e café apenas vinculado: café permanece identificado, sem confirmação herdada. |
| Candidata ainda sem vínculo de produto podia contar como decisora de qualquer produto. | Continua visível como “a validar / produto não informado”, mas não conta como compradora daquele produto. | Regressão pelo cadastro de pessoa e leitura de decisores. |
| Cobertura relia a mesma referência mensal R2 para várias versões manuais. | Memória limitada à requisição reaproveita objetos já lidos, inclusive ausências. JSON dos resumos e capítulos é decodificado uma vez por consulta. | Cenário com três versões: 6 → 4 leituras. Nova requisição lê as alterações da referência. |

Não foram modificadas as regras de pontuação, aprovação de fichas ou envio. A consulta de autoridade é uma correção da apresentação e filtragem; não substitui a verificação específica de demanda usada nos scores.

Um teste existente tinha “identidade confirmada” como condição para esperar “decisor confirmado”. Seu cenário passou a fornecer evidência de autoridade. Os novos testes cobrem explicitamente a recusa da condição antiga, sem enfraquecer a exigência de confirmação.

Os sete testes novos falharam contra o código recebido antes das respectivas correções e passaram depois. A comparação dos destinos de todas as 22 commodities com o extrato público incluído no projeto permaneceu sem diferenças. Esse extrato é histórico: os números não são uma atualização de mercado feita nesta revisão.

## Verificação final

O resultado final, os comandos executados e as limitações do ambiente constam em `VALIDACAO.json` e nos logs que acompanham o pacote de correções.

Não há migração nova, dependência nova de produto, alteração de configuração, segredo, ponte, fonte paga ou chamada comercial externa. As mudanças não exigem importar os anexos no banco.

## Pendências reais identificadas

1. **Busca ampla:** pesquisa automática de pessoas permanece concentrada no cadastro brasileiro e em representantes publicados em avisos legais de países de língua alemã. Os links corrigidos melhoram o caminho assistido; não constituem uma API de descoberta automática de decisores. Integrar busca web e medir cobertura real é a próxima prioridade.
2. **Compliance progressivo:** os anexos foram convertidos em matriz de requisitos no plano. Ainda não foi implementado o fluxo completo de fases, documentos e decisões correspondente a todos os anexos.
3. **Contato e rastreabilidade de pessoa:** revisar a preservação do perfil LinkedIn no aceite, validade do vínculo e apresentação por commodity na lista geral. Fonte da pessoa não deve se confundir com confirmação de autoridade.
4. **Desempenho em escala:** a busca textual de pessoas decifra registros e tem limite de 5.000 por consulta. Isso precisa de medição e solução específica antes de escalar a base; não foi alterado sem projetar a proteção do índice. A redução de leituras R2 não comprova ainda a latência final em produção.
5. **Cobertura externa:** fontes SAG, mapas, registros e e-mails exigem verificação real no ambiente autorizado. Um teste com resposta simulada não comprova acesso do Worker a essas fontes.
6. **Documentação histórica:** o pacote contém documentos de setembro e campos de sequência que não refletem a publicação de outubro. O ponto de partida desta revisão é `LEIA-ME-REVISAO.md`, sem reescrever evidências antigas.

## Alcance da revisão

Foram lidos os anexos e revisados os caminhos relevantes de pesquisa, destinos, contatos, verificações, filtros, regras e testes. Esta é a primeira entrega de uma revisão incremental, não uma auditoria exaustiva de todos os arquivos e integrações do projeto. Não foi feita qualificação atual das empresas históricas dos PDFs. Não foi medido desempenho remoto nem comprovada operação comercial real nesta etapa.
