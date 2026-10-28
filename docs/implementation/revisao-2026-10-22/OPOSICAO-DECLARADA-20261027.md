# Oposição declarada ao contato ou ao uso comercial dos dados (27/10/2026)

Continuação de `6200fb8`. Ambiente local e isolado, sem rede nova, publicação, produção, Brave, exploração contínua ou contato.

## 1. A cláusula real e o seu alcance

**Onde está:** seção "4. Datenschutz" do aviso legal da trader de café verde da amostra de 27/10. O texto é o mesmo nas duas URLs preservadas do aviso legal.

| Frase (resumo traduzido do alemão; o original fica nos detalhes) | Leitura |
|---|---|
| Informações de acesso são guardadas, anonimizadas, só para estatística; não há repasse a terceiros | Prática da própria empresa sobre os dados do visitante. **Não é oposição** |
| A transmissão por e-mail pode ter falhas de segurança | Aviso. **Não é oposição** |
| O uso dos dados de contato do aviso legal para publicidade comercial é expressamente indesejado, salvo consentimento prévio por escrito ou relação comercial existente | **Oposição identificada.** Sujeito: a empresa. Atividade: receber publicidade ou contato comercial. Canal: os dados de contato publicados no aviso legal. Condições: consentimento prévio por escrito; relação comercial já existente |
| A empresa e todas as pessoas citadas no site se opõem, por meio desta declaração, a qualquer uso comercial e repasse de seus dados | **Oposição identificada e exercida** ("por meio desta"), não mera possibilidade. Sujeitos: a empresa e as pessoas citadas no site. Atividades: contato comercial e uso comercial dos dados, inclusive para prospecção. Canais: todos. Nenhuma condição nesta frase |

**Limitação do caso real:** não dá para saber, só pelo texto, se as condições da frase anterior (consentimento ou relação existente) também valem para a frase seguinte. Isso fica registrado como limitação. As condições nunca são presumidas, e nenhuma liberação foi feita.

## 2. Reconhecimento automático

A regra está em `src/contact-objection.js`. Funciona por frase, sem LLM, em alemão, inglês, português, espanhol, italiano, francês e neerlandês.

- **Precisa de três coisas na mesma frase:**
  - sujeito da própria empresa: "wir", "der Anbieter", "we", "nós", "noi"…, verbo na 1ª pessoa do plural, forma impessoal de proibição ou pessoa nomeada como sujeito;
  - verbo de oposição ou proibição;
  - objeto comercial (publicidade, contato comercial, uso comercial dos dados).
- **O que não conta como oposição:**
  - palavra isolada;
  - menção ao direito do visitante de se opor;
  - descadastro de newsletter;
  - direitos autorais;
  - a empresa dizendo que não repassa dados.
- **Sujeito de terceiro** (visitante, outro serviço) → cláusula que exige revisão. **Site compartilhado** com outra empresa cadastrada → também revisão; nada é estendido às outras empresas do domínio.
- **Alcance gravado:**
  - pessoas e empresa abrangidas;
  - atividade (contato, uso dos dados);
  - canais (todos, dados do aviso legal, e-mail, telefone);
  - condições citadas;
  - trecho original, cifrado e mostrado como "trecho original da fonte" com o idioma;
  - resumo em português marcado como tradução;
  - interpretação operacional e motivo;
  - URL, primeira e última leitura;
  - origem "identificada automaticamente pelo Compass".
  - Não é parecer jurídico.
- **Integração:** a mesma leitura do aviso legal, do site para pessoas e do site para canais, sem requisição nova. O cache do aviso legal passa a guardar as oposições. Uma entrada antiga, sem elas, é lida de novo uma vez.
- **Migração 0054** (`contact_objections`): uma linha por frase, sem duplicar na reexecução. Aplicada só no banco local dos testes.

## 3. O que o servidor bloqueia

Reaproveita os controles existentes: `restrictionsFor` (envio e tarefas), `standingRestrictions` (reaproveitamento), a criação de ficha, o cadastro de pessoa e canal, e as leituras automáticas.

| Alcance | Bloqueado |
|---|---|
| Empresa, todos os canais | Qualquer ficha, inclusive a de identificação pelo canal geral; envio; tarefas de contato; cadastro de canal |
| Pessoas citadas no site | Contato com pessoas da empresa (o canal geral não é afetado, se só esta frase existir) |
| Pessoa nomeada | Só os contatos dessa pessoa |
| Canal (aviso legal, e-mail, telefone) | Só os identificadores ou o tipo de canal citado |
| Uso dos dados (empresa ou pessoas) | Pesquisa e cadastro de pessoas: lidas, nenhuma cadastrada. Aceite e cadastro manual de pessoa. Leitura e cadastro de canais da empresa |
| Cláusula em revisão | As mesmas ações, até a revisão |

