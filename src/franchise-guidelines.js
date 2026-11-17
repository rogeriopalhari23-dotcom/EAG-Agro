// Diretrizes comerciais da franquia (EAG Agro), uma configuração única por produto e mercado.
// Fontes recebidas em 17/11/2026, lidas por inteiro:
// - planilha "EAG_Agro_Diretrizes_Prospecao_2026 .xlsm": aba GUIA (tabela de 12/11/2026, 13 perfis) e 11 abas
//   detalhadas (02–10, 12, 13). As abas "01 Acucar MI" e "11 Soja EX" são citadas na GUIA, mas não vieram no arquivo:
//   esses dois perfis ficam só com a linha da tabela e o detalhamento pendente (nada herdado de outra aba).
// - documento "PROMPT PESQUISA DE COMPRADORES - FRANQUEADOS EAG R01.pdf" (24 p.): ficha de diretrizes, filtros,
//   pontuação, classificação, funções de decisão e níveis de acesso (regras em src/offer-fit.js).
// O que está aqui são diretrizes de busca: não comprovam estoque, disponibilidade, preço, frete, benefício tributário
// nem autorizam operação (GUIA, "Como usar" 3). A oferta que vincula condições é outra coisa (src/offers.js).
// Textos entre aspas são cópia literal da planilha; o restante é normalização (país pelo cadastro de países, município
// pelo cadastro do IBGE, polo ou área quando o nome não é município). Nenhum município, raio ou país foi acrescentado.

export const GUIDELINES_VERSION = "eag-diretrizes-2026-11-12";
export const GUIDELINES_SOURCE = {
  workbook: "EAG_Agro_Diretrizes_Prospecao_2026 .xlsm",
  table: "GUIA — Diretrizes comerciais por commodity e mercado • 12/11/2026",
  document: "PROMPT PESQUISA DE COMPRADORES - FRANQUEADOS EAG R01.pdf",
  receivedAt: "2026-11-17",
  // A data do documento identifica a versão das diretrizes; não é vencimento.
  documentDate: "2026-11-12",
  documentDateIsExpiry: false,
};
// "Como usar" da GUIA, literal.
export const HOW_TO_USE = [
  "1. Abra a aba do produto e mercado. Busque compradores somente nas regiões indicadas, priorizando os polos próximos à origem.",
  "2. Se o comprador tem volume compatível, valide com a EAG o local real de carregamento, o preço, o frete e os tributos antes de enviar proposta.",
  "3. Os países e polos apresentados são diretrizes de prospecção, não promessa de preço final, estoque, fornecimento ou benefício tributário.",
  "4. O acompanhamento comercial permanece no CRM da EAG. Esta planilha é exclusivamente orientativa.",
];

// Lugar citado numa aba. kind: country (ISO pelo cadastro de países), municipality (cadastro do IBGE, com UF) ou area
// (polo, região metropolitana, porto ou trecho de país: orienta a busca, não é município nem raio).
const country = (raw, iso2, note) => ({ kind: "country", raw, iso2, ...(note ? { note } : {}) });
const city = (raw, uf) => ({ kind: "municipality", raw, uf });
const area = (raw, note) => ({ kind: "area", raw, note });

// Quantidades: unidade explícita; "A consultar" fica pendente (quantity null), nunca zero.
// Unidades: t (tonelada métrica), sc60 (saca de 60 kg), L, m3, container (contagem, sem conversão própria).
const qty = (value, unit) => ({ value, unit });
// Condição de pagamento ou de entrega: texto original preservado; "A combinar" e "Sobre rodas" ficam pendentes.
// "Sobre rodas": não há definição nas regras comerciais da EAG já documentadas no Compass (busca em docs/ e src/ em
// 17/11/2026); a expressão fica como está, e pagamento, carregamento, frete e transferência de responsabilidade
// continuam a confirmar. Não é traduzida para antecipado, à vista, FOB, CIF ou outro Incoterm.
const pending = (raw, note) => ({ raw, status: "pending", ...(note ? { note } : {}) });
const SOBRE_RODAS_NOTE = "Expressão original da EAG, sem definição documentada: pagamento, carregamento, frete e transferência de responsabilidade a confirmar. Não equivale a pagamento antecipado, à vista, FOB, CIF ou outro Incoterm.";

const ref = (url) => ({ url, label: "BASE DE CONSULTA", indicatedBy: "franquia EAG", consulted: false,
  note: "Referência indicada pela franquia (estatística, notícia ou documento logístico): não comprova comprador individual, estoque nem condição atual da oferta. Só é marcada como consultada quando acessada." });

