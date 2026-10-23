// Amostra pequena da Brave Search API (decisão de Rogério em 22/10/2026): mede o ganho da busca web na descoberta de
// empresas e de pessoas de compras, sem contato com ninguém e sem gravar nada no Compass.
//
//   node scripts/amostra-brave.mjs --ensaio      → só lista as consultas planejadas (nenhuma chamada, sem chave)
//   node scripts/amostra-brave.mjs               → executa (até --max consultas, padrão 25)
//
// Chave: variável BRAVE_SEARCH_API_KEY ou linha BRAVE_SEARCH_API_KEY=… em .dev.vars.local (nunca no Git nem no chat).
// Limites: --max por execução e 900 consultas por mês (abaixo do crédito mensal de US$ 5 ≈ 1.000 consultas), contados em
// %LOCALAPPDATA%\eag-compass-amostra-brave\uso.json. Resultados brutos ficam só nessa pasta local (os termos da Brave
// condicionam o armazenamento ao plano); o terminal mostra apenas números agregados.
// Regras gerais (família de produto × idioma do país), não combinações isoladas. Nenhuma empresa da amostra é cadastrada.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { braveWebSearch, classifyResult, profileCitesCompany } from "../src/adapters/brave.js";

const args = process.argv.slice(2);
const DRY = args.includes("--ensaio");
const maxAt = args.indexOf("--max");
const MAX = maxAt >= 0 && Number(args[maxAt + 1]) > 0 ? Math.min(60, Number(args[maxAt + 1])) : 25;
const MONTHLY_CAP = 900;
const DIR = join(process.env.LOCALAPPDATA ?? ".", "eag-compass-amostra-brave");

// Atividade compradora por família de produto e idioma (perfil comprador da skill e do prompt mestre).
const ACTIVITY = {
  coffee: { de: "Rohkaffee Import Kaffeerösterei", it: "importatore caffè verde torrefazione", es: "importador café verde tostaduría", en: "green coffee importer roaster" },
  sugar: { es: "importador de azúcar industria de alimentos", en: "sugar importer food manufacturer", pt: "indústria de alimentos compra açúcar" },
  corn: { es: "fábrica de piensos maíz importación", pt: "fábrica de ração milho", en: "feed mill corn importer" },
};
const COMMODITY_WORD = { coffee: /kaffee|caff|café|cafe|coffee/i, sugar: /zucker|azúcar|azucar|sugar|açúcar|sucre/i, corn: /mais|maíz|maiz|corn|maize|milho/i };
const BUY_WORD = /import|einkauf|compra|achat|acquist|procure|purchas|sourcing|suprimento|abastec|rösterei|torref|tostad|piensos|ração|feed/i;
const ROLE_WORD = /einkauf|beschaffung|purchas|procure|buyer|sourcing|compras|comprador|abastecimiento|acquisti|achats|supply chain|suprimentos/i;
const ROLE_QUERY = { de: "Einkauf OR Beschaffung OR procurement", it: "acquisti OR procurement OR buyer", es: "compras OR abastecimiento OR procurement", pt: "compras OR suprimentos OR comprador", en: "procurement OR purchasing OR buyer" };
// Amostra: pares com comércio registrado com o Brasil no extrato público do projeto (Café–Alemanha, Café–Itália,
// Açúcar–Chile, Milho–Espanha) e um nacional (Milho–Goiás).
const SAMPLE = [
  { commodity: "coffee", country: "DE", lang: "de", where: "" },
  { commodity: "coffee", country: "IT", lang: "it", where: "" },
  { commodity: "sugar", country: "CL", lang: "es", where: "Chile" },
  { commodity: "corn", country: "ES", lang: "es", where: "España" },
  { commodity: "corn", country: "BR", lang: "pt", where: "Goiás" },
];

