// Estados da ponte (2026-10-28, achados A2, A5 e A6 da revisão de 4fed1a5): recusa comprovadamente anterior ao SMTP,
// troca da chave da etiqueta do destinatário e passo já aceito. Worker real (D1 em memória), SMTP e IMAP falsos,
// endereços fictícios. Nenhum envio real.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import worker from "../../src/worker.js";
import { setup } from "../../tests/helpers/db.mjs";
import { compassClient } from "../src/compass.js";
import { openJournal } from "../src/journal.js";
import { messageHash } from "../src/mail.js";
import { runCycle, sendOne, recover } from "../src/cycle.js";

const KEY = Buffer.alloc(32, 9).toString("base64"), KEY2 = Buffer.alloc(32, 4).toString("base64");
const INTERNAL = "teste.interno@eag-teste.example", OTHER = "outra.pessoa@terceiro.example";
const todaySP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const fakeSmtp = (behavior = () => ({ kind: "accepted", code: 250, text: "250 OK" })) => {
  const raws = [];
  return { raws, async send(raw, envelope) { raws.push({ raw: raw.toString(), envelope }); return behavior(raws.length); } };
};
const fakeImap = () => ({
  sent: [],
  async fetchNew(c) { return c.uidValidity ? { uidValidity: 7, messages: [], highestUid: c.lastUid } : { uidValidity: 7, messages: [], highestUid: 0, baseline: true }; },
  async appendSent(raw) { this.sent.push(raw.toString()); },
  async sentHasMessageId() { return false; },
});
const journal = () => openJournal(join(mkdtempSync(join(tmpdir(), "ponte-estados-")), "journal.sqlite"));

async function ready(ctx) {
  const { api, env, DB } = ctx;
  Object.assign(env, {
    EAG_POSTAL_ADDRESS: "Rua Exemplo, 100", EAG_POSTAL_ADDRESS_CONFIRMED: "Rua Exemplo, 100", PUBLIC_BASE_URL: "https://compass.exemplo",
    UNSUB_TOKEN_KEY: Buffer.alloc(32, 7).toString("base64"), MAILBOX_USER: "vendedor@eag-teste.example", SENDER_NAME: "EAG",
    INTERNAL_TEST_RECIPIENTS: INTERNAL, BRIDGE_HMAC_KEY: KEY, SEND_TRANSPORT: "bridge",
  });
  const put = (key, scope, value) => api(`/api/parameters/${key}`, "PUT", { scope, value, reason: "Parâmetro do teste dos estados da ponte" });
  await put("send_timezone", "national", "America/Sao_Paulo");
  await put("send_window", "national", { start: "00:00", end: "23:59", weekdays: [1, 2, 3, 4, 5, 6, 7] });
  await put("sanctions_max_age_hours", "global", 24);
  await put("email_validation_max_age_days", "email", 30);
  DB.raw.exec("UPDATE channels SET state='internal_test' WHERE channel='email'");
  for (const sid of ["source-ofac-sdn", "source-cgu-ceis", "source-cgu-cnep"]) {
    const v = await api(`/api/sanctions/sources/${sid}/versions`, "POST", { contentHash: createHash("sha256").update(sid).digest("hex"), recordCount: 1, downloadedAt: new Date().toISOString() });
    await api(`/api/sanctions/versions/${v.data.id}/entries`, "POST", { entries: [{ primaryName: "Sem Relação Nenhuma" }] });
    await api(`/api/sanctions/versions/${v.data.id}/finish`, "POST", {});
  }
  const camp = await api("/api/campaigns", "POST", { productId: "product-06", market: "national", name: "Estados da ponte", originCity: "Sertãozinho", originUf: "SP", icp: { userSectors: ["balas"], sizeTarget: "medium", region: "SP", decisionRole: "Compras", influencerRole: "Qualidade" } });
  await api(`/api/campaigns/${camp.data.id}/activate`, "POST", { expectedVersion: 1 });
  const co = await api("/api/companies", "POST", { legalName: "Doces Vale Verde Ltda. (fictícia)", countryCode: "BR", registrationId: "11222333000181", registrationIdType: "CNPJ", sourceLabel: "teste" });
  DB.raw.prepare("INSERT INTO company_units(id,tenant_id,company_id,cnpj,size_code,source_label,consulted_at) VALUES ('u1','eag-internal',?,'11222333000181','05','t','2026-09-23')").run(co.data.id);
  await api(`/api/companies/${co.data.id}/profiles`, "POST", { productId: "product-06", profileClass: "possible_final_consumer", basis: "CNAE" });
  await api(`/api/companies/${co.data.id}/screening`, "POST", {});
  const dm = (await api(`/api/companies/${co.data.id}/contacts`, "POST", { fullName: "Maria Exemplo", email: INTERNAL, prospectRole: "decision_maker", sourceLabel: "site", timezone: "America/Sao_Paulo" })).data.id;
  DB.raw.prepare("UPDATE contacts SET email_validation='valid',email_validated_at=? WHERE id=?").run(new Date(Date.now() - 86400000).toISOString(), dm);
  const { id } = (await api("/api/fichas", "POST", { companyId: co.data.id, campaignId: camp.data.id, recipients: [dm] })).data;
  const x = (await api(`/api/fichas/${id}`)).data.toApprove.find((a) => a.channel === "email");
  assert.equal((await api(`/api/fichas/${id}/approve`, "POST", { versionNo: 1, contactId: dm, channel: "email", messagesSha256: x.messagesSha256, startDate: todaySP() })).status, 200);
  DB.raw.exec("DELETE FROM reply_reader_state");
}
// Compass real, com um intermediário que pode alterar o que o claim entrega (como faria um Worker antigo) e falhar uma vez.
function deps(ctx, { mutateTo = null, failResultOnce = false, ...over } = {}) {
  const real = compassClient({ baseUrl: "http://localhost", hmacKey: KEY, fetchImpl: (url, init) => worker.fetch(new Request(url, init), ctx.env) });
  let failed = false;
  const compass = {
    async call(path, body) {
      if (path === "/api/bridge/result" && failResultOnce && !failed) { failed = true; throw Object.assign(new Error("rede"), { status: 0 }); }
      const r = await real.call(path, body);
      if (path === "/api/bridge/claim" && r.message && mutateTo) r.message.to = mutateTo;
      return r;
    },
  };
  return { compass, journal: journal(), smtp: fakeSmtp(), imap: fakeImap(), log: () => {}, version: "teste", recipientKey: KEY, ...over };
}
const step1 = (DB) => DB.raw.prepare("SELECT id,status,block_reason,lease_token FROM send_outbox WHERE step_no=1").get();
const sender = (DB) => DB.raw.prepare("SELECT sent_today,next_send_at FROM sender_state").get() ?? {};

