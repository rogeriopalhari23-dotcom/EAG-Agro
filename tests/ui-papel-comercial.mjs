// QA opcional (fora do npm run check): papel comercial no Radar Internacional — etiquetas com o estado da evidência,
// fundamento recolhido e filtro por papel (inclusive "mais de um papel") na descoberta e nos resultados da busca.
// Navegador headless + Worker com banco em memória; empresas fictícias (.invalid); sem rede externa.
//   EAG_PLAYWRIGHT_PATH=<playwright> [EAG_CHROMIUM_EXECUTABLE=<navegador>] node tests/ui-papel-comercial.mjs
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { setup } from "./helpers/db.mjs";
import { sources, keepCountries, tradeParams, driver } from "./helpers/trade.mjs";
import worker from "../src/worker.js";
const { chromium } = createRequire(import.meta.url)(process.env.EAG_PLAYWRIGHT_PATH || "playwright");
const c = setup();
c.env.ASSETS = { async fetch(req) {
  const path = new URL(req.url).pathname;
  const file = { "/": "index.html", "/app.js": "app.js", "/app.css": "app.css", "/favicon.svg": "favicon.svg" }[path];
  if (!file) return new Response(null, { status: 404 });
  return new Response(await readFile(new URL(`../public/${file}`, import.meta.url)), { headers: { "content-type": file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : file.endsWith(".svg") ? "image/svg+xml" : "text/html" } });
} };
keepCountries(c.DB, ["DEU", "CHN"]);
await tradeParams(c.api, { period_default_months: 12 });
const d = driver(c.env, sources(), { at: "2026-10-10T12:00:00.000Z" });
await d.start();
await d.drain();
const originalFetch = globalThis.fetch;
globalThis.fetch = async (u, init) => {
  if (String(u).startsWith("http://127.0.0.1:")) return originalFetch(u, init);
  throw new Error(`Rede externa recusada no teste: ${u}`);
};
const analysis = (await c.api("/api/country-analyses", "POST", { iso3: "DEU" })).data;
const sel = await c.api(`/api/country-analyses/${analysis.id}/selections`, "POST", { items: [{ productId: "product-05", label: "Café", hs6: ["090111"] }] });
const s = (await c.api(`/api/campaigns/${sel.data.campaigns[0].id}/foreign-search`, "POST", { confirm: true })).data;
const src = crypto.randomUUID();
c.DB.raw.prepare("INSERT INTO foreign_search_sources(id,search_id,source_label,source_kind,result_count,api_calls,cost_usd,recorded_by) VALUES (?,?,'Deutscher Kaffeeverband — Kaffeekontakte','public_directory',0,1,0,'system-admin')").run(src, s.id);
const sg = (role, quote, extra = {}) => ({ role, state: "declared", commodity: "coffee", source: "Site da própria empresa (fictício)", url: "https://empresa.invalid/", date: "2026-10-27", quote, sourceKey: "site", ...extra });
const ROWS = [
  ["Rösterei Eins (fictícia)", [sg("consumer_processor", "Wir rösten unseren Kaffee selbst.")]],
  ["Import Zwei (fictícia)", [sg("importer", "Wir importieren Rohkaffee.")]],
  ["Doppel Drei (fictícia)", [sg("consumer_processor", "Wir rösten selbst."), sg("importer", "Den Rohkaffee importieren wir direkt.")]],
  ["Unbekannt Vier (fictícia)", []],
  ["Konflikt Fünf (fictícia)", [sg("importer", "Wir sind Importeur von Rohkaffee.", { source: "Diretório (fictício)", url: "https://kv.invalid/5", sourceKey: "directory" }), { role: "importer", state: "declared", negates: true, commodity: "coffee", source: "Site da própria empresa (fictício)", url: "https://k5.invalid/", quote: "Wir importieren keine Rohkaffees.", sourceKey: "site" }]],
];
ROWS.forEach(([name, signals], i) => c.DB.raw.prepare("INSERT INTO discovery_candidates(id,search_id,run_id,source,external_id,role,name,website,record_url,activity_label,validated_at,roles_json) VALUES (?,?,?,'de_coffee_assoc',?,?,?,?,?,'membro do Deutscher Kaffeeverband','2026-10-27T00:00:00.000Z',?)")
  .run(`c${i}`, s.id, src, `x${i}`, i === 1 ? "trader" : "processor", name, `https://empresa-${i}.invalid/`, `https://kv.invalid/${i}`, JSON.stringify({ signals, read: { site: "2026-10-27" } })));
// Duas aceitas, para o resumo da empresa nos resultados da busca.
assert.equal((await c.api(`/api/foreign-searches/${s.id}/discovery/accept`, "POST", { ids: ["c1", "c2"] })).data.accepted, 2);

