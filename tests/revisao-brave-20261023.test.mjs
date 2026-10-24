// Regressões da revisão independente. Sites e empresas fictícios; nenhuma chamada externa.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers/db.mjs';
import { entityCountry, readSite } from '../src/site-verification.js';
import { budgetStatus, foreignWebRegister, roundWebRegister } from '../src/web-discovery.js';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { openBraveLedger } from '../scripts/lib/brave-ledger.mjs';
import { createPublicSiteFetch, isPublicAddress } from '../scripts/lib/public-site-fetch.mjs';

const actor = { tenant_id: 'eag-internal', id: 'system-admin', role: 'admin' };
const req = () => new Request('https://compass.invalid/', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } });
const owner = { name: 'Alpen Kaffee GmbH', url: 'https://alpen.invalid/' };
const country = (text, ids = []) => entityCountry({ pages: [{ url: owner.url, text }], iso2: 'DE', host: 'alpen.invalid', legalName: owner, ids });

test('revisão: cadastro web exige executor local antes de consultar sites ou gravar', async (t) => {
  const c = setup(); t.after(c.close);
  let calls = 0;
  for (const register of [foreignWebRegister, roundWebRegister]) {
    await assert.rejects(register(req(), c.env, actor, 'r', 'missing', { siteFetch: async () => { calls++; return new Response(''); } }), e => e.code === 'web_search_not_configured');
  }
  assert.equal(calls, 0);
});

test('revisão: armazenamento sem confirmação bloqueia todas as rotas de cadastro web', async (t) => {
  const c = setup(); t.after(c.close);
  Object.assign(c.env, { WEB_SEARCH_EXECUTOR: '1', BRAVE_SEARCH_API_KEY: 'ficticia' });
  for (const register of [foreignWebRegister, roundWebRegister]) {
    await assert.rejects(register(req(), c.env, actor, 'r', 'missing'), e => e.code === 'web_search_storage_unconfirmed');
  }
  const st = await budgetStatus(c.env);
  assert.equal(st.registration.allowed, false);
  assert.equal(st.storage, 'bloqueado');
});

test('revisão: marca de executor em produção não habilita chave nem cadastro', async (t) => {
  const c = setup(); t.after(c.close);
  Object.assign(c.env, { ENVIRONMENT: 'production', WEB_SEARCH_EXECUTOR: '1', BRAVE_SEARCH_API_KEY: 'ficticia', BRAVE_STORAGE_RIGHTS: 'confirmed', BRAVE_STORAGE_REFERENCE: 'autorização fictícia' });
  assert.equal((await budgetStatus(c.env)).configured, false);
  await assert.rejects(foreignWebRegister(req(), c.env, actor, 'r', 'missing'), e => e.code === 'web_search_not_configured');
});

test('revisão: conferência de site não solicita endereços privados, IPs ou protocolos arbitrários', async () => {
  for (const url of ['https://127.0.0.1/', 'https://[::1]/', 'https://10.0.0.1/', 'https://localhost/', 'https://router.local/', 'ftp://empresa.invalid/', 'https://usuario:senha@empresa.invalid/']) {
    let calls = 0;
    const pages = await readSite(url, async () => { calls++; return new Response('conteúdo privado'); });
    assert.equal(calls, 0, url);
    assert.equal(pages[0].text, '', url);
  }
});

test('revisão: redirecionamento não troca a entidade nem segue para rede privada', async () => {
  const calls = [];
  const pages = await readSite('https://empresa.invalid/', async (u, options) => {
    calls.push(String(u));
    if (options.redirect !== 'manual') {
      const r = new Response('Conteúdo de outro servidor');
      Object.defineProperty(r, 'url', { value: 'https://127.0.0.1/' });
      return r;
    }
    return new Response(null, { status: 302, headers: { location: 'https://127.0.0.1/' } });
  });
  assert.deepEqual(calls, ['https://empresa.invalid/']);
  assert.equal(pages[0].text, '');
  assert.equal(pages[0].error, 'unsafe_site_url');
});

test('revisão: IVA estrangeiro não vence endereço da entidade nem confirma país sozinho', () => {
  const vat = [{ type: 'VAT', id: 'DE123456789', url: owner.url }];
  assert.equal(country('Alpen Kaffee GmbH · Hauptstraße 1, 1010 Wien, Österreich. VAT DE123456789.', vat).status, 'conflict');
  assert.notEqual(country('Alpen Kaffee GmbH · Großhandel mit Rohkaffee. VAT DE123456789.', vat).status, 'confirmed');
});

test('revisão: múltiplos registros de países diferentes não dependem da ordem do HTML', () => {
  const ids = [{ type: 'HRB', id: 'Hamburg 12345', court: 'Hamburg' }, { type: 'CNPJ', id: '19131243000197' }];
  for (const order of [ids, [...ids].reverse()]) {
    assert.equal(country('Alpen Kaffee GmbH · Hafenstraße 1, 20457 Hamburg, Deutschland.', order).status, 'conflict');
  }
});

test('revisão: número e país numa frase comercial não constituem endereço', () => {
  assert.notEqual(country('Alpen Kaffee GmbH liefert 20000 Tonnen nach Deutschland.').status, 'confirmed');
});

