// Executor de leitura de sites (scripts/site-reader.mjs) separado da ponte de e-mail (2026-10-28): com leituras pedidas e
// um executor falhando, a ponte envia normalmente; rotas e chaves separadas; o diário da ponte não é tocado.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import worker from "../../src/worker.js";
import { setup } from "../../tests/helpers/db.mjs";
import { compassClient } from "../src/compass.js";
import { openJournal } from "../src/journal.js";
import { runCycle } from "../src/cycle.js";
import { readerCycle } from "../../scripts/lib/site-reader-cycle.mjs";
import { ready, KEY, INTERNAL } from "./helpers/worker-ready.mjs";

const READER_KEY = Buffer.alloc(32, 5).toString("base64");
const fakeImap = () => ({ async fetchNew(c) { return c.uidValidity ? { uidValidity: 7, messages: [], highestUid: c.lastUid } : { uidValidity: 7, messages: [], highestUid: 0, baseline: true }; }, async appendSent() {}, async sentHasMessageId() { return false; } });

test("Ponte preservada: leituras de site pendentes e executor com falha não atrasam nem alteram o envio", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  await ready(ctx);
  Object.assign(ctx.env, { SITE_READER: "remote", SITE_READER_HMAC_KEY: READER_KEY });
  // Leituras pedidas (empresa qualquer) e um executor cujo transporte nunca responde (tempo esgotado rápido).
  const at = new Date().toISOString();
  for (let i = 0; i < 3; i++) ctx.DB.raw.prepare("INSERT INTO site_read_jobs(id,tenant_id,kind,job_key,origin,params_json,subject_type,subject_id,status,requested_at,updated_at) VALUES (?,'eag-internal','channels',?,?,?,'company','x','pending',?,?)").run(`j${i}`, `k${i}`, `https://lenta-${i}.example`, JSON.stringify({ site: `https://lenta-${i}.example/` }), at, at);
  const reader = compassClient({ baseUrl: "http://localhost", hmacKey: READER_KEY, fetchImpl: (url, init) => worker.fetch(new Request(url, init), ctx.env) });
  const hang = Object.assign(() => new Promise(() => {}), { capability: "validated_ip" });
  const readerRun = readerCycle({ compass: reader, transport: hang, limit: 3, jobTimeoutMs: 50 });
  // A ponte roda ao mesmo tempo, com o diário próprio.
  const dir = mkdtempSync(join(tmpdir(), "ponte-leitor-"));
  const journal = openJournal(join(dir, "journal.sqlite"));
  const smtp = { raws: [], async send(raw, envelope) { this.raws.push(envelope); return { kind: "accepted", code: 250, text: "250 OK" }; } };
  const compass = compassClient({ baseUrl: "http://localhost", hmacKey: KEY, fetchImpl: (url, init) => worker.fetch(new Request(url, init), ctx.env) });
  const out = await runCycle({ compass, journal, smtp, imap: fakeImap(), log: () => {}, version: "teste", recipientKey: KEY });
  assert.equal(out.sent, true, JSON.stringify(out));
  assert.deepEqual(smtp.raws.map((e) => e.to), [[INTERNAL]]);
  const r = await readerRun;
  assert.deepEqual([r.jobs, r.refused], [3, 3], "leituras lentas recusadas pelo tempo, sem afetar a ponte");
  // Diário da ponte: só as tabelas dela; nada do leitor.
  const tables = new DatabaseSync(join(dir, "journal.sqlite")).prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map((x) => x.name);
  assert.deepEqual(tables, ["copies", "sends"]);
  // Claim da ponte não entrega leitura de site; claim do leitor não entrega passo de envio.
  assert.deepEqual((await reader.call("/api/site-reader/claim", { limit: 3 })).jobs.map((j) => j.kind).filter((k) => k === "email"), []);
});