export const GUIDELINES = [
  {
    key: "acucar-mi", tab: "01 Acucar MI", product: "Açúcar", market: "domestic", commodity: "sugar", productIds: [],
    detail: "pending",
    detailNote: "Aba 01 Acucar MI não recebida: pagamento, apresentação, origem, cidades e perfil continuam pendentes; nada é herdado de outra aba.",
    summary: { minimum: "600 toneladas", where: "Interior de SP; Grande SP; sul/Triângulo de MG; norte do PR" },
    minimum: { raw: "600 toneladas", quantity: qty(600, "t") },
  },
  {
    key: "acucar-ex",
    buyerSegments: [{ role: "importer", label: "importadores de açúcar em contêiner" }, { role: "distributor", label: "distribuidores e redes atacadistas" }, { role: "consumer_processor", label: "empacotadores e refinadores" }], tab: "02 Acucar EX", product: "Açúcar", market: "export", commodity: "sugar",
    // IC45/IC150 sob confirmação da oferta; VHP não é substituto.
    productIds: ["product-06", "product-07"], excludedProductIds: ["product-08"],
    detail: "received",
    summary: { minimum: "600 toneladas", where: "África, Oriente Médio, sul/sudeste da Ásia e Europa" },
    presentation: "Exportação exclusivamente em contêiner; especificação IC45/IC150 sob confirmação da oferta.",
    minimum: { raw: "600 toneladas", quantity: qty(600, "t") },
    origin: { raw: "Brasil • porto de embarque conforme lote", reference: true },
    payment: pending("A combinar"),
    buyerProfile: "Focar importadores de açúcar em contêiner com capacidade de compra e desembaraço.",
    regions: [
      { focus: "principal", region: "África ocidental", places: [country("Gana", "GH"), country("Senegal", "SN"), country("Costa do Marfim", "CI"), country("Nigéria", "NG")], buyers: "Importadores de açúcar, distribuidores e empacotadores", logic: "Rotas marítimas atlânticas e consumo importador." },
      { focus: "principal", region: "África austral / lusófona", places: [country("Angola", "AO"), country("Moçambique", "MZ")], buyers: "Importadores alimentícios e redes atacadistas", logic: "Mercados habituados a comércio marítimo de açúcar." },
      { focus: "principal", region: "Oriente Médio", places: [country("Emirados Árabes Unidos", "AE"), country("Arábia Saudita", "SA"), country("Omã", "OM")], buyers: "Importadores e distribuidores de insumos alimentícios", logic: "Hubs de importação e redistribuição regional." },
      { focus: "principal", region: "Sul e sudeste asiático", places: [country("Bangladesh", "BD"), country("Sri Lanka", "LK"), country("Malásia", "MY"), country("Indonésia", "ID")], buyers: "Importadores, refinadores e grandes distribuidores", logic: "Demanda importadora; comparar frete por contêiner e padrão do açúcar." },
      { focus: "complementar", region: "África oriental", places: [country("Quênia", "KE"), country("Tanzânia", "TZ")], buyers: "Importadores e empacotadores", logic: "Destinos marítimos com demanda industrial e de distribuição." },
      { focus: "complementar", region: "Europa", places: [country("Portugal", "PT"), country("Espanha", "ES")], buyers: "Importadores industriais e de alimentos", logic: "Oportunidades para especificação, documentação e custo entregue adequados." },
    ],
    proposalCriteria: "Prospectar por porto de destino e especificação; cotação deve confirmar contêineres, embalagem, certificados e condição FOB/CFR/CIF.",
    sources: [ref("https://www.gov.br/agricultura/pt-br/assuntos/sustentabilidade/agroenergia/acucar-comercio-exterior-brasileiro-anos-anteriores")],
  },
  {
    key: "etanol-mi",
    buyerSegments: [{ role: "distributor", key: "fuel_distributor", label: "distribuidoras e agentes regulados de combustíveis (habilitação ANP a verificar)" }], tab: "03 Etanol MI", product: "Etanol carburante", market: "domestic", commodity: "ethanol",
    productIds: ["product-09", "product-10"], detail: "received",
    summary: { minimum: "45.000 litros", where: "Polos de SP, BA, PE; eixos vizinhos do Nordeste e de MG" },
    presentation: "Etanol combustível (anidro/hidratado conforme disponibilidade e enquadramento).",
    minimum: { raw: "45.000 litros", quantity: qty(45000, "L") },
    origin: { raw: "Referências BA, PE e interior de SP; confirmar disponibilidade para MI", reference: true },
    payment: pending("A combinar"),
    buyerProfile: "Priorizar distribuidores e outros agentes habilitados na ANP, em polos próximos à origem do lote.",
    regulatory: { requirement: "habilitação aplicável na ANP", appliesTo: "comprador", note: "Verificar por empresa, com fonte e data; a página de perguntas frequentes da ANP não comprova a autorização de uma empresa específica." },
    regions: [
      { focus: "principal", region: "SP • interior", places: [city("Ribeirão Preto", "SP"), city("Piracicaba", "SP"), city("Araraquara", "SP"), city("Campinas", "SP"), city("São José do Rio Preto", "SP")], buyers: "Distribuidores e agentes regulados de combustíveis", logic: "Maior proximidade das origens paulistas e demanda regional." },
      { focus: "principal", region: "SP • distribuição", places: [city("Paulínia", "SP"), city("Sorocaba", "SP"), area("Grande São Paulo", "região metropolitana (SP), não é município")], buyers: "Distribuidoras e bases de abastecimento", logic: "Concentração de bases e mercado consumidor." },
      { focus: "principal", region: "BA • eixos industriais", places: [city("Salvador", "BA"), city("Camaçari", "BA"), city("Feira de Santana", "BA"), city("Alagoinhas", "BA")], buyers: "Distribuidoras autorizadas e bases regionais", logic: "Proximidade relativa das origens baianas." },
      { focus: "principal", region: "PE • litoral e agreste", places: [city("Recife", "PE"), area("Suape", "complexo portuário em PE, não é município"), city("Cabo de Santo Agostinho", "PE"), city("Caruaru", "PE")], buyers: "Distribuidores e agentes autorizados", logic: "Acesso às bases de distribuição e rotas locais." },
      { focus: "complementar", region: "NE • estados vizinhos", places: [city("Maceió", "AL"), city("Aracaju", "SE"), city("João Pessoa", "PB"), city("Campina Grande", "PB")], buyers: "Distribuidoras regionais", logic: "Corredores curtos/médios a partir de PE ou BA, conforme lote." },
      { focus: "complementar", region: "MG • oeste e sul", places: [city("Uberaba", "MG"), city("Uberlândia", "MG"), city("Pouso Alegre", "MG")], buyers: "Distribuidoras e grandes compradores habilitados", logic: "Eixo rodoviário a partir do interior paulista." },
    ],
    proposalCriteria: "Confirmar previamente origem efetiva, tipo anidro/hidratado, base de entrega, regras ANP, frete e tributação específica.",
    sources: [ref("https://www.gov.br/anp/pt-br/acesso-a-informacao/perguntas-frequentes/agente-economico/produtor-biocom")],
  },
  {
    key: "etanol-ex",
    buyerSegments: [{ role: "importer", label: "importadores de biocombustíveis e de combustíveis" }, { role: "distributor", label: "distribuidoras de combustíveis" }, { role: "trader", label: "traders de combustíveis" }, { role: "consumer_processor", label: "misturadores (blenders) e compradores industriais/energéticos" }], tab: "04 Etanol EX", product: "Etanol carburante", market: "export", commodity: "ethanol",
    productIds: ["product-09", "product-10"], detail: "received",
    summary: { minimum: "A consultar", where: "América Central/Caribe; norte da América do Sul; EUA; Europa; Ásia" },
    presentation: "Etanol combustível; tipo e especificação conforme contrato.",
    minimum: pending("A consultar"),
    origin: { raw: "Bahia, Pernambuco e interior de São Paulo", reference: true },
    payment: pending("A combinar"),
    buyerProfile: "Buscar importadores de combustíveis e blenders com habilitações e estrutura de recebimento.",
    regions: [
      { focus: "principal", region: "América Central / Caribe", places: [country("Panamá", "PA"), country("República Dominicana", "DO"), country("Guatemala", "GT"), country("Costa Rica", "CR")], buyers: "Importadores de biocombustíveis e distribuidoras", logic: "Rotas atlânticas a partir de BA/PE e mercado regional de combustíveis." },
      { focus: "principal", region: "Norte da América do Sul", places: [country("Colômbia", "CO"), country("Guiana", "GY"), country("Suriname", "SR")], buyers: "Importadoras e distribuidoras de combustíveis", logic: "Proximidade relativa dos portos brasileiros do Atlântico." },
      { focus: "principal", region: "América do Norte", places: [country("Estados Unidos • costa do Golfo e costa leste", "US", "trecho do país (costa do Golfo e costa leste), não é cidade")], buyers: "Importadores de etanol e traders de combustíveis", logic: "Mercado estruturado para etanol; verificar classificação e conformidade." },
      { focus: "complementar", region: "Europa atlântica", places: [country("Países Baixos", "NL"), country("Portugal", "PT"), country("Espanha", "ES"), country("Reino Unido", "GB")], buyers: "Misturadores, importadores e distribuidores", logic: "Portos e distribuidores com infraestrutura de combustíveis." },
      { focus: "complementar", region: "Ásia oriental", places: [country("Coreia do Sul", "KR"), country("Japão", "JP")], buyers: "Traders e compradores industriais/energéticos", logic: "Mercados importadores; demanda escala e otimização do frete marítimo." },
    ],
    proposalCriteria: "Operação depende de rota marítima, terminal compatível com líquido inflamável, especificação, licenças e modalidade de embarque.",
    sources: [ref("https://www.gov.br/agricultura/pt-br/assuntos/sustentabilidade/agroenergia/etanol-comercio-exterior-brasileiro")],
  },
  {
    key: "oleo-soja-mi",
    buyerSegments: [{ role: "consumer_processor", key: "food_industry", label: "indústrias alimentícias e envase" }, { role: "distributor", key: "oil_wholesaler", label: "atacadistas e distribuidores de óleo" }], tab: "05 Oleo Soja MI", product: "Óleo de soja", market: "domestic", commodity: "soy_oil",
    productIds: ["product-19"], detail: "received",
    summary: { minimum: "136 m³ (136.000 litros)", where: "Norte/noroeste PR; oeste SP; leste/sul MS; oeste SC" },
    // Granel ou envasado conforme confirmação; a indicação PET (marca do fabricante, rótulo em 3 idiomas) é a da aba,
    // preservada como está. O PET de 900 mL é da aba de exportação e não se aplica aqui.
    presentation: "Óleo de soja; granel/envasado conforme apresentação comercial confirmada. (PET com marca do fabricante - rótulo em 3 idiomas (ingles/portugues/espenhol)",
    minimum: { raw: "136 m³ (136.000 litros)", quantity: qty(136, "m3") },
    origin: { raw: "Noroeste do Paraná • referência logística a validar", reference: true },
    payment: pending("A combinar"),
    buyerProfile: "Focar compradores com consumo industrial ou distribuição capaz de absorver o lote mínimo.",
    labelingNote: "Rótulo em três idiomas não comprova conformidade no destino; validade, documentação, embalagem e licenças continuam a confirmar.",
    regions: [
      { focus: "principal", region: "PR • norte/noroeste", places: [city("Maringá", "PR"), city("Londrina", "PR"), city("Paranavaí", "PR"), city("Apucarana", "PR"), city("Umuarama", "PR")], buyers: "Indústrias alimentícias, atacadistas e envase", logic: "Cadeia de abastecimento próxima à origem de referência." },
      { focus: "principal", region: "PR • centro/oeste", places: [city("Campo Mourão", "PR"), city("Cascavel", "PR"), city("Toledo", "PR"), city("Ponta Grossa", "PR")], buyers: "Indústrias e distribuidores de óleo", logic: "Corredores rodoviários intrastaduais." },
      { focus: "principal", region: "SP • oeste/interior", places: [city("Presidente Prudente", "SP"), city("Ourinhos", "SP"), city("Bauru", "SP"), city("Araçatuba", "SP")], buyers: "Distribuidores e indústrias alimentícias", logic: "Acesso regional a partir do norte paranaense." },
      { focus: "complementar", region: "SP • noroeste", places: [city("São José do Rio Preto", "SP"), city("Catanduva", "SP"), city("Ribeirão Preto", "SP")], buyers: "Atacadistas de porte e indústrias", logic: "Viável para estudo com lotes fechados e frete consolidado." },
      { focus: "complementar", region: "MS • leste/sul", places: [city("Dourados", "MS"), city("Naviraí", "MS"), city("Três Lagoas", "MS")], buyers: "Distribuidores e indústrias", logic: "Corredores conectados ao Paraná e interior paulista." },
      { focus: "complementar", region: "SC • oeste", places: [city("Chapecó", "SC"), city("Concórdia", "SC"), city("Joaçaba", "SC")], buyers: "Processadores de alimentos e atacadistas", logic: "Consumo agroindustrial relevante; avaliar frete por litro." },
    ],
    proposalCriteria: "Confirmar modalidade (a granel/envasado), localização real do carregamento, custo por litro entregue e tributação aplicável.",
    sources: [ref("https://www.gov.br/portos-e-aeroportos/pt-br/assuntos/noticias/2026/08/de-norte-a-sul-os-caminhos-que-levam-a-producao-brasileira-ao-mundo")],
  },
  {
    key: "oleo-soja-ex",
    buyerSegments: [{ role: "importer", label: "importadores de óleos comestíveis e de alimentos embalados" }, { role: "distributor", label: "distribuidores, atacadistas e redes de varejo/atacado" }], tab: "06 Oleo Soja EX", product: "Óleo de soja", market: "export", commodity: "soy_oil",
    productIds: ["product-19"], detail: "received",
    summary: { minimum: "5 contêineres", where: "Cone Sul; países andinos; América Central; Caribe; África" },
    presentation: "Óleo de soja envasado em garrafas PET de 900 mL.",
    minimum: { raw: "5 contêineres (136 m³) 136.000 litros", quantity: qty(5, "container") },
    // Equivalência informada pela EAG só para esta diretriz. Não é capacidade universal de contêiner; peso, garrafas,
    // caixas e paletes dependem de confirmação operacional.
    equivalences: [{ from: qty(5, "container"), to: qty(136000, "L"), basis: "informada pela EAG na aba 06 Oleo Soja EX", universal: false }],
    origin: { raw: "Brasil • referência logística PR / porto a confirmar", reference: true },
    payment: pending("A combinar"),
    buyerProfile: "Priorizar importadores de alimentos embalados com distribuição no varejo e atacado.",
    labelingNote: "Rotulagem e idioma não comprovam conformidade no destino; validade (shelf life), documentação, embalagem e licenças continuam a confirmar.",
    regions: [
      { focus: "principal", region: "Cone Sul", places: [country("Paraguai", "PY"), country("Uruguai", "UY"), country("Chile", "CL")], buyers: "Distribuidores, importadores e redes atacadistas", logic: "Mercados regionais com alternativas de transporte terrestre ou marítimo." },
      { focus: "principal", region: "América do Sul • Pacífico", places: [country("Peru", "PE"), country("Colômbia", "CO"), country("Bolívia", "BO")], buyers: "Importadores de óleos comestíveis e redes de distribuição", logic: "Demanda de alimentos de consumo; conferir rota e impostos de importação." },
      { focus: "principal", region: "América Central", places: [country("Panamá", "PA"), country("Costa Rica", "CR"), country("Guatemala", "GT")], buyers: "Importadoras, atacadistas e distribuidores", logic: "Operação em contêiner para mercados com distribuição fracionada." },
      { focus: "complementar", region: "Caribe", places: [country("República Dominicana", "DO"), country("Jamaica", "JM")], buyers: "Distribuidores de alimentos", logic: "Destinos marítimos para óleo de varejo embalado." },
      { focus: "complementar", region: "África atlântica", places: [country("Angola", "AO"), country("Gana", "GH"), country("Senegal", "SN")], buyers: "Importadores e atacadistas de alimentos", logic: "Distribuição de óleo envasado por importadores locais." },
    ],
    proposalCriteria: "Comparar custo posto por garrafa, frete de contêiner, rotulagem/idioma, shelf life, impostos e capacidade de entrada no varejo.",
    sources: [ref("https://www.gov.br/portos-e-aeroportos/pt-br/assuntos/noticias/2026/08/de-norte-a-sul-os-caminhos-que-levam-a-producao-brasileira-ao-mundo")],
  },
  {
    key: "cafe-ex",
    buyerSegments: [{ role: "importer", label: "importadores de café verde" }, { role: "consumer_processor", label: "torrefadores" }, { role: "trader", label: "traders de café" }], tab: "07 Cafe EX", product: "Café verde", market: "export", commodity: "coffee",
    productIds: ["product-05"], detail: "received",
    summary: { minimum: "600 toneladas (MT)", where: "Europa; EUA/Canadá; Japão/Coreia; China/Taiwan; Oriente Médio" },
    // 83+ só para lotes especiais; variedades, classificações e peneiras como na aba.
    presentation: "Arábica e robusta/conilon; comercial, SFC, FC; peneiras 13/14 e 17/18; 83+ para lotes especiais.",
    // Mínimo aplicado à negociação aprovada (aba): não é exigência mensal nem por embarque.
    minimum: { raw: "600 toneladas (MT)", quantity: qty(600, "t"), basis: "negociação aprovada" },
    origin: { raw: "MG, ES e SP • portos Santos e RJ / Vitória conforme lote", reference: true },
    payment: pending("A combinar"),
    buyerProfile: "Buscar importadores de café verde, torrefadores e traders capazes de contratar volumes expressivos.",
    regions: [
      { focus: "principal", region: "Europa • centro/oeste", places: [country("Alemanha", "DE"), country("Bélgica", "BE"), country("Países Baixos", "NL")], buyers: "Importadores de café verde, traders e torrefações", logic: "Mercados líderes do café brasileiro e hubs europeus." },
      { focus: "principal", region: "Europa • mediterrâneo", places: [country("Itália", "IT"), country("Espanha", "ES"), country("Portugal", "PT")], buyers: "Torrefadores e importadores industriais", logic: "Base consolidada de compradores de café verde." },
      { focus: "principal", region: "América do Norte", places: [country("Estados Unidos", "US"), country("Canadá", "CA")], buyers: "Importadores e redes de torrefação", logic: "Alto consumo e importação regular do Brasil." },
      { focus: "principal", region: "Ásia • mercados maduros", places: [country("Japão", "JP"), country("Coreia do Sul", "KR")], buyers: "Traders, torrefadores e importadores especializados", logic: "Demanda relevante por arábica e perfis específicos." },
      { focus: "complementar", region: "Ásia • expansão", places: [country("China", "CN"), country("Taiwan", "TW")], buyers: "Importadores, redes de torrefação e traders", logic: "Mercados relevantes para origens e perfis diversos." },
      { focus: "complementar", region: "Europa / Mediterrâneo oriental", places: [country("Turquia", "TR"), country("Grécia", "GR")], buyers: "Importadores de café verde", logic: "Canais para blends e padrões comerciais." },
      { focus: "complementar", region: "Oriente Médio", places: [country("Emirados Árabes Unidos", "AE"), country("Arábia Saudita", "SA")], buyers: "Importadores e torrefadores", logic: "Hubs de distribuição e consumo de café." },
    ],
    proposalCriteria: "O mínimo de 600 MT informado deve ser aplicado à negociação aprovada. Confirmar defeitos, bebida, peneira, safra, certificado e amostras.",
    sources: [ref("https://www.cecafe.com.br/publicacoes/noticias/brasil-exporta-38-5-mi-sacas-cafe-safra-25-26-20260715/")],
  },
  {
    key: "alcool-mi",
    buyerSegments: [{ role: "consumer_processor", key: "chemical_industry", label: "químicas, cosméticos, saneantes, farmacêuticas e alimentos" }, { role: "distributor", key: "chemical_distributor", label: "distribuidores industriais e químicos" }], tab: "08 Alcool MI", product: "Álcool neutro e industrial", market: "domestic", commodity: "industrial_alcohol",
    productIds: ["product-11", "product-12", "product-13"], detail: "received",
    summary: { minimum: "15.000 litros", where: "Interior SP; sul/Triângulo/centro MG; Grande SP; Vale do Paraíba" },
    presentation: "Álcool neutro/industrial; teor, grau alimentício/farmacêutico/industrial e desnaturação conforme oferta.",
    minimum: { raw: "15.000 litros", quantity: qty(15000, "L") },
    origin: { raw: "Interior de SP e MG", reference: true },
    payment: pending("A combinar"),
    buyerProfile: "Buscar indústrias e distribuidores que utilizem álcool como insumo, com especificação compatível.",
    regions: [
      { focus: "principal", region: "SP • Campinas / Sorocaba", places: [city("Campinas", "SP"), city("Jundiaí", "SP"), city("Americana", "SP"), city("Sorocaba", "SP"), city("Piracicaba", "SP")], buyers: "Químicas, cosméticos, saneantes, distribuidores industriais", logic: "Polo industrial próximo às origens paulistas." },
      { focus: "principal", region: "SP • centro/nordeste", places: [city("Ribeirão Preto", "SP"), city("Araraquara", "SP"), city("São Carlos", "SP"), city("Bauru", "SP"), city("Limeira", "SP")], buyers: "Indústrias químicas, farmacêuticas e alimentos", logic: "Rotas rodoviárias regionais e demanda industrial." },
      { focus: "principal", region: "MG • sul", places: [city("Pouso Alegre", "MG"), city("Varginha", "MG"), city("Poços de Caldas", "MG"), city("Extrema", "MG")], buyers: "Distribuidores, cosméticos e químicos", logic: "Proximidade das origens de MG/SP." },
      { focus: "principal", region: "MG • Triângulo", places: [city("Uberaba", "MG"), city("Uberlândia", "MG"), city("Araguari", "MG")], buyers: "Indústrias químicas e distribuidores", logic: "Acesso a regiões industriais e logísticas mineiras." },
      { focus: "complementar", region: "MG • região metropolitana", places: [city("Belo Horizonte", "MG"), city("Contagem", "MG"), city("Betim", "MG"), city("Sete Lagoas", "MG")], buyers: "Cosméticos, químicos, farmacêuticos e distribuidores", logic: "Escala industrial pode compensar distância de fornecimento." },
      { focus: "complementar", region: "SP • metropolitana", places: [area("Grande São Paulo", "região metropolitana (SP), não é município"), city("Guarulhos", "SP"), area("ABC paulista", "conjunto de municípios (SP), não é município")], buyers: "Químicas, higiene/limpeza e distribuidores", logic: "Mercado industrial denso com rota de entrega recorrente." },
      { focus: "complementar", region: "RJ • Vale do Paraíba", places: [city("Resende", "RJ"), city("Volta Redonda", "RJ"), city("Barra Mansa", "RJ")], buyers: "Indústrias químicas e distribuidores", logic: "Proximidade relativa do eixo industrial SP–RJ." },
    ],
    proposalCriteria: "Conferir destinação e especificação (inclusive grau/teor) e requisitos regulatórios correspondentes antes da cotação.",
    sources: [ref("https://www.gov.br/agricultura/pt-br/assuntos/politica-agricola/infraestrutura-e-logistica/infraestrutura-e-logistica")],
  },
  {
    key: "alcool-ex",
    buyerSegments: [{ role: "importer", label: "importadores de insumos químicos e industriais" }, { role: "distributor", label: "distribuidores químicos" }, { role: "consumer_processor", label: "indústrias (químicas, cosméticos)" }, { role: "trader", label: "traders" }], tab: "09 Alcool EX", product: "Álcool neutro e industrial", market: "export", commodity: "industrial_alcohol",
    productIds: ["product-11", "product-12", "product-13"], detail: "received",
    summary: { minimum: "5 contêineres", where: "Mercosul; América do Sul; América Central; Caribe; Europa; África" },
    presentation: "Álcool neutro e industrial; acondicionamento e grau conforme oferta confirmada.",
    // Volume em litros não informado: a equivalência do óleo não se aplica aqui.
    minimum: { raw: "5 contêineres", quantity: qty(5, "container") },
    origin: { raw: "Brasil • origem e porto de embarque a confirmar", reference: true },
    payment: pending("A combinar"),
    buyerProfile: "Buscar importadores industriais com consumo recorrente e estrutura para desembaraço de produto químico.",
    regions: [
      { focus: "principal", region: "Mercosul", places: [country("Paraguai", "PY"), country("Uruguai", "UY"), country("Argentina", "AR")], buyers: "Distribuidores químicos, indústrias e traders", logic: "Alternativas de atendimento regional e cadeias industriais próximas." },
      { focus: "principal", region: "América do Sul", places: [country("Chile", "CL"), country("Peru", "PE"), country("Colômbia", "CO")], buyers: "Distribuidores químicos, cosméticos e indústrias", logic: "Mercados industriais importadores na região." },
      { focus: "principal", region: "América Central", places: [country("Panamá", "PA"), country("Costa Rica", "CR"), country("Guatemala", "GT")], buyers: "Importadores de insumos químicos e industriais", logic: "Logística marítima em contêiner e distribuição regional." },
      { focus: "complementar", region: "Caribe", places: [country("República Dominicana", "DO"), country("Jamaica", "JM")], buyers: "Importadores industriais e cosméticos", logic: "Consumo industrial e acesso por contêiner." },
      { focus: "complementar", region: "África lusófona", places: [country("Angola", "AO"), country("Moçambique", "MZ")], buyers: "Importadores de insumos industriais", logic: "Canais comerciais de importação e demanda industrial." },
      { focus: "complementar", region: "Europa", places: [country("Portugal", "PT"), country("Espanha", "ES")], buyers: "Distribuidores químicos e indústrias", logic: "Interesse comercial condicionado à documentação e requisitos locais." },
    ],
    proposalCriteria: "Validar NCM, teor alcoólico, uso final, embalagem (inclusive carga perigosa), registro e exigências do país antes do preço final.",
    sources: [ref("https://www.gov.br/agricultura/pt-br/assuntos/sustentabilidade/agroenergia/etanol-comercio-exterior-brasileiro")],
  },
  {
    key: "soja-mi",
    buyerSegments: [{ role: "consumer_processor", key: "crusher", label: "esmagadoras e indústrias de óleo/farelo" }, { role: "consumer_processor", key: "feed_mill", label: "fábricas de ração" }, { role: "consumer_processor", key: "cooperative", label: "cooperativas e indústrias de alimentação animal" }], tab: "10 Soja MI", product: "Soja em grãos", market: "domestic", commodity: "soy",
    productIds: ["product-01", "product-02"], detail: "received",
    summary: { minimum: "15.500 sacas de 60 kg (930 toneladas)", where: "Polos locais de MT, MS, GO e RS; Triângulo MG; oeste PR/SC" },
    presentation: "Soja em grãos; qualidade e classificação conforme lote.",
    minimum: { raw: "15.500 sacas de 60 kg (930 toneladas)", quantity: qty(15500, "sc60"), stated: qty(930, "t") },
    origin: { raw: "MS, MT, GO e RS", reference: true, note: "Origem de referência: não comprova estoque nem identifica fazenda ou armazém." },
    payment: pending("Sobre rodas", SOBRE_RODAS_NOTE),
    buyerProfile: "Buscar esmagadoras, fábricas de ração e indústrias próximas às origens; comparar preço por saca entregue.",
    regions: [
      { focus: "principal", region: "MT • médio-norte", places: [city("Sorriso", "MT"), city("Sinop", "MT"), city("Lucas do Rio Verde", "MT"), city("Nova Mutum", "MT")], buyers: "Esmagadoras, indústrias de óleo/farelo e compradores industriais", logic: "Concentração de originação e processamento no próprio estado." },
      { focus: "principal", region: "MT • sul", places: [city("Rondonópolis", "MT"), city("Primavera do Leste", "MT"), city("Cuiabá", "MT")], buyers: "Processadoras e grandes indústrias", logic: "Corredores regionais de grãos e agroindústria." },
      { focus: "principal", region: "MS • centro/sul", places: [city("Dourados", "MS"), city("Maracaju", "MS"), city("Campo Grande", "MS"), city("Sidrolândia", "MS"), city("Naviraí", "MS")], buyers: "Processadoras, cooperativas e indústrias", logic: "Rotas curtas a médias de origens sul-mato-grossenses." },
      { focus: "principal", region: "GO • sudoeste e centro", places: [city("Rio Verde", "GO"), city("Jataí", "GO"), city("Mineiros", "GO"), city("Goiânia", "GO"), city("Itumbiara", "GO")], buyers: "Esmagadoras, fábricas de ração e indústrias", logic: "Polo de grãos e esmagamento no eixo goiano." },
      { focus: "principal", region: "RS • norte e noroeste", places: [city("Passo Fundo", "RS"), city("Cruz Alta", "RS"), city("Ijuí", "RS"), city("Santa Rosa", "RS"), city("Carazinho", "RS")], buyers: "Esmagadoras, cooperativas e indústrias", logic: "Proximidade das origens gaúchas." },
      { focus: "complementar", region: "MG • Triângulo", places: [city("Uberlândia", "MG"), city("Uberaba", "MG"), city("Araguari", "MG")], buyers: "Indústrias de óleo/farelo e processadoras", logic: "Corredor rodoviário a partir do sul de GO." },
      { focus: "complementar", region: "PR • oeste / SC • oeste", places: [city("Cascavel", "PR"), city("Toledo", "PR"), city("Chapecó", "SC")], buyers: "Cooperativas e indústrias de alimentação animal", logic: "Avaliável a partir de origens do MS/RS e demanda agroindustrial." },
    ],
    // O raio real da fazenda/armazém, o frete e o ICMS dependem da origem efetiva: não há raio nem custo aqui.
    proposalCriteria: "Negociar sobre rodas. Selecionar compradores por raio real da fazenda/armazém de origem, considerando frete e ICMS.",
    sources: [ref("https://www.gov.br/conab/pt-br/assuntos/noticias/fretes-agricolas-recuam-nas-principais-pracas-produtoras-de-graos-mas-mantem-tendencia-de-alta-no-comparativo-anual")],
  },
  {
    key: "soja-ex", tab: "11 Soja EX", product: "Soja em grãos", market: "export", commodity: "soy", productIds: [],
    detail: "pending",
    detailNote: "Aba 11 Soja EX não recebida: pagamento, apresentação, portos, países e perfil continuam pendentes; nada é herdado de outra aba.",
    summary: { minimum: "1.000 toneladas (MT)", where: "China; sudeste asiático; Europa; Oriente Médio; sul da Ásia" },
    minimum: { raw: "1.000 toneladas (MT)", quantity: qty(1000, "t") },
  },
  {
    key: "milho-mi",
    buyerSegments: [{ role: "consumer_processor", key: "feed_mill", label: "fábricas de ração" }, { role: "consumer_processor", key: "cooperative_feed", label: "cooperativas com fabricação própria" }, { role: "consumer_processor", key: "poultry_swine_integration", label: "integração de aves e suínos (proteína animal)" }, { role: "consumer_processor", key: "feedlot", label: "confinamentos" }, { role: "consumer_processor", key: "ethanol", label: "usinas de etanol de milho" }], tab: "12 Milho MI", product: "Milho em grãos", market: "domestic", commodity: "corn",
    productIds: ["product-03", "product-04"], detail: "received",
    summary: { minimum: "15.500 sacas de 60 kg (930 toneladas)", where: "Polos locais de MT, MS, GO e RS; oeste SC/PR; Triângulo MG" },
    presentation: "Milho em grãos; safra, umidade, qualidade e classe conforme lote.",
    minimum: { raw: "15.500 sacas de 60 kg (930 toneladas)", quantity: qty(15500, "sc60"), stated: qty(930, "t") },
    origin: { raw: "MS, MT, GO e RS", reference: true, note: "Origem de referência: não comprova estoque nem identifica fazenda ou armazém." },
    payment: pending("Sobre rodas", SOBRE_RODAS_NOTE),
    buyerProfile: "Buscar fábricas de ração, integradoras de proteína animal e usinas de etanol de milho perto da originação.",
    regions: [
      { focus: "principal", region: "MT • médio-norte", places: [city("Lucas do Rio Verde", "MT"), city("Sorriso", "MT"), city("Nova Mutum", "MT"), city("Sinop", "MT")], buyers: "Usinas de etanol de milho, ração e proteína animal", logic: "Grandes zonas de origem e demanda industrial regional." },
      { focus: "principal", region: "MT • sul", places: [city("Rondonópolis", "MT"), city("Primavera do Leste", "MT"), city("Cuiabá", "MT")], buyers: "Rações, confinamentos e indústrias de milho", logic: "Corredores regionais com capacidade de consumo." },
      { focus: "principal", region: "MS • centro/sul", places: [city("Dourados", "MS"), city("Campo Grande", "MS"), city("Sidrolândia", "MS"), city("Maracaju", "MS"), city("Três Lagoas", "MS")], buyers: "Fábricas de ração, usinas, confinamentos e cooperativas", logic: "Demanda regional com acesso a origens de MS." },
      { focus: "principal", region: "GO • sudoeste/centro", places: [city("Rio Verde", "GO"), city("Jataí", "GO"), city("Mineiros", "GO"), city("Goiânia", "GO"), city("Itumbiara", "GO")], buyers: "Integração aves/suínos, rações e etanol de milho", logic: "Polo de consumo e produção no estado." },
      { focus: "principal", region: "RS • norte/noroeste", places: [city("Passo Fundo", "RS"), city("Erechim", "RS"), city("Ijuí", "RS"), city("Santa Rosa", "RS"), city("Cruz Alta", "RS")], buyers: "Granjas, cooperativas e indústrias de rações", logic: "Demanda agroindustrial próxima às origens gaúchas." },
      { focus: "complementar", region: "SC • oeste", places: [city("Chapecó", "SC"), city("Concórdia", "SC"), city("São Miguel do Oeste", "SC")], buyers: "Integração de aves e suínos, indústrias de ração", logic: "Demanda de alimentação animal a partir de RS." },
      { focus: "complementar", region: "PR • oeste/sudoeste", places: [city("Toledo", "PR"), city("Cascavel", "PR"), city("Francisco Beltrão", "PR"), city("Pato Branco", "PR")], buyers: "Proteína animal, cooperativas e ração", logic: "Consumo relevante, avaliável com origens MS/RS." },
      { focus: "complementar", region: "MG • Triângulo", places: [city("Uberlândia", "MG"), city("Uberaba", "MG"), city("Patos de Minas", "MG")], buyers: "Avicultura, suinocultura, rações", logic: "Possível atendimento a partir do sudoeste de GO." },
    ],
    proposalCriteria: "Ponto central: comparar origem × destino e custo por saca entregue. A demanda pode mudar com safras e preços locais.",
    sources: [ref("https://www.gov.br/conab/pt-br/assuntos/noticias/fretes-agricolas-recuam-nas-principais-pracas-produtoras-de-graos-mas-mantem-tendencia-de-alta-no-comparativo-anual")],
  },
  {
    key: "milho-ex",
    buyerSegments: [{ role: "importer", label: "importadores de cereais e de grãos para ração" }, { role: "trader", label: "tradings com estrutura para volume consolidado" }, { role: "consumer_processor", label: "fábricas de ração" }], tab: "13 Milho EX", product: "Milho em grãos", market: "export", commodity: "corn",
    productIds: ["product-03", "product-04"], detail: "received",
    summary: { minimum: "1.000 toneladas (MT)", where: "Egito/África do Norte; Oriente Médio; Ásia; Europa" },
    presentation: "Milho em grãos; classificação e exigências fitossanitárias conforme país.",
    minimum: { raw: "1.000 toneladas (MT)", quantity: qty(1000, "t") },
    origin: { raw: "MS, MT, GO e RS", reference: true, note: "Origem de referência: não comprova estoque nem identifica fazenda ou armazém." },
    // Aquisição na origem e venda internacional ficam separadas.
    payment: pending("Sobre rodas (aquisição na origem); exportação a definir", SOBRE_RODAS_NOTE),
    acquisition: pending("Sobre rodas (aquisição na origem)", SOBRE_RODAS_NOTE),
    exportSale: pending("exportação a definir"),
    buyerProfile: "Buscar importadores de grãos para ração e traders com estrutura para volume consolidado.",
    regions: [
      { focus: "principal", region: "África do Norte", places: [country("Egito", "EG"), country("Marrocos", "MA"), country("Argélia", "DZ")], buyers: "Importadores de cereais, rações e grandes tradings", logic: "Demanda importadora relevante para milho brasileiro." },
      // O Irã está na aba e fica registrado como veio. A planilha não libera a operação: compliance decide.
      { focus: "principal", region: "Oriente Médio", places: [country("Irã", "IR"), country("Arábia Saudita", "SA")], buyers: "Importadores de ração e tradings", logic: "Mercados de grande consumo de grãos para proteína animal." },
      { focus: "principal", region: "Sudeste asiático", places: [country("Vietnã", "VN"), country("Malásia", "MY")], buyers: "Fábricas de ração e importadores", logic: "Demanda industrial de milho para alimentação animal." },
      { focus: "principal", region: "Ásia oriental", places: [country("Japão", "JP"), country("Coreia do Sul", "KR")], buyers: "Tradings e compradores de alimentação animal", logic: "Mercados estruturados de importação de milho." },
      { focus: "complementar", region: "Ásia • China", places: [country("China", "CN")], buyers: "Grandes tradings e compradores de grãos", logic: "Mercado expressivo, sujeito a competição e demanda vigente." },
      { focus: "complementar", region: "Europa", places: [country("Espanha", "ES"), country("Portugal", "PT"), country("Itália", "IT")], buyers: "Importadores de cereais e rações", logic: "Demanda pontual e contratos conforme mercado." },
    ],
    // Corredores de estudo, não rotas contratadas.
    studyCorridors: { raw: "Corredores de estudo: MT → Arco Norte/Santos; MS/GO → Santos/Paranaguá; RS → Rio Grande.", contracted: false },
    proposalCriteria: "Corredores de estudo: MT → Arco Norte/Santos; MS/GO → Santos/Paranaguá; RS → Rio Grande. Confirmar lote de exportação e frete marítimo.",
    sources: [ref("https://www.gov.br/conab/pt-br/atuacao/logistica/anuario-agrologistico/anuario-agrologistico-2026")],
  },
];

