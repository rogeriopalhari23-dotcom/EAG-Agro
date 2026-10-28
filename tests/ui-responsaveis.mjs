// QA opcional (fora do npm run check): responsáveis por compras no Radar Internacional — situação no cartão, leitura
// por dimensão (vínculo, cargo e função, commodity, contato), pendências, fontes nos detalhes e pesquisa assistida à parte.
// Navegador headless + Worker com banco em memória; empresas fictícias (.invalid); sem rede externa.
//   EAG_PLAYWRIGHT_PATH=<playwright> [EAG_CHROMIUM_EXECUTABLE=<navegador>] node tests/ui-responsaveis.mjs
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
c.DB.raw.prepare("INSERT INTO discovery_candidates(id,search_id,run_id,source,external_id,role,name,website,record_url,activity_code,roles_json) VALUES ('c0',?,?,'osm','x0','processor','Kaffee Nord GmbH (fictícia)','https://nord.example/','https://registro.invalid','craft=coffee_roaster','{\"signals\":[],\"read\":{\"site\":\"2026-10-27\"}}')").run(s.id, src);
assert.equal((await c.api(`/api/foreign-searches/${s.id}/discovery/accept`, "POST", { ids: ["c0"] })).data.accepted, 1);
const TEAM = '<html lang="de"><body><div><strong>Klara Nord</strong><br>Leitung Einkauf Rohkaffee<br><a href="mailto:k.nord@nord.example">E-Mail</a></div><div><strong>Tom Ost</strong><br>Geschäftsführer</div><div><strong>Peter Klein</strong><br>IT-Einkauf</div><div><strong>Rita Rand</strong><br>Coffee-Trader<br>Mit viel Erfahrung handelt Rita Kaffee aus der ganzen Welt und versorgt Röstereien.</div></body></html>';
globalThis.fetch = async (u) => { const x = new URL(u); if (x.hostname === "nord.example" && x.pathname === "/") return new Response('<html lang="de"><body><a href="/team">Team</a></body></html>', { status: 200, headers: { "content-type": "text/html" } }); if (x.hostname === "nord.example" && x.pathname === "/team") return new Response(TEAM, { status: 200, headers: { "content-type": "text/html" } }); return new Response("x", { status: 404, headers: { "content-type": "text/plain" } }); };
const pr = (await c.api(`/api/foreign-searches/${s.id}/people/research`, "POST", {})).data;

assert.ok(pr.added >= 3, JSON.stringify(pr));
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
    const card = page.locator(".row[data-roles]").filter({ has: page.getByRole("button", { name: "Abrir empresa" }) }).first();
    await card.waitFor();
    assert.match(await card.innerText(), /responsável por compras desta commodity \(sustentado pela fonte\)/);
    // Abrir os detalhes carrega a leitura de pessoas só agora (sem carregar na abertura da lista).
    await card.evaluate((n) => n.querySelectorAll("details").forEach((x) => (x.open = true)));
    await card.getByText(/Executado pelo Compass/).waitFor();
    await card.evaluate((n) => n.querySelectorAll("details").forEach((x) => (x.open = true)));
    const t = (await card.innerText()).replace(/\s+/g, " ");
    assert.match(t, /Klara Nord — gerente de compras \(cargo normalizado pelo Compass\)/);
    assert.match(t, /Relação com esta commodity: compras desta commodity declaradas na fonte \(resumo traduzido do alemão\)/);
    assert.match(t, /Contato profissional: e-mail publicado na entrada da pessoa no site \(associação explícita na fonte; não validado para envio\)/);
    // Trader: atuação comercial pertinente ao café, com a responsabilidade por compras não confirmada (revisão de 2026-10-27).
    assert.match(t, /Rita Rand — trader \(atuação comercial com a commodity; compra não confirmada\)/);
    assert.match(t, /atuação comercial com esta commodity \(responsabilidade por compras não confirmada\)/);
    assert.match(t, /Tom Ost — direção ou propriedade/);
    assert.match(t, /possível correspondência \(sem função de compras comprovada\)/);
    // Compras de outra categoria (informática) ficam na última faixa: com 3 vagas sem compras sustentadas além da primeira,
    // não ocupam lugar de quem é pertinente (coberto também em tests/responsaveis-compras.test.mjs).
    assert.doesNotMatch(t, /Peter Klein/);
    assert.match(t, /autoridade comercial não confirmada/);
    assert.match(t, /Pesquisa assistida: Fora do fluxo automático.*Indisponível no Compass: integração com o LinkedIn/);
    assert.doesNotMatch(t, /\b(Leitung|Einkauf|Geschäftsführer|Impressum|vertreten)\b/, "sem termos em alemão na interface");
    assert.ok((await card.getByRole("link", { name: "fonte" }).count()) >= 3, "fontes nos detalhes");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `sem rolagem horizontal em ${width} px`);
    await card.screenshot({ path: `review-output/responsaveis-${width}.png` });
    await page.close();
    return t;
  };
  const desktop = await check(1440, 1000);
  await check(390, 844);
  assert.deepEqual(errors, []);
  console.log(`UI responsáveis: ${desktop.slice(0, 100)}… — situação no cartão, dimensões com estado, pendências, fontes, pesquisa assistida à parte, 1440/390 px, sem rolagem horizontal nem erros JavaScript — OK.`);
} finally { await browser?.close(); await new Promise((r) => server.close(r)); c.close(); globalThis.fetch = originalFetch; }
