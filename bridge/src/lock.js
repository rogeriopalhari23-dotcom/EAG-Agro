// Trava de instância por diário: um único processo da ponte por diário (evita dois processos enviando pela mesma caixa).
// Revisão de 28/10/2026 (reproduzido com processos reais, bridge/test/trava-instancia.test.mjs):
//  - a trava nasce já com o PID: arquivo temporário deste processo + link para o caminho da trava, que falha se ela já
//    existe. Não há instante com trava vazia (antes, outro início lia PID vazio e apagava a trava válida);
//  - trava de processo encerrado (queda sem liberar) é retomada só sob a trava de recuperação, exclusiva; dentro dela o PID
//    é conferido de novo (antes, dois inícios simultâneos podiam apagar a trava recém-criada um do outro);
//  - a liberação só apaga a trava se ela ainda for deste processo;
//  - trava sem PID legível ou recuperação abandonada (queda no meio da retomada) não é apagada sozinha: o início recusa
//    com o motivo, para conferência.
// Limite conhecido: PID reaproveitado pelo sistema para outro programa faz a trava parecer viva (o início recusa; nunca
// gera dois ativos). Exige sistema de arquivos com link (NTFS, ext4); sem ele o início falha com o erro.
import { readFileSync, writeFileSync, linkSync, unlinkSync } from "node:fs";

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
};
function create(path, pid) {
  const tmp = `${path}.${pid}.tmp`;
  writeFileSync(tmp, String(pid));
  try {
    linkSync(tmp, path);
    return true;
  } catch (e) {
    if (e.code === "EEXIST") return false;
    throw e;
  } finally {
    try {
      unlinkSync(tmp);
    } catch {}
  }
}
// PID gravado na trava: número, NaN (ilegível) ou null (não existe).
function holder(path) {
  try {
    const t = readFileSync(path, "utf8").trim();
    return /^\d+$/.test(t) ? Number(t) : NaN;
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}
const handle = (path, pid) => ({
  release() {
    try {
      if (holder(path) === pid) unlinkSync(path);
    } catch {}
  },
});

export function acquireInstanceLock(path, { pid = process.pid, alive = isAlive } = {}) {
  if (create(path, pid)) return handle(path, pid);
  const other = holder(path);
  if (other === null) {
    if (create(path, pid)) return handle(path, pid);
    throw new Error("Outra instância da ponte criou a trava agora; tente de novo.");
  }
  if (Number.isNaN(other)) throw new Error(`Trava da ponte sem PID legível (${path}): confira se outra instância está ativa e remova a trava à mão.`);
  if (other !== pid && alive(other)) throw new Error(`Outra instância da ponte está ativa (PID ${other}).`);
  const rec = `${path}.recover`;
  if (!create(rec, pid)) {
    const r = holder(rec);
    throw new Error(Number.isInteger(r) && alive(r) ? `Outra instância da ponte está retomando a trava (PID ${r}).` : `Trava de recuperação abandonada (${rec}): confira e remova à mão.`);
  }
  try {
    if (holder(path) !== other) throw new Error("A trava mudou durante a retomada: outra instância iniciou; tente de novo.");
    unlinkSync(path);
    if (!create(path, pid)) throw new Error("Outra instância criou a trava durante a retomada; tente de novo.");
  } finally {
    try {
      unlinkSync(rec);
    } catch {}
  }
  return handle(path, pid);
}
