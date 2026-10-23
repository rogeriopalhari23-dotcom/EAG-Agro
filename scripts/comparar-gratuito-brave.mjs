// Comparação reproduzível: motor gratuito do Compass × resultados de busca web JÁ obtidos (nenhuma chamada à Brave).
//
//   node scripts/comparar-gratuito-brave.mjs --pares <pares.json> --web <resultados.json> [--web <outro.json>]
//        [--revisao <revisao.json>] --saida <pasta privada> [--sem-sites]
//
// Entradas privadas por arquivo externo (nada disso entra no Git):
//  --pares   lista de pares; formato em scripts/comparacao/pares.exemplo.json (sem empresas);
//  --web     resultados brutos guardados localmente (formato do antigo roteiro da amostra: { raw: [...] } ou [...]);
//  --revisao revisão manual por site: { "<par>|<site ou chave>": { level, role, use, buy, imp, br, mesmaQue } }.
// Saída: <saida>/detalhe.json (com sites; privado) e <saida>/tabela.md + tabela.json (só números; podem ir ao relatório).
// Fontes gratuitas consultadas de verdade (rede); sites abertos com página inicial + até 3 páginas internas.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { osmCandidates, overpassQuery, parseOverpass, clLenaaCandidates, frCandidates, noCandidates } from "../src/adapters/discovery.js";
import { kvSearch, isGermanPlace } from "../src/adapters/kaffeeverband.js";
import { DISCOVERY_MAP } from "../src/discovery-map.js";
import { signals, levelOf, webEntities, consolidate, aggregate, markdown } from "./lib/comparacao.mjs";

const argv = process.argv.slice(2);
const many = (k) => argv.flatMap((a, i) => (a === k ? [argv[i + 1]] : []));
const one = (k) => many(k)[0];
if (!one("--pares") || !one("--saida")) {
  console.error("Uso: --pares <arquivo> --web <arquivo> [--revisao <arquivo>] --saida <pasta> [--sem-sites]");
  process.exit(2);
}
const PAIRS = JSON.parse(readFileSync(one("--pares"), "utf8"));
const WEB = many("--web").flatMap((f) => { const j = JSON.parse(readFileSync(f, "utf8")); return Array.isArray(j) ? j : j.raw ?? []; });
const REVIEW = one("--revisao") ? JSON.parse(readFileSync(one("--revisao"), "utf8")) : {};
const OUT = one("--saida");
mkdirSync(OUT, { recursive: true });
const SITES = !argv.includes("--sem-sites");
const SIPEAGRO_CSV = "https://dados.agricultura.gov.br/dataset/52a01565-72d6-410e-b21b-64035831a7be/resource/378b184b-67bd-48fa-9901-17bb7a0700fb/download/sipeagroalimentacaoanimal.csv";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hostOf = (u) => { try { return new URL(/^https?:/.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, "").toLowerCase(); } catch { return null; } };

// ---------- fontes gratuitas ----------
async function freeSource(pair, key) {
  const map = DISCOVERY_MAP[pair.hs4];
  if (key === "osm") {
    if (!pair.subdivisao) return osmCandidates({ iso2: pair.iso2, filters: map.processors.osm });
    const q = overpassQuery(pair.iso2, map.processors.osm).replace(`area["ISO3166-1"="${pair.iso2}"]`, `area["ISO3166-2"="${pair.subdivisao}"]`);
    const r = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "eag-compass-comparacao (uso pessoal, baixo volume)" }, body: `data=${encodeURIComponent(q)}` });
    if (r.status !== 200) throw new Error(`OpenStreetMap HTTP ${r.status}`);
    return { calls: 1, ...parseOverpass(await r.json()) };
  }
  if (key === "de_coffee_assoc") {
    const m = new Map();
    for (const t of ["Rohkaffee", "Rösterei"]) { for (const e of await kvSearch(t)) m.set(e.externalId, e); await sleep(1500); }
    return { calls: 2, candidates: [...m.values()].filter((e) => isGermanPlace(e.place)).map((e) => ({ ...e, source: "de_coffee_assoc" })) };
  }
  if (key === "cl_sag_lenaa") return clLenaaCandidates({ activity: map.processors.feedRegistry });
  if (key === "fr_registry") return frCandidates({ nace: map.processors.nace });
  if (key === "no_registry") return noCandidates({ nace: map.processors.nace });
  if (key === "sipeagro") {
    const r = await fetch(pair.sipeagro?.url ?? SIPEAGRO_CSV, { headers: { "user-agent": "eag-compass-comparacao (uso pessoal, baixo volume)" } });
    if (r.status !== 200) throw new Error(`SIPEAGRO HTTP ${r.status}`);
    const rows = (await r.text()).split(/\r?\n/).filter(Boolean).map((l) => l.split(";"));
    const rule = pair.sipeagro ?? {};
    const classes = new RegExp((rule.classes ?? []).join("|") || ".", "i");
    const firms = new Map();
    for (const x of rows.slice(1)) {
      if (x[0] !== rule.uf || !/ativo/i.test(x[3]) || !(rule.atividade ?? ["FABRICANTE"]).includes(x[7]) || !classes.test(x[8])) continue;
      const k = `${x[5].replace(/\s+/g, " ").trim()}|${x[4]}`;
      (firms.get(k) ?? firms.set(k, { externalId: k, name: x[5], regs: new Set(), cls: new Set() }).get(k)).regs.add(x[2]);
      firms.get(k).cls.add(x[8]);
    }
    return { calls: 1, candidates: [...firms.values()].map((f) => ({ ...f, regs: [...f.regs], cls: [...f.cls], source: "sipeagro", registryOnly: true })) };
  }
  throw new Error(`Fonte desconhecida: ${key}`);
}

