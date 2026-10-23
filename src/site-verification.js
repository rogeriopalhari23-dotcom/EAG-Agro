// Conferência determinística do site da própria empresa (sem LLM): o Compass abre a página inicial do domínio e até
// duas páginas internas encontradas nela (aviso legal, contato, quem somos) e extrai, por regra fixa:
// país, identificadores oficiais, razão social, atividade do segmento procurado, uso da commodity, declarações de
// compra/importação (com o trecho e a página) e menção ao Brasil. Tudo vem da página original lida pelo Compass;
// nada vem do resultado de busca (título, descrição ou link profundo não são lidos nem guardados).
// Indício nunca vira confirmação: compra, importação do Brasil, vínculo e poder de decisão continuam a confirmar.
import { VOCAB } from "./commodity-vocab.js";
import { validCnpj } from "./prospect/site.js";
import { validRut } from "./adapters/discovery.js";

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const words = (phrases) => [...new Set(phrases.flatMap((p) => String(p).toLowerCase().split(/[\s,]+/)).filter((w) => w.length >= 4 && !STOP.has(w)))];
const STOP = new Set(["para", "pour", "with", "from", "verde", "vert", "groene", "green", "industrial"]);
const anyOf = (list) => (list.length ? new RegExp(list.map(esc).join("|"), "i") : /$^/);

// Vocabulário multilíngue, igual para o Compass e para a comparação reproduzível.
export function rulesFor(commodity) {
  const family = VOCAB.FAMILY[commodity];
  if (!family) throw new Error(`Commodity sem vocabulário: ${commodity}`);
  return {
    activity: anyOf(words(Object.values(VOCAB.USER[family]))),
    use: anyOf(words(Object.values(VOCAB.GOODS[commodity]))),
    buy: /wir (kaufen|beziehen|importieren)|einkauf (de[sr]|von|unsere)|beschaffung|direct trade|direktimport|direkthandel|compramos|importamos|acquistiamo|importiamo|approvvigion|nous achetons|nous importons|sourcing|we (buy|source|import)|compra (de|e venda de) (grãos|milho|cereal)/i,
    import: /\bimport(ieren|iert|eur|haus|iamo|atore|atori|azione|ateur|ateurs|adora|ador|amos|ação|ers?|ing)\b|direktimport/i,
    trader: /handel(shaus)?\b|händler|trading|merchant|importador|importadora|importatore|importateur|distribuidor|grossista|mayorista|großhandel|négoce|négociant|comercializa/i,
    coop: /cooperativa|genossenschaft|\beG\b|coopérative|coop\b/i,
    brazil: /brasil|brazil|brasilien|brasile|brésil/i,
    nonBuyer: /forum|magazin|blog|news|noticia|notícia|revista|maschinen|equipamentos|equipos|maquinaria|machinery|logistik|logística|spedition/i,
  };
}
const TLD = { GB: "uk" };
// País pelo domínio de topo ou pelo nome do país em vários idiomas (Intl, sem lista própria).
export function countryOk(iso2, host, text) {
  if (host.endsWith(`.${(TLD[iso2] ?? iso2).toLowerCase()}`)) return true;
  const names = ["en", "pt", "es", "de", "it", "fr"].map((l) => { try { return new Intl.DisplayNames([l], { type: "region" }).of(iso2); } catch { return null; } }).filter(Boolean);
  return anyOf([...new Set(names)].map((n) => n.toLowerCase())).test(text);
}
const ID_ANY = /\b(HR[AB])\s?\d{2,6}\b|\b[A-Z]{2}\s?\d{8,12}\b|p\.?\s?iva[^0-9]{0,12}\d{11}|\b(CIF|NIF)[^A-Z0-9]{0,6}[A-Z]-?\d{7}[0-9A-Z]\b|\b\d{1,2}\.\d{3}\.\d{3}-[\dkK]\b|\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/i;
export function signals({ iso2, commodity, host, text, names = [] }) {
  const r = rulesFor(commodity);
  if (text.trim().length <= 200) return { reach: false };
  const head = `${host} ${names.join(" ")} ${text.slice(0, 3000)}`;
  return {
    reach: true, country: countryOk(iso2, host, text), officialId: text.match(ID_ANY)?.[0]?.replace(/\s/g, "") ?? null,
    activity: r.activity.test(text), use: r.use.test(text), buy: r.buy.test(text), import: r.import.test(text),
    trader: r.trader.test(text), coop: r.coop.test(text), brazil: r.brazil.test(text), nonBuyer: r.nonBuyer.test(head),
  };
}

