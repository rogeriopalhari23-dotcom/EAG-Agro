// QA opcional (fora do npm run check): oposição declarada pela empresa — etiqueta no resumo do Radar, próxima ação
// permitida como primeira pendência, trecho original, condições e fonte nos detalhes, e o mesmo bloco no painel da empresa.
// Navegador headless + Worker com banco em memória; empresas fictícias (.invalid); sem rede externa.
//   EAG_PLAYWRIGHT_PATH=<playwright> [EAG_CHROMIUM_EXECUTABLE=<navegador>] node tests/ui-oposicao.mjs
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { setup } from "./helpers/db.mjs";
import { sources, keepCountries, tradeParams, driver } from "./helpers/trade.mjs";
import worker from "../src/worker.js";
import { detectObjections } from "../src/contact-objection.js";
import { recordObjections } from "../src/objections.js";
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
c.DB.raw.prepare("INSERT INTO foreign_search_sources(id,search_id,source_label,source_kind,result_count,api_calls,cost_usd,recorded_by) VALUES (?,?,'OpenStreetMap (Overpass)','adapter',0,1,0,'system-admin')").run(src, s.id);
c.DB.raw.prepare("INSERT INTO discovery_candidates(id,search_id,run_id,source,external_id,role,name,website,record_url,activity_code,roles_json) VALUES ('c0',?,?,'osm','x0','processor','Handel Nord GmbH (fictícia)','https://handel-nord.example/','https://registro.invalid','craft=coffee_roaster','{\"signals\":[],\"read\":{\"site\":\"2026-10-27\"}}')").run(s.id, src);
const companyId = (await c.api(`/api/foreign-searches/${s.id}/discovery/accept`, "POST", { ids: ["c0"] })).data.results[0].companyId;
const CLAUSE = "Die Nutzung der Kontaktdaten des Impressums zur gewerblichen Werbung ist ausdrücklich nicht erwünscht, es sei denn der Anbieter hat zuvor seine schriftliche Einwilligung erteilt oder es besteht bereits eine Geschäftsbeziehung. Der Anbieter und alle auf dieser Website genannten Personen widersprechen hiermit jeder kommerziellen Verwendung und Weitergabe ihrer Daten.";
await recordObjections(c.env, { tenant_id: "eag-internal", id: "system-admin", role: "admin" }, "rid", c.DB.raw.prepare("SELECT * FROM companies WHERE id=?").get(companyId), detectObjections(CLAUSE, { url: "https://handel-nord.example/impressum", lang: "de" }), { okUrls: ["https://handel-nord.example/impressum"], at: "2026-10-27T10:00:00.000Z" });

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
    const summary = (await card.innerText()).replace(/\s+/g, " ");
    assert.match(summary, /oposição declarada ao contato ou ao uso comercial dos dados/, "etiqueta no resumo");
    assert.match(summary, /Próximo passo: Oposição declarada ao contato ou ao uso comercial dos dados\. Próxima ação permitida:/, "próxima ação permitida é a primeira pendência");
    await card.evaluate((n) => n.querySelectorAll("details").forEach((x) => (x.open = true)));
    const t = (await card.innerText()).replace(/\s+/g, " ");
    assert.match(t, /Bloqueado pelo servidor:/);
    assert.match(t, /qualquer contato comercial com a empresa, inclusive a ficha de identificação pelo canal geral/);
    assert.match(t, /Condições citadas na fonte \(não presumidas\): consentimento prévio \(por escrito, quando a fonte diz\); relação comercial já existente/);
    assert.match(t, /resumo traduzido do alemão/);
    assert.match(t, /Alcance das condições: condições citadas em outra frase do parágrafo: alcance a confirmar/, "condição do parágrafo preservada como dúvida");
    assert.match(t, /Pessoas identificadas como citadas nas páginas lidas: 0. As demais pessoas da empresa: alcance a confirmar/);
    assert.match(t, /Trecho original da fonte \(de\): "Der Anbieter und alle/, "o original aparece como trecho, identificado");
    assert.match(t, /Interpretação operacional automatizada da cláusula publicada pela empresa, não parecer jurídico/);
    assert.ok((await card.getByRole("link", { name: "fonte" }).count()) >= 2);
    // Painel da empresa (comum aos dois mercados).
    await card.getByRole("button", { name: "Abrir empresa" }).click();
    const drawer = page.locator("dialog.drawer");
    await drawer.locator("summary", { hasText: "Oposição declarada pela empresa" }).first().waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `sem rolagem horizontal em ${width} px`);
    await card.screenshot({ path: `review-output/oposicao-${width}.png` }).catch(() => {});
    await page.close();
    return summary;
  };
  const desktop = await check(1440, 1000);
  await check(390, 844);
  assert.deepEqual(errors, []);
  console.log(`UI oposição: ${desktop.slice(0, 110)}… — etiqueta, próxima ação, alcance, condições, trecho original e fonte, painel da empresa, 1440/390 px, sem rolagem horizontal nem erros JavaScript — OK.`);
} finally { await browser?.close(); await new Promise((r) => server.close(r)); c.close(); globalThis.fetch = originalFetch; }
