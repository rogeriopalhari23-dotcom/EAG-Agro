// Canais corporativos publicados no site oficial da empresa (2026-10-27), regra única para os dois mercados.
// Lê a página inicial e até 3 páginas pertinentes do MESMO domínio (contato, aviso legal, compras, quem somos) com o
// leitor seguro do Compass (endereço público, redirecionamento só no mesmo domínio, limite de tamanho) e respeita o
// robots.txt. Extrai, sem deduzir nada:
//   - e-mail publicado do próprio domínio (o de outro domínio é de outra entidade e fica fora);
//   - telefone publicado (fax fica fora);
//   - página de contato e formulário de contato (só o endereço; o formulário nunca é preenchido);
//   - finalidade publicada: compras só quando expressamente indicada (endereço ou rótulo junto do canal); imprensa,
//     recrutamento, privacidade, suporte, financeiro e técnico ficam marcados como não comerciais.
// E-mail com nome de pessoa não vira canal da empresa (pessoa é outro fluxo). Falha de leitura vira pendência concreta,
// nunca "empresa sem contato". A finalidade é um resumo do Compass em português, com o idioma da página, e não citação.

import { fetchPage, htmlText, NO_SITE_TRANSPORT, NO_SITE_TRANSPORT_STATUS } from "./site-verification.js";
import { detectObjections } from "./contact-objection.js";
import { robotsAllows } from "./adapters/people.js";

// Finalidades: chaves técnicas em inglês; rótulos em português, inglês e espanhol.
export const PURPOSES = {
  general: { pt: "canal geral", en: "general channel", es: "canal general", commercial: true },
  purchasing: { pt: "setor de compras", en: "purchasing department", es: "departamento de compras", commercial: true },
  sales: { pt: "setor comercial (vendas)", en: "sales department", es: "departamento comercial (ventas)", commercial: true },
  unknown: { pt: "finalidade não indicada", en: "purpose not stated", es: "finalidad no indicada", commercial: true },
  press: { pt: "imprensa", en: "press", es: "prensa", commercial: false },
  recruiting: { pt: "recrutamento", en: "recruiting", es: "selección de personal", commercial: false },
  privacy: { pt: "privacidade e proteção de dados", en: "privacy and data protection", es: "privacidad y protección de datos", commercial: false },
  support: { pt: "suporte e atendimento ao cliente", en: "customer support", es: "soporte y atención al cliente", commercial: false },
  finance: { pt: "financeiro e faturamento", en: "finance and billing", es: "finanzas y facturación", commercial: false },
  technical: { pt: "técnico (site, sem resposta)", en: "technical (website, no-reply)", es: "técnico (sitio, sin respuesta)", commercial: false },
};
export const KIND_LABEL = { email: "e-mail", phone: "telefone", contact_page: "página de contato", contact_form: "formulário de contato" };
const LANG_NAME = { de: "alemão", it: "italiano", fr: "francês", nl: "neerlandês", pl: "polonês", da: "dinamarquês", sv: "sueco", no: "norueguês", nb: "norueguês", fi: "finlandês", cs: "tcheco", tr: "turco" };
export const ALLOWED_LANGS = new Set(["pt", "en", "es"]);

