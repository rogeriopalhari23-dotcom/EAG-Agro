// Executor de leitura de sites corporativos (2026-10-28): roda no computador que já executa a ponte de e-mail, como
// PROCESSO SEPARADO (trava, configuração e registro próprios; não usa o diário da ponte). Busca no Compass os trabalhos
// pedidos pelos fluxos autorizados (src/site-reader.js), lê com o transporte que valida e fixa o IP e devolve o resultado.
// Não aceita URL, comando nem arquivo de fora: só os tipos da lista fechada (src/site-tasks.js).
//
// Configuração (uma vez; segredos por CREDENTIALS_DIRECTORY ou variável de ambiente, nunca no código):
//   COMPASS_URL                         https://… do Compass
//   SITE_READER_HMAC_KEY                chave HMAC própria do leitor (≠ BRIDGE_HMAC_KEY)
//   SITE_READER_ACCESS_CLIENT_ID/_SECRET token de serviço do Access só para /api/site-reader
//   SITE_READER_DATA_DIR                pasta da trava (padrão: ./dados-leitor)
// Uso: node scripts/site-reader.mjs           (contínuo, com espera crescente quando ocioso)
//      node scripts/site-reader.mjs --once    (um ciclo; para tarefa agendada)
import { openSync, closeSync, readFileSync, writeFileSync, unlinkSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { compassClient } from "../bridge/src/compass.js";
import { createPublicSiteFetch } from "./lib/public-site-fetch.mjs";
import { readerCycle, nextDelay } from "./lib/site-reader-cycle.mjs";

export const VERSION = "eag-site-reader/0.1.0";
const env = process.env;
function secret(name, optional = false) {
  if (env.CREDENTIALS_DIRECTORY) {
    try { return readFileSync(join(env.CREDENTIALS_DIRECTORY, name), "utf8").trim(); } catch {}
  }
  if (!env[name] && !optional) throw new Error(`Segredo ausente: ${name}`);
  return env[name] ?? null;
}
const log = (event, data = {}) => console.log(JSON.stringify({ at: new Date().toISOString(), event, ...data }));

const dir = env.SITE_READER_DATA_DIR || "./dados-leitor";
mkdirSync(dir, { recursive: true });
const lockPath = join(dir, "site-reader.lock");
let fd;
try {
  fd = openSync(lockPath, "wx");
} catch {
  const pid = Number(readFileSync(lockPath, "utf8").trim());
  let alive = false;
  try { process.kill(pid, 0); alive = true; } catch (e) { alive = e.code === "EPERM"; }
  if (pid && alive) throw new Error(`Outra instância do leitor está ativa (PID ${pid}).`);
  unlinkSync(lockPath);
  fd = openSync(lockPath, "wx");
}
writeFileSync(fd, String(process.pid));
const release = () => { try { closeSync(fd); unlinkSync(lockPath); } catch {} };
process.on("exit", release);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(0));

const clientId = env.SITE_READER_ACCESS_CLIENT_ID || null;
const compass = compassClient({ baseUrl: env.COMPASS_URL, hmacKey: secret("SITE_READER_HMAC_KEY"), accessClientId: clientId, accessClientSecret: clientId ? secret("SITE_READER_ACCESS_CLIENT_SECRET") : null });
// Transporte dos sites: sem nenhuma credencial (nem do Compass, nem do Access, nem do e-mail); só Accept e User-Agent.
const transport = createPublicSiteFetch();
const once = process.argv.includes("--once");
log("site_reader_started", { version: VERSION, once });
let idleRounds = 0, failures = 0;
for (;;) {
  let r = { jobs: 0, nextPollMs: null };
  try {
    r = await readerCycle({ compass, transport, log, limit: 1, version: VERSION });
    failures = 0;
    idleRounds = r.jobs ? 0 : idleRounds + 1;
  } catch (e) {
    failures++;
    log("site_reader_cycle_failed", { status: e?.status ?? null, code: e?.code ?? null });
  }
  if (once) break;
  await new Promise((res) => setTimeout(res, nextDelay({ ...r, idleRounds, failures })));
}
process.exitCode = 0;
