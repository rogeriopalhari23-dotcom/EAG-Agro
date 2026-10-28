# Triagem do npm audit (28/10/2026)

- **Base:** commit `df7de60`, pacote `EAG-Compass-revisao-df7de60-20261028.zip` (SHA-256 `e1b1885e…6da381`), que fica preservado.
- **Relatório "antes":** `npm audit --json` na cópia extraída desse pacote, com os locks dele. Nenhuma chave nem dado real foi usado.
- **Relatório "depois":** o repositório com os locks atualizados.

## 1. O que o npm listou e o que é de fato

| Contagem do npm | Falhas reais |
| --- | --- |
| Raiz: 4 altas (`wrangler`, `miniflare`, `sharp`, `undici`) | **Uma cadeia de desenvolvimento.** Os avisos de origem estão em `sharp` (1) e `undici` (18). `miniflare` e `wrangler` só aparecem porque os incluem |
| Ponte: 2 moderadas (`nodemailer`, `ip-address`) | Dois problemas independentes. `nodemailer` soma 3 avisos do mesmo componente (`addressparser`) |

O código de produção do Worker usa só `jose` e `worker-mailer`, e nenhum dos dois foi apontado. `npm audit --omit=dev` na raiz: 0. Nem o Compass nem a ponte importam `undici` ou `sharp` diretamente.

## 2. Avisos

