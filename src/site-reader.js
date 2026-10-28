// Leitura de sites corporativos pelo executor local autorizado (2026-10-28; opção A de FLUXO-INTEGRADO-20261028.md §2).
// O Worker não lê sites: pede a leitura (site_read_jobs, 0056), o executor do computador da ponte (scripts/site-reader.mjs,
// processo separado do e-mail) reserva o trabalho, lê com o transporte que valida e fixa o IP e devolve o resultado
// estruturado do leitor. Na chegada, o Compass refaz a operação de origem pelo código de sempre, com as restrições
// vigentes NAQUELE momento (oposição, descarte, exclusão); o motor espera só onde depende do resultado.
// Autenticação própria (src/bridge.js, SERVICES.siteReader): o token do leitor não usa as rotas da ponte, e vice-versa.
import { fail, response } from "./http.js";
import { statement as s, now, auditStatement, commit } from "./store.js";
import { encryptPii, decryptPii } from "./crypto.js";
import { redactAddresses } from "./erasure.js";
import { siteTransport, transportCapability, NO_SITE_TRANSPORT } from "./site-verification.js";
import { normalizeTask, MAX_RESULT_BYTES, TASK_KINDS } from "./site-tasks.js";

export const LEASE_MS = 5 * 60000; // reserva de um trabalho pelo executor
export const RESULT_DAYS = 7; // validade do resultado guardado (as regras de reaproveitamento de cada leitor seguem valendo)
export const REFUSED_RETRY_HOURS = 24; // leitura impedida: novo pedido só depois disso
export const MAX_ATTEMPTS = 3; // reservas vencidas sem resultado: depois disso, impedida (o computador não concluiu)
export const OFFLINE_MS = 15 * 60000; // sem conexão do executor há mais que isso: "aguardando o computador de pesquisa"
export const MAX_CLAIM = 3; // trabalhos por reserva (concorrência pequena)
export const IDLE_POLL_MS = 120000, BUSY_POLL_MS = 1000;
const STATE_WRITE_MS = 5 * 60000; // última conexão gravada no máximo a cada 5 min (ociosa = sem gravação a cada consulta)

