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
  const requesters = requestersOf(deps);
  const { task, args: a, origin } = normalizeTask(kind, args);
  const t = siteTransport(env, deps);
  if (t) return { result: await task.run(a, t), capability: transportCapability(t) };
  if (!remoteEnabled(env)) return { pending: { state: "unavailable", status: PENDING_STATUS.unavailable, note: NO_SITE_TRANSPORT } };
  const at = now();
  const key = await jobKey(kind, a);
  const row = await s(env, "SELECT * FROM site_read_jobs WHERE tenant_id=? AND job_key=?", tenant, key).first();
  const live = row && row.result_expires_at && row.result_expires_at > at;
  if (row?.status === "done" && live && row.result_enc) {
    // Entregue à operação de origem deste solicitante (que roda com ele agora): aplicado. Sem pedido em aberto, nada é gravado.
    // Na aplicação da chegada (deps.delivered), só é marcado depois que a operação termina sem erro.
    if (deps?.delivered) deps.delivered.add(row.id);
    else await s(env, "UPDATE site_read_requests SET status='applied',note=NULL,next_apply_at=NULL,updated_at=? WHERE read_id=? AND subject_type=? AND subject_id=? AND status IN ('waiting','failed')", at, row.id, subject.type, subject.id).run();
    return { result: JSON.parse(await decryptPii(row.result_enc, env)), capability: row.result_capability, jobId: row.id };
  }
  if (row?.status === "refused" && live) return { pending: { state: "refused", status: PENDING_STATUS.refused, note: pendingNote("refused", null, row.result_note) } };
  const companyId = subject.companyId ?? (subject.type === "company" ? subject.id : null);
  let readId = row?.id;
  if (!row || ((row.status === "done" || row.status === "refused") && !live)) {
    // Pedido novo, ou resultado vencido: volta para a fila com o mesmo identificador (chave estável, sem duplicar).
    await s(env, `INSERT INTO site_read_jobs(id,tenant_id,kind,job_key,origin,params_json,subject_type,subject_id,company_id,status,requested_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,'pending',?,?)
      ON CONFLICT(tenant_id,job_key) DO UPDATE SET status='pending',attempts=0,lease_until=NULL,result_enc=NULL,result_capability=NULL,result_note=NULL,result_expires_at=NULL,company_id=COALESCE(site_read_jobs.company_id,excluded.company_id),requested_at=excluded.requested_at,updated_at=excluded.updated_at`,
      readId ?? crypto.randomUUID(), tenant, kind, key, origin, JSON.stringify(a), subject.type, subject.id, companyId, at, at).run();
    readId ??= (await s(env, "SELECT id FROM site_read_jobs WHERE tenant_id=? AND job_key=?", tenant, key).first()).id;
  } else if (companyId && !row.company_id) await s(env, "UPDATE site_read_jobs SET company_id=? WHERE id=?", companyId, row.id).run();
  // Cada solicitante (empresa, busca ou rodada, e a prospecção que pediu) recebe o resultado na chegada.
  await registerRequests(env, tenant, readId, subject, requesters, at);
  const lastSeen = await readerState(env, tenant);
  const online = lastSeen && Date.parse(lastSeen) > Date.parse(at) - OFFLINE_MS;
  const state = row?.status === "leased" ? "running" : online ? "queued" : "waiting";
  return { pending: { state, status: PENDING_STATUS[state], note: pendingNote(state, lastSeen) } };
}

// Há leitura pedida e ainda não devolvida para esta empresa e tipo? (lotes não pedem de novo a cada rodada)
// Com `deps.requesters` (prospecção), o lote passa a ser também solicitante da leitura em aberto (recebe o resultado e vê
// a situação dela), sem pedir de novo.
export async function siteReadOutstanding(env, tenant, companyId, kinds, deps = {}) {
  if (!remoteEnabled(env)) return false;
  const list = [kinds].flat();
  const rows = (await s(env, `SELECT id FROM site_read_jobs WHERE tenant_id=? AND company_id=? AND kind IN (${list.map(() => "?").join(",")}) AND status IN ('pending','leased')`, tenant, companyId, ...list).all()).results;
  const requesters = requestersOf(deps);
  if (requesters.length) for (const r of rows) await registerRequests(env, tenant, r.id, { type: "company", id: companyId }, requesters, now());
  return rows.length > 0;
}