function apiKey() {
  if (process.env.BRAVE_SEARCH_API_KEY) return process.env.BRAVE_SEARCH_API_KEY.trim();
  if (!existsSync(".dev.vars.local")) return null;
  const line = readFileSync(".dev.vars.local", "utf8").split(/\r?\n/).find((l) => l.startsWith("BRAVE_SEARCH_API_KEY="));
  return line ? line.slice("BRAVE_SEARCH_API_KEY=".length).trim().replace(/^"|"$/g, "") || null : null;
}
const month = new Date().toISOString().slice(0, 7);
const usageFile = join(DIR, "uso.json");
const usage = () => { try { return JSON.parse(readFileSync(usageFile, "utf8")); } catch { return {}; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const plan = SAMPLE.map((s) => ({ ...s, discovery: [`${ACTIVITY[s.commodity][s.lang]} ${s.where}`.trim()] }));
if (DRY) {
  console.log(`ENSAIO — nenhuma chamada. Limite por execução: ${MAX}; mensal: ${MONTHLY_CAP}.`);
  for (const p of plan) console.log(`${p.commodity}/${p.country}: ${p.discovery.map((q) => JSON.stringify(q)).join(" · ")} + até 3 pesquisas de pessoas (site:linkedin.com/in) nos sites corporativos encontrados`);
  process.exit(0);
}
// Executor único desde 23/10/2026: a busca web sai só pelo Compass (prévia local, tests/preview-server.mjs com
// PREVIEW_REAL=1), que reserva no orçamento antes de cada chamada e desconta este mesmo consumo registrado. Este roteiro
// fica só como ensaio; a comparação reproduzível é scripts/comparar-gratuito-brave.mjs (sem chamada à Brave).
console.error("Execução real desativada: o executor único da busca web é a prévia local do Compass. Use --ensaio para ver as consultas.");
process.exit(3);
const key = apiKey();
if (!key) { console.error("Chave ausente: grave BRAVE_SEARCH_API_KEY em .dev.vars.local (não cole a chave no chat)."); process.exit(2); }
mkdirSync(DIR, { recursive: true });
let used = 0;
const monthUsed = () => (usage()[month] ?? 0);
async function search(params) {
  if (used >= MAX) throw Object.assign(new Error("limite da execução"), { cap: true });
  if (monthUsed() >= MONTHLY_CAP) throw Object.assign(new Error("limite mensal"), { cap: true });
  const u = usage(); u[month] = (u[month] ?? 0) + 1; writeFileSync(usageFile, JSON.stringify(u)); // conta antes: falha também consome
  used++;
  await sleep(1100);
  return braveWebSearch(params, { apiKey: key });
}

const raw = [], report = [];
for (const p of plan) {
  const row = { pair: `${p.commodity}/${p.country}`, queries: 0, failed: 0, empty: 0, results: 0, byKind: {}, companyDomains: new Set(), withCommodityAndBuy: new Set(), peopleQueries: 0, profiles: 0, profilesWithRole: 0, notRun: 0 };
  for (const q of p.discovery) {
    try {
      const r = await search({ q, country: p.country, searchLang: p.lang, count: 20 });
      row.queries++;
      raw.push({ pair: row.pair, kind: "discovery", q, state: r.state, results: r.results });
      if (r.state === "empty") row.empty++;
      for (const x of r.results) {
        const k = classifyResult(x); row.results++; row.byKind[k] = (row.byKind[k] ?? 0) + 1;
        if (k === "company_site") { row.companyDomains.add(x.host); if (COMMODITY_WORD[p.commodity].test(`${x.title} ${x.description}`) && BUY_WORD.test(`${x.title} ${x.description}`)) row.withCommodityAndBuy.add(x.host); }
      }
    } catch (e) { if (e.cap) { row.notRun++; continue; } row.queries++; row.failed++; raw.push({ pair: row.pair, kind: "discovery", q, state: "failed", error: e.message }); }
  }
  // Pessoas: nos sites corporativos com sinal de commodity + compra/atividade (até 3), pelo nome da empresa no título do
  // site (antes do separador). A amostra de 22/10 mostrou que o nome do domínio traz perfis de outras empresas.
  for (const host of [...row.withCommodityAndBuy].slice(0, 3)) {
    const hit = raw.find((x) => x.pair === row.pair && x.kind === "discovery" && x.results?.some((y) => y.host === host))?.results.find((y) => y.host === host);
    const name = (hit?.title.split(/\s[|–—-]\s|:|•/)[0] ?? host.split(".")[0]).trim().slice(0, 60);
    const q = `site:linkedin.com/in "${name}" (${ROLE_QUERY[p.lang]})`;
    try {
      const r = await search({ q, country: p.country, count: 10 });
      row.peopleQueries++;
      raw.push({ pair: row.pair, kind: "people", host, q, state: r.state, results: r.results });
      for (const x of r.results.filter((y) => profileCitesCompany(y, name))) { row.profiles++; if (ROLE_WORD.test(x.title)) row.profilesWithRole++; }
    } catch (e) { if (e.cap) { row.notRun++; continue; } row.peopleQueries++; row.failed++; raw.push({ pair: row.pair, kind: "people", host, q, state: "failed", error: e.message }); }
  }
  report.push({ ...row, companyDomains: row.companyDomains.size, withCommodityAndBuy: row.withCommodityAndBuy.size });
}
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
writeFileSync(join(DIR, `resultados-${stamp}.json`), JSON.stringify({ at: new Date().toISOString(), raw }, null, 1));
console.log(`Consultas nesta execução: ${used} (mês: ${monthUsed()}/${MONTHLY_CAP}). Resultados brutos: ${join(DIR, `resultados-${stamp}.json`)}`);
console.log("par | consultas | falhas | vazias | resultados | por tipo | domínios corporativos | com commodity+compra | pesquisas de pessoas | perfis que citam a empresa no título | desses, com cargo de compras | não executadas (limite)");
for (const r of report) console.log([r.pair, r.queries, r.failed, r.empty, r.results, JSON.stringify(r.byKind), r.companyDomains, r.withCommodityAndBuy, r.peopleQueries, r.profiles, r.profilesWithRole, r.notRun].join(" | "));
