// QA opcional (fora do npm run check): na busca de empresas do Radar Internacional, a linha do segmento da busca web
// complementar conta empresas pela identidade (cadastro/registro antes do site) e mostra o aviso de identidade ambígua.
// Navegador headless + Worker com banco em memória; empresas fictícias (.invalid), fontes simuladas; sem rede externa.
//   EAG_PLAYWRIGHT_PATH=<playwright> [EAG_CHROMIUM_EXECUTABLE=<navegador>] node tests/ui-radar-identidade.mjs
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { setup } from "./helpers/db.mjs";
import { sources, keepCountries, tradeParams, driver } from "./helpers/trade.mjs";
import worker from "../src/worker.js";
const { chromium } = createRequire(import.meta.url)(process.env.EAG_PLAYWRIGHT_PATH || "playwright");
const c = setup();
Object.assign(c.env, { WEB_SEARCH_EXECUTOR: "1", BRAVE_SEARCH_API_KEY: "chave-ficticia-sem-rede" });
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
c.DB.raw.prepare("INSERT INTO foreign_search_sources(id,search_id,source_label,source_kind,result_count,api_calls,cost_usd,recorded_by) VALUES (?,?,'OpenStreetMap (Overpass)','adapter',0,1,0,'system-admin')").run(src, s.id);
c.DB.raw.prepare("INSERT INTO foreign_search_sources(id,search_id,source_label,source_kind,result_count,api_calls,cost_usd,recorded_by) VALUES (?,?,'Deutscher Kaffeeverband — Kaffeekontakte','adapter',0,1,0,'system-admin')").run(crypto.randomUUID(), s.id); // as duas fontes gratuitas já rodaram
let n = 0;
const add = ({ name, website, registry = null, source = "osm" }) => c.DB.raw.prepare("INSERT INTO discovery_candidates(id,search_id,run_id,source,external_id,role,name,website,record_url,activity_code,registry_id,registry_type,validated_at) VALUES (?,?,?,?,?,'processor',?,?,'https://registro.invalid','craft=coffee_roaster',?,?,?)")
  .run(`c${++n}`, s.id, src, source, `x${n}`, name, website, registry, registry ? "VAT" : null, "2026-10-20T00:00:00.000Z");
// Site do grupo: duas empresas com registros distintos; a primeira também veio de outra fonte; cinco linhas só com o site.
add({ name: "Rösterei Nord (fictícia)", website: "https://grupo-ficticio.invalid/", registry: "DE100000001" });
add({ name: "Rösterei Süd (fictícia)", website: "https://grupo-ficticio.invalid/", registry: "DE100000002" });
add({ name: "Rösterei Nord (fictícia)", website: "https://www.grupo-ficticio.invalid/", registry: "DE100000001", source: "de_coffee_assoc" });
for (let i = 1; i <= 5; i++) add({ name: `Filiale ${i} (fictícia)`, website: "https://grupo-ficticio.invalid/" });
const api = (await c.api(`/api/foreign-searches/${s.id}/web-search`)).data.segments.find((g) => g.key === "roaster");
assert.deepEqual([api.pertinent, api.ambiguous], [2, 5], "premissa da API");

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
    await page.locator("summary", { hasText: "Busca web complementar (Brave)" }).first().waitFor({ state: "attached" });
    // Abre só o bloco da busca web e as seções que o contêm (o caminho do usuário), sem abrir outros menus.
    await page.evaluate(() => {
      const sum = [...document.querySelectorAll("summary")].find((x) => x.textContent.includes("Busca web complementar (Brave)"));
      for (let e = sum.parentElement; e; e = e.parentElement) if (e.tagName === "DETAILS") e.open = true;
    });
    const block = page.locator("details", { has: page.locator(":scope > summary", { hasText: "Busca web complementar (Brave)" }) }).last();
    const row = block.locator(".toolbar", { hasText: api.label }).first();
    await row.waitFor();
    const text = (await row.innerText()).replace(/\s+/g, " ");
    // Contagem renderizada: 2 empresas (as duas do grupo; a repetida por outra fonte conta uma vez), não 8 linhas.
    assert.match(text, /lacuna — só 2 candidata\(s\) pertinente\(s\) com site neste segmento \(mínimo 5\)/, `ambiguidade não faz o segmento parecer coberto; contagem por identidade na linha: ${text}`);
    assert.doesNotMatch(text, /coberto pelas fontes gratuitas/);
    assert.doesNotMatch(text, /\b(3|7|8) candidata\(s\) pertinente\(s\)/);
    assert.match(text, /5 candidata\(s\) com site compartilhado e sem registro oficial: identidade ambígua, ainda não contam como empresas distintas\. Próximo passo: conferir o registro oficial de cada uma — podem ser compradoras diferentes/);
    assert.doesNotMatch(text, /sem compradores|nenhum comprador|não há compradores/i, "o aviso não sugere ausência de compradores");
    assert.equal(await row.getByRole("button", { name: /Buscar na web/ }).count(), 1, "segue como lacuna, com a busca complementar disponível");
    // Legibilidade: aviso visível, fonte legível, dentro da largura, sem rolagem horizontal.
    const note = row.locator("small").first();
    assert.ok(await note.isVisible());
    const m = await note.evaluate((e) => { const r = e.getBoundingClientRect(); return { fs: parseFloat(getComputedStyle(e).fontSize), right: r.right, vw: innerWidth }; });
    assert.ok(m.fs >= 12, `fonte do aviso ${m.fs}px`);
    assert.ok(m.right <= m.vw + 0.5, "aviso cabe na largura");
    const btn = await row.getByRole("button", { name: /Buscar na web/ }).boundingBox();
    assert.ok(btn.height >= 32 && btn.x + btn.width <= width + 0.5, "botão inteiro na tela");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `sem rolagem horizontal em ${width} px`);
    await row.scrollIntoViewIfNeeded();
    await row.screenshot({ path: `review-output/radar-identidade-${width}.png` });
    await page.close();
    return text;
  };
  const desktop = await check(1440, 1000);
  await check(390, 844);
  assert.deepEqual(errors, []);
  console.log(`UI Radar identidade: ${desktop.slice(0, 140)}… — 2 empresas por identidade, aviso de ambiguidade com próximo passo, lacuna mantida, 1440/390 px, sem rolagem horizontal nem erros JavaScript — OK.`);
} finally { await browser?.close(); await new Promise((r) => server.close(r)); c.close(); globalThis.fetch = originalFetch; }
