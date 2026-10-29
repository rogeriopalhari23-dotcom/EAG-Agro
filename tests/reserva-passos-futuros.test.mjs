// Reserva da ponte e envio direto com passos aprovados ainda não vencidos (revisão do pacote 823262c, C1): o pré-envio
// completo só roda para passos que podem estar devidos no agendamento; motivo de espera gravado só quando muda.
// Dados fictícios, transporte falso, D1 em memória.
import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/db.mjs";
import { pilot, DAY, at, transport } from "./helpers/pilot.mjs";
import { reserveForBridge, tick } from "../src/sending.js";

const CNPJS = ["11222333000181", "22333444000106", "33444555000130", "44555666000165", "55666777000107"];
async function world(t) {
  const ctx = setup();
  t.after(ctx.close);
  let campaignId;
  const p = [];
  for (let i = 0; i < CNPJS.length; i++) {
    const r = await pilot(ctx, { email: `compras${i}@empresa${i}.example`, cnpj: CNPJS[i], legalName: `Doces ${i} Ltda. (fictícia)`, reuseCampaign: campaignId });
    campaignId ??= r.campaignId;
    p.push(r);
  }
  // Contador de instruções e de linhas alteradas no D1 (cada instrução contada uma vez).
  const db = ctx.env.DB, orig = db.prepare.bind(db);
  const count = { q: 0, rows: 0 };
  db.prepare = (sql) => {
    const st = orig(sql);
    const write = /^\s*(insert|update|delete)/i.test(sql);
    const rs = st.runSync.bind(st);
    st.runSync = () => { count.q++; const r = rs(); if (write) count.rows += r.meta?.changes ?? 0; return r; };
    for (const m of ["first", "all"]) { const f = st[m].bind(st); st[m] = async (...a) => (count.q++, f(...a)); }
    return st;
  };
  const rows = () => ctx.DB.raw.prepare("SELECT id,contact_id,step_no,status,block_reason,updated_at,planned_date FROM send_outbox ORDER BY contact_id,step_no").all();
  return { ctx, p, count, rows };
}
const iso = (day, hhmm) => new Date(`${day}T${hhmm}:00Z`).toISOString();

test("Reserva com só passos futuros: nenhum pré-envio, nenhuma gravação de motivo, transporte não chamado", async (t) => {
  const { ctx, count, rows } = await world(t);
  assert.equal(rows().length, 20);
  assert.ok(rows().every((r) => r.status === "pending" && r.planned_date >= DAY));
  const before = rows();
  for (let k = 0; k < 3; k++) {
    count.q = count.rows = 0;
    const r = await reserveForBridge(ctx.env, "eag-internal", iso("2099-01-02", `1${k}:00`)); // sexta, antes do início
    assert.ok(["nothing_due", "nothing_eligible"].includes(r.reason), r.reason);
    // Só o necessário da reserva (trava do remetente, leases, fila): não cresce com os 20 passos futuros.
    assert.ok(count.q < 40, `instruções por reserva: ${count.q}`);
    assert.ok(count.rows <= (k === 0 ? 3 : 2), `linhas alteradas por reserva: ${count.rows} (trava do remetente; na 1ª, também a criação do estado)`);
  }
  assert.deepEqual(rows(), before, "passos futuros intactos: nem motivo nem horário de atualização regravados");
  // Envio direto pelo mesmo caminho (prepareNext): transporte não chamado.
  const tr = transport();
  const r = await tick(ctx.env, "eag-internal", { transport: tr, now: iso("2099-01-02", "15:00") });
  assert.equal(r.sent, 0);
  assert.equal(tr.sent.length, 0);
});

test("Lote misto: vencido sai com a conferência completa; bloqueado e aceito ficam; futuro vira elegível na data do destinatário", async (t) => {
  const { ctx, p, count, rows } = await world(t);
  const { DB, env } = ctx;
  const step = (i, n) => DB.raw.prepare("SELECT * FROM send_outbox WHERE contact_id=? AND step_no=?").get(p[i].dm, n);
  // Empresa 0: passo 1 já aceito há dias. Empresa 1: passo 1 bloqueado por oposição registrada antes.
  DB.raw.prepare("UPDATE send_outbox SET status='accepted',accepted_at='2098-12-20T12:00:00.000Z',message_id='<m0@x.example>' WHERE id=?").run(step(0, 1).id);
  DB.raw.prepare("UPDATE send_outbox SET status='blocked',block_reason='objection_company' WHERE id=?").run(step(1, 1).id);
  // Empresa 2: e-mail suprimido depois da aprovação (o pré-envio do passo vencido cancela; nada sai para ela).
  assert.equal((await ctx.api("/api/suppression", "POST", { channel: "email", value: "compras2@empresa2.example", reason: "opt_out" })).data.created, true);
  const reserve = async (when) => {
    DB.raw.exec("UPDATE sender_state SET next_send_at=NULL,sent_today=0");
    return reserveForBridge(env, "eag-internal", when);
  };
  // Segunda 10:00 em São Paulo: passos 1 vencidos. Sai o primeiro elegível; suprimido cancelado; bloqueado e aceito intactos.
  const r1 = await reserve(at(10));
  assert.ok(r1.row, JSON.stringify(r1.reason));
  assert.equal(r1.row.contact_id, p[3].dm, "o primeiro elegível na ordem; o da empresa 2 foi cancelado antes");
  assert.equal(step(2, 1).status, "cancelled");
  assert.deepEqual([step(1, 1).status, step(1, 1).block_reason], ["blocked", "objection_company"]);
  assert.equal(step(0, 1).status, "accepted");
  // Passos futuros não foram tocados nessa reserva.
  const future = rows().filter((r) => r.step_no > 1);
  const snap = JSON.stringify(future);
  DB.raw.prepare("UPDATE send_outbox SET status='accepted',accepted_at=?,lease_owner=NULL,lease_until=NULL WHERE id=?").run(at(10), r1.row.id);
  count.q = count.rows = 0;
  const r2 = await reserve(at(11));
  assert.equal(r2.row?.contact_id, p[4].dm, "fila continua apesar dos bloqueados");
  DB.raw.prepare("UPDATE send_outbox SET status='accepted',accepted_at=?,lease_owner=NULL,lease_until=NULL WHERE id=?").run(at(11), r2.row.id);
  assert.equal(JSON.stringify(rows().filter((r) => r.step_no > 1)), snap, "futuros intactos");
  // Passo 2 da empresa 0 (passo 1 aceito há dias): elegível só quando a data dele chega no fuso do destinatário.
  const s2 = step(0, 2);
  const d = s2.planned_date;
  const prev = new Date(Date.parse(`${d}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  const r3 = await reserve(iso(prev, "19:00")); // 16:00 em São Paulo do dia anterior: dentro da janela, ainda não devido
  assert.equal(r3.row, undefined, JSON.stringify(r3));
  assert.equal(step(0, 2).block_reason, "not_due", "na véspera ele é conferido e espera, com o motivo gravado uma vez");
  const upd = step(0, 2).updated_at;
  await reserve(iso(prev, "19:30"));
  assert.equal(step(0, 2).updated_at, upd, "mesmo motivo: não regrava");
  const r4 = await reserve(iso(d, "12:00")); // 09:00 em São Paulo do dia planejado
  assert.equal(r4.row?.id, s2.id, "elegível no dia planejado, depois da conferência completa");
});