// Prospecção que pediu (chamada interna do motor, src/prospect/engine.js): cabeçalho aceito só de chamadas internas.
export const REQUESTER_HEADER = "x-compass-prospect-job";
export function requesterDeps(request) {
  const id = new URL(request.url).host === "compass.internal" ? request.headers.get(REQUESTER_HEADER) : null;
  return id ? { requesters: [String(id).slice(0, 80)] } : {};
}
const requestersOf = (deps) => [...new Set((deps?.requesters ?? []).filter(Boolean).map(String))];
// Pedido de um solicitante: novo, ou reaberto se a leitura voltou para a fila (resultado vencido). Pedido já em aberto não
// é regravado (sem gravação a cada execução da etapa).
async function registerRequests(env, tenant, readId, subject, requesters, at) {
  for (const requester of requesters.length ? requesters : [""])
    await s(env, `INSERT INTO site_read_requests(read_id,tenant_id,subject_type,subject_id,requester,status,requested_at,updated_at) VALUES (?,?,?,?,?,'waiting',?,?)
      ON CONFLICT(read_id,subject_type,subject_id,requester) DO UPDATE SET status='waiting',apply_attempts=0,next_apply_at=NULL,note=NULL,updated_at=excluded.updated_at WHERE site_read_requests.status IN ('applied','expired','cancelled')`,
      readId, tenant, subject.type, subject.id, requester, at, at).run();
}
// Encerramento sem aplicação de pedidos de um solicitante (ex.: prospecção que seguiu depois do prazo de espera).
export const expireRequestsStatement = (env, tenant, { requester, subjectType, subjectId, note }) =>
  s(env, "UPDATE site_read_requests SET status='expired',note=?,next_apply_at=NULL,updated_at=? WHERE tenant_id=? AND requester=? AND subject_type=? AND subject_id=? AND status IN ('waiting','failed')", String(note).slice(0, 200), now(), tenant, requester, subjectType, subjectId);

// Exclusão e descarte: leituras pedidas ou guardadas da empresa (e do site dela) deixam de existir; um resultado que
// chegue depois não encontra o trabalho e é descartado (não desfaz a exclusão nem o descarte).
export function cancelSiteReadsStatements(env, tenant, { companyId, origin = null, kinds = null }) {
  const where = `tenant_id=? AND (company_id=?${origin ? " OR origin=?" : ""})${kinds ? ` AND kind IN (${kinds.map(() => "?").join(",")})` : ""}`;
  const args = [tenant, companyId, ...(origin ? [origin] : []), ...(kinds ?? [])];
  return [
    s(env, `UPDATE site_read_requests SET status='cancelled',note='leitura cancelada (exclusão ou descarte)',next_apply_at=NULL,updated_at=? WHERE status IN ('waiting','failed') AND read_id IN (SELECT id FROM site_read_jobs WHERE ${where})`, now(), ...args),
    s(env, `DELETE FROM site_read_jobs WHERE ${where}`, ...args),
  ];
}

// Limpeza diária (cron): resultado vencido sai; trabalho antigo encerrado sai.
export async function purgeSiteReads(env, at = now()) {
  await env.DB.batch([
    s(env, "UPDATE site_read_jobs SET result_enc=NULL,updated_at=? WHERE result_enc IS NOT NULL AND result_expires_at<?", at, at),
    s(env, "DELETE FROM site_read_jobs WHERE status IN ('done','refused') AND result_expires_at<?", addMs(at, -30 * 86400000)),
    s(env, "UPDATE site_read_requests SET status='expired',note='leitura não feita em 30 dias',next_apply_at=NULL,updated_at=? WHERE status IN ('waiting','failed') AND read_id IN (SELECT id FROM site_read_jobs WHERE status IN ('pending','leased') AND requested_at<?)", at, addMs(at, -30 * 86400000)),
    s(env, "DELETE FROM site_read_jobs WHERE status IN ('pending','leased') AND requested_at<?", addMs(at, -30 * 86400000)),
    s(env, "DELETE FROM site_read_requests WHERE updated_at<? AND (status IN ('applied','expired','cancelled','failed') OR read_id NOT IN (SELECT id FROM site_read_jobs))", addMs(at, -30 * 86400000)),
  ]);
}

