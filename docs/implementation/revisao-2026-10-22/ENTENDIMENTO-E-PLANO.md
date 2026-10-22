# Compass — entendimento e plano de melhoria incremental

Data: 22/10/2026. Base recebida: pacote sanitizado do commit 843d321. Este documento registra a revisão; não comprova publicação nem libera contato.

## Objetivo entendido

O Compass deve apoiar o trabalho de Rogerio Palhari na EAG: encontrar empresas reais com potencial de comprar commodities agrícolas brasileiras, verificar sua aderência e identidade, encontrar os responsáveis por compras, preparar e enviar e-mails autorizados, acompanhar as respostas e conduzir a oportunidade até a próxima etapa comercial. A interface deve pedir pouco, reaproveitar o conhecimento acumulado e mostrar o resultado e a próxima ação com clareza.

O trabalho existente será aproveitado: Worker, D1, ponte, catálogo, fontes, políticas, histórico, deduplicação, fichas, aprovação, supressão e proteção de dados. Esta revisão começa pelas lacunas demonstradas, sem reconstrução total da plataforma.

## Fluxo esperado

| Etapa | Comportamento esperado |
|---|---|
| Escolher a pesquisa | Nacional: commodity, origem e alcance. Internacional: commodity e país, em qualquer ordem. Botões automáticos escolhem uma combinação elegível sob a política existente. |
| Selecionar mercados | Reaproveitar a base oficial já construída. Comércio com o Brasil fundamenta a lista de destinos; ausência de empresa encontrada não apaga esse mercado. Código fiscal e características de lote não devem sobrecarregar essa escolha. |
| Descobrir empresas | Usar registros oficiais, associações pertinentes, sites corporativos e busca web eficaz. Mapa é complementar. Aplicar regras por país, atividade e commodity, sem fontes irrelevantes. |
| Reaproveitar a base | Identificar empresa, unidade e grupo; associar novas commodities sem duplicar. Relação comercial, evidência e decisor pertencem ao produto correto. Não transferir confirmações entre produtos. |
| Qualificar | Separar atividade, consumo, compra de terceiros e importação do Brasil. Cada afirmação deve ter fonte, data e grau de confirmação. Dado agregado do país não confirma compras da empresa. |
| Encontrar decisores | Buscar compras, procurement, sourcing, abastecimento e importação, inclusive no LinkedIn. Identificar empresa atual, função e produto. Sócio, CEO e contato geral não equivalem automaticamente ao comprador. |
| Abordar | E-mail pelo Compass, usando a ponte e os textos aprovados; respeitar idioma, horário do destinatário, cadência, validação do canal, T11, supressões e demais bloqueios vigentes. |
| Acompanhar | Registrar entrega, resposta, oposição, pendência e próxima ação. Parar a sequência quando a regra exigir; evitar duplicidade entre pesquisas e commodities. |
| Desenvolver a operação | Aplicar o roteiro de qualificação de forma progressiva até pedido estruturado, diligência, documentação e análise comercial pela EAG. |

Preferência geral do histórico: empresas médias, depois pequenas estruturadas e grandes com canal adequado. Perfis de pesquisa específicos podem alterar essa prioridade quando expressamente definidos. Não preencher a lista com empresas sem aderência para atingir uma quantidade.

## Materiais incorporados à análise

Foram extraídos e lidos os seis documentos Word e os dez PDFs enviados, além do pacote de código e das instruções pertinentes da Spec, Constituição e skill local de prospecção. Os relatórios de junho/julho de 2026 servem como exemplos de método e candidatas históricas; seus contatos e conclusões não foram revalidados nem importados nesta etapa.

| Material | Como será utilizado |
|---|---|
| Procedimento de qualificação do cliente | Maturidade da oportunidade, perguntas apenas sobre lacunas, separação entre indicação e proposta formal, momento dos documentos. |
| Checklists interno e externo | Identidade e operação, canal, diligência, documentação, riscos, responsáveis e evidências de cada verificação. |
| Prompt de pesquisa do comprador | Triagem por fontes públicas, coerência comercial, sinais de alerta e preservação do desconhecido. |
| Prompt mestre EAG 2.3 | Seleção de mercado, perfil comprador, evidência, ranking e controles contra dados inventados. |
| Prompt para empresas pequenas | Perfil específico para pequenos importadores, sem substituir silenciosamente a prioridade geral por empresas médias. |
| Diretórios de café e açúcar | Exemplos de organização. Eles próprios informam consolidação sem nova validação: não representam uma lista pronta para envio. |
| Rodadas de café e açúcar | Casos de importador, indústria, grupo, canal geral, risco e falta de decisor. Notas antigas não serão convertidas automaticamente em aprovação. |

Os exemplos contêm divergências úteis para a revisão: um relatório pode chamar um lead de “pronto para revisão humana” enquanto a compra e o decisor continuam pendentes; isso não é “pronto para contato”. Também há grandes grupos em exemplos de pesquisa apesar da preferência por médios/pequenos. Devem ser mantidos contexto, justificativa e perfil da rodada, sem criar uma exceção global.

## Compliance por maturidade — requisito a incorporar, não integração já concluída

