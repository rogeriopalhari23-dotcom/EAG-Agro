// QA opcional dos componentes alterados: Chromium + Worker em memória, todas as respostas Brave fictícias.
// Não substitui ui-smoke/ui-rodadas/ui-listas. Sem rede externa, chave real ou cadastro de pessoa.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { setup } from './helpers/db.mjs';
import worker from '../src/worker.js';
import { budgetStatus } from '../src/web-discovery.js';
const { chromium } = createRequire(import.meta.url)(process.env.EAG_PLAYWRIGHT_PATH || 'playwright');
const c = setup();
Object.assign(c.env, {WEB_SEARCH_EXECUTOR:'1', BRAVE_SEARCH_API_KEY:'chave-ficticia-sem-rede'});
const co = (await c.api('/api/companies','POST',{legalName:'Empresa Fictícia GmbH',countryCode:'DE',sourceLabel:'Teste fictício'})).data;
const originalFetch = globalThis.fetch;
globalThis.fetch = async u => {
  if (String(u).startsWith('https://api.search.brave.com/')) return Response.json({web:{results:[{title:'Pessoa Fictícia - Compras - Empresa Fictícia | LinkedIn',url:'https://www.linkedin.com/in/pessoa-ficticia',description:'Dado fictício para teste.'}]}});
  throw new Error('Rede externa recusada no teste');
};
c.env.ASSETS = { async fetch(req) {
  const path = new URL(req.url).pathname;
  const file = {'/':'index.html','/app.js':'app.js','/app.css':'app.css','/favicon.svg':'favicon.svg'}[path];
  if (!file) return new Response(null,{status:404});
  let body = await readFile(new URL(`../public/${file}`,import.meta.url),'utf8');
  // Acesso aos componentes só neste servidor de teste; o arquivo do produto não é alterado.
  if (file === 'app.js') body += '\nwindow.reviewComponents={webResults,publicProfilesBlock};';
  return new Response(body,{headers:{'content-type':file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.svg')?'image/svg+xml':'text/html'}});
}};
const server = createServer(async (req,res) => {
  try {
    const chunks=[]; for await (const chunk of req) chunks.push(chunk);
    const body=Buffer.concat(chunks);
    const r=await worker.fetch(new Request(`http://127.0.0.1:${server.address().port}${req.url}`,{method:req.method,headers:req.headers,body:body.length?body:undefined}),c.env);
    res.writeHead(r.status,Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
  } catch(e) {res.writeHead(500);res.end(e.message);}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try {
  browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'],...(process.env.EAG_CHROMIUM_EXECUTABLE?{executablePath:process.env.EAG_CHROMIUM_EXECUTABLE}:{})});
  const page=await browser.newPage(); const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.getByRole('heading',{name:'Visão geral',exact:true}).waitFor();
  const result={query:{q:'café fictício',lang:'pt'},gap:'teste',total:2,noise:{},counts:{ready:1,review:1,unreachable:0},notice:'Dados fictícios',budget:await budgetStatus(c.env),items:['ready','review'].map(status=>({host:`${status}.invalid`,origin:`https://${status}.invalid/`,fromSearch:{title:'Resultado fictício',description:'Fictício'},verification:{status,ids:[],pages:[],reasons:[]}}))};
  const mount=async data=>page.evaluate(data=>{
    document.getElementById('review-component')?.remove();
    const box=document.createElement('section');box.id='review-component';
    box.append(reviewComponents.webResults(data,{register:async()=>{},allowLink:true}));document.body.append(box);
  },data);
  await mount(result);
  const box=page.locator('#review-component');
  assert.equal(await box.getByRole('button',{name:/Registrar/}).count(),0);
  assert.equal(await box.getByText('Decidir esta pendência',{exact:true}).count(),0);
  await box.getByText(/Cadastro bloqueado/).waitFor();
  for(const width of [390,1440]) {
    await page.setViewportSize({width,height:900});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  }
  result.budget.registration={allowed:true,reason:'Autorização fictícia de teste'};
  await mount(result);
  assert.equal(await box.getByRole('button',{name:/Registrar as 1/}).count(),1);
  assert.equal(await box.getByText('Decidir esta pendência',{exact:true}).count(),1);
  await page.evaluate(id=>{
    const box=document.getElementById('review-component');box.replaceChildren(reviewComponents.publicProfilesBlock(id,async()=>{}));
  },co.id);
  await box.locator('summary').first().click();
  await box.getByRole('button',{name:'Buscar perfis públicos',exact:true}).click();
  await box.getByText(/Cadastro bloqueado/).waitFor();
  assert.equal(await box.getByRole('button',{name:'Registrar pessoa a validar',exact:true}).count(),0);
  assert.equal(c.DB.raw.prepare('SELECT COUNT(*) n FROM person_candidates').get().n,0);
  assert.deepEqual(errors,[]);
  console.log('UI permissões web: bloqueio de lote, revisão e pessoa; controles com autorização fictícia; 390/1440 px; sem erros JavaScript — OK.');
} finally { await browser?.close(); await new Promise(r=>server.close(r)); c.close(); globalThis.fetch=originalFetch; }