- **No envio**, a oposição é bloqueio definitivo do passo, e o provedor de envio não é chamado.
- **Consentimento ou relação comercial** nunca são presumidos por cadastro, campanha, pesquisa ou contato antigo. Não há liberação nesta etapa.
- **A restrição é da empresa:** continua valendo ao reaproveitar a empresa, trocar de commodity ou recriar uma pesquisa.
- **Nada é apagado:** empresa, pessoas, canais, perfis, atividade, papel comercial e evidência de mercado ficam como estavam. A seleção de países não muda.
- **Cláusula que some** de uma leitura completa da mesma página fica registrada para revisão e **não desbloqueia**. Falha de acesso não altera nada.

## 4. Tela

- **Resumo da empresa** (cartão do Radar):
  - etiqueta "oposição declarada ao contato ou ao uso comercial dos dados";
  - a primeira pendência é a próxima ação permitida.
- **Detalhes:**
  - o que o servidor bloqueia;
  - por frase: estado (identificada ou em revisão), resumo traduzido, condições (não presumidas), interpretação, motivo, trecho original com a fonte, datas e mudança para revisar.
- **Painel da empresa:** o mesmo bloco.
- A mesma restrição não pede confirmação de novo.

## 5. Verificação

- **Caso real** (pesquisa do Compass num banco local, só com as páginas guardadas da trader, sem rede e sem contato):
  - as 2 frases foram reconhecidas como na seção 1;
  - 7 pessoas lidas e nenhuma cadastrada;
  - leitura de canais interrompida;
  - contato bloqueado para a empresa, o canal geral e as pessoas.
- **Testes simulados** (`tests/oposicao-declarada.test.mjs`, 3 testes):
  - oposição explícita com condições;
  - aviso genérico de privacidade sem oposição (direito do visitante, newsletter, direitos autorais, prática da empresa, estatística);
  - palavra isolada;
  - oposição de uma pessoa e de um canal;
  - terceiro como sujeito;
  - outros idiomas;
  - pesquisa sem cadastro de pessoas;
  - reexecução sem duplicar;
  - falha de acesso sem mudança;
  - cláusula ausente sem desbloqueio;
  - outra commodity;
  - ficha de identificação pela API recusada;
  - cadastro de canal recusado;
  - envio bloqueado sem chamar o provedor;
  - pessoa e canal sem ampliação para a empresa;
  - domínio compartilhado em revisão;
  - nada apagado.
- **Suíte completa com a ponte:** 680 + 2 + 37, 0 falhas.
- **Navegador (Edge, uma prévia em memória por teste, encerrada; 1440 e 390 px):** `ui-oposicao`, mais `ui-responsaveis`, `ui-canais` e `ui-smoke`.

## 6. Limitações

- Frases com sujeito, verbo ou objeto fora do vocabulário dos 7 idiomas não são reconhecidas. A forma impessoal só vale com verbo de proibição.
- O alcance das condições de uma frase sobre a frase vizinha não é decidido automaticamente (caso real).
- Oposição publicada fora das páginas lidas (política de privacidade separada, PDF, página montada por JavaScript) não é encontrada.
- "Pessoas citadas no site" bloqueia contato com qualquer pessoa da empresa, porque não se confere se o contato foi citado no site. É a escolha conservadora.
- A liberação (consentimento ou relação existente, com evidência) não foi implementada. Quando for, deve usar as permissões já previstas.

## 7. Revisão de alcance (27/10)

As seções 2 a 6 ficam como registro da primeira versão. Esta seção corrige o que estava errado nelas.

**Desvios confirmados no código e corrigidos:**

