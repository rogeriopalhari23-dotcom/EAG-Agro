# Revisão do pacote 823262c e correções (28/10/2026, só local)

- **Revisão:** feita pelo mesmo agente que implementou o código; não é revisão independente externa.
- **Relatório completo:** fora do repositório, em `eag-compass-revisao-823262c-r\RELATORIO-REVISAO-823262c.md`.
- **Correções:** sobre `823262c`.
- **Dados:** fictícios, com transporte falso e D1 em memória.

## Defeitos e correções

| # | Causa | Correção mínima | Regressão |
| --- | --- | --- | --- |
| D1 | `purgeContact` alcançava as sugestões de pessoa só por `contact_id`. Contato cadastrado à mão (sem aceite) deixava a sugestão (nome, e-mail, página) e a evidência dela depois da exclusão | Também entram as sugestões da mesma empresa, sem vínculo, cujo e-mail tem o hash do contato (o critério do aviso legal e da supressão). Valem para a purga, as evidências, o cache do aviso legal, os nomes da oposição e o plano de telefones. Nome parecido não vincula. A auditoria guarda só a contagem | `tests/exclusao-evidencias.test.mjs`, "D1/D2" |
| D2 | A oposição lida na página da própria pessoa guardava a URL pessoal depois da exclusão | Na oposição atingida pela exclusão (ou descarte), a fonte fica só com a origem do site, sem caminho, parâmetros ou fragmento. O motivo registra que a referência foi reduzida e não é o endereço exato da cláusula. O alcance e o bloqueio ficam | o mesmo teste, mais `tests/oposicao-declarada.test.mjs` |
| C1 | `prepareNext` passava pelo pré-envio completo todos os passos `pending`/`temp_failed`, inclusive os futuros, e regravava o motivo de espera a cada reserva | A consulta só traz passos com data planejada até amanhã (UTC); nenhum fuso, até UTC+14, torna devido um passo além disso. O motivo de espera (`not_due`, janela, intervalo de dias) é gravado só quando muda. O pré-envio completo continua imediatamente antes de qualquer envio | `tests/reserva-passos-futuros.test.mjs` |

**Contraprova no código de `823262c`:**
- D1 falha porque a sugestão continua com nome, e-mail e URL.
- C1 falha nos dois testes: 351 instruções por reserva, e o mesmo motivo é regravado.
- D2 foi conferido isolado: o código anterior mantém `/team/<nome>`, e o corrigido fica com a origem.

**Expectativas ajustadas em testes existentes, pela regra nova:**
- `tests/sending.test.mjs`: com só o passo futuro, o motivo passa a ser `nothing_due` ("nada vencido") em vez de `nothing_eligible`.
- `tests/oposicao-declarada.test.mjs`: a fonte vira a origem do site, com a nota.

## Custo da reserva da ponte

Mesmo cenário da revisão: 5 fichas, 20 passos futuros, sem envio.

| | Instruções SQL por reserva | Linhas alteradas por reserva | Chamadas ao transporte |
| --- | --- | --- | --- |
| `823262c` | 351 | 22 (20 motivos regravados + trava do remetente) | 0 |
| Corrigido | 11 | 2 (trava do remetente) | 0 |

- **O que foi medido:** só a reserva do Worker, em D1 em memória. A autenticação e o nonce da rota da ponte ficam fora da medição e não mudaram.
- **O que não foi medido:** as linhas lidas.
- **Projeção:** nenhuma, para produção ou para o plano.

## Testes

- Direcionados durante o trabalho:
  - envio: 49/49;
  - ponte: 54/54;
  - exclusão e oposição: 8/8;
  - exclusão, pessoas e leitura remota: 56, com a única falha corrigida pela expectativa acima.
- Suíte completa no estado final: `npm run check` com 739 + 2 + 62, sem falhas.

## Limitações que continuam

- A exclusão não identifica nome no trecho de oposição empresarial.
- Uma sugestão sem e-mail, cadastrada à mão, continua sem vínculo verificável: o nome não é critério.
- Conciliação depois de sete dias, lote internacional, domínio-pai ou subdomínio e registros reais não conferidos: como em `RESUMO-VIGENTE.md`.
