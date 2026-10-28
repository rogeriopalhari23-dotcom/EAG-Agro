// Responsáveis por compras (2026-10-27): evidência por pessoa separada por dimensão, para cada fonte que o próprio
// Compass consulta (site oficial, aviso legal obrigatório, QSA da Receita). Funções puras para montar as linhas e a
// leitura consolidada; a gravação fica em src/people.js (pesquisa por empresa, em lotes, com prazo).
// Regras:
//   - representante legal, sócio ou diretor não vira comprador: função de compras fica "não comprovada";
//   - compras de outra categoria ou de outra commodity não comprovam a commodity pesquisada;
//   - a relação com a commodity é por commodity: o que vale para café não é copiado para milho;
//   - autoridade comercial nunca é deduzida: fica "não confirmada" até verificação registrada;
//   - contato só o publicado junto da pessoa (e-mail com o nome dela); geral da empresa nunca vira contato pessoal;
//   - domínio diferente com o nome da pessoa: associação publicada, mas ambígua — revisão, sem descarte;
//   - texto em outro idioma: resumo em português marcado como tradução; nunca citação.
import { normalizeTitle, commodityScope, FUNCTIONS } from "./person-extraction.js";

const ALLOWED = new Set(["pt", "en", "es"]);
const LANG_NAME = { de: "alemão", it: "italiano", fr: "francês", nl: "neerlandês", pl: "polonês", da: "dinamarquês", sv: "sueco", cs: "tcheco", tr: "turco" };
const tr = (lang) => (lang && !ALLOWED.has(lang) ? ` (resumo traduzido do ${LANG_NAME[lang] ?? lang})` : "");
export const STATE_LABEL = { confirmed_source: "sustentado pela fonte", indication: "indício", not_confirmed: "não confirmado", ended_indication: "indício de vínculo encerrado", conflict: "fontes divergentes — revisar" };
export const DIMENSION_LABEL = { identity: "identidade e empresa", employment: "vínculo", role: "cargo e função", commodity: "relação com a commodity", contact: "contato profissional publicado" };
const SOURCE_TEXT = { company_site: "site oficial da empresa", impressum: "aviso legal obrigatório do site da empresa", registry_qsa: "quadro societário da Receita Federal" };
// person: { name, title?: normalizeTitle, titleRaw?, context?, ended?, bio?, bioBuy?, bioBuyResponsible?, bioTrade?,
//           email?, emailBasis?, emailNote?, sectorEmail?, emailScope?, phone?, lang? }
// emailBasis: "entry" (publicado na entrada da pessoa no site) | "legal_notice" (aviso legal: contato da empresa).
// → [{ dimension, state, summary, detail, commodity }]
export function evidenceRows(person, { kind, date, commodities = [] }) {
  const lang = person.lang ?? (kind === "impressum" ? "de" : kind === "registry_qsa" ? "pt" : null);
  const t = person.title ?? normalizeTitle(person.titleRaw);
  const rows = [];
  const add = (dimension, state, summary, detail = {}, commodity = "") => rows.push({ dimension, state, summary, detail, commodity, translated: !!tr(lang) });
  add("identity", "confirmed_source", `nome publicado no ${SOURCE_TEXT[kind] ?? kind}${kind === "company_site" ? ", com o cargo ao lado" : ""}`, { kind });
  if (person.ended) add("employment", "ended_indication", `a fonte indica que a pessoa não está mais na função ou na empresa${tr(lang)}`, { kind });
  else add("employment", "confirmed_source", `vínculo com a empresa segundo a fonte de ${date} (não garante que continua hoje)`, { kind });
  // Cargo publicado: compras (sustenta a função), atuação comercial (trader: não diz se compra) ou outra função.
  if (t.confirmed) add("role", "confirmed_source", `${t.pt}${t.purchasing || t.commercial ? "" : " — função de compras não comprovada"}${tr(lang)}`, { function: t.function, pt: t.pt, en: t.en, es: t.es, purchasing: t.purchasing, commercial: !!t.commercial });
  else add("role", "not_confirmed", `${t.pt ?? "cargo não publicado"}${tr(lang)}`, { function: null });
  // Descrição da pessoa no próprio site: responsabilidade atual de comprar dita na fonte → sustentada; menção → indício;
  // comércio → atuação comercial (indício), nunca compra.
  if (!t.purchasing && person.bioBuyResponsible) add("role", "confirmed_source", `a descrição da pessoa no site atribui a ela a responsabilidade por compras${tr(lang)}`, { function: "purchasing_bio", pt: "compras (pela descrição da pessoa)", en: "purchasing (from the person's profile text)", es: "compras (por la descripción de la persona)", purchasing: true, fromBio: true });
  else if (!t.purchasing && person.bioBuy) add("role", "indication", `a descrição da pessoa no site menciona atuação em compras, sem atribuir a responsabilidade atual${tr(lang)}`, { function: "purchasing_bio", pt: "compras (indício pela descrição)", en: "purchasing (indication from profile text)", es: "compras (indicio por la descripción)", purchasing: true, indication: true, fromBio: true });
  if (!t.commercial && !t.purchasing && person.bioTrade) add("role", "indication", `a descrição da pessoa no site menciona comércio ou trading${tr(lang)}`, { function: "commercial_bio", pt: "atuação comercial (indício pela descrição)", en: "commercial role (indication from profile text)", es: "actuación comercial (indicio por la descripción)", commercial: true, indication: true, fromBio: true });
  const fnFor = t.purchasing ? t.function : person.bioBuyResponsible || person.bioBuy ? "purchasing" : t.commercial || person.bioTrade ? "commercial" : t.function;
  for (const c of commodities) {
    let sc = commodityScope(person.context ?? person.titleRaw ?? "", c, t.purchasing || t.commercial ? t.function : fnFor);
    let state = sc.scope === "declared" && (t.purchasing || t.commercial) ? "confirmed_source" : sc.scope === "raw_materials" ? "indication" : sc.scope === "declared" ? "indication" : "not_confirmed";
    // Pela descrição da pessoa (e não pelo cargo): no máximo indício.
    if (state !== "confirmed_source" && person.bio && (t.purchasing || t.commercial || person.bioBuy || person.bioTrade)) {
      const viaBio = commodityScope(person.bio, c, person.bioBuy || t.purchasing ? "purchasing" : "commercial");
      if (viaBio.scope === "declared") { sc = { scope: "declared_bio", pt: "a descrição da pessoa cita esta commodity junto de compras ou comércio (indício)" }; state = "indication"; }
    }
    add("commodity", state, `${sc.pt}${sc.scope === "declared" ? tr(lang) : ""}`, { scope: sc.scope, otherCommodity: sc.commodity ?? null }, c);
  }
  // Contato: associação explícita publicada na fonte; o nome no endereço não basta, e o geral nunca é pessoal.
  if (person.email && person.emailBasis === "entry" && !person.emailNote) add("contact", "confirmed_source", "e-mail publicado na entrada da pessoa no site (associação explícita na fonte; não validado para envio)", { channel: "email" });
  else if (person.email && person.emailNote) add("contact", "conflict", person.emailNote, { channel: "email" });
  else if (person.email && person.emailBasis === "legal_notice" && person.emailScope === "personal") add("contact", "indication", "e-mail com o nome da pessoa publicado no aviso legal como contato da empresa: associação à pessoa não explícita (conferir)", { channel: "email" });
  else if (person.email) add("contact", "not_confirmed", "só o e-mail geral da empresa está publicado: não é contato da pessoa", { channel: "email", generic: true });
  if (person.sectorEmail) add("contact", "not_confirmed", "endereço compartilhado (geral ou de setor) publicado junto da pessoa: canal do setor, não contato pessoal", { channel: "email", shared: true });
  if (person.phone) add("contact", "indication", "telefone publicado junto da pessoa (pode ser o da empresa)", { channel: "phone" });
  return rows;
}

