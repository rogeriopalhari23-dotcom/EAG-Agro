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

// person: { name, title?: normalizeTitle, titleRaw?, context?, ended?, email?, emailScope?, emailNote?, phone?, lang? }
// → [{ dimension, state, summary, detail, commodity }]
export function evidenceRows(person, { kind, date, commodities = [] }) {
  const lang = person.lang ?? (kind === "impressum" ? "de" : kind === "registry_qsa" ? "pt" : null);
  const t = person.title ?? normalizeTitle(person.titleRaw);
  const rows = [];
  const add = (dimension, state, summary, detail = {}, commodity = "") => rows.push({ dimension, state, summary, detail, commodity, translated: !!tr(lang) });
  add("identity", "confirmed_source", `nome publicado no ${SOURCE_TEXT[kind] ?? kind}${kind === "company_site" ? ", com o cargo ao lado" : ""}`, { kind });
  if (person.ended) add("employment", "ended_indication", `a fonte indica que a pessoa não está mais na função ou na empresa${tr(lang)}`, { kind });
  else add("employment", "confirmed_source", `vínculo com a empresa segundo a fonte de ${date} (não garante que continua hoje)`, { kind });
  // Descrição da pessoa no próprio site que menciona compras ou comércio: indício (não confirma a função).
  if (person.bioPurchasing && !t.purchasing) add("role", "indication", `a descrição da pessoa no site menciona compras ou comércio${tr(lang)}`, { function: "purchasing_bio", pt: "compras ou comércio (indício pela descrição)", en: "purchasing or trading (indication from profile text)", es: "compras o comercio (indicio por la descripción)", purchasing: true, indication: true });
  if (t.confirmed) add("role", "confirmed_source", `${t.pt}${t.purchasing ? "" : " — função de compras não comprovada"}${tr(lang)}`, { function: t.function, pt: t.pt, en: t.en, es: t.es, purchasing: t.purchasing });
  else add("role", "not_confirmed", `${t.pt ?? "cargo não publicado"}${tr(lang)}`, { function: null });
  for (const c of commodities) {
    let sc = commodityScope(person.context ?? person.titleRaw ?? "", c, t.function);
    let state = sc.scope === "declared" ? "confirmed_source" : sc.scope === "raw_materials" ? "indication" : "not_confirmed";
    // Pela descrição da pessoa (e não pelo cargo): no máximo indício.
    if (state !== "confirmed_source" && person.bio && (t.purchasing || person.bioPurchasing)) {
      const viaBio = commodityScope(person.bio, c, "purchasing");
      if (viaBio.scope === "declared") { sc = { scope: "declared_bio", pt: "a descrição da pessoa cita esta commodity junto de compras ou comércio (indício)" }; state = "indication"; }
    }
    add("commodity", state, `${sc.pt}${sc.scope === "declared" ? tr(lang) : ""}`, { scope: sc.scope, otherCommodity: sc.commodity ?? null }, c);
  }
  if (person.email && person.emailScope === "personal" && !person.emailNote) add("contact", "confirmed_source", "e-mail profissional publicado junto do nome da pessoa (entrega não validada)", { channel: "email" });
  else if (person.email && person.emailNote) add("contact", "conflict", person.emailNote, { channel: "email" });
  else if (person.email) add("contact", "not_confirmed", "só o e-mail geral da empresa está publicado: não é contato da pessoa", { channel: "email", generic: true });
  if (person.phone) add("contact", "indication", "telefone publicado junto da pessoa (pode ser o da empresa)", { channel: "phone" });
  return rows;
}

