// Transporte SIMULADO dos leitores de site (demonstração e testes): só hosts fictícios (.invalid, .example), capacidade
// declarada "simulated" (src/site-verification.js). Não valida IP nem conecta à rede: entrega ao fetch simulado do
// processo. É ligado só pelo código da prévia em demonstração e dos testes, nunca por campo de requisição.
export const FICTITIOUS_HOST = /(^|\.)(invalid|example)$/i;
export function simulatedSiteTransport(fetchImpl = (u, init) => globalThis.fetch(u, init), { hosts = FICTITIOUS_HOST } = {}) {
  const siteFetch = async (input, init) => {
    const host = new URL(String(input)).hostname;
    if (!hosts.test(host)) throw Object.assign(new Error("Transporte simulado: só sites fictícios."), { code: "unsafe_site_url" });
    return fetchImpl(input, init);
  };
  siteFetch.capability = "simulated";
  return siteFetch;
}