// Situação para a tela (só contagens e a última conexão; sem conteúdo).
// Com `job`, a situação é a das leituras pedidas por aquela prospecção (cada pedido dela), nunca a da fila inteira:
// aguardando, em execução, recebida e ainda não aplicada, aplicada, ou encerrada sem aplicação (recusada, cancelada,
// vencida ou com falha na aplicação esgotada). Pedido sem a leitura correspondente (limpeza) conta como vencido.
export const REQUEST_STATES = ["waiting", "running", "received", "applied", "refused", "cancelled", "expired", "failed"];
export function requestState(r, at = now()) {
  if (r.rs === "applied") return "applied";
  if (r.rs === "cancelled") return "cancelled";
  if (r.rs === "expired" || !r.js) return "expired";
  if (r.js === "refused") return "refused";
  if (r.js === "pending") return "waiting";
  if (r.js === "leased") return "running";
  if (!r.result_expires_at || r.result_expires_at <= at) return "expired";
  return r.rs === "failed" && !r.next_apply_at ? "failed" : "received";
}
export async function siteReaderStatus(env, tenant, { job = null } = {}) {
  if (!remoteEnabled(env)) return { mode: siteTransport(env) ? "local" : "unavailable" };
  const lastSeen = await readerState(env, tenant);
  const base = { mode: "remote", lastSeen, online: !!lastSeen && Date.parse(lastSeen) > Date.now() - OFFLINE_MS };
  if (job) {
    const rows = (await s(env, "SELECT r.status rs, r.next_apply_at, r.note, j.status js, j.kind, j.result_expires_at, r.subject_type FROM site_read_requests r LEFT JOIN site_read_jobs j ON j.id=r.read_id WHERE r.tenant_id=? AND r.requester=?", tenant, String(job)).all()).results;
    const at = now();
    const counts = Object.fromEntries(REQUEST_STATES.map((k) => [k, 0]));
    const byKind = {};
    for (const r of rows) {
      const st = requestState(r, at);
      counts[st]++;
      const k = r.kind ?? "removed";
      (byKind[k] ??= Object.fromEntries(REQUEST_STATES.map((x) => [x, 0])))[st]++;
    }
    return { ...base, job: String(job), total: rows.length, counts, byKind, open: counts.waiting + counts.running + counts.received };
  }
  const rows = (await s(env, "SELECT status, COUNT(*) n FROM site_read_jobs WHERE tenant_id=? GROUP BY status", tenant).all()).results;
  const by = Object.fromEntries(rows.map((r) => [r.status, r.n]));
  return { ...base, pending: by.pending ?? 0, running: by.leased ?? 0, refused: by.refused ?? 0 };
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
  if (path === "/api/site-reader/claim") return response(await claim(env, tenant, input, at, rid));
  if (path === "/api/site-reader/result") return response(await settle(env, tenant, input, at, rid));
  fail(404, "not_found", "Rota não encontrada.");
}

