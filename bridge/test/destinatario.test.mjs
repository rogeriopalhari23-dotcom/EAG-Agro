// Destinatário efetivo = destinatário aprovado (2026-10-28). Ponte de ponta a ponta com o Worker real (D1 em memória),
// SMTP e IMAP falsos e endereços fictícios. Nos casos recusados, o transporte SMTP não pode ser chamado.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import worker from "../../src/worker.js";
import { setup } from "../../tests/helpers/db.mjs";
import { encryptPii, decryptPii, identifierHash } from "../../src/crypto.js";
import { mailboxProblem as workerProblem, recipientIdentity as workerIdentity } from "../../src/email-address.js";
import { compassClient } from "../src/compass.js";
import { openJournal } from "../src/journal.js";
import { buildRaw } from "../src/mail.js";
import { mailboxProblem, sameMailbox, recipientIdentity } from "../src/address.js";
import { runCycle, sendOne, sendCopyOne, recipientProblem } from "../src/cycle.js";

const KEY = Buffer.alloc(32, 9).toString("base64");
const INTERNAL = "Teste.Interno+ponte@eag-teste.example";
const COPY = "copia.vendas@eag-teste.example";
const OTHER = "outra.pessoa@terceiro.example";
const todaySP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

function fakeSmtp(behavior = () => ({ kind: "accepted", code: 250, text: "250 OK queued" })) {
  const raws = [];
  return { raws, async send(raw, envelope) { raws.push({ raw: raw.toString(), envelope }); return behavior(raws.length); } };
}
function fakeImap() {
  const sent = [];
  return {
    sent,
    async fetchNew(cursor) { return cursor.uidValidity ? { uidValidity: 7, messages: [], highestUid: cursor.lastUid } : { uidValidity: 7, messages: [], highestUid: 0, baseline: true }; },
    async appendSent(raw) { sent.push(raw.toString()); },
    async sentHasMessageId(id) { return sent.some((r) => r.includes(`Message-ID: ${id}`)); },
  };
}

