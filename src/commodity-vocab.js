// Vocabulário de busca e de conferência por FAMÍLIA de produto e idioma de pesquisa (nunca por país ou par testado).
// "user" = quem usa a commodity como insumo; "goods" = a mercadoria (para importadores e atacadistas).
// SEGMENTS = segmentos comerciais procurados em cada família: papel, rótulo, termos da consulta e como reconhecer a
// atividade de uma candidata (código/etiqueta da fonte gratuita ou texto do site). Idioma sem termo cai no inglês.
const L = (pt, es, fr, de, it, nl, en) => ({ pt, es, fr, de, it, nl, en });
const en = (word) => ({ en: word });
export const GOODS = {
  coffee: L("café verde", "café verde", "café vert", "Rohkaffee", "caffè verde", "groene koffie", "green coffee"),
  sugar: L("açúcar", "azúcar", "sucre", "Zucker", "zucchero", "suiker", "sugar"),
  corn: L("milho", "maíz", "maïs", "Mais", "mais", "maïs", "corn"),
  sorghum: L("sorgo", "sorgo", "sorgho", "Sorghum", "sorgo", "sorghum", "sorghum"),
  wheat: L("trigo", "trigo", "blé", "Weizen", "frumento", "tarwe", "wheat"),
  soy: L("soja em grão", "soja", "soja", "Sojabohnen", "soia", "sojabonen", "soybeans"),
  soy_meal: L("farelo de soja", "harina de soja", "tourteau de soja", "Sojaschrot", "farina di soia", "sojaschroot", "soybean meal"),
  canola_meal: L("farelo de canola", "harina de colza", "tourteau de colza", "Rapsschrot", "farina di colza", "raapzaadschroot", "rapeseed meal"),
  cotton_meal: L("farelo de algodão", "harina de algodón", "tourteau de coton", "Baumwollsaatschrot", "farina di cotone", "katoenzaadschroot", "cottonseed meal"),
  corn_bran: L("farelo de milho", "salvado de maíz", "son de maïs", "Maiskleie", "crusca di mais", "maïszemelen", "corn bran"),
  ddgs: en("DDGS"), cgf: en("corn gluten feed"), cgm: en("corn gluten meal"),
  soy_oil: L("óleo de soja", "aceite de soja", "huile de soja", "Sojaöl", "olio di soia", "sojaolie", "soybean oil"),
  canola_oil: en("rapeseed oil"), cotton_oil: en("cottonseed oil"), palm_oil: en("palm oil"), cso: en("crude soybean oil"),
  ethanol: L("etanol", "etanol", "éthanol", "Ethanol", "etanolo", "ethanol", "ethanol"),
  industrial_alcohol: L("álcool industrial", "alcohol industrial", "alcool industriel", "Industriealkohol", "alcol industriale", "industriële alcohol", "industrial alcohol"),
  uco: L("óleo de cozinha usado", "aceite de cocina usado", "huile de cuisson usagée", "Altspeiseöl", "olio da cucina esausto", "gebruikte frituurolie", "used cooking oil"),
  soy_lecithin: L("lecitina de soja", "lecitina de soja", "lécithine de soja", "Sojalecithin", "lecitina di soia", "sojalecithine", "soy lecithin"),
};
export const USER = {
  coffee: L("torrefação de café", "tostaduría de café", "torréfaction de café", "Kaffeerösterei", "torrefazione caffè", "koffiebranderij", "coffee roaster"),
  sugar: L("indústria de alimentos", "industria de alimentos", "industrie agroalimentaire", "Lebensmittelindustrie", "industria alimentare", "voedingsindustrie", "food manufacturer"),
  feed: L("fábrica de ração", "fábrica de piensos", "fabricant d'aliments pour animaux", "Mischfutterwerk", "mangimificio", "mengvoederfabriek", "feed mill"),
  starch: L("amidonaria moagem", "almidonera molino", "amidonnerie meunerie", "Stärkefabrik Mühle", "amideria molino", "zetmeelfabriek molen", "starch mill"),
  distillery: L("destilaria de etanol", "destilería de etanol", "distillerie d'éthanol", "Ethanolbrennerei", "distilleria etanolo", "ethanoldistilleerderij", "ethanol distillery"),
  wheat: L("moinho", "molino harinero", "minoterie", "Getreidemühle", "molino", "meelfabriek", "flour mill"),
  soy: L("esmagadora", "planta de molienda", "trituration", "Ölmühle", "oleificio", "oliemolen", "crusher"),
  oil: L("refinaria de óleo vegetal", "refinería de aceite", "raffinerie d'huile", "Ölraffinerie", "raffineria olio", "olieraffinaderij", "oil refinery"),
  ethanol: L("indústria química", "industria química", "industrie chimique", "Chemieindustrie", "industria chimica", "chemische industrie", "chemical manufacturer"),
  uco: L("usina de biodiesel", "planta de biodiésel", "usine de biodiesel", "Biodieselanlage", "impianto biodiesel", "biodieselfabriek", "biodiesel plant"),
  lecithin: L("indústria de ingredientes alimentícios", "fabricante de ingredientes alimentarios", "fabricant d'ingrédients alimentaires", "Lebensmittelzutaten Hersteller", "produttore ingredienti alimentari", "voedingsingrediënten fabrikant", "food ingredients manufacturer"),
};
export const FAMILY = { coffee: "coffee", sugar: "sugar", corn: "feed", corn_bran: "feed", sorghum: "feed", soy_meal: "feed", canola_meal: "feed", cotton_meal: "feed", ddgs: "feed", cgf: "feed", cgm: "feed", wheat: "wheat", soy: "soy", soy_oil: "oil", canola_oil: "oil", cotton_oil: "oil", palm_oil: "oil", cso: "oil", ethanol: "ethanol", industrial_alcohol: "ethanol", uco: "uco", soy_lecithin: "lecithin" };
export const TRADER = L("importador distribuidor", "importador distribuidor", "importateur négociant", "Import Großhandel", "importatore grossista", "importeur groothandel", "importer trader");