// Linhas gravadas de UMA pessoa → leitura por dimensão para a commodity pedida, pendências e revisão.
// rows: [{ dimension, state, summary, detail_json, commodity, source_kind, source_url, source_lang, translated, fact_date }]
// Distingue: responsabilidade por compras SUSTENTADA (cargo de compras ou responsabilidade dita na fonte), indício de
// compras, e só ATUAÇÃO COMERCIAL pertinente (ex.: trader) — e, à parte, a autoridade comercial (sempre não confirmada).
export function personReading(rows, { commodity = null } = {}) {
  const latest = (dim, filter = () => true) => rows.filter((r) => r.dimension === dim && filter(r)).sort((a, b) => (a.fact_date < b.fact_date ? 1 : -1));
  const pick = (dim, filter) => latest(dim, filter)[0] ?? null;
  const view = (r) => (r ? { state: r.state, stateLabel: STATE_LABEL[r.state], summary: r.summary, source: r.source_url, sourceKind: r.source_kind, date: r.fact_date, translated: !!r.translated } : null);
  const det = (r) => JSON.parse(r?.detail_json || "{}");
  const emp = latest("employment");
  // Vínculo: fontes divergentes (uma atual, outra encerrado) → revisão.
  const kinds = new Set(emp.filter((r) => r.fact_date === emp[0]?.fact_date).map((r) => r.state));
  const employment = emp.length && kinds.has("ended_indication") && kinds.has("confirmed_source") ? { ...view(emp[0]), state: "conflict", stateLabel: STATE_LABEL.conflict, summary: "uma fonte indica vínculo atual e outra, vínculo encerrado" } : view(emp[0]);
  const roles = latest("role");
  const buySustained = roles.find((r) => det(r).purchasing && r.state === "confirmed_source") ?? null;
  const buyIndication = roles.find((r) => det(r).purchasing && r.state === "indication") ?? null;
  const commercialRow = roles.find((r) => det(r).commercial) ?? null;
  const tRow = roles.find((r) => !det(r).fromBio) ?? roles[0];
  const td = det(tRow);
  const com = commodity ? pick("commodity", (r) => r.commodity === commodity) : null;
  const scope = det(com).scope;
  const contacts = latest("contact");
  const contact = view(contacts.find((r) => r.state === "confirmed_source") ?? contacts.find((r) => r.state === "conflict") ?? contacts.find((r) => r.state === "indication") ?? contacts[0]);
  const purchasing = buySustained ? "sustained" : buyIndication ? "indication" : "not_confirmed";
  const commercial = !!commercialRow;
  const pending = [];
  if (!employment || employment.state !== "confirmed_source") pending.push("vínculo atual a confirmar");
  if (purchasing !== "sustained") pending.push(commercial ? "responsabilidade por compras não confirmada (atuação comercial não diz se a pessoa compra, vende ou os dois)" : "responsabilidade por compras não confirmada");
  if (commodity && (!com || com.state !== "confirmed_source")) pending.push("relação com esta commodity não comprovada");
  if (!contact || contact.state !== "confirmed_source") pending.push("contato profissional da pessoa não publicado");
  pending.push("autoridade comercial não confirmada (negociar ou aprovar compra exige verificação registrada)");
  const review = [];
  if (employment?.state === "conflict") review.push(employment.summary);
  if (contact?.state === "conflict") review.push(contact.summary);
  const comOk = com?.state === "confirmed_source", comInd = com?.state === "indication";
  const otherScope = ["other_category", "other_commodity"].includes(scope);
  const level =
    purchasing === "sustained" && comOk ? "purchasing_commodity" :
    (purchasing === "sustained" && comInd) || (purchasing === "indication" && (comOk || comInd)) ? "purchasing_related" :
    purchasing !== "not_confirmed" && otherScope ? "purchasing_other" :
    commercial && comOk ? "commercial_commodity" :
    commercial && comInd ? "commercial_related" :
    purchasing === "sustained" ? "purchasing_unknown_scope" :
    commercial || purchasing === "indication" ? "commercial_or_purchasing_unknown_scope" : "possible_match";
  return {
    titlePt: td.pt ?? tRow?.summary ?? null, titleLabels: td.pt ? { pt: td.pt, en: td.en, es: td.es } : null,
    function: td.function ?? null,
    purchasing: purchasing === "sustained", purchasingState: purchasing, commercial,
    purchasingBasis: buySustained ? (det(buySustained).fromBio ? "responsabilidade dita na descrição da pessoa" : "cargo de compras publicado") : buyIndication ? "indício pela descrição da pessoa" : null,
    identity: view(pick("identity")), employment, role: view(buySustained ?? buyIndication ?? commercialRow ?? tRow), commodity: com ? { ...view(com), scope } : commodity ? { state: "not_confirmed", stateLabel: STATE_LABEL.not_confirmed, summary: "sem leitura para esta commodity" } : null,
    contact, pending, review, level,
    authority: { state: "not_confirmed", label: "autoridade comercial não confirmada" },
  };
}
export const LEVEL_LABEL = {
  purchasing_commodity: "responsável por compras desta commodity (sustentado pela fonte)",
  purchasing_related: "compras com indício para esta commodity (matérias-primas ou descrição da pessoa)",
  purchasing_other: "compras de outra categoria ou commodity (não pertinente a esta commodity)",
  commercial_commodity: "atuação comercial com esta commodity (responsabilidade por compras não confirmada)",
  commercial_related: "atuação comercial com indício para esta commodity (compras não confirmadas)",
  purchasing_unknown_scope: "compras, sem alcance da commodity informado",
  commercial_or_purchasing_unknown_scope: "atuação comercial ou indício de compras, sem a commodity informada",
  possible_match: "possível correspondência (sem função de compras comprovada)",
};
export { FUNCTIONS };

