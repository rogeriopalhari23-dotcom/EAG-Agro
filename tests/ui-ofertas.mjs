// QA opcional (fora do npm run check): oferta da EAG no fluxo inteiro, na tela. A prospecção vinculada à oferta roda
// pelo motor real sobre fontes SIMULADAS (tests/helpers/simulated-world.mjs) — mapa, sites e Receita fictícios —,
// cadastra e avalia sem nenhuma avaliação gravada à mão; a tela mostra oferta, cobertura do perfil, compatibilidade,
// prioridade, próximo passo e fundamentos, no computador e em 390 px. Sem rede externa, contato ou envio.
//   EAG_PLAYWRIGHT_PATH=<playwright> [EAG_CHROMIUM_EXECUTABLE=<navegador>] node tests/ui-ofertas.mjs
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { setup } from "./helpers/db.mjs";
import { simulatedSiteTransport } from "./helpers/site-transport.mjs";
import { simulatedWorld, nearestMunicipality } from "./helpers/simulated-world.mjs";
import worker, { internalCaller } from "../src/worker.js";
import { runJob } from "../src/prospect/engine.js";
const { chromium } = createRequire(import.meta.url)(process.env.EAG_PLAYWRIGHT_PATH || "playwright");

const c = setup();
c.env.ASSETS = { async fetch(req) {
  const path = new URL(req.url).pathname;
  const file = { "/": "index.html", "/app.js": "app.js", "/app.css": "app.css", "/favicon.svg": "favicon.svg" }[path];
  if (!file) return new Response(null, { status: 404 });
  return new Response(await readFile(new URL(`../public/${file}`, import.meta.url)), { headers: { "content-type": file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : file.endsWith(".svg") ? "image/svg+xml" : "text/html" } });
} };
const w = simulatedWorld({ cityAt: nearestMunicipality(c.DB) });
const originalFetch = globalThis.fetch;
globalThis.fetch = async (u, init) => {
  if (String(u).startsWith("http://127.0.0.1:")) return originalFetch(u, init);
  return (await w.fetch(u, init)) ?? Promise.reject(new Error(`Rede externa recusada no teste: ${u}`));
};
c.env.WEB_SITE_FETCH = simulatedSiteTransport();
for (const sid of ["source-ofac-sdn", "source-cgu-ceis", "source-cgu-cnep"]) {
  const v = await c.api(`/api/sanctions/sources/${sid}/versions`, "POST", { contentHash: createHash("sha256").update(sid).digest("hex"), recordCount: 1, downloadedAt: new Date().toISOString() });
  await c.api(`/api/sanctions/versions/${v.data.id}/entries`, "POST", { entries: [{ primaryName: "Nome Sem Relação (fictício)" }] });
  await c.api(`/api/sanctions/versions/${v.data.id}/finish`, "POST", {});
}
await c.api("/api/prospect/policy", "POST", { confirm: true, reference: "Decisão de teste (fictícia)" });
// Entradas: empresa já cadastrada com atividade de ração perto de Indiara/GO e a oferta validada (com exclusão nominal).
const ind = c.DB.raw.prepare("SELECT ibge_code,lat,lon FROM municipalities WHERE uf='GO' AND name='Indiara'").get();
const old = (await c.api("/api/companies", "POST", { legalName: "Granja Reunida Cerrado Ltda (fictícia)", countryCode: "BR", sourceLabel: "Cadastro anterior (fictício)" })).data.id;
c.DB.raw.prepare("INSERT INTO company_units(id,tenant_id,company_id,cnpj,unit_role,municipality_ibge,municipality_name,uf,lat,lon,geo_precision,primary_cnae,source_label,consulted_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
  .run(crypto.randomUUID(), "eag-internal", old, "11222333000181", "unknown", ind.ibge_code, "Indiara", "GO", ind.lat, ind.lon, "municipality_centroid", "1066000", "Cadastro anterior (fictício)", "2026-11-01");
const o = (await c.api("/api/offers", "POST", { code: "EAG-MILHO-GO", productId: "product-03", market: "domestic", authorizedRegions: [{ kind: "uf", code: "GO" }], minLot: { value: 15500, unit: "sc60", raw: "15.500 sacas de 60 kg (930 toneladas)" }, payment: { status: "pending", raw: "Sobre rodas" }, credit: "not_allowed", logistics: { status: "pending", raw: "Sobre rodas" }, documents: ["nota fiscal (fictício)"], excludedBuyers: ["RAÇÕES PLANALTO NORTE LTDA (FICTÍCIA)"], validUntil: "2099-12-31" })).data;
await c.api(`/api/offers/${o.id}/validate`, "POST", { confirm: true, responsibleName: "Responsável (fictício)", basis: "condições do fornecedor (fictício)" });
const job = (await c.api("/api/prospect/jobs", "POST", { market: "national", productId: "product-03", location: { region: "GO", municipality: "Indiara" }, radius: { value: 100, unit: "km" }, offerId: o.id })).data;
const deps = { call: internalCaller(c.env, "rid-ui"), fetch: globalThis.fetch };
let clock = Date.now();
for (let k = 0; k < 40; k++) {
  clock += 120_000;
  c.DB.raw.prepare("UPDATE round_source_calls SET called_at=strftime('%Y-%m-%dT%H:%M:%fZ', datetime(called_at,'-2 minutes'))").run();
  await runJob(c.env, job.id, { ...deps, now: () => new Date(clock).toISOString() });
  if ((await c.api(`/api/prospect/jobs/${job.id}`)).data.status === "done") break;
}
assert.equal(c.DB.raw.prepare("SELECT COUNT(*) n FROM offer_assessments WHERE assessed_by='system-admin'").get().n > 0, true);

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
  for (const [width, height] of [[1366, 900], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on("pageerror", (e) => errors.push(`${width}px: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`${width}px: ${m.text()}`); });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.getByRole("heading", { name: "Visão geral", exact: true }).waitFor();
    if (await page.getByRole("button", { name: "Menu" }).isVisible()) await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("navigation").getByRole("button", { name: "Radar Nacional", exact: true }).click();
    await page.getByRole("heading", { name: "Radar Nacional", exact: true }).waitFor();
    await page.locator(".row", { hasText: "EAG-MILHO-GO v1" }).getByRole("button", { name: "Abrir" }).first().click();
    const panel = page.locator("section.panel", { has: page.getByRole("heading", { name: /^Compatibilidade com a oferta/ }) });
    await panel.waitFor();
    const t = (await panel.innerText()).replace(/\s+/g, " ");
    assert.match(t, /Vinculada à oferta Oferta EAG-MILHO-GO v1/);
    assert.match(t, /Cobertura do perfil de comprador/);
    assert.match(t, /fábricas de ração/);
    assert.match(t, /incompatível com a oferta/);
    assert.match(t, /exclusão nominal/);
    assert.match(t, /em investigação/);
    assert.match(t, /Granja Reunida/);
    await panel.evaluate((n) => n.querySelectorAll("details").forEach((x) => (x.open = true)));
    await page.waitForTimeout(300);
    const d = (await panel.innerText()).replace(/\s+/g, " ");
    assert.match(d, /Papéis: consumidor\/processador \(indício\)/);
    assert.match(d, /papel de unidade de recebimento a confirmar/);
    assert.match(d, /Contato encontrado não autoriza envio/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `sem rolagem horizontal em ${width} px`);
    const small = await page.evaluate(() => Math.min(...[...document.querySelectorAll(".fit-table .link-btn, .fit-detail summary")].map((e) => e.getBoundingClientRect().height)));
    assert.ok(small >= 44, `alvos de 44 px em ${width} px (${small})`);
    await panel.screenshot({ path: `review-output/ofertas-${width}.png` }).catch(() => {});
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log("ui-ofertas: fluxo completo na tela (computador e 390 px) sem erro; capturas em review-output/.");
} finally {
  await browser?.close();
  server.close();
  globalThis.fetch = originalFetch;
}