const server = createServer(async (req, res) => {
  try {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const r = await worker.fetch(new Request(`http://127.0.0.1:${server.address().port}${req.url}`, { method: req.method, headers: req.headers, body: body.length ? body : undefined }), c.env);
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) { res.writeHead(500); res.end(e.message); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
let browser;
try {
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"], ...(process.env.EAG_CHROMIUM_EXECUTABLE ? { executablePath: process.env.EAG_CHROMIUM_EXECUTABLE } : {}) });
  const errors = [];
  const check = async (width, height) => {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on("pageerror", (e) => errors.push(`${width}px: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`${width}px: ${m.text()}`); });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.getByRole("heading", { name: "Visão geral", exact: true }).waitFor();
    if (await page.getByRole("button", { name: "Menu" }).isVisible()) await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("navigation").getByRole("button", { name: "Radar Internacional", exact: true }).click();
    await page.getByRole("heading", { name: "Radar Internacional", exact: true }).waitFor();
    await page.evaluate(() => document.querySelectorAll("details").forEach((x) => (x.open = true)));
    await page.locator(".row", { hasText: "Alemanha" }).filter({ has: page.getByRole("button", { name: "Abrir" }) }).first().getByRole("button", { name: "Abrir" }).click();
    await page.getByText(/Papel comercial: 2 consumidor\/processador · 2 importador/).first().waitFor({ state: "attached" });
    await page.evaluate(() => document.querySelectorAll("details").forEach((x) => (x.open = true)));
    // Descoberta: etiquetas por papel com o estado da evidência.
    const disc = page.locator("details", { has: page.locator(":scope > summary", { hasText: /Descobrir/ }) }).first();
    const doppel = disc.locator(".row[data-roles]", { hasText: "Doppel Drei" }).first();
    const t = (await doppel.innerText()).replace(/\s+/g, " ");
    assert.match(t, /consumidor\/processador · atividade declarada/);
    assert.match(t, /importador · atividade declarada/);
    assert.match(t, /Fundamento do papel comercial/);
    assert.match(t, /não prova compra atual, importação do Brasil nem poder de decisão/);
    assert.match(await disc.locator(".row[data-roles]", { hasText: "Unbekannt Vier" }).first().innerText(), /papel desconhecido/);
    assert.match((await disc.locator(".row[data-roles]", { hasText: "Konflikt Fünf" }).first().innerText()).replace(/\s+/g, " "), /importador · conflito entre fontes.*A revisar/);
    const visible = (scope) => scope.locator(".row[data-roles]").evaluateAll((rs) => rs.filter((r) => !r.hidden).map((r) => r.querySelector("strong")?.textContent ?? ""));
    const panelSel = disc.getByLabel("Papel comercial");
    for (const [value, expected] of [["multiple", ["Doppel Drei"]], ["importer", ["Doppel Drei", "Import Zwei"]], ["unknown", ["Konflikt Fünf", "Unbekannt Vier"]], ["review", ["Konflikt Fünf"]], ["consumer_processor", ["Doppel Drei", "Rösterei Eins"]]]) {
      await panelSel.selectOption(value);
      const names = (await visible(disc)).map((n) => n.replace(/ \(fictícia\).*$/, ""));
      assert.deepEqual(names.sort(), expected, `filtro ${value}: ${names}`);
    }
    await panelSel.selectOption("all");
    // Resultado da busca (resumo da empresa): a empresa de dois papéis aparece uma vez, com os dois papéis.
    const results = page.locator(".row[data-roles]").filter({ has: page.getByRole("button", { name: "Abrir empresa" }) });
    const resultSel = page.getByLabel("Papel comercial").first();
    await resultSel.selectOption("multiple");
    assert.deepEqual(await results.evaluateAll((rs) => rs.filter((r) => !r.hidden).map((r) => r.querySelector("strong").textContent)), ["Doppel Drei (fictícia)"]);
    await resultSel.selectOption("importer");
    assert.equal(await results.evaluateAll((rs) => rs.filter((r) => !r.hidden).length), 2, "importador puro e o de dois papéis");
    await resultSel.selectOption("all");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `sem rolagem horizontal em ${width} px`);
    await doppel.scrollIntoViewIfNeeded();
    await doppel.screenshot({ path: `review-output/papel-comercial-${width}.png` });
    await page.close();
    return t;
  };
  const desktop = await check(1440, 1000);
  await check(390, 844);
  assert.deepEqual(errors, []);
  console.log(`UI papel comercial: ${desktop.slice(0, 120)}… — etiquetas com estado, fundamento recolhido, filtros (mais de um papel, importador, desconhecido, revisão, consumidor) na descoberta e nos resultados, 1440/390 px, sem rolagem horizontal nem erros JavaScript — OK.`);
} finally { await browser?.close(); await new Promise((r) => server.close(r)); c.close(); globalThis.fetch = originalFetch; }
