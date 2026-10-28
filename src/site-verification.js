// Conferência determinística do site da própria empresa (sem LLM): o Compass abre a página inicial do domínio e até
// duas páginas internas encontradas nela (aviso legal, contato, quem somos) e extrai, por regra fixa:
// país, identificadores oficiais, razão social, atividade do segmento procurado, uso da commodity, declarações de
// compra/importação (com o trecho e a página) e menção ao Brasil. Tudo vem da página original lida pelo Compass;
// nada vem do resultado de busca (título, descrição ou link profundo não são lidos nem guardados).
// Indício nunca vira confirmação: compra, importação do Brasil, vínculo e poder de decisão continuam a confirmar.
import { VOCAB } from "./commodity-vocab.js";
import { roleSignalsFromText } from "./role-signals.js";
import { validCnpj } from "./prospect/site.js";
import { validRut } from "./adapters/discovery.js";
import { publicSiteUrl } from "./public-site-url.js";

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
  const add = (type, id, extra = {}) => { if (id && !out.some((x) => x.type === type && x.id === id)) out.push({ type, id, ...extra }); };
  // Registro de comércio alemão: o número só é único dentro do tribunal. Com o tribunal na fonte, o identificador é
  // "Tribunal Número"; sem ele, o número fica registrado como incompleto e não serve para identidade.
  const COURT = "([A-ZÄÖÜ][a-zäöüß-]+(?:\\s(?:am|an der|im|in der)\\s[A-ZÄÖÜ][\\wäöüß-]+)?(?:\\s\\([A-ZÄÖÜ][\\wäöüß -]+\\))?)";
  const seenHr = new Set();
  for (const m of text.matchAll(new RegExp(`(?:Amtsgericht|Registergericht)[:\\s]+(?:Amtsgericht\\s+)?${COURT}[^A-Za-z0-9]{0,40}?(HR[AB])\\s?(\\d{2,6})\\b`, "g")))
    { add(m[2], `${m[1]} ${m[3]}`, { court: m[1], number: m[3] }); seenHr.add(`${m[2]}${m[3]}`); }
  for (const m of text.matchAll(new RegExp(`\\b(HR[AB])\\s?(\\d{2,6})\\b[\\s,;(]{0,6}(?:beim\\s)?(?:Amtsgericht|Registergericht)[:\\s]+${COURT}`, "g")))
    if (!seenHr.has(`${m[1]}${m[2]}`)) { add(m[1], `${m[3]} ${m[2]}`, { court: m[3], number: m[2] }); seenHr.add(`${m[1]}${m[2]}`); }
  for (const m of text.matchAll(/\b(HR[AB])\s?(\d{2,6})\b/g)) if (!seenHr.has(`${m[1]}${m[2]}`)) { add(m[1], m[2], { court: null, number: m[2], incomplete: true }); seenHr.add(`${m[1]}${m[2]}`); }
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
// ---------- país da ENTIDADE ----------
// Inscrição fiscal (inclusive IVA) pode pertencer a entidade não residente. Não confirma sede.
// Registros nacionais e endereços são conciliados antes de decidir; contradições nunca usam o primeiro item.
const ID_COUNTRY = { RUT: "CL", CNPJ: "BR", HRB: "DE", HRA: "DE" };
const POSTAL = { DE: /\b\d{5}\b/, IT: /\b\d{5}\b/, ES: /\b\d{5}\b/, FR: /\b\d{5}\b/, BR: /\b\d{5}-?\d{3}\b/, NL: /\b\d{4}\s?[A-Z]{2}\b/, AT: /\b\d{4}\b/, CH: /\b\d{4}\b/, PT: /\b\d{4}-\d{3}\b/, PL: /\b\d{2}-\d{3}\b/ };
const LANGS = ["en", "pt", "es", "de", "it", "fr", "nl"];
// Códigos fora do ISO vigente ou agregados (Alemanha Oriental, União Europeia, zona do euro, ONU, desconhecido).
const OBSOLETE = new Set(["DD", "FX", "QO", "EU", "EZ", "UN", "ZZ", "SU", "YU", "CS", "BU", "TP", "ZR", "AN", "XA", "XB"]);
let REGION_NAMES = null;
function regionNames() {
  if (REGION_NAMES) return REGION_NAMES;
  const codes = [];
  for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) codes.push(String.fromCharCode(a, b));
  REGION_NAMES = [];
  for (const l of LANGS) {
    const dn = new Intl.DisplayNames([l], { type: "region", fallback: "none" });
    for (const c of codes.filter((x) => !OBSOLETE.has(x))) { const n = dn.of(c); if (n && n.length >= 4 && !/^[A-Z]{2}$/.test(n)) REGION_NAMES.push([c, n.toLowerCase()]); }
  }
  return REGION_NAMES;
}
export const countriesIn = (text) => {
  const t = ` ${String(text).toLowerCase()} `;
  return [...new Set(regionNames().filter(([, n]) => new RegExp(`[^\\p{L}]${esc(n)}[^\\p{L}]`, "u").test(t)).map(([c]) => c))];
};
export function entityCountry({ pages, iso2, host, legalName, ids }) {
  const evidence = ids.filter((i) => !i.incomplete && ID_COUNTRY[i.type])
    .map((i) => ({ country: ID_COUNTRY[i.type], basis: `registro nacional publicado (${i.type} ${i.id})`, url: i.url ?? null }));
  if (legalName) {
    const p = pages.find((x) => x.url === legalName.url);
    const at = p ? p.text.indexOf(legalName.name) : -1;
    if (at >= 0) {
      // Endereço = do nome até o fim da frase (ponto seguido de espaço), no máximo 220 caracteres: o que vem depois
      // (clientes, entregas, filiais) não conta como endereço da entidade.
      const rest = p.text.slice(at + legalName.name.length, at + legalName.name.length + 220);
      const end = rest.search(/\.\s/);
      const win = legalName.name + (end >= 0 ? rest.slice(0, end) : rest);
      const found = countriesIn(win);
      // País + número solto não são endereço: exigir logradouro, número e formato postal conhecido.
      // Países/formatos não reconhecidos ficam para revisão, sem inferir pelo domínio ou pela inscrição fiscal.
      const street = /(?:straße|strasse|str\.|gasse|platz|weg|allee|kai|\b(?:street|road|avenue|rue|rua|avenida|calle|via|viale|praça|praca)\b)/i.test(win) && /\d/.test(win);
      if (street) for (const c of found) if (POSTAL[c]?.test(win)) evidence.push({ country: c, basis: "endereço da entidade logo depois da razão social", url: p.url });
    }
  }
  const countries = [...new Set(evidence.map((e) => e.country))];
  if (countries.length > 1 || (countries.length === 1 && countries[0] !== iso2))
    return { status: "conflict", basis: `registros ou endereço da entidade exigem conciliação (${countries.sort().join(", ")})`, url: evidence[0]?.url ?? null };
  if (countries.length === 1) return { status: "confirmed", basis: evidence[0].basis, url: evidence[0].url };
  const tld = host?.endsWith(`.${(TLD[iso2] ?? iso2).toLowerCase()}`);
  const mentioned = pages.some((x) => countriesIn(x.text).includes(iso2));
  const tax = ids.some((i) => ["VAT", "PIVA", "CIF"].includes(i.type));
  if (tld || mentioned || tax) return { status: "indicated", basis: [tld ? "domínio do país" : null, mentioned ? "menção ao país no site" : null, tax ? "inscrição fiscal sem confirmação da sede" : null].filter(Boolean).join(" e ") + " (só indício)", url: null };
  return { status: "unconfirmed", basis: "nenhum endereço ou identificador do país encontrado", url: null };
}
const snippet = (text, re) => {
  const m = re.exec(text);
  return m ? text.slice(Math.max(0, m.index - 100), m.index + 140).replace(/\s+/g, " ").trim() : null;
};

