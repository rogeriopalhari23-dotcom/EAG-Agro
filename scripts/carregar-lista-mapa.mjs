// Carrega a lista oficial do MAPA (estabelecimentos de alimentação animal registrados, com CNPJ completo) na tabela de
// referência do Compass, pela rota pública POST /api/reference/official-ids (Administrador). Converte o PDF com
// `pdftotext -layout` (poppler) e lê com a mesma regra do Worker (src/rodada/official-ids.js).
//   node scripts/carregar-lista-mapa.mjs --pdf <arquivo.pdf> --data 2026-07-21 [--url <endereço oficial>] [--base http://127.0.0.1:8790]
// Sem --base, só mostra a contagem (nada é enviado).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { parseMapaList } from "../src/rodada/official-ids.js";

const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
const pdf = arg("pdf"), listDate = arg("data"), base = arg("base"), sourceUrl = arg("url");
if (!pdf || !/^\d{4}-\d{2}-\d{2}$/.test(listDate ?? "")) throw new Error("Informe --pdf e --data AAAA-MM-DD (data impressa na lista).");
const fileSha256 = createHash("sha256").update(readFileSync(pdf)).digest("hex");
const text = execFileSync("pdftotext", ["-layout", "-enc", "UTF-8", pdf, "-"], { maxBuffer: 64 * 1024 * 1024 }).toString("utf8");
const { entries, skipped } = parseMapaList(text);
console.log(`Lista ${listDate} (sha256 ${fileSha256.slice(0, 12)}…): ${entries.length} registro(s) com CNPJ válido; sem CNPJ ${skipped.noCnpj}; CNPJ inválido ${skipped.invalidCnpj}.`);
if (!base) process.exit(0);
// Partes abaixo do limite de 64 KB por requisição do Worker.
const parts = [];
for (let cur = [], size = 0, k = 0; k <= entries.length; k++) {
  const e = entries[k], len = e ? JSON.stringify(e).length + 1 : 0;
  if (!e || size + len > 50_000 || cur.length >= 2000) { if (cur.length) parts.push(cur); cur = []; size = 0; }
  if (e) { cur.push(e); size += len; }
}
// Produção: CF_ACCESS_TOKEN=$(cloudflared access token -app=https://<compass>) (mesmo modo de scripts/import-sanctions.mjs).
const headers = { "content-type": "application/json", origin: new URL(base).origin };
if (process.env.CF_ACCESS_TOKEN) headers.cookie = `CF_Authorization=${process.env.CF_ACCESS_TOKEN}`;
let listId = null;
for (const [k, part] of parts.entries()) {
  const body = { ...(listId ? { listId } : { listDate, sourceUrl, fileSha256 }), entries: part };
  const r = await fetch(`${base}/api/reference/official-ids`, { method: "POST", headers, body: JSON.stringify(body) });
  const out = await r.json();
  if (r.status >= 300) throw new Error(`Carga recusada (${r.status}): ${out?.error?.message}`);
  listId = out.listId;
  console.log(`parte ${k + 1}/${parts.length}: ${out.received} recebida(s), ${out.rejected} recusada(s), total ${out.total}`);
}