async function claim(env, tenant, input, at, rid) {
  const limit = Math.min(Math.max(Number(input.limit) || 1, 1), MAX_CLAIM);
  const st = await s(env, "SELECT last_claim_at FROM site_reader_state WHERE tenant_id=?", tenant).first();
  // Reserva vencida sem resultado (executor caiu): volta à fila; depois de MAX_ATTEMPTS, leitura impedida com o motivo.
  await env.DB.batch([
    s(env, "UPDATE site_read_jobs SET status='refused',result_note='o computador de pesquisa não concluiu a leitura em 3 tentativas',result_expires_at=?,lease_until=NULL,updated_at=? WHERE tenant_id=? AND status='leased' AND lease_until<? AND attempts>=?", addMs(at, REFUSED_RETRY_HOURS * 3600000), at, tenant, at, MAX_ATTEMPTS),
    s(env, "UPDATE site_read_jobs SET status='pending',lease_until=NULL,updated_at=? WHERE tenant_id=? AND status='leased' AND lease_until<?", at, tenant, at),
  ]);
  // Resultado guardado e ainda não aplicado (falha na aplicação ou interrupção logo depois de guardar): nova tentativa
  // limitada, no ritmo das consultas do executor (sem processo novo).
  await recoverApplications(env, tenant, at, rid);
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
  // Reserva vencida: o resultado tardio não é aceito (o trabalho volta à fila na próxima consulta, com reserva nova).
  if (!row.lease_until || row.lease_until < at) fail(409, "lease_expired", "Reserva vencida.");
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
  const r = await s(env, "UPDATE site_read_jobs SET status=?,result_enc=?,result_capability=?,result_note=?,result_expires_at=?,lease_until=NULL,updated_at=? WHERE id=? AND status='leased' AND lease_token=? AND lease_until>=?", status, enc, cap, note, expires, at, id, token, at).run();
  if (!r.meta.changes) return { id, status: "unchanged", idempotent: true };
  await auditStatement(env, readerActor(tenant), rid, "site_reader.result", "site_read_job", id, { kind: row.kind, status, attempts: row.attempts }).run();
  // Recebido não é aplicado: cada solicitante tem a operação de origem refeita agora, com as regras e restrições vigentes.
  // Leitura impedida: os solicitantes não têm o que aplicar (a situação deles vem da leitura).
  const applied = status === "done" ? await applyToRequesters(env, tenant, { ...row, status }, rid, at) : [];
  return { id, status, applied };
}

