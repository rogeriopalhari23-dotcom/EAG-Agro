// Esta integração só está autorizada na prévia local. A chave não concede direito de armazenamento.
import { fail } from './http.js';

export const isWebExecutor = (env) => env.ENVIRONMENT === 'local' && env.WEB_SEARCH_EXECUTOR === '1';
export function requireWebExecutor(env) {
  if (!isWebExecutor(env)) fail(503, 'web_search_not_configured', 'Busca web indisponível: esta integração só está habilitada no executor local.');
}
export function webRegistrationStatus(env) {
  const reference = String(env.BRAVE_STORAGE_REFERENCE ?? '').trim();
  const allowed = isWebExecutor(env) && env.BRAVE_STORAGE_RIGHTS === 'confirmed' && reference.length > 0;
  return {
    allowed,
    reason: !isWebExecutor(env) ? 'Cadastro web indisponível fora do executor local.' : allowed
      ? 'Armazenamento habilitado pela confirmação registrada para este ambiente.'
      : 'Cadastro bloqueado: falta confirmar o direito de armazenamento, inclusive do domínio, e registrar a referência dessa confirmação.',
  };
}
export function requireWebRegistration(env) {
  requireWebExecutor(env);
  const st = webRegistrationStatus(env);
  if (!st.allowed) fail(423, 'web_search_storage_unconfirmed', st.reason);
}
