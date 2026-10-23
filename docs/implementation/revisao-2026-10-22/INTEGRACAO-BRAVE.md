# Integração local da Brave como fonte complementar (23/10/2026)

Integração local, a partir da comparação de 23/10 (`COMPARACAO-GRATUITO-BRAVE.md`). Não houve publicação, mudança de produção, exploração contínua nem mensagem. T11, supressões, sanções e aprovações seguem como estavam.

## O que funciona

**Regra única** (`src/web-discovery.js`), para todas as commodities e mercados.

1. **Fontes gratuitas primeiro.** São as que o Compass já aplica ao contexto: registros, mapa, diretórios e SIPEAGRO.
   - A busca web só é liberada quando há lacuna, em três casos:
     - nenhuma fonte gratuita cobre o país, a commodity e o papel (por exemplo, traders sem registro de atacado);
     - as fontes que cobrem falharam;
     - elas trouxeram menos de 10 candidatas para conferir.
   - Fonte gratuita pertinente ainda não rodada bloqueia a busca web.
   - Fonte que falhou conta como tentada e aparece como falha, não como ausência de empresas.
   - O Kaffeeverband passou a registrar a própria falha, como as demais fontes. Antes, uma falha dele não ficava registrada.
2. **Consulta montada por regra, sem LLM.**
   - No Radar Internacional: vocabulário por família de produto (quem usa o insumo, ou a mercadoria para importadores) no idioma de pesquisa do país. Há termos para todas as 22 commodities do catálogo.
   - Nas rodadas: rótulo do segmento comprador da própria configuração, mais a commodity e o lugar de origem.
   - País sem índice regional na Brave, ou idioma sem vocabulário, gera aviso na tela.
3. **Orçamento reservado antes de cada chamada.**
   - Reserva atômica na tabela `provider_budget`: teto mensal de 900 consultas, que o código não deixa subir, e limite por contexto:
     - 2 consultas por papel em cada busca;
     - 2 por rodada;
     - 3 por empresa nos perfis.
   - Pedidos simultâneos e retentativas passam pela mesma reserva, e falha também consome.
   - Sem reserva, nada sai. Se o teto mensal recusar, a reserva do contexto é devolvida.
4. **Executor único.**
   - Só o ambiente com `WEB_SEARCH_EXECUTOR=1` usa a chave: a prévia local em `tests/preview-server.mjs`.
   - `wrangler dev` e a produção ficam sem busca web, mesmo que a chave exista nelas.
   - No modo real, a prévia desconta no início o consumo já registrado da chave (`uso.json` da amostra) e soma cada chamada a esse arquivo antes de ela sair.
   - O roteiro antigo da amostra só faz ensaio.
   - A contagem local não controla o uso da mesma chave em outra máquina. Por isso nenhuma outra foi configurada.
5. **Descoberta separada de qualificação.**
   - O resultado aparece só na tela, como "candidata a validar".
   - Ficam fora da lista: diretórios, redes, notícias e referências. Um site aparece uma vez só.
   - Para registrar, a pessoa abre a página original e marca que conferiu nome, país e atividade.
   - O servidor recusa como fonte:
     - buscador, rede social, diretório ou notícia;
     - página de outro domínio que não o do site informado.
   - A candidata entra como "empresa encontrada", com as condições pendentes e um perfil por indício.
   - Título de busca, diretório e cadastro industrial nunca comprovam compra, importação do Brasil ou aceitação de GMO.
6. **Reaproveitamento sem duplicar.**
   - Site já cadastrado no país: reaproveita a empresa.
   - Empresa escolhida pela pessoa: reaproveita também.
   - Nome parecido sem identificador comum: vira pendência para a pessoa decidir, nunca fusão.
   - Só se acrescenta a relação com a commodity da busca. Confirmações, condições e decisores de outra commodity não mudam nem são copiados.
7. **"Buscar perfis públicos"** na aba "Contatos e pessoas" da empresa.
   - A busca usa o nome exato da empresa, sem a forma jurídica, e os termos de compras do idioma do país. O nome pode ser editado.
   - Cada resultado recebe uma classificação:
     - possível correspondência: a empresa aparece no título;
     - inconclusivo: a empresa aparece só na descrição, que costuma listar empregos anteriores;
     - sem correspondência.
   - Cada resultado mostra a fonte, a data da consulta e as incertezas: vínculo atual, cargo e autoridade, e possível homônimo.
   - "Usar como sugestão" exige abrir o perfil público, em `linkedin.com/in/…`. A pessoa entra "a validar", sem poder de compra.
   - Sem login, mensagem ou automação do LinkedIn.

