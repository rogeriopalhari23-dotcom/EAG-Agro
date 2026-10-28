# Verificação integrada do fluxo (28/10/2026)

- **Base:** `9b39786`, com as correções desta etapa em `e259bbd`, `32e4e88`, `2ef938e` e `2e85e35`.
- **Ambiente:** só local, com dados fictícios (mundo simulado da suíte) e Node 24 no Windows.
- **Nada foi publicado.** Nenhuma consulta paga, Brave, envio ou contato.
- **Como ler as colunas:**
  - "Demonstração" usa o transporte simulado (só sites fictícios) e não prova o ambiente publicado;
  - "Worker" é o **comportamento previsto**, porque não foi verificado no Worker.

> **Atualização (28/10, local):** a opção A foi implementada: `LEITOR-SITES-20261028.md`. Com o executor do computador da ponte, conciliação, papel comercial, canais, pessoas, aviso legal e oposição voltam a funcionar no modo `SITE_READER=remote`, que é o comportamento previsto no Worker, ainda não verificado nele. Sem o executor ativo, valem as pendências descritas abaixo.

## 1. Matriz do fluxo

| Etapa | Onde executa | Exige | Produz | Reaproveita | O que realmente impede a próxima |
| --- | --- | --- | --- | --- | --- |
| Seleção de mercado | Worker (Comtrade pela chave); MDIC pelo GitHub Actions mensal, guardado no R2 | lista mensal e resumo por país | destinos com comércio oficial, "mercados a investigar" | resumo mensal | sem comércio oficial do produto, não há busca de empresas (R12.14) |
| Descoberta | mapa (OpenStreetMap) **no navegador** (a Overpass recusa a Cloudflare); ABIC, registros FR/NO, diretório alemão e LENAA no Worker; Brave só no executor local, bloqueada | política de pesquisa vigente | candidatas com fonte | candidatas da rodada (reexecução não duplica) | nenhuma; fonte indisponível fica pendente, e as demais seguem |
| Identificação cadastral | Receita (`publica.cnpj.ws`, 3/min) no Worker; lista do MAPA por script; **CNPJ publicado no site: só onde há leitura segura de sites** | identificador completo | estabelecimento identificado, cadastro em descoberta | consulta da Receita dentro da validade, **agora também entre rodadas** (`e259bbd`) | sem identificador completo, a candidata vai para exceções com o motivo; não é cadastrada |
| Papéis comerciais | perfis do diretório no Worker; **site: só com leitura segura** | candidata com site ou perfil | papel por commodity, com fundamento | cache `site_roles` por 90 dias, só com capacidade compatível | nenhuma; sem leitura, o papel fica desconhecido (pendência) |
| Canais | **site: só com leitura segura**; registro manual no Worker | site oficial não compartilhado | canais publicados, com finalidade e fonte | 90 dias, só com capacidade compatível | sem canal, não há ficha de identificação (destinatário = canal geral) |
| Pessoas | quadro societário (BrasilAPI) no Worker; **site e aviso legal: só com leitura segura**; pesquisa assistida e registro manual | perfil aderente | pessoas a validar e evidência por dimensão | prazo da fonte (180 ou 30 dias); releitura do site só quando há transporte | nenhuma; a pessoa não vira contato sem aceite |
| Compliance | listas de sanções importadas; triagem no Worker; T11 validado por uma pessoa; oposição lida no site (**só com leitura segura**) | listas válidas | triagem, restrições | listas por versão | sanção, supressão, oposição, T11 pendente, canal `planned` e campanha inativa impedem a ficha ou o envio |
| Preparação de contato | Worker (fichas, revisor, aprovação por hash); envio pela ponte (computador local) | destinatário, campanha ativa, aprovação individual | ficha aprovada e fila de envio | ficha imutável por versão | qualquer controle comercial acima; aprovação não regenera texto |

**Reaproveitamento entre commodities:** no cadastro, a empresa já registrada pelo CNPJ ganha a relação com o produto novo, sem duplicar. Medido: milho depois de soja, com 3 empresas, 0 duplicadas e 0 consultas novas à Receita. A etapa "empresas já cadastradas" depende da atividade registrada; no mundo simulado, a Receita responde a mesma atividade para todas, então isso não foi medido ali.