| Momento | Informação ou ação necessária | Evitar |
|---|---|---|
| Descoberta e identificação | Existência, unidade, atividade, fonte e canal; restrições aplicáveis à abordagem. | Declarar compra, importação ou autoridade só pelo cadastro ou pelo país. |
| Interesse inicial | Entender produto, volume e destino e perguntar apenas o que falta. | Pedir de saída todo o KYC, dados bancários, LOI ou mobilizar fornecedor. |
| Pedido incompleto | Completar especificação, quantidade por embarque, frequência quando aplicável, destino/porto, Incoterm, embalagem, pagamento e prazo. | Repetir perguntas respondidas ou confundir volume anual, mensal e por embarque. |
| Pedido estruturado | Diligência preliminar da empresa, pessoa, vínculo, coerência, fontes e sinais de risco. | Confundir falta de informação com fraude ou aprovação. |
| Interesse comercial consistente | Solicitar documentos proporcionais à operação: LOI/ICPO, KYC, constituição, poderes e informações financeiras aplicáveis. | Exigir todos os documentos em toda situação; avançar com riscos relevantes sem análise. |
| Proposta formal, reserva ou compromisso | Verificações e decisão comercial pertinentes, com autoria, data, fonte e registro. | Transformar score, texto gerado ou teste automatizado em autorização comercial. |

Os checklists serão cruzados com os campos e bloqueios existentes antes de criar novos. As fórmulas de score existentes não foram alteradas: os anexos não justificam substituir automaticamente as escalas e pesos do Compass. A exigência de cadastro prévio no CRM da EAG continua separada do cadastro no Compass.

## Pesquisa eficaz e custos

O principal gargalo de cobertura não se resolve apenas mudando o filtro dos países: são necessários bons caminhos para encontrar empresas e pessoas. Próxima evolução: um mecanismo de busca web integrado, com consultas por idioma/atividade, fonte primária conferida, orçamento, limite de resultados, cache e retomada. Uma resposta vazia ou uma fonte indisponível deve conservar seu significado exato.

Opções a avaliar, consultadas em páginas oficiais em 22/10/2026; nenhuma foi contratada ou ativada:

| Ferramenta | Ganho possível | Condição para avaliar |
|---|---|---|
| [Brave Search API](https://brave.com/search/api/) | Busca web programática para encontrar sites, associações e páginas públicas além do mapa. | Orçamento por consulta, cobertura dos mercados-alvo, termos de uso e acesso à API. Preço final precisa ser confirmado no plano selecionado. |
| [LinkedIn Sales Navigator](https://business.linkedin.com/sell/sales-navigator) | Filtros de pessoas por empresa, função e senioridade; apoio à identificação do comprador atual. | Licença e fluxo assistido. Não presumir que assinatura concede API de extração ou automação. |
| [Snov.io](https://snov.io/pricing) | Aproveitar a integração existente para verificação de e-mails e avaliar recursos adicionais. | A página consultada exibe Starter de US$ 39 na comparação; confirmar cobrança, créditos e plano antes de contratar. Não deduzir e-mails nem gastar créditos sem autorização. |
| [Panjiva / S&P Global](https://www.spglobal.com/market-intelligence/en/solutions/products/panjiva-supply-chain-intelligence) | Dados de embarques e empresas importadoras para verificar compradores concretos. | Cotação, licença/API e amostra do país e commodity. Cobertura de empresas em muitos países não significa dados aduaneiros igualmente completos em todos. |

Recomendação de avaliação: primeiro medir o ganho de busca web e da identificação de decisores em uma amostra pequena; só contratar dados de comércio mais caros se a amostra comprovar ganho de compradores aderentes e verificáveis. Isso é uma proposta, não uma decisão de compra.

## Limites preservados

- Enviar e-mails faz parte do produto; esta revisão não autoriza uma campanha nova nem dispensa as aprovações vigentes.
- LinkedIn faz parte da busca de decisores. R15.3/R26.5 mantêm modo assistido enquanto T3 não comprovar capacidade autorizada. Preparar integração não equivale a coletar perfis por sessão autenticada ou enviar mensagens.
- Português no Brasil, espanhol nos mercados latino-americanos conforme a política de países, inglês nos demais; comunicação técnica, natural e assertiva. Idioma de busca local não altera o idioma aprovado da mensagem.
- Exploração contínua permanece desligada conforme a última decisão. A pesquisa pelo botão e a política existente não devem religá-la silenciosamente.
- Nenhum dado fictício entra como resultado real. Fonte, período, cobertura, falha e pendência precisam ser visíveis sem poluir a tela.
- Dados pessoais e documentos financeiros ficam fora dos relatórios de código e testes. Testes usam dados fictícios identificados.

## Sequência de melhoria

1. **Nesta entrega:** corrigir pesquisa assistida por idioma e cargo, confirmação de decisores e leituras repetidas da cobertura; medir com regressões e preservar a seleção de todos os mercados comprovados.
2. **Próxima etapa:** integrar a busca web ao motor existente e testar cobertura real em amostra definida, com e sem fonte paga, sem contato. Mostrar empresas aderentes, fontes e custo por resultado útil.
3. **Em seguida:** aplicar a matriz de qualificação progressiva aos campos, estados e tarefas existentes. Validar exemplos de pedido inicial, incompleto, completo e com risco; nenhuma nova etapa poderá furar bloqueios de envio.
4. **Depois:** validar a jornada empresa → decisor → ficha → envio autorizado → resposta/supressão, inicialmente em laboratório e nos testes internos permitidos, com rastreabilidade da autoria.
5. **Desempenho e interface:** medir a lista de destinos e a pesquisa de pessoas em volume real autorizado; reduzir consultas/decifragem desnecessárias, sem alterar controles de segurança ou trocar a arquitetura.

Critérios de sucesso: empresas reais aderentes e com fonte, maior proporção de decisores verificáveis, poucas intervenções repetidas, nenhum envio indevido, ausência de duplicidades e custo/tempo mensuráveis. Quantidade de testes, sozinha, não comprova cobertura comercial.