test("A2: recusa anterior ao SMTP vira passo bloqueado com o motivo, sem consumir o teto nem o intervalo, sem repetir", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  await ready(ctx);
  const d = deps(ctx, { mutateTo: `${INTERNAL}\r\nBcc: ${OTHER}` });
  const r = await runCycle(d);
  assert.equal(r.sent, false);
  assert.equal(d.smtp.raws.length, 0, "transporte não chamado");
  const s = step1(ctx.DB);
  assert.deepEqual([s.status, s.block_reason], ["blocked", "bridge_refused:envelope_invalid"]);
  assert.equal(sender(ctx.DB).sent_today ?? 0, 0, "teto do dia intacto");
  assert.equal(sender(ctx.DB).next_send_at ?? null, null, "intervalo intacto");
  const audit = JSON.parse(ctx.DB.raw.prepare("SELECT new_value_json FROM audit_log WHERE action='bridge.result'").get().new_value_json);
  assert.equal(audit.refusedBeforeSmtp, "envelope_invalid");
  // Não há "indeterminado" a resolver (nenhuma dúvida sobre o envio) e nada volta à fila sozinho.
  assert.equal((await ctx.api(`/api/sending/outbox/${s.id}/resolve`, "POST", { outcome: "not_sent", reason: "conferido: não saiu" })).data.error.code, "not_indeterminate");
  await runCycle(d);
  assert.equal(d.smtp.raws.length, 0);
  assert.equal(step1(ctx.DB).status, "blocked");
  assert.equal(sender(ctx.DB).sent_today ?? 0, 0, "sem consumo repetido");
});

test("A2: informe da recusa repetido depois de falha de rede é idempotente; lease vencido com recusa comprovada fica bloqueado", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  await ready(ctx);
  // Falha ao informar: o diário guarda "não enviado"; a recuperação informa a recusa.
  const d = deps(ctx, { mutateTo: `${INTERNAL}\r\nBcc: ${OTHER}`, failResultOnce: true });
  await assert.rejects(runCycle(d));
  // O lease vence antes da recuperação (computador desligado): o Compass marca indeterminado por lease vencido.
  ctx.DB.raw.exec("UPDATE send_outbox SET lease_until='2000-01-01T00:00:00.000Z' WHERE step_no=1");
  await d.compass.call("/api/bridge/claim", {});
  assert.deepEqual([step1(ctx.DB).status, step1(ctx.DB).block_reason], ["indeterminate", "lease_expired"]);
  await recover(d);
  assert.deepEqual([step1(ctx.DB).status, step1(ctx.DB).block_reason], ["cancelled", "bridge_refused:pre_smtp"], "comprovado que não saiu: cancelado pela ponte, com resolução registrada");
  assert.equal(ctx.DB.raw.prepare("SELECT resolved_by FROM send_outbox WHERE step_no=1").get().resolved_by, "bridge");
  // Mesmo informe outra vez: 200 idempotente, nada muda.
  const s = step1(ctx.DB);
  const again = await d.compass.call("/api/bridge/result", { outboxId: s.id, leaseToken: s.lease_token, outcome: "indeterminate", refusedBeforeSmtp: true, refusal: "pre_smtp", evidence: "repetido" });
  assert.equal(again.idempotent, true);
  assert.equal(step1(ctx.DB).status, "cancelled");
  assert.equal(d.smtp.raws.length, 0);
});