async function ready(ctx, { email = INTERNAL, copy = null } = {}) {
  const { api, env, DB } = ctx;
  Object.assign(env, {
    EAG_POSTAL_ADDRESS: "Rua Exemplo, 100 — Sertãozinho/SP", EAG_POSTAL_ADDRESS_CONFIRMED: "Rua Exemplo, 100 — Sertãozinho/SP",
    PUBLIC_BASE_URL: "https://compass.exemplo", UNSUB_TOKEN_KEY: Buffer.alloc(32, 7).toString("base64"),
    MAILBOX_USER: "vendedor@eag-teste.example", SENDER_NAME: "EAG Agro - Brasil", INTERNAL_TEST_RECIPIENTS: email,
    BRIDGE_HMAC_KEY: KEY, SEND_TRANSPORT: "bridge",
  });
  const put = (key, scope, value) => api(`/api/parameters/${key}`, "PUT", { scope, value, reason: "Parâmetro do teste do destinatário" });
  await put("send_timezone", "national", "America/Sao_Paulo");
  await put("send_window", "national", { start: "00:00", end: "23:59", weekdays: [1, 2, 3, 4, 5, 6, 7] });
  await put("sanctions_max_age_hours", "global", 24);
  await put("email_validation_max_age_days", "email", 30);
  if (copy) assert.equal((await put("email_copy_to", "email", { enabled: true, address: copy, contractRef: "COF — cópia das comunicações com clientes (teste)" })).status, 200);
  DB.raw.exec("UPDATE channels SET state='internal_test' WHERE channel='email'");
  for (const sid of ["source-ofac-sdn", "source-cgu-ceis", "source-cgu-cnep"]) {
    const v = await api(`/api/sanctions/sources/${sid}/versions`, "POST", { contentHash: createHash("sha256").update(sid).digest("hex"), recordCount: 1, downloadedAt: new Date().toISOString() });
    await api(`/api/sanctions/versions/${v.data.id}/entries`, "POST", { entries: [{ primaryName: "Sem Relação Nenhuma" }] });
    await api(`/api/sanctions/versions/${v.data.id}/finish`, "POST", {});
  }
  const camp = await api("/api/campaigns", "POST", {
    productId: "product-06", market: "national", name: "Teste do destinatário", originCity: "Sertãozinho", originUf: "SP",
    icp: { userSectors: ["balas"], sizeTarget: "medium", region: "SP", decisionRole: "Compras", influencerRole: "Qualidade" },
  });
  await api(`/api/campaigns/${camp.data.id}/activate`, "POST", { expectedVersion: 1 });
  const co = await api("/api/companies", "POST", { legalName: "Doces Vale Verde Ltda. (fictícia)", countryCode: "BR", registrationId: "11222333000181", registrationIdType: "CNPJ", sourceLabel: "teste" });
  DB.raw.prepare("INSERT INTO company_units(id,tenant_id,company_id,cnpj,size_code,source_label,consulted_at) VALUES ('u1','eag-internal',?,'11222333000181','05','t','2026-09-23')").run(co.data.id);
  await api(`/api/companies/${co.data.id}/profiles`, "POST", { productId: "product-06", profileClass: "possible_final_consumer", basis: "CNAE" });
  await api(`/api/companies/${co.data.id}/screening`, "POST", {});
  const c = await api(`/api/companies/${co.data.id}/contacts`, "POST", { fullName: "Maria Exemplo", email, prospectRole: "decision_maker", sourceLabel: "site", timezone: "America/Sao_Paulo" });
  assert.equal(c.status, 201, JSON.stringify(c.data));
  const dm = c.data.id;
  DB.raw.prepare("UPDATE contacts SET email_validation='valid',email_validated_at=? WHERE id=?").run(new Date(Date.now() - 86400000).toISOString(), dm);
  const { id } = (await api("/api/fichas", "POST", { companyId: co.data.id, campaignId: camp.data.id, recipients: [dm] })).data;
  const f = (await api(`/api/fichas/${id}`)).data;
  const x = f.toApprove.find((a) => a.channel === "email");
  const approve = () => api(`/api/fichas/${id}/approve`, "POST", { versionNo: 1, contactId: dm, channel: "email", messagesSha256: x.messagesSha256, startDate: todaySP() });
  DB.raw.exec("DELETE FROM reply_reader_state");
  return { fichaId: id, companyId: co.data.id, dm, approve };
}

function bridgeDeps(ctx, over = {}) {
  const compass = compassClient({ baseUrl: "http://localhost", hmacKey: KEY, fetchImpl: (url, init) => worker.fetch(new Request(url, init), ctx.env) });
  const journal = openJournal(join(mkdtempSync(join(tmpdir(), "ponte-dest-")), "journal.sqlite"));
  const events = [];
  return { compass, journal, smtp: fakeSmtp(), imap: fakeImap(), log: (e, d) => events.push({ e, ...d }), events, version: "teste", recipientKey: KEY, ...over };
}
const step1 = (DB) => ({ ...DB.raw.prepare("SELECT id,status,block_reason,email_hash FROM send_outbox WHERE step_no=1").get() });
// Troca do e-mail gravado (simula alteração direta no banco depois da aprovação). together=true altera também os hashes
// do contato e da outbox, como uma alteração coordenada de vários campos.
async function tamper(ctx, dm, email, { together = false } = {}) {
  const { DB, env } = ctx;
  DB.raw.prepare("UPDATE contacts SET email_encrypted=? WHERE id=?").run(await encryptPii(email, env), dm);
  if (together) {
    const h = await identifierHash(env, "eag-internal", "email", email);
    DB.raw.prepare("UPDATE contacts SET email_hash=? WHERE id=?").run(h, dm);
    DB.raw.prepare("UPDATE send_outbox SET email_hash=? WHERE contact_id=?").run(h, dm);
  }
}

