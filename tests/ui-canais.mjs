// QA opcional (fora do npm run check): canais publicados no Radar Internacional e no painel da empresa — canal de
// compras, canal geral, nenhum canal localizado e consulta incompleta (nunca "sem contato"), fonte nos detalhes.
// Navegador headless + Worker com banco em memória; empresas fictícias (.invalid); sem rede externa.
//   EAG_PLAYWRIGHT_PATH=<playwright> [EAG_CHROMIUM_EXECUTABLE=<navegador>] node tests/ui-canais.mjs
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { setup } from "./helpers/db.mjs";
import { simulatedSiteTransport } from "./helpers/site-transport.mjs";
import { sources, keepCountries, tradeParams, driver } from "./helpers/trade.mjs";
import worker from "../src/worker.js";
const { chromium } = createRequire(import.meta.url)(process.env.EAG_PLAYWRIGHT_PATH || "playwright");
const c = setup();
// Leitores de site pela rota: transporte simulado, só para os sites fictícios deste roteiro.
c.env.WEB_SITE_FETCH = simulatedSiteTransport();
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
const NAMES = ["Compra Uno (fictícia)", "Falha Dos (fictícia)", "Nada Tres (fictícia)"];
NAMES.forEach((name, i) => c.DB.raw.prepare("INSERT INTO discovery_candidates(id,search_id,run_id,source,external_id,role,name,website,record_url,activity_code,roles_json) VALUES (?,?,?,'osm',?,'processor',?,?,'https://registro.invalid','craft=coffee_roaster',?)")
  .run(`c${i}`, s.id, src, `x${i}`, name, `https://site-${i}.example/`, JSON.stringify({ signals: [{ role: "consumer_processor", state: "indication", commodity: "coffee", source: "mapa (fictício)", sourceKey: "activity" }], read: { site: "2026-10-27" } })));
assert.equal((await c.api(`/api/foreign-searches/${s.id}/discovery/accept`, "POST", { ids: ["c0", "c1", "c2"] })).data.accepted, 3);
// Sites fictícios lidos pela regra (fetch falso só nesta etapa).
const SITES = { "site-0.example": '<html lang="it"><body><p>Ufficio acquisti: acquisti@site-0.example</p><p>Contatti: info@site-0.example</p><p>Privacy: privacy@site-0.example</p></body></html>', "site-2.example": '<html lang="es"><body><p>Somos una empresa con larga tradición en la región y fuera de ella, sin datos publicados.</p></body></html>' };
globalThis.fetch = async (u) => { const h = new URL(u).hostname; if (h === "site-1.example") throw new Error("rede"); const b = SITES[h]; return b && new URL(u).pathname === "/" ? new Response(b, { status: 200, headers: { "content-type": "text/html" } }) : new Response("x", { status: 404, headers: { "content-type": "text/plain" } }); };
const batch = (await c.api("/api/channels/research-batch", "POST", { searchId: s.id })).data;
assert.deepEqual(batch.byStatus, { ok: 1, unavailable: 1, none_found: 1 });
globalThis.fetch = async (u, init) => {
  if (String(u).startsWith("http://127.0.0.1:")) return originalFetch(u, init);
  throw new Error(`Rede externa recusada no teste: ${u}`);
};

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
    const results = page.locator(".row[data-roles]").filter({ has: page.getByRole("button", { name: "Abrir empresa" }) });
    await results.first().waitFor();
    await page.evaluate(() => document.querySelectorAll("details").forEach((x) => (x.open = true)));
    const card = async (name) => (await results.filter({ hasText: name }).first().innerText()).replace(/\s+/g, " ");
    const uno = await card("Compra Uno"), dos = await card("Falha Dos"), tres = await card("Nada Tres");
    assert.match(uno, /canal de compras publicado/);
    assert.match(uno, /e-mail: acquisti@site-0\.example — setor de compras; publicado no site \(não validado para envio\)/);
    assert.match(uno, /resumo traduzido do italiano/);
    assert.match(uno, /Canais não comerciais \(1\)/);
    assert.match(uno, /e-mail: info@site-0\.example — canal geral/);
    assert.match(dos, /consulta incompleta ou indisponível/);
    assert.match(dos, /Pendência: leitura incompleta: site indisponível/);
    assert.doesNotMatch(dos, /sem contato/i, "falha de leitura não vira 'sem contato'");
    assert.match(tres, /nenhum canal localizado/);
    for (const t of [uno, dos, tres]) assert.doesNotMatch(t, /\b(Impressum|Einkauf|Kontakt|kontakt@|Datenschutz)\b/, "sem termos em alemão na interface");
    // Painel da empresa (comum aos dois mercados): mesmo bloco.
    await results.filter({ hasText: "Compra Uno" }).first().getByRole("button", { name: "Abrir empresa" }).click();
    const drawer = page.locator("dialog.drawer");
    await drawer.locator("summary", { hasText: "Canais publicados da empresa" }).first().click();
    await drawer.getByText(/canal de compras publicado/).first().waitFor();
    assert.equal(await drawer.getByRole("link", { name: "fonte" }).count() >= 2, true, "fonte acessível nos detalhes");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `sem rolagem horizontal em ${width} px`);
    await drawer.screenshot({ path: `review-output/canais-${width}.png` });
    await page.close();
    return uno;
  };
  const desktop = await check(1440, 1000);
  await check(390, 844);
  assert.deepEqual(errors, []);
  console.log(`UI canais: ${desktop.slice(0, 120)}… — compras, geral, nenhum, incompleta (sem "sem contato"), fonte nos detalhes, painel da empresa, 1440/390 px, sem rolagem horizontal nem erros JavaScript — OK.`);
} finally { await browser?.close(); await new Promise((r) => server.close(r)); c.close(); globalThis.fetch = originalFetch; }
