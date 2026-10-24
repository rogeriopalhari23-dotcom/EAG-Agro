// Diário persistente de UM executor local. Não coordena a mesma chave em outra máquina.
// O arquivo inicial deve ser reconciliado com o consumo da conta; ausência/corrupção nunca significam zero.
// Formato: o total do mês na raiz, como sempre ({"2026-10":30}); os limites por contexto ficam em "_contextos"
// ({"_contextos":{"2026-10":{"busca:deu:product-05:trader":2}}}). Total e contexto mudam juntos, na mesma gravação
// atômica e sob o mesmo bloqueio: a reserva é feita ANTES da chamada e nunca é devolvida sozinha, porque depois de
// uma interrupção não há como saber se a chamada chegou ao provedor.
import { openSync, closeSync, readFileSync, writeFileSync, fsyncSync, renameSync, unlinkSync, realpathSync } from 'node:fs';
import { dirname, basename, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const error = (code, message) => Object.assign(new Error(message), { code });
const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const CTX = '_contextos';
// Vínculos de identidade: identificação anterior → identificação atual da MESMA empresa (ex.: razão social → registro
// oficial). Só são gravados quando quem chama confirma que as duas são da mesma empresa (o mesmo cadastro tem as duas).
// Um vínculo nunca é refeito para outro destino: destino diferente é conflito e exige conciliação.
const ALIAS = '_vinculos';
const count = (v) => Number.isSafeInteger(v) && v >= 0;
const validScope = (s) => typeof s === 'string' && s.length > 0 && s.length <= 300;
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
    const ctxOk = (c) => c === undefined || (c && typeof c === 'object' && !Array.isArray(c) && Object.entries(c).every(([m, scopes]) => MONTH.test(m) && scopes && typeof scopes === 'object' && !Array.isArray(scopes) && Object.entries(scopes).every(([s, v]) => validScope(s) && count(v))));
    const aliasOk = (a) => a === undefined || (a && typeof a === 'object' && !Array.isArray(a) && Object.entries(a).every(([k, v]) => validScope(k) && validScope(v) && k !== v));
    if (!data || Array.isArray(data) || typeof data !== 'object' || Object.entries(data).some(([k, v]) => (k === CTX ? !ctxOk(v) : k === ALIAS ? !aliasOk(v) : !MONTH.test(k) || !count(v))))
      throw error('brave_ledger_invalid', 'Formato do diário inválido; nenhum consumo foi reiniciado.');
    return data;
  };
  const write = (data) => {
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
  };
  // Grupo de identificações de um contexto: o destino canônico, as já vinculadas a ele e as novas confirmadas agora.
  // O consumo do grupo é a soma das identificações distintas (cada reserva foi gravada em uma só: não há dupla conta).
  const group = (data, scope, aliases = []) => {
    const links = data[ALIAS] ?? {};
    const canon = links[scope] ?? scope;
    for (const a of aliases) if (!validScope(a)) throw error('brave_ledger_invalid', 'Identificação vinculada inválida.');
    for (const a of aliases) if (a !== canon && links[a] && links[a] !== canon)
      throw error('brave_ledger_identity_conflict', 'A identificação anterior já está vinculada a outra empresa: concilie antes de consultar.');
    if (links[canon]) throw error('brave_ledger_identity_conflict', 'Identificação atual vinculada como anterior de outra empresa: concilie antes de consultar.');
    const keys = [...new Set([canon, ...Object.keys(links).filter((k) => links[k] === canon), ...aliases.filter((a) => a !== canon)])];
    return { canon, keys };
  };
  const groupUsed = (data, month, keys) => keys.reduce((n, k) => n + (data[CTX]?.[month]?.[k] ?? 0), 0);
  try { writeFileSync(fd, JSON.stringify({ pid: process.pid, token })); fsyncSync(fd); read(); } catch (e) { close(); throw e; }
  return {
    close,
    // { scope } opcional: devolve também o consumo daquele contexto no mês.
    snapshot({ scope, aliases } = {}) {
      const data = read(), month = now().toISOString().slice(0, 7);
      const out = { month, used: data[month] ?? 0 };
      if (scope !== undefined) out.scopeUsed = groupUsed(data, month, group(data, scope, aliases).keys);
      return out;
    },
    // Reserva uma chamada. Com { scope, scopeLimit }, o contexto também precisa caber; nada é gravado se algum limite
    // recusar. Sem argumentos, só o total mensal (formato e retorno de antes).
    // aliases: identificações anteriores da MESMA empresa, confirmadas por quem chama; ficam vinculadas na mesma gravação.
    reserve({ scope, scopeLimit, aliases = [] } = {}) {
      if (scope !== undefined && (!validScope(scope) || !Number.isInteger(scopeLimit) || scopeLimit < 0)) throw error('brave_ledger_invalid', 'Contexto ou limite de contexto inválido.');
      const data = read(), month = now().toISOString().slice(0, 7), used = data[month] ?? 0;
      const g = scope !== undefined ? group(data, scope, aliases) : null;
      if (used >= limit) throw error('brave_ledger_limit', 'Orçamento mensal esgotado no diário persistente.');
      const scopeUsed = g ? groupUsed(data, month, g.keys) : null;
      if (g && scopeUsed >= scopeLimit) throw error('brave_ledger_scope_limit', 'Limite do contexto esgotado no diário persistente.');
      data[month] = used + 1;
      if (g) {
        data[CTX] = { ...(data[CTX] ?? {}), [month]: { ...(data[CTX]?.[month] ?? {}), [g.canon]: (data[CTX]?.[month]?.[g.canon] ?? 0) + 1 } };
        const links = { ...(data[ALIAS] ?? {}) };
        for (const k of g.keys) if (k !== g.canon) links[k] = g.canon;
        if (Object.keys(links).length) data[ALIAS] = links;
      }
      write(data);
      return g ? { month, used: data[month], scopeUsed: scopeUsed + 1 } : { month, used: data[month] };
    },
  };
}

// Adaptador do diário para o Compass (env.WEB_BUDGET) e guarda da chamada: cada consulta à Brave precisa de uma
// reserva feita antes; chamada sem reserva é recusada. Reserva sem chamada (interrupção) continua contada.
export function ledgerBudget(ledger) {
  let reserved = 0;
  return {
    budget: {
      async reserve({ scope, scopeLimit, aliases }) {
        try {
          const r = ledger.reserve(scope ? { scope, scopeLimit, aliases } : {});
          reserved++;
          return { ok: true, used: r.used, scopeUsed: r.scopeUsed ?? 0 };
        } catch (e) {
          if (e.code === 'brave_ledger_limit') return { ok: false, reason: 'monthly' };
          if (e.code === 'brave_ledger_scope_limit') return { ok: false, reason: 'scope' };
          if (e.code === 'brave_ledger_identity_conflict') return { ok: false, reason: 'identity_conflict' };
          throw e; // diário ausente, corrompido, bloqueado ou sem gravação: nenhuma consulta
        }
      },
      async snapshot({ scope, aliases } = {}) { const r = ledger.snapshot(scope ? { scope, aliases } : {}); return { used: r.used, scopeUsed: r.scopeUsed ?? 0 }; },
    },
    // Chamado logo antes de cada requisição à Brave: consome uma reserva ou recusa.
    takeReservation() {
      if (reserved <= 0) throw Object.assign(new Error('Chamada à Brave sem reserva prévia no diário.'), { code: 'brave_unreserved_call' });
      reserved--;
    },
  };
}