// Situação da empresa para a tela: o melhor nível entre as pessoas, para a commodity pedida, ou o estado da pesquisa.
const ORDER = ["purchasing_commodity", "purchasing_related", "commercial_commodity", "commercial_related", "purchasing_unknown_scope", "commercial_or_purchasing_unknown_scope", "purchasing_other", "possible_match"];
export const INCOMPLETE_SOURCE = new Set(["unavailable", "blocked", "blocked_by_robots", "js_required", "redirect_other_domain", "inaccessible", "unreachable", "unavailable_here", "other_domain", "shared_site", "invalid_site"]);
export function companyBuyerStatus({ evidence = [], research = null, commodity = null }) {
  const byPerson = new Map();
  for (const e of evidence) (byPerson.get(e.person_id) ?? byPerson.set(e.person_id, []).get(e.person_id)).push(e);
  const levels = [...byPerson.values()].map((rows) => personReading(rows, { commodity }).level);
  const best = ORDER.find((l) => levels.includes(l)) ?? null;
  const sources = research ? JSON.parse(research.sources_json || "[]") : [];
  // Fonte não lida por falha, recusa, falta de transporte seguro, outro domínio ou site compartilhado: pesquisa incompleta
  // (pendência), nunca "nenhuma pessoa".
  const incomplete = sources.some((x) => INCOMPLETE_SOURCE.has(x.status));
  const state = best ?? (!research ? "not_researched" : incomplete ? "incomplete" : "none");
  const LABEL = { ...LEVEL_LABEL, none: "nenhuma pessoa com cargo publicado nas fontes lidas", incomplete: "pesquisa de pessoas incompleta (fonte indisponível)", not_researched: "responsáveis por compras ainda não pesquisados" };
  return { state, label: LABEL[state], people: byPerson.size, purchasing: levels.filter((l) => l === "purchasing_commodity" || l === "purchasing_unknown_scope").length, commercial: levels.filter((l) => l.startsWith("commercial_")).length };
}
