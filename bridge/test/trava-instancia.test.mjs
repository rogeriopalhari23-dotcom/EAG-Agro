// Trava de instância da ponte por diário (inconclusivo da revisão de 4fed1a5, 28/10/2026): processos REAIS da ponte
// (src/main.js --check) em pasta temporária, com Compass falso local que segura as chamadas (cada processo que passa da
// trava fica "ativo" esperando a resposta). Caixa, SMTP e IMAP fictícios e nunca alcançados: o --check para no Compass.
// Nenhum arquivo da ponte instalada é usado.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, unlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const MAIN = process.env.BRIDGE_MAIN_UNDER_TEST || join(dirname(fileURLToPath(import.meta.url)), "..", "src", "main.js");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await cond()) return true;
    await sleep(25);
  }
  return false;
}

// Compass falso: guarda cada chamada (o processo fica ativo) até o teste responder.
async function fakeCompass(t) {
  const pending = [];
  const server = createServer((req, res) => {
    req.resume();
    pending.push(res);
  });
  await new Promise((r) => server.listen(0, r));
  t.after(() => {
    for (const r of pending) r.destroy();
    server.close();
  });
  return {
    url: `http://localhost:${server.address().port}`,
    pending,
    // Responde a uma chamada com erro: o --check registra a falha e termina normalmente (sai pelo caminho de saída).
    answer(i) {
      const r = pending[i];
      r.writeHead(500, { "content-type": "application/json" });
      r.end(JSON.stringify({ error: { code: "teste", message: "fim do teste" } }));
    },
  };
}

function bridge(t, compassUrl, journal) {
  const env = {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP,
    LOCALAPPDATA: dirname(journal), BRIDGE_JOURNAL: journal, COMPASS_URL: compassUrl,
    MAILBOX_USER: "ponte.teste@eag-teste.example", MAILBOX_PASSWORD: "senha-ficticia", BRIDGE_HMAC_KEY: Buffer.alloc(32, 3).toString("base64"),
    SMTP_HOST: "127.0.0.1", SMTP_PORT: "9", IMAP_HOST: "127.0.0.1", IMAP_PORT: "9",
  };
  const p = spawn(process.execPath, [MAIN, "--check"], { env, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (out += d));
  const done = new Promise((r) => p.on("exit", (code) => r(code)));
  t.after(() => p.exitCode === null && p.kill());
  return { p, done, out: () => out };
}
const dirs = [];
process.on("exit", () => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const dir = () => (dirs.push(mkdtempSync(join(tmpdir(), "ponte-trava-"))), dirs.at(-1));
const lockOf = (journal) => `${journal}.lock`;
const holder = (journal) => (existsSync(lockOf(journal)) ? readFileSync(lockOf(journal), "utf8").trim() : null);
const refused = (out) => /Outra instância|Trava da ponte sem PID|retomando a trava|recuperação abandonada|trava mudou|criou a trava/.test(out);
const deadPid = async () => {
  const p = spawn(process.execPath, ["-e", ""], { stdio: "ignore" });
  await new Promise((r) => p.on("exit", r));
  return p.pid;
};

test("Trava: inícios simultâneos — no máximo um processo ativo; os demais recusam com o motivo", async (t) => {
  for (let round = 0; round < 12; round++) {
    const c = await fakeCompass(t);
    const journal = join(dir(), "journal.sqlite");
    const ps = [1, 2, 3, 4, 5].map(() => bridge(t, c.url, journal));
    await until(() => ps.filter((x) => x.p.exitCode !== null).length + c.pending.length === ps.length);
    await sleep(300);
    assert.equal(c.pending.length, 1, `rodada ${round}: um único processo ativo (${c.pending.length})`);
    const exited = ps.filter((x) => x.p.exitCode !== null);
    assert.equal(exited.length, ps.length - 1, `rodada ${round}`);
    for (const x of exited) assert.ok(refused(x.out()), x.out());
    c.answer(0);
    await Promise.all(ps.map((x) => x.done));
    assert.equal(holder(journal), null, "trava liberada no encerramento normal");
  }
});

test("Trava: queda sem liberar (encerramento forçado) é retomada pelo início seguinte", async (t) => {
  const c = await fakeCompass(t);
  const journal = join(dir(), "journal.sqlite");
  const a = bridge(t, c.url, journal);
  assert.ok(await until(() => c.pending.length === 1), a.out());
  assert.equal(holder(journal), String(a.p.pid));
  a.p.kill("SIGKILL");
  await a.done;
  assert.equal(holder(journal), String(a.p.pid), "trava abandonada com o PID do processo encerrado");
  const b = bridge(t, c.url, journal);
  assert.ok(await until(() => c.pending.length === 2), b.out());
  assert.equal(holder(journal), String(b.p.pid), "retomada pelo novo processo");
  c.answer(1);
  await b.done;
});

test("Trava: trava abandonada e vários inícios simultâneos — um só retoma; nenhum apaga a trava nova de outro", async (t) => {
  for (let round = 0; round < 12; round++) {
    const c = await fakeCompass(t);
    const journal = join(dir(), "journal.sqlite");
    writeFileSync(lockOf(journal), String(await deadPid()));
    const ps = [1, 2, 3, 4, 5].map(() => bridge(t, c.url, journal));
    await until(() => ps.filter((x) => x.p.exitCode !== null).length + c.pending.length === ps.length);
    await sleep(300);
    assert.equal(c.pending.length, 1, `rodada ${round}: um único processo ativo (${c.pending.length})`);
    const active = ps.find((x) => x.p.exitCode === null);
    assert.equal(holder(journal), String(active.p.pid), `rodada ${round}: a trava é do processo ativo`);
    c.answer(0);
    await Promise.all(ps.map((x) => x.done));
  }
});

test("Trava: processo que já perdeu a posse não remove, ao sair, a trava válida de outro", async (t) => {
  const c = await fakeCompass(t);
  const journal = join(dir(), "journal.sqlite");
  const a = bridge(t, c.url, journal);
  assert.ok(await until(() => c.pending.length === 1), a.out());
  // A trava de A some (removida à mão, por exemplo) e B assume; A continua vivo e depois termina normalmente.
  unlinkSync(lockOf(journal));
  const b = bridge(t, c.url, journal);
  assert.ok(await until(() => c.pending.length === 2), b.out());
  assert.equal(holder(journal), String(b.p.pid));
  c.answer(0);
  await a.done;
  assert.equal(holder(journal), String(b.p.pid), "a saída de A não apaga a trava de B");
  const d = bridge(t, c.url, journal);
  assert.equal(await d.done, 1);
  assert.ok(refused(d.out()), d.out());
  assert.equal(c.pending.length, 2, "nenhum terceiro processo ativo");
  c.answer(1);
  await b.done;
});

test("Trava: trava sem PID legível (gravação interrompida) não é removida sozinha; o início recusa com o motivo", async (t) => {
  const c = await fakeCompass(t);
  const journal = join(dir(), "journal.sqlite");
  writeFileSync(lockOf(journal), "");
  const b = bridge(t, c.url, journal);
  assert.equal(await b.done, 1);
  assert.ok(refused(b.out()), b.out());
  assert.equal(c.pending.length, 0, "nenhum processo ativo");
  assert.equal(holder(journal), "", "trava preservada para conferência");
});
