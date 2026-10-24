# Revisão independente da integração Brave — 23/10/2026

Base recebida: pacote sanitizado do commit `8d6b8899a14bb40211d52d5997ea497775b710df`.
ZIP original: 11.016.986 bytes; SHA-256 `703405bc8fb46ab4926e088a906632841ab1974435face0c64807a4a04d60f27`.
Os 1.339 registros do inventário conferem com os arquivos. A revisão foi realizada em uma cópia Linux isolada, com Node 24.19.0. O repositório de Rogério e a produção não foram acessados nem alterados.

## Resultado e escopo

Foram reproduzidas falhas no cadastro web, acesso a sites e classificação de país, e corrigido o diário persistente do orçamento da prévia. As mudanças mantêm JS nativo, Worker/D1, os requisitos comerciais, a ponte de e-mail e as listas de destinos existentes. Não há migração nova nem dependência adicionada ao produto.

Esta é uma revisão dirigida da integração Brave e de seus pontos de entrada. Não constitui uma auditoria exaustiva de todos os módulos do Compass, validação jurídica do plano contratado ou comprovação de eficácia comercial em fontes reais.

## Achados corrigidos

| Prioridade | Evidência na base recebida | Correção |
|---|---|---|
| Alta | `foreignWebRegister` e `roundWebRegister` permitiam cadastro sem o executor, enquanto `budgetStatus` dizia armazenamento bloqueado. A reprodução cadastrou uma empresa fictícia sem executor/chave. | Exigir executor local e confirmação explícita de armazenamento antes de consultar sites ou cadastrar. Aplicado também às entradas declaradas como `web_search` em pessoas e pesquisa assistida. A interface retira os controles de cadastro quando bloqueados. |
| Alta | `readSite('https://127.0.0.1/')` chamava o transporte; redirecionamentos eram seguidos automaticamente. | HTTPS público, sem credenciais, IP literal, domínio local ou porta alternativa; redirecionamento manual limitado à mesma identidade de host; limite de 600 KB. O transporte Node da prévia resolve DNS, recusa IPs privados/reservados e fixa a conexão no resultado validado, preservando TLS. |
| Alta | Um IVA alemão fazia uma entidade com endereço austríaco ser considerada alemã. Registros nacionais contraditórios usavam o primeiro encontrado. Uma frase comercial com número de cinco dígitos também podia parecer endereço. | IVA/P.IVA/CIF isolados passam a indício. Endereço exige logradouro, número, país e formato postal reconhecido. Registros nacionais e endereço são conciliados; conflitos não dependem da ordem dos registros. |
| Alta | O diário real aceitava erro de leitura como consumo zero; dois processos podiam usar o mesmo arquivo sem exclusão; o mês era fixado na inicialização; gravação não era atômica. | Bloqueio exclusivo do diário, validação estrita, reserva persistida antes da chamada, troca atômica do arquivo e mês calculado em cada reserva. Diário ausente/corrompido ou falha de gravação impede consulta. |

Também foi acrescentada a recusa de cadastro web em rodada encerrada. O código de produção continua sem executor de busca web mesmo se apenas `WEB_SEARCH_EXECUTOR` for configurado: é necessário também o ambiente local.

## Armazenamento e operação local

O direito de armazenamento da conta Brave **não foi confirmado** nesta revisão. Na execução real, a configuração padrão permanece bloqueada. As variáveis `BRAVE_STORAGE_RIGHTS=confirmed` e `BRAVE_STORAGE_REFERENCE` só devem ser configuradas pelo operador depois de obter e registrar a confirmação aplicável ao plano, inclusive ao domínio. Um campo da requisição não habilita essa permissão. Uma referência textual não é, por si, prova de licença; o operador precisa manter a confirmação correspondente.

A demonstração e os testes habilitam uma confirmação expressamente fictícia apenas nos seus ambientes isolados. Isso não habilita a execução real. Dados de busca permanecem transitórios enquanto o armazenamento não estiver habilitado. Não há rastreamento universal de origem para impedir que um administrador copie dados por um formulário manual independente; as travas cobrem os fluxos identificados de busca web.

O diário continua usando o formato existente, por exemplo `{"2026-10":30}`. O exemplo é ilustrativo e não afirma o consumo atual da chave. Não crie um diário zerado para contornar uma falha: reconcilie o consumo da conta e preserve o arquivo existente. `BRAVE_USO_ARQUIVO` aponta para esse arquivo. O teto continua sendo no máximo 900 consultas/mês, podendo ser reduzido por `BRAVE_MONTHLY_CAP`; zero bloqueia consultas.

