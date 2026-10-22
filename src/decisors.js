// Decisores e canais por empresa (só leitura), para a lista de empresas, o resumo da empresa e os resultados da prospecção.
// Situação de cada pessoa:
//   confirmado   — autoridade de compra confirmada pela verificação vigente para o produto (contact_verifications);
//   identificado — contato aceito com papel de comprador (decisor, decisor provisório ou influenciador), sem confirmação;
//   a validar    — pessoa encontrada numa fonte permitida e ainda não aceita (person_candidates).
// Canal geral da empresa (contact_kind = company_channel) fica à parte: nunca aparece como contato pessoal de comprador.
// Mesma visibilidade do detalhe da empresa (que já mostra os contatos decriptados); nada é deduzido nem validado aqui.
import { decryptPii } from "./crypto.js";
import { productLinks } from "./contact-products.js";
import { latestAuthoritySql } from "./contact-authority.js";
// Com productId, a pessoa só conta como decisora quando está vinculada a esse produto (contact_products); vinculada só
// a outro produto fica como "responde por outro produto"; sem vínculo, "produto não informado". Nada é propagado.

const ROLE_LABEL = { decision_maker: "decisor", provisional_decision_maker: "decisor provisório", influencer: "influenciador", other: "outro papel" };
const BUYER_ROLES = new Set(["decision_maker", "provisional_decision_maker", "influencer"]);
const STATUS_RANK = { confirmado: 0, identificado: 1, "a validar": 2 };
const fold = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

async function rowsFor(env, tenant, ids) {
  const contacts = [], verif = [], cands = [];
  for (const part of chunks(ids, 50)) {
    const q = part.map(() => "?").join(",");
    contacts.push(...(await env.DB.prepare(`SELECT id,company_id,contact_kind,prospect_role,full_name_encrypted,job_title_encrypted,email_encrypted,phone_encrypted,source_url,source_label,source_kind,email_validation FROM contacts WHERE tenant_id=? AND company_id IN (${q})`).bind(tenant, ...part).all()).results);
    cands.push(...(await env.DB.prepare(`SELECT id,company_id,name_encrypted,title_encrypted,email_encrypted,phone_encrypted,role_suggestion,source_kind,source_url,verified_at FROM person_candidates WHERE tenant_id=? AND company_id IN (${q}) AND status='to_validate'`).bind(tenant, ...part).all()).results);
  }
  const cids = contacts.map((c) => c.id);
  for (const part of chunks(cids, 50))
    if (part.length) verif.push(...(await env.DB.prepare(latestAuthoritySql(`ct.tenant_id=? AND ct.id IN (${part.map(() => "?").join(",")})`)).bind(tenant, ...part).all()).results);
  return { contacts, verif, cands };
}