test("Destinatário: endereço único válido e aprovado sai uma vez, sem alterar o endereço (maiúsculas, ponto e +)", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  const r0 = await ready(ctx);
  assert.equal((await r0.approve()).status, 200);
  const d = bridgeDeps(ctx);
  const r = await runCycle(d);
  assert.equal(r.sent, true, JSON.stringify(r));
  assert.equal(d.smtp.raws.length, 1);
  const { envelope, raw } = d.smtp.raws[0];
  assert.equal(envelope.to.length, 1);
  assert.equal(envelope.to[0].split("@")[0], "Teste.Interno+ponte", "parte local preservada, sem remover ponto nem sufixo +");
  assert.ok(sameMailbox(envelope.to[0], INTERNAL));
  assert.doesNotMatch(raw.split("\r\n\r\n")[0], /^(Cc|Bcc):/im);
  const stored = ctx.DB.raw.prepare("SELECT email_encrypted FROM contacts WHERE id=?").get(r0.dm).email_encrypted;
  assert.equal(await decryptPii(stored, ctx.env), INTERNAL, "endereço gravado exatamente como informado");
  assert.ok(d.journal.priorRecipients({ outboxId: step1(ctx.DB).id, leaseToken: -1 }).length === 1, "diário guarda a etiqueta, não o endereço");
});

test("Destinatário: endereço diferente do aprovado é bloqueado no Compass, também com hashes alterados juntos; SMTP não é chamado", async (t) => {
  for (const together of [false, true]) {
    const ctx = setup();
    t.after(ctx.close);
    const r0 = await ready(ctx, { email: INTERNAL });
    assert.equal((await r0.approve()).status, 200);
    ctx.env.INTERNAL_TEST_RECIPIENTS = `${INTERNAL},${OTHER}`; // o canal interno aceitaria o outro endereço
    await tamper(ctx, r0.dm, OTHER, { together });
    const d = bridgeDeps(ctx);
    const r = await runCycle(d);
    assert.equal(r.sent, false);
    assert.equal(d.smtp.raws.length, 0, "transporte não chamado");
    const s = step1(ctx.DB);
    assert.equal(s.status, "blocked");
    assert.equal(s.block_reason, "recipient_not_approved");
    // Nenhuma nova aprovação automática nem troca de endereço: o passo continua bloqueado no ciclo seguinte.
    await runCycle(d);
    assert.equal(d.smtp.raws.length, 0);
    assert.equal(step1(ctx.DB).status, "blocked");
  }
});

test("Destinatário: mudança depois da geração da versão impede a aprovação", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  const r0 = await ready(ctx);
  await tamper(ctx, r0.dm, OTHER, { together: true });
  const a = await r0.approve();
  assert.equal(a.status, 409);
  assert.equal(a.data.error.code, "recipient_changed");
  assert.equal(ctx.DB.raw.prepare("SELECT COUNT(*) n FROM send_outbox").get().n, 0);
});

test("Destinatário: cadastro histórico fora do formato fica pendente com o motivo, sem alteração do registro", async (t) => {
  // Formas que a regra anterior (sem espaço, uma @ e um ponto depois dela) aceitava e a atual recusa.
  for (const [old, problem] of [["teste(interno)@eag-teste.example", "quoted_or_comment"], ['"teste>x"@eag-teste.example', "display_name"]]) {
    const ctx = setup();
    t.after(ctx.close);
    const r0 = await ready(ctx);
    assert.equal((await r0.approve()).status, 200);
    await tamper(ctx, r0.dm, old);
    ctx.env.INTERNAL_TEST_RECIPIENTS = old;
    const d = bridgeDeps(ctx);
    await runCycle(d);
    assert.equal(d.smtp.raws.length, 0);
    const s = step1(ctx.DB);
    assert.equal(s.status, "blocked");
    assert.equal(s.block_reason, `email_address_unsupported:${problem}`);
    const stored = ctx.DB.raw.prepare("SELECT email_encrypted FROM contacts WHERE id=?").get(r0.dm).email_encrypted;
    assert.equal(await decryptPii(stored, ctx.env), old, "histórico preservado como estava");
  }
});

