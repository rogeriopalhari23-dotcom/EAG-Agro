// Adaptador da Brave Search: estados distintos, sem rede (fetch simulado).
import test from "node:test";
import assert from "node:assert/strict";
import { braveWebSearch, classifyResult, profileCitesCompany } from "../src/adapters/brave.js";
import { AdapterError } from "../src/adapters/errors.js";

const reply = (status, body) => async (url, init) => {
  reply.last = { url: String(url), init };
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
};

test("resposta com resultados, parâmetros de país/idioma e chave só no cabeçalho", async () => {
  const f = reply(200, { query: { more_results_available: true }, web: { results: [{ title: "Rösterei Beispiel", url: "https://www.beispiel.invalid/kontakt", description: "Rohkaffee" }, { title: "sem url", url: "nada" }] } });
  const r = await braveWebSearch({ q: "Rohkaffee Import", country: "de", searchLang: "de", count: 50 }, { apiKey: "k-teste", fetchImpl: f });
  assert.equal(r.state, "results");
  assert.equal(r.results.length, 1, "URL inválida descartada");
  assert.equal(r.results[0].host, "beispiel.invalid");
  assert.equal(r.moreAvailable, true);
  const u = new URL(reply.last.url);
  assert.equal(u.searchParams.get("country"), "DE");
  assert.equal(u.searchParams.get("count"), "20", "máximo da API");
  assert.ok(!reply.last.url.includes("k-teste"), "chave nunca na URL");
  assert.equal(reply.last.init.headers["X-Subscription-Token"], "k-teste");
});

test("resposta válida sem resultados é 'empty'; falhas viram erro, nunca vazio", async () => {
  assert.equal((await braveWebSearch({ q: "x" }, { apiKey: "k", fetchImpl: reply(200, { web: { results: [] } }) })).state, "empty");
  assert.equal((await braveWebSearch({ q: "x" }, { apiKey: "k", fetchImpl: reply(200, { query: {} }) })).state, "empty");
  for (const [status, kind] of [[401, "auth"], [402, "no_balance"], [429, "temporary"], [503, "temporary"], [422, "invalid_request"]])
    await assert.rejects(braveWebSearch({ q: "x" }, { apiKey: "k", fetchImpl: reply(status, {}) }), (e) => e instanceof AdapterError && e.kind === kind, String(status));
  await assert.rejects(braveWebSearch({ q: "x" }, { apiKey: "k", fetchImpl: reply(200, "<html>desafio</html>") }), (e) => e.kind === "temporary");
  await assert.rejects(braveWebSearch({ q: "x" }, { apiKey: "k", fetchImpl: reply(200, { web: { results: "?" } }) }), (e) => e.kind === "schema");
  await assert.rejects(braveWebSearch({ q: "x" }, { apiKey: "k", fetchImpl: async () => { throw new TypeError("rede"); } }), (e) => e.kind === "temporary");
});

test("sem chave: não consulta e informa não configurada", async () => {
  let called = false;
  await assert.rejects(braveWebSearch({ q: "x" }, { fetchImpl: async () => { called = true; } }), (e) => e.kind === "auth" && /não configurada/.test(e.message));
  assert.equal(called, false);
});

test("classificação do domínio separa site corporativo, diretório, perfil e empresa no LinkedIn", () => {
  const c = (url) => classifyResult({ url, host: new URL(url).hostname.replace(/^www\./, "") });
  assert.equal(c("https://www.linkedin.com/in/fulano"), "linkedin_profile");
  assert.equal(c("https://de.linkedin.com/company/beispiel"), "linkedin_company");
  assert.equal(c("https://www.europages.de/x"), "directory");
  assert.equal(c("https://es.wikipedia.org/wiki/Maíz"), "reference");
  assert.equal(c("https://www.mapa.gov.br/x"), "reference");
  assert.equal(c("https://www.torrefazione-esempio.it/"), "company_site");
});

test("português vai como pt-br (a API recusa 'pt'); perfil só conta quando o título cita a empresa", async () => {
  await braveWebSearch({ q: "fábrica de ração milho", country: "BR", searchLang: "pt" }, { apiKey: "k", fetchImpl: reply(200, { web: { results: [] } }) });
  assert.equal(new URL(reply.last.url).searchParams.get("search_lang"), "pt-br");
  const p = (title, description = "") => ({ url: "https://www.linkedin.com/in/x", host: "linkedin.com", title, description });
  assert.equal(profileCitesCompany(p("Fulano - Green Coffee Trader at Kaffeehandel Beispiel"), "Beispiel"), true);
  assert.equal(profileCitesCompany(p("Fulano - Outra Empresa", "Experiência: Beispiel"), "Beispiel"), false, "emprego anterior na descrição não conta");
  assert.equal(profileCitesCompany({ ...p("Beispiel"), url: "https://www.linkedin.com/company/beispiel" }, "Beispiel"), false);
  assert.equal(classifyResult({ url: "https://www.mfrural.com.br/x", host: "mfrural.com.br" }), "directory");
});
