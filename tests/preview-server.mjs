// Prévia LOCAL do redesign (ferramenta de desenvolvimento; fora da suíte). Sobe o Worker real com D1 em memória e todas
// as migrações, semeia dados FICTÍCIOS (empresas marcadas "(fictícia)" e um "TESTE INTERNO"), reproduz os bloqueios de
// produção (canal planned, campanhas inativas, cópia desligada, T11 pendente, fichas em aprovação, nenhum envio) e serve
// a interface. Nada sai para a rede: a Receita é simulada; produção nunca é tocada.
//   node tests/preview-server.mjs                     → http://127.0.0.1:8790 (interface desta branch)
//   PREVIEW_PUBLIC=<pasta public antiga> PREVIEW_PORT=8791 node tests/preview-server.mjs   → interface anterior, mesmos dados
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { setup } from "./helpers/db.mjs";
import worker from "../src/worker.js";
import { securityHeaders } from "../src/http.js";
import { provenanceHeaders } from "../src/provenance.js";
import { internalCaller } from "../src/worker.js";
import { tick } from "../src/prospect/engine.js";
import { summaryCatchUp } from "../src/importers.js";
import { exploreTick } from "../src/prospect/explore.js";
import { simulatedWorld, nearestMunicipality } from "./helpers/simulated-world.mjs";
import { sources as tradeSources, keepCountries, tradeParams, driver, AGRI, rec, MDIC_ROWS } from "./helpers/trade.mjs";
import { createPublicSiteFetch } from "../scripts/lib/public-site-fetch.mjs";
import { simulatedSiteTransport } from "./helpers/site-transport.mjs";
import { openBraveLedger, ledgerBudget } from "../scripts/lib/brave-ledger.mjs";
import { monthlyCap } from "../src/web-discovery.js";

