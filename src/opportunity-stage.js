// Maturidade da oportunidade (procedimento de qualificação do cliente e checklists de diligência da EAG, recebidos em
// 22/10/2026). Função pura sobre os campos da demanda e os fatos já registrados: nada é gravado, aprovado ou enviado.
// - Fase calculada só com o que foi informado (campo confirmado ou "não se aplica"); desconhecido continua desconhecido.
// - Perguntas: só as que faltam, do banco de perguntas do procedimento, no idioma da política do país (R28.20). São
//   sugestões para Rogério escolher; não entram em ficha nem em envio automático.
// - Diligência: indicação verde/amarela/vermelha a partir das verificações existentes. Não é aprovação nem KYC.
// - Documentos (LOI/ICPO, KYC, dados bancários…) só a partir da fase em que o procedimento os admite.
// O cadastro da empresa no CRM da EAG antes do primeiro contato continua sendo passo de Rogério, fora do Compass.
import { amountMT } from "./demand.js";
import { languageForCountry } from "./language.js";

const Q = {
  specification: {
    "pt-BR": "Poderia, por favor, confirmar a especificação exata do produto desejado?",
    en: "Could you please confirm the exact product specification required?",
    es: "¿Podría confirmar la especificación exacta del producto requerido?",
  },
  volume_per_operation: {
    "pt-BR": "Por favor, confirme a quantidade necessária em toneladas métricas.",
    en: "Please confirm the required quantity in metric tons.",
    es: "Por favor, confirme la cantidad requerida en toneladas métricas.",
  },
  operations_per_year: {
    "pt-BR": "Trata-se de um embarque único ou de um programa recorrente de compras?",
    en: "Is this a one-time shipment or a recurring purchasing program?",
    es: "¿Se trata de un embarque único o de un programa de compras recurrente?",
  },
  destination_country: {
    "pt-BR": "Qual é o país de destino?",
    en: "Please confirm the destination country.",
    es: "Por favor, confirme el país de destino.",
  },
  delivery_location: {
    "pt-BR": "Qual é o porto de destino?",
    en: "Please confirm the destination port.",
    es: "Por favor, confirme el puerto de destino.",
  },
  incoterm: {
    "pt-BR": "Por favor, confirme o Incoterm de sua preferência: FOB, CFR ou CIF.",
    en: "Please confirm your preferred Incoterm: FOB, CFR or CIF.",
    es: "Por favor, confirme el Incoterm de su preferencia: FOB, CFR o CIF.",
  },
  packaging: {
    "pt-BR": "Por favor, confirme a embalagem de sua preferência.",
    en: "Please confirm your preferred packaging.",
    es: "Por favor, confirme el embalaje de su preferencia.",
  },
  payment_method: {
    "pt-BR": "Por favor, confirme as condições ou o instrumento de pagamento de sua preferência.",
    en: "Please confirm your preferred payment terms/instrument.",
    es: "Por favor, confirme las condiciones o el instrumento de pago de su preferencia.",
  },
  required_date: {
    "pt-BR": "Qual é o período esperado para o embarque?",
    en: "What is the expected shipment period?",
    es: "¿Cuál es el período previsto para el embarque?",
  },
  volume_unit: {
    "pt-BR": "Por favor, confirme a necessidade exata em toneladas métricas (por embarque e por mês).",
    en: "Please confirm the exact requirement in metric tons (per shipment and per month).",
    es: "Por favor, confirme la necesidad exacta en toneladas métricas (por embarque y por mes).",
  },
  final_buyer: {
    "pt-BR": "Por favor, confirme qual pessoa jurídica atuará como compradora/importadora.",
    en: "Please confirm the legal entity that will act as buyer/importer.",
    es: "Por favor, confirme qué persona jurídica actuará como compradora/importadora.",
  },
};
// Mercado interno (checklist de diligência — Brasil): perguntas próprias, sempre em português.
const QBR = {
  volume_per_operation: "Qual é o volume por entrega, em toneladas?",
  delivery_location: "Qual é a cidade (ou o local) de entrega?",
  payment_method: "Qual é a forma de pagamento pretendida?",
  required_date: "Qual é o prazo de entrega esperado?",
  specification: "Qual é a especificação exigida do produto?",
  operations_per_year: "É uma compra pontual ou recorrente? Com que frequência?",
  packaging: "Qual é a embalagem necessária (granel, big bag, sacaria)?",
};
const LABEL = {
  specification: "especificação",
  volume_per_operation: "quantidade",
  operations_per_year: "frequência",
  destination_country: "país de destino",
  delivery_location: "porto ou local de entrega",
  incoterm: "Incoterm",
  packaging: "embalagem",
  payment_method: "condição de pagamento",
  required_date: "período de embarque",
  buyer_profile: "tipo de empresa",
  decision_maker: "responsável pela compra",
};
// Procedimento §6: RFQ comercialmente completa. Embalagem e frequência admitem "não se aplica" no formulário.
const RFQ_INTL = ["specification", "volume_per_operation", "operations_per_year", "destination_country", "delivery_location", "incoterm", "packaging", "payment_method", "required_date"];
// Procedimento §3 (fase 1): o mínimo para existir necessidade concreta.
const NEED = ["volume_per_operation"];
// Checklist interno, fase 1: obrigatório antes de preço indicativo (CNPJ e responsável vêm de outros registros).
const PREQUAL_BR = ["volume_per_operation", "delivery_location", "payment_method", "buyer_profile"];
const RFQ_BR = ["specification", "volume_per_operation", "operations_per_year", "delivery_location", "packaging", "payment_method", "required_date"];