test('revisão: DNS privado ou misto é recusado antes da conexão HTTPS', async () => {
  for (const ip of ['127.0.0.1','10.0.0.1','172.16.4.3','192.168.1.1','169.254.169.254','100.64.0.1','::1','::ffff:127.0.0.1','fe80::1','fc00::1','2001:db8::1','2002:7f00:1::']) assert.equal(isPublicAddress(ip), false, ip);
  assert.equal(isPublicAddress('1.1.1.1'), true);
  assert.equal(isPublicAddress('2606:4700:4700::1111'), true);
  for (const addresses of [[{address:'127.0.0.1',family:4}], [{address:'1.1.1.1',family:4},{address:'10.0.0.1',family:4}]]) {
    let calls = 0;
    const f = createPublicSiteFetch({ lookup: async () => addresses, request: () => { calls++; } });
    await assert.rejects(f('https://empresa.invalid/'), e => e.code === 'unsafe_site_url');
    assert.equal(calls, 0);
  }
});

test('revisão: conexão fixa o DNS validado, preserva TLS e não segue redirecionamento', async () => {
  let lookups = 0, connections = 0;
  const f = createPublicSiteFetch({
    lookup: async () => { lookups++; return [{address:'1.1.1.1',family:4}]; },
    request: (url, options, cb) => {
      connections++; assert.equal(url.hostname, 'empresa.invalid'); assert.equal(options.rejectUnauthorized, true);
      options.lookup(url.hostname, {all:true}, (err, result) => { assert.ifError(err); assert.deepEqual(result, [{address:'1.1.1.1',family:4}]); });
      const req = new EventEmitter(); req.end = () => {
        const res = new PassThrough(); res.statusCode = 302; res.headers = {location:'https://127.0.0.1/'};
        cb(res); res.end();
      }; return req;
    },
  });
  const pages = await readSite('https://empresa.invalid/', f);
  assert.equal(pages[0].error, 'unsafe_site_url'); assert.equal(connections, 1); assert.equal(lookups, 1);
});

test('revisão: página excessiva e redirecionamento para outra empresa não viram evidência', async () => {
  const huge = await readSite('https://empresa.invalid/', async () => new Response('x'.repeat(600001)));
  assert.equal(huge[0].error, 'site_too_large'); assert.equal(huge[0].text, '');
  const other = await readSite('https://empresa.invalid/', async () => new Response(null, {status:302,headers:{location:'https://outra.invalid/'}}));
  assert.equal(other[0].error, 'unsafe_site_url');
  let calls = 0;
  const safe = await readSite('https://empresa.invalid/', async (u) => ++calls === 1 ? new Response(null,{status:301,headers:{location:'https://www.empresa.invalid/legal'}}) : new Response('Página da mesma empresa'));
  assert.equal(safe[0].text, 'Página da mesma empresa'); assert.equal(calls, 2);
});

function ledgerFixture(t, data) {
  const dir = mkdtempSync(join(tmpdir(), 'compass-review-'));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  const file = join(dir, 'uso.json'); writeFileSync(file, JSON.stringify(data)); return file;
}
test('revisão: diário reserva antes da chamada, não perde saldo ao reiniciar e exclui outro executor', (t) => {
  const file = ledgerFixture(t, {'2026-10':898});
  const options = {now:() => new Date('2026-10-23T00:00:00Z')};
  let ledger = openBraveLedger(file, options); t.after(() => ledger.close());
  assert.throws(() => openBraveLedger(file, options), e => e.code === 'brave_ledger_locked');
  assert.equal(ledger.reserve().used, 899);
  assert.equal(JSON.parse(readFileSync(file, 'utf8'))['2026-10'], 899);
  ledger.close(); ledger = openBraveLedger(file, options);
  assert.equal(ledger.snapshot().used, 899); assert.equal(ledger.reserve().used, 900);
  assert.throws(() => ledger.reserve(), e => e.code === 'brave_ledger_limit');
  assert.equal(ledger.snapshot().used, 900);
});
test('revisão: diário corrompido ou removido não reinicia o orçamento em zero', (t) => {
  const file = ledgerFixture(t, {'2026-10':30});
  const ledger = openBraveLedger(file); t.after(ledger.close);
  writeFileSync(file, 'incompleto');
  assert.throws(() => ledger.reserve(), e => e.code === 'brave_ledger_invalid');
  ledger.close();
  assert.throws(() => openBraveLedger(file), e => e.code === 'brave_ledger_invalid');
  rmSync(file);
  assert.throws(() => openBraveLedger(file));
});
test('revisão: mês é calculado em cada reserva; teto menor e zero são respeitados', (t) => {
  const file = ledgerFixture(t, {'2026-10':899});
  let date = new Date('2026-10-31T23:59:59Z');
  const ledger = openBraveLedger(file, {now:()=>date}); t.after(ledger.close);
  assert.equal(ledger.reserve().used, 900);
  date = new Date('2026-11-01T00:00:00Z');
  assert.deepEqual(ledger.reserve(), {month:'2026-11',used:1});
  ledger.close();
  const smaller = openBraveLedger(file, {now:()=>date,limit:1});
  assert.throws(() => smaller.reserve(), e => e.code === 'brave_ledger_limit'); smaller.close();
  const zero = openBraveLedger(file, {now:()=>date,limit:0});
  assert.throws(() => zero.reserve(), e => e.code === 'brave_ledger_limit'); zero.close();
});