// ---------- sites ----------
const text = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
async function get(u) {
  try {
    const r = await fetch(u, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0 (EAG-Compass; conferência pontual de site)", Accept: "text/html" }, signal: AbortSignal.timeout(20000) });
    return { status: r.status, url: r.url, html: r.ok ? (await r.text()).slice(0, 600000) : "" };
  } catch (e) { return { status: 0, html: "", error: String(e.cause?.code ?? e.name) }; }
}
const SUB = /href="([^"#]*(impressum|imprint|about|ueber-uns|uber-uns|über-uns|chi-siamo|azienda|empresa|nosotros|quienes-somos|quem-somos|institucional|sobre|contatti|contacto|contato|kontakt|unternehmen)[^"#]*)"/gi;
async function siteText(host) {
  let home = await get(`https://${host}/`);
  if (!home.html) { await sleep(3000); home = await get(`https://${host}/`); } // uma segunda tentativa
  const pages = [home];
  for (const m of home.html.matchAll(SUB)) {
    let u; try { u = new URL(m[1], home.url || `https://${host}/`).toString(); } catch { continue; }
    if (hostOf(u) !== host || pages.length > 3) continue;
    pages.push(await get(u));
  }
  return { status: home.status, error: home.error, text: pages.map((p) => text(p.html)).join(" \n ").slice(0, 120000) };
}

// ---------- execução ----------
const detail = [], tables = [];
for (const pair of PAIRS) {
  const t0 = Date.now();
  const ents = [];
  const meta = { freeCalls: 0, freeMs: 0, freeFailures: [], webQueries: 0, webCost: 0 };
  for (const key of pair.fontes) {
    const s = Date.now();
    try {
      const r = await freeSource(pair, key);
      meta.freeCalls += r.calls ?? 1;
      for (const c of r.candidates) {
        const h = c.website ? hostOf(c.website) : null;
        ents.push({ key: h ?? `${key}:${c.externalId}`, host: h, methods: new Set([key]), ids: new Set(), names: [c.name], registry: c.registryOnly ? c : null });
      }
    } catch (e) {
      meta.freeFailures.push(`${key}: ${e.message}`); // falha não é ausência de empresas
    }
    meta.freeMs += Date.now() - s;
    await sleep(5000);
  }
  const web = WEB.filter((r) => r.kind === "discovery" && r.state === "results" && r.q === pair.web?.consulta);
  meta.webQueries = web.length;
  meta.webCost = web.length * 0.005;
  const { entities, noise } = webEntities(web.flatMap((r) => r.results));
  for (const e of entities) ents.push({ key: e.host, host: e.host, methods: new Set(["brave"]), ids: new Set(), names: e.names });
  for (const e of ents) {
    const rev = REVIEW[`${pair.id}|${e.key}`] ?? {};
    if (e.registry) Object.assign(e, { level: e.registry.cls.some((c) => /RA..O|CONCENTRADO|ALIMENTO/i.test(c)) ? "compatible" : "inconclusive", role: /COOP/i.test(e.registry.name) ? "cooperativa" : "final" });
    else if (e.host && SITES) {
      const site = await siteText(e.host);
      const sig = signals({ iso2: pair.iso2, commodity: pair.commodity, host: e.host, text: site.text, names: e.names });
      if (sig.officialId) e.ids.add(sig.officialId);
      Object.assign(e, levelOf(sig), { use: sig.use ? 1 : 0, buy: 0, imp: 0, sig: { ...sig, status: site.status, error: site.error } });
    } else Object.assign(e, { level: "inconclusive", why: e.host ? "sites não abertos (--sem-sites)" : "sem site na fonte" });
    // Compra, importação e Brasil só contam com trecho revisado (o vocabulário de loja virtual dá falso positivo).
    Object.assign(e, rev);
    if (rev.mesmaQue) e.key = rev.mesmaQue;
  }
  const U = consolidate(ents);
  const t = aggregate(U);
  tables.push({ id: pair.id, t, meta: { ...meta, ms: Date.now() - t0, webNoise: noise } });
  detail.push({ id: pair.id, entities: U.map((e) => ({ ...e, methods: [...e.methods], ids: [...e.ids] })) });
  console.log(`${pair.id}: gratuito ${t.unicasGratuito}, web ${t.unicasWeb}, nos dois ${t.nosDois}${meta.freeFailures.length ? ` · falhas: ${meta.freeFailures.join("; ")}` : ""}`);
}
writeFileSync(join(OUT, "detalhe.json"), JSON.stringify({ at: new Date().toISOString(), detail }, null, 1));
writeFileSync(join(OUT, "tabela.json"), JSON.stringify({ at: new Date().toISOString(), tables }, null, 1));
writeFileSync(join(OUT, "tabela.md"), `${markdown(tables)}\n`);
console.log(`Tabela agregada: ${join(OUT, "tabela.md")} (detalhe privado em detalhe.json)`);
