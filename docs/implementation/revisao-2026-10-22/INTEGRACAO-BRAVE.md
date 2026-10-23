# Integração local da Brave como fonte complementar (23/10/2026)

Integração local, a partir da comparação de 23/10 (`COMPARACAO-GRATUITO-BRAVE.md`). Não houve publicação, mudança de produção, exploração contínua nem mensagem. T11, supressões, sanções, aprovações e as regras de qualificação e contato seguem como estavam.

## 1. Quando a Brave complementa a pesquisa (regra única, por segmento)

Módulos: `src/web-discovery.js` e `src/commodity-vocab.js`.

**Segmentos.** Cada commodity tem os segmentos comerciais procurados, definidos por família de produto. Nunca por país ou pelos pares testados.

| Família | Segmentos |
|---|---|
| Café | torrefações; importadores e traders de café verde |
| Açúcar | indústrias de alimentos e bebidas; importadores e atacadistas |
| Milho e sorgo | fábricas de ração; amido e moagem; destilarias; importadores e atacadistas |
| Farelos e coprodutos | fábricas de ração; importadores e atacadistas |
| Demais famílias | consumidoras/processadoras; importadores e atacadistas |

Nas rodadas, os segmentos são os da própria configuração, com o rótulo já no idioma dela.

**Avaliação de cada segmento, na ordem abaixo.** A primeira regra que se aplica decide.

1. Existe fonte gratuita que cobre o segmento e ainda não rodou: **bloqueado**. Rode a fonte antes.
2. A fonte gratuita respondeu, mas a validação automática dela ainda não terminou (perfis do diretório): **bloqueado**. Termine a validação antes.
3. Há pelo menos 5 candidatas pertinentes ao segmento: **coberto**. Pertinente é a candidata com o mesmo papel, a atividade do segmento reconhecida no código, etiqueta ou nome da fonte, site para conferir, e que não foi descartada.
4. A mesma consulta já foi feita com sucesso: **bloqueado**. Repetir só gasta orçamento, porque o resultado não é guardado.
5. Nos demais casos há **lacuna** e a busca web é liberada. O motivo aparece na tela: nenhuma fonte cobre o segmento, as fontes falharam, ou há menos de 5 pertinentes.

**Exemplos.**
- Doze torrefações cobrem as torrefações, mas não os importadores de café verde. Esse segmento continua com lacuna. Há teste e verificação no Edge.
- Fábricas de ração não cobrem amido e moagem.
- Cobertura não é comprovação. Cada segmento mostra, à parte, quantas pertinentes têm sinal próprio de compra ou importação, porque comprovar compra é etapa de qualificação. Achar fábricas de ração não comprova compra de milho, e a busca web não é usada para isso.

**Orçamento** (sem mudança de teto ou de executor):
- reserva atômica antes de cada chamada, com teto de 900 consultas por mês;
- 2 consultas por segmento no mês e 3 por empresa na busca de perfis;
- falha e retentativa consomem a reserva;
- só a prévia local usa a chave (executor único), descontando o consumo já registrado;
- a contagem local não controla o uso da mesma chave em outra máquina.

## 2. Identidade das empresas

O domínio ajuda a conciliar, mas não basta para fundir cadastros nem para atribuir a commodity. A regra é determinística (`resolveIdentity`):

| Situação | Decisão |
|---|---|
| Identificador oficial do site (IVA, P.IVA, CIF, RUT, CNPJ) igual ao de uma empresa do mesmo país | mesma empresa: só se acrescenta a relação com a commodity |
| Registro de comércio (HRB/HRA) igual | só com a mesma razão social, porque o número é único apenas dentro do tribunal |
| Mesmo site de uma empresa do país, com razão social ou identificador coincidente | mesma empresa |
| Mesmo site sem coincidência, ou site usado por várias empresas | **revisão**: pode ser outra empresa ou unidade do grupo |
| Mesmo site de empresa de outro país | **revisão**: possível grupo; a relação nunca passa de um país para outro |
| Razão social igual, sem site nem identificador em comum | **revisão** |
| Nenhuma coincidência | empresa nova |

