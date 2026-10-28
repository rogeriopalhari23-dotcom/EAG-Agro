// Rede controlada dos testes de leitura de sites: transporte seguro REAL (scripts/lib/public-site-fetch.mjs) com resolvedor e
// conexão falsos, e um "fetch comum" simulado que conecta a qualquer host e segue redirecionamento como o real.
import { EventEmitter } from "node:events";
import { createPublicSiteFetch } from "../../scripts/lib/public-site-fetch.mjs";

const reply = (sites, host, path) => sites[`${host}${path}`] ?? { status: 404, body: "" };
const norm = (r) => (typeof r === "string" ? { status: 200, body: r } : r);

// Transporte seguro real, com resolvedor e conexão controlados. dns: host → [endereços] ou (n-ésima consulta) → [endereços].
export function pinned(sites, dns) {
  const lookups = [], connections = [];
  const lookup = async (host) => {
    lookups.push(host);
    const d = dns[host];
    const a = typeof d === "function" ? d(lookups.filter((h) => h === host).length) : d;
    if (!a) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
    return a.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
  };
  const request = (url, options, cb) => {
    const req = new EventEmitter();
    req.destroy = () => {};
    req.end = () =>
      options.lookup(url.hostname, {}, (err, address) => {
        if (err) return req.emit("error", err);
        connections.push({ host: url.hostname, path: url.pathname, address });
        const r = norm(reply(sites, url.hostname, url.pathname));
        const res = new EventEmitter();
        res.statusCode = r.status;
        res.headers = { "content-type": "text/html", ...(r.headers ?? {}) };
        let stop = false;
        res.destroy = () => { stop = true; };
        cb(res);
        queueMicrotask(() => {
          const body = Buffer.from(r.body ?? "");
          for (let i = 0; i < body.length && !stop; i += 65536) res.emit("data", body.subarray(i, i + 65536));
          if (!stop) res.emit("end");
        });
      });
    return req;
  };
  return { fetch: createPublicSiteFetch({ lookup, request }), lookups, connections };
}
// fetch comum: sem resolvedor próprio, conecta a qualquer host; segue redirecionamento como o fetch real.
export function plain(sites) {
  const calls = [];
  const f = async (input, init = {}) => {
    let u = new URL(String(input));
    for (let n = 0; n < 20; n++) {
      calls.push(`${u.host}${u.pathname}`);
      const r = norm(reply(sites, u.host, u.pathname));
      const res = new Response(r.body ?? "", { status: r.status, headers: { "content-type": "text/html", ...(r.headers ?? {}) } });
      if ([301, 302, 303, 307, 308].includes(r.status) && init.redirect !== "manual") {
        u = new URL(r.headers.location, u);
        continue;
      }
      Object.defineProperty(res, "url", { value: u.href });
      return res;
    }
    throw new TypeError("redirect count exceeded");
  };
  return { fetch: f, calls };
}
export const hosts = (list) => [...new Set(list.map((c) => (typeof c === "string" ? c.split("/")[0] : c.host)))];

// Transporte seguro REAL servindo as respostas de um fetch simulado (ex.: o mundo simulado da suíte): resolve pelo `dns`
// (padrão: todo host público), recusa privado antes de conectar e registra cada conexão. Para o executor de leitura nos
// testes integrados (o Worker nunca usa este transporte).
export function pinnedVia(fetchImpl, dns = () => ["93.184.215.14"]) {
  const lookups = [], connections = [];
  const lookup = async (host) => {
    lookups.push(host);
    const a = typeof dns === "function" ? dns(host) : dns[host];
    if (!a) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
    return a.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
  };
  const request = (url, options, cb) => {
    const req = new EventEmitter();
    req.destroy = () => {};
    req.end = () =>
      options.lookup(url.hostname, {}, async (err, address) => {
        if (err) return req.emit("error", err);
        connections.push({ host: url.hostname, path: url.pathname, address });
        let r;
        try {
          r = (await fetchImpl(url.href, { redirect: "manual" })) ?? new Response("", { status: 404 });
        } catch (e) {
          return req.emit("error", e);
        }
        const res = new EventEmitter();
        res.statusCode = r.status;
        res.headers = Object.fromEntries(r.headers);
        res.destroy = () => {};
        cb(res);
        const body = Buffer.from(await r.arrayBuffer());
        if (body.length) res.emit("data", body);
        res.emit("end");
      });
    return req;
  };
  return { fetch: createPublicSiteFetch({ lookup, request }), lookups, connections };
}