export const remoteEnabled = (env) => env?.SITE_READER === "remote" && !!env?.SITE_READER_HMAC_KEY;
// Capacidade disponível para os leitores de site neste ambiente: transporte local (prévia) ou executor autorizado.
export function siteCapability(env, deps = {}) {
  const t = siteTransport(env, deps);
  if (t) return transportCapability(t);
  return remoteEnabled(env) ? "validated_ip" : null;
}
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const jobKey = async (kind, args) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${kind}|${JSON.stringify(args)}`)));
const addMs = (iso, ms) => new Date(Date.parse(iso) + ms).toISOString();
const fmt = (iso) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : null);

// Situação pendente de uma leitura, em português (a tela mostra só isto; detalhes técnicos ficam recolhidos).
// state: unavailable | waiting | queued | running | refused. status: a situação da fonte gravada pelo leitor de origem.
export const PENDING_STATUS = { unavailable: "unavailable_here", waiting: "waiting_reader", queued: "waiting_reader", running: "waiting_reader", refused: "reader_refused" };
function pendingNote(state, lastSeen, note) {
  if (state === "unavailable") return NO_SITE_TRANSPORT;
  if (state === "waiting") return `Aguardando o computador de pesquisa (última conexão: ${fmt(lastSeen) ?? "nunca"}). A leitura segue sozinha quando ele voltar; não depende de aprovação.`;
  if (state === "queued") return "Leitura na fila do computador de pesquisa.";
  if (state === "running") return "Leitura em andamento no computador de pesquisa.";
  return `Leitura impedida: ${note ?? "motivo não informado"}.`;
}
async function readerState(env, tenant) {
  return (await s(env, "SELECT last_claim_at FROM site_reader_state WHERE tenant_id=?", tenant).first())?.last_claim_at ?? null;
}

// Lê agora (transporte local) ou pede ao executor. → { result, capability } | { pending: { state, status, note } }.
// subject: { type: company|search|round, id, companyId? } — quem pediu (aplicação na chegada e cancelamento).
export async function siteRead(env, deps, { tenant, kind, args, subject }) {
  const { task, args: a, origin } = normalizeTask(kind, args);
  const t = siteTransport(env, deps);
  if (t) return { result: await task.run(a, t), capability: transportCapability(t) };
  if (!remoteEnabled(env)) return { pending: { state: "unavailable", status: PENDING_STATUS.unavailable, note: NO_SITE_TRANSPORT } };
  const at = now();
  const key = await jobKey(kind, a);
  const row = await s(env, "SELECT * FROM site_read_jobs WHERE tenant_id=? AND job_key=?", tenant, key).first();
  const live = row && row.result_expires_at && row.result_expires_at > at;
  if (row?.status === "done" && live && row.result_enc) return { result: JSON.parse(await decryptPii(row.result_enc, env)), capability: row.result_capability, jobId: row.id };
  if (row?.status === "refused" && live) return { pending: { state: "refused", status: PENDING_STATUS.refused, note: pendingNote("refused", null, row.result_note) } };
  if (!row || ((row.status === "done" || row.status === "refused") && !live)) {
    // Pedido novo, ou resultado vencido: volta para a fila com o mesmo identificador (chave estável, sem duplicar).
    await s(env, `INSERT INTO site_read_jobs(id,tenant_id,kind,job_key,origin,params_json,subject_type,subject_id,company_id,status,requested_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,'pending',?,?)
      ON CONFLICT(tenant_id,job_key) DO UPDATE SET status='pending',attempts=0,lease_until=NULL,result_enc=NULL,result_capability=NULL,result_note=NULL,result_expires_at=NULL,subject_type=excluded.subject_type,subject_id=excluded.subject_id,company_id=excluded.company_id,requested_at=excluded.requested_at,updated_at=excluded.updated_at`,
      crypto.randomUUID(), tenant, kind, key, origin, JSON.stringify(a), subject.type, subject.id, subject.companyId ?? (subject.type === "company" ? subject.id : null), at, at).run();
  } else if (row.subject_id !== subject.id) {
    // Mesmo site pedido por outro fluxo: quem pediu por último é avisado na chegada; os demais leem o resultado ao rodar.
    await s(env, "UPDATE site_read_jobs SET subject_type=?,subject_id=?,company_id=COALESCE(?,company_id),updated_at=? WHERE id=?", subject.type, subject.id, subject.companyId ?? (subject.type === "company" ? subject.id : null), at, row.id).run();
  }
  const lastSeen = await readerState(env, tenant);
  const online = lastSeen && Date.parse(lastSeen) > Date.parse(at) - OFFLINE_MS;
  const state = row?.status === "leased" ? "running" : online ? "queued" : "waiting";
  return { pending: { state, status: PENDING_STATUS[state], note: pendingNote(state, lastSeen) } };
}

// Há leitura pedida e ainda não devolvida para esta empresa e tipo? (lotes não pedem de novo a cada rodada)
export async function siteReadOutstanding(env, tenant, companyId, kind) {
  if (!remoteEnabled(env)) return false;
  return !!(await s(env, "SELECT 1 x FROM site_read_jobs WHERE tenant_id=? AND company_id=? AND kind=? AND status IN ('pending','leased') LIMIT 1", tenant, companyId, kind).first());
}

// Exclusão e descarte: leituras pedidas ou guardadas da empresa (e do site dela) deixam de existir; um resultado que
// chegue depois não encontra o trabalho e é descartado (não desfaz a exclusão nem o descarte).
export const cancelSiteReadsStatements = (env, tenant, { companyId, origin = null, kinds = null }) => [
  s(env, `DELETE FROM site_read_jobs WHERE tenant_id=? AND (company_id=?${origin ? " OR origin=?" : ""})${kinds ? ` AND kind IN (${kinds.map(() => "?").join(",")})` : ""}`, tenant, companyId, ...(origin ? [origin] : []), ...(kinds ?? [])),
];

// Limpeza diária (cron): resultado vencido sai; trabalho antigo encerrado sai.
export async function purgeSiteReads(env, at = now()) {
  await env.DB.batch([
    s(env, "UPDATE site_read_jobs SET result_enc=NULL,updated_at=? WHERE result_enc IS NOT NULL AND result_expires_at<?", at, at),
    s(env, "DELETE FROM site_read_jobs WHERE status IN ('done','refused') AND result_expires_at<?", addMs(at, -30 * 86400000)),
  ]);
}

// Situação para a tela (só contagens e a última conexão; sem conteúdo).
export async function siteReaderStatus(env, tenant) {
  if (!remoteEnabled(env)) return { mode: siteTransport(env) ? "local" : "unavailable" };
  const lastSeen = await readerState(env, tenant);
  const rows = (await s(env, "SELECT status, COUNT(*) n FROM site_read_jobs WHERE tenant_id=? GROUP BY status", tenant).all()).results;
  const by = Object.fromEntries(rows.map((r) => [r.status, r.n]));
  return { mode: "remote", lastSeen, online: !!lastSeen && Date.parse(lastSeen) > Date.now() - OFFLINE_MS, pending: by.pending ?? 0, running: by.leased ?? 0, refused: by.refused ?? 0 };
}

const readerActor = (tenant) => ({ id: "system-site-reader", tenant_id: tenant, role: "system" });

// Rotas do executor: POST /api/site-reader/claim e /api/site-reader/result.
export async function handleSiteReader(request, env, path, rid) {
  if (request.method !== "POST") fail(405, "method_not_allowed", "Método não permitido.");
  if (!remoteEnabled(env)) fail(503, "site_reader_not_configured", "Leitor de sites não configurado.");
  const { authenticateService, SERVICES } = await import("./bridge.js");
  const input = await authenticateService(request, env, path, SERVICES.siteReader);
  const tenant = env.DEFAULT_TENANT_ID;
  const at = now();
  if (path === "/api/site-reader/claim") return response(await claim(env, tenant, input, at));
  if (path === "/api/site-reader/result") return response(await settle(env, tenant, input, at, rid));
  fail(404, "not_found", "Rota não encontrada.");
}

async function claim(env, tenant, input, at) {
  const limit = Math.min(Math.max(Number(input.limit) || 1, 1), MAX_CLAIM);
  const st = await s(env, "SELECT last_claim_at FROM site_reader_state WHERE tenant_id=?", tenant).first();
  // Reserva vencida sem resultado (executor caiu): volta à fila; depois de MAX_ATTEMPTS, leitura impedida com o motivo.
  await env.DB.batch([
    s(env, "UPDATE site_read_jobs SET status='refused',result_note='o computador de pesquisa não concluiu a leitura em 3 tentativas',result_expires_at=?,lease_until=NULL,updated_at=? WHERE tenant_id=? AND status='leased' AND lease_until<? AND attempts>=?", addMs(at, REFUSED_RETRY_HOURS * 3600000), at, tenant, at, MAX_ATTEMPTS),
    s(env, "UPDATE site_read_jobs SET status='pending',lease_until=NULL,updated_at=? WHERE tenant_id=? AND status='leased' AND lease_until<?", at, tenant, at),
  ]);
  const rows = (await s(env, "SELECT id,kind,params_json FROM site_read_jobs WHERE tenant_id=? AND status='pending' ORDER BY requested_at LIMIT ?", tenant, limit).all()).results;
  const jobs = [];
  for (const r of rows) {
    const took = await s(env, "UPDATE site_read_jobs SET status='leased',lease_token=lease_token+1,attempts=attempts+1,lease_until=?,updated_at=? WHERE id=? AND status='pending'", addMs(at, LEASE_MS), at, r.id).run();
    if (!took.meta.changes) continue;
    const token = (await s(env, "SELECT lease_token FROM site_read_jobs WHERE id=?", r.id).first()).lease_token;
    jobs.push({ id: r.id, leaseToken: token, kind: r.kind, args: JSON.parse(r.params_json), leaseUntil: addMs(at, LEASE_MS) });
  }
  // Última conexão: gravada com trabalho ou a cada 5 min ociosa (sem uma gravação por consulta).
  if (jobs.length || !st?.last_claim_at || Date.parse(st.last_claim_at) < Date.parse(at) - STATE_WRITE_MS)
    await s(env, "INSERT INTO site_reader_state(tenant_id,last_claim_at,version) VALUES (?,?,?) ON CONFLICT(tenant_id) DO UPDATE SET last_claim_at=excluded.last_claim_at,version=excluded.version", tenant, at, String(input.version ?? "").slice(0, 60) || null).run();
  return { jobs, nextPollMs: jobs.length ? BUSY_POLL_MS : IDLE_POLL_MS };
}

async function settle(env, tenant, input, at, rid) {
  const id = String(input.id ?? ""), token = Number(input.leaseToken);
  if (!id || !Number.isInteger(token) || !["done", "refused"].includes(input.outcome)) fail(422, "invalid_result", "Resultado inválido.");
  const row = await s(env, "SELECT * FROM site_read_jobs WHERE tenant_id=? AND id=?", tenant, id).first();
  // Trabalho cancelado (exclusão, descarte) ou removido: o resultado é descartado.
  if (!row) fail(404, "site_read_not_found", "Leitura não encontrada (cancelada ou removida).");
  if (row.lease_token !== token) fail(409, "lease_mismatch", "Reserva substituída.");
  if (["done", "refused"].includes(row.status)) return { id, status: row.status, idempotent: true };
  if (row.status !== "leased") fail(409, "not_in_flight", "Leitura não reservada.");
  let status, note = null, enc = null, cap = null, expires;
  if (input.outcome === "done") {
    // Só o transporte que valida e fixa o IP; resultado compacto (o leitor nunca devolve a página).
    if (input.capability !== "validated_ip") fail(422, "invalid_capability", "Leitura sem o transporte que valida o destino.");
    const json = JSON.stringify(input.result ?? null);
    if (!input.result || typeof input.result !== "object" || json.length > MAX_RESULT_BYTES) fail(413, "result_too_large", "Resultado ausente ou grande demais.");
    status = "done"; enc = await encryptPii(json, env); cap = "validated_ip"; expires = addMs(at, RESULT_DAYS * 86400000);
  } else {
    status = "refused"; note = redactAddresses(String(input.note ?? "leitura recusada pelo executor")).slice(0, 200); expires = addMs(at, REFUSED_RETRY_HOURS * 3600000);
  }
  const r = await s(env, "UPDATE site_read_jobs SET status=?,result_enc=?,result_capability=?,result_note=?,result_expires_at=?,lease_until=NULL,updated_at=? WHERE id=? AND status='leased' AND lease_token=?", status, enc, cap, note, expires, at, id, token).run();
  if (!r.meta.changes) return { id, status: "unchanged", idempotent: true };
  await auditStatement(env, readerActor(tenant), rid, "site_reader.result", "site_read_job", id, { kind: row.kind, status, attempts: row.attempts }).run();
  // Aplicação na chegada: a operação de origem roda de novo, com as regras e restrições vigentes agora. Falha aqui não
  // perde o resultado (fica guardado; a próxima execução da operação o usa).
  let applied = null;
  try {
    applied = await applyArrival(env, tenant, row, rid);
  } catch (e) {
    console.error("site_reader_apply_failed", { kind: row.kind, message: String(e?.message ?? "").slice(0, 120) });
    applied = "failed";
  }
  return { id, status, applied };
}

async function applyArrival(env, tenant, row, rid) {
  const actor = readerActor(tenant);
  if (row.subject_type === "company" && ["people_site", "impressum"].includes(row.kind)) {
    const { researchAfterSiteRead } = await import("./people.js");
    return (await researchAfterSiteRead(env, actor, rid, row.subject_id)) ? "people" : "skipped";
  }
  if (row.subject_type === "company" && row.kind === "channels") {
    const { researchChannelsAfterSiteRead } = await import("./company-channels.js");
    return (await researchChannelsAfterSiteRead(env, actor, rid, row.subject_id)) ? "channels" : "skipped";
  }
  if (row.subject_type === "search" && row.kind === "site_roles") {
    const { readRolesAfterSiteRead } = await import("./discovery.js");
    return (await readRolesAfterSiteRead(env, actor, rid, row.subject_id)) ? "roles" : "skipped";
  }
  if (row.subject_type === "search" && row.kind === "impressum") {
    const { contactsAfterSiteRead } = await import("./discovery.js");
    return (await contactsAfterSiteRead(env, actor, rid, row.subject_id)) ? "contacts" : "skipped";
  }
  return "engine"; // conciliação: o motor da prospecção lê o resultado na próxima execução da etapa
}
export { TASK_KINDS };
