// Endereço único no cadastro destinado ao envio (2026-10-28): mesma regra em todos os caminhos de entrada do Worker.
// Nada é corrigido: o endereço aceito é gravado como veio; o recusado volta com o motivo. Dados fictícios.
import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/db.mjs";
import { decryptPii } from "../src/crypto.js";
import { mailboxProblem } from "../src/email-address.js";

const VALID = ["Compras.Gerais+eag@Empresa-Ficticia.example", "o'neil@empresa.example", "compras@xn--empres-uta.example"];
const INVALID = {
  "compras@empresa.example, outro@terceiro.example": "list",
  "compras@empresa.example;outro@terceiro.example": "list",
  "Compras <compras@empresa.example>": "display_name",
  '"x>"@empresa.example': "display_name",
  "compras(x)@empresa.example": "quoted_or_comment",
  '"compras"@empresa.example': "quoted_or_comment",
  [`compras@empresa.example${String.fromCharCode(13, 10)}Bcc: outro@terceiro.example`]: "control_char",
  [`compras${String.fromCharCode(0)}x@empresa.example`]: "control_char",
  "comprás@empresa.example": "non_ascii",
  "a@b@empresa.example": "not_single_address",
  "grupo:compras@empresa.example": "local_part",
  "compras@empresa": "domain",
};

async function company(api) {
  const c = await api("/api/companies", "POST", { legalName: "Empresa Fictícia Ltda", countryCode: "BR", sourceLabel: "teste" });
  assert.equal(c.status, 201, JSON.stringify(c.data));
  return c.data.id;
}

test("Endereço: a regra recusa listas, grupos, nome de exibição, aspas, comentários e controle; aceita dot-atom com + e maiúsculas", () => {
  for (const v of VALID) assert.equal(mailboxProblem(v), null, v);
  for (const [v, p] of Object.entries(INVALID)) assert.equal(mailboxProblem(v), p, JSON.stringify(v));
});

test("Endereço: contato, pessoa e canal geral recusam com o motivo e gravam o aceito sem alteração", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  const { api, env, DB } = ctx;
  const id = await company(api);
  for (const [v, p] of Object.entries(INVALID)) {
    const c = await api(`/api/companies/${id}/contacts`, "POST", { fullName: "Pessoa Fictícia", email: v, prospectRole: "other", sourceLabel: "teste" });
    assert.equal(c.status, 422, JSON.stringify(v));
    assert.equal(c.data.error.code, "invalid_email");
    assert.equal(c.data.error.details?.problem ?? c.data.error.problem, p, JSON.stringify(c.data));
    const ch = await api(`/api/companies/${id}/channels`, "POST", { email: v, sourceUrl: "https://empresa.example/contato", sourceKind: "company_site" });
    assert.equal(ch.status, 422, `canal: ${JSON.stringify(v)}`);
    const pe = await api(`/api/companies/${id}/people`, "POST", { name: "Pessoa Fictícia", title: "Compras", sourceKind: "company_site", sourceUrl: "https://empresa.example/equipe", email: v, emailSourceUrl: "https://empresa.example/equipe" });
    assert.equal(pe.status, 422, `pessoa: ${JSON.stringify(v)}`);
  }
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM contacts").get().n, 0, "nada gravado nos recusados");
  const ok = await api(`/api/companies/${id}/contacts`, "POST", { fullName: "Pessoa Fictícia", email: VALID[0], prospectRole: "other", sourceLabel: "teste" });
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  const enc = DB.raw.prepare("SELECT email_encrypted FROM contacts WHERE id=?").get(ok.data.id).email_encrypted;
  assert.equal(await decryptPii(enc, env), VALID[0], "sem remover ponto, sufixo + ou maiúsculas");
  const ch = await api(`/api/companies/${id}/channels`, "POST", { email: VALID[1], sourceUrl: "https://empresa.example/contato", sourceKind: "company_site" });
  assert.equal(ch.status, 201, JSON.stringify(ch.data));
});

test("Endereço: cópia interna recusa endereço fora do formato; importação do OpenClaw registra conflito sem criar contato", async (t) => {
  const ctx = setup();
  t.after(ctx.close);
  const { api, DB } = ctx;
  const put = (address) => api("/api/parameters/email_copy_to", "PUT", { scope: "email", value: { enabled: true, address, contractRef: "COF — cópia das comunicações (teste)" }, reason: "teste" });
  assert.equal((await put("vendas@empresa.example, outro@terceiro.example")).status, 422);
  assert.equal((await put("vendas@empresa.example")).status, 200);
  const imp = (await api("/api/openclaw/imports", "POST", { fileSha256: "e".repeat(64) })).data.id;
  await api(`/api/openclaw/imports/${imp}/suppressions`, "POST", { emails: ["sair@empresa.example"] });
  await api(`/api/openclaw/imports/${imp}/close-suppressions`, "POST", {});
  const r = await api(`/api/openclaw/imports/${imp}/contacts`, "POST", {
    rows: [
      { line: 2, company: "Empresa Um Fictícia Ltda", contactName: "Ana", email: "ana(antiga)@um.example", status: "ativo" },
      { line: 3, company: "Empresa Dois Fictícia Ltda", contactName: "Bia", email: "bia@dois.example", status: "ativo" },
    ],
  });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const rep = (await api(`/api/openclaw/imports/${imp}`)).data;
  assert.ok(rep.conflicts.some((c) => c.line === 2 && c.issue === "email_formato_nao_suportado" && c.problem === "quoted_or_comment"), JSON.stringify(rep.conflicts));
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM contacts").get().n, 1, "só o endereço no formato vira contato");
});