// Reconhecimento da atividade (código, etiqueta ou nome vindo da fonte gratuita; ou texto do site). Por família.
const ACT = {
  coffee: /coffee_roaster|craft=roaster|industrial=coffee|product=[^ ]*coffee|10\.83|r(ö|oe)st|torref|tostad|roast|kaffeemanufaktur|processor/i,
  feed: /industrial=feed|animal_feed|product=[^ ]*feed|10\.9[12]|lenaa|futter|pienso|ração|racao|mangim|aliment[oa]s? (para|pour) (animais|animales|animaux)|feed mill/i,
  starch: /10\.6[12]|starch|stärke|almid|amido|amidon|mühle|molino|moinho|meunerie|mill\b/i,
  distillery: /11\.01|ethanol|etanol|éthanol|distill|destil|brenner/i,
  sugar: /confection|10\.82|10\.7[12]|11\.07|10\.52|10\.89|chocolate|schokolade|süßwaren|candy|dulce|pasteler|confiter|bebida|beverage|getränk|alimentos|food/i,
};
const seg = (key, role, label, query, match) => ({ key, role, label, query, match });
// Termos de consulta montados por idioma: o insumo entra junto do tipo de comprador (torrefação já nomeia o café).
const withGoods = (user, goods) => Object.fromEntries(Object.keys(user).map((k) => [k, `${user[k]} ${goods[k] ?? goods.en}`]));
export function segmentsFor(commodity) {
  const family = FAMILY[commodity];
  const goods = GOODS[commodity];
  if (!family || !goods) return [];
  const trader = seg("trader", "trader", "importadores e atacadistas", withGoods(goods, TRADER), null);
  if (family === "coffee") return [seg("roaster", "processor", "torrefações", USER.coffee, ACT.coffee), { ...trader, label: "importadores e traders de café verde" }];
  if (family === "sugar") return [seg("food_industry", "processor", "indústrias de alimentos e bebidas", withGoods(USER.sugar, goods), ACT.sugar), trader];
  if (family === "feed") {
    const out = [seg("feed_mill", "processor", "fábricas de ração", withGoods(USER.feed, goods), ACT.feed)];
    // Grãos inteiros também vão para amido/moagem e destilação; farelos e coprodutos, só para ração.
    if (["corn", "sorghum"].includes(commodity)) out.push(seg("starch_mill", "processor", "amido e moagem", withGoods(USER.starch, goods), ACT.starch), seg("distillery", "processor", "destilarias", withGoods(USER.distillery, goods), ACT.distillery));
    return [...out, trader];
  }
  return [seg("user", "processor", "consumidoras/processadoras", withGoods(USER[family], goods), null), trader];
}
export const VOCAB = { GOODS, USER, FAMILY, TRADER };