test("Destinatário: cadastro histórico fora do formato recusa a aprovação; a conferência de publicação conta sem expor endereço", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  const r0 = await ready(ctx);
  const old = "teste(interno)@eag-teste.example";
  await tamper(ctx, r0.dm, old, { together: true });
  const a = await r0.approve();
  assert.deepEqual([a.status, a.data.error.code, a.data.error.details?.problem], [409, "email_address_unsupported", "quoted_or_comment"]);
  assert.equal(ctx.DB.raw.prepare("SELECT COUNT(*) n FROM send_outbox").get().n, 0);
  const stored = ctx.DB.raw.prepare("SELECT email_encrypted FROM contacts WHERE id=?").get(r0.dm).email_encrypted;
  assert.equal(await decryptPii(stored, ctx.env), old, "registro preservado, sem correção silenciosa");
  // Consulta de conferência (scripts/conferencia-envio-publicacao.sql): só leitura e agregada, num cenário com um passo
  // bloqueado por formato e outro aprovado pendente.
  const ctx2 = setup();
  t.after(ctx2.close);
  const r2 = await ready(ctx2);
  assert.equal((await r2.approve()).status, 200);
  await tamper(ctx2, r2.dm, old);
  ctx2.env.INTERNAL_TEST_RECIPIENTS = old;
  await runCycle(bridgeDeps(ctx2));
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(new URL("../../scripts/conferencia-envio-publicacao.sql", import.meta.url), "utf8");
  assert.doesNotMatch(sql.replace(/--.*$/gm, ""), /(insert|update|delete|drop|alter|create|replace)/i, "só leitura");
  const out = sql.replace(/--.*$/gm, "").split(";").map((q) => q.trim()).filter(Boolean).flatMap((q) => ctx2.DB.raw.prepare(q).all());
  assert.ok(out.some((r) => r.block_reason === "email_address_unsupported:quoted_or_comment" && r.passos >= 1), JSON.stringify(out));
  assert.ok(out.some((r) => /antes/.test(r.conferencia) && r.passos >= 1));
  assert.doesNotMatch(JSON.stringify(out), /@|[0-9a-f]{32}/, "sem endereço nem hash");
});

test("Destinatário: retentativa mantém o destinatário aprovado; troca entre tentativas é barrada antes do SMTP", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  const r0 = await ready(ctx);
  assert.equal((await r0.approve()).status, 200);
  const d = bridgeDeps(ctx, { smtp: fakeSmtp((n) => (n === 1 ? { kind: "temporary", code: 451, text: "451 try later" } : { kind: "accepted", code: 250, text: "250 OK" })) });
  await runCycle(d);
  assert.equal(step1(ctx.DB).status, "temp_failed");
  const due = () => {
    ctx.DB.raw.exec("UPDATE send_outbox SET next_attempt_at=NULL");
    ctx.DB.raw.exec("UPDATE sender_state SET next_send_at=NULL,lease_owner=NULL,lease_until=NULL");
  };
  due();
  const r = await runCycle(d);
  assert.equal(r.sent, true, JSON.stringify(r));
  assert.equal(d.smtp.raws.length, 2);
  assert.ok(d.smtp.raws.every((x) => x.envelope.to.length === 1 && sameMailbox(x.envelope.to[0], INTERNAL)), "mesmo destinatário nas duas tentativas");
  assert.equal(step1(ctx.DB).status, "accepted");

  // Outra execução: falha temporária e troca do endereço antes da nova tentativa.
  const ctx2 = setup();
  t.after(ctx2.close);
  const r2 = await ready(ctx2);
  assert.equal((await r2.approve()).status, 200);
  const d2 = bridgeDeps(ctx2, { smtp: fakeSmtp(() => ({ kind: "temporary", code: 451, text: "451 try later" })) });
  await runCycle(d2);
  assert.equal(d2.smtp.raws.length, 1);
  ctx2.env.INTERNAL_TEST_RECIPIENTS = `${INTERNAL},${OTHER}`;
  await tamper(ctx2, r2.dm, OTHER, { together: true });
  ctx2.DB.raw.exec("UPDATE send_outbox SET next_attempt_at=NULL");
  ctx2.DB.raw.exec("UPDATE sender_state SET next_send_at=NULL,lease_owner=NULL,lease_until=NULL");
  await runCycle(d2);
  assert.equal(d2.smtp.raws.length, 1, "nenhuma tentativa para o endereço novo");
  assert.equal(step1(ctx2.DB).block_reason, "recipient_not_approved");
});

