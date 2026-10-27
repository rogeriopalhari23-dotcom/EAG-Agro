// Sinais de papel comercial lidos no TEXTO da própria empresa (perfil num diretório setorial, site lido pelo Compass).
// Regra fixa, sem LLM, igual para qualquer commodity e país (src/commercial-roles.js consolida):
//   - unidade de leitura é a frase (e a oração, para negação); o nome da empresa é retirado antes (nome e domínio nunca
//     classificam);
//   - frase com o termo do papel E a commodity → atividade declarada para esta commodity;
//   - frase com o termo do papel em primeira pessoa, sem a commodity → indício genérico (não vale como declaração);
//   - frase que nomeia OUTRA commodity (e não a pesquisada) → sinal daquela commodity, que aqui não conta;
//   - termo do papel sozinho (menu, rodapé, palavra solta) → nenhum sinal; fornecedor citado ("Kaffee aus dem
//     Großhandel") não é papel da empresa;
//   - termo negado na oração ("wir importieren nicht", "no somos distribuidores") → sinal negativo (conflito, se outra
//     fonte afirmar). "Não só" soma, não nega.
// Nada disso comprova compra atual, importação do Brasil nem poder de decisão de uma pessoa.
import { VOCAB } from "./commodity-vocab.js";

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const STOP = new Set(["para", "pour", "with", "from", "verde", "vert", "groene", "green", "industrial", "grão", "grano", "grain"]);
// Nome de cada commodity nos idiomas das fontes, além do vocabulário de busca (que nomeia a forma comercial, ex.: café
// verde). Por commodity, não por família: importar milho não comprova importar sorgo. "Mais" só com maiúscula (alemão),
// porque "mais" é palavra comum em português e francês.
const NAMES = {
  coffee: ["kaffee", "coffee", "café", "caffè", "caffe", "koffie", "rohkaffee", "kaffeebohnen", "espresso"],
  sugar: ["zucker", "sugar", "açúcar", "azúcar", "sucre", "zucchero", "suiker"],
  corn: ["maize", "corn", "milho", "maíz", "maïs", "körnermais", "futtermais"],
  sorghum: ["sorghum", "sorgo", "hirse"],
  soy: ["soja", "soy", "soybean", "soybeans", "sojabohnen"],
  soy_meal: ["sojaschrot", "soybean meal", "soy meal", "farelo de soja", "harina de soja", "tourteau de soja"],
  wheat: ["weizen", "wheat", "trigo", "blé", "tarwe", "frumento"],
  ethanol: ["ethanol", "etanol", "éthanol", "bioethanol"],
  soy_oil: ["sojaöl", "soybean oil", "soy oil", "óleo de soja", "aceite de soja"],
  palm_oil: ["palmöl", "palm oil", "óleo de palma", "aceite de palma", "huile de palme"],
};
const CASED = { corn: /\bMais\b/ };
// Processamento da commodity. Café: a torra própria já nomeia o café (declaração); nas demais, o ofício (ração,
// confeitaria, refino) indica o uso, mas só a commodity na frase o declara.
const PROCESS = {
  coffee: { intrinsic: true, re: /\bwir r(ö|oe)sten\b|\br(ö|oe)sten wir\b|\b(unsere[rnms]?|eigene[rnms]?|hauseigene[rnms]?) (kaffee)?r(ö|oe)sterei\b|\bkaffeer(ö|oe)sterei\b|\br(ö|oe)stmeister|\bfrisch ger(ö|oe)stet|\bselbst ger(ö|oe)stet|\bwe roast\b|\b(our|own) roastery\b|\broastery\b|\btorrefa(ção|zione|cción)\b|\btorr(é|e)faction\b|\btostadur(í|i)a\b|\bkoffiebranderij\b|\bkaffeemanufaktur\b|\btorramos\b|\btostamos\b|\btostiamo\b|\bnous torréfions\b/i },
  feed: { re: /\bmischfutter\w*|\bfuttermittel(werk|herstell)\w*|\bfeed ?mills?\b|\bcompound feed\b|\banimal feed\b|\bra(ç|c)(ã|a)o\b|\bra(ç|c)(õ|o)es\b|\bpiensos?\b|\bmangim\w*|\baliments? (pour|du) b(é|e)tail\b|\bnutrição animal\b/i },
  sugar: { re: /\bs(ü|ue)(ß|ss)waren\w*|\bconfectioner\w*|\bconfiseri\w*|\bschokolad\w*|\bchocolat\w*|\bgetr(ä|ae)nkeherst\w*|\bbiscuit\w*|\bb(ä|ae)ckerei\w*|\bconfeitar\w*/i },
  soy: { re: /\b(ö|oe)lm(ü|ue)hle\w*|\boil ?mill\b|\bcrush(ing|er|ers)\b|\besmaga\w*|\btrituraci\w*|\btrituration\b/i },
  wheat: { re: /\b(getreide)?m(ü|ue)hle\b|\bflour mill\b|\bmoinho\b|\bmolino\b|\bmeunerie\b|\bminoterie\b/i },
  oil: { re: /\b(ö|oe)lraffinerie\b|\boil refin\w*|\brefinaria\b|\brefiner(í|i)a\b|\bmargarin\w*/i },
  ethanol: { re: /\bdestill\w*|\bdistill\w*|\bdestilar\w*/i },
};
const CUES = {
  importer: /\bimport(e|en|ier(en|t|te|ten)|eur(e|en)?|haus|iamo|iert|atore|atori|ateurs?|adora|ador|adores|amos|er|ers|ons)\b|\bimportação\b|\bimportazione\b|\bdirektimport\w*|\bdirect(ly)? import/i,
  trader: /\b(h(ä|ae)ndler\w*|handelshaus\w*|handelsgesellschaft|traders?|trading (house|company|firm)|merchants?|n(é|e)gocian\w*|n(é|e)goce|comerciali[zs]\w*|commercian\w*|rohkaffeehandel)\b|\bhandel(n|t)?( nicht)? (mit|von)\b/i,
  distributor: /\bgro(ß|ss)h(a|ä)nd(el|ler)\w*|\bwholesal\w*|\bdistribu(tor|tors|idor|idora|idores|teur|teurs|tore|tori|ímos|imos|ye|yen|ting)\b|\bvertrieb(en|t)?\b|\bgrossist\w*|\bmayorist\w*|\batacad\w*|\brevend\w*|\brivendit\w*/i,
};
const FIRST = /\b(wir|unser\w*|uns|we|our|us|nous|notre|nos|nosotros|nuestr\w*|noi|nostr\w*|nós|nosso\w*|nossa\w*|somos|siamo|sommes|ons|onze)\b/i;
const NEG = /\b(nicht|kein\w*|not|no|non|pas|nunca|never|jamais|nie|nenhum\w*|ningun\w*|nessun\w*)\b/i;
const NOT_ONLY = /\b(nicht (einfach )?nur|not (only|just)|non solo|no solo|pas seulement|não só|não apenas)\b/i;
const FROM = /\b(aus|von|vom|bei|beim|from|de|do|da|del|dal|chez|tramite|für|fuer|for|para|pour|per)( (dem|der|den|einem|einer|the|um|uma|un|una|il|lo|la|le|des|du|deutschen|deutschem|lokalen|regionalen|local|regional)){0,2} ?$/i;