// Identificadores oficiais publicados no site (tipo + número), com validação de dígitos onde há regra pública.
export function officialIds(text) {
  const out = [];
  const add = (type, id) => { if (id && !out.some((x) => x.type === type && x.id === id)) out.push({ type, id }); };
  for (const m of text.matchAll(/\b(HR[AB])\s?(\d{2,6})\b/g)) add(m[1], m[2]);
  for (const m of text.matchAll(/(?:USt-?Id(?:Nr)?\.?|VAT(?: (?:no|number|id))?\.?|Umsatzsteuer-?Identifikationsnummer|TVA intracommunautaire|BTW(?:-nummer)?)[^A-Z0-9]{0,30}([A-Z]{2}\s?[0-9A-Z]{8,12})\b/gi)) add("VAT", m[1].replace(/\s/g, "").toUpperCase());
  for (const m of text.matchAll(/p(?:artita)?\.?\s?iva[^0-9]{0,12}(?:IT)?\s?(\d{11})\b/gi)) add("PIVA", m[1]);
  for (const m of text.matchAll(/\b(?:CIF|NIF)[^A-Z0-9]{0,6}([A-HJ-NP-SUVW]-?\d{7}[0-9A-J])\b/gi)) add("CIF", m[1].replace("-", "").toUpperCase());
  for (const m of text.matchAll(/\bRUT[^0-9]{0,6}(\d{1,2}\.?\d{3}\.?\d{3}-[\dkK])\b/gi)) if (validRut(m[1])) add("RUT", m[1].replace(/\./g, "").toUpperCase());
  for (const m of text.matchAll(/\b(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})\b/g)) if (validCnpj(m[1])) add("CNPJ", m[1].replace(/\D/g, ""));
  return out;
}
// Razão social pela forma jurídica escrita na página (a mais frequente; empate = a primeira). Sem forma jurídica: nulo.
const FORM = "GmbH(?: & Co\\.? KG)?|AG|KG|e\\.K\\.|eG|S\\.r\\.l\\.|Srl|S\\.p\\.A\\.|SpA|S\\.A\\.U?\\.?|S\\.L\\.U?\\.?|SAS|SARL|Ltda\\.?|LTDA|Ltd\\.?|LLC|Inc\\.|B\\.V\\.|N\\.V\\.|SpA\\.?|EIRELI";
const NAME = new RegExp(`(?:^|[\\s>©:|,])((?:[A-ZÀ-Ý0-9][\\wÀ-ÿ&.'’+-]*\\s){0,5}[A-ZÀ-Ý0-9][\\wÀ-ÿ&.'’+-]*\\s(?:${FORM}))(?=[\\s,.;)|]|$)`, "g");
export function legalName(text) {
  const count = new Map();
  for (const m of text.matchAll(NAME)) {
    // Palavras de menu, artigo ou aviso coladas antes do nome saem; o nome continua.
    const n = m[1].replace(/\s+/g, " ").trim().replace(/^(?:(?:Die|Der|Das|The|La|Le|El|Il|Copyright|Impressum|Imprint|Kontakt|Contact|Home|Start|Startseite|Inicio|Início|Willkommen|Welcome|bei|von|by)\s+)+/i, "");
    if (n.length < 5 || !/\s/.test(n)) continue;
    count.set(n, (count.get(n) ?? 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
const snippet = (text, re) => {
  const m = re.exec(text);
  return m ? text.slice(Math.max(0, m.index - 100), m.index + 140).replace(/\s+/g, " ").trim() : null;
};

// ---------- leitura do site ----------
const text = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/\s+/g, " ");
const SUB = /href="([^"#]*(impressum|imprint|legal|aviso-legal|mentions|note-legali|kontakt|contact|contatti|contacto|contato|about|ueber-uns|uber-uns|über-uns|chi-siamo|azienda|empresa|nosotros|quienes-somos|quem-somos|institucional|unternehmen)[^"#]*)"/gi;
export const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return null; } };
async function get(url, fetchImpl) {
  try {
    const r = await fetchImpl(url, { redirect: "follow", headers: { "User-Agent": "EAG-Compass/0.3 (conferência pontual do site da própria empresa)", Accept: "text/html" }, signal: AbortSignal.timeout(15000) });
    const html = r.ok ? (await r.text()).slice(0, 600000) : "";
    return { url: r.url || url, status: r.status, text: text(html), html };
  } catch (e) {
    return { url, status: 0, text: "", html: "", error: String(e?.cause?.code ?? e?.name ?? "erro") };
  }
}
// origin = https://domínio/ (só a página inicial e links internos dela; nunca o link profundo do resultado de busca).
export async function readSite(origin, fetchImpl = fetch, { subpages = 2 } = {}) {
  const home = await get(origin, fetchImpl);
  const pages = [home];
  const host = hostOf(origin);
  const seen = new Set([home.url]);
  for (const m of home.html.matchAll(SUB)) {
    if (pages.length > subpages) break;
    let u;
    try { u = new URL(m[1], home.url).toString(); } catch { continue; }
    if (hostOf(u) !== host || seen.has(u)) continue;
    seen.add(u);
    pages.push(await get(u, fetchImpl));
  }
  return pages.map(({ html, ...p }) => p);
}

// Conferência de uma candidata para um segmento: o que a página original mostra, com a página de cada dado.
// segment = { role, match } (src/commodity-vocab.js). Resultado só em memória até o registro.
export function verifyPages({ pages, iso2, commodity, segment }) {
  const host = hostOf(pages[0]?.url ?? "");
  const all = pages.map((p) => p.text).join(" \n ");
  const r = rulesFor(commodity);
  const reach = all.trim().length > 200;
  const find = (re) => { for (const p of pages) { const q = snippet(p.text, re); if (q) return { quote: q, url: p.url }; } return null; };
  const ids = [];
  for (const p of pages) for (const id of officialIds(p.text)) if (!ids.some((x) => x.type === id.type && x.id === id.id)) ids.push({ ...id, url: p.url });
  const nameAt = pages.map((p) => ({ name: legalName(p.text), url: p.url })).find((x) => x.name) ?? null;
  const actRe = segment.role === "trader" ? r.trader : segment.match ?? r.activity;
  const activity = reach ? find(actRe) : null;
  const use = reach ? find(r.use) : null;
  return {
    reach, host, pages: pages.map((p) => ({ url: p.url, status: p.status, error: p.error ?? null })),
    country: reach ? countryOk(iso2, host ?? "", all) : null,
    ids, legalName: nameAt,
    activity, use,
    purchase: reach ? find(r.buy) : null, import: reach ? find(r.import) : null,
    brazil: reach ? !!find(r.brazil) : false,
    coop: reach && r.coop.test(all), nonBuyer: reach && r.nonBuyer.test(`${host} ${all.slice(0, 3000)}`) && !activity,
  };
}
