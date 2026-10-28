// Responsáveis por compras no site oficial da empresa (2026-10-27). Regra fixa, sem LLM, igual para qualquer país:
// a pessoa só é extraída quando um CARGO aparece junto do nome (mesma linha ou linha vizinha) em página do próprio
// domínio — nome solto, assinatura de blog ou depoimento não contam. Cada pessoa sai com dimensões separadas:
//   - identidade e correspondência com a empresa (fonte própria = página do domínio oficial);
//   - vínculo (atual na data da página; "ex-", "former", "bis 2021" → indício de vínculo encerrado);
//   - cargo normalizado e função (compras, matérias-primas, importação, categoria, direção, representante legal, outra);
//   - relação com a commodity (declarada na própria linha, outra categoria, matérias-primas sem a commodity, ou não
//     informada) — trabalhar em compras não prova responsabilidade pela commodity;
//   - contato profissional publicado junto da pessoa (e-mail com o nome dela; nunca o geral; nunca deduzido).
// Cargo e explicações saem em português (com inglês e espanhol); o texto original fica só como fonte, não como rótulo.
import { fetchPage, htmlText, NO_SITE_TRANSPORT, NO_SITE_TRANSPORT_STATUS } from "./site-verification.js";
import { detectObjections } from "./contact-objection.js";
import { robotsAllows } from "./adapters/people.js";
import { VOCAB } from "./commodity-vocab.js";