Uma empresa já cadastrada nunca é alterada. Razão social, identificador, site, país, unidades e relações de outras commodities continuam como estavam.

A relação com a commodity fica no nível da empresa. Se ela tem mais de uma unidade, a tela avisa que a unidade compradora fica a definir na qualificação. O registro de comércio (HR) não entra como identificador do cadastro.

## 3. O que é gravado, e de onde vem cada dado

Da resposta da Brave o Compass usa **só o domínio**. Com ele, o próprio Compass abre a página inicial e até duas páginas internas encontradas nela: aviso legal, contato, quem somos. O link profundo do resultado nunca é aberto (`src/site-verification.js`).

**Nunca gravado:** título, descrição, link profundo e posição do resultado, nem a associação entre consulta e resultado. Esses dados aparecem na tela apenas como orientação, marcados "não é gravado".

**Gravado no registro de uma candidata:**

| Campo | Origem |
|---|---|
| Razão social | Texto da página do site com a forma jurídica (GmbH, Srl, S.A., Ltda...), mais a URL dessa página (`companies.source_url`). Sem forma jurídica, vai para revisão e quem informa é a pessoa |
| Identificador oficial e tipo | Página do site, com validação de dígitos quando há regra pública (CNPJ, RUT) |
| Site | Domínio que o Compass abriu e de onde leu os dados |
| Atividade (`activity_text`, `activity_source`) | Trecho da página que mostra a atividade do segmento, com a URL e a data |
| Perfil comprador | Classe "possível" pelo segmento: consumidora final ou trader/distribuidor. Base: o trecho e a página. É indício |
| Condições (importa do Brasil, compra a commodity, usa como insumo) | Sempre **pendentes** |
| Evidência | Declaração própria de compra ou importação no site, gravada como evidência **pendente**, com trecho, página e data. Nunca confirma condição |
| Fonte na busca | "Site da própria empresa, lido pelo Compass em DATA (domínio encontrado por busca web complementar)" |
| Decisão de revisão | Na auditoria: quem decidiu, a decisão e o motivo, que é obrigatório |

**Gravado na sugestão de pessoa.** O formulário não traz nada pré-preenchido do resultado. A pessoa copia do perfil público aberto o endereço `linkedin.com/in/…`, o nome e o cargo, e marca que copiou dali.
- A pessoa entra como "contato a validar", com o cargo não verificado e a responsabilidade de compra pendente.
- Fica gravada uma nota dizendo que o perfil foi localizado por busca web e que os dados foram copiados do perfil aberto.
- Marcar que copiou não confirma vínculo atual nem poder de decisão.

**Bloqueado até confirmar o plano.** A documentação da Brave condiciona guardar resultados a um plano com direito de armazenamento. Até essa confirmação, no painel da conta ou com o suporte (searchapi-support@brave.com), nenhum dado vindo da Brave é persistido.
- O domínio só chega ao cadastro depois de o Compass ler o próprio site da empresa, que passa a ser a fonte.
- Se a confirmação disser que nem o domínio pode ser guardado, a regra muda num único ponto: o registro em lote.

## 4. Automação e revisão por exceção

- **Sem clique da pessoa:**
  - validação dos perfis do diretório logo depois da descoberta;
  - conferência dos sites de cada resultado (até 12 por consulta);
  - identidade;
  - classificação em "sem pendência", "revisar" ou "site sem resposta".
- **Registro em lote:** um botão registra todas as candidatas sem pendência, como "empresa encontrada". O servidor lê os sites de novo e não aceita dados vindos do navegador.
- **Revisão humana**, só para: identidade ambígua, país não confirmado, atividade não reconhecida, razão social ausente e sinal de atividade não compradora. A pessoa escolhe "é esta empresa" ou "é outra empresa", pode informar a razão social, e o motivo é obrigatório.
- **Nada disso** confirma compra, importação do Brasil, GMO, vínculo ou poder de decisão, nem libera contato. As regras de qualificação, triagem, ficha e envio continuam as mesmas.