const termRe = (commodity) => {
  const goods = Object.values(VOCAB.GOODS[commodity] ?? {}).flatMap((p) => String(p).toLowerCase().split(/[\s,]+/)).filter((w) => w.length >= 4 && !STOP.has(w));
  const list = [...new Set([...goods, ...(NAMES[commodity] ?? [])])];
  const re = list.length ? new RegExp(`(^|[^\\p{L}])(${list.map(esc).join("|")})`, "iu") : null;
  return (sn) => !!(re?.test(sn) || CASED[commodity]?.test(sn));
};
const OTHER = Object.keys(NAMES);
const sentences = (text) => String(text ?? "").replace(/\s+/g, " ").split(/(?<=[.!?;:])\s+|\s[|•·]\s/).map((x) => x.trim()).filter((x) => x.split(" ").length >= 4);
// Oração = trecho entre vírgulas ou conjunções: a negação de uma oração não alcança a outra.
const clauses = (sn) => sn.split(/,\s+|\s+(?:und|aber|sondern|and|but|mas|pero|et|ma)\s+/i).filter((x) => x && x.split(" ").length >= 2);

// Variantes do nome: completo, sem a forma societária e sem a primeira ou a última palavra ("CTS Coffee Trading Stehl GmbH"
// → "Coffee Trading Stehl"), porque o site costuma usar o nome curto no título.
const LEGAL = /\s*(,?\s*(gmbh|mbh|ag|kg|ohg|ug|e\.?\s?k\.?|e\.?\s?g\.?|& co\.?( kg)?|s\.?a\.?s?|s\.?r\.?l\.?|s\.?p\.?a\.?|s\.?l\.?|ltd\.?|limited|inc\.?|llc|bv|b\.v\.|nv|ltda\.?|eireli|me|sarl|\(fict[ií]cia\)))+\s*$/i;
function nameVariants(names) {
  const out = new Set();
  for (const n of names.filter((x) => x && x.length >= 3)) {
    out.add(n);
    let core = n;
    for (let k = 0; k < 4; k++) core = core.replace(LEGAL, "").trim();
    const w = core.split(/\s+/);
    if (core.length >= 3) out.add(core);
    if (w.length >= 3) { out.add(w.slice(1).join(" ")); out.add(w.slice(0, -1).join(" ")); }
  }
  return [...out].sort((a, b) => b.length - a.length);
}

