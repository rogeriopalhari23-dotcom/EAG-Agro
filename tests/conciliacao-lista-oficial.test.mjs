// Conciliação do CNPJ completo pela lista oficial do registro (MAPA) — testes SIMULADOS: empresas, registros e CNPJs
// fictícios (com dígitos verificadores válidos), Receita simulada; nenhuma rede real.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setup } from "./helpers/db.mjs";
import { parseMapaList, resolveOfficialId, normalizeRegistry } from "../src/rodada/official-ids.js";

const dv = (b) => {
  const calc = (s, w) => { const r = w.reduce((a, x, i) => a + x * Number(s[i]), 0) % 11; return r < 2 ? 0 : 11 - r; };
  const d1 = calc(b, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return `${b}${d1}${calc(`${b}${d1}`, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])}`;
};
const fmt = (c) => `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}`;
const mask = (c) => `**.***.${c.slice(5, 8)}/***-**`;
// CNPJs fictícios: Alfa; Beta matriz e filial (mesma raiz); Gama; Delta; Épsilon (vendida); Zeta (dois CNPJs na lista).
const ID = { alfa: dv("101010101000"), betaM: dv("202020202000"), betaF: dv("202020202000".slice(0, 8) + "0002"), gama: dv("303030303000"), gamaOutro: dv("313131313000"), delta: dv("404040404000"), eps: dv("505050505000"), zeta1: dv("606060606000"), zeta2: dv("616161616000") };

test("lista oficial: leitura do texto do PDF e decisões (única, várias, máscara, titularidade, situação)", () => {
  const line = (reg, name, id, st = "Ativo") => `-          ${reg}  ${name.padEnd(60)}  ${fmt(id)}     ${st}       GO  3     Rio Verde     FAB`;
  const { entries, skipped } = parseMapaList([
    "Lista de estabelecimentos ... atualizada em 21/07/2026",
    line("GO 000101-1", "ALFA RACOES LTDA", ID.alfa),
    line("GO 000102-2", "ZETA NUTRICAO LTDA", ID.zeta1),
    line("GO 000102-2", "ZETA NUTRICAO LTDA", ID.zeta2),
    "-          GO 000109-9  FULANO DE TAL (fictício)                                                Ativo",
    `-          GO 000110-0  CNPJ ERRADO LTDA                                                  ${fmt(ID.alfa.slice(0, 13) + String((Number(ID.alfa[13]) + 1) % 10))}     Ativo`,
  ].join("\n"));
  assert.equal(entries.length, 3);
  assert.deepEqual(skipped, { noCnpj: 1, invalidCnpj: 1 }, "pessoa física sem CNPJ e dígito verificador inválido ficam de fora");
  assert.equal(normalizeRegistry("GO 000101-1"), "GO0001011");
  assert.equal(normalizeRegistry("GO0001011"), "GO0001011", "as duas grafias do registro são a mesma chave");
  const index = { list: { id: "l1", source: "mapa-lista-oficial", listDate: "2026-07-21", url: "https://mapa.invalid/lista.pdf" }, byRegistry: new Map() };
  for (const e of entries) index.byRegistry.set(e.registry, [...(index.byRegistry.get(e.registry) ?? []), e]);
  const cand = (reg, name, m, extra = {}) => ({ country: "BR", name, municipality: "Rio Verde", region: "GO", hints: { sipeagroRegistry: reg, idMask: m, ...extra } });
  const ok = resolveOfficialId(cand("GO0001011", "Alfa Rações Ltda.", mask(ID.alfa)), index);
  assert.equal(ok.ok, true);
  assert.equal(ok.id, ID.alfa);
  assert.match(resolveOfficialId(cand("GO0001022", "Zeta Nutrição Ltda", mask(ID.zeta1)), index).issue, /2 CNPJs .*várias possibilidades/);
  assert.match(resolveOfficialId(cand("GO0001011", "Alfa Rações Ltda", "**.***.999/***-**"), index).issue, /não confere com a máscara/, "máscara contra a lista: conflito");
  assert.match(resolveOfficialId(cand("GO0001011", "Outra Dona Rações Ltda", mask(ID.alfa)), index).issue, /Razão social difere .*titularidade/, "mesmo registro, outra razão social: não aceita");
  assert.match(resolveOfficialId(cand("GO0009999", "Alfa Rações Ltda", mask(ID.alfa)), index).issue, /sem CNPJ na lista oficial/);
  assert.equal(resolveOfficialId(cand("GO0001011", "Alfa Rações Ltda", mask(ID.alfa)), null), null, "sem lista carregada, nada muda");
  assert.equal(resolveOfficialId({ ...cand("GO0001011", "Alfa", mask(ID.alfa)), registrationId: ID.alfa }, index), null, "já identificada: não refaz");
  // Nome igual e máscara compatível sem o registro na lista não identificam (não há busca por nome).
  assert.equal(resolveOfficialId({ country: "BR", name: "Alfa Rações Ltda", hints: { idMask: mask(ID.alfa) } }, index), null);
  // Linha com o registro anterior e o atual antes da razão social: os dois apontam para o mesmo CNPJ, e o nome fica limpo.
  const two = parseMapaList(`-   GO 001458-3  GO 001695-0  SAINCO SAIS LTDA - ME                         ${fmt(ID.alfa)}     Ativo`).entries;
  assert.deepEqual(two.map((e) => [e.registry, e.name]), [["GO0014583", "SAINCO SAIS LTDA - ME"], ["GO0016950", "SAINCO SAIS LTDA - ME"]]);
  // Grafia: abreviação na mesma sequência de palavras e "Ç" que a conversão do PDF troca por "€" — mesma razão social.
  const g = { ...index, byRegistry: new Map([["GO0001011", [{ registry: "GO0001011", id: ID.alfa, name: "Cooperativa Mista Prod. Rurais Alfa", status: "Ativo" }]], ["GO0001033", parseMapaList(line("GO 000103-3", "SOCIAGRO NUTRI€AO ANIMAL LTDA", ID.alfa)).entries]]) };
  assert.equal(resolveOfficialId(cand("GO0001011", "COOPERATIVA MISTA DOS PRODUTORES RURAIS ALFA", mask(ID.alfa)), g).ok, true);
  assert.equal(resolveOfficialId(cand("GO0001033", "SOCIAGRO NUTRICAO ANIMAL LTDA - ME", mask(ID.alfa)), g).ok, true);
  assert.equal(resolveOfficialId(cand("GO0001011", "COOPERATIVA MISTA DOS PRODUTORES URBANOS ALFA", mask(ID.alfa)), g).ok, false, "palavra trocada continua divergente");
  assert.equal(resolveOfficialId(cand("GO0001011", "COOPERATIVA MISTA DOS PRODUTORES RURAIS ALFA BETA", mask(ID.alfa)), g).ok, false, "palavra a mais continua divergente");
  const inactive = { ...index, byRegistry: new Map([["GO0001011", [{ registry: "GO0001011", id: ID.alfa, name: "ALFA RACOES LTDA", status: "Cancelado" }]]]) };
  assert.match(resolveOfficialId(cand("GO0001011", "Alfa Rações Ltda", mask(ID.alfa)), inactive).issue, /situação "Cancelado"/);
});

const CONFIG = JSON.parse(readFileSync(new URL("../docs/implementation/rodadas/exemplos/soja-rio-verde-150km.json", import.meta.url), "utf8"));
const RECEITA = {
  [ID.alfa]: { razao_social: "ALFA RACOES LTDA", estabelecimento: { situacao_cadastral: "Ativa", tipo: "Matriz", cidade: { nome: "Rio Verde" }, estado: { sigla: "GO" } } },
  [ID.betaM]: { razao_social: "BETA RACOES LTDA", estabelecimento: { situacao_cadastral: "Ativa", tipo: "Matriz", cidade: { nome: "Rio Verde" }, estado: { sigla: "GO" } } },
  [ID.betaF]: { razao_social: "BETA RACOES LTDA", estabelecimento: { situacao_cadastral: "Ativa", tipo: "Filial", cidade: { nome: "Jataí" }, estado: { sigla: "GO" } } },
  [ID.eps]: { razao_social: "NOVA DONA ALIMENTOS LTDA", estabelecimento: { situacao_cadastral: "Ativa", tipo: "Filial", cidade: { nome: "Rio Verde" }, estado: { sigla: "GO" } } },
  [ID.delta]: { razao_social: "DELTA NUTRICAO LTDA", estabelecimento: { situacao_cadastral: "Ativa", tipo: "Matriz", cidade: { nome: "Goiânia" }, estado: { sigla: "GO" } } },
};
const HEAD = "UF;MUNICIPIO;NUMERO_REGISTRO_ESTABELECIMENTO;STATUS_DO_REGISTRO;CPF_CNPJ;RAZAO_SOCIAL;AREA_ATUACAO;ATIVIDADE;CLASSIFICACAO";
const row = (mun, reg, id, name) => `GO;${mun};${reg};Ativo;${id ? mask(id) : "**.***.000/***-**"};${name};ALIMENTAÇÃO ANIMAL;FABRICANTE;RAÇÃO`;

test("rodada pelas rotas: CNPJ completo pela lista oficial, consulta à Receita pelo fluxo existente, exceções explicadas e reexecução sem repetir", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u) => {
    calls.push(String(u));
    const m = /publica\.cnpj\.ws\/cnpj\/(\d{14})/.exec(String(u));
    if (!m) throw new Error(`rede inesperada: ${u}`);
    return RECEITA[m[1]] ? Response.json(RECEITA[m[1]]) : new Response("{}", { status: 404 });
  };
  t.after(() => (globalThis.fetch = realFetch));
  const config = { ...CONFIG, id: "lista-oficial", sources: CONFIG.sources.map((x) => (x.id === "br-cnpj-ws" ? { ...x, rateLimitPerMinute: 600 } : x)) };
  const rid = (await ctx.api("/api/rounds", "POST", { name: "Conciliação pela lista oficial (fictícia)", config })).data.id;
  const base = `/api/rounds/${rid}`;
  const sip = [HEAD,
    row("Rio Verde", "GO0001010", ID.alfa, "ALFA RAÇÕES LTDA"), // única e consistente
    row("Rio Verde", "GO0001060", ID.betaM, "BETA RAÇÕES LTDA"), // matriz
    row("Jataí", "GO0001050", ID.betaF, "BETA RAÇÕES LTDA"), // filial da mesma empresa, outra unidade
    row("Rio Verde", "GO0001020", ID.zeta1, "ZETA NUTRIÇÃO LTDA"), // dois CNPJs na lista
    row("Rio Verde", "GO0001030", ID.gama, "GAMA RAÇÕES LTDA"), // lista traz CNPJ de máscara diferente
    row("Rio Verde", "GO0001070", ID.eps, "ÉPSILON ALIMENTOS LTDA"), // Receita traz outra razão social (venda)
    row("Rio Verde", "GO0001080", ID.delta, "DELTA NUTRIÇÃO LTDA"), // Receita em outro município
    row("Rio Verde", "GO0001090", null, "SEM LISTA RAÇÕES LTDA"), // registro fora da lista
  ].join("\n");
  assert.equal((await ctx.api(`${base}/candidates`, "POST", { intake: "import", source: "mapa-sipeagro", text: sip })).data.added, 8);
  // Sem lista carregada: comportamento anterior (todas provisórias, sem consulta).
  await ctx.api(`${base}/preflight-ack`, "POST", { revision: (await ctx.api(base)).data.revision });
  const r0 = (await ctx.api(`${base}/run`, "POST", {})).data;
  assert.deepEqual([r0.lookups.not_applicable, r0.sourceCalls], [8, 0]);
  // Carga da lista oficial (versão com data, endereço e impressão digital), em duas partes, sem duplicar ao reenviar.
  const E = (reg, id, name) => ({ registry: reg, id, name, status: "Ativo" });
  const part1 = [E("GO 000101-0", ID.alfa, "ALFA RACOES LTDA"), E("GO 000106-0", ID.betaM, "BETA RACOES LTDA"), E("GO 000105-0", ID.betaF, "BETA RACOES LTDA"), E("GO 000102-0", ID.zeta1, "ZETA NUTRICAO LTDA")];
  const part2 = [E("GO 000102-0", ID.zeta2, "ZETA NUTRICAO LTDA"), E("GO 000103-0", ID.gamaOutro, "GAMA RACOES LTDA"), E("GO 000107-0", ID.eps, "EPSILON ALIMENTOS LTDA"), E("GO 000108-0", ID.delta, "DELTA NUTRICAO LTDA"), { registry: "GO 000199-0", id: "12345678000100", name: "X" }];
  const l1 = await ctx.api("/api/reference/official-ids", "POST", { listDate: "2026-07-21", sourceUrl: "https://mapa.invalid/lista.pdf", fileSha256: "f".repeat(64), entries: part1 });
  assert.equal(l1.status, 201, JSON.stringify(l1.data));
  const l2 = await ctx.api("/api/reference/official-ids", "POST", { listId: l1.data.listId, entries: part2 });
  assert.deepEqual([l2.data.rejected, l2.data.total], [1, 8], "CNPJ com dígito inválido recusado");
  assert.equal((await ctx.api("/api/reference/official-ids", "POST", { listId: l1.data.listId, entries: part1 })).data.total, 8, "reenvio não duplica");

  await ctx.api(`${base}/preflight-ack`, "POST", { revision: (await ctx.api(base)).data.revision });
  const r1 = (await ctx.api(`${base}/run`, "POST", {})).data;
  const ex = (await ctx.api(`${base}/export`)).data.results;
  const by = (n) => ex.find((x) => x.names.some((y) => y.startsWith(n)));
  // Única e consistente: CNPJ completo, consulta à Receita feita pelo fluxo existente, sem exceção de identidade.
  const alfa = by("ALFA");
  assert.equal(alfa.key, `BR:${ID.alfa}`);
  assert.equal(alfa.lookup.status, "fetched");
  assert.ok(!alfa.reasons.length, JSON.stringify(alfa.reasons));
  assert.deepEqual(alfa.conciliatedFrom, ["BR:nome:alfa racoes ltda|rio verde|GO"]);
  assert.ok(alfa.intake.includes("automation"), "conciliação registrada como automação, não como ação de pessoa");
  // Matriz e filial: duas unidades separadas, cada uma com o próprio CNPJ, ligadas pela raiz.
  const betas = ex.filter((x) => x.names.some((y) => y.startsWith("BETA")));
  assert.deepEqual(betas.map((x) => x.key).sort(), [`BR:${ID.betaF}`, `BR:${ID.betaM}`].sort());
  assert.ok(betas.every((x) => x.siblings.length === 1), "mesma raiz: ligadas, não fundidas");
  // Exceções explicadas.
  const pend = (n) => by(n).pending.join(" | ");
  assert.equal(by("ZETA").provisional, true);
  assert.match(pend("ZETA"), /2 CNPJs .*várias possibilidades/);
  assert.match(pend("GAMA"), /não confere com a máscara/);
  assert.match(pend("SEM LISTA"), /sem CNPJ na lista oficial/);
  const eps = by("ÉPSILON");
  assert.equal(eps.status, "exception");
  assert.match(eps.pending.join(" "), /Razão social do cadastro \(NOVA DONA ALIMENTOS LTDA\) difere .*titularidade/);
  assert.match(pend("DELTA"), /Município do cadastro \(Goiânia\) difere/);
  assert.equal(by("DELTA").status, "exception");
  assert.deepEqual([r1.lookups.fetched, r1.sourceCalls], [5, 5], "consulta à Receita só para as 5 com CNPJ conciliado");
  // Reexecução: nada duplicado, nenhuma consulta repetida (cadastro válido reaproveitado), nada muda.
  const n = calls.length, total = ex.length;
  await ctx.api(`${base}/preflight-ack`, "POST", { revision: (await ctx.api(base)).data.revision });
  const r2 = (await ctx.api(`${base}/run`, "POST", {})).data;
  assert.equal(calls.length, n, "nenhuma consulta nova à Receita");
  assert.deepEqual([r2.total, r2.counters.created, r2.counters.updated, r2.lookups.cached], [total, 0, 0, 5]);
  assert.equal(ctx.DB.raw.prepare("SELECT COUNT(*) n FROM round_establishments WHERE round_id=?").get(rid).n, total, "sem linhas provisórias antigas sobrando");
});