// Compass falso: entrega o passo pedido e registra os resultados (para casos que o Worker já recusaria antes).
function fakeCompass(messages) {
  const results = [];
  let i = 0;
  return {
    results,
    async call(path, body) {
      if (path === "/api/bridge/claim") return { message: messages[i++] ?? null, reason: "nothing_due" };
      if (path === "/api/bridge/copy-claim") return { copy: messages[i++] ?? null, reason: "nothing_due" };
      results.push({ path, ...body });
      return { ok: true };
    },
  };
}
const { messageHash } = await import("../src/mail.js");
const msg = (over = {}) => {
  const base = { outboxId: "ob-1", leaseToken: 1, messageId: "<ob-1@eag-teste.example>", from: { name: "EAG", address: "vendedor@eag-teste.example" }, replyTo: "vendedor@eag-teste.example", to: INTERNAL, subject: "Assunto", text: "Texto aprovado.", html: null, headers: {} };
  const m = { ...base, ...over };
  return { ...m, sha256: messageHash(m.subject, m.text, m.html) };
};
const journal = () => openJournal(join(mkdtempSync(join(tmpdir(), "ponte-dest-u-")), "journal.sqlite"));

test("Destinatário: lista, grupo, cabeçalho injetado, caractere de controle e destinatário extra são recusados antes do SMTP", async () => {
  const cases = {
    lista: { to: `${INTERNAL}, ${OTHER}` },
    ponto_virgula: { to: `${INTERNAL}; ${OTHER}` },
    grupo: { to: `Equipe: ${INTERNAL}, ${OTHER};` },
    nome_exibicao: { to: `Compras <${INTERNAL}>` },
    crlf_bcc: { to: `${INTERNAL}\r\nBcc: ${OTHER}` },
    tab: { to: `${INTERNAL}\t${OTHER}` },
    nul: { to: `teste${String.fromCharCode(0)}interno@eag-teste.example` },
    comentario: { to: `${INTERNAL} (a (b) ${OTHER})` },
    aspas: { to: `"x>@terceiro.example"@eag-teste.example` },
    bcc_no_cabecalho: { headers: { Bcc: OTHER } },
    cc_no_cabecalho: { headers: { Cc: OTHER } },
  };
  for (const [k, over] of Object.entries(cases)) {
    const smtp = fakeSmtp();
    const compass = fakeCompass([msg(over)]);
    const r = await sendOne({ compass, smtp, imap: fakeImap(), journal: journal(), log: () => {}, recipientKey: KEY });
    assert.equal(r.sent, false, k);
    assert.equal(r.reason, "envelope_invalid", k);
    assert.equal(smtp.raws.length, 0, `${k}: transporte não chamado`);
    assert.equal(compass.results[0].outcome, "indeterminate", `${k}: registrado, sem nova tentativa automática`);
  }
});

test("Destinatário: nova reserva do mesmo passo com outro endereço é recusada pelo diário da ponte", async () => {
  const smtp = fakeSmtp(() => ({ kind: "temporary", code: 451, text: "451" }));
  const j = journal();
  const compass = fakeCompass([msg(), msg({ leaseToken: 2, to: OTHER })]);
  await sendOne({ compass, smtp, imap: fakeImap(), journal: j, log: () => {}, recipientKey: KEY });
  assert.equal(smtp.raws.length, 1);
  const r = await sendOne({ compass, smtp, imap: fakeImap(), journal: j, log: () => {}, recipientKey: KEY });
  assert.equal(r.reason, "recipient_changed");
  assert.equal(smtp.raws.length, 1, "transporte não chamado para o endereço novo");
});

