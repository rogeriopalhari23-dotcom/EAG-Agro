// QA opcional (fora do npm run check): a tela da rodada mostra a cobertura por segmento pelos estabelecimentos
// consolidados — empresas pertinentes, motivos de não contar, próximos passos, compra comprovada e contato à parte.
// Navegador headless + Worker com banco em memória; empresas fictícias (.invalid), Receita e Brave simuladas; sem rede.
//   EAG_PLAYWRIGHT_PATH=<playwright> [EAG_CHROMIUM_EXECUTABLE=<navegador>] node tests/ui-rodada-cobertura.mjs
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { setup } from "./helpers/db.mjs";
import worker from "../src/worker.js";
const { chromium } = createRequire(import.meta.url)(process.env.EAG_PLAYWRIGHT_PATH || "playwright");
const c = setup();
Object.assign(c.env, { WEB_SEARCH_EXECUTOR: "1", BRAVE_SEARCH_API_KEY: "chave-ficticia-sem-rede" });
const originalFetch = globalThis.fetch;
globalThis.fetch = async (u, init) => {
  const m = /publica\.cnpj\.ws\/cnpj\/(\d{14})/.exec(String(u));
  if (m) return Response.json({ razao_social: `EMPRESA ${m[1]} (fictícia)`, estabelecimento: { situacao_cadastral: "Ativa", cidade: { nome: "Rio Verde" }, estado: { sigla: "GO" } } });
  if (String(u).startsWith(`http://127.0.0.1:`)) return originalFetch(u, init);
  throw new Error(`Rede externa recusada no teste: ${u}`);
};
c.env.ASSETS = { async fetch(req) {
  const path = new URL(req.url).pathname;
  const file = { "/": "index.html", "/app.js": "app.js", "/app.css": "app.css", "/favicon.svg": "favicon.svg" }[path];
  if (!file) return new Response(null, { status: 404 });
  return new Response(await readFile(new URL(`../public/${file}`, import.meta.url)), { headers: { "content-type": file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : file.endsWith(".svg") ? "image/svg+xml" : "text/html" } });
} };
// Rodada fictícia: só a Receita como fonte; 3 empresas com site próprio, 1 sem site (só a fonte da rodada).
const cfg = JSON.parse(await readFile(new URL("../docs/implementation/rodadas/exemplos/soja-rio-verde-150km.json", import.meta.url), "utf8"));
const config = { ...cfg, id: "ui-cobertura", sources: cfg.sources.filter((x) => x.id === "br-cnpj-ws").map((x) => ({ ...x, rateLimitPerMinute: 600 })) };
const rid = (await c.api("/api/rounds", "POST", { name: "Rodada de cobertura (fictícia)", config })).data.id;
const seg = Object.keys(config.commodity.segments)[0];
const add = (name, registrationId, sourceUrl) => c.api(`/api/rounds/${rid}/candidates`, "POST", { intake: "assisted", candidate: { name, registrationId, municipality: "Rio Verde", region: "GO", segment: seg, sourceUrl, evidence: { kind: "operation", strength: "own_source", quote: "Em operação (fictício)" } } });
await add("Alfa (fictícia)", "11222333000181", "https://alfa-ficticia.invalid/sobre");
await add("Beta (fictícia)", "11444777000161", "https://beta-ficticia.invalid/sobre");
await add("Gama (fictícia)", "19131243000197", "https://gama-ficticia.invalid/sobre");
await add("Delta sem site (fictícia)", "33000167000101", "https://www.openstreetmap.org/node/1");
await c.api(`/api/rounds/${rid}/preflight-ack`, "POST", { revision: (await c.api(`/api/rounds/${rid}`)).data.revision });
await c.api(`/api/rounds/${rid}/run`, "POST", {});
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const openRound = async () => {
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.getByRole("heading", { name: "Visão geral", exact: true }).waitFor();
    await page.locator("nav").getByText("Rodadas", { exact: true }).first().click();
    await page.getByRole("heading", { name: "Rodadas", exact: true }).waitFor();
    await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
    await page.locator(".row", { hasText: "Rodada de cobertura (fictícia)" }).first().getByRole("button", { name: "Abrir" }).click();
    await page.locator("[data-tab=buscar]").first().click();
    await page.getByText("Busca web complementar (Brave)", { exact: false }).first().click();
    await page.getByText(/^Cobertura: /).first().click();
  };
  await openRound();
  const body = await page.textContent("body");
  assert.match(body, /Cobertura: 3 empresa\(s\) pertinente\(s\) \(3 unidade\(s\)\)/);
  assert.match(body, /Não conta — 1: sem site válido para conferência/);
  assert.match(body, /lacuna — nenhuma fonte gratuita cobre este segmento \(3 candidata\(s\) pertinente\(s\) por outras entradas; mínimo 5\)/);
  assert.match(body, /Compra comprovada \(qualificação, à parte\): 0/);
  assert.match(body, /Contato: autorização para contato não é avaliada pela cobertura/);
  // Candidata nova depois da execução: não infla a cobertura e pede a execução antes da busca web.
  await add("Épsilon nova (fictícia)", "60701190000104", "https://epsilon-ficticia.invalid/sobre");
  await openRound();
  const after = await page.textContent("body");
  assert.match(after, /Cobertura: 3 empresa\(s\) pertinente\(s\) \(3 unidade\(s\)\) · 1 aguardando execução/);
  assert.match(after, /execute a rodada para consolidar 1 candidata\(s\) nova\(s\)/);
  const label = config.commodity.segments[seg].label;
  const row = page.locator(".toolbar", { hasText: `${label}: execute a rodada` }).first();
  assert.equal(await row.getByRole("button", { name: /Buscar na web/ }).count(), 0, "neste segmento, a busca web aguarda a execução gratuita");
  const other = page.locator(".toolbar", { hasText: /fábrica de ração: lacuna/ }).first();
  assert.equal(await other.getByRole("button", { name: /Buscar na web/ }).count(), 1, "o outro segmento segue com a própria lacuna");
  await page.setViewportSize({ width: 390, height: 900 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "sem rolagem horizontal em 390 px");
  assert.deepEqual(errors, []);
  console.log("UI cobertura da rodada: empresas pertinentes, motivos, lacuna, compra e contato à parte, candidata nova aguardando execução, 390/1440 px, sem erros JavaScript — OK.");
} finally { await browser?.close(); await new Promise((r) => server.close(r)); c.close(); globalThis.fetch = originalFetch; }
