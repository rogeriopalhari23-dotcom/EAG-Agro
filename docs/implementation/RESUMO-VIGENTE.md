# Resumo vigente do projeto (atualizado em 07/12/2026)

**Leia este primeiro.** Este é o retrato atual do projeto e é substituído a cada atualização.

O histórico fica em `EVIDENCIAS.md`. O detalhe técnico fica nos documentos citados.

- **Ramo:** `revisao-independente-8d6b889`.
- **Produção:** `719b444` (Worker `12e3c465`, 100%, implantado em 22/10), conferida em 07/12/2026 por consulta só de leitura; banco remoto até a 0049, pendentes exatamente 0050–0059.
- **Nada foi publicado.**

## Finalidade

Prospecção simples:
- encontrar empresas pertinentes;
- qualificar com evidências;
- identificar responsáveis;
- preparar contato autorizado.

A infraestrutura serve a esse fluxo.

## Funciona localmente (testado; mundo simulado e dados fictícios)

**Seleção de mercado e descoberta:**
- seleção de mercado com comércio oficial;
- descoberta pelo mapa, no navegador, e pelas fontes oficiais e diretórios;
- cadastro em descoberta sem duplicar entre rodadas e commodities;
- Receita reaproveitada.

**Leitura de sites corporativos, só com transporte que valida e fixa o IP:**
- conciliação do CNPJ;
- papel comercial;
- canais;
- pessoas do site e do aviso legal;
- oposição declarada.

Isso funciona na prévia local e, pelo executor do computador da ponte, no modo `SITE_READER=remote` (`revisao-2026-10-22/LEITOR-SITES-20261028.md`).

**Situação das leituras de site no painel:** a situação é por prospecção (aguardando, recebida, aplicada ou encerrada sem aplicação), sem confundir com a fila geral.

**Compliance, contato e envio:**
- compliance: sanções, supressões, T11, oposição e exclusão pelo titular (inclusive evidências);
- fichas com aprovação por hash;
- envio pela ponte com os estados A2, A5 e A6 corrigidos e trava de instância sem corrida; ponte 0.3.3, que não foi instalada;
- identidade do destinatário (A7): parte local exata e domínio sem maiúsculas no Worker, na ponte e no diário. Versões geradas antes da correção ficam bloqueadas (`recipient_unverified`) até nova versão e aprovação (`revisao-2026-10-22/A7-CAIXA-DESTINATARIO-20261028.md`).

**Diretrizes da franquia (17/11, só local):**
- configuração única por produto e mercado (`src/franchise-guidelines.js`): os 13 perfis da tabela de 12/11/2026 e as 11 abas detalhadas recebidas, com mínimos, unidades, países, polos, focos e condições copiados; 01 Açúcar MI e 11 Soja EX só com a linha da tabela;
- ofertas versionadas e imutáveis; validação é ação própria de gestor ou Administrador (usuário, papel e data gravados; migração local 0059), nunca o nome digitado no cadastro;
- no fluxo: a prospecção (Radar Nacional e Internacional) escolhe oferta e versão, confere o destino autorizado antes de qualquer consulta externa e guarda a versão na prospecção e na rodada; o relatório avalia cada empresa (filtros, prioridade, estágio, próximo passo) sem consulta externa e sem gravação repetida; leitura de site tardia reavalia com a mesma versão; sem oferta validada é inteligência de mercado;
- ponto e produto confirmado só com evidência válida da própria empresa e da commodity; URL sozinha é indício;
- perfil de comprador da diretriz orienta a pesquisa: segmentos da rodada nacional pela chave (sem regra numa fonte = limitação registrada), grupos consumo/comércio da busca internacional pelos papéis, cobertura por papel na avaliação (papel gravado também pelas rodadas nacionais); Rodadas diretas conferem e guardam a versão da oferta e avaliam no cadastro direto;
- seis filtros (compatível, incompatível ou não confirmado), pontuação da franquia com mínimo e máximo, prioridade A/B/C pelo texto do documento, estágio separado, quatro níveis de acesso e quatro funções de decisão;
- B2Brazil recusado como fonte nova; Irã registrado como veio, com decisão de compliance exigida;
- telas: seletor de oferta e versão com resumo, faltas e polos da diretriz (atalho para estado e cidade), cadastro e validação de ofertas, compatibilidade na prospecção (com fundamentos, fontes, unidade de recebimento e informação confirmada) e na ficha da empresa; conferidas no navegador em computador e em 390 px.

**Verificação:** suíte completa `npm run check` com 755 + 2 + 62, sem falhas (17/11, perfil de comprador na pesquisa e fluxo ponta a ponta); roteiro de tela `tests/ui-ofertas.mjs` (opcional) aprovado no computador e em 390 px.

## Ainda não verificado no Worker

**Comportamento previsto, não demonstrado:**
- o executor de leitura falando com o Worker publicado, pelo Access e com o HMAC;
- a fila (`ASYNC_QUEUE`) acordando a prospecção na chegada de uma leitura; o cron de 5 min serve de reserva;
- o consumo real do D1, em linhas lidas, com o executor ocioso: as contagens de consultas e de linhas alteradas foram medidas em D1 em memória.

**Sem o executor ativo, o Worker não lê sites:** é pendência técnica explícita, e o fluxo nacional pelo mapa não cadastra empresas.