// → Map(companyId → { people: [...], channels: [...], summary })
export async function decisorsFor(env, tenant, ids, { productId = null } = {}) {
  const out = new Map(ids.map((id) => [id, { people: [], channels: [] }]));
  if (!ids.length) return out;
  const { contacts, verif, cands } = await rowsFor(env, tenant, ids);
  const confirmed = new Set(verif.filter((v) => !productId || v.product_id === productId).map((v) => v.contact_id));
  const links = await productLinks(env, tenant, contacts.filter((c) => c.contact_kind !== "company_channel").map((c) => c.id));
  for (const c of contacts) {
    const [name, title, email, phone] = await Promise.all([c.full_name_encrypted, c.job_title_encrypted, c.email_encrypted, c.phone_encrypted].map((x) => decryptPii(x, env)));
    const box = out.get(c.company_id);
    if (c.contact_kind === "company_channel") {
      box.channels.push({ email: email || null, phone: phone || null, sourceUrl: c.source_url, sourceLabel: c.source_label, emailValidation: c.email_validation ?? null });
      continue;
    }
    const prods = links.get(c.id) ?? [];
    const mine = productId ? prods.find((x) => x.productId === productId) : null;
    const scope = !productId ? null : mine ? "this_product" : prods.length ? "other_product" : "not_informed";
    const role = mine?.role ?? c.prospect_role;
    box.people.push({ kind: "contact", id: c.id, products: prods, productScope: scope, productScopeLabel: { this_product: "responde por este produto", other_product: `responde por ${prods.map((x) => x.label).join(", ")}`, not_informed: "produto não informado" }[scope] ?? null, name: name || null, title: title || null, email: email || null, phone: phone || null, role: role ?? null, roleLabel: ROLE_LABEL[role] ?? "papel não informado", buyer: BUYER_ROLES.has(role) && (!productId || scope === "this_product"), status: confirmed.has(c.id) ? "confirmado" : "identificado", sourceUrl: c.source_url, sourceLabel: c.source_label, emailValidation: c.email_validation ?? null });
  }
  for (const p of cands) {
    const [name, title, email, phone] = await Promise.all([p.name_encrypted, p.title_encrypted, p.email_encrypted, p.phone_encrypted].map((x) => decryptPii(x, env)));
    out.get(p.company_id).people.push({ kind: "candidate", id: p.id, products: [], productScope: productId ? "not_informed" : null, productScopeLabel: productId ? "produto não informado" : null, name: name || null, title: title || null, email: email || null, phone: phone || null, role: p.role_suggestion, roleLabel: ROLE_LABEL[p.role_suggestion] ?? "papel sugerido", buyer: !productId && BUYER_ROLES.has(p.role_suggestion), status: "a validar", sourceUrl: p.source_url, sourceLabel: p.source_kind, verifiedAt: p.verified_at });
  }
  for (const box of out.values()) {
    box.people.sort((a, b) => (b.buyer ? 1 : 0) - (a.buyer ? 1 : 0) || STATUS_RANK[a.status] - STATUS_RANK[b.status] || String(a.name).localeCompare(String(b.name), "pt-BR"));
    // Decisor antes de decisor provisório e de influenciador (o resumo mostra quem decide a compra).
    const main = ["decision_maker", "provisional_decision_maker", "influencer"].map((r) => box.people.find((x) => x.buyer && x.role === r)).find(Boolean) ?? box.people.find((x) => x.buyer) ?? null;
    box.summary = main ? { name: main.name, title: main.title, status: main.status, roleLabel: main.roleLabel } : null;
    box.hasChannel = box.channels.length > 0 || box.people.some((x) => x.email || x.phone);
  }
  return out;
}

// Empresas cuja pessoa vinculada (contato ou candidata) tem nome, e-mail ou telefone que contém a busca, ou cujo canal
// geral tem esse e-mail ou telefone.
// Os dados pessoais estão cifrados: a busca decifra no servidor e devolve só os ids das empresas.
export async function companiesMatchingPeople(env, tenant, query, limit = 5000) {
  const q = fold(query).trim();
  if (q.length < 2) return [];
  const digits = String(query).replace(/\D/g, "");
  const ids = new Set();
  const rows = (await env.DB.prepare("SELECT company_id,contact_kind,full_name_encrypted,email_encrypted,phone_encrypted FROM contacts WHERE tenant_id=? LIMIT ?").bind(tenant, limit).all()).results;
  const cands = (await env.DB.prepare("SELECT company_id,name_encrypted full_name_encrypted,email_encrypted,phone_encrypted FROM person_candidates WHERE tenant_id=? AND status<>'dismissed' LIMIT ?").bind(tenant, limit).all()).results;
  for (const r of [...rows, ...cands]) {
    if (ids.has(r.company_id)) continue;
    const [name, email, phone] = await Promise.all([r.full_name_encrypted, r.email_encrypted, r.phone_encrypted].map((x) => decryptPii(x, env)));
    // Canal geral: só e-mail e telefone contam (o nome dele não é de pessoa).
    const byName = r.contact_kind !== "company_channel" && fold(name).includes(q);
    if (byName || fold(email).includes(q) || (digits.length >= 4 && String(phone ?? "").replace(/\D/g, "").includes(digits))) ids.add(r.company_id);
  }
  return [...ids];
}
