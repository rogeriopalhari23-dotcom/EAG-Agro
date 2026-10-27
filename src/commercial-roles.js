// Papel comercial da empresa para a commodity pesquisada (2026-10-27): uma taxonomia única para o Radar Internacional, a
// prospecção automática, as Rodadas e o reaproveitamento de empresas. Função pura; cada módulo só traduz as suas fontes
// em SINAIS e grava o consolidado.
//   - consumer_processor: utiliza ou transforma a commodity (torrefação, fábrica de ração, indústria);
//   - importer: atividade de importação sustentada por fonte;
//   - trader: negocia a commodity;
//   - distributor: revende ou distribui (atacado);
//   - desconhecido: nenhum papel com fundamento.
// Regras:
//   - uma empresa pode ter vários papéis, cada um com o próprio fundamento (torrefação que importa mantém os dois);
//   - o sinal vale para a commodity dele: importar café não comprova importar milho. Sinal de outra commodity só aparece
//     como "em outra commodity", nunca conta;
//   - declaração genérica (sem a commodity) é indício, nunca atividade declarada; nenhuma delas comprova compra atual,
//     importação do Brasil nem poder de decisão de uma pessoa;
//   - nome, domínio ou palavra isolada não geram sinal (quem traduz a fonte só emite sinal de frase, código de atividade
//     ou etiqueta da fonte);
//   - sinal positivo e sinal negativo para o mesmo papel (ou "não compra", de qualquer fonte) = conflito: o papel não conta
//     e vai para revisão, com as duas fontes;
//   - a mesma empresa em várias fontes tem o papel uma vez, com todas as fontes no fundamento.
// Sinal: { role, state: "declared" | "indication", negates?: true, commodity: string | null, source, url, date, quote }
//   role "any" com negates = a fonte descreve atividade incompatível com compra (ex.: prestador de serviço).
export const ROLES = ["consumer_processor", "importer", "trader", "distributor"];
export const ROLE_LABEL = { consumer_processor: "consumidor/processador", importer: "importador", trader: "trader/comercializadora", distributor: "distribuidor/atacadista", unknown: "papel desconhecido" };
export const STATE_LABEL = { declared: "atividade declarada", indication: "indício", conflict: "conflito entre fontes" };
export const TRADE_ROLES = new Set(["importer", "trader", "distributor"]);
// Papel de segmento (configuração da rodada, vocabulário do Radar): comércio × consumo.
const TRADE_SEGMENT = new Set(["trader", "distributor", "importer", "reseller", "wholesaler", "trade"]);
export const segmentKind = (role) => (TRADE_SEGMENT.has(String(role ?? "").toLowerCase()) ? "trade" : "consumer");

const clean = (sg) => ({ role: sg.role, state: sg.state === "declared" ? "declared" : "indication", ...(sg.negates ? { negates: true } : {}), commodity: sg.commodity || null, source: sg.source ?? null, url: sg.url ?? null, date: sg.date ?? null, quote: sg.quote ? String(sg.quote).slice(0, 300) : null });
const sigKey = (sg) => `${sg.role}|${sg.negates ? 1 : 0}|${sg.commodity ?? ""}|${sg.url ?? sg.source ?? ""}|${sg.quote ?? ""}`;

// Junta listas de sinais sem repetir (mesmo papel, sentido, commodity, fonte e trecho).
export function mergeSignals(...lists) {
  const m = new Map();
  for (const sg of lists.flat().filter((x) => x && x.role)) m.set(sigKey(clean(sg)), clean(sg));
  return [...m.values()];
}