function cueIn(clause, cue) {
  const m = cue.exec(clause);
  if (!m) return null;
  const before = clause.slice(0, m.index);
  // Fornecedor ou cliente citado ("aus dem Großhandel", "für den Rohkaffeehandel"), salvo o possessivo ("aus unserer Rösterei").
  if (FROM.test(before) && !/^(unse|our|own|eigen|noss|nuest|notre|nostr)/i.test(m[0])) return null;
  const near = `${before.split(" ").slice(-5).join(" ")} ${clause.slice(m.index, m.index + m[0].length + 25)}`;
  return { negates: NEG.test(near) && !NOT_ONLY.test(near) };
}

// → [{ role, state, negates?, commodity, quote }] (fonte, endereço e data são do chamador).
export function roleSignalsFromText(text, { commodity, names = [] } = {}) {
  const family = VOCAB.FAMILY[commodity];
  const here = termRe(commodity);
  const others = OTHER.filter((k) => k !== commodity).map((k) => [k, termRe(k)]);
  // Endereços, e-mails e o nome da empresa saem antes da leitura: domínio e nome nunca classificam.
  let clean = String(text ?? "").replace(/\bhttps?:\/\/\S+|\bwww\.\S+|\S+@\S+\.\S+/gi, " ");
  for (const n of nameVariants(names)) clean = clean.replace(new RegExp(esc(n), "gi"), " ");
  // Menu, título e cabeçalho (5 ou mais palavras com inicial maiúscula seguidas: "STARTSEITE ROHKAFFEE KONTAKT", "Home
  // About Us Green Coffee Service") não são frase da empresa: viram separador.
  clean = clean.replace(/(?:(?<![\p{L}\d])[\p{Lu}\d][\p{L}\d&.'’-]*[\s|·•–-]+){4,}[\p{Lu}\d][\p{L}\d&.'’-]*/gu, " | ");
  const proc = PROCESS[family];
  const cues = { ...CUES, ...(proc ? { consumer_processor: proc.re } : {}) };
  const out = [];
  for (const sn of sentences(clean)) {
    const first = FIRST.test(sn), commodityHere = here(sn);
    const other = commodityHere ? null : others.find(([, t]) => t(sn))?.[0] ?? null;
    for (const [role, cue] of Object.entries(cues)) {
      const hits = clauses(sn).map((c) => cueIn(c, cue)).filter(Boolean);
      if (!hits.length) continue;
      const negates = hits.every((h) => h.negates);
      const intrinsic = role === "consumer_processor" && !!proc?.intrinsic;
      // Outra commodity nomeada na frase (e não a pesquisada): o sinal é daquela commodity, nunca desta.
      if (other && !intrinsic) {
        out.push({ role, state: "declared", ...(negates ? { negates: true } : {}), commodity: other, quote: sn.slice(0, 300) });
        continue;
      }
      const forCommodity = commodityHere || intrinsic;
      // Palavra solta: sem a commodity e sem a empresa falando de si. O ofício de processamento é indício por si.
      if (!forCommodity && !first && role !== "consumer_processor") continue;
      out.push({ role, state: forCommodity ? "declared" : "indication", ...(negates ? { negates: true } : {}), commodity: forCommodity || role === "consumer_processor" ? commodity : null, quote: sn.slice(0, 300) });
    }
  }
  // Uma frase por papel, sentido e commodity basta (a mais forte).
  const best = new Map();
  for (const x of out) {
    const k = `${x.role}|${x.negates ? 1 : 0}|${x.commodity ?? ""}`;
    const cur = best.get(k);
    if (!cur || (cur.state === "indication" && x.state === "declared")) best.set(k, x);
  }
  return [...best.values()];
}