export const FUNCTIONS = {
  purchasing_head: { pt: "gerente de compras", en: "purchasing manager", es: "jefe de compras", purchasing: true },
  purchasing: { pt: "compras", en: "purchasing", es: "compras", purchasing: true },
  // Em trading, quem negocia a commodity (compra na origem e vende) é pertinente à compra.
  // Cargo de trader sustenta atuação comercial com a commodity; não diz se a pessoa compra, vende ou faz os dois
  // (revisão de 2026-10-27): responsabilidade por compras fica não confirmada até haver fundamento explícito.
  trader: { pt: "trader (atuação comercial com a commodity; compra não confirmada)", en: "trader (commercial role in the commodity; purchasing not confirmed)", es: "trader (actuación comercial con la commodity; compra no confirmada)", purchasing: false, commercial: true },
  raw_materials: { pt: "compras de matérias-primas", en: "raw materials purchasing", es: "compras de materias primas", purchasing: true },
  import: { pt: "importação", en: "import", es: "importación", purchasing: true },
  category: { pt: "gestão de categoria", en: "category management", es: "gestión de categoría", purchasing: true },
  executive: { pt: "direção ou propriedade", en: "management or ownership", es: "dirección o propiedad", purchasing: false },
  legal_rep: { pt: "representante legal", en: "legal representative", es: "representante legal", purchasing: false },
  other: { pt: "outra área (não compras)", en: "other area (not purchasing)", es: "otra área (no compras)", purchasing: false },
};
// Ordem importa: o mais específico primeiro. Termos em vários idiomas; nunca mostrados ao usuário.
const PURCH = "ein- und verkauf|einkauf\\w*|eink(ä|ae)ufer\\w*|beschaffung|purchas\\w*|procurement|buyer|sourcing|acquisti|acquirente|approvvigionament\\w*|compras?|comprador\\w*|suprimentos|abastecimiento|aprovisionamiento|adquisiciones|achats?|acheteu\\w*|approvisionnement|inkoop|inkoper";
const TITLE_RULES = [
  ["raw_materials", new RegExp(`(rohstoff|raw material|materie prime|materias primas|mat(é|e)rias-primas|mati(è|e)res premi(è|e)res|grondstof)[^,;|]{0,30}(${PURCH})|(${PURCH})[^,;|]{0,30}(rohstoff|raw material|materie prime|materias primas|mat(é|e)rias-primas|mati(è|e)res premi(è|e)res|grondstof)`, "i")],
  ["purchasing_head", new RegExp(`(leiter\\w*|leitung|head|director|direttore|direttrice|responsabile|jefe|jefa|gerente|manager|chef|responsable|diretor\\w*|coordinat\\w*|hoofd)[^,;|]{0,25}(${PURCH})|(${PURCH})[^,;|]{0,12}(leiter\\w*|leitung|manager|director|direttore|responsabile|gerente)`, "i")],
  ["category", /category manag\w*|kategoriemanag\w*|category buyer|gestione categoria|gestión de categor\w*|gestão de categoria/i],
  ["import", /\b(import\w*|importação|importazione|importación)\b/i],
  ["trader", /\b(\w+-)?trader\b|\btrading desk\b|rohkaffeeh(ä|ae)ndler\w*|\bh(ä|ae)ndler(in)?\b|\bcommodity trader\b|\bnegociante\b|\btrader de\b/i],
  ["purchasing", new RegExp(`\\b(${PURCH})\\b|\\bgreen coffee buyer|\\bgrain buyer|\\bcoffee buyer`, "i")],
  ["legal_rep", /vertreten durch|vertretungsberechtigt|legal representative|representante legal|rappresentante legale|repr(é|e)sentant l(é|e)gal/i],
  ["executive", /gesch(ä|ae)ftsf(ü|ue)hr\w*|gesch(ä|ae)ftsleitung|inhaber\w*|vorstand|managing director|\bceo\b|\bcoo\b|\bowner\b|founder|co-founder|amministratore\w*|titolare|propriet(á|a)rio|propriet(à|a)ri[oa]|fundador\w*|fondat\w*|director general|direttore generale|diretor-geral|diretor geral|g(é|e)rant|pr(é|e)sident\w*|\bs(ó|o)ci[oa]\b|socio-gerente|socio gerente|partner|directeur g(é|e)n(é|e)ral|eigenaar|directeur/i],
  ["other", /\b(it|edv|informatik|marketing|vertrieb|verkauf|sales|vendas|ventas|vendite|ventes|hr|personal\w*|recursos humanos|risorse umane|buchhaltung|finan\w*|contabil\w*|qualit\w*|logisti\w*|produktion|produzione|producción|produção|r(ö|oe)stmeister|barista|kundenservice|customer service|presse|press|social media|design|grafik|verwaltung|administra\w*|assistent\w*|azubi|trainee)\b/i],
];
// Categoria de compras que NÃO é a commodity (compras de informática não comprovam compras de milho).
const OTHER_CATEGORY = /\b(it|edv|informatik|software|hardware|verpackung\w*|packaging|imballagg\w*|embalage\w*|envases|energie|energy|energia|indirekt\w*|indirect\w*|mro|technik|technical|ersatzteil\w*|spare parts|maschinen|machinery|facility|marketing|logistik|logistics|transport\w*|fuhrpark|fleet|büro|office supplies)\b/i;
const RAW = /rohstoff|raw material|materie prime|materias primas|mat(é|e)rias-primas|mati(è|e)res premi(è|e)res|grondstof/i;
// Nome da commodity em vários idiomas (vocabulário de busca + nomes comuns).
const COMMODITY_NAMES = {
  coffee: ["rohkaffee", "kaffee", "coffee", "caffè", "caffe", "café", "koffie"],
  corn: ["mais", "maize", "corn", "milho", "maíz", "maïs", "getreide", "grain", "cereali", "cereales", "grãos", "granos"],
  sorghum: ["sorghum", "sorgo", "hirse", "grain", "getreide", "cereali", "cereales", "grãos"],
  soy: ["soja", "soy", "soybean", "oilseed", "ölsaat"],
  sugar: ["zucker", "sugar", "açúcar", "azúcar", "sucre", "zucchero"],
  wheat: ["weizen", "wheat", "trigo", "blé", "frumento", "grain", "getreide"],
};
const commodityRe = (commodity) => {
  const goods = Object.values(VOCAB.GOODS[commodity] ?? {}).flatMap((p) => String(p).toLowerCase().split(/[\s,]+/)).filter((w) => w.length >= 4 && !["verde", "vert", "green", "groene"].includes(w));
  const list = [...new Set([...goods, ...(COMMODITY_NAMES[commodity] ?? [])])];
  return list.length ? new RegExp(`(^|[^\\p{L}])(${list.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "iu") : null;
};
const ENDED = /\b(ehemalig\w*|former\w*|formerly|ex-|ex |bis 20\d\d|until 20\d\d|fino al 20\d\d|hasta 20\d\d|até 20\d\d|retired|im ruhestand|pensionat\w*|jubilad\w*|aposentad\w*|left the company|nicht mehr)/i;

// Cargo publicado → função, cargo em português e se é de compras. Sem regra: função não confirmada.
export function normalizeTitle(raw) {
  const t = String(raw ?? "").trim();
  if (!t) return { function: null, pt: null, en: null, es: null, purchasing: false, confirmed: false };
  const hit = TITLE_RULES.find(([, re]) => re.test(t));
  if (!hit) return { function: null, pt: "cargo publicado na fonte sem tradução segura (função não confirmada)", en: "published title, no safe translation (function not confirmed)", es: "cargo publicado sin traducción segura (función no confirmada)", purchasing: false, confirmed: false };
  const f = FUNCTIONS[hit[0]];
  return { function: hit[0], pt: f.pt, en: f.en, es: f.es, purchasing: f.purchasing, commercial: !!f.commercial, confirmed: true };
}
// Relação com a commodity a partir do cargo e da linha (nunca de outra commodity).
export function commodityScope(text, commodity, fn) {
  const t = String(text ?? "");
  const commercialOnly = !FUNCTIONS[fn]?.purchasing && (FUNCTIONS[fn]?.commercial || fn === "commercial");
  if (!FUNCTIONS[fn]?.purchasing && !commercialOnly) return { scope: "not_purchasing", pt: "sem função de compras comprovada" };
  if (commodity && commodityRe(commodity)?.test(t)) return { scope: "declared", pt: commercialOnly ? "atuação comercial com esta commodity declarada na fonte" : "compras desta commodity declaradas na fonte" };
  if (OTHER_CATEGORY.test(t)) return { scope: "other_category", pt: "compras de outra categoria (não desta commodity)" };
  for (const [other, names] of Object.entries(COMMODITY_NAMES)) if (other !== commodity && commodityRe(other)?.test(t) && !(commodity && commodityRe(commodity)?.test(t))) return { scope: "other_commodity", pt: `compras de outra commodity (${other})`, commodity: other };
  if (RAW.test(t) || fn === "raw_materials") return { scope: "raw_materials", pt: "compras de matérias-primas, sem citar esta commodity (indício)" };
  return { scope: "unknown", pt: "compras sem categoria informada (alcance da commodity desconhecido)" };
}

const decode = (s) => s.replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&[a-z]+;/g, " ");
export const htmlLines = (html) => decode(String(html ?? "").replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, " ").replace(/<a[^>]*href=["']mailto:([^"'?]+)[^>]*>/gi, " $1 ").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h\d|td|tr|span|strong|b|dt|dd|figcaption|article|section)>/gi, "\n").replace(/<[^>]+>/g, " "))
  .split("\n").map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
const NAME_WORD = /^(?:\p{Lu}[\p{Ll}'’-]+(?:-\p{Lu}[\p{Ll}'’-]+)?|\p{Lu}\.)$/u;
const PARTICLE = /^(von|van|der|den|de|da|di|del|della|dos|das|du|le|la|zu|y|e)$/i;
const NOT_NAME = /^(gmbh|ag|kg|srl|s\.r\.l\.|spa|s\.l\.|sl|sa|ltda|team|unser\w*|our|kontakt|contact\w*|contatti|contacto|einkauf|purchasing|compras|acquisti|impressum|imprint|aviso|legal|privacy|datenschutz|home|news|shop|kaffee|coffee|caffè|café|rösterei|torrefazione|tostadero|herr|frau|dr\.?|prof\.?|mr\.?|mrs\.?|ms\.?|sig\.?|sr\.?|sra\.?|dott\.?|ing\.?|dipl\.?\S*|mag\.?|geschäftsführer\w*|inhaber\w*|leiter\w*|head|manager|director|direttore|responsabile|jefe|gerente|ceo|founder|team|telefon|tel\.?|fax|e-mail|email|mail|montag|dienstag|lunedì|lunes|segunda)$/i;
const HONORIFIC = /^(herr|frau|dr\.?|prof\.?|mr\.?|mrs\.?|ms\.?|sig\.?|sig\.ra|sr\.?|sra\.?|dott\.?|dott\.ssa|ing\.?|dipl\.?-?\S*|mag\.?|don|doña)\s+/i;
// Nome de pessoa: 2 a 4 palavras com inicial maiúscula (partículas permitidas), sem termos de empresa ou de cargo.
export function asPersonName(s) {
  let t = String(s ?? "").replace(/[:|–—,;()].*$/, "").trim();
  while (HONORIFIC.test(t)) t = t.replace(HONORIFIC, "");
  const w = t.split(/\s+/).filter(Boolean);
  if (w.length < 2 || w.length > 5) return null;
  const core = w.filter((x) => !PARTICLE.test(x));
  if (core.length < 2 || core.length > 4) return null;
  if (!core.every((x) => NAME_WORD.test(x) && !NOT_NAME.test(x))) return null;
  if (!NAME_WORD.test(w[0]) || PARTICLE.test(w[w.length - 1])) return null;
  return t;
}

// Uma página → pessoas com cargo junto. page = { url, html }; siteHost para o e-mail pessoal do próprio domínio.
export function extractPeople(page, { siteHost, commodity }) {
  const ls = htmlLines(page.html);
  const lang = (/<html[^>]*\blang=["']?([a-z]{2})/i.exec(page.html ?? "")?.[1] ?? null)?.toLowerCase() ?? null;
  const out = new Map();
  const titleOf = (x) => (TITLE_RULES.some(([, re]) => re.test(x)) ? x : null);
  for (let i = 0; i < ls.length; i++) {
    const line = ls[i];
    // "Cargo: Nome" | "Nome – Cargo" | "Nome, Cargo" | "Nome" na linha e cargo na linha seguinte (grade de equipe).
    const cands = [];
    const m1 = /^([^:]{3,60}):\s*(.+)$/.exec(line);
    if (m1 && titleOf(m1[1])) cands.push({ name: asPersonName(m1[2]), title: m1[1] });
    const m2 = /^(.{4,60}?)\s*(?:[–—-]|,|\|)\s*(.{3,80})$/.exec(line);
    if (m2 && titleOf(m2[2])) cands.push({ name: asPersonName(m2[1]), title: m2[2] });
    if (asPersonName(line) && asPersonName(line) === line.replace(HONORIFIC, "").trim()) {
      const next = ls[i + 1] ?? "";
      if (titleOf(next) && next.length <= 90 && !asPersonName(next)) cands.push({ name: asPersonName(line), title: next });
    }
    for (const c of cands.filter((x) => x.name)) {
      // Bloco da pessoa: a linha, a anterior e até 4 seguintes, parando no próximo nome de pessoa (outra entrada).
      const after = [];
      for (let k = i + 1; k <= i + 4 && k < ls.length; k++) {
        if (k > i + 1 && asPersonName(ls[k]) && asPersonName(ls[k]) === ls[k].replace(HONORIFIC, "").trim()) break;
        after.push(ls[k]);
      }
      const block = [m1 || m2 ? ls[i - 1] ?? "" : "", line, ...after].join(" \n ");
      const key = c.name.toLowerCase();
      if (out.has(key)) continue;
      const norm = normalizeTitle(c.title);
      // E-mail da pessoa = o publicado na ENTRADA dela (linha do nome e as seguintes, até o próximo nome); o nome no
      // endereço não basta, e endereço sem o nome vale quando a entrada o associa. Caixa geral ou do setor (info@,
      // compras@) continua canal da empresa/setor. Outro domínio ou nome de outra pessoa no endereço: conferir.
      const parts = c.name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().split(/\s+/).filter((p) => p.length >= 3 && !PARTICLE.test(p));
      const entry = [line, ...after].join(" \n ");
      let email = null, emailNote = null, sectorEmail = null;
      for (const e of entry.matchAll(/([a-z0-9][a-z0-9._%+-]{0,63})@([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi)) {
        const local = e[1].toLowerCase(), dom = e[2].toLowerCase();
        if (SHARED_LOCAL.test(local.replace(/[._-]+/g, " "))) { sectorEmail ??= `${local}@${dom}`; continue; }
        const own = dom === siteHost || dom.endsWith(`.${siteHost}`) || siteHost.endsWith(`.${dom}`);
        const named = parts.some((p) => local.includes(p));
        email = `${local}@${dom}`;
        if (!own) emailNote = "e-mail publicado na entrada da pessoa, mas em outro domínio: associação ambígua (conferir)";
        else if (!named && PERSONAL_LOCAL.test(local)) emailNote = "e-mail na entrada da pessoa com o nome de outra pessoa no endereço: associação ambígua (conferir)";
        break;
      }
      const phone = /(tel(?:efon|éfono|efone|ephone)?\.?|phone|fon|t\.)\s*:?\s*(\+?\(?\d[\d\s().\/-]{5,22}\d)/i.exec(block)?.[2]?.replace(/[^\d+]/g, "") ?? null;
      out.set(key, {
        name: c.name, titleRaw: c.title.slice(0, 120), context: `${c.title} ${line}`.slice(0, 300), title: norm, ended: ENDED.test(`${c.title} ${line}`),
        ...bioFlags(bioOf(after, c.title), norm.function),
        scope: commodityScope(`${c.title} ${line}`, commodity, norm.function),
        email, emailNote, sectorEmail, phone, url: page.url, lang,
      });
    }
  }
  return [...out.values()];
}

// Descrição curta da pessoa na página (as linhas depois do cargo, sem contato): só serve de indício.
// Descrição da pessoa (as linhas depois do cargo, sem contato):
//  - responsabilidade atual de comprar, dita na fonte ("verantwortlich für den Einkauf", "responsible for purchasing",
//    "responsável pelas compras", "se encarga de las compras", "è responsabile degli acquisti") → sustentada;
//  - menção de atuação em compras ("im Einkauf", "Ein- und Verkauf", "buys", "acquista") → indício;
//  - comércio ou trading ("handelt", "trading", "Händler", "comercializa") → atuação comercial (indício), não compra.
//  Palavra composta solta ("Einkaufszeitpunkte" dos clientes) não conta. Cargo de outra área só conta se a descrição
//  disser o papel ("als Coffee Trader", "como comprador").
const BIO_BUY_RESP = /\b(verantwortlich f(ü|ue)r (den |die )?(eink(ä|ae)ufe?|einkauf|beschaffung)|zust(ä|ae)ndig f(ü|ue)r (den |die )?(einkauf|beschaffung)|leitet den einkauf|responsible for (the )?(purchasing|procurement|sourcing|buying)|in charge of (purchasing|procurement|sourcing|buying)|heads? (the )?(purchasing|procurement)|respons(á|a)vel (pelas?|por|pelo) (compras?|suprimentos|aquisi(ç|c)(õ|o)es)|se encarga de (las )?compras|responsable de (las )?compras|responsabile (degli |del |dell')?(acquisti|approvvigionament\w*)|responsable des achats)/i;
const BIO_BUY = /\b(im einkauf|ein- und verkauf|einkauf und verkauf|kauft\b[^.]{0,60}\bein\b|beschafft|eink(ä|ae)ufer\w*|buys\b|buying\b|sources\b|sourcing\b|procurement\b|purchasing\b|compra(s)? (de|do|da|dos|das)\b|comprador\w*|acquista\b|acquisti\b|achète\b|achats\b)/i;
const BIO_TRADE = /\b(handelt\b|handel(s|n)?\b|rohkaffeehandel|trading\b|trader\b|h(ä|ae)ndler\w*|trades?\b|comercializa\w*|negocia\w*|commercia\w*)/i;
const BIO_ROLE_BUY = /\b(als|as|como|come|en tant que)\s+(an?\s+)?([\w-]+[\s-])?(eink(ä|ae)ufer\w*|buyer|comprador\w*|compradora|acquirente|acheteu\w*)\b/i;
const BIO_ROLE_TRADE = /\b(als|as|como|come|en tant que)\s+(an?\s+)?([\w-]+[\s-])?(trader|h(ä|ae)ndler\w*|comerciante|negociante)\b/i;
function bioFlags(bio, fn) {
  const other = fn === "other";
  const bioBuyResponsible = !other && BIO_BUY_RESP.test(bio);
  const bioBuy = bioBuyResponsible || (other ? BIO_ROLE_BUY.test(bio) : BIO_BUY.test(bio));
  const bioTrade = other ? BIO_ROLE_TRADE.test(bio) : BIO_TRADE.test(bio);
  return { bio, bioBuy, bioBuyResponsible, bioTrade, bioPurchasing: bioBuy };
}
function bioOf(after, title) {
  return after.filter((l) => l !== title && !/@|\btel|\+\d|\d{4,}/i.test(l) && l.split(" ").length >= 6).slice(0, 2).join(" ").slice(0, 400);
}

const SHARED_LOCAL = /^(info|kontakt|contact\w*|office|mail|hello|hallo|post|team|zentrale|central|service|einkauf|purchasing|procurement|buying|compras?|suprimentos|acquisti|achats?|inkoop|vertrieb|verkauf|sales|vendas?|ventas?|vendite|export|import|orders?|bestellung\w*|logisti\w*|support|admin|buchhaltung|accounting|finance|rechnung\w*|presse|press|jobs?|karriere|career\w*|datenschutz|privacy)(\s|\d|$)/i;
const PERSONAL_LOCAL = /^[a-zà-ÿ]{1,20}[._-][a-zà-ÿ]{2,25}$/i;

const objectionsIn = (p) => detectObjections(p.text ?? htmlText(p.html ?? ""), { url: p.url, html: p.html ?? null, lang: (/<html[^>]*\blang=["']?([a-z]{2})/i.exec(p.html ?? "")?.[1] ?? null)?.toLowerCase() ?? null });

// Páginas de equipe, compras, contato e aviso legal do mesmo domínio.
const PAGE_RE = /href=["']([^"'#]*(team|equipe|equipo|squadra|staff|mitarbeiter|ansprechpartner|people|persone|personas|ueber-uns|uber-uns|about|chi-siamo|quienes-somos|quem-somos|nosotros|azienda|unternehmen|kontakt|contact|contatt|contacto|contato|einkauf|purchas|procurement|compras|acquisti|achats|lieferanten|fornitori|proveedores|suppliers|fornecedores|impressum|imprint|aviso-legal|note-legali|mentions)[^"'#]*)["']/gi;
const rank = (u) => (/(team|equipe|equipo|squadra|staff|mitarbeiter|ansprechpartner|people|persone|personas)/i.test(u) ? 0 : /(einkauf|purchas|procurement|compras|acquisti|achats|lieferanten|fornitori|proveedores|suppliers|fornecedores)/i.test(u) ? 1 : /(kontakt|contact|contatt|contacto|contato)/i.test(u) ? 2 : /(impressum|imprint|aviso-legal|note-legali|mentions)/i.test(u) ? 3 : 4);
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return null; } };

// → { status, note, pages, people, requests }; status como na leitura de canais.
export async function readPeople(website, fetchImpl, { commodity = null, subpages = 4 } = {}) {
  // Sem transporte seguro (src/site-verification.js, siteTransport): nada é requisitado; pendência técnica.
  if (!fetchImpl) return { status: NO_SITE_TRANSPORT_STATUS, note: NO_SITE_TRANSPORT, pages: [], people: [], requests: 0 };
  let origin;
  try { origin = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).origin; } catch { return { status: "invalid_site", note: "endereço do site inválido", pages: [], people: [], requests: 0 }; }
  const siteHost = hostOf(origin);
  let requests = 0, robots = null;
  try { const r = await fetchPage(`${origin}/robots.txt`, fetchImpl); requests++; if (r.status === 200 && !/<html/i.test(r.html ?? "")) robots = r.html; } catch { /* sem robots */ }
  if (!robotsAllows(robots, "/")) return { status: "blocked_by_robots", note: "o robots.txt do site não permite a leitura", pages: [], people: [], requests };
  const home = await fetchPage(`${origin}/`, fetchImpl);
  requests++;
  if (home.error === "unsafe_site_url") return { status: "redirect_other_domain", note: "o site redireciona para outro domínio ou o endereço de destino não é público (recusado por segurança)", pages: [], people: [], requests };
  if (home.status === 0) return { status: "unavailable", note: `site sem resposta (${home.error ?? "erro de rede"})`, pages: [], people: [], requests };
  if ([401, 403, 429, 503].includes(home.status)) return { status: "blocked", note: `site recusou a leitura (HTTP ${home.status})`, pages: [], people: [], requests };
  if (home.status >= 400 || !home.html) return { status: "unavailable", note: `página inicial indisponível (HTTP ${home.status})`, pages: [], people: [], requests };
  const pages = [home];
  const links = [...new Set([...home.html.matchAll(PAGE_RE)].map((m) => { try { return new URL(m[1], home.url).toString(); } catch { return null; } }).filter((u) => u && hostOf(u) === siteHost))].sort((a, b) => rank(a) - rank(b));
  // Oposição ao uso dos dados encontrada numa página lida → para a leitura (não se coleta para descartar depois).
  const usesBlocked = (p) => objectionsIn(p).some((o) => o.activities.includes("data_use") && (o.subjects.includes("company") || o.subjects.includes("persons_on_site")));
  let stopped = usesBlocked(home);
  for (const u of stopped ? [] : links) {
    if (pages.length > subpages) break;
    if (!robotsAllows(robots, new URL(u).pathname)) continue;
    const p = await fetchPage(u, fetchImpl);
    requests++;
    if (p.status === 200 && p.html) pages.push(p);
    if (p.status === 200 && p.html && usesBlocked(p)) { stopped = true; break; }
  }
  const people = new Map();
  for (const p of pages) for (const x of extractPeople(p, { siteHost, commodity })) {
    const k = x.name.toLowerCase();
    const cur = people.get(k);
    // Mesma pessoa em duas páginas: fica a leitura de compras (mais específica), e o contato de qualquer uma.
    const flags = (y, z) => ({ bio: y?.bio || z?.bio || "", bioBuy: !!(y?.bioBuy || z?.bioBuy), bioBuyResponsible: !!(y?.bioBuyResponsible || z?.bioBuyResponsible), bioTrade: !!(y?.bioTrade || z?.bioTrade), bioPurchasing: !!(y?.bioBuy || z?.bioBuy), sectorEmail: y?.sectorEmail ?? z?.sectorEmail ?? null });
    if (!cur || ((x.title.purchasing || x.title.commercial) && !(cur.title.purchasing || cur.title.commercial))) people.set(k, { ...x, email: x.email ?? cur?.email ?? null, emailNote: x.email ? x.emailNote : cur?.emailNote ?? null, phone: x.phone ?? cur?.phone ?? null, ...flags(x, cur) });
    else people.set(k, { ...cur, email: cur.email ?? x.email ?? null, emailNote: cur.email ? cur.emailNote : x.emailNote ?? null, phone: cur.phone ?? x.phone ?? null, ...flags(cur, x) });
  }
  const textLen = pages.reduce((n, p) => n + (p.text ?? "").length, 0);
  // Oposição declarada (contato comercial ou uso dos dados) nas mesmas páginas, sem requisição nova. Com o uso dos
  // dados restringido, as pessoas lidas servem só para o alcance da cláusula (citedPeople) e não são devolvidas.
  const objections = pages.flatMap((p) => objectionsIn(p));
  if (stopped) return { status: "objection", note: "leitura de pessoas interrompida: oposição declarada ao uso comercial dos dados", pages: pages.map((p) => ({ url: p.url, status: p.status })), people: [], citedPeople: [...people.values()].map((x) => ({ name: x.name })), objections, requests };
  if (!people.size && textLen < 300 && /<script/i.test(home.html)) return { status: "js_required", note: "o site monta o conteúdo por JavaScript, que o Compass não executa: leitura incompleta", pages: pages.map((p) => ({ url: p.url, status: p.status })), people: [], objections, requests };
  return { status: people.size ? "ok" : "none_found", note: people.size ? null : "nenhuma pessoa com cargo publicado nas páginas lidas", pages: pages.map((p) => ({ url: p.url, status: p.status })), people: [...people.values()], objections, requests };
}