// buyerSegments: perfil de comprador da aba traduzido para os papéis do Compass (src/commercial-roles.js) e, no mercado
// interno, para os segmentos das rodadas (src/rodada/segments.js, pela chave). Segmento sem regra de descoberta numa
// fonte fica registrado como limitação daquela fonte (só arquivo e pesquisa assistida). As abas não recebidas não têm.
// Papel não comprova capacidade para o lote mínimo, demanda atual nem autoridade de compra.

// Países citados nas diretrizes que exigem decisão de compliance antes de qualquer operação. O Compass não tem lista
// de países liberados; a presença na planilha não remove bloqueio nem libera operação (triagem de sanções continua).
export const COMPLIANCE_REVIEW_COUNTRIES = {
  IR: "País sujeito a sanções abrangentes de jurisdições relevantes à operação; listado na aba 13 Milho EX. Exige decisão expressa de compliance da EAG; a diretriz não libera a operação.",
};

// Fontes de pesquisa (documento, seções 4, 5 e Prompt 1): opções de pesquisa, não autorização para contratar ou integrar.
export const PROHIBITED_SOURCES = [{ id: "b2brazil", hosts: /(^|\.)b2brazil\.com(\.br)?$/i, reason: "Documento da franquia: \"Não utilize B2Brazil como fonte de pesquisa.\"" }];
export function prohibitedSource(urlOrHost) {
  let host = String(urlOrHost ?? "").trim().toLowerCase();
  try { if (/^https?:\/\//.test(host)) host = new URL(host).hostname; } catch { /* texto: compara como está */ }
  host = host.replace(/^www\./, "");
  return PROHIBITED_SOURCES.find((p) => p.hosts.test(host) || host === p.id) ?? null;
}

export const guidelineFor = (key) => GUIDELINES.find((g) => g.key === key) ?? null;
// Lista para a tela/relatório: a mesma configuração, com o alcance do material recebido.
export function guidelinesCatalog() {
  return {
    version: GUIDELINES_VERSION,
    source: GUIDELINES_SOURCE,
    howToUse: HOW_TO_USE,
    profiles: GUIDELINES.length,
    detailed: GUIDELINES.filter((g) => g.detail === "received").map((g) => g.tab),
    pendingDetail: GUIDELINES.filter((g) => g.detail === "pending").map((g) => ({ tab: g.tab, note: g.detailNote })),
    guidelines: GUIDELINES,
    complianceReviewCountries: COMPLIANCE_REVIEW_COUNTRIES,
    prohibitedSources: PROHIBITED_SOURCES.map((p) => ({ id: p.id, reason: p.reason })),
  };
}
