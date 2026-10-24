// Diário persistente de UM executor local. Não coordena a mesma chave em outra máquina.
// O arquivo inicial deve ser reconciliado com o consumo da conta; ausência/corrupção nunca significam zero.
import { openSync, closeSync, readFileSync, writeFileSync, fsyncSync, renameSync, unlinkSync, realpathSync } from 'node:fs';
import { dirname, basename, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const error = (code, message) => Object.assign(new Error(message), { code });
export function openBraveLedger(file, { now = () => new Date(), limit = 900 } = {}) {
  if (!Number.isInteger(limit) || limit < 0 || limit > 900) throw error('brave_ledger_invalid', 'Limite inválido.');
  // Resolve aliases/symlinks existentes antes de escolher o caminho do bloqueio.
  const path = realpathSync(resolve(file));
  const lock = `${path}.lock`, token = randomUUID();
  let fd;
  try { fd = openSync(lock, 'wx', 0o600); } catch { throw error('brave_ledger_locked', 'Outro executor usa o diário, ou o bloqueio não pôde ser criado.'); }
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    try { closeSync(fd); } finally {
      // Nunca remove um bloqueio que tenha sido substituído por outro processo.
      try { if (JSON.parse(readFileSync(lock, 'utf8')).token === token) unlinkSync(lock); } catch { /* preservar para conferência */ }
    }
  };
  const read = () => {
    if (closed) throw error('brave_ledger_closed', 'Executor já encerrado.');
    let data;
    try { data = JSON.parse(readFileSync(path, 'utf8')); } catch { throw error('brave_ledger_invalid', 'Diário ausente ou inválido; confira o consumo antes de continuar.'); }
    if (!data || Array.isArray(data) || typeof data !== 'object' || Object.entries(data).some(([k,v]) => !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(k) || !Number.isSafeInteger(v) || v < 0))
      throw error('brave_ledger_invalid', 'Formato do diário inválido; nenhum consumo foi reiniciado.');
    return data;
  };
  try { writeFileSync(fd, JSON.stringify({ pid: process.pid, token })); fsyncSync(fd); read(); } catch (e) { close(); throw e; }
  return {
    close,
    snapshot() { const data = read(), month = now().toISOString().slice(0,7); return { month, used: data[month] ?? 0 }; },
    reserve() {
      const data = read(), month = now().toISOString().slice(0,7), used = data[month] ?? 0;
      if (used >= limit) throw error('brave_ledger_limit', 'Orçamento mensal esgotado no diário persistente.');
      data[month] = used + 1;
      const temp = join(dirname(path), `.${basename(path)}.${token}.tmp`);
      let tmp;
      try {
        tmp = openSync(temp, 'wx', 0o600);
        writeFileSync(tmp, JSON.stringify(data)); fsyncSync(tmp); closeSync(tmp); tmp = undefined;
        renameSync(temp, path);
      } catch (e) {
        if (tmp !== undefined) closeSync(tmp);
        try { unlinkSync(temp); } catch { /* nada criado */ }
        throw error('brave_ledger_write_failed', `Não foi possível reservar o consumo (${e.code ?? 'erro'}).`);
      }
      return { month, used: data[month] };
    },
  };
}