## 2. Leitura segura de sites no Worker: impacto e alternativas

**Comportamento previsto no Worker:** a leitura de sites corporativos fica indisponível (`9b39786`). A documentação da Cloudflare não garante a recusa de nome que resolve para endereço privado no `fetch`. Medido no fluxo nacional, sem transporte:
- 0 empresas cadastradas;
- 6 exceções;
- 5 sites não lidos.

O CNPJ das candidatas do mapa vem do site. **O fluxo nacional por mapa deixa de cadastrar empresas, e a produção atual (`719b444`) ainda lê sites pelo fetch comum.** Publicar este código sem decisão retiraria funções essenciais.

Agora isso aparece de forma explícita, na tela e no relatório:
- a prospecção mostra "Concluída com pendência técnica";
- há um único aviso, com o que não foi lido;
- a próxima ação "não depende de aprovação".

**Ficam indisponíveis no Worker:**
- conciliação do CNPJ pelo site;
- canais publicados;
- pessoas do site oficial e do aviso legal;
- papel comercial pelo site;
- conferência da busca web;
- leitura de oposição declarada no site.

**Continuam funcionando:**
- mercados;
- fontes oficiais (Receita, MAPA, registros FR/NO, diretório, ABIC);
- quadro societário;
- cadastro manual de contatos e canais;
- compliance (listas, triagem, T11);
- fichas e envio.

**Limitação:** um contato registrado à mão não passa pela leitura de oposição do site.

**Alternativas, sem contratar serviço** (decisão necessária antes de publicar):

| Opção | Custo | Garantia | Limitação |
| --- | --- | --- | --- |
| A. Leitura de sites pelo computador da ponte, que já fica ligado e já tem o token de serviço do Access e o HMAC, com o transporte que fixa o IP; o resultado sobe por rota autenticada, como os outros resultados da ponte | nenhum gasto; desenvolvimento (rota e tarefa na ponte) | mesma do executor local (IP validado) | depende do computador ligado; mexe na ponte (etapa futura, não feita) |
| B. `fetch` do Worker com as regras de URL e redirecionamento, registrado como capacidade "plataforma" | nenhum | menor: sem validação do IP conectado; risco residual aceito por decisão | a proteção contra destino privado depende da rede da plataforma, não documentada para o `fetch` |
| C. Manter indisponível no Worker e fazer a leitura de sites só na prévia local | nenhum | IP validado | os resultados da prévia ficam no banco em memória: não chegam à produção sem importação |

**Recomendação:** A, que preserva a garantia com a estrutura existente. Se for preciso publicar antes, B só com risco aceito por escrito. Nada disso foi implementado.

## 3. Lote misto e pendências (`tests/fluxo-integrado.test.mjs`)

**Nacional (café, Guaxupé/MG, 150 km):**
- **Lote:**
  - empresa já identificada;
  - candidata sem CNPJ no site;
  - site fora do ar;
  - candidata sem site;
  - nome numa lista de sanções;
  - Receita com 429 uma vez;
  - empresa com evidência suficiente.
- **Resultado:**
  - as 3 com CNPJ cadastram;
  - as 3 incompletas vão para exceções com motivo, sem parar as demais;
  - o 429 é adiado e retomado;
  - a empresa já identificada não é duplicada;
  - a correspondência de sanção fica registrada;
  - oposição registrada depois bloqueia só a ficha daquela empresa.
- Nenhuma decisão é pedida.
- **Sem transporte:**
  - pendência técnica explícita;
  - nenhum site requisitado;
  - nenhuma decisão pedida;
  - uma só entrada de conciliação.

**Internacional (Alemanha, café):**
- **Com transporte:** lê papéis, canais e pessoas.
- **Sem transporte:**
  - o cadastro segue, porque não depende do site;
  - a pendência é registrada uma vez, sem rodadas repetidas;
  - o diretório fora do ar fica pendente e as demais fontes seguem.

## 4. Desperdícios medidos e corrigidos

