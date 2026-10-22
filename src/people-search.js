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
};
const GROUPS = {
  pt: "BR PT AO MZ CV GW ST TL",
  es: "AR BO CL CO CR CU DO EC SV GQ GT HN MX NI PA PY PE PR ES UY VE",
  fr: "FR MQ GP GF RE YT MF BL MC",
  de: "DE AT LI",
  it: "IT SM",
  nl: "NL",
};
const MULTILINGUAL = { BE: ["nl", "fr"], CH: ["de", "fr", "it"], CA: ["fr"], LU: ["fr", "de"] };
const phrase = (text) => `"${String(text ?? "").replace(/["\\\r\n]/g, " ").replace(/\s+/g, " ").trim()}"`;

export function assistedLinks(company) {
  const iso = String(company.country_code ?? "").toUpperCase();
  const langs = MULTILINGUAL[iso] ?? Object.keys(GROUPS).filter((key) => GROUPS[key].split(" ").includes(iso));
  const roles = [...new Set([...langs.flatMap((l) => TERMS[l]), ...EN])];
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