// Linhas gravadas de UMA pessoa → leitura por dimensão para a commodity pedida, pendências e revisão.
// rows: [{ dimension, state, summary, detail_json, commodity, source_kind, source_url, source_lang, translated, fact_date }]
export function personReading(rows, { commodity = null } = {}) {
  const latest = (dim, filter = () => true) => rows.filter((r) => r.dimension === dim && filter(r)).sort((a, b) => (a.fact_date < b.fact_date ? 1 : -1));
  const pick = (dim, filter) => latest(dim, filter)[0] ?? null;
  const view = (r) => (r ? { state: r.state, stateLabel: STATE_LABEL[r.state], summary: r.summary, source: r.source_url, sourceKind: r.source_kind, date: r.fact_date, translated: !!r.translated } : null);
  const emp = latest("employment");
  // Vínculo: fontes divergentes (uma atual, outra encerrado) → revisão.
  const kinds = new Set(emp.filter((r) => r.fact_date === emp[0]?.fact_date).map((r) => r.state));
  const employment = emp.length && kinds.has("ended_indication") && kinds.has("confirmed_source") ? { ...view(emp[0]), state: "conflict", stateLabel: STATE_LABEL.conflict, summary: "uma fonte indica vínculo atual e outra, vínculo encerrado" } : view(emp[0]);
  const roles = latest("role");
  const purchasingRole = roles.find((r) => JSON.parse(r.detail_json || "{}").purchasing);
  const role = view(purchasingRole ?? roles[0]);
  const fn = JSON.parse((purchasingRole ?? roles[0])?.detail_json || "{}");
  const com = commodity ? pick("commodity", (r) => r.commodity === commodity) : null;
  const contacts = latest("contact");
  const contact = view(contacts.find((r) => r.state === "confirmed_source") ?? contacts.find((r) => r.state === "conflict") ?? contacts[0]);
  const pending = [];
  if (!employment || employment.state !== "confirmed_source") pending.push("vínculo atual a confirmar");
  if (!fn.purchasing) pending.push("função de compras não comprovada");
  if (commodity && (!com || com.state !== "confirmed_source")) pending.push("responsabilidade por esta commodity não comprovada");
  if (!contact || contact.state !== "confirmed_source") pending.push("contato profissional da pessoa não publicado");
  pending.push("autoridade comercial não confirmada (verificação registrada necessária)");
  const review = [];
  if (employment?.state === "conflict") review.push(employment.summary);
  if (contact?.state === "conflict") review.push(contact.summary);
  return {
    // Cargo publicado (não o indício da descrição) e, à parte, a função de compras considerada.
    ...(() => { const tRow = roles.find((r) => !JSON.parse(r.detail_json || "{}").indication) ?? roles[0]; const td = JSON.parse(tRow?.detail_json || "{}"); return { titlePt: td.pt ?? tRow?.summary ?? null, titleLabels: td.pt ? { pt: td.pt, en: td.en, es: td.es } : null }; })(),
    function: fn.function ?? null, purchasing: !!fn.purchasing, purchasingBasis: fn.indication ? "indício pela descrição da pessoa" : fn.purchasing ? "cargo publicado" : null,
    identity: view(pick("identity")), employment, role, commodity: com ? { ...view(com), scope: JSON.parse(com.detail_json || "{}").scope } : commodity ? { state: "not_confirmed", stateLabel: STATE_LABEL.not_confirmed, summary: "sem leitura para esta commodity" } : null,
    contact, pending, review,
    // Classificação para a tela: pertinente à compra só com função de compras E commodity declarada (ou matérias-primas como indício).
    level: fn.purchasing && com?.state === "confirmed_source" ? "purchasing_commodity" : fn.purchasing && com?.state === "indication" ? "purchasing_related" : fn.purchasing && ["other_category", "other_commodity"].includes(JSON.parse(com?.detail_json ?? "{}").scope ?? (com?.scope)) ? "purchasing_other" : fn.purchasing ? "purchasing_unknown_scope" : "possible_match",
  };
}
export const LEVEL_LABEL = {
  purchasing_other: "compras de outra categoria ou commodity (não pertinente a esta commodity)",
  purchasing_commodity: "responsável por compras desta commodity (sustentado pela fonte)",
  purchasing_related: "compras ou comércio com indício para esta commodity (matérias-primas ou descrição da pessoa)",
  purchasing_unknown_scope: "compras, sem alcance da commodity informado",
  possible_match: "possível correspondência (sem função de compras comprovada)",
};
export { FUNCTIONS };

// Situação da empresa para a tela: o melhor nível entre as pessoas, para a commodity pedida, ou o estado da pesquisa.
const ORDER = ["purchasing_commodity", "purchasing_related", "purchasing_unknown_scope", "purchasing_other", "possible_match"];
export function companyBuyerStatus({ evidence = [], research = null, commodity = null }) {
  const byPerson = new Map();
  for (const e of evidence) (byPerson.get(e.person_id) ?? byPerson.set(e.person_id, []).get(e.person_id)).push(e);
  const levels = [...byPerson.values()].map((rows) => personReading(rows, { commodity }).level);
  const best = ORDER.find((l) => levels.includes(l)) ?? null;
  const sources = research ? JSON.parse(research.sources_json || "[]") : [];
  const incomplete = sources.some((x) => ["unavailable", "blocked", "blocked_by_robots", "js_required", "redirect_other_domain", "inaccessible"].includes(x.status));
  const state = best ?? (!research ? "not_researched" : incomplete ? "incomplete" : "none");
  const LABEL = { ...LEVEL_LABEL, none: "nenhuma pessoa com cargo publicado nas fontes lidas", incomplete: "pesquisa de pessoas incompleta (fonte indisponível)", not_researched: "responsáveis por compras ainda não pesquisados" };
  return { state, label: LABEL[state], people: byPerson.size, purchasing: levels.filter((l) => l.startsWith("purchasing_") && l !== "purchasing_other").length };
}