test("Destinatário: cópia interna segue a lista local e o formato, sem virar exceção genérica", async (t) => {
  // Ponta a ponta: cópia ao endereço configurado sai depois do passo aceito.
  const ctx = setup();
  t.after(ctx.close);
  const r0 = await ready(ctx, { copy: COPY });
  assert.equal((await r0.approve()).status, 200);
  const d = bridgeDeps(ctx, { copyAllow: [COPY] });
  const r = await runCycle(d);
  assert.equal(r.sent, true);
  assert.equal(r.copied, true, JSON.stringify(r));
  assert.deepEqual(d.smtp.raws.map((x) => x.envelope.to), [[INTERNAL], [COPY]]);
  // Endereço da cópia fora do formato: o parâmetro recusa; um valor antigo gravado direto falha fechado (nada reservado).
  const bad = await ctx.api("/api/parameters/email_copy_to", "PUT", { scope: "email", value: { enabled: true, address: `${COPY}, ${OTHER}`, contractRef: "COF — cópia das comunicações com clientes (teste)" }, reason: "teste" });
  assert.equal(bad.status, 422);
  ctx.DB.raw.prepare("UPDATE parameters SET value_json=? WHERE parameter_key='email_copy_to' AND effective_to IS NULL").run(JSON.stringify({ enabled: true, address: `${COPY},${OTHER}`, contractRef: "COF — cópia (teste)" }));
  const claim = await d.compass.call("/api/bridge/claim", { copyAllow: [`${COPY},${OTHER}`] });
  assert.equal(claim.message, null);
  assert.equal(claim.reason, "copy_address_unsupported");
  // Unidade: cópia com destinatário extra no cabeçalho ou fora da lista local não sai.
  for (const over of [{ to: `${COPY}, ${OTHER}` }, { to: OTHER }]) {
    const smtp = fakeSmtp();
    const compass = fakeCompass([{ outboxId: "ob-9", leaseToken: 1, messageId: "<c@x.example>", from: { name: "EAG", address: "vendedor@eag-teste.example" }, replyTo: "vendedor@eag-teste.example", subject: "[Cópia] x", text: "t", html: null, copyOf: "<ob-9@x.example>", ...over }]);
    const rc = await sendCopyOne({ compass, smtp, imap: fakeImap(), journal: journal(), log: () => {}, copyAllow: [COPY], recipientKey: KEY });
    assert.equal(rc.copied, false);
    assert.equal(smtp.raws.length, 0);
  }
});

test("Destinatário: regra do Worker e da ponte decidem igual; todo endereço aceito sai no envelope exatamente como informado", async () => {
  const accepted = [
    "compras@empresa.example", "Compras@Empresa.Example", "compras+eag@empresa.example", "c.o.m.p.r.a.s@empresa.example",
    "o'neil@empresa.example", "a!#$%&*/=?^_`{|}~-b@empresa.example", "compras@sub.empresa.co.example", "compras@xn--empres-uta.example",
    "compras@empresa-com-hifen.example", "1234@empresa.example",
  ];
  const rejected = [
    "", "compras", "compras@", "@empresa.example", "a@b@empresa.example", "compras@empresa", "compras@-empresa.example", "compras@empresa.example.",
    ".compras@empresa.example", "compras.@empresa.example", "com..pras@empresa.example", '"compras"@empresa.example', "compras(x)@empresa.example",
    "compras@empresá.example", "comprás@empresa.example", "compras@[192.0.2.1]", "Compras <compras@empresa.example>", "compras@empresa.example,b@x.example",
    "compras@empresa.example;b@x.example", "compras @empresa.example", `compras@empresa.example${String.fromCharCode(13, 10)}Bcc: b@x.example`,
    `compras${String.fromCharCode(0)}@empresa.example`, `compras@empresa.example${String.fromCharCode(0x2028)}`, `${"a".repeat(65)}@empresa.example`,
    "grupo:compras@empresa.example;", "compras\\x@empresa.example",
  ];
  for (const a of [...accepted, ...rejected]) assert.equal(mailboxProblem(a), workerProblem(a), `mesma decisão: ${JSON.stringify(a)}`);
  for (const a of rejected) assert.notEqual(mailboxProblem(a), null, `recusado: ${JSON.stringify(a)}`);
  for (const a of accepted) {
    assert.equal(mailboxProblem(a), null, `aceito: ${a}`);
    assert.equal(recipientIdentity(a), workerIdentity(a), `mesma identidade no Worker e na ponte: ${a}`);
    const m = msg({ to: a });
    const { raw, envelope } = await buildRaw(m);
    assert.equal(recipientProblem(a, m.from.address, raw, envelope), null, a);
    assert.equal(envelope.to[0].slice(0, envelope.to[0].lastIndexOf("@")), a.slice(0, a.lastIndexOf("@")), `parte local intacta: ${a}`);
  }
  assert.equal(sameMailbox("a.b@x.example", "ab@x.example"), false, "sem equivalência por remoção de pontos");
  assert.equal(sameMailbox("a+b@x.example", "a@x.example"), false, "sem equivalência por remoção de sufixo");
  assert.equal(sameMailbox("A@x.example", "a@x.example"), false, "parte local com maiúsculas é outra");
  assert.equal(sameMailbox("a@X.Example", "a@x.example"), true, "domínio sem distinção de maiúsculas");
});

