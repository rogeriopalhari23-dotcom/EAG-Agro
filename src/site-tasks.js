// Tarefas de leitura de site corporativo (2026-10-28): a MESMA função roda no executor local com o transporte seguro
// (prévia em Node, ou executor do computador da ponte: scripts/site-reader.mjs) e devolve só o resultado estruturado do
// leitor (URL e situação das páginas, dados extraídos, frases de oposição), nunca o HTML.
// Lista fechada: o executor só aceita estes tipos; nenhum comando, arquivo ou URL fora da origem pedida.
import { publicSiteUrl } from "./public-site-url.js";
import { readSite, withScheme } from "./site-verification.js";
import { readCompanySite } from "./prospect/site.js";
import { roleSignalsFromText } from "./role-signals.js";
import { readChannels } from "./channel-extraction.js";
import { readPeople } from "./person-extraction.js";
import { impressumPeople } from "./adapters/people.js";

const originOf = (v) => publicSiteUrl(withScheme(v)).origin;
const str = (v, n = 200) => (v == null ? null : String(v).slice(0, n));
// args normalizados (só o necessário) → { origin, args }; recusa o que não for site https público.
export const TASKS = {
  // Conciliação: CNPJ e canal geral publicados (src/prospect/site.js).
  company_site: { normalize: (a) => ({ website: `${originOf(a.website)}/` }), run: (a, t) => readCompanySite(a.website, t) },
  // Papel comercial: sinais por frase nas páginas lidas (página inicial e até 2 internas).
  site_roles: {
    normalize: (a) => ({ origin: originOf(a.origin), commodity: str(a.commodity, 40), names: (Array.isArray(a.names) ? a.names : []).map((x) => str(x, 200)).filter(Boolean).slice(0, 3) }),
    run: async (a, t) => {
      const read = await readSite(`${a.origin}/`, t);
      const reach = read.some((p) => (p.text ?? "").trim().length > 200);
      const signals = reach ? read.flatMap((p) => roleSignalsFromText(p.text ?? "", { commodity: a.commodity, names: a.names }).map((sg) => ({ ...sg, url: p.url }))) : [];
      return { reach, signals, pages: read.map((p) => ({ url: p.url, status: p.status, error: p.error ?? null })) };
    },
  },
  channels: { normalize: (a) => ({ site: `${originOf(a.site)}/` }), run: (a, t) => readChannels(a.site, t) },
  people_site: { normalize: (a) => ({ site: `${originOf(a.site)}/`, commodity: str(a.commodity, 40) }), run: (a, t) => readPeople(a.site, t, { commodity: a.commodity }) },
  impressum: { normalize: (a) => ({ website: originOf(a.website) }), run: (a, t) => impressumPeople(a.website, t) },
};
export const TASK_KINDS = Object.keys(TASKS);
export function normalizeTask(kind, args) {
  const task = TASKS[kind];
  if (!task) throw Object.assign(new Error(`Tipo de leitura não permitido: ${kind}`), { code: "site_task_kind" });
  const a = task.normalize(args ?? {});
  return { task, args: a, origin: a.origin ?? originOf(a.website ?? a.site) };
}
// Limite do resultado devolvido pelo executor (JSON): leitores devolvem dados compactos; acima disso, recusa.
export const MAX_RESULT_BYTES = 256 * 1024;