Medição temporária, mundo simulado em Node local (`artefatos\medicao-fluxo.mjs` e `medicao-lotes.mjs`, fora do repositório):

| Cenário | Antes | Depois |
| --- | --- | --- |
| Lote de pessoas sem transporte (12 empresas), por execução | 30 rodadas, 150 consultas ao BrasilAPI e 150 gravações, **a cada execução** (pesquisa vencida na hora, regressão de `9b39786`) | 3 rodadas, 12 consultas e 12 gravações na 1ª; 0 e 0 nas seguintes |
| Lote de canais sem transporte | 20 rodadas vazias, informando "10 pesquisadas" | 1 chamada, pendência informada |
| Papel comercial sem transporte | até 12 rodadas, terminando em "ok" | 1, com pendência |
| Reexecução da mesma área e commodity | 23 requisições (Receita: 3 consultas novas) | 20 (Receita: 0 feitas, 3 reaproveitadas) |
| Milho depois de soja | 22 requisições (Receita: 3) | 19 (Receita: 0) |
| Prospecção completa, 1ª execução | 30 requisições; 198 ms em Node local com D1 em memória | igual |

**Medido e não alterado** (fontes gratuitas, 1 requisição por página; reduzir exigiria um cache de páginas novo, sem necessidade demonstrada):
- a conciliação e os canais leem o `robots.txt` e a página inicial das mesmas 3 empresas, o que dá 6 de 21 requisições a sites;
- uma rodada nova relê os sites das candidatas para conciliar o CNPJ (15 requisições).

## 5. Interpretação e tela

Corrigido em `e259bbd` e `32e4e88`:
- **Etapa sem leitura:** aparecia "ok: 0 empresa(s) lida(s)" e "nenhuma candidata com site". Agora é pendência, e o relatório marca a fonte "site" como indisponível.
- **Lote de pessoas:** contava falha de fonte como pesquisada. Agora separa pesquisada, com falha, ignorada e pendente.
- **Tela, conferida no Edge local a 1440 e 390 px:**
  - "Concluída com pendência técnica";
  - rótulos em português no lugar dos códigos;
  - os canais mostram o motivo em vez de oferecer uma leitura impossível;
  - os botões dizem o que não foi lido;
  - o painel de pessoas não mostra mais "null".
- Roteiros `ui-canais`, `ui-responsaveis` e `ui-radar-identidade`: passaram.

## 6. Estados da ponte (A2, A5, A6; `2e85e35`, ponte 0.3.1 não instalada)

- **A2:** a recusa comprovadamente anterior ao SMTP vai com `refusedBeforeSmtp` e o código. O Worker:
  - grava o passo como `blocked` (`bridge_refused:<código>`), sem contar no teto e sem ocupar o intervalo;
  - não exige resolução de indeterminado;
  - com lease vencido e recusa comprovada, cancela o passo, com resolução da ponte;
  - trata o informe repetido como idempotente.
- **A5:** a etiqueta passa a ser `t1:<id da chave>:<hmac>`; a troca de chave não é lida como troca de destinatário.
- **A6:** "já aceito" vem antes das conferências de destinatário; a recuperação de "não enviado" de passo aceito informa o aceite.
- **Compatibilidade** (testada com o Worker e a ponte 0.2.1 do pacote `ad2cf05`):
  - envio normal nas 4 combinações;
  - ponte nova com Worker antigo: o Worker ignora o campo, e o passo fica indeterminado e conta no teto, como antes;
  - a proteção completa exige Worker e ponte novos;
  - ordem: Worker, depois a ponte.
- **Testes:** `bridge/test/estados-ponte.test.mjs` (5). A contraprova falha nos 5.

## 7. Continua em aberto

- **A7:** maiúsculas na parte local.
- **Inconclusivos:**
  - nome cifrado na oposição depois da exclusão;
  - CNPJ por redirecionamento (a Receita não foi conferida);
  - corrida na trava da ponte;
  - registros reais fora do formato.
- **Pertencimento de e-mail** de domínio-pai ou subdomínio, separado.
- **Decisão da seção 2**, antes de qualquer publicação.
