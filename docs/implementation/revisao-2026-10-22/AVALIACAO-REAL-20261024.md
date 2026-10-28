# Avaliação real da descoberta e da qualificação pública (24/10/2026)

Ensaio pequeno e gratuito do fluxo atual do Compass, com fontes reais e sem empresas fictícias. Mede se o fluxo encontra empresas pertinentes e informação comercial útil. Não mede conversão em vendas.

Este relatório traz só método, números agregados e limitações. A lista nominal, os trechos, as pessoas e os resultados brutos ficam em `%LOCALAPPDATA%\eag-compass-avaliacao-20261024\`, fora do Git.

## 1. Execução

- **Versão:** commit `8cc3985`, em worktree isolado, no modo real da prévia (`PREVIEW_REAL=1`), com banco em memória separado da produção.
- **Sem a Brave:** o worktree não tem `.dev.vars.local`, então não houve chave e o diário real da Brave não foi aberto. A prévia registrou "sem chave; nenhuma consulta paga habilitada".
- **Exploração contínua:** desligada (padrão, sem registro de ativação).
- **Fluxo:** a prospecção automática (`/api/prospect/jobs`), que chama as mesmas rotas do uso manual:
  - plano;
  - análise de país;
  - seleção e autorização pela política de pesquisa v1;
  - descoberta nas fontes aplicáveis;
  - aceite em descoberta;
  - triagem;
  - canais em fontes permitidas;
  - relatório.
- **Pares:**
  - Café–Alemanha, Café–Itália, Açúcar–Chile e Milho–Espanha, com produto do catálogo;
  - Milho–Goiás: Indiara/GO, raio de 300 km, milho GMO.
- **Preparação do ambiente novo**, registrada como ação de pessoa:
  - lista mensal montada pela rotina a partir do extrato público já usado pela prévia (MDIC e Comtrade, sem rede);
  - política de pesquisa preparada pela autorização escrita de 20/10.
- **Reaproveitado de 23/10** (`COMPARACAO-GRATUITO-BRAVE.md`): só o arquivo aberto do SIPEAGRO (MAPA, CC-BY). Nenhum resultado da Brave foi usado.

## 2. O que o sistema resolveu sozinho e o que exigiu intervenção

| Etapa | Automático | Intervenção (registrada) |
|---|---|---|
| Evidência de mercado e seleção | Os 5 pares, pela política | Montar a lista mensal no ambiente novo (uma vez) |
| Descoberta | Mapa (5 pares), diretório da associação alemã (1 par) | Goiás: importação do arquivo do SIPEAGRO na rodada. O fluxo marca a fonte como "só por importação do arquivo" |
| Consolidação | Deduplicação e aceite em descoberta de quem tem site ou identificador. No exterior, das 172 candidatas, 114 aceitas (114 empresas únicas), 55 exceções e 3 descartadas automaticamente | Goiás: as 285 unidades caíram em exceção, porque o SIPEAGRO publica o CNPJ mascarado |
| Conferência cadastral | Goiás: consulta à Receita depois que o CNPJ completo foi informado | O CNPJ completo veio de pesquisa pública assistida, conferida com os dígitos da máscara. Uma unidade foi conciliada, sem duplicar |
| Canais e pessoas | Alemanha: Impressum com representante legal, telefone e e-mail geral. Outros países: nenhum, porque só o Impressum é lido | Leitura assistida dos sites (até 3 páginas) e buscas públicas de pessoas, sem login |
| Triagem de sanções | Executada, mas pendente em todas as empresas: o ambiente novo não tinha listas importadas | Nenhuma. Continua pendente, e o que depende dela segue bloqueado |
| Uso, compra, importação, decisor | O sistema só registra indício de atividade (etiqueta do mapa, registro, diretório) | Toda a qualificação pública da amostra foi assistida |

## 3. Amostra

O critério foi fixado antes da avaliação detalhada e usa só campos que o Compass produziu:
1. **Elegível:** não descartada, no país do par e com site publicado.
   - Em Goiás, a fonte oficial não traz site: elegível é a fabricante de ração com registro ativo na área.
2. **Ordem:**
   - porte médio, depois pequeno, depois grande, depois desconhecido;
   - consumidora antes de trader;
   - desempate pelo sinal de importação ou pela menção ao Brasil, e depois pelo nome (em Goiás, pela distância).
3. **Até 2 por par:** 1 consumidora e 1 trader quando houver trader elegível. A amostra não foi completada à força.

**Universo e amostra por par:**

| Par | Candidatas no fluxo | Com site | Traders separadas | Amostra |
|---|---|---|---|---|
| Café–Alemanha | 111 | 94 | 0 | 2 |
| Café–Itália | 23 | 14 | 0 | 2 |
| Açúcar–Chile | 26 | 1 | 0 | 1 (só havia uma elegível) |
| Milho–Espanha | 12 | 6 | 0 | 2 |
| Milho–Goiás | 285 unidades (277 do SIPEAGRO, 8 do mapa) | — | 0 | 2 |

O porte veio desconhecido em 100% das candidatas dos cinco pares, então a regra de prioridade por porte não teve efeito. Nenhum trader foi separado em nenhum par. Na Alemanha, a comparação de 23/10 tinha encontrado 11 traders no diretório da associação.

## 4. Resultado por par

Legenda das colunas:
- "Compra declarada": declaração da própria empresa de que compra a commodity.
- "Import. Brasil": comprovação empresarial de importação do Brasil.
- "Decisor": pessoa de compras identificada.
- "Vínculo confirmado": confirmado em fonte da própria empresa, para qualquer cargo.

| Par | Avaliadas | Pertinentes | Compra declarada | Import. Brasil | Decisor (compras) | Vínculo confirmado (qualquer cargo) | Canal publicado | Pendências, falhas e intervenção |
|---|---|---|---|---|---|---|---|---|
| Café–Alemanha | 2 | 2 | 2 (uma genérica, "direto do produtor") | 0. Uma tem Brasil só no portfólio | 0 | 2 representantes legais (Impressum) | 2 (telefone, e-mail geral, e-mail de clientes empresariais) | Porte, responsável pela compra de café verde e triagem. Canal e representante vieram automaticamente; compra e uso, por leitura assistida |
| Café–Itália | 2 | 2 | 0 | 0 | 0 | 0. Pessoas da família só em imprensa, com função de comunicação ou de produção | 1 (formulário; e-mail de exportação, que é função de venda) | Uma ligada a grupo, com atividade divergente em agregador. Um site trazia instruções para leitores automáticos, ignoradas. Nenhum canal automático fora da Alemanha |
| Açúcar–Chile | 1 | 0 | — | — | — | — | — | O domínio da única candidata com site não resolve (DNS). As outras 25 do mapa são confeitarias sem site. Falta fonte de indústria de alimentos e de importadores |
| Milho–Espanha | 2 | 1 | 0 | 0 | 0 | 0 | 1 | Falso positivo: uma "fábrica" do mapa produz farinha de peixe, sem milho. A outra não publica razão social, CIF nem uso de milho. O endereço do mapa devolveu 404 |
| Milho–Goiás | 2 | 2 pela atividade oficial (1 com unidade não resolvida) | 0 | não se aplica (mercado interno) | 0 | 0 | 0 | 100% em exceção por CNPJ mascarado. 1 conciliada (Receita ativa, CNAE de fabricação de ração). A outra é de grupo grande; a imprensa de 2024 relata contrato de venda do complexo, com conclusão não confirmada, então o titular atual é incerto |
| **Total** | **9** | **7** | **2** | **0** | **0** | **2** | **4** | — |

**Comprovado** (com fonte e data, 24/10/2026):
- identidade confirmada em 5 das 7 pertinentes (1 parcial, sem razão social nem CIF; 1 de unidade não resolvida) e atividade nas 7;
- uso da commodity declarado por 4, as torrefações;
- compra declarada por 2;
- canal geral publicado em 4;
- vínculo de 2 representantes legais.

**Continua desconhecido:**
- porte, em todas;
- quem compra a commodity, em todas;
- importação do Brasil, em todas as estrangeiras;
- uso de milho, nas 3 de milho;
- canal de compras específico, em todas;
- triagem de sanções, em todas;
- aceitação de milho GMO, em Goiás.

## 5. Conclusões

**A descoberta é útil onde há fonte estruturada.**
- **Café–Alemanha:** o diretório e o mapa trouxeram 111 candidatas, 93 aceitas, com representante legal e canal geral extraídos sozinhos do Impressum.
- **Itália e Espanha:** o mapa basta para achar torrefações e fábricas, mas a etiqueta genérica (`industrial=factory`) gera falso positivo. Uma de duas, na Espanha.
- **Chile:** o mapa não alcança o perfil comprador. Não houve candidata pertinente. É limitação de cobertura, não ausência de compradores.

**A qualificação pública chega até a atividade e o canal geral; quase nunca chega ao comprador.**
- Compra declarada apareceu em 2 de 7 pertinentes.
- Nenhuma importação do Brasil foi comprovada.
- Nenhum responsável por compras foi identificado em site ou busca pública sem login.
- O que se obtém com fonte é o representante legal e o e-mail geral. Pela skill, isso permite a abordagem para descobrir o comprador, não a qualificação.

**Em Goiás, o gargalo é a identidade, não a descoberta.**
- O registro oficial traz centenas de fabricantes de ração, mas com o CNPJ mascarado. Por isso todas viram exceção e nada segue para a Receita, o canal ou o decisor provisório.
- Com o CNPJ completo, uma unidade passou a descoberta na hora, já com a atividade oficial confirmada.

**Intervenção manual:**
- **Sem intervenção:** descoberta, consolidação e o canal do Impressum alemão.
- **Assistido, toda vez:** a importação do SIPEAGRO, a conciliação de CNPJ e toda a conferência de uso, compra e pessoas.

## 6. Próxima prioridade, pelo ensaio

**Conciliar o CNPJ completo das unidades do SIPEAGRO a partir de fonte pública aberta, antes de qualquer outra melhoria.**
- É o par do piloto nacional.
- O gargalo atinge 100% das unidades, e o ensaio mostrou que um único CNPJ completo libera a consulta automática à Receita e tira a unidade da exceção.
- A regra deve seguir a de identidade: máscara coincidente, razão social exata e município, sem deduzir CNPJ por nome parecido.

**Depois disso, sem implementar agora:**
- separar traders no diretório alemão, que o fluxo automático não fez;
- estender a leitura de canal além do Impressum (avisos legais da Itália e da Espanha);
- importar as listas de sanções no ambiente de avaliação antes do próximo ensaio.

## 7. Limites

- **Amostra:** são 9 empresas, e o critério depende de nome e distância porque o porte é desconhecido. Os números são indicativos, não estatísticos.
- **Leitura assistida:** até 3 páginas por site. Uma página de contato não foi lida, e sites montados por JavaScript reduzem o texto lido.
- **Agregadores de terceiros:** porte, faturamento e telefone de agregadores apareceram e não foram usados como comprovação.
- **Pessoas:**
  - nenhuma foi contatada;
  - nenhum e-mail foi deduzido;
  - o LinkedIn foi consultado só por resultado de busca pública, sem login, mensagem ou automação;
  - nenhum serviço pago foi usado.
- **Nada alterado:** produção, diário da Brave, armazenamento da Brave, T11, supressões, aprovações e restrições de envio.

## 8. Continuação (24/10): conciliação automática do CNPJ das unidades do SIPEAGRO

**Fonte reaproveitada.** É a mesma da Rodada 1 de milho (`descoberta-milho-indiara/CANDIDATAS.md` §2):
- a lista oficial do MAPA de estabelecimentos de alimentação animal registrados, em PDF, atualizada em 21/07/2026, com número do registro e CNPJ completo;
- a cópia local foi baixada em 06/10/2026 (sha256 `fb21e78d…aee526`);
- em 24/10/2026, a página de listas do MAPA pediu autenticação, e não foi possível confirmar se há versão mais nova;
- o arquivo aberto do SIPEAGRO (CSV de 04/10/2026) é mais novo que a lista, então registros recentes podem faltar nela.

O registro do arquivo aberto (`GO0001060`) e o da lista (`GO 000106-0`) são o mesmo número. É esse número que liga as duas fontes, não o nome.

**Implementação** (`src/rodada/official-ids.js`; lista versionada na migração 0050):
- **Carga:** a lista é carregada uma vez como referência nacional (`scripts/carregar-lista-mapa.mjs`), com data, endereço e impressão digital. Vale para qualquer estado e commodity com registro no MAPA.
- **Quando roda:** em cada execução da rodada, antes da consolidação.
- **Conferências:** CNPJ aceito só com todas estas, e sem busca por nome:
  - CNPJ único para o registro;
  - dígitos verificadores válidos;
  - dígitos 6 a 8 iguais aos da máscara do arquivo aberto;
  - mesma razão social (só grafia, abreviação na mesma sequência de palavras);
  - registro ativo.
- **Depois do CNPJ:**
  - a Receita é consultada pelo fluxo existente, com o mesmo limite e o mesmo reaproveitamento;
  - razão social ou município diferentes na Receita viram exceção ("possível mudança de titularidade");
  - matriz e filiais ficam separadas, cada uma com o próprio CNPJ, ligadas pela raiz.
- **Registro:** a conciliação aparece como automação (origem `automation`, executor identificado).

**Universo da avaliação.** Pela regra, sem consulta, 214 das 277 unidades do SIPEAGRO (77%) têm CNPJ completo e consistente na lista. As outras 63 ficam em exceção com motivo:
- 23 com máscara divergente;
- 21 com razão social divergente (nomes diferentes ou grafias que a regra não aceita);
- 9 ausentes da lista;
- 10 com registro suspenso, cancelado ou em outra situação não ativa.

Nenhum registro da área tinha mais de um CNPJ na lista. No Brasil inteiro, 10 registros têm.

**Verificação real (10 unidades)**, com critério fixado antes da execução (`%LOCALAPPDATA%\eag-compass-conciliacao-20261024\selecionar.mjs`):
- as 2 já conferidas à mão;
- 2 ausentes, 2 com razão social divergente e 2 com máscara divergente;
- as 2 correspondências únicas mais próximas.

Rodada pelo fluxo real isolado, commit `01ba7b0`, sem chave da Brave, com a Receita pela fonte gratuita do fluxo (`publica.cnpj.ws`, 3 consultas por minuto):

| | Resultado |
|---|---|
| Conciliadas automaticamente | 4 de 10 |
| Cadastro oficial confirmado (Receita, situação ativa) | 4 de 4. Uma é filial do grupo, no município do registro, e a razão social atual na Receita ainda é a mesma da lista |
| Em exceção | 6: 2 ausentes da lista (1 não aparece nela, talvez por ser posterior a 21/07, sem comprovação; 1 aparece com CPF em vez de CNPJ); 2 com CNPJ da lista diferente da máscara; 2 com razão social diferente |
| Intervenção manual | Nenhuma na execução. A carga da lista e a importação do arquivo do SIPEAGRO foram feitas por roteiro |
| Consultas à Receita | 4 feitas (3 na 1ª execução, 1 adiada pelo limite e feita na 3ª); 3 e depois 4 reaproveitadas; 1 adiada |
| Reexecução | 2ª e 4ª execuções sem consulta nova e sem nenhuma unidade alterada. Nenhum registro duplicado |

- **Unidade de grupo:** no 1º ensaio, ficou em exceção por titularidade incerta, porque a imprensa de 2024 relatou contrato de venda do complexo. Agora foi identificada pelo CNPJ da filial na lista oficial. A Receita, consultada em 24/10/2026, ainda mostra a mesma razão social, então nada registrado indica mudança de titular. A notícia não comprova venda concluída e não mudou a decisão.
- **Defeito encontrado e corrigido:** na primeira execução, a origem da conciliação não era guardada e a reexecução seguinte contava a unidade como alterada. Foi corrigido em `01ba7b0`, com regressão, e a verificação real foi refeita depois disso.
- **O que a identificação não comprova:** compra de milho, aceitação de milho GMO, canal ou autorização de contato.

**Contagens do relatório:**

| Conjunto | Categoria | Quantidade |
|---|---|---|
| Exterior (4 pares) | Candidatas das fontes | 172 = 111 + 23 + 26 + 12 |
| Exterior | Aceitas em descoberta = empresas únicas cadastradas (uma por candidata aceita; países diferentes) | 114 = 93 + 14 + 1 + 6 |
| Exterior | Exceções (sem identificação suficiente ou possível repetida) | 55 = 15 + 9 + 25 + 6 |
| Exterior | Descartadas automaticamente (Alemanha) | 3 |
| Goiás | Estabelecimentos consolidados da rodada | 285 = 277 do SIPEAGRO + 8 do mapa |
| Goiás | Linhas brutas que formaram esses estabelecimentos | 600 candidatas do SIPEAGRO (180 + 181 + 178 + 61 nas quatro partes importadas; o valor 420 anterior divergia do log preservado — corrigido em 27/10, PAPEL-COMERCIAL-20261027.md §5) + 9 objetos do mapa |

- **Ajuste por categoria:** o relatório anterior somava candidatas do exterior (172) e estabelecimentos de Goiás (285) como "457 candidatas ou unidades". São categorias diferentes, e o total foi retirado.
- **Empresas únicas em Goiás:** não são contadas enquanto o CNPJ não é conciliado. Unidades provisórias com o mesmo nome no mesmo município ficam juntas até a conciliação as separar pelo CNPJ.

**Próximas prioridades registradas** (não implementadas agora):
- separar importadores, traders e distribuidores, inclusive no diretório alemão (feito em 27/10: PAPEL-COMERCIAL-20261027.md);
- extrair canais fora da Alemanha (avisos legais de outros países) (feito em 27/10: CANAIS-PUBLICADOS-20261027.md);
- identificar os responsáveis por compras com fonte (feito em 27/10: RESPONSAVEIS-COMPRAS-20261027.md);
- conciliar as 63 unidades em exceção, que hoje dependem de pessoa;
- obter versão da lista mais nova que 21/07/2026.

As nove empresas do primeiro ensaio e as dez unidades desta verificação são amostras pequenas: não representam países ou estados inteiros. Domínio fora do ar, fonte insuficiente ou busca vazia continuam sendo limitação da pesquisa, não ausência de compradores.