| Desvio | Antes | Agora |
|---|---|---|
| Frase com sujeito terceiro (visitante, cliente, agência, outro serviço) | Bloqueava a empresa inteira até revisão | Fica como "dúvida registrada", sem atribuir oposição à empresa e sem bloqueio. O direito do visitante continua sem registro algum |
| Sujeito indeterminado | Atribuído à empresa | Dúvida registrada, sem bloqueio |
| "Pessoas citadas no site" | Bloqueava qualquer pessoa da empresa | Bloqueia só as pessoas identificadas como citadas nas páginas lidas, guardadas por hash e com a referência. As demais ficam "alcance a confirmar", em nota sem bloqueio. A oposição expressa da própria empresa continua separada |
| Cadastro de canal | Bloqueado também por oposição só a contato | Registrar canal é operação interna: só a restrição ao uso dos dados da empresa o bloqueia. O registro de evidência para compliance não é bloqueado pela oposição |
| Restrição de uso já conhecida | A pesquisa lia o site e descartava as pessoas depois | A pesquisa de pessoas e a leitura de canais nem começam (nenhuma requisição). Na primeira leitura, a oposição encontrada no aviso legal impede a leitura das páginas de equipe, e os leitores do site param na página em que a encontram |
| Condições | Lidas só na própria frase | Lidas pelo parágrafo. A condição de outra frase do mesmo parágrafo fica "alcance a confirmar"; nunca se afirma que a restrição é incondicional |
| Mudança do classificador | Não tratada | A mesma frase lida de outra forma não reescreve a restrição gravada: fica uma nota de reclassificação para revisão |

**Contato × uso dos dados:**
- **Oposição a contato:** bloqueia os contatos abrangidos (ficha, envio, tarefas).
- **Restrição ao uso dos dados:** bloqueia o tratamento abrangido para prospecção, que inclui o contato comercial com os mesmos sujeitos: pesquisa e cadastro de pessoas, leitura e cadastro de canais.
- **Não são bloqueados por esta regra:** registro de evidências, correção cadastral e histórico. As outras regras do projeto continuam valendo.

**Migração 0055** (só no banco local): pessoas abrangidas, alcance das condições, condições do parágrafo e nota de reclassificação. As linhas existentes não são reescritas.

**Caso real reavaliado** (páginas guardadas da trader, sem rede e sem contato):

| Restrição resultante | Fundamento |
|---|---|
| Contato pelos dados do aviso legal bloqueado | Frase 1: a empresa declara indesejado o uso desses dados para publicidade. As condições (consentimento prévio por escrito, relação comercial existente) estão na própria frase; nenhuma é presumida |
| Contato com a empresa por qualquer canal bloqueado, inclusive o canal geral | Frase 2: "o fornecedor" se opõe a qualquer uso comercial dos seus dados (oposição exercida pela própria empresa) |
| Uso dos dados para prospecção bloqueado (pessoas e canais não pesquisados) | Frase 2 |
| Pessoas citadas no site: **0 identificadas** | O aviso legal não traz nomes, e a página de equipe não é mais lida (a restrição de uso aparece antes). Nenhum funcionário é tratado como opositor comprovado por esta frase; o bloqueio de contato vem da oposição da empresa |
| Condições da frase 1 aplicadas à frase 2 | Alcance a confirmar (mesmo parágrafo) |

Em relação à primeira versão, as 7 pessoas da página de equipe deixaram de ser lidas.

**Testes** (`tests/oposicao-declarada.test.mjs`, 3 testes, pelas rotas reais de ficha, canal, evidência e pesquisa, com os demais controles ativos):
- direito do visitante sem bloqueio;
- frase de terceiro como dúvida sem bloqueio;
- oposição individual sem extensão à colega nem ao canal geral;
- pessoa citada bloqueada e pessoa sem vínculo com a cláusula liberada pela oposição ("alcance a confirmar");
- oposição empresarial ampla mantida, com envio bloqueado sem chamar o provedor;
- evidência de compliance não bloqueada; canal recusado só pela restrição de uso;
- condições pelo parágrafo;
- oposição só a contato sem bloquear pesquisa nem registro de canal;
- cláusula ausente vai para revisão sem desbloquear;
- restrição de uso consultada antes do enriquecimento, sem requisição nova;
- reexecução sem duplicar;
- reclassificação preservando a restrição.

**Resultados:**
- suíte completa com a ponte: 680 + 2 + 37, 0 falhas;
- `ui-oposicao` no Edge, em 1440 e 390 px.

**Limitações que restam:**
- Sujeitos terceiros fora do vocabulário (outros nomes de agência ou parceiro) podem passar como impessoais.
- Quem é "citado no site" depende das páginas lidas, e a leitura para quando a restrição de uso aparece. Por isso o alcance individual fica muitas vezes "a confirmar", sem bloqueio. O bloqueio só vem quando há base comprovada.
- O site compartilhado continua em revisão com bloqueio desta empresa até a revisão.
- Não há liberação.
