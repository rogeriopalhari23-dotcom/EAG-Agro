// Um ciclo do executor de leitura de sites (scripts/site-reader.mjs): reserva até `limit` trabalhos no Compass, lê cada
// site com o transporte que valida e fixa o IP (scripts/lib/public-site-fetch.mjs) pela tarefa da lista fechada
// (src/site-tasks.js) e devolve só o resultado estruturado. Nada de página, endereço ou conteúdo vai para o registro (log).
// Processo separado da ponte de e-mail: não usa o diário nem a trava dela; uma leitura lenta não atrasa o envio.
import { normalizeTask } from "../../src/site-tasks.js";

export const JOB_TIMEOUT_MS = 90_000;
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error("tempo esgotado"), { code: "job_timeout" })), ms).unref?.())]);

export async function readerCycle({ compass, transport, log = () => {}, limit = 1, version = null, jobTimeoutMs = JOB_TIMEOUT_MS }) {
  const { jobs = [], nextPollMs = null } = await compass.call("/api/site-reader/claim", { limit, version });
  let done = 0, refused = 0, dropped = 0;
  for (const j of jobs) {
    let report;
    try {
      // Conferência de novo no executor: só tipos conhecidos e site https público (o Compass já conferiu ao pedir).
      const { task, args } = normalizeTask(j.kind, j.args);
      if (transport?.capability !== "validated_ip") throw Object.assign(new Error("transporte sem validação de destino"), { code: "unsafe_transport" });
      report = { outcome: "done", result: await withTimeout(task.run(args, transport), jobTimeoutMs), capability: transport.capability };
    } catch (e) {
      report = { outcome: "refused", note: `leitura recusada (${e?.code ?? e?.name ?? "erro"})` };
    }
    try {
      await compass.call("/api/site-reader/result", { id: j.id, leaseToken: j.leaseToken, ...report });
      report.outcome === "done" ? done++ : refused++;
      log("site_read", { job: String(j.id).slice(0, 8), kind: j.kind, outcome: report.outcome });
    } catch (e) {
      // 404 (cancelado: exclusão ou descarte) ou 409 (reserva substituída): o resultado é descartado. Outro erro: a reserva
      // vence no Compass e o trabalho volta à fila (sem duplicar: resultado idempotente por reserva).
      dropped++;
      log("site_read_report_failed", { job: String(j.id).slice(0, 8), kind: j.kind, status: e?.status ?? null, code: e?.code ?? null });
    }
  }
  return { jobs: jobs.length, done, refused, dropped, nextPollMs };
}

// Intervalo até a próxima consulta: imediato com trabalho; ociosa, o sugerido pelo Compass crescendo até `maxIdleMs`;
// Compass inacessível, espera crescente (sem repetir sem parar).
export function nextDelay({ jobs, nextPollMs, idleRounds, failures }, { minIdleMs = 120_000, maxIdleMs = 600_000, errorMs = 60_000, maxErrorMs = 900_000 } = {}) {
  if (failures) return Math.min(errorMs * 2 ** (failures - 1), maxErrorMs);
  if (jobs) return Math.max(nextPollMs ?? 1000, 1000);
  return Math.min(Math.max(nextPollMs ?? minIdleMs, minIdleMs) * 2 ** Math.min(idleRounds, 3), maxIdleMs);
}