const PORT = Number(process.env.PREVIEW_PORT || 8790);
// Identificação discreta da instância servida (rodapé e /api/session): commit, alterações locais e início do processo.
const git = (args) => { try { return execFileSync("git", args, { cwd: new URL("..", import.meta.url), encoding: "utf8" }).trim(); } catch { return null; } };
const PREVIEW_BUILD = { mode: process.env.PREVIEW_REAL === "1" ? "real" : "demonstração", commit: git(["rev-parse", "--short", "HEAD"]) ?? "desconhecido", dirty: !!git(["status", "--porcelain", "--untracked-files=no"]), startedAt: new Date().toISOString(), pid: process.pid };
const ctx = setup();
const { api, DB } = ctx;
Object.assign(ctx.env, { SENDER_NAME: "EAG Agro - Brasil (prévia)", EAG_POSTAL_ADDRESS: "Rua Fictícia, 000 — Indiara/GO", EAG_POSTAL_ADDRESS_CONFIRMED: "Rua Fictícia, 000 — Indiara/GO", UNSUB_TOKEN_KEY: Buffer.alloc(32, 7).toString("base64") });
ctx.env.PUBLIC_BASE_URL = "https://previa-local.invalid";
ctx.env.PREVIEW_BUILD = PREVIEW_BUILD;
const types = { html: "text/html", js: "text/javascript", mjs: "text/javascript", css: "text/css", woff2: "font/woff2", json: "application/json", png: "image/png", svg: "image/svg+xml", txt: "text/plain" };
ctx.env.ASSETS = {
  async fetch(request) {
    let path = decodeURIComponent(new URL(request.url).pathname);
    if (path === "/") path = "/index.html";
    try {
      const file = process.env.PREVIEW_PUBLIC ? process.env.PREVIEW_PUBLIC + path : new URL("../public" + path, import.meta.url);
      return new Response(await readFile(file), { headers: { ...securityHeaders, "content-type": types[path.split(".").pop()] || "application/octet-stream" } });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  },
};

// Receita simulada (só para a rodada fictícia); qualquer outra saída de rede é recusada.
const FAKE_REG = {
  "61111111000101": ["Ativa", "Acreúna", "1066-0/00 Fabricação de alimentos para animais", "Micro Empresa"],
  "62222222000102": ["Ativa", "Trindade", "1066-0/00 Fabricação de alimentos para animais", "Empresa de Pequeno Porte"],
  "63333333000103": ["Ativa", "Pontalina", "5211-7/01 Armazéns gerais - emissão de warrant", null],
  "64444444000104": ["Ativa", "Caturaí", "1066-0/00 Fabricação de alimentos para animais", "Empresa de Pequeno Porte"],
  "65555555000105": ["Suspensa", "Palmeiras de Goiás", "1066-0/00 Fabricação de alimentos para animais", null],
};
// Mundo simulado da prospecção automática (mapa, sites, Receita, diretório alemão), com PREVIEW_OSM_RECUSA=1 para o mapa
// recusar o servidor como faz com a Cloudflare.
// MODO REAL (PREVIEW_REAL=1): banco em memória, isolado da produção; rede real para as fontes de empresas (mapa,
// registros oficiais, sites); nenhuma empresa, resposta ou lista fictícia. Falha ou ausência de fonte aparece como tal,
// nunca vira exemplo. Os indicadores de mercado vêm do extrato real da produção (abaixo).
const REAL = process.env.PREVIEW_REAL === "1";
const world = REAL ? null : simulatedWorld({ cityAt: nearestMunicipality(DB), refuseOsm: process.env.PREVIEW_OSM_RECUSA === "1" });
const realFetch = globalThis.fetch;
// Demonstração: descoberta simulada marcada como tal (a avaliação de disponibilidade é gravada como simulada e nunca muda
// a disponibilidade dos mercados reais).
if (!REAL) ctx.env.SIMULATED_DISCOVERY = "1";
if (!REAL) globalThis.fetch = async (url, init) => {
  const sim = await world.fetch(url, init).catch(() => null);
  if (sim) return sim;
  const m = /publica\.cnpj\.ws\/cnpj\/(\d{14})/.exec(String(url));
  if (m) {
    const r = FAKE_REG[m[1]];
    if (!r) return new Response("{}", { status: 404 });
    const [sub, ...desc] = r[2].split(" ");
    return Response.json({ razao_social: `EMPRESA ${m[1].slice(0, 2)} (fictícia)`, porte: r[3] ? { descricao: r[3] } : null, estabelecimento: { situacao_cadastral: r[0], cidade: { nome: r[1] }, estado: { sigla: "GO" }, tipo: "Matriz", atividade_principal: { subclasse: sub, descricao: desc.join(" ") } } });
  }
  if (String(url).startsWith(`http://127.0.0.1:${PORT}`)) return realFetch(url, init);
  throw new Error(`Prévia local: rede bloqueada (${url})`);
};

// ---------- Dados fictícios (só no modo de demonstração; nunca no modo real) ----------
if (!REAL) {
const put = (key, scope, value) => api(`/api/parameters/${key}`, "PUT", { scope, value, reason: "Prévia local (fictício)" });
await put("send_timezone", "national", "America/Sao_Paulo");
await put("send_window", "national", { start: "09:00", end: "17:00", weekdays: [1, 2, 3, 4, 5] });
await put("sanctions_max_age_hours", "global", 720);
await put("email_validation_max_age_days", "email", 30);
const listDate = new Date(Date.now() - 22 * 86400000).toISOString(); // listas "baixadas" há 22 dias: vencem em 8
for (const sid of ["source-ofac-sdn", "source-cgu-ceis", "source-cgu-cnep"]) {
  const v = await api(`/api/sanctions/sources/${sid}/versions`, "POST", { contentHash: createHash("sha256").update(sid).digest("hex"), recordCount: 1, downloadedAt: listDate });
  await api(`/api/sanctions/versions/${v.data.id}/entries`, "POST", { entries: [{ primaryName: "Nome Sem Relação (fictício)" }] });
  await api(`/api/sanctions/versions/${v.data.id}/finish`, "POST", {});
}
// Ponte: última leitura há 3 minutos (fictício).
DB.raw.prepare("UPDATE reply_reader_state SET last_read_ok_at=?, reader='bridge' WHERE tenant_id='eag-internal'").run(new Date(Date.now() - 180000).toISOString());

const camp = (await api("/api/campaigns", "POST", { productId: "product-03", market: "national", name: "Milho GMO — Indiara/GO (fictícia)", originCity: "Indiara", originUf: "GO", icp: { userSectors: ["ração"], sizeTarget: "medium", region: "GO", decisionRole: "Compras", influencerRole: "Produção" } })).data;
await api(`/api/campaigns/${camp.id}/activate`, "POST", { expectedVersion: 1 });

const companies = [];
async function company(name, cnpj, opts = {}) {
  const co = (await api("/api/companies", "POST", { legalName: name, countryCode: "BR", registrationId: cnpj, registrationIdType: "CNPJ", sourceLabel: "Prévia local (dados fictícios)" })).data;
  DB.raw.prepare("INSERT INTO company_units(id,tenant_id,company_id,cnpj,trade_name,municipality_name,uf,size_code,size_label,source_label,consulted_at) VALUES (?,'eag-internal',?,?,?,?,'GO',?,?,'prévia','2026-10-16')").run(`u-${cnpj}`, co.id, cnpj, name, opts.city ?? "Indiara", opts.size ?? "03", opts.size === "01" ? "Micro" : "Pequena");
  if (opts.profile) await api(`/api/companies/${co.id}/profiles`, "POST", { productId: "product-03", profileClass: "possible_final_consumer", basis: "Fábrica de ração registrada no MAPA (fictício)" });
  if (opts.screen) await api(`/api/companies/${co.id}/screening`, "POST", {});
  if (opts.evidence) await api(`/api/companies/${co.id}/evidence`, "POST", { productId: "product-03", category: "business", evidenceType: "company_document", market: "national", supports: ["consumes_as_input"], reference: "Site próprio: 'ração com milho moído' (fictício)", sourceUrl: "https://exemplo.invalid/produtos", consultedAt: "2026-10-16", validationStatus: "pending" });
  companies.push(co.id);
  return co.id;
}
const a = await company("Rações Serra Azul Ltda (fictícia)", "71111111000101", { profile: true, screen: true, evidence: true, city: "Trindade" });
const b = await company("Nutrição Animal Vale Verde (fictícia)", "72222222000102", { profile: true, screen: true, city: "Acreúna" });
await company("Cooperativa Agro Planalto (fictícia)", "73333333000103", { city: "Pontalina" });
await company("Granja Boa Esperança (fictícia)", "74444444000104", { profile: true, city: "Palmeiras de Goiás", size: "01" });
await company("TESTE INTERNO EAG — ponte de e-mail (fictício, não é prospect)", "75555555000105", {});
// Canal geral publicado + ficha em aprovação (nenhuma aprovação; nada é enviado).
for (const cid of [a, b]) {
  const ch = (await api(`/api/companies/${cid}/channels`, "POST", { email: `contato@${cid.slice(0, 6)}.exemplo.invalid`, sourceUrl: "https://exemplo.invalid/contato", sourceKind: "company_site" })).data;
  DB.raw.prepare("UPDATE contacts SET email_validation='valid',email_validated_at=? WHERE id=?").run(new Date().toISOString(), ch.contactId);
  const f = await api("/api/fichas", "POST", { companyId: cid, campaignId: camp.id, recipients: [ch.contactId], purpose: "identify_buyer" });
  if (f.status >= 300) console.log("ficha da prévia:", JSON.stringify(f.data).slice(0, 300));
}
// Ligações de nível 0 (bloqueadas pela T11 pendente, como em produção).
for (const cid of companies.slice(0, 3)) await api(`/api/companies/${cid}/level0`, "POST", { commodity: "milho", phone: "+55 62 3000-0000", phoneSource: "site da empresa (fictício), 16/10/2026" });
// Campanha volta a inativa, como em produção (rascunho); pausa e supressão de exemplo.
DB.raw.prepare("UPDATE campaigns SET status='draft' WHERE id=?").run(camp.id);
await api("/api/pauses", "POST", { scope: "company", scopeRef: companies[3], reason: "Prévia: pediu retorno em novembro (fictício)" });
await api("/api/suppression", "POST", { channel: "email", value: "descadastro@exemplo.invalid", reason: "opt_out" });
// Mesma empresa em duas commodities (fictício): milho e farelo de soja, cada uma com relação, evidência e decisor
// próprios. A unidade ganha a CNAE e a coordenada do município (reaproveitamento por atividade compatível).
{
  const m = DB.raw.prepare("SELECT ibge_code,lat,lon FROM municipalities WHERE uf='GO' AND name='Trindade'").get();
  if (m) DB.raw.prepare("UPDATE company_units SET primary_cnae='1066000',municipality_ibge=?,lat=?,lon=?,geo_precision='municipality_centroid',geo_source='IBGE (prévia)' WHERE cnpj='71111111000101'").run(m.ibge_code, m.lat, m.lon);
  await api(`/api/companies/${a}/contacts`, "POST", { fullName: "Marcos Prado (fictício)", jobTitle: "Comprador de grãos", prospectRole: "decision_maker", sourceLabel: "Site da empresa (fictício)", productId: "product-03" });
  await api(`/api/companies/${a}/relations`, "POST", { productId: "product-16", unit: { cnpj: "71111111000101", municipality: "Trindade", uf: "GO" }, evidence: [{ category: "business", evidenceType: "company_document", market: "national", supports: ["consumes_as_input"], reference: "Site próprio: 'farelo de soja na formulação' (fictício)", sourceUrl: "https://exemplo.invalid/formulacao", consultedAt: "2026-10-21", validationStatus: "pending" }], profile: { profileClass: "possible_final_consumer", basis: "Site próprio cita farelo de soja (fictício)" } });
  await api(`/api/companies/${a}/contacts`, "POST", { fullName: "Paula Reis (fictícia)", jobTitle: "Compras de farelos", prospectRole: "decision_maker", sourceLabel: "Site da empresa (fictício)", productId: "product-16" });
}

// Rodada fictícia no mesmo formato da Rodada 1: importação, execução, cadastro em descoberta, pesquisa encerrada, anotação.
const cfg = JSON.parse(await readFile(new URL("../docs/implementation/rodadas/exemplos/milho-gmo-indiara-300km.json", import.meta.url), "utf8"));
const roundCfg = { ...cfg, id: "previa-milho-indiara-100km", description: "Rodada fictícia da prévia local.", radius: { value: 100, unit: "km", method: "haversine" }, sources: cfg.sources.filter((s) => s.id !== "casadosdados").map((s) => (s.id === "br-cnpj-ws" ? { ...s, rateLimitPerMinute: 30 } : s)) };
const rid = (await api("/api/rounds", "POST", { name: "Rodada fictícia — milho GMO, Indiara/GO, 100 km", config: roundCfg })).data.id;
const rb = `/api/rounds/${rid}`;
const csv = ["cnpj;nome;municipio;uf;segmento;fonte_url;evidence_kind;evidence_strength;trecho",
  "61.111.111/0001-01;Rações Campo Bom (fictícia);Acreúna;GO;feed_mill;https://exemplo.invalid/mapa;activity_code;official_record;Registro: FABRICANTE RAÇÃO (fictício)",
  "62.222.222/0001-02;Nutri Trindade (fictícia);Trindade;GO;feed_mill;https://exemplo.invalid/mapa;activity_code;official_record;Registro: FABRICANTE RAÇÃO (fictício)",
  "63.333.333/0001-03;Cooperativa Pontal (fictícia);Pontalina;GO;feed_mill;https://exemplo.invalid/mapa;activity_code;official_record;Registro: FABRICANTE RAÇÃO (fictício)",
  "64.444.444/0001-04;Rações Caturaí (fictícia);Caturaí;GO;feed_mill;https://exemplo.invalid/mapa;activity_code;official_record;Registro: FABRICANTE RAÇÃO (fictício)",
  "65.555.555/0001-05;Fábrica Palmeiras (fictícia);Palmeiras de Goiás;GO;feed_mill;;;;"].join("\n");
await api(`${rb}/candidates`, "POST", { intake: "import", source: "import-file", format: "csv", text: csv, label: "candidatas-ficticias.csv" });
await api(`${rb}/candidates`, "POST", { intake: "assisted", candidate: { name: "Rações Campo Bom (fictícia)", registrationId: "61.111.111/0001-01", sourceUrl: "https://exemplo.invalid/campobom", evidence: { kind: "operation", strength: "own_source", quote: "Fábrica em operação em Acreúna (fictício)" } } });
await api(`${rb}/preflight-ack`, "POST", { revision: 1 });
await api(`${rb}/run`, "POST", {});
await api(`${rb}/register`, "POST", { mode: "discovery", productId: "product-03", screening: true }, provenanceHeaders({ channel: "script", executor: "Prévia local (fictício)", authorization: { reference: "Dados fictícios da prévia", grantedBy: "—", grantedAt: "2026-10-16" } }));
const rv = (await api(rb)).data;
await api(rb, "PUT", { expectedRevision: rv.revision, config: { ...rv.config, research: { publicPhase: "closed" } } });
await api(`${rb}/preflight-ack`, "POST", { revision: rv.revision + 1 });
await api(`${rb}/run`, "POST", {});
await api(`${rb}/annotations`, "POST", { kind: "complement", text: "Anotação fictícia da prévia: cadastros em descoberta, sem decisão comercial individual.", refersTo: { requestIds: ["previa-0000"] }, authorization: { reference: "Exemplo fictício", grantedBy: "—", grantedAt: "2026-10-16" } }, provenanceHeaders({ channel: "script", executor: "Prévia local (fictício)" }));
// Segunda rodada, só configurada (para "continuar" no Início).
const cfg2 = JSON.parse(await readFile(new URL("../docs/implementation/rodadas/exemplos/soja-rio-verde-150km.json", import.meta.url), "utf8"));
await api("/api/rounds", "POST", { name: "Rodada fictícia — soja, Rio Verde/GO, 150 km (rascunho)", config: { ...cfg2, id: "previa-soja" } });

}
// ---------- Busca web complementar (Brave) ----------
// Esta prévia é o executor único da chave (WEB_SEARCH_EXECUTOR=1); wrangler dev e produção ficam sem busca web.
// Demonstração: respostas FICTÍCIAS (domínios .invalid), nenhuma chamada sai. Modo real: chave de .dev.vars.local; o
// consumo já registrado da chave (uso.json da amostra) é descontado no início, e cada chamada real é somada a ele ANTES
// de sair (falha também conta). O orçamento continua o do código (900/mês); nada aqui o aumenta.
const BRAVE_API = /^https:\/\/api\.search\.brave\.com\//;
ctx.env.WEB_SEARCH_EXECUTOR = "1";
const fakeBrave = (u) => {
  const q = u.searchParams.get("q") ?? "";
  const name = /"([^"]+)"/.exec(q)?.[1] ?? "Empresa";
  const r = (title, url, description) => ({ title, url, description });
  const results = /site:linkedin\.com\/in/.test(q)
    ? [r(`Pessoa Fictícia A – Compras – ${name} | LinkedIn`, "https://www.linkedin.com/in/pessoa-ficticia-a", "Perfil fictício da prévia."), r("Pessoa Fictícia B – Supply Chain | LinkedIn", "https://www.linkedin.com/in/pessoa-ficticia-b", `Antes: ${name} (fictício).`), r("Pessoa Fictícia C – Vendas | LinkedIn", "https://www.linkedin.com/in/pessoa-ficticia-c", "Sem relação (fictício).")]
    : (FAKE_RESULTS[u.searchParams.get("country")] ?? FAKE_RESULTS.DE).map(([title, url]) => r(title, url, "Resultado fictício da prévia (não é gravado)."));
  return { query: { more_results_available: false }, web: { results } };
};
// Sites fictícios (domínios .invalid) lidos pela conferência automática: um sem pendência, um com o mesmo domínio de
// empresa já cadastrada (ambíguo), um sem razão social, um fora do ar; diretório e notícia ficam fora da lista.
const FAKE_RESULTS = {
  DE: [["Kaffeeimport Prévia (fictícia)", "https://kaffeeimport-previa.invalid/produkte?ref=busca"], ["Grupo Prévia (fictício)", "https://grupo-previa.invalid/"], ["Sem razão social (fictícia)", "https://sem-razao-previa.invalid/"], ["Fora do ar (fictícia)", "https://fora-previa.invalid/"], ["Diretório (fictício)", "https://www.europages.de/unternehmen/exemplo.html"], ["Notícia (fictícia)", "https://noticias-previa.invalid/news/1"]],
  BR: [["Esmagadora Prévia (fictícia)", "https://esmagadora-previa.invalid/x"], ["Classificados (fictício)", "https://www.mfrural.com.br/x"]],
};
const shell = (body, legal) => `<html><body><nav><a href="/impressum">Impressum</a></nav><main>${body}</main><p>${"Texto institucional fictício da prévia. ".repeat(10)}</p>${legal ? "" : ""}</body></html>`;
const FAKE_SITES = {
  "https://kaffeeimport-previa.invalid/impressum": shell("Kaffeeimport Prévia GmbH · Hafenstraße 1, 20457 Hamburg, Deutschland. Registergericht Hamburg HRB 90001. USt-IdNr.: DE100000001 (fictícios)."),
  "https://kaffeeimport-previa.invalid/": shell("Kaffeeimport Prévia (fictícia), Hamburg, Deutschland: Rohkaffee-Großhandel; wir importieren Rohkaffee aus Brasilien für Röstereien."),
  "https://grupo-previa.invalid/": shell("Grupo Prévia Kaffeehandel GmbH (fictícia) · Bremen, Deutschland. Großhandel mit Rohkaffee."),
  "https://sem-razao-previa.invalid/": shell("Sem razão social (fictícia) · München, Deutschland. Großhandel mit Rohkaffee."),
  "https://esmagadora-previa.invalid/": shell("Esmagadora Prévia Ltda · CNPJ 11.222.333/0001-81 · Rio Verde, Goiás, Brasil (fictícia). Esmagadora de soja em grão."),
};
if (!REAL) {
  // Apenas dados fictícios: esta confirmação não é carregada no modo real.
  ctx.env.BRAVE_STORAGE_RIGHTS = "confirmed";
  ctx.env.BRAVE_STORAGE_REFERENCE = "Demonstração fictícia isolada, sem autorização real";
  ctx.env.BRAVE_SEARCH_API_KEY = "simulada-previa";
  // Leitores de site na demonstração: transporte simulado restrito a hosts fictícios (.invalid, .example); a rede inteira
  // é simulada. Ligado só aqui, no modo de demonstração; o modo real usa o transporte com IP validado (abaixo).
  ctx.env.WEB_SITE_FETCH = simulatedSiteTransport();
  const prev = globalThis.fetch;
  globalThis.fetch = (u, init) => {
    const url = String(u);
    if (BRAVE_API.test(url)) return Promise.resolve(Response.json(fakeBrave(new URL(url))));
    const site = Object.keys(FAKE_SITES).sort((a, b) => b.length - a.length).find((k) => url.startsWith(k));
    if (site) return Promise.resolve(new Response(FAKE_SITES[site], { status: 200, headers: { "content-type": "text/html" } }));
    if (/\.invalid\//.test(url)) return Promise.reject(new TypeError("site fictício fora do ar"));
    return prev(u, init);
  };
} else {
  const { existsSync, readFileSync: readSync } = await import("node:fs");
  const vars = new URL("../.dev.vars.local", import.meta.url);
  const line = existsSync(vars) ? readSync(vars, "utf8").split(/\r?\n/).find((l) => l.startsWith("BRAVE_SEARCH_API_KEY=")) : null;
  const key = line ? line.slice("BRAVE_SEARCH_API_KEY=".length).trim().replace(/^"|"$/g, "") : "";
  if (key) ctx.env.BRAVE_SEARCH_API_KEY = key;
  ctx.env.WEB_SITE_FETCH = createPublicSiteFetch();
  // Só configuração explícita do ambiente, nunca um campo da requisição. Ausente = cadastro bloqueado.
  ctx.env.BRAVE_STORAGE_RIGHTS = process.env.BRAVE_STORAGE_RIGHTS;
  ctx.env.BRAVE_STORAGE_REFERENCE = process.env.BRAVE_STORAGE_REFERENCE;
  if (key) {
    ctx.env.BRAVE_MONTHLY_CAP = process.env.BRAVE_MONTHLY_CAP;
    const ledger = openBraveLedger(process.env.BRAVE_USO_ARQUIVO ?? `${process.env.LOCALAPPDATA ?? "."}/eag-compass-amostra-brave/uso.json`, { limit: monthlyCap(ctx.env) });
    const syncUsed = ({ month, used }) => DB.raw.prepare("INSERT INTO provider_budget(provider,day,used) VALUES ('brave',?,?) ON CONFLICT(provider,day) DO UPDATE SET used=MAX(used,excluded.used)").run(month, used);
    const initial = ledger.snapshot(); syncUsed(initial);
    console.log(`Busca web: chave presente; consumo já registrado no mês: ${initial.used}. Executor exclusivo do diário.`);
    process.once('exit', ledger.close);
    for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => { ledger.close(); process.exit(0); });
    // O diário é a fonte autoritativa: total do mês e limites por contexto são reservados nele antes da chamada
    // (src/web-discovery.js → env.WEB_BUDGET). A chamada à Brave sem reserva prévia é recusada.
    const lb = ledgerBudget(ledger);
    ctx.env.WEB_BUDGET = lb.budget;
    const prev = globalThis.fetch;
    globalThis.fetch = (u, init) => {
      if (BRAVE_API.test(String(u))) lb.takeReservation();
      return prev(u, init);
    };
  } else console.log('Busca web: sem chave; nenhuma consulta paga habilitada.');
}