const DOCS_INTL = ["LOI", "ICPO", "KYC", "Company Profile (perfil da empresa)", "Certificate of Incorporation (constituição)", "Company Registration (registro)", "dados dos responsáveis e documentação dos signatários", "dados bancários", "BCL ou RWA, quando aplicável", "outros documentos exigidos pelo fornecedor ou pela estrutura da operação"];
const DOCS_BR = {
  interest: ["pedido formal por e-mail", "dados completos de faturamento", "responsável financeiro"],
  reserve: ["contrato social", "documento do sócio (se o volume for relevante)", "consulta Serasa / Boa Vista", "referência bancária (quando aplicável)"],
};
const ACTIVITY_OK = new Set(["confirmed_final_consumer", "trader_distributor"]);

function known(rows) {
  const by = Object.fromEntries((rows ?? []).map((r) => [r.field_key, r]));
  const has = (k) => by[k]?.field_status === "confirmed" || by[k]?.field_status === "not_applicable";
  const value = (k) => {
    const r = by[k];
    if (r?.field_status !== "confirmed" || r.value_json == null) return undefined;
    try { return JSON.parse(r.value_json); } catch { return undefined; }
  };
  return { has, value };
}

// facts: { registrationId, registrationType, website, identityConfirmed, authorityConfirmed,
//          sanctions: "clear"|"review"|"blocked"|"unavailable", maxRiskSeverity, riskCount, responsibleKnown }
export function opportunityStage({ market, countryCode, finalBuyerRequired = false, fields = [], facts = {} }) {
  const f = known(fields);
  const national = market === "national";
  const lang = national ? { language: "pt-BR" } : languageForCountry(countryCode);
  const ask = (k) => {
    if (national) return { field: k, label: LABEL[k] ?? k, text: QBR[k] ?? Q[k]?.["pt-BR"], language: "pt-BR" };
    const q = Q[k];
    return { field: k, label: LABEL[k] ?? k, text: lang.language ? q[lang.language] : null, textPt: q["pt-BR"], language: lang.language };
  };
  const missing = (list) => list.filter((k) => !f.has(k));
  const diligence = diligenceOf({ national, f, facts });
  const base = {
    market: national ? "national" : "international",
    language: lang.language,
    languageNote: lang.language ? null : "Idioma do país pendente de decisão (L1): perguntas só em português, para referência.",
    diligence,
    crmReminder: "Antes do primeiro contato: registrar a empresa no CRM da EAG (passo seu, fora do Compass; o Compass não registra nem bloqueia).",
    notice: "Indicação calculada sobre os campos e verificações registrados. Não aprova a oportunidade, não libera preço, ficha ou envio, e as perguntas não são enviadas sozinhas.",
  };

  if (national) {
    const pre = missing(PREQUAL_BR);
    const cnpj = facts.registrationType === "CNPJ" && !!facts.registrationId;
    const gaps = [...(cnpj ? [] : ["CNPJ"]), ...(facts.responsibleKnown || f.has("decision_maker") ? [] : ["nome do responsável"]), ...pre.map((k) => LABEL[k])];
    if (gaps.length)
      return { ...base, phase: "br_prequalification", phaseLabel: "Pré-qualificação (antes de preço indicativo)", missing: gaps,
        questions: pre.filter((k) => QBR[k]).map(ask),
        checks: ["consulta na Receita Federal", "consulta dos sócios", "pesquisa Google"],
        documentsNow: [], documentsLater: [...DOCS_BR.interest, ...DOCS_BR.reserve],
        nextStep: `Completar a pré-qualificação: ${gaps.join(", ")}.` };
    const rest = missing(RFQ_BR);
    return { ...base, phase: "br_indicative", phaseLabel: "Pré-qualificação completa — preço indicativo (spot, não vinculante) possível",
      missing: rest.map((k) => LABEL[k]), questions: rest.filter((k) => QBR[k]).map(ask),
      checks: diligence.items.filter((i) => i.state !== "ok").map((i) => i.label),
      documentsNow: diligence.result === "green" ? DOCS_BR.interest : [],
      documentsLater: DOCS_BR.reserve,
      rules: ["Nunca enviar FCO sem diligência.", "Nunca aceitar pedido verbal como compromisso.", "Volume alto exige documentação reforçada.", "Sem validação dos documentos de reserva, não reservar o produto."],
      nextStep: diligence.result === "red" ? "Não avançar sem validação adicional (diligência com alerta)."
        : rest.length ? `Completar o pedido: ${rest.map((k) => LABEL[k]).join(", ")}.` : "Se o cliente aceitar o preço indicativo: pedir o pedido formal por e-mail, faturamento e responsável financeiro." };
  }

  if (missing(NEED).length)
    return { ...base, phase: "discovery", phaseLabel: "Fase 1 — interesse genérico: descobrir a necessidade",
      missing: missing(["specification", "volume_per_operation", "operations_per_year", "destination_country", "packaging"]).map((k) => LABEL[k]),
      questions: missing(["specification", "volume_per_operation", "operations_per_year", "destination_country", "packaging"]).map(ask),
      documentsNow: [], documentsLater: DOCS_INTL,
      avoid: ["pedir LOI, KYC completo ou dados bancários", "mobilizar fornecedores ou pedir cotações", "enviar preço sem entender a operação"],
      nextStep: "Fazer poucas perguntas objetivas para transformar o interesse em necessidade concreta." };
  const rfq = missing(RFQ_INTL);
  if (rfq.length)
    return { ...base, phase: "rfq_incomplete", phaseLabel: "Fase 2 — RFQ incompleta: completar só o que falta",
      missing: rfq.map((k) => LABEL[k]), questions: rfq.map(ask), documentsNow: [], documentsLater: DOCS_INTL,
      avoid: ["repetir perguntas já respondidas", "pedir LOI/ICPO ou KYC antes de a operação estar definida"],
      nextStep: `Completar a RFQ: ${rfq.map((k) => LABEL[k]).join(", ")}.` };
  // Fase 2 avançada: pontos a confirmar antes da diligência.
  const confirm = [];
  const vol = f.value("volume_per_operation");
  if (vol && amountMT(vol) == null) confirm.push(ask("volume_unit"));
  const finalBuyer = f.value("final_buyer");
  if (finalBuyer === false || (finalBuyerRequired && finalBuyer !== true)) confirm.push(ask("final_buyer"));
  if (confirm.length)
    return { ...base, phase: "rfq_to_confirm", phaseLabel: "Fase 2 avançada — confirmar pontos críticos",
      missing: confirm.map((q) => q.field === "final_buyer" ? "comprador efetivo (em nome de quem atua, mandato, quem importa)" : "quantidade em toneladas métricas"),
      questions: confirm, documentsNow: [], documentsLater: DOCS_INTL,
      avoid: ["tratar volume extraordinário com menos diligência"],
      nextStep: "Confirmar os pontos críticos antes da diligência preliminar." };
  return { ...base, phase: "diligence", phaseLabel: "Fase 3 — RFQ completa: diligência preliminar",
    missing: diligence.items.filter((i) => i.state !== "ok").map((i) => i.label), questions: [],
    documentsNow: diligence.result === "green" ? DOCS_INTL : [], documentsLater: diligence.result === "green" ? [] : DOCS_INTL,
    documentsNote: "Fase 4: solicitar só o que a commodity, o fornecedor e a modalidade financeira exigirem, depois de validar disponibilidade e faixa de preço com interesse das partes.",
    nextStep: diligence.result === "red" ? "Não avançar sem validação adicional." : diligence.result === "yellow" ? "Esclarecer as pendências da diligência antes de mobilizar fornecedores." : "Validar disponibilidade e faixa de preço; havendo interesse das partes, seguir para a documentação (fase 4)." };
}

