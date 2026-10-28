// Worker real (D1 em memória) com uma ficha aprovada para envio pela ponte: base comum dos testes da ponte. Fictício.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
export const KEY = Buffer.alloc(32, 9).toString("base64");
export const INTERNAL = "teste.interno@eag-teste.example";
const todaySP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
export async function ready(ctx) {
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