// A7 (2026-10-28): identidade do destinatário = parte local exata + domínio sem distinção de maiúsculas, a mesma em
// Worker (vínculo com a versão aprovada), ponte (envelope e cabeçalho) e diário (etiqueta entre reservas).
const caseOf = (addr, f) => { const i = addr.lastIndexOf("@"); return f(addr.slice(0, i), addr.slice(i + 1)); };
const LOCAL_CASE = caseOf(INTERNAL, (l, d) => `${l.toLowerCase()}@${d}`); // teste.interno+ponte@eag-teste.example
const DOMAIN_CASE = caseOf(INTERNAL, (l, d) => `${l}@${d.toUpperCase()}`); // Teste.Interno+ponte@EAG-TESTE.EXAMPLE

test("A7: só a caixa da parte local trocada depois da aprovação é outro destinatário; bloqueado antes do transporte", async (t) => {
  for (const together of [false, true]) {
    const ctx = setup();
    t.after(ctx.close);
    const r0 = await ready(ctx);
    assert.equal((await r0.approve()).status, 200);
    ctx.env.INTERNAL_TEST_RECIPIENTS = `${INTERNAL},${LOCAL_CASE}`;
    await tamper(ctx, r0.dm, LOCAL_CASE, { together });
    const d = bridgeDeps(ctx);
    await runCycle(d);
    assert.equal(d.smtp.raws.length, 0, "transporte não chamado");
    const s = step1(ctx.DB);
    assert.equal(s.status, "blocked");
    assert.equal(s.block_reason, "recipient_not_approved");
    const stored = ctx.DB.raw.prepare("SELECT email_encrypted FROM contacts WHERE id=?").get(r0.dm).email_encrypted;
    assert.equal(await decryptPii(stored, ctx.env), LOCAL_CASE, "nada reescrito");
  }
  // Na aprovação, a mesma regra: versão gerada com outra caixa na parte local pede nova versão.
  const ctx = setup();
  t.after(ctx.close);
  const r0 = await ready(ctx);
  await tamper(ctx, r0.dm, LOCAL_CASE, { together: true });
  const a = await r0.approve();
  assert.equal(a.status, 409);
  assert.equal(a.data.error.code, "recipient_changed");
});

test("A7: só a caixa do domínio trocada é o mesmo destinatário; sai uma vez com a parte local intacta", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  const r0 = await ready(ctx);
  assert.equal((await r0.approve()).status, 200);
  await tamper(ctx, r0.dm, DOMAIN_CASE, { together: true });
  const d = bridgeDeps(ctx);
  const r = await runCycle(d);
  assert.equal(r.sent, true, JSON.stringify(r));
  assert.equal(d.smtp.raws.length, 1);
  assert.equal(d.smtp.raws[0].envelope.to[0], INTERNAL.replace(/@.*/, "@eag-teste.example"), "parte local exata; domínio como o montador grava");
});

