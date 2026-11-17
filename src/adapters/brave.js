// Brave Search API (busca web). Só consulta: sem LLM, sem gravação de resultado bruto; quem chama decide o que guardar
// (os termos da Brave condicionam o armazenamento de resultados ao plano — confirmar antes de persistir).
// Estados distintos: "results" (resposta válida com resultados), "empty" (resposta válida sem resultados);
// falha → AdapterError (nunca vira vazio); sem chave → AdapterError("auth", não configurada).
import { AdapterError, fetchJson, httpError } from "./errors.js";

export const BRAVE_ENDPOINT = "https://api.search.brave.com/res/v1/web/search";
const SOURCE = "Brave Search";
// Países com índice regional na Brave (lista publicada na documentação da API; conferida na amostra só para BR, CL, DE,
// ES e IT). Os demais vão como "ALL".
export const BRAVE_COUNTRIES = new Set("AR AU AT BE BR CA CL DK FI FR DE HK IN ID IT JP KR MY MX NL NZ NO CN PL PT PH RU SA ZA ES SE CH TW TR GB US".split(" "));
export const braveCountry = (iso2) => (BRAVE_COUNTRIES.has(String(iso2 ?? "").toUpperCase()) ? String(iso2).toUpperCase() : "ALL");

export async function braveWebSearch({ q, country, searchLang, count = 10 }, { apiKey, fetchImpl = fetch, timeoutMs = 10000 } = {}) {
  if (!apiKey) throw new AdapterError("auth", `${SOURCE}: chave não configurada.`);
  const query = String(q ?? "").trim();
  if (!query || query.length > 400) throw new AdapterError("invalid_request", `${SOURCE}: consulta vazia ou longa demais.`);
  const u = new URL(BRAVE_ENDPOINT);
  u.searchParams.set("q", query);
  u.searchParams.set("count", String(Math.min(20, Math.max(1, count))));
  // País fora da lista aceita pela API vai sem filtro ("ALL"): quem chama avisa que o resultado pode ser de outro país.
  if (country) u.searchParams.set("country", braveCountry(country));
  // A API recusa "pt" (422 na amostra de 22/10): português precisa da variante.
  if (searchLang) u.searchParams.set("search_lang", searchLang === "pt" ? "pt-br" : searchLang);
  u.searchParams.set("safesearch", "moderate");
  const { status, data } = await fetchJson(SOURCE, u, { headers: { Accept: "application/json", "X-Subscription-Token": apiKey } }, fetchImpl, timeoutMs);
  if (status === 402) throw new AdapterError("no_balance", `${SOURCE}: sem crédito ou limite atingido (402).`);
  if (status !== 200) throw httpError(SOURCE, status);
  if (!data || typeof data !== "object") throw new AdapterError("schema", `${SOURCE}: resposta sem corpo.`);
  const raw = data.web?.results;
  if (raw !== undefined && !Array.isArray(raw)) throw new AdapterError("schema", `${SOURCE}: formato inesperado de web.results.`);
  const results = (raw ?? [])
    .map((r) => {
      let host = null;
      try { host = new URL(r.url).hostname.replace(/^www\./, "").toLowerCase(); } catch { /* URL inválida: descartada */ }
      return host ? { title: String(r.title ?? ""), url: String(r.url), description: String(r.description ?? ""), host } : null;
    })
    .filter(Boolean);
  return { state: results.length ? "results" : "empty", results, moreAvailable: data.query?.more_results_available === true };
}

// Classificação determinística do domínio do resultado (sem visitar a página).
const DIRECTORY = /(^|\.)(europages\.[a-z.]+|kompass\.com|alibaba\.com|made-in-china\.com|tradekey\.com|go4worldbusiness\.com|volza\.com|importgenius\.com|panjiva\.com|zauba\.com|dnb\.com|opencorporates\.com|empresite\.eleconomista\.es|lieferanten\.de|fornitori\.it|proveedores\.com|datasur\.com|veritradecorp\.com|contactout\.com|atoka\.io|tradewheel\.com|exporthub\.com|ec21\.com|agriexpo\.online|mfrural\.com\.br|usetorg\.com|ensun\.io|yellowpages\.[a-z.]+|paginasamarillas\.[a-z.]+|gelbeseiten\.de|wlw\.de|cylex\.[a-z.]+|indiamart\.com|exportgenius\.in|tridge\.com|thomasnet\.com|zoominfo\.com|crunchbase\.com|rocketreach\.co|apollo\.io|bloomberg\.com|emis\.com|econodata\.com\.br|casadosdados\.com\.br|cnpj\.biz|solutudo\.com\.br)$/;
const PROHIBITED = /(^|\.)b2brazil\.com(\.br)?$/;
const SOCIAL = /(^|\.)(linkedin\.com|facebook\.com|instagram\.com|x\.com|twitter\.com|youtube\.com|tiktok\.com|xing\.com)$/;
const REFERENCE = /(^|\.)(wikipedia\.org|statista\.com|reddit\.com|quora\.com|medium\.com|prezi\.com|oec\.world|amazon\.[a-z.]+|gov\.[a-z.]+|europa\.eu|fao\.org|usda\.gov|ico\.org|gain\.fas\.usda\.gov)$/;
export function classifyResult(r) {
  // Fonte proibida pela franquia (B2Brazil): nunca vira empresa nem página original; o histórico já gravado continua.
  if (PROHIBITED.test(r.host)) return "prohibited";
  if (/(^|\.)linkedin\.com$/.test(r.host) && /\/in\//.test(r.url)) return "linkedin_profile";
  if (/(^|\.)linkedin\.com$/.test(r.host) && /\/company\//.test(r.url)) return "linkedin_company";
  if (SOCIAL.test(r.host)) return "social";
  if (DIRECTORY.test(r.host)) return "directory";
  if (REFERENCE.test(r.host) || /\.gov(\.|$)|\.gob\.|\.gouv\./.test(r.host)) return "reference";
  if (/news|noticias|nachrichten|journal|magazine|revista|zeitung|giornale/.test(r.host)) return "news";
  return "company_site";
}

// Perfil público cuja linha de título cita a empresa (empresa atual segundo o resultado de busca; a data do perfil é
// desconhecida e o vínculo continua a confirmar). Descrição não basta: costuma listar empregos anteriores.
export function profileCitesCompany(r, companyName) {
  const name = String(companyName ?? "").toLowerCase().trim();
  return name.length >= 3 && classifyResult(r) === "linkedin_profile" && r.title.toLowerCase().includes(name);
}
