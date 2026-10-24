// Carga e consulta da lista oficial de identificadores (tabela de referência, migração 0050). A regra de conciliação
// fica em src/rodada/official-ids.js; aqui só o armazenamento.
import { bodyJson, fail, str, requireRole } from "./http.js";
import { statement as s, commit, auditStatement, now } from "./store.js";
import { validCnpj } from "./prospect/site.js";
import { normalizeRegistry, OFFICIAL_SOURCE } from "./rodada/official-ids.js";

const ADMIN = new Set(["admin"]);
const MAX_BATCH = 2000;

// POST /api/reference/official-ids — { listId?, source?, listDate, sourceUrl?, fileSha256?, entries: [{ registry, id, name, status }] }
// Sem listId cria a versão; com listId acrescenta à mesma versão (carga em partes). Reenviar a mesma entrada não duplica.
export async function loadOfficialIds(request, env, actor, rid) {
  requireRole(actor, ADMIN);
  const i = await bodyJson(request);
  const entries = Array.isArray(i.entries) ? i.entries : fail(422, "entries_required", "Envie as entradas da lista.");
  if (entries.length > MAX_BATCH) fail(422, "batch_too_large", `No máximo ${MAX_BATCH} entradas por envio.`);
  const at = now();
  let listId = i.listId ? str(i.listId, "versão da lista", 60) : null;
  const stmts = [];
  if (listId) {
    if (!(await s(env, "SELECT id FROM official_id_lists WHERE id=?", listId).first())) fail(404, "list_not_found", "Versão da lista não encontrada.");
  } else {
    listId = crypto.randomUUID();
    const listDate = str(i.listDate, "data da lista", 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(listDate)) fail(422, "invalid_date", "Data da lista em AAAA-MM-DD.");
    stmts.push(s(env, "INSERT INTO official_id_lists(id,source,list_date,source_url,file_sha256,entries,loaded_by,loaded_at) VALUES (?,?,?,?,?,0,?,?)", listId, str(i.source ?? OFFICIAL_SOURCE, "fonte", 80), listDate, str(i.sourceUrl, "endereço", 500, true) ?? null, str(i.fileSha256, "impressão digital", 64, true) ?? null, actor.id, at));
  }
  const rejected = [];
  for (const e of entries) {
    const registry = normalizeRegistry(e.registry), id = String(e.id ?? "").replace(/\D/g, "");
    if (!registry || !validCnpj(id)) { rejected.push(e.registry ?? null); continue; }
    stmts.push(s(env, "INSERT OR IGNORE INTO official_id_entries(list_id,registry,registration_id,legal_name,status) VALUES (?,?,?,?,?)", listId, registry, id, String(e.name ?? "").slice(0, 300), String(e.status ?? "").slice(0, 40)));
  }
  for (let k = 0; k < stmts.length; k += 400) await commit(env, stmts.slice(k, k + 400));
  const total = (await s(env, "SELECT COUNT(*) n FROM official_id_entries WHERE list_id=?", listId).first()).n;
  await commit(env, [
    s(env, "UPDATE official_id_lists SET entries=? WHERE id=?", total, listId),
    auditStatement(env, actor, rid, "official_ids.loaded", "official_id_list", listId, { received: entries.length, rejected: rejected.length, total }),
  ]);
  return { listId, received: entries.length, rejected: rejected.length, total };
}

// Índice da versão vigente (mais recente) da fonte, só para os registros pedidos. null quando nenhuma lista foi carregada.
export async function officialIdIndex(env, registries, source = OFFICIAL_SOURCE) {
  const list = await s(env, "SELECT id,source,list_date,source_url FROM official_id_lists WHERE source=? AND entries>0 ORDER BY list_date DESC, loaded_at DESC LIMIT 1", source).first().catch(() => null);
  if (!list) return null;
  const regs = [...new Set(registries.map(normalizeRegistry).filter(Boolean))];
  const byRegistry = new Map();
  for (let k = 0; k < regs.length; k += 90) {
    const part = regs.slice(k, k + 90);
    const rows = (await s(env, `SELECT registry,registration_id,legal_name,status FROM official_id_entries WHERE list_id=? AND registry IN (${part.map(() => "?").join(",")})`, list.id, ...part).all()).results;
    for (const r of rows) (byRegistry.get(r.registry) ?? byRegistry.set(r.registry, []).get(r.registry)).push({ registry: r.registry, id: r.registration_id, name: r.legal_name, status: r.status });
  }
  return { list: { id: list.id, source: list.source, listDate: list.list_date, url: list.source_url }, byRegistry };
}
