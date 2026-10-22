# Aplicar a revisão no projeto original

Este pacote contém um patch incremental, os arquivos alterados, o entendimento funcional, a revisão inicial e a validação. Base esperada: commit `843d321224cbe4a941be490519dea67c8f955306` da branch `redesign-interface`.

O ZIP original foi sanitizado para revisão. **Não substituir o projeto de produção inteiro por esse snapshot**, nem copiar seus arquivos de configuração, credenciais ou identificadores para o ambiente real. O patch desta entrega contém somente alterações de código, testes e documentação.

## Roteiro para Claude no computador de Rogério

1. Leia `AGENTS.md`, as instruções locais e os três documentos desta revisão. Confira o estado do Git e os commits posteriores à base; preserve alterações locais. Crie uma branch de revisão.
2. Extraia o pacote em uma pasta separada do repositório. Confira `MANIFESTO-SHA256.json`.
3. Execute `git apply --check` apontando para `alteracoes.patch`. Se houver divergência, concilie os trechos; não sobrescreva o projeto nem descarte o trabalho posterior.
4. Aplique o patch, confira `git diff` e rode as verificações com Node 24 e as dependências já usadas pelo projeto. O caminho de `SKILL_PATH` deve apontar para a skill original validada nesse computador.
5. Rode a suíte completa e a conferência de interface no navegador local. Demonstre busca de compras para Chile/França/Alemanha, identidade sem autoridade, autoridade recusada, pessoa vinculada a dois produtos e lista de países preservada para todas as commodities.
6. Atualize as evidências com os resultados reais. Esta entrega não autoriza publicar, ligar exploração contínua, validar T11, aprovar ficha, gastar créditos ou enviar mensagens.

Exemplo de aplicação, a partir da raiz do repositório e usando o caminho real onde o pacote foi extraído:

```powershell
git status --short
git switch -c revisao-compass-20261022
git apply --check "C:\caminho\Compass-Revisao-Inicial-20261022\alteracoes.patch"
git apply "C:\caminho\Compass-Revisao-Inicial-20261022\alteracoes.patch"
git diff --check
npm run check
npm run test:ui
```

Se a branch já existir, abra-a e confira seu conteúdo; não recrie por força. O caminho acima é ilustrativo, não uma pasta já criada no computador de Rogério.

## Próximo lote de trabalho

Priorizar uma busca web com cobertura comprovada e orçamento definido, seguida da qualificação progressiva dos anexos. Manter o motor de e-mail existente e comprovar os estados da jornada com os bloqueios vigentes. Não confundir a entrega de links assistidos com a integração automática do LinkedIn ou uma ferramenta paga já contratada.