## O que continua bloqueado ou depende de confirmação externa

- **Armazenamento de resultados.** A documentação da Brave condiciona guardar resultados a um plano com direito de armazenamento. Até Rogério confirmar no painel da conta ou com o suporte (searchapi-support@brave.com) que o plano contratado inclui esse direito, nenhum código grava títulos, descrições, URLs ou perfis devolvidos.
  - O que fica gravado: a consulta feita, a contagem, o custo e a lacuna.
  - Empresa ou pessoa registrada tem como fonte a página original aberta pela pessoa.
  - Estar fora do Git não resolve essa permissão.
- **Uso fora da prévia local.** Usar a busca web em produção exige três coisas:
  - autorizar o segredo e a publicação;
  - decidir o orçamento por máquina;
  - resolver o armazenamento.

## Verificações

**Simuladas.** Nada saiu para a rede: banco em memória, Brave e fontes falsas.
- `tests/web-discovery.test.mjs`, 9 testes:
  - lacuna das fontes gratuitas, incluindo a falha de uma delas;
  - orçamento com 5 pedidos simultâneos para 2 vagas;
  - desconto do consumo já registrado e teto que não passa de 900;
  - retentativas e limite por contexto;
  - erro 402 (sem crédito) e executor único;
  - resultado não gravado;
  - registro só pela página original e reaproveitamento pelo site;
  - nome parecido sem fusão e relação por commodity sem transferir confirmações;
  - perfis classificados como correspondência possível, inconclusiva ou ausente;
  - rodada e consulta para todas as commodities do catálogo.
- `tests/comparacao.test.mjs`, 2 testes, com as regras da comparação.
- Edge (prévia de demonstração, Brave simulada):
  - **Rodadas.** Quando há fontes gratuitas pendentes, a busca web fica bloqueada. Sem fonte gratuita aplicável, ela é liberada. Os resultados aparecem para conferência e não são gravados. O registro sem conferir a página original é recusado; com a página conferida, é aceito.
  - **Perfis públicos.** A tela mostra as contagens, as incertezas e a consulta pelo nome exato. A sugestão vira contato a validar.
  - Nenhuma exceção de JavaScript. O console mostra só mensagens esperadas ou anteriores: o 422 da tentativa de registro recusada de propósito, o 404 do favicon e um aviso de CSP (política de segurança de conteúdo) que já existia, vindo do estilo inline da barra de etapas da Visão geral (`public/app.js:466`). O diff não acrescenta nenhum `style`.
  - O bloco do Radar Internacional não foi aberto no Edge. A prévia de demonstração não gera a lista mensal de países sem armazenamento R2. Esse bloco usa os mesmos componentes de resultado e registro da rodada, e a API dele está coberta pelos testes.

**Reais**, em 23/10, pelo executor único (prévia em modo real, banco em memória isolado):
- O consumo já registrado da chave (28 consultas) foi descontado no início.
- Rodada com fonte gratuita pendente: busca recusada, sem consumir orçamento.
- Rodada sem fonte gratuita aplicável: 1 consulta, com 20 resultados.
  - 13 sites ficaram para conferir; 2 diretórios e 3 referências ficaram fora.
  - Nenhum resultado foi gravado.
- Perfis públicos de uma empresa de diretório público: 1 consulta, com 10 perfis.
  - Nenhum título cita o nome exato, então não houve possível correspondência. É o caso inconclusivo previsto.
  - Nenhuma pessoa foi gravada.
- Consumo depois das verificações: 30 de 900 no arquivo local e no orçamento do banco. Custo de cerca de US$ 0,01, dentro do crédito mensal.

**Comparação refeita** pelo roteiro genérico, com as fontes gratuitas reais de novo e a Brave pelos resultados já guardados (nenhuma consulta nova). Os números ficaram próximos do relatório, com variação das fontes ao vivo:
- Alemanha: 104 empresas gratuitas, contra 103 no relatório.
- Goiás: 293, contra 294.
- Chile: o mapa respondeu 502 nesta execução. A falha ficou registrada como tal, não como ausência de empresas.
- Chile: a Brave apareceu com 5 compatíveis, e não 4, porque faltava na revisão o vínculo entre os dois sites da mesma indústria. Já corrigi a revisão privada.

## Comparação reproduzível

- Roteiro: `scripts/comparar-gratuito-brave.mjs`, com as regras em `scripts/lib/comparacao.mjs`.
- Exemplo de pares, sem empresas: `scripts/comparacao/pares.exemplo.json`.
- O roteiro não chama a Brave. Lê por arquivo externo os resultados já obtidos e a revisão manual.
- A pasta de saída fica fora do Git.
