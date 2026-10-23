// Regras fixas da comparação "motor gratuito × busca web" (sem LLM). Funções puras: sinais no texto de um site,
// consolidação em empresas únicas e agregação por par. Nenhum nome, URL ou resultado fica aqui: tudo chega por arquivo.
// Regras de conferência do site: as mesmas do Compass (src/site-verification.js), sem cópia.
import { rulesFor, countryOk, signals } from "../../src/site-verification.js";
import { classifyResult } from "../../src/adapters/brave.js";
export { rulesFor, countryOk, signals };

// Nível por regra (a revisão manual, vinda de arquivo externo, prevalece): compatível exige site aberto, país,
// atividade e uso; sem isso, inconclusiva. Ruído (não comprador) só com evidência no domínio/título/início do texto.
export function levelOf(sig) {
  if (!sig.reach) return { level: "inconclusive", why: "site sem resposta ou sem texto" };
  if (sig.nonBuyer && !sig.activity) return { level: "irrelevant", why: "atividade não compradora no site" };
  if (sig.country === false) return { level: "out_of_area", why: "país não confirmado no site" };
  if (sig.activity && sig.use) return { level: "compatible", role: sig.trader ? "trader" : sig.coop ? "cooperativa" : "final" };
  return { level: "inconclusive", why: "atividade ou uso não confirmados no site" };
}

// Resultado da busca web → candidatas por site (só sites corporativos; diretórios, redes, notícias ficam como ruído).
export function webEntities(results) {
  const seen = new Map();
  const noise = {};
  for (const x of results) {
    const kind = classifyResult(x);
    if (kind !== "company_site") { noise[kind] = (noise[kind] ?? 0) + 1; continue; }
    if (!seen.has(x.host)) seen.set(x.host, { host: x.host, names: [x.title] });
  }
  return { entities: [...seen.values()], noise };
}

// Empresas únicas por par: mesmo site verificado ou mesmo identificador oficial = mesma empresa; nome parecido nunca une.
// e: { key, methods:Set, ids:Set, level, role, use, buy, imp, br }
export function consolidate(list) {
  const out = [];
  for (const e of list) {
    const same = out.find((o) => o.key === e.key || [...e.ids].some((i) => o.ids.has(i)));
    if (same) {
      e.methods.forEach((m) => same.methods.add(m));
      e.ids.forEach((i) => same.ids.add(i));
      same.units = (same.units ?? 1) + 1;
      // A evidência mais forte entre as unidades vale para a empresa (a origem de cada uma continua na lista privada).
      for (const k of ["use", "buy", "imp"]) same[k] = same[k] || e[k];
      if (e.level === "compatible" && same.level !== "compatible") Object.assign(same, { level: e.level, role: e.role });
      continue;
    }
    out.push({ ...e, methods: new Set(e.methods), ids: new Set(e.ids) });
  }
  return out;
}
export function aggregate(U, webMethod = "brave") {
  const web = (e) => e.methods.has(webMethod), free = (e) => [...e.methods].some((m) => m !== webMethod);
  const comp = (e) => e.level === "compatible";
  const c = (f) => U.filter(f).length;
  const lvl = (f) => ({ compativeis: c((e) => f(e) && comp(e)), uso: c((e) => f(e) && comp(e) && e.use), compra: c((e) => f(e) && comp(e) && e.buy), importacaoDeclarada: c((e) => f(e) && comp(e) && e.imp), brasilIndicio: c((e) => f(e) && comp(e) && e.br === "indício"), brasilPortfolio: c((e) => f(e) && comp(e) && e.br === "portfólio"), importacaoDoBrasilComprovada: c((e) => f(e) && comp(e) && e.br === "comprovada") });
  const roles = (f) => Object.fromEntries(["final", "trader", "distribuidor", "cooperativa"].map((r) => [r, c((e) => f(e) && comp(e) && e.role === r)]));
  return {
    unicasGratuito: c(free), unicasWeb: c(web), nosDois: c((e) => free(e) && web(e)), compativeisNosDois: c((e) => free(e) && web(e) && comp(e)),
    compativeisSoGratuito: c((e) => free(e) && !web(e) && comp(e)), compativeisSoWeb: c((e) => web(e) && !free(e) && comp(e)),
    inconclusivasGratuito: c((e) => free(e) && e.level === "inconclusive"), inconclusivasWeb: c((e) => web(e) && e.level === "inconclusive"),
    irrelevantesGratuito: c((e) => free(e) && ["irrelevant", "out_of_area"].includes(e.level)), irrelevantesWeb: c((e) => web(e) && ["irrelevant", "out_of_area"].includes(e.level)),
    niveisGratuito: lvl(free), niveisWeb: lvl(web), papeisGratuito: roles(free), papeisWeb: roles(web),
  };
}
// Tabela em Markdown só com números (o que pode ir para o repositório).
export function markdown(pairs) {
  const head = "| Par | Únicas G | Únicas W | Nos dois | Compatíveis só G | Compatíveis só W | Inconcl. G/W | Irrelev. G/W | Compra G/W | Brasil indício G/W | Consultas G/W | Tempo G (s) | Custo W (US$) |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|";
  const rows = pairs.map(({ id, t, meta }) => `| ${id} | ${t.unicasGratuito} | ${t.unicasWeb} | ${t.nosDois} | ${t.compativeisSoGratuito} | ${t.compativeisSoWeb} | ${t.inconclusivasGratuito}/${t.inconclusivasWeb} | ${t.irrelevantesGratuito}/${t.irrelevantesWeb} | ${t.niveisGratuito.compra}/${t.niveisWeb.compra} | ${t.niveisGratuito.brasilIndicio}/${t.niveisWeb.brasilIndicio} | ${meta.freeCalls}/${meta.webQueries} | ${(meta.freeMs / 1000).toFixed(1)} | ${meta.webCost.toFixed(3)} |`);
  return [head, ...rows].join("\n");
}