// Mercados compradores: EXTRATO da base pública já construída (lista mensal em produção, lida somente por leitura;
// tests/fixtures/mercados-publicos.json, gerado por scripts/extrair-mercados-publicos.mjs). Dados agregados por país do
// MDIC (exportações do Brasil) e da UN Comtrade (importações declaradas, origem Brasil), só nas subposições das
// commodities do catálogo; sem empresas e sem dados pessoais. A prévia começa sem política, sem classificação e sem lista
// e passa o extrato pela MESMA rotina (fila, resumos, regra de destinos). País sem dado no extrato fica identificado como
// tal (nunca como ausência de comércio). Parâmetros da rotina: valores da prévia, como se aprovados pelo Administrador.
const EXTRACT = JSON.parse(await readFile(new URL("./fixtures/mercados-publicos.json", import.meta.url), "utf8"));
// Orçamento da Comtrade só da prévia: as "chamadas" reproduzem o extrato em memória (sem rede, sem custo); na produção o
// limite continua o aprovado (400 por dia).
await tradeParams(api, { period_default_months: 12, comtrade_calls_per_day: 5000, agri_classification: EXTRACT.meta.classificacao }); // a mesma classificação da lista de produção
const mdicCode = new Map(DB.raw.prepare("SELECT iso3,MIN(mdic_code) code FROM country_mdic_codes GROUP BY iso3").all().map((x) => [x.iso3, x.code]));
const comtradeCode = new Map(DB.raw.prepare("SELECT iso3,comtrade_code FROM countries WHERE comtrade_code IS NOT NULL").all().map((x) => [x.iso3, x.comtrade_code]));
const mdicRows = {};
for (const [iso3, c] of Object.entries(EXTRACT.mdic)) {
  const pais = mdicCode.get(iso3);
  if (!pais) continue;
  for (const [ncm, ym, fob, kg] of c.lines) (mdicRows[ym.slice(0, 4)] ??= []).push(`"${ym.slice(0, 4)}";"${ym.slice(5, 7)}";"${ncm}";"10";"${pais}";"SP";"01";"0817600";${kg};${kg};${fob}`);
}
const clean = (x) => String(x ?? "").replace(/"/g, "'").replace(/;/g, ",");
const ncmLines = Object.entries(EXTRACT.names).map(([ncm, [hs6, pt, en]]) => `"${ncm}";"10";"${hs6}";"${clean(pt)}";"${clean(en)}"`);
const comtrade = {};
for (const [iso3, c] of Object.entries(EXTRACT.comtrade)) {
  const code = comtradeCode.get(iso3);
  if (code == null) continue;
  comtrade[code] = { years: c.years ?? [], rows: c.lines.map(([hs6, year, value]) => rec(code, hs6, year, 76, value)) };
}
const tradeSrc = tradeSources({
  exclusive: true, mdicRows, ncm: ncmLines, comtrade, hs: EXTRACT.meta.subposicoes,
  covered: { mdic: Object.keys(EXTRACT.mdic), comtrade: Object.keys(EXTRACT.comtrade) },
  label: "fora do extrato da base pública (a lista de produção não tinha dado deste país nesta fonte)",
});
console.log(`Extrato público: MDIC ${EXTRACT.meta.cobertura.mdicPaises} países (${EXTRACT.meta.versoes.mdic.join(", ")}); Comtrade ${EXTRACT.meta.cobertura.comtradePaises} países (${EXTRACT.meta.versoes.comtrade.join(", ")}); lido em ${EXTRACT.meta.lidoEm}`);
const tradeDriver = driver(ctx.env, tradeSrc, { get at() { return new Date().toISOString(); } });
ctx.env.MDIC_CHUNK_BYTES = String(4 * 1024 * 1024); // extrato real: pedaços do tamanho da produção
// Como na produção: a fila assíncrona e a rede da rotina são do ambiente (aqui, a fila local e as fontes simuladas).
ctx.env.ASYNC_QUEUE = { sendBatch: async (msgs) => { for (const m of msgs) if (m.body?.type === "trade_job") tradeDriver.queue.push(m.body); }, send: async () => {} };
const previewFetch = globalThis.fetch;
globalThis.fetch = (url, init) => (/^https:\/\/(mdic|comtrade)\.test\//.test(String(url)) ? tradeSrc.fetchImpl(url, init) : previewFetch(url, init));
// O cron da produção roda a cada 5 minutos; aqui, um ciclo a cada 3 segundos (mesmo código, mesmas regras).
let ticking = false;
setInterval(async () => {
  if (ticking) return;
  ticking = true;
  try {
    await tick(ctx.env, "eag-internal", { call: internalCaller(ctx.env, "previa-cron"), trade: tradeDriver.deps });
    // Fila da lista mensal (na produção, a fila assíncrona da Cloudflare): pedidos da prospecção avançam aqui.
    await tradeDriver.sweep();
    await tradeDriver.drain(400);
    // Resumos por país que faltam: a mesma retomada do cron de 5 minutos da produção (lote, lease, cursor, falha registrada).
    await summaryCatchUp(ctx.env, "eag-internal", { batch: 60 });
    // Mercados a investigar: a mesma exploração em segundo plano do cron da produção.
    await exploreTick(ctx.env, "eag-internal");
  } catch (e) {
    console.error("ciclo da prospecção:", e.message);
  } finally {
    ticking = false;
  }
}, 3000);

const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  const r = await worker.fetch(new Request(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: body.length ? body : undefined }), ctx.env);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
});
server.listen(PORT, "127.0.0.1", () => console.log(`${REAL ? "Execução local REAL (fontes reais; banco em memória, isolado da produção)" : "Prévia local (empresas e pessoas fictícias; mercados do extrato público)"} em http://127.0.0.1:${PORT} — commit ${PREVIEW_BUILD.commit}${PREVIEW_BUILD.dirty ? " + alterações locais" : ""}, pid ${PREVIEW_BUILD.pid}, iniciada ${PREVIEW_BUILD.startedAt} — Ctrl+C encerra`));
