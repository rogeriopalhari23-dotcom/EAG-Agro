// Pesquisa assistida de compradores. Não consulta nem extrai dados do LinkedIn; um resultado ainda precisa de fonte
// e conferência. O idioma dos termos da pesquisa é independente do idioma aprovado para os e-mails comerciais.
const EN = ["purchasing", "procurement", "buyer", "sourcing"];
const TERMS = {
  pt: ["compras", "suprimentos", "comprador", "abastecimento"],
  es: ["compras", "comprador", "abastecimiento", "adquisiciones"],
  fr: ["achats", "acheteur", "approvisionnement"],
  de: ["Einkauf", "Beschaffung", "Einkäufer"],
  it: ["acquisti", "acquirente", "approvvigionamento"],
  nl: ["inkoop", "inkoper"],
  pl: ["zakupy", "zaopatrzenie"],
  tr: ["satın alma", "satınalma"],
  ru: ["закупки", "закупщик"],
  ar: ["مشتريات", "مدير المشتريات"],
  zh: ["采购", "採購"],
  ja: ["購買", "調達"],
  ko: ["구매", "구매팀"],
  vi: ["thu mua", "mua hàng"],
  id: ["pengadaan", "pembelian"],
  th: ["จัดซื้อ"],
};
const GROUPS = {
  pt: "BR PT AO MZ CV GW ST TL",
  es: "AR BO CL CO CR CU DO EC SV GQ GT HN MX NI PA PY PE PR ES UY VE",
  fr: "FR MQ GP GF RE YT MF BL MC SN CI BJ TG BF ML NE GA CG CD MG HT",
  de: "DE AT LI",
  it: "IT SM",
  nl: "NL",
  pl: "PL",
  tr: "TR",
  ru: "RU BY",
  ar: "SA AE EG LY JO KW OM QA BH IQ SY YE",
  zh: "CN TW HK MO",
  ja: "JP",
  ko: "KR",
  vi: "VN",
  id: "ID",
  th: "TH",
};
const MULTILINGUAL = { BE: ["nl", "fr"], CH: ["de", "fr", "it"], CA: ["fr"], LU: ["fr", "de"], DZ: ["ar", "fr"], MA: ["ar", "fr"], TN: ["ar", "fr"], LB: ["ar", "fr"], CM: ["fr"] };
// Cargo de comprador ligado à commodity (inglês, comum nos perfis): regra por família de produto, não por país.
const COMMODITY_TERMS = {
  corn: ["grain buyer"], wheat: ["grain buyer"], sorghum: ["grain buyer"], soy: ["grain buyer", "oilseeds"],
  soy_meal: ["feed ingredients"], canola_meal: ["feed ingredients"], cotton_meal: ["feed ingredients"], ddgs: ["feed ingredients"], cgf: ["feed ingredients"], cgm: ["feed ingredients"],
  coffee: ["green coffee buyer", "coffee sourcing"], sugar: ["sugar buyer"],
  ethanol: ["ethanol buyer"], industrial_alcohol: ["ethanol buyer"],
  soy_oil: ["vegetable oil buyer"], canola_oil: ["vegetable oil buyer"], cotton_oil: ["vegetable oil buyer"], palm_oil: ["vegetable oil buyer"], cso: ["vegetable oil buyer"], uco: ["used cooking oil"], soy_lecithin: ["ingredients buyer"],
};
const phrase = (text) => `"${String(text ?? "").replace(/["\\\r\n]/g, " ").replace(/\s+/g, " ").trim()}"`;

// Idiomas de pesquisa do país (vazio = só inglês). Também usado pela busca web complementar (src/web-discovery.js).
export function searchLanguages(countryCode) {
  const iso = String(countryCode ?? "").toUpperCase();
  return MULTILINGUAL[iso] ?? Object.keys(GROUPS).filter((key) => GROUPS[key].split(" ").includes(iso));
}
// Termos de compras no idioma do país, mais os ingleses e o cargo de comprador da commodity.
export function purchaseTerms(countryCode, commodities = []) {
  return [...new Set([...searchLanguages(countryCode).flatMap((l) => TERMS[l]), ...EN, ...commodities.flatMap((c) => COMMODITY_TERMS[c] ?? [])])];
}

// commodities: códigos das demandas/perfis da empresa (opcional), para incluir o cargo de comprador do produto.
export function assistedLinks(company, { commodities = [] } = {}) {
  const roles = purchaseTerms(company.country_code, commodities);
  const who = phrase(company.trade_name || company.legal_name);
  const query = `${who} AND (${roles.map(phrase).join(" OR ")})`;
  const web = (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;
  const links = [
    { label: "LinkedIn — pessoas da empresa com cargo de compras (abrir e conferir manualmente)", url: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(query)}` },
    { label: "Busca web — perfis públicos do LinkedIn ligados a compras", url: web(`site:linkedin.com/in ${query}`) },
    { label: "Busca web — compras na empresa", url: web(query) },
  ];
  try {
    const site = new URL(company.website);
    if (["https:", "http:"].includes(site.protocol)) links.push({ label: "Site da empresa — equipe e compras", url: web(`site:${site.hostname} (${roles.map(phrase).join(" OR ")} OR "team" OR "equipe" OR "equipo")`) });
  } catch { /* Sem site confirmado: a pesquisa por empresa continua disponível. */ }
  return links;
}