// Termos de finalidade em vários idiomas (o termo nunca é mostrado; vira a chave da finalidade).
const PURPOSE_TERMS = [
  ["purchasing", /\b(einkauf|beschaffung|purchas\w*|procurement|buying|buyer|compras?|suprimentos|aprovisionamiento|abastecimiento|acquisti|ufficio acquisti|achats?|approvisionnement|inkoop|zakupy)\b/i],
  ["sales", /\b(vertrieb|verkauf|sales|vendas?|ventas?|vendite|commerciale|ventes?|export|comercial)\b/i],
  ["press", /\b(presse|press|media|medien|imprensa|prensa|stampa|pr)\b/i],
  ["recruiting", /\b(jobs?|karriere|career\w*|bewerbung\w*|recruit\w*|rh|hr|recrutamento|empleo|trabaja|lavora|personal|talent\w*|vagas?)\b/i],
  ["privacy", /\b(datenschutz\w*|privacy|dpo|gdpr|dsgvo|privacidade|privacidad|lgpd|rgpd|data ?protection)\b/i],
  ["support", /\b(support|kundenservice|kundendienst|service|helpdesk|suporte|soporte|assistenza|reklamation\w*|sac|atendimento)\b/i],
  ["finance", /\b(buchhaltung|rechnung\w*|invoic\w*|billing|accounting|financeiro|faturamento|facturaci\w*|fatturazione|amministrazione|contabilidad\w*)\b/i],
  ["technical", /\b(webmaster|no-?reply|postmaster|hostmaster|abuse|admin)\b/i],
  ["general", /\b(info|informa\w*|kontakt|contact\w*|contato|contacto|contatti|office|hello|hallo|mail|post|zentrale|central|recep\w*|geral|general|ciao|hola|ola)\b/i],
];
const purposeOf = (s) => PURPOSE_TERMS.find(([, re]) => re.test(s))?.[0] ?? null;
// Rótulo mais próximo do canal (o último termo antes dele): "Privacidade · Aviso legal · CONTATO x@" é contato.
const purposeNearest = (s) => {
  let best = null, at = -1;
  for (const [k, re] of PURPOSE_TERMS) for (const m of s.matchAll(new RegExp(re.source, "gi"))) if (m.index > at) { at = m.index; best = k; }
  return best;
};
// Parte local que parece nome de pessoa (nome.sobrenome, n.sobrenome): não é canal da empresa.
const PERSONAL_LOCAL = /^[a-zà-ÿ]{1,20}[._-][a-zà-ÿ]{2,25}$/i;