| Pacote (instalado) | Aviso | Como entra | Onde roda | Condição para exploração | Existe no Compass? | Correção e impacto |
| --- | --- | --- | --- | --- | --- | --- |
| `sharp` 0.35.4 | [GHSA-wq5f-xc86-pv6w](https://github.com/advisories/GHSA-wq5f-xc86-pv6w) (CVE-2026-96889, librsvg) | transitivo: `miniflare` → `sharp` (`wrangler` → `miniflare`) | desenvolvimento e testes | processar SVG não confiável pelo `sharp`, que o Miniflare usa no binding de imagens | Não. O `wrangler.jsonc` não tem binding de imagens e o código não processa imagens | 0.35.5, junto com o `miniflare` corrigido |
| `undici` 7.29.0 | 18 avisos (lista abaixo): DoS por resposta maliciosa, desvio da validação TLS com opções descartadas em `Agent` ou `BalancedPool`, cache e cookies entre usuários, quebra de SRI, divisão de resposta no interceptor de nova tentativa | transitivo: `miniflare` → `undici` | desenvolvimento e testes. Nos testes, o `dispatchFetch` vai para `localhost` | cliente `undici` falando com servidor hostil, ou uso de `Agent` com TLS personalizado, interceptores de cache, nova tentativa ou WebSocket | Não encontrei esse uso no Compass. O tráfego do `undici` nos testes é local. Não descarto uso interno do Miniflare em `wrangler dev` | 7.30.1, que só vem com `miniflare` 5.20261023.0-beta (`wrangler` 4.153.0). As versões de 4.149 a 4.152 ainda trazem 7.29.1 |
| `miniflare` 5.20260921.0-alpha | inclui os dois anteriores | direto (`devDependencies`, `tests/helpers/runtime.mjs`) | testes do Worker (`tests/worker.integration.mjs`) | as dos dois anteriores | as dos dois anteriores | 5.20261023.0-beta, a mesma versão que o `wrangler` 4.153.0 usa (deduplicada). Junto vem o `workerd` 1.20261023.1 |
| `wrangler` 4.136.1 | inclui `miniflare` | direto (`devDependencies`) | desenvolvimento local, migração e publicação feitas pela máquina do responsável | as do `miniflare` | as do `miniflare` | 4.153.0, versão menor sem mudança de API usada: `unstable_splitSqlQuery`, `d1 migrations apply --local` e `deploy --dry-run` conferidos |
| `nodemailer` 10.0.13 | [GHSA-8c8m-p3m8-cjg8](https://github.com/advisories/GHSA-8c8m-p3m8-cjg8), [GHSA-m943-m63m-w62w](https://github.com/advisories/GHSA-m943-m63m-w62w), [GHSA-85x2-q946-cp5h](https://github.com/advisories/GHSA-85x2-q946-cp5h) (`addressparser`) | direto da ponte | **ponte**, o componente que envia | endereço com comentário aninhado, `;` entre aspas ou `>` em parte local entre aspas, que gera destinatário diferente do cabeçalho | **Em parte.** O `MailComposer` analisa `to`. A extração automática de canais só aceita `[a-z0-9._%+-]` antes do `@`. O cadastro manual (`src/people.js`, `^[^\s@]+@[^\s@]+\.[^\s@]+$`) aceita aspas, `;`, `>` e parênteses. A ponte recusa envelope com destinatário diferente de um (`bridge/src/cycle.js`), o que barra destinatário extra, mas não barra um destinatário único trocado | 10.1.4, a primeira corrigida, mesma versão maior. O composer e a conexão SMTP usados não mudaram de API; os testes da ponte passaram 37/37 |
| `ip-address` 10.7.2 | [GHSA-rxp7-6hxx-x8q5](https://github.com/advisories/GHSA-rxp7-6hxx-x8q5) (`Address6`, tempo quadrático) | transitivo: `imapflow` → `socks` → `ip-address` | ponte (leitura IMAP) | proxy SOCKS com endereço IPv6 longo vindo de fonte não confiável | Não. A ponte não configura proxy | 10.7.5, só no lock, dentro da faixa `^10.1.1` do `socks`. O `imapflow` e o `socks` não mudaram |

Os 18 avisos do `undici`:
- GHSA-3wwx-pv8p-q78v, GHSA-pmjh-fq2x-6v4x, GHSA-r53p-7pc4-xj5r, GHSA-rfgv-xxqx-mfg5, GHSA-3xpg-4rpp-hhhm e GHSA-2jfj-6hjv-fm6j;
- GHSA-2gqq-gqf2-x968, GHSA-w293-vg96-wgc3, GHSA-8436-99hf-9mmv, GHSA-rx4f-c7p8-82vq, GHSA-4qv8-2p9j-2685 e GHSA-f72v-6w45-q472;
- GHSA-xjj6-f33q-929c, GHSA-4w7w-5xrc-9h26, GHSA-2m5v-pch6-74hx, GHSA-qrxm-fqhp-jwvm, GHSA-9fm3-97px-rjf6 e GHSA-55wc-3pg8-jfw6.

Todos estão em `https://github.com/advisories/<id>`.

## 3. Correção aplicada

Atualizei só o necessário, com versões exatas:
- `wrangler` 4.136.1 → 4.153.0;
- `miniflare` 5.20260921.0-alpha → 5.20261023.0-beta;
- `nodemailer` 10.0.13 → 10.1.4;
- `ip-address` 10.7.2 → 10.7.5, só no lock.

No lock da raiz mudaram 36 versões, todas dessa cadeia (`wrangler`, `miniflare`, `workerd` e os binários dele, `sharp` e os binários dele, `undici`). Entraram 27 pacotes: o `esbuild` 0.28.2 que o `wrangler` fixa, aninhado em `node_modules/wrangler`; o `esbuild` 0.28.1 do projeto não mudou. No lock da ponte mudaram só `nodemailer` e `ip-address`.

Não usei `npm audit fix --force`, não suprimi avisos e não troquei componentes.

## 4. Verificação

- `tests/worker.integration.mjs` (Miniflare e `workerd` novos): 2/2.
- Testes da ponte: 37/37.
- `wrangler d1 migrations apply --local` num diretório temporário: 0001–0055 aplicadas.
- `wrangler deploy --dry-run`: empacotou 1.400,38 KiB (377,83 KiB em gzip) sem publicar.
- Suíte completa: na cópia extraída do pacote novo (ver o `VERIFICACAO.md` dele).
- Navegador: não executado. As atualizações não alteram `public/` nem o `esbuild` que gera o site.
- `npm audit` depois: raiz 0, `--omit=dev` 0, ponte 0.

## 5. O que fica

- `npm audit` em zero mostra só que não há aviso publicado para estas versões. Não prova segurança.
- O `miniflare` e o `wrangler` usam versões *beta* da série 5 do Miniflare. O projeto já usava uma *alpha* da mesma série.
- O `wrangler` 4.153.0 foi publicado em 26/10/2026. Por ser recente, a próxima revisão independente deve olhar o comportamento no `wrangler dev`.
- O cadastro manual de e-mail aceita caracteres de endereço que o `addressparser` interpreta de forma especial. O `nodemailer` corrigido fecha os três avisos.
- **Proposta mínima, não aplicada nesta tarefa:**
  - restringir a parte local do cadastro manual ao mesmo conjunto da extração;
  - na ponte, comparar o destinatário do envelope com o endereço aprovado antes de enviar.

  Isso mexe em regra de cadastro e de envio, então fica para decisão.

  **Atualização (28/10):** autorizada e implementada localmente; ver `DESTINATARIO-APROVADO-20261028.md`.
