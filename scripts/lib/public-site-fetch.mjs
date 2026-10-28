// Transporte Node exclusivo da conferência local de sites. Não entra no bundle do Worker.
// Resolve uma vez, rejeita todos os endereços não públicos e fixa a conexão nesse resultado.
import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { publicSiteUrl } from '../../src/public-site-url.js';

const denied = new BlockList();
for (const [ip, bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]]) denied.addSubnet(ip, bits, 'ipv4');
const global6 = new BlockList(); global6.addSubnet('2000::', 3, 'ipv6');
for (const [ip, bits] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]]) denied.addSubnet(ip, bits, 'ipv6');
export function isPublicAddress(address) {
  const family = isIP(address);
  return family === 4 ? !denied.check(address, 'ipv4') : family === 6 && global6.check(address, 'ipv6') && !denied.check(address, 'ipv6');
}
const unsafe = () => Object.assign(new Error('Destino de rede não público.'), { code: 'unsafe_site_url' });
export function createPublicSiteFetch({ lookup = dnsLookup, request = httpsRequest } = {}) {
  const siteFetch = async (value, init = {}) => {
    const url = publicSiteUrl(value);
    if (init.method && init.method !== 'GET') throw unsafe();
    const signal = init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000);
    signal.throwIfAborted();
    const addresses = await lookup(url.hostname, { all: true, verbatim: true });
    signal.throwIfAborted();
    if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address))) throw unsafe();
    return new Promise((resolve, reject) => {
      const req = request(url, {
        method: 'GET', signal, agent: false, rejectUnauthorized: true,
        headers: { Accept: 'text/html', 'Accept-Encoding': 'identity', 'User-Agent': 'EAG-Compass/0.3' },
        // HTTPS continua validando certificado/SNI do hostname; não há segunda resolução de DNS.
        lookup(_host, options, callback) {
          const choice = options?.family ? addresses.filter((a) => a.family === options.family) : addresses;
          if (!choice.length) return callback(unsafe());
          if (options?.all) return callback(null, choice);
          callback(null, choice[0].address, choice[0].family);
        },
      }, (res) => {
        let size = 0;
        const chunks = [];
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size > 600000) {
            const e = Object.assign(new Error('Página excede o limite'), { code: 'site_too_large' });
            res.destroy(e); req.destroy(e); reject(e);
          } else chunks.push(chunk);
        });
        res.on('error', reject);
        res.on('end', () => {
          try {
            const status = res.statusCode;
            const headers = new Headers();
            for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
            resolve(new Response([204,205,304].includes(status) ? null : Buffer.concat(chunks), { status, headers }));
          } catch (e) { reject(e); }
        });
      });
      req.on('error', reject);
      req.end();
    });
  };
  // Capacidade declarada (src/site-verification.js): IP resolvido validado e fixado na conexão.
  siteFetch.capability = 'validated_ip';
  return siteFetch;
}