// Aplicação na chegada, por solicitante (empresa, busca ou rodada). Falha: o resultado fica guardado e a aplicação é
// tentada de novo até APPLY_RETRY_MS.length vezes (registrado); depois, "não aplicada" com o motivo. A operação de origem
// que rodar depois por outro caminho também usa o resultado guardado (e marca o pedido como aplicado).
export const APPLY_RETRY_MS = [5 * 60000, 30 * 60000, 2 * 3600000];
const ENGINE_RECHECK_MS = 30 * 60000;
async function applyToRequesters(env, tenant, row, rid, at) {
  const reqs = (await s(env, "SELECT subject_type, subject_id, requester, apply_attempts FROM site_read_requests WHERE read_id=? AND status IN ('waiting','failed')", row.id).all()).results;
  // Leitura sem pedido registrado (anterior a 0057): o solicitante gravado na própria leitura.
  const all = reqs.length || (await s(env, "SELECT 1 x FROM site_read_requests WHERE read_id=? LIMIT 1", row.id).first()) ? reqs : [{ subject_type: row.subject_type, subject_id: row.subject_id, requester: "", apply_attempts: 0, legacy: true }];
  const subjects = new Map();
  for (const q of all) {
    const k = `${q.subject_type}|${q.subject_id}`;
    if (!subjects.has(k)) subjects.set(k, { type: q.subject_type, id: q.subject_id, requesters: [], attempts: 0 });
    const sub = subjects.get(k);
    if (q.requester) sub.requesters.push(q.requester);
    sub.attempts = Math.max(sub.attempts, q.apply_attempts);
  }
  const out = [];
  for (const sub of subjects.values()) out.push(await applySubject(env, tenant, row, sub, rid, at));
  return out;
}
const subjectWhere = "read_id=? AND subject_type=? AND subject_id=? AND status IN ('waiting','failed')";
async function applySubject(env, tenant, row, sub, rid, at) {
  const mark = (status, note, next = null, attempts = sub.attempts) =>
    s(env, `UPDATE site_read_requests SET status=?,note=?,next_apply_at=?,apply_attempts=?,updated_at=? WHERE ${subjectWhere}`, status, note, next, attempts, at, row.id, sub.type, sub.id).run();
  let outcome;
  const delivered = new Set();
  try {
    outcome = await applyArrival(env, tenant, row, sub, rid, delivered);
  } catch (e) {
    const attempts = sub.attempts + 1;
    const next = attempts <= APPLY_RETRY_MS.length ? addMs(at, APPLY_RETRY_MS[attempts - 1]) : null;
    console.error("site_reader_apply_failed", { kind: row.kind, attempts, message: String(e?.message ?? "").slice(0, 120) });
    await mark("failed", next ? "falha ao aplicar; nova tentativa programada" : `não aplicada depois de ${attempts} tentativas`, next, attempts);
    await auditStatement(env, readerActor(tenant), rid, "site_reader.apply_failed", "site_read_job", row.id, { kind: row.kind, subject: sub.type, attempts, retry: !!next }).run();
    return { subject: sub.type, outcome: "failed", retry: !!next };
  }
  if (outcome === "engine") {
    // Conciliação: o motor de cada prospecção que pediu retoma a etapa agora (ela lê o resultado guardado e o pedido
    // vira "aplicado"). Prospecção já encerrada: não é reaberta; o resultado fica guardado para uma nova execução.
    let woke = 0, ended = 0;
    for (const job of sub.requesters) {
      const j = await s(env, "SELECT status FROM prospect_jobs WHERE tenant_id=? AND id=?", tenant, job).first();
      if (j && ["waiting", "queued", "running", "paused", "needs_decision"].includes(j.status)) {
        await s(env, "UPDATE prospect_jobs SET next_run_at=? WHERE id=? AND status='waiting' AND (next_run_at IS NULL OR next_run_at>?)", at, job, at).run();
        if (j.status === "waiting") {
          woke++;
          try { await env.ASYNC_QUEUE?.send({ type: "prospect_job", jobId: job }); } catch { console.error("prospect_enqueue_failed", { id: job }); }
        }
        await s(env, "UPDATE site_read_requests SET next_apply_at=?,updated_at=? WHERE read_id=? AND subject_type=? AND subject_id=? AND requester=? AND status='waiting'", addMs(at, ENGINE_RECHECK_MS), at, row.id, sub.type, sub.id, job).run();
      } else {
        ended++;
        await s(env, "UPDATE site_read_requests SET status='expired',note=?,next_apply_at=NULL,updated_at=? WHERE read_id=? AND subject_type=? AND subject_id=? AND requester=? AND status IN ('waiting','failed')", "chegou depois do fim da prospecção: não aplicada a ela; guardada 7 dias para uma nova execução da mesma área", at, row.id, sub.type, sub.id, job).run();
      }
    }
    return { subject: sub.type, outcome: "engine", woke, ended };
  }
  // Operação de origem terminou: as leituras que ela recebeu ficam aplicadas para este solicitante. Se não usou esta
  // (empresa descartada, busca encerrada, site trocado, oposição ou dados já atualizados), o pedido é encerrado sem
  // aplicação, com o motivo — nunca "aplicado".
  for (const id of delivered) await s(env, "UPDATE site_read_requests SET status='applied',note=NULL,next_apply_at=NULL,updated_at=? WHERE read_id=? AND subject_type=? AND subject_id=? AND status IN ('waiting','failed')", at, id, sub.type, sub.id).run();
  // Leitura tardia aplicada a uma empresa (pessoas, canais): a avaliação por oferta de cada prospecção que pediu é
  // refeita com a versão guardada nela (src/offers.js); grava só se algo mudou. Falha aqui não desfaz a aplicação.
  if (sub.type === "company" && sub.requesters.length && ["people", "channels"].includes(outcome)) {
    try {
      const { reassessAfterArrival } = await import("./offers.js");
      await reassessAfterArrival(env, readerActor(tenant), rid, sub.id, sub.requesters);
    } catch (e) {
      console.error("offer_reassess_failed", { message: String(e?.message ?? "").slice(0, 120) });
    }
  }
  if (delivered.has(row.id)) return { subject: sub.type, outcome };
  if (outcome === "skipped") await mark("expired", "não aplicada: a empresa ou a busca mudou (descartada, encerrada ou sem aderência)");
  else await mark("expired", "a operação de origem rodou sem usar esta leitura (site atual diferente ou dados já atualizados)");
  return { subject: sub.type, outcome };
}