const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return null; } };
const sameEntity = (domain, site) => domain === site || domain.endsWith(`.${site}`) || site.endsWith(`.${domain}`);
const htmlLang = (html) => (/<html[^>]*\blang=["']?([a-z]{2})/i.exec(html ?? "")?.[1] ?? null)?.toLowerCase() ?? null;

// Uma página → canais e exclusões. page = { url, html, text }.
export function extractFromPage(page, { siteHost }) {
  const html = String(page.html ?? "");
  const text = String(page.text ?? htmlText(html));
  const lang = htmlLang(html);
  const out = [], excluded = [];
  // Rótulo junto do canal: só o trecho imediatamente antes (ex.: "Compras: …"), não o menu da página.
  // O trecho começa depois do canal anterior (e-mail, número) ou de um separador, para o rótulo de um não passar ao outro.
  const near = (idx, src) => {
    const w = src.slice(Math.max(0, idx - 40), idx);
    const cut = Math.max(...[...w.matchAll(/\S+@\S+|\+?\d[\d\s().\/-]{5,}\d|[|·•;]/g)].map((m) => m.index + m[0].length), 0);
    return w.slice(cut);
  };
  // E-mails: mailto e texto, inclusive as formas "nome (at) domínio" e "nome [at] domínio" publicadas para evitar robôs.
  const plain = text.replace(/\s*[\[(]\s*(at|arroba)\s*[\])]\s*/gi, "@").replace(/\s*[\[(]\s*(dot|punto|ponto)\s*[\])]\s*/gi, ".");
  const seen = new Set();
  for (const src of [plain, html.replace(/mailto:/gi, " ")]) {
    for (const m of src.matchAll(/([a-z0-9][a-z0-9._%+-]{0,63})@([a-z0-9-]+(?:\.[a-z0-9-]+)+\.?[a-z]{0,})/gi)) {
      const email = `${m[1]}@${m[2]}`.toLowerCase().replace(/\.$/, "");
      if (seen.has(email) || /\.(png|jpe?g|gif|svg|webp)$/i.test(email)) continue;
      seen.add(email);
      const domain = email.split("@")[1], local = email.split("@")[0];
      if (!sameEntity(domain, siteHost)) { excluded.push({ kind: "email", reason: "other_entity", note: `domínio de outra entidade (${domain})`, url: page.url }); continue; }
      const byLocal = purposeOf(local.replace(/[._-]/g, " "));
      if (!byLocal && PERSONAL_LOCAL.test(local)) { excluded.push({ kind: "email", reason: "personal", note: "endereço com nome de pessoa: não é canal da empresa", url: page.url }); continue; }
      const label = src === plain ? purposeNearest(near(m.index, src)) : null;
      // Rótulo junto do canal só decide compras/imprensa/etc. quando a parte local não diz nada mais específico.
      const purpose = byLocal && byLocal !== "general" ? byLocal : label && label !== "general" ? label : byLocal ?? label ?? "unknown";
      out.push({ kind: "email", value: email, purpose, basis: byLocal && byLocal !== "general" ? "local" : label && label !== "general" ? "label" : byLocal ? "local" : label ? "label" : "none", url: page.url, lang });
    }
  }
  // Telefones: links tel: e números depois de um rótulo de telefone (fax fica fora).
  const phones = new Map();
  // Link tel: só conta se o número também aparece na página (link vazio de modelo não é telefone publicado).
  const visibleDigits = text.replace(/\D/g, "");
  for (const m of html.matchAll(/href=["']tel:([+\d\s().\/-]{6,25})["']/gi)) {
    const num = m[1].replace(/[^\d+]/g, "");
    if (visibleDigits.includes(num.replace(/\D/g, "").slice(-8))) phones.set(num, { idx: null });
  }
  for (const m of text.matchAll(/(tel(?:efon|éfono|efone|ephone)?\.?|phone|fon|t\.)\s*:?\s*(\+?\(?\d[\d\s().\/-]{5,22}\d)/gi)) {
    const before = near(m.index, text);
    if (/fax\s*:?\s*$/i.test(before)) continue;
    phones.set(m[2].replace(/[^\d+]/g, ""), { idx: m.index });
  }
  for (const [num, { idx }] of phones) {
    if (num.replace(/\D/g, "").length < 7) continue;
    const label = idx == null ? null : purposeNearest(near(idx, text));
    out.push({ kind: "phone", value: num, purpose: label && label !== "general" ? label : "general", basis: label && label !== "general" ? "label" : "none", url: page.url, lang });
  }
  // Formulário de contato: só registrado (nunca preenchido).
  if (/<form[\s\S]{0,4000}?(type=["']email["']|<textarea)/i.test(html)) out.push({ kind: "contact_form", value: page.url, purpose: purposeOf(page.url) === "purchasing" ? "purchasing" : "general", basis: "page", url: page.url, lang });
  return { channels: out, excluded, lang };
}

// Páginas pertinentes ligadas da inicial, no mesmo domínio; contato e compras primeiro.
const PAGE_RE = /href=["']([^"'#]*(kontakt|contact|contatt|contacto|contato|fale-conosco|impressum|imprint|legal|aviso-legal|mentions|note-legali|einkauf|purchas|procurement|compras|acquisti|achats|lieferanten|fornitori|proveedores|suppliers|fornecedores|ueber-uns|about|chi-siamo|quienes-somos|quem-somos|empresa|azienda|unternehmen)[^"'#]*)["']/gi;
const pageRank = (u) => (/(kontakt|contact|contatt|contacto|contato|fale-conosco)/i.test(u) ? 0 : /(einkauf|purchas|procurement|compras|acquisti|achats|lieferanten|fornitori|proveedores|suppliers|fornecedores)/i.test(u) ? 1 : /(impressum|imprint|legal|mentions|note-legali)/i.test(u) ? 2 : 3);
const isContactPage = (u) => /(kontakt|contact|contatt|contacto|contato|fale-conosco)/i.test(new URL(u).pathname);

// Leitura completa do site → { status, note, pages, channels, excluded, requests, lang }.
// status: ok | none_found | unavailable | blocked | blocked_by_robots | js_required | redirect_other_domain | invalid_site
export async function readChannels(website, fetchImpl, { subpages = 3 } = {}) {
  // Sem transporte seguro (src/site-verification.js, siteTransport): nada é requisitado; pendência técnica.
  if (!fetchImpl) return { status: NO_SITE_TRANSPORT_STATUS, note: NO_SITE_TRANSPORT, pages: [], channels: [], excluded: [], requests: 0 };
  let origin;
  try { origin = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).origin; } catch { return { status: "invalid_site", note: "endereço do site inválido", pages: [], channels: [], excluded: [], requests: 0 }; }
  const siteHost = host(origin);
  let requests = 0;
  let robots = null;
  try {
    const r = await fetchPage(`${origin}/robots.txt`, fetchImpl);
    requests++;
    if (r.status === 200 && !/<html/i.test(r.html ?? "")) robots = r.html;
  } catch { /* sem robots.txt: segue */ }
  if (!robotsAllows(robots, "/")) return { status: "blocked_by_robots", note: "o robots.txt do site não permite a leitura", pages: [], channels: [], excluded: [], requests };
  const home = await fetchPage(`${origin}/`, fetchImpl);
  requests++;
  if (home.error === "unsafe_site_url") return { status: "redirect_other_domain", note: "o site redireciona para outro domínio ou o endereço de destino não é público (recusado por segurança; pode ser outra entidade)", pages: [{ url: home.url, status: home.status, error: home.error }], channels: [], excluded: [], requests };
  if (home.status === 0) return { status: "unavailable", note: `site sem resposta (${home.error ?? "erro de rede"})`, pages: [{ url: home.url, status: 0, error: home.error }], channels: [], excluded: [], requests };
  if ([401, 403, 429, 503].includes(home.status)) return { status: "blocked", note: `site recusou a leitura (HTTP ${home.status})`, pages: [{ url: home.url, status: home.status }], channels: [], excluded: [], requests };
  if (home.status >= 400 || !home.html) return { status: "unavailable", note: `página inicial indisponível (HTTP ${home.status})`, pages: [{ url: home.url, status: home.status }], channels: [], excluded: [], requests };
  const pages = [home];
  const links = [...new Set([...home.html.matchAll(PAGE_RE)].map((m) => { try { return new URL(m[1], home.url).toString(); } catch { return null; } }).filter((u) => u && host(u) === siteHost))].sort((a, b) => pageRank(a) - pageRank(b));
  // Oposição ao uso dos dados da empresa numa página lida → para a leitura (não se coleta para descartar depois).
  const objectionsIn = (p) => detectObjections(p.text ?? htmlText(p.html ?? ""), { url: p.url, html: p.html ?? null, lang: (/<html[^>]*\blang=["']?([a-z]{2})/i.exec(p.html ?? "")?.[1] ?? null)?.toLowerCase() ?? null });
  const usesBlocked = (p) => objectionsIn(p).some((o) => o.activities.includes("data_use") && o.subjects.includes("company"));
  let stopped = usesBlocked(home);
  for (const u of stopped ? [] : links) {
    if (pages.length > subpages) break;
    if (!robotsAllows(robots, new URL(u).pathname)) continue;
    const p = await fetchPage(u, fetchImpl);
    requests++;
    if (p.status === 200 && p.html) pages.push(p);
    if (p.status === 200 && p.html && usesBlocked(p)) { stopped = true; break; }
  }
  if (stopped) return { status: "objection", note: "leitura de canais interrompida: oposição declarada ao uso comercial dos dados da empresa", pages: pages.map((p) => ({ url: p.url, status: p.status })), channels: [], excluded: [], objections: pages.flatMap((p) => objectionsIn(p)), requests };
  const channels = [], excluded = [];
  const langs = new Set();
  for (const p of pages) {
    const r = extractFromPage(p, { siteHost });
    if (r.lang) langs.add(r.lang);
    excluded.push(...r.excluded);
    channels.push(...r.channels);
    if (p !== home && isContactPage(p.url)) channels.push({ kind: "contact_page", value: p.url, purpose: "general", basis: "page", url: p.url, lang: r.lang });
  }
  // Mesmo canal em várias páginas: um só, com a finalidade mais específica.
  const RANK = { purchasing: 0, sales: 1, press: 1, recruiting: 1, privacy: 1, support: 1, finance: 1, technical: 1, general: 2, unknown: 3 };
  const unique = new Map();
  for (const c of channels) {
    const k = `${c.kind}|${c.value}`;
    const cur = unique.get(k);
    if (!cur || RANK[c.purpose] < RANK[cur.purpose]) unique.set(k, c);
  }
  const all = [...unique.values()];
  const textLen = pages.reduce((n, p) => n + (p.text ?? "").trim().length, 0);
  // Página com script e quase sem texto: o conteúdo depende de JavaScript, que o Compass não executa.
  // Oposição declarada nas mesmas páginas (src/contact-objection.js), sem requisição nova.
  const objections = pages.flatMap((p) => objectionsIn(p));
  if (!all.length && textLen < 300 && /<script/i.test(home.html)) return { status: "js_required", note: "o site monta o conteúdo por JavaScript, que o Compass não executa: leitura incompleta", pages: pages.map((p) => ({ url: p.url, status: p.status })), channels: [], excluded, objections, requests };
  return { status: all.length ? "ok" : "none_found", note: all.length ? null : "nenhum canal publicado nas páginas lidas", pages: pages.map((p) => ({ url: p.url, status: p.status })), channels: all, excluded, objections, requests, lang: [...langs][0] ?? null };
}

// Resumo da finalidade em português, com o idioma da fonte (nunca citação: o termo original não aparece).
export function purposeBasis(c) {
  const where = c.basis === "local" ? "pelo endereço publicado" : c.basis === "label" ? "pelo rótulo junto do canal na página" : c.basis === "page" ? "pela página onde está" : "sem indicação na página";
  const lang = c.lang && !ALLOWED_LANGS.has(c.lang) ? `; resumo traduzido do ${LANG_NAME[c.lang] ?? c.lang}` : "";
  return `${PURPOSES[c.purpose]?.pt ?? "finalidade não indicada"} — ${where}${lang}`;
}

// Situação da empresa para a tela: canais de compras > geral > pessoa > nenhum > leitura incompleta.
export const RESEARCH_LABEL = {
  ok: "site lido",
  none_found: "site lido: nenhum canal publicado nas páginas lidas",
  unavailable: "leitura incompleta: site indisponível",
  blocked: "leitura incompleta: o site recusou a leitura",
  blocked_by_robots: "leitura não permitida pelo robots.txt",
  js_required: "leitura incompleta: conteúdo depende de JavaScript",
  redirect_other_domain: "leitura incompleta: o site redireciona para outro domínio",
  invalid_site: "endereço do site inválido",
  shared_site: "site compartilhado com outra empresa cadastrada: canal do grupo não atribuído automaticamente",
  no_site: "sem site oficial registrado",
};
export function channelStatus({ research, channels = [], registered = [], people = 0 }) {
  const commercial = channels.filter((c) => c.status === "published" && PURPOSES[c.purpose]?.commercial);
  const state =
    commercial.some((c) => c.purpose === "purchasing") ? "purchasing" :
    commercial.length || registered.length ? "general" :
    !research ? "not_researched" :
    ["ok", "none_found"].includes(research.status) ? "none_found" : "incomplete";
  const LABEL = { purchasing: "canal de compras publicado", general: "canal geral", none_found: "nenhum canal localizado", incomplete: "consulta incompleta ou indisponível", not_researched: "canais ainda não pesquisados" };
  return { state, label: LABEL[state], person: people > 0, personLabel: people > 0 ? "pessoa identificada (vínculo e cargo a validar)" : null };
}