test("A7: versão aprovada antes da correção (retrato sem a identidade exata) fica bloqueada com o motivo; transporte não chamado", async (t) => {
  // Simula a versão como o gerador anterior a gravava (sem recipientHash). A trava de imutabilidade é suspensa só aqui.
  const legacy = async (ctx) => {
    const trig = ctx.DB.raw.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='ficha_versions_immutable'").get();
    assert.ok(trig, "trava de imutabilidade da versão existe");
    ctx.DB.raw.exec("DROP TRIGGER ficha_versions_immutable");
    for (const v of ctx.DB.raw.prepare("SELECT id,snapshot_enc FROM ficha_versions").all()) {
      const snap = JSON.parse(await decryptPii(v.snapshot_enc, ctx.env));
      snap.recipients = snap.recipients.map(({ recipientHash, ...r }) => r);
      const json = JSON.stringify(snap);
      ctx.DB.raw.prepare("UPDATE ficha_versions SET snapshot_enc=?,snapshot_sha256=? WHERE id=?").run(await encryptPii(json, ctx.env), createHash("sha256").update(json).digest("hex"), v.id);
    }
    ctx.DB.raw.exec(trig.sql);
  };
  // Já aprovada: o passo fica bloqueado; aprovação, retrato e endereço continuam como estavam.
  const ctx = setup();
  t.after(ctx.close);
  const r0 = await ready(ctx);
  assert.equal((await r0.approve()).status, 200);
  await legacy(ctx);
  const before = ctx.DB.raw.prepare("SELECT snapshot_enc FROM ficha_versions").get().snapshot_enc;
  const d = bridgeDeps(ctx);
  await runCycle(d);
  assert.equal(d.smtp.raws.length, 0, "transporte não chamado");
  const s = step1(ctx.DB);
  assert.equal(s.status, "blocked");
  assert.equal(s.block_reason, "recipient_unverified");
  assert.equal(ctx.DB.raw.prepare("SELECT snapshot_enc FROM ficha_versions").get().snapshot_enc, before, "retrato aprovado intacto");
  assert.equal(ctx.DB.raw.prepare("SELECT status FROM ficha_approvals").get().status, "approved", "aprovação não reescrita");
  await runCycle(d);
  assert.equal(d.smtp.raws.length, 0, "continua bloqueado no ciclo seguinte");
  // Ainda não aprovada: a aprovação pede nova versão.
  const ctx2 = setup();
  t.after(ctx2.close);
  const r2 = await ready(ctx2);
  await legacy(ctx2);
  const a = await r2.approve();
  assert.equal(a.status, 409);
  assert.equal(a.data.error.code, "recipient_unverified");
  assert.equal(ctx2.DB.raw.prepare("SELECT COUNT(*) n FROM send_outbox").get().n, 0);
});

test("A7: diário compara a parte local exata entre reservas; etiqueta anterior à correção não comprova a caixa", async () => {
  const temp = () => fakeSmtp(() => ({ kind: "temporary", code: 451, text: "451" }));
  const run = async (j, compass, smtp) => sendOne({ compass, smtp, imap: fakeImap(), journal: j, log: () => {}, recipientKey: KEY });
  // Só a caixa da parte local muda entre as reservas: recusado.
  {
    const smtp = temp(), j = journal(), compass = fakeCompass([msg(), msg({ leaseToken: 2, to: LOCAL_CASE })]);
    await run(j, compass, smtp);
    const r = await run(j, compass, smtp);
    assert.equal(r.reason, "recipient_changed");
    assert.equal(smtp.raws.length, 1, "transporte não chamado para o endereço novo");
  }
  // Só a caixa do domínio muda: mesmo destinatário, a retentativa segue.
  {
    const smtp = temp(), j = journal(), compass = fakeCompass([msg(), msg({ leaseToken: 2, to: DOMAIN_CASE })]);
    await run(j, compass, smtp);
    await run(j, compass, smtp);
    assert.equal(smtp.raws.length, 2);
  }
  // Reserva gravada por ponte anterior à correção (etiqueta t1, sem distinção de maiúsculas): mesma etiqueta não comprova a
  // parte local; recusa antes do SMTP. Etiqueta t1 diferente comprova outro destinatário.
  const { createHash: h, createHmac } = await import("node:crypto");
  const t1 = (a) => `t1:${h("sha256").update(`eag-recipient-tag|${KEY}`).digest("hex").slice(0, 12)}:${createHmac("sha256", Buffer.from(KEY, "base64")).update(a.toLowerCase()).digest("hex")}`;
  for (const [prior, reason] of [[INTERNAL, "recipient_unverified"], [OTHER, "recipient_changed"]]) {
    const smtp = fakeSmtp(), j = journal();
    j.claimed(msg(), t1(prior));
    j.notSent(msg(), "temporário");
    j.reported(msg());
    const r = await run(j, fakeCompass([msg({ leaseToken: 2 })]), smtp);
    assert.equal(r.reason, reason);
    assert.equal(smtp.raws.length, 0, "transporte não chamado");
  }
});