## Dependências para ativar (decisão e ação humana; nada executado)

1. Aplicação no Access só de `/api/site-reader/*`, com o token de serviço do leitor.
2. Secrets do leitor no Worker: `SITE_READER_HMAC_KEY`, `SITE_READER_ACCESS_CLIENT_ID` e `SITE_READER_ACCESS_AUD`.
3. Executor instalado no computador da ponte como tarefa própria, desligada até a transição, sem tocar na ponte.
4. Backup do D1 e migrações 0050–0059 (o §8 do roteiro cita 0050–0057; 0058 e 0059, das diretrizes, também são exigidas pelo código atual).
5. Publicação já com `SITE_READER="remote"`, seguida da conferência.

A sequência completa, com detecção de falha e reversão do código sem restaurar o banco, está em `LEITOR-SITES-20261028.md` §8.

A ponte 0.3.3 depende de outra ordem: primeiro o Worker, depois a ponte (`FLUXO-INTEGRADO-20261028.md` §6).

## Achados

**Encerrados localmente:**
- A1: exclusão de `person_evidence`.
- A3 e A4: aviso legal e conciliação pelo leitor seguro.
- A2, A5 e A6: estados da ponte (não instalada).
- A7: caixa da parte local na identidade do destinatário (28/10); compatibilidade testada na ordem de atualização e na reversão. Ao publicar o Worker, passos aprovados em versões antigas ficam bloqueados até nova aprovação (contagem prévia: `scripts/conferencia-envio-publicacao.sql`, não executada).
- Inconclusivos (28/10, `revisao-2026-10-22/INCONCLUSIVOS-20261028.md`):
  - nome da pessoa na oposição depois da exclusão;
  - CNPJ de outra entidade publicado no próprio site da candidata;
  - corrida na trava da ponte;
  - registros fora do formato: comportamento correto, com teste da aprovação acrescentado.
- Revisão do pacote `823262c` (28/10, `revisao-2026-10-22/REVISAO-PACOTE-823262c.md`):
  - D1: a exclusão alcança a sugestão da mesma empresa com o e-mail do contato cadastrado à mão, só quando o e-mail da sugestão tem escopo pessoal (revisão de `8405abb`: o e-mail genérico do aviso legal, compartilhado, apagava outra pessoa); o vínculo explícito (`contact_id`) continua alcançando só a pessoa vinculada;
  - D2: a fonte da oposição atingida pela exclusão fica só com a origem do site;
  - C1: a reserva da ponte não passa pelo pré-envio os passos de depois de amanhã e não regrava o mesmo motivo (351 → 11 instruções e 22 → 2 linhas por reserva ociosa, com 20 passos futuros).
- Política única de transporte.
- Desperdícios de lotes sem transporte.
- **Integração do executor (28/10):**
  - situação por prospecção;
  - aplicação por solicitante, com recuperação limitada;
  - reserva vencida recusada;
  - tempo limite cancelando a conexão.

**Abertos:**
- **Diretrizes da franquia, dados comerciais da EAG:** abas 01 Açúcar MI e 11 Soja EX; ofertas reais (código, fornecedor, região autorizada, pagamento aprovado, crédito, Incoterms, documentos, vigência e responsável); definição de "sobre rodas"; lote mínimo do etanol para exportação; litros do álcool para exportação; lista nominal de compradores excluídos; decisão de compliance sobre o Irã.
- **Diretrizes no fluxo:** a pesquisa automática em segundo plano (exploração) não escolhe oferta: roda como inteligência de mercado, identificada. Segmentos sem regra de descoberta (ex.: distribuidoras de combustíveis, indústria alimentícia) dependem de arquivo ou pesquisa assistida. A tela de criação direta de Rodada não tem seletor de oferta (a oferta entra pela prospecção ou pela configuração).
- **Leitura de sites:** conciliação recebida depois do encerramento de 7 dias exige nova execução.
- **Lote internacional de pessoas:** ainda não acompanha uma leitura pendente pedida por outro fluxo.
- **Exclusão sem vínculo verificável:** contato cadastrado à mão cuja sugestão só tem e-mail genérico, de outro domínio ou nenhum: a sugestão não é identificada pelo endereço nem pelo nome e continua até exclusão por vínculo explícito ou revisão.
- **Regra de pertencimento de e-mail** de domínio-pai ou subdomínio.
- **Registros reais fora do formato:** quantos existem na produção depende de consulta autorizada.
- **Externos:**
  - direito de armazenamento da Brave e orçamento entre máquinas;
  - lista do MAPA mais nova que 21/07/2026;
  - fontes oficiais de dirigentes (França, Noruega).

## Próxima ação

Decidir se e quando ativar a leitura de sites (§8 de `LEITOR-SITES-20261028.md`). A produção e as migrações pendentes foram conferidas em 07/12 (EVIDENCIAS.md); a branch `revisao-independente-8d6b889` tem cópia no GitHub desde 07/12 (`origin/revisao-independente-8d6b889`, sem CI nem deploy). Não há inconclusivo de código aberto. As melhorias locais separadas, se decididas, são a retomada após 7 dias, o lote internacional e a regra de domínio-pai ou subdomínio, cada uma à parte.

O fluxo não está integralmente resolvido enquanto as pendências acima existirem. O pacote `8405abb` antecede a restrição do vínculo por e-mail: nenhum ZIP novo foi gerado.