## 5. Verificações

**Simuladas.** Nada saiu para a rede: Brave, fontes, sites (domínios `.invalid`) e empresas fictícias.
- `tests/web-discovery.test.mjs`, 7 testes:
  - 12 torrefações gratuitas e importadores ainda descobertos;
  - validação pendente e consulta repetida bloqueiam;
  - segmentos por família;
  - orçamento com pedidos simultâneos, desconto do consumo registrado, teto e retentativas;
  - executor único;
  - conferência automática e registro em lote: domínio compartilhado, outro país, sem razão social, sem resposta e mesmo IVA relaciona sem alterar o cadastro;
  - o que é gravado e nada do resultado no banco;
  - perfis;
  - rodada.
- `tests/comparacao.test.mjs`, 2 testes. As regras agora são as mesmas do Compass, sem cópia.

**Edge.** Prévia de demonstração, dados marcados "(fictícia)", sem rede: 33 de 33 verificações OK.
- **Radar Internacional.**
  - A lista mensal da prévia foi gerada e a busca "Alemanha × café" foi aberta.
  - As fontes gratuitas oferecidas foram o diretório e o mapa. Antes delas, a busca web ficou bloqueada.
  - O mapa trouxe 12 torrefações fictícias. O diretório falhou, e a falha apareceu como falha.
  - Torrefações cobertas e importadores com lacuna.
  - Conferência: 1 sem pendência, 2 para revisar e 1 sem resposta; diretório e notícia ficaram fora.
  - Registro em lote de 1 candidata. A decisão sem motivo foi recusada; com motivo, a candidata foi relacionada à empresa do grupo. Uma razão social informada na revisão gerou registro.
  - As empresas apareceram na busca, e nada do resultado de busca foi gravado.
- **Rodada.** Lacuna por segmento, conferência e registro pela pesquisa assistida.
- **Perfis.** Contagens, incertezas e formulário sem pré-preenchimento; a pessoa entra a validar.
- **Erros.** Só ocorreram os dois bloqueios provocados, e o teste exige ambos:
  - o diretório fora do ar na prévia (503 `source_unavailable`);
  - a decisão sem motivo (422 `invalid_field`).
  - Qualquer outro erro HTTP, de script ou de CSP reprova a verificação. Nenhum ocorreu.
- **CSP corrigida sem afrouxar a política.** O painel aplica estilo pelo CSSOM, sem atributo `style`. A política continua `style-src 'self'`.
- **Favicon:** `public/favicon.svg`, servido como `image/svg+xml`.

**Reais** (antes desta revisão, pelo executor único): 2 consultas; consumo de 28 para 30 de 900; nenhum dado de resposta gravado. Nesta revisão, nenhuma consulta paga nova.

## 6. Comparação reproduzível

- Roteiro: `scripts/comparar-gratuito-brave.mjs`.
- Regras: `scripts/lib/comparacao.mjs`, que reutiliza `src/site-verification.js`.
- Exemplo de pares, sem empresas: `scripts/comparacao/pares.exemplo.json`.
- O roteiro não chama a Brave. Lê por arquivo externo os resultados já obtidos e a revisão manual.
- A pasta de saída fica fora do Git.

## 7. Limitações restantes

- **Armazenamento.** O direito de armazenamento do plano da Brave não está confirmado, e a persistência de dados da resposta continua bloqueada.
- **Conferência por regra fixa:**
  - site montado só por JavaScript, ou sem aviso legal, cai em revisão;
  - a razão social depende da forma jurídica escrita na página;
  - o país depende do domínio ou do nome do país no texto.
- **Pertinência.** É calculada pela atividade que a fonte gratuita informa: código, etiqueta ou nome. Candidata do mapa sem etiqueta específica não conta para segmentos com mais de um tipo de atividade.
- **Unidade compradora.** Quando a empresa tem várias unidades, a relação fica no nível da empresa e a unidade é definida na qualificação.
- **Produção.** Usar fora da prévia local exige autorizar o segredo e a publicação, decidir o orçamento por máquina e resolver o armazenamento.