Há um executor por arquivo de diário. Após uma interrupção abrupta, um `.lock` pode permanecer: antes de removê-lo, confirme que o PID registrado não está executando e confira o consumo. Não há recuperação automática que possa liberar dois executores. A mesma chave em outra máquina, ou com outro diário, ainda exige coordenação externa; esta revisão não implementa um orçamento distribuído.

## Validação executada aqui

| Verificação | Resultado |
|---|---|
| Pacote original e inventário | SHA-256 e 1.339 registros íntegros |
| Suíte antes das mudanças | 627 principais + 2 Worker + 37 ponte, zero falhas |
| Regressões inicialmente reproduzidas | 8 falharam na base recebida e passaram após as correções |
| Suíte após as mudanças | 641 principais + 2 Worker + 37 ponte, zero falhas |
| Migrações existentes em banco local vazio | 0001–0049 aplicadas; nenhuma migração criada |
| `ui-smoke`, `ui-rodadas`, `ui-listas` | Passaram no Chromium local 153, headless |
| `ui-web-permissions` (novo, opcional) | Passou: bloqueios de lote, revisão e pessoa; controles habilitados só na condição fictícia; 390/1440 px; nenhuma exceção JavaScript |

Os 14 novos testes principais estão em `tests/revisao-brave-20261023.test.mjs`. Cobrem autorização, armazenamento, URL/DNS/redirecionamento, tamanho de página, país, concorrência de abertura do diário, reinício, corrupção, mudança de mês e teto menor/zero. O conjunto anterior de dez testes web foi preservado; recebeu configuração fictícia explícita de armazenamento e a expectativa corrigida de IVA como indício. As dependências da ponte foram instaladas antes da suíte.

As fontes Brave e os sites foram simulados nos testes. Nenhuma consulta paga nova, leitura de LinkedIn, contato, publicação, acesso à produção ou uso de chave real foi realizado. Navegador e ferramentas de QA foram instalados fora do projeto. Os testes de navegador feitos aqui não são as verificações anteriores no Edge de Rogério.

## Pendências que esta entrega não resolve

1. **Cobertura das Rodadas.** Por leitura de `roundSegments` em `src/web-discovery.js`, `pertinent` ainda conta somente a igualdade de `hints.segment`. Não exige site, conciliação de duplicatas, descarte ou validação concluída. Isso difere da definição de cobertura aplicada à pesquisa internacional e pode bloquear a busca complementar cedo demais. A correção exige conciliar o estado dos estabelecimentos e decisões da rodada; não foi substituída por outra contagem improvisada neste patch.
2. **Eficácia comercial.** Nenhuma empresa real foi qualificada nesta revisão. Site compatível, identidade e inscrição fiscal não comprovam compra da commodity, importação do Brasil, aceitação de GMO, vínculo atual ou autoridade de compra. A extração por regras continua sujeita a sites incompletos, grupos com várias entidades e conteúdo renderizado só por JavaScript.
3. **Orçamento entre máquinas e limites por contexto.** O diário resolve exclusão e persistência do total mensal no executor local. Os contadores específicos de busca/rodada/empresa ainda ficam no banco em memória da prévia e não sobrevivem ao reinício. O teto mensal persistente continua impedindo exceder o total naquele diário.
4. **Conferência de rede.** A proteção de DNS deste patch cobre o transporte da conferência web na prévia real. Não é uma auditoria de todos os conectores/coletores do projeto. Sites somente HTTP, redirecionamentos para outro domínio e formatos de endereço não reconhecidos vão para revisão; não são ausência de comprador.
5. **Publicação.** Integração ao repositório original, confirmação contratual de armazenamento, orçamento compartilhado e qualquer uso em produção permanecem separados. Não importar configurações sanitizadas para produção nem tratar esta entrega como autorização de envio.

## Referências técnicas

- [OWASP — SSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html): validação de destinos, DNS e redirecionamentos.
- [Comissão Europeia — registro no OSS](https://vat-one-stop-shop.ec.europa.eu/one-stop-shop/register-oss_en): inscrição de IVA pode existir sem estabelecimento naquele Estado.
- [Brave Search API — FAQ](https://brave.com/search/api/): direitos de armazenamento dependem do plano aplicável. Não houve acesso à conta do usuário.
