// Validação sintática compartilhada; no executor real o transporte também verifica e fixa o IP resolvido pelo DNS.
export function publicSiteUrl(value) {
  const invalid = () => { throw Object.assign(new Error('Endereço de site recusado.'), { code: 'unsafe_site_url' }); };
  let u;
  try { u = new URL(value); } catch { return invalid(); }
  const h = u.hostname.toLowerCase().replace(/\.$/, '');
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443') ||
      !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/i.test(h) ||
      /(?:^|\.)(?:localhost|local|internal|lan|home|onion)$/.test(h)) return invalid();
  u.hostname = h;
  u.hash = '';
  return u;
}
