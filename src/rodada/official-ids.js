// Identificador cadastral completo pela LISTA OFICIAL do órgão que registrou o estabelecimento (hoje: a lista do MAPA de
// estabelecimentos de alimentação animal, que traz número do registro e CNPJ completo; o arquivo aberto do SIPEAGRO só
// traz a máscara). Regra única, por país, para qualquer commodity e estado: a ligação vem do NÚMERO DO REGISTRO e só é
// aceita quando todas as conferências independentes batem. Nome parecido ou máscara compatível, isolados, não bastam.
// Função pura: a lista chega pronta (índice por registro); nada aqui consulta rede ou banco.
import { validCnpj } from "../prospect/site.js";
import { idMaskMatches, establishmentKey, sameLegalName } from "./establishment.js";

export const OFFICIAL_SOURCE = "mapa-lista-oficial";
export const EXECUTOR = "Compass — conciliação pela lista oficial (automação)";

// Registro do MAPA nas duas grafias: "GO 000106-0" (lista) e "GO0001060" (arquivo aberto) → "GO0001060".
export const normalizeRegistry = (r) => {
  const m = /^([A-Z]{2})\s*(\d{6})-?(\d)$/.exec(String(r ?? "").trim().toUpperCase());
  return m ? `${m[1]}${m[2]}${m[3]}` : null;
};
const fmtCnpj = (c) => `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}`;

// Texto da lista oficial em PDF convertido com `pdftotext -layout`: uma linha por registro, com o número do registro,
// a razão social, o CNPJ (ou CPF) e a situação. Linha sem CNPJ (pessoa física ou campo vazio) fica de fora.
export function parseMapaList(text) {
  const entries = [];
  const skipped = { noCnpj: 0, invalidCnpj: 0 };
  for (const line of String(text).split(/\r?\n/)) {
    // Uma linha pode trazer mais de um número de registro (o anterior e o atual) antes da razão social: todos ficam
    // ligados ao mesmo CNPJ da linha.
    const regs = [...line.matchAll(/\b([A-Z]{2}) (\d{6})-(\d)\s+/g)];
    const head = regs.filter((x, i) => i === 0 || x.index === regs[i - 1].index + regs[i - 1][0].length);
    if (!head.length) continue;
    const last = head.at(-1);
    const rest = line.slice(last.index + last[0].length);
    const m = /^(.+?)\s{2,}(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})\s+(\S+)/.exec(rest);
    if (!m) { skipped.noCnpj++; continue; }
    const id = m[2].replace(/\D/g, "");
    if (!validCnpj(id)) { skipped.invalidCnpj++; continue; }
    // A conversão do PDF troca "Ç" por "€" (fonte do arquivo); o símbolo não ocorre em razão social.
    for (const reg of head) entries.push({ registry: `${reg[1]}${reg[2]}${reg[3]}`, id, name: m[1].trim().replace(/€/g, "Ç"), status: m[3] });
  }
  return { entries, skipped };
}

// Decide a identidade de UMA candidata com registro do MAPA e sem identificador completo.
// index: { list: { id, source, listDate, url }, byRegistry: Map<registro, entradas[]> }.
// → { ok: true, id, checks } | { ok: false, issue } | null (sem registro, já identificada ou sem lista carregada).
export function resolveOfficialId(c, index) {
  const registry = normalizeRegistry(c.hints?.sipeagroRegistry);
  if (!index?.list || !registry || c.registrationId || c.country !== "BR") return null;
  const list = index.list;
  const entries = index.byRegistry.get(registry) ?? [];
  const ids = [...new Set(entries.map((e) => e.id))];
  const where = `lista oficial ${list.source} de ${list.listDate}`;
  if (!ids.length) return { ok: false, issue: `Registro ${registry} sem CNPJ na ${where}: conciliar (registro novo, de pessoa física ou fora da lista).` };
  if (ids.length > 1) return { ok: false, issue: `Registro ${registry} com ${ids.length} CNPJs na ${where} (${ids.map(fmtCnpj).join(", ")}): várias possibilidades, conciliar.` };
  const id = ids[0], e = entries.find((x) => x.id === id);
  if (!validCnpj(id)) return { ok: false, issue: `CNPJ ${fmtCnpj(id)} da ${where} com dígito verificador inválido: conciliar.` };
  if (!idMaskMatches("BR", c.hints?.idMask, id)) return { ok: false, issue: `CNPJ ${fmtCnpj(id)} da ${where} não confere com a máscara ${c.hints.idMask} do arquivo aberto: dados divergentes entre fontes, conciliar.` };
  const names = (c.names ?? [c.name]).filter(Boolean);
  if (!names.some((n) => sameLegalName(n, e.name))) return { ok: false, issue: `Razão social difere entre fontes para o registro ${registry}: "${e.name}" (${where}) × "${names.join(" / ")}" (arquivo aberto). Possível mudança de titularidade: conciliar.` };
  if (!/^ativ/i.test(e.status ?? "")) return { ok: false, issue: `Registro ${registry} com situação "${e.status}" na ${where}: conciliar.` };
  return { ok: true, id, registry, checks: ["número do registro MAPA", "CNPJ único para o registro", "dígitos verificadores", ...(c.hints?.idMask ? ["máscara do arquivo aberto (dígitos 6–8)"] : []), "razão social", "registro ativo na lista"] };
}

// Aplica a decisão às candidatas (brutas ou já juntadas de execução anterior), sem alterar as que não se aplicam.
export function applyOfficialIds(candidates, index) {
  if (!index?.list) return candidates;
  return candidates.map((c) => {
    const r = resolveOfficialId(c, index);
    if (!r) return c;
    if (!r.ok) return { ...c, hints: { ...c.hints, officialIdIssue: r.issue } };
    const from = establishmentKey(c).key;
    const { list } = index;
    const hints = { ...c.hints, idBasis: { source: list.source, listId: list.id, listDate: list.listDate, url: list.url ?? null, registry: r.registry, checks: r.checks, executor: EXECUTOR } };
    delete hints.officialIdIssue;
    return {
      ...c, registrationId: r.id, hints,
      sources: [...(c.sources ?? []), { id: OFFICIAL_SOURCE, mode: "automation", ref: r.registry, consultedAt: list.listDate, url: list.url ?? null }],
      evidence: [...(c.evidence ?? []), { kind: "registry_id", strength: "official_record", url: list.url ?? null, quote: `${list.source} (${list.listDate}): registro ${r.registry} ↔ CNPJ ${fmtCnpj(r.id)}; conferidos: ${r.checks.join(", ")}`, date: list.listDate }],
      conciliatedFrom: [...new Set([...(c.conciliatedFrom ?? []), from])],
    };
  });
}