test("lista já carregada antes da primeira execução: origem da conciliação registrada desde a 1ª e 2ª execução sem mudança", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json(RECEITA[ID.alfa]);
  t.after(() => (globalThis.fetch = realFetch));
  await ctx.api("/api/reference/official-ids", "POST", { listDate: "2026-07-21", entries: [{ registry: "GO 000101-0", id: ID.alfa, name: "ALFA RACOES LTDA", status: "Ativo" }] });
  const rid = (await ctx.api("/api/rounds", "POST", { name: "Lista antes (fictícia)", config: CONFIG })).data.id, base = `/api/rounds/${rid}`;
  await ctx.api(`${base}/candidates`, "POST", { intake: "import", source: "mapa-sipeagro", text: [HEAD, row("Rio Verde", "GO0001010", ID.alfa, "ALFA RAÇÕES LTDA")].join("\n") });
  const run = async () => { await ctx.api(`${base}/preflight-ack`, "POST", { revision: (await ctx.api(base)).data.revision }); return (await ctx.api(`${base}/run`, "POST", {})).data; };
  assert.deepEqual((await run()).counters, { created: 1, updated: 0, unchanged: 0 });
  assert.deepEqual((await ctx.api(`${base}/export`)).data.results[0].conciliatedFrom, ["BR:nome:alfa racoes ltda|rio verde|GO"]);
  assert.deepEqual((await run()).counters, { created: 0, updated: 0, unchanged: 1 });
});