async function applyArrival(env, tenant, row, sub, rid, delivered) {
  const actor = readerActor(tenant);
  const deps = { requesters: sub.requesters, delivered };
  if (sub.type === "company" && ["people_site", "impressum"].includes(row.kind)) {
    const { researchAfterSiteRead } = await import("./people.js");
    return (await researchAfterSiteRead(env, actor, rid, sub.id, deps)) ? "people" : "skipped";
  }
  if (sub.type === "company" && row.kind === "channels") {
    const { researchChannelsAfterSiteRead } = await import("./company-channels.js");
    return (await researchChannelsAfterSiteRead(env, actor, rid, sub.id, deps)) ? "channels" : "skipped";
  }
  if (sub.type === "search" && row.kind === "site_roles") {
    const { readRolesAfterSiteRead } = await import("./discovery.js");
    return (await readRolesAfterSiteRead(env, actor, rid, sub.id, deps)) ? "roles" : "skipped";
  }
  if (sub.type === "search" && row.kind === "impressum") {
    const { contactsAfterSiteRead } = await import("./discovery.js");
    return (await contactsAfterSiteRead(env, actor, rid, sub.id, deps)) ? "contacts" : "skipped";
  }
  return "engine"; // conciliação: o motor da prospecção lê o resultado na próxima execução da etapa
}

// Recuperação limitada: pedidos de leituras já recebidas e não aplicados — falha registrada com nova tentativa vencida, ou
// sem tentativa nenhuma há mais de 2 min (interrupção entre guardar e aplicar). Poucos por consulta.
const RECOVER_PER_CLAIM = 2, RECOVER_GRACE_MS = 2 * 60000;
async function recoverApplications(env, tenant, at, rid) {
  const rows = (await s(env, `SELECT DISTINCT r.read_id FROM site_read_requests r JOIN site_read_jobs j ON j.id=r.read_id
    WHERE r.tenant_id=? AND j.status='done' AND j.result_enc IS NOT NULL AND j.result_expires_at>? AND
      ((r.status='failed' AND r.next_apply_at IS NOT NULL AND r.next_apply_at<=?) OR (r.status='waiting' AND (r.next_apply_at IS NULL OR r.next_apply_at<=?) AND j.updated_at<?))
    LIMIT ?`, tenant, at, at, at, addMs(at, -RECOVER_GRACE_MS), RECOVER_PER_CLAIM).all()).results;
  for (const { read_id } of rows) {
    const row = await s(env, "SELECT * FROM site_read_jobs WHERE id=?", read_id).first();
    if (!row) continue;
    // Pedido de conciliação ainda aguardando o motor: conta como tentativa (limitada) para não reavisar sem fim.
    await s(env, "UPDATE site_read_requests SET apply_attempts=apply_attempts+1,updated_at=? WHERE read_id=? AND status='waiting' AND subject_type='round'", at, read_id).run();
    await s(env, "UPDATE site_read_requests SET status='failed',note=?,next_apply_at=NULL,updated_at=? WHERE read_id=? AND status IN ('waiting','failed') AND apply_attempts>?", `não aplicada depois de ${APPLY_RETRY_MS.length + 1} tentativas`, at, read_id, APPLY_RETRY_MS.length).run();
    await auditStatement(env, readerActor(tenant), rid, "site_reader.apply_retry", "site_read_job", read_id, { kind: row.kind }).run();
    await applyToRequesters(env, tenant, row, rid, at);
  }
}
export { TASK_KINDS };