// → { roles: [{ role, label, state, stateLabel, basis }], unknown, multiple, review: [{ role, reason, basis }], otherCommodity }
export function consolidateRoles(signals, commodity) {
  const all = mergeSignals(signals ?? []);
  const mine = all.filter((sg) => !sg.commodity || !commodity || sg.commodity === commodity);
  const other = all.filter((sg) => sg.commodity && commodity && sg.commodity !== commodity && !sg.negates);
  const roles = [], review = [];
  for (const role of ROLES) {
    const pos = mine.filter((sg) => sg.role === role && !sg.negates);
    if (!pos.length) continue;
    const neg = mine.filter((sg) => sg.negates && (sg.role === role || sg.role === "any"));
    const basis = [...pos, ...neg];
    if (neg.length) {
      roles.push({ role, label: ROLE_LABEL[role], state: "conflict", stateLabel: STATE_LABEL.conflict, basis });
      review.push({ role, reason: `${ROLE_LABEL[role]}: ${pos.map((x) => x.source ?? "fonte").join(", ")} indica; ${neg.map((x) => x.source ?? "fonte").join(", ")} contradiz`, basis });
      continue;
    }
    // Atividade declarada só quando a própria fonte declara para ESTA commodity; genérica fica como indício.
    const state = pos.some((x) => x.state === "declared" && (!commodity || x.commodity === commodity)) ? "declared" : "indication";
    roles.push({ role, label: ROLE_LABEL[role], state, stateLabel: STATE_LABEL[state], basis });
  }
  const counted = roles.filter((r) => r.state !== "conflict");
  const otherCommodity = [...new Map(other.map((x) => [`${x.role}|${x.commodity}`, { role: x.role, label: ROLE_LABEL[x.role], commodity: x.commodity }])).values()];
  return { roles, unknown: counted.length === 0, multiple: counted.length > 1, review, otherCommodity };
}

const counted = (c) => (c?.roles ?? []).filter((r) => r.state !== "conflict");
export const hasRole = (c, role) => counted(c).some((r) => r.role === role);
export const hasTradeRole = (c) => counted(c).some((r) => TRADE_ROLES.has(r.role));

// Cabe no segmento? Consumo exige consumidor/processador; comércio exige importador, trader ou distribuidor. Conflito não
// conta em nenhum (fica para revisão). Empresa com os dois papéis conta nos dois segmentos, uma vez em cada.
export function fitsSegment(c, segmentRole) {
  return segmentKind(segmentRole) === "trade" ? hasTradeRole(c) : hasRole(c, "consumer_processor");
}

// Filtro da tela: um papel, "unknown", "multiple" (mais de um papel) ou "review" (ambiguidade concreta).
export const ROLE_FILTERS = ["consumer_processor", "importer", "trader", "distributor", "multiple", "unknown", "review"];
export function matchesRoleFilter(c, filter) {
  if (!filter || filter === "all") return true;
  if (filter === "multiple") return !!c?.multiple;
  if (filter === "unknown") return !!c?.unknown;
  if (filter === "review") return (c?.review ?? []).length > 0;
  return hasRole(c, filter);
}

// Perfil comprador da taxonomia antiga (buyer_profiles), mantendo a prioridade aprovada: com uso da commodity, possível
// consumidora final (mesmo se também importa); só comércio, trader/distribuidor (classificação à parte, K3); sem papel,
// perfil não confirmado. Nunca promove a "confirmada".
export function profileClassFor(c) {
  if (hasRole(c, "consumer_processor")) return "possible_final_consumer";
  if (hasTradeRole(c)) return "trader_distributor";
  return "unconfirmed";
}

// Resumo curto para a tela e o relatório: "importador (atividade declarada) + consumidor/processador (indício)".
export function rolesSummary(c) {
  const list = (c?.roles ?? []).map((r) => `${r.label} (${r.stateLabel})`);
  return list.length ? list.join(" + ") : ROLE_LABEL.unknown;
}

// Sinal de código de atividade ou etiqueta de fonte (registro oficial, mapa, diretório): sempre indício.
export const activitySignal = (role, { commodity, source, url, date, quote }) => ({ role, state: "indication", commodity: commodity ?? null, source, url, date, quote });