function diligenceOf({ national, f, facts }) {
  const items = [];
  const add = (key, label, state, note = null) => items.push({ key, label, state, note });
  const registry = f.value("company_registry_status");
  add("registry", national ? "CNPJ ativo na Receita Federal" : "registro comercial da empresa",
    registry === "inactive" ? "alert" : registry === "verified_active" && facts.registrationId ? "ok" : "pending",
    registry === "partially_verified" ? "verificado em parte" : null);
  add("website", "site oficial e domínio", facts.website ? "ok" : "pending", facts.website ? null : "sem site oficial é sinal de alerta a esclarecer");
  const activity = f.value("buyer_profile");
  add("activity", "atividade compatível com o produto", ACTIVITY_OK.has(activity) ? "ok" : "pending");
  add("contact", "vínculo comprovável do contato com a empresa", facts.identityConfirmed ? "ok" : "pending");
  add("authority", "poder de compra do contato neste produto", facts.authorityConfirmed ? "ok" : "pending");
  add("sanctions", "triagem de sanções atual", { clear: "ok", blocked: "alert" }[facts.sanctions] ?? "pending",
    facts.sanctions === "review" ? "possível correspondência em revisão" : facts.sanctions === "unavailable" || !facts.sanctions ? "triagem ausente ou vencida" : null);
  const sev = Number(facts.maxRiskSeverity ?? 0);
  if (facts.riskCount) add("risks", "riscos registrados", sev >= 15 ? "alert" : "pending", `${facts.riskCount} registro(s), maior severidade ${sev}/20`);
  const result = items.some((i) => i.state === "alert") ? "red" : items.some((i) => i.state === "pending") ? "yellow" : "green";
  return { result, resultLabel: { green: "Coerente (verde)", yellow: "Requer confirmação (amarelo)", red: "Alto risco (vermelho)" }[result], items,
    note: facts.riskCount ? null : "Nenhum risco registrado não prova ausência de risco." };
}