// ---------- unidade da ponte (Compass falso) ----------
function fakeCompass(messages) {
  const results = [];
  let i = 0;
  return { results, async call(path, body) { if (path === "/api/bridge/claim") return { message: messages[i++] ?? null, reason: "nothing_due" }; results.push({ path, ...body }); return { ok: true }; } };
}
const msg = (over = {}) => {
  const m = { outboxId: "ob-1", leaseToken: 1, messageId: "<ob-1@eag-teste.example>", from: { name: "EAG", address: "vendedor@eag-teste.example" }, replyTo: "vendedor@eag-teste.example", to: INTERNAL, subject: "Assunto", text: "Texto aprovado.", html: null, headers: {}, ...over };
  return { ...m, sha256: messageHash(m.subject, m.text, m.html) };
};

test("A6: passo já aceito em lease anterior e reservado de novo (outro endereço ou hash) é informado como aceito, nunca 'não enviado'", async () => {
  for (const over of [{ to: OTHER }, { text: "Texto alterado." }]) {
    const j = journal();
    const smtp = fakeSmtp();
    const compass = fakeCompass([msg(), msg({ leaseToken: 2, ...over, sha256: msg().sha256 })]);
    await sendOne({ compass, smtp, imap: fakeImap(), journal: j, log: () => {}, recipientKey: KEY });
    const r = await sendOne({ compass, smtp, imap: fakeImap(), journal: j, log: () => {}, recipientKey: KEY });
    assert.equal(r.reason, "already_accepted", JSON.stringify(over));
    assert.equal(smtp.raws.length, 1, "não reenviado");
    assert.equal(compass.results[1].outcome, "accepted");
    assert.ok(!/não enviado/.test(compass.results[1].evidence ?? ""));
  }
});

test("A6: recuperação de um 'não enviado' de passo que o diário tem como aceito informa o aceite", async () => {
  const j = journal();
  await sendOne({ compass: fakeCompass([msg()]), smtp: fakeSmtp(), imap: fakeImap(), journal: j, log: () => {}, recipientKey: KEY });
  // Lease 2 registrado como "não enviado" (passo já aceito) e queda antes de informar.
  j.claimed(msg({ leaseToken: 2 }), null);
  j.notSent(msg({ leaseToken: 2 }), "passo já aceito pelo SMTP em lease anterior");
  const compass = fakeCompass([]);
  await recover({ compass, imap: fakeImap(), journal: j, log: () => {} });
  assert.deepEqual(compass.results.map((x) => [x.leaseToken, x.outcome, x.refusedBeforeSmtp ?? false]), [[2, "accepted", false]]);
});

test("A5: troca da chave da ponte entre tentativas não é troca de destinatário; troca real de endereço com a mesma chave é barrada", async () => {
  const j = journal();
  const smtp = fakeSmtp((n) => (n === 1 ? { kind: "temporary", code: 451, text: "451" } : { kind: "accepted", code: 250, text: "250 OK" }));
  const compass = fakeCompass([msg(), msg({ leaseToken: 2 }), msg({ outboxId: "ob-2", messageId: "<ob-2@eag-teste.example>" }), msg({ outboxId: "ob-2", messageId: "<ob-2@eag-teste.example>", leaseToken: 2, to: OTHER })]);
  await sendOne({ compass, smtp, imap: fakeImap(), journal: j, log: () => {}, recipientKey: KEY });
  const r = await sendOne({ compass, smtp, imap: fakeImap(), journal: j, log: () => {}, recipientKey: KEY2 });
  assert.equal(r.sent, true, "mesmo endereço com a chave nova: segue");
  assert.ok(j.priorRecipients(msg({ leaseToken: 9 })).every((x) => /^t1:[0-9a-f]{12}:[0-9a-f]{64}$/.test(x)), "etiqueta com identificação da chave, sem o endereço");
  // Outro passo: falha temporária e troca de endereço com a mesma chave → recusa antes do SMTP, informada como tal.
  const smtp2 = fakeSmtp(() => ({ kind: "temporary", code: 451, text: "451" }));
  await sendOne({ compass, smtp: smtp2, imap: fakeImap(), journal: j, log: () => {}, recipientKey: KEY2 });
  const r2 = await sendOne({ compass, smtp: smtp2, imap: fakeImap(), journal: j, log: () => {}, recipientKey: KEY2 });
  assert.equal(r2.reason, "recipient_changed");
  assert.equal(smtp2.raws.length, 1);
  const last = compass.results.at(-1);
  assert.deepEqual([last.outcome, last.refusedBeforeSmtp, last.refusal], ["indeterminate", true, "recipient_changed"]);
});