// ---------- leitura do site ----------
export const htmlText = (html) => text(html);
const text = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/\s+/g, " ");
const SUB = /href="([^"#]*(impressum|imprint|legal|aviso-legal|mentions|note-legali|kontakt|contact|contatti|contacto|contato|about|ueber-uns|uber-uns|über-uns|chi-siamo|azienda|empresa|nosotros|quienes-somos|quem-somos|institucional|unternehmen)[^"#]*)"/gi;
// Comparação de host explícita: o mesmo nome, sem distinção de maiúsculas e sem UM "www." inicial. Subdomínio, domínio-pai
// ou nome que apenas contém o original são outros hosts.
export const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return null; } };
// Política única de transporte dos leitores de sites corporativos (aviso legal, conciliação, pessoas, canais, papel
// comercial e conferência da busca web). APIs públicas com contrato próprio (BrasilAPI, Receita, diretórios, mapa) não
// passam por aqui.
//  - Executor local (prévia em Node): env.WEB_SITE_FETCH (scripts/lib/public-site-fetch.mjs), que resolve uma vez, recusa
//    endereço não público (IPv4 e IPv6, inclusive mapeados) e conecta ao IP validado. Capacidade "validated_ip".
//  - Worker publicado e qualquer ambiente sem esse transporte (ex.: wrangler dev): nenhum (null). O fetch do Worker resolve
//    o nome de novo e não expõe o IP conectado; a documentação da plataforma não garante a recusa de nome que resolve para
//    endereço privado (o bloqueio documentado é dos sockets TCP). Sem garantia equivalente, a leitura fica indisponível,
//    antes de qualquer requisição, e nunca cai no fetch comum.
//  - deps.siteFetch: transporte passado pelo código (testes, demonstração). Nenhuma rota repassa campo da requisição para cá.
export function siteTransport(env, deps = {}) {
  return deps.siteFetch ?? env?.WEB_SITE_FETCH ?? null;
}
// Capacidade do transporte usada numa leitura, gravada com o resultado: "validated_ip" (IP validado e fixado),
// "simulated" (demonstração, só sites fictícios) ou "unspecified" (transporte sem declaração, ex.: testes).
export const transportCapability = (f) => (f ? f.capability ?? "unspecified" : null);
// Resultado guardado só é reaproveitado se a leitura teve IP validado ou a mesma capacidade do transporte atual. Leitura
// sem capacidade registrada (anterior a esta regra, feita pelo fetch comum) não é reaproveitada: é lida de novo.
export const reusableCapability = (stored, current) => stored === "validated_ip" || (!!stored && stored === current);
// Site registrado sem esquema ("empresa.com.br") é lido como https; o esquema informado é mantido (http é recusado depois).
export const withScheme = (website) => (/^https?:\/\//i.test(String(website ?? "")) ? String(website) : `https://${website}`);
// Mensagem ao usuário (sem jargão): motivo e natureza da pendência. O detalhe técnico fica em docs/OPERACAO.md.
export const NO_SITE_TRANSPORT = "Leitura de sites indisponível neste ambiente: o Compass só abre o site de uma empresa por uma conexão que confere o endereço de destino, e ela não existe aqui. É uma pendência técnica, não ausência de dados.";
export const NO_SITE_TRANSPORT_STATUS = "unavailable_here";
// Leitor seguro de uma página (endereço público, redirecionamento só no mesmo domínio, limite de tamanho), também usado
// pela extração de canais (src/channel-extraction.js).
export async function fetchPage(url, fetchImpl) {
  return get(url, fetchImpl);
}
async function get(url, fetchImpl) {
  // Sem transporte seguro: nenhuma requisição (pendência técnica, src/site-verification.js siteTransport).
  if (!fetchImpl) return { url, status: 0, text: "", html: "", error: NO_SITE_TRANSPORT_STATUS };
  try {
    const home = publicSiteUrl(url);
    let current = home;
    const signal = AbortSignal.timeout(15000);
    for (let n = 0; n <= 3; n++) {
      const r = await fetchImpl(current.href, { redirect: "manual", headers: { "User-Agent": "EAG-Compass/0.3 (conferência pontual do site da própria empresa)", Accept: "text/html" }, signal });
      const final = publicSiteUrl(r.url || current.href);
      if (hostOf(final.href) !== hostOf(home.href)) throw Object.assign(new Error("Entidade alterada pelo redirecionamento"), { code: "unsafe_site_url" });
      if ([301, 302, 303, 307, 308].includes(r.status)) {
        await r.body?.cancel();
        current = publicSiteUrl(new URL(r.headers.get("location") ?? "", current).href);
        if (hostOf(current.href) !== hostOf(home.href)) throw Object.assign(new Error("Redirecionamento externo"), { code: "unsafe_site_url" });
        continue;
      }
      const contentType = r.headers.get("content-type");
      if (!r.ok || (contentType && !/^(?:text\/(?:html|plain)|application\/xhtml\+xml)\b/i.test(contentType))) {
        await r.body?.cancel();
        return { url: final.href, status: r.status, text: "", html: "" };
      }
      let size = 0, html = "";
      const reader = r.body?.getReader(), decoder = new TextDecoder();
      if (reader) try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 600000) throw Object.assign(new Error("Página excede o limite"), { code: "site_too_large" });
          html += decoder.decode(value, { stream: true });
        }
        html += decoder.decode();
      } finally { await reader.cancel().catch(() => {}); }
      return { url: final.href, status: r.status, text: text(html), html };
    }
    throw Object.assign(new Error("Redirecionamentos demais"), { code: "site_redirect_limit" });
  } catch (e) {
    return { url, status: 0, text: "", html: "", error: String(e?.code ?? e?.cause?.code ?? e?.name ?? "erro") };
  }
}
// origin = https://domínio/ (só a página inicial e links internos dela; nunca o link profundo do resultado de busca).
export async function readSite(origin, fetchImpl, { subpages = 2 } = {}) {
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
    country: reach ? entityCountry({ pages, iso2, host, legalName: nameAt, ids }) : null,
    ids, legalName: nameAt,
    activity, use,
    purchase: reach ? find(r.buy) : null, import: reach ? find(r.import) : null,
    brazil: reach ? !!find(r.brazil) : false,
    coop: reach && r.coop.test(all), nonBuyer: reach && r.nonBuyer.test(`${host} ${all.slice(0, 3000)}`) && !activity,
    // Papel comercial por frase (src/role-signals.js), com a página de cada trecho; a razão social lida não classifica.
    roleSignals: reach ? pages.flatMap((p) => roleSignalsFromText(p.text, { commodity, names: [nameAt?.name].filter(Boolean) }).map((sg) => ({ ...sg, url: p.url }))) : [],
  };
}
