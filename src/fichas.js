// Fichas de aprovação (P2-T9; R18, R17.1–R17.3, errata): versão imutável e cifrada, hash por mensagem,
// aprovação por destinatário e canal com o hash visto pelo aprovador; mudança comercial invalida a aprovação.
import { postalAddressConfirmed, ADDRESS_PENDING } from "./postal-address.js";
import { internationalGate } from "./selections.js";
import { generateSequenceEn, commodityDisplayEn, TEMPLATES_EN_VERSION, GAP_NOTE } from "./templates/prospeccao-vendas-en.js";
import { bodyJson, fail, str, oneOf, requireRole, WRITE_ROLES, APPROVER_ROLES } from "./http.js";
import { statement as s, commit, auditStatement, now, parameters, product } from "./store.js";
import { encryptPii, decryptPii, identifierHash, recipientHash } from "./crypto.js";
import { isSuppressed } from "./operations.js";
import { canHaveFicha, contactTargetFlag } from "./profiles.js";
import { generateSequence, commodityDisplay, SKILL_SHA256, TEMPLATES_VERSION, GENERATOR_VERSION } from "./templates/prospeccao-vendas.js";
import { reviewSequence, reviewIdentification } from "./review.js";
import { generateIdentification, commodityDisplayDe, commodityDisplayEs, companyDisplayName, morningVariant, IDENT_VERSION, IDENT_DRAFT_LANGUAGES } from "./templates/identificacao.js";
import { languageForCountry } from "./language.js";
import { unsubUrl } from "./unsub-token.js";
import { erasuresConsistent } from "./erasure.js";
import { complianceStatus } from "./scores.js";
import { manualTaskStatements, recipientPhone, phoneSuppressed } from "./tasks.js";
import { copyConfig, copiesFor } from "./internal-copy.js";
import { localDate } from "./timezone.js";
import { mailboxProblem, mailboxMessage } from "./email-address.js";
import { emailT11Cleared, internalTestException } from "./compliance.js";
import { objectionsFor, restrictionReasons, REASON_LABEL, NEXT_ACTION, contactSubject } from "./objections.js";

const ROLES = ["decision_maker", "influencer", "provisional_decision_maker"];
async function sha256(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export const messageHash = (subject, body, html = null) => sha256(html ? `${subject ?? ""}\n\n${body}\n\n--html--\n${html}` : `${subject ?? ""}\n\n${body}`);
export const approvalHash = (hashes) => sha256(hashes.join(","));
// Hash de aprovação de uma mensagem: com variante "Bom dia" (A-ID8), a aprovação cobre os dois textos.
export const approvalItem = (sha, amSha) => (amSha ? `${sha}+${amSha}` : sha);

async function fichaRow(env, actor, id) {
  const f = await s(env, "SELECT * FROM fichas WHERE tenant_id=? AND id=?", actor.tenant_id, id).first();
  if (!f) fail(404, "ficha_not_found", "Ficha não encontrada.");
  return f;
}
async function currentVersion(env, f) {
  return s(env, "SELECT * FROM ficha_versions WHERE ficha_id=? AND version_no=?", f.id, f.current_version).first();
}

// Contexto comum de geração: campanha, produto, perfil, declarações, fuso e destinatários conferidos.
// purpose: "meeting" (sequência da skill ao comprador) ou "identify_buyer" (canal geral da empresa, para descobrir o
// responsável — PV3). A finalidade e o idioma valem por versão da ficha.
async function context(env, actor, companyId, campaignId, contactIds, opts = {}) {
  const purpose = oneOf(opts.purpose ?? "meeting", ["meeting", "identify_buyer"], "finalidade da ficha");
  const c = await s(env, "SELECT * FROM campaigns WHERE tenant_id=? AND id=?", actor.tenant_id, campaignId).first();
  if (!c) fail(404, "campaign_not_found", "Campanha não encontrada.");
  if (["ended", "paused"].includes(c.status)) fail(409, "campaign_not_available", "Campanha pausada ou encerrada.");
  const p = await product(env, actor.tenant_id, c.product_id);
  if (!p.active || p.identity_status !== "confirmed") fail(422, "product_identity_pending", "Identidade de produto pendente bloqueia a ficha (R10.4).");
  await internationalGate(env, actor.tenant_id, c);
  const company = await s(env, "SELECT * FROM companies WHERE tenant_id=? AND id=?", actor.tenant_id, companyId).first();
  if (!company) fail(404, "company_not_found", "Empresa não encontrada.");
  // Oposição declarada (2026-10-27): empresa inteira bloqueia qualquer ficha; pessoa/canal, só os destinatários abrangidos.
  const objections = await objectionsFor(env, actor.tenant_id, companyId);
  const companyBlock = restrictionReasons(objections);
  if (companyBlock.length) fail(409, companyBlock.some((r) => r.startsWith("objection_review")) ? "objection_review" : "contact_objection", `Ficha bloqueada: ${companyBlock.map((r) => REASON_LABEL[r] ?? r).join("; ")}. ${NEXT_ACTION}`);
  const openclaw = await s(env, "SELECT retired_in_openclaw FROM openclaw_transfers WHERE tenant_id=? AND company_id=?", actor.tenant_id, companyId).first();
  if (openclaw && !openclaw.retired_in_openclaw) fail(409, "openclaw_active", "Empresa ainda ativa no OpenClaw: registre a retirada antes (R25.3).");
  const profile = await s(
    env,
    "SELECT * FROM buyer_profiles WHERE tenant_id=? AND company_id=? AND product_id IN (SELECT id FROM products WHERE tenant_id=? AND commodity=?) ORDER BY unit_key='' DESC, updated_at DESC LIMIT 1",
    actor.tenant_id, companyId, actor.tenant_id, p.commodity,
  ).first();
  const gate = canHaveFicha(profile);
  if (!gate.ok) fail(422, "ficha_not_allowed", gate.reason);
  const params = await parameters(env, actor.tenant_id);
  // Fuso é do destinatário (regra de 2026-09-25); o do mercado só fica no retrato da ficha como referência.
  const timezone = c.market === "national" ? params["send_timezone:national"] ?? null : null;
  if (!env.EAG_POSTAL_ADDRESS) fail(422, "postal_address_missing", "Configure EAG_POSTAL_ADDRESS: o endereço físico vai em todo e-mail (R19.13).");
  if (!Array.isArray(contactIds) || !contactIds.length || contactIds.length > 5) fail(422, "invalid_recipients", "Informe de 1 a 5 destinatários.");
  const recipients = [];
  for (const id of [...new Set(contactIds)]) {
    const ct = await s(env, "SELECT * FROM contacts WHERE tenant_id=? AND id=? AND company_id=?", actor.tenant_id, str(id, "contato", 80), companyId).first();
    if (!ct) fail(422, "invalid_recipients", "Contato não pertence à empresa.");
    const rr = objections.length ? restrictionReasons(objections, await contactSubject(env, actor.tenant_id, companyId, ct)) : [];
    if (rr.length) fail(409, rr.some((r) => r.startsWith("objection_review")) ? "objection_review" : "contact_objection", `Destinatário bloqueado: ${rr.map((r) => REASON_LABEL[r] ?? r).join("; ")}.`);
    if (purpose === "identify_buyer" && ct.contact_kind !== "company_channel") fail(422, "recipient_not_channel", "A ficha de identificação vai ao canal geral publicado da empresa, não a uma pessoa.");
    if (purpose === "meeting" && ct.contact_kind === "company_channel") fail(422, "recipient_is_channel", "Canal geral da empresa não é decisor: use a ficha de identificação do responsável.");
    if (purpose === "meeting" && !ROLES.includes(ct.prospect_role)) fail(422, "recipient_role", "Destinatário precisa ser decisor, decisor provisório ou influenciador (PV8).");
    // Papel registrado só para outra commodity não vale para esta (nada é propagado entre produtos).
    if (purpose === "meeting") {
      const links = (await s(env, "SELECT cp.product_id,p.commodity,COALESCE(p.display_name,p.variant_name) label FROM contact_products cp JOIN products p ON p.id=cp.product_id WHERE cp.tenant_id=? AND cp.contact_id=?", actor.tenant_id, ct.id).all()).results;
      if (links.length && !links.some((l) => l.commodity === p.commodity)) fail(422, "recipient_other_product", `O destinatário responde por ${links.map((l) => l.label).join(", ")}; o papel não vale para ${p.variant_name}. Registre o vínculo dele com este produto, com a fonte, antes.`);
    }
    const [fullName, jobTitle, email, linkedin] = await Promise.all(
      ["full_name", "job_title", "email", "linkedin_url"].map((k) => decryptPii(ct[`${k}_encrypted`], env)),
    );
    if (!email) fail(422, "recipient_without_email", "Destinatário sem e-mail: comece pela ligação Level 0.");
    if (await isSuppressed(env, actor.tenant_id, "email", email)) fail(409, "recipient_suppressed", "Destinatário em supressão (R2.1.2).");
    if (c.market === "international" && !ct.timezone) fail(422, "timezone_pending", "Fuso do destinatário pendente (R18.6).");
    recipients.push({
      contactId: ct.id, role: ct.prospect_role, kind: ct.contact_kind, fullName, jobTitle, sourceLabel: ct.source_label, linkedin: !!linkedin,
      relationshipNote: ct.relationship_note, emailHash: ct.email_hash, recipientHash: await recipientHash(env, actor.tenant_id, email), timezone: ct.timezone || null,
      // A-ID11: tipo e URL da fonte cadastrados decidem a frase de origem do rodapé (nunca o rótulo livre).
      sourceKind: ct.source_kind ?? null, sourceUrl: ct.source_url ?? null,
    });
  }
  if (purpose === "meeting" && !recipients.some((r) => r.role !== "influencer")) fail(422, "decision_maker_required", "A ficha precisa de um decisor (PV8).");
  const decl = (
    await s(env, "SELECT id,kind,value_bool,text FROM campaign_declarations WHERE campaign_id=? AND status='approved' AND (review_due_at IS NULL OR review_due_at>?) ORDER BY approved_at", c.id, now()).all()
  ).results;
  const declarations = {
    volumeAvailable: decl.find((d) => d.kind === "volume_available")?.value_bool === 1 ? true : null,
    socialProof: decl.find((d) => d.kind === "social_proof")?.text || null,
  };
  const others = (
    await s(env, "SELECT DISTINCT group_name,variant_name,commodity FROM products WHERE tenant_id=? AND commodity<>?", actor.tenant_id, p.commodity).all()
  ).results.map(c.language === "en" ? commodityDisplayEn : commodityDisplay).filter(Boolean);
  // Idioma (R28.20, 2026-10-14): a ficha de identificação usa o idioma do país da empresa cadastrada (origem do país:
  // regra vigente até a decisão L4, pendente). Nunca nome ou domínio; sem idioma definido (L1 pendente), nada é gerado.
  // Ficha de reunião continua com o idioma da campanha (fora deste escopo).
  let language = c.language;
  let languageBasis = null;
  if (purpose === "identify_buyer") {
    const rule = languageForCountry(company.country_code);
    if (!rule.language)
      fail(422, rule.reason === "l1_pending" ? "language_pending_l1" : "language_country_missing", rule.reason === "l1_pending"
        ? `País ${company.country_code}: idioma pendente da decisão L1 (casos geográficos da América Latina). Nenhuma ficha é gerada até a decisão.`
        : "Empresa sem país cadastrado: o idioma da ficha não pode ser definido.");
    if (opts.language && opts.language !== rule.language)
      fail(422, "language_by_country", `O idioma da ficha vem do país da empresa (${company.country_code} → ${rule.language}); não é escolhido à mão.`);
    language = rule.language;
    languageBasis = { country: company.country_code, source: "empresa cadastrada (L4 pendente)", rule: "R28.20" };
  }
  const translationApproved = params[`templates_en_approved:${TEMPLATES_EN_VERSION}`]?.enabled === true;
  // A-ID10: modelos de identificação em espanhol e inglês só valem com a aprovação expressa de Rogério (parâmetro).
  const identTemplatesApproved = params[`ident_templates_approved:${IDENT_VERSION[language]}`]?.enabled === true;
  return { campaign: c, product: p, company, profile, gate, timezone, recipients, declarations, declarationIds: decl.map((d) => d.id), others: [...new Set(others)], language, languageBasis, translationApproved, identTemplatesApproved, purpose };
}

// Monta a versão: gera, revisa, cifra e calcula os hashes. Edições manuais substituem textos antes da revisão.
async function buildVersion(env, actor, fichaId, versionNo, ctx, edits = []) {
  const versionId = crypto.randomUUID();
  const urls = new Map();
  for (const r of ctx.recipients) urls.set(r.contactId, await unsubUrl(env, versionId, r.contactId));
  // Idioma da campanha (PV12, R28.15): inglês pelo modelo traduzido; português para o nacional e países lusófonos.
  const en = ctx.language === "en";
  const ident = ctx.purpose === "identify_buyer";
  const commodity = ctx.language === "de" ? commodityDisplayDe(ctx.product) : ctx.language === "es" ? commodityDisplayEs(ctx.product) : en ? commodityDisplayEn(ctx.product) : commodityDisplay(ctx.product);
  if (!commodity) fail(422, "commodity_name_missing", `Commodity sem nome cadastrado nos modelos (${ctx.language}).`);
  const templatesVersion = ident ? IDENT_VERSION[ctx.language] : en ? TEMPLATES_EN_VERSION : TEMPLATES_VERSION;
  const gapNote = ctx.campaign.market === "international" ? GAP_NOTE : null;
  const sig = { senderName: env.SENDER_PERSON_NAME || "Rogério Palhari", postalAddress: env.EAG_POSTAL_ADDRESS };
  const msgs = ident
    ? generateIdentification({ language: ctx.language, commodity, recipients: ctx.recipients, sig, unsub: (id) => urls.get(id), company: companyDisplayName(ctx.company) })
    : (en ? generateSequenceEn : generateSequence)({ commodity, recipients: ctx.recipients, declarations: ctx.declarations, sig, unsub: (id) => urls.get(id) });
  for (const e of edits) {
    const m = msgs.find((x) => x.contactId === e.contactId && x.channel === e.channel && x.step === e.step);
    if (!m) fail(422, "edit_target_missing", `Passo ${e.step} (${e.channel}) inexistente para o destinatário.`);
    if (e.subject !== undefined) m.subject = e.subject === null ? null : str(e.subject, "assunto", 200);
    m.body = str(e.body, "texto", 5000);
  }
  // A-ID8 (2026-10-14): variante "Bom dia" do texto que começa com "Boa tarde", gerada depois das edições, revisada e
  // aprovada junto; o envio só escolhe entre os dois textos congelados, pelo horário local do destinatário.
  for (const m of msgs) if (m.channel === "email" && m.kind === "auto_email") m.am = morningVariant(m);
  const reviewer = ident ? reviewIdentification : reviewSequence;
  const reviewCtx = {
    market: ctx.campaign.market, commodity, otherCommodities: ctx.others, declarations: ctx.declarations, companyName: companyDisplayName(ctx.company),
    recipients: ctx.recipients, postalAddress: env.EAG_POSTAL_ADDRESS, postalAddressConfirmed: postalAddressConfirmed(env), unsubUrl: (id) => urls.get(id),
    language: ctx.language, languageGapNote: gapNote, translationApproved: ctx.translationApproved, templatesVersion,
    identTemplateDraft: ident && IDENT_DRAFT_LANGUAGES.has(ctx.language) && !ctx.identTemplatesApproved,
  };
  let review = reviewer(msgs, reviewCtx);
  if (msgs.some((m) => m.am)) {
    const am = reviewer(msgs.map((m) => (m.am ? { ...m, body: m.am.body, html: m.am.html } : m)), reviewCtx);
    // Só o que falha apenas na variante entra a mais (o que já falha no texto principal não se repete).
    const same = (a, b) => a.id === b.id && a.step === b.step && a.contactId === b.contactId;
    const extra = am.findings.filter((x) => !x.ok && !review.findings.some((y) => !y.ok && same(x, y))).map((x) => ({ ...x, detail: `Variante "Bom dia": ${x.detail}` }));
    review = { ...review, ok: review.ok && am.ok, findings: [...review.findings, ...extra] };
  }
  const snapshot = JSON.stringify({
    companyId: ctx.company.id, campaignId: ctx.campaign.id, campaignVersion: ctx.campaign.version,
    productId: ctx.product.id, commodity: ctx.product.commodity, profileId: ctx.profile?.id ?? null,
    icpStatus: ctx.profile?.icp_status ?? null, fichaNote: [ctx.gate.note, gapNote].filter(Boolean).join(" ") || null, timezone: ctx.timezone, language: ctx.language, languageBasis: ctx.languageBasis, purpose: ctx.purpose,
    declarationIds: ctx.declarationIds,
    recipients: ctx.recipients.map((r) => ({ contactId: r.contactId, role: r.role, emailHash: r.emailHash, recipientHash: r.recipientHash, timezone: r.timezone, targetFlag: contactTargetFlag(r.jobTitle, r.relationshipNote) })),
    skill: SKILL_SHA256, templates: templatesVersion, generator: GENERATOR_VERSION, edits: edits.length,
  });
  const statements = [
    s(
      env,
      "INSERT INTO ficha_versions(id,ficha_id,version_no,snapshot_enc,snapshot_sha256,pv_report_json,review_ok,skill_sha256,templates_version,generator_version,created_by,purpose,language) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
      versionId, fichaId, versionNo, await encryptPii(snapshot, env), await sha256(snapshot), JSON.stringify(review.findings),
      review.ok ? 1 : 0, SKILL_SHA256, templatesVersion, GENERATOR_VERSION, actor.id, ctx.purpose, ctx.language,
    ),
  ];
  for (const m of msgs)
    statements.push(
      s(
        env,
        "INSERT INTO ficha_messages(id,version_id,contact_id,channel,step_no,kind,day_offset,subject_enc,body_enc,message_sha256,body_html_enc,body_am_enc,body_html_am_enc,message_am_sha256) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        crypto.randomUUID(), versionId, m.contactId, m.channel, m.step, m.kind, m.day,
        m.subject == null ? null : await encryptPii(m.subject, env), await encryptPii(m.body, env), await messageHash(m.subject, m.body, m.html ?? null), m.html ? await encryptPii(m.html, env) : null,
        m.am ? await encryptPii(m.am.body, env) : null, m.am?.html ? await encryptPii(m.am.html, env) : null, m.am ? await messageHash(m.subject, m.am.body, m.am.html ?? null) : null,
      ),
    );
  return { versionId, review, statements };
}

export async function createFicha(request, env, actor, rid) {
  requireRole(actor, WRITE_ROLES);
  const i = await bodyJson(request);
  const companyId = str(i.companyId, "empresa", 80),
    campaignId = str(i.campaignId, "campanha", 80);
  const existing = await s(env, "SELECT id FROM fichas WHERE tenant_id=? AND company_id=? AND campaign_id=?", actor.tenant_id, companyId, campaignId).first();
  if (existing) fail(409, "ficha_exists", "Já existe ficha desta empresa nesta campanha.", { id: existing.id });
  const ctx = await context(env, actor, companyId, campaignId, i.recipients, { purpose: i.purpose, language: i.language });
  const id = crypto.randomUUID();
  const v = await buildVersion(env, actor, id, 1, ctx);
  await commit(env, [
    s(env, "INSERT INTO fichas(id,tenant_id,company_id,campaign_id,status,created_by) VALUES (?,?,?,?,?,?)", id, actor.tenant_id, companyId, campaignId, "in_approval", actor.id),
    ...v.statements,
    auditStatement(env, actor, rid, "ficha.created", "ficha", id, { version: 1, reviewOk: v.review.ok, recipients: ctx.recipients.length, purpose: ctx.purpose, language: ctx.language }),
  ]);
  return { id, version: 1, purpose: ctx.purpose, language: ctx.language, reviewOk: v.review.ok, findings: v.review.findings.filter((x) => !x.ok) };
}

// Nova versão (edição de texto, troca de destinatários ou regeneração após mudança comercial).
// A anterior fica marcada como substituída; aprovações dela são invalidadas; envios não aceitos dela são substituídos.
export async function newVersion(request, env, actor, rid, id) {
  requireRole(actor, WRITE_ROLES);
  const f = await fichaRow(env, actor, id),
    i = await bodyJson(request);
  if (i.expectedRowVersion !== f.row_version) fail(409, "edit_conflict", "Ficha alterada por outra pessoa. Recarregue.");
  if (f.status === "discarded") fail(409, "ficha_discarded", "Ficha descartada.");
  const prev = await currentVersion(env, f);
  const prevSnap = JSON.parse(await decryptPii(prev.snapshot_enc, env));
  const contactIds = i.recipients ?? prevSnap.recipients.map((r) => r.contactId);
  const edits = Array.isArray(i.edits)
    ? i.edits.map((e) => ({ contactId: str(e.contactId, "contato", 80), channel: oneOf(e.channel, ["email", "call", "linkedin"], "canal"), step: e.step, subject: e.subject, body: e.body }))
    : [];
  // Finalidade e idioma continuam os da versão anterior, salvo pedido explícito (ex.: responsável identificado → reunião).
  const ctx = await context(env, actor, f.company_id, f.campaign_id, contactIds, { purpose: i.purpose ?? prev.purpose, language: i.language ?? (prev.purpose === "identify_buyer" ? prev.language : undefined) });
  const v = await buildVersion(env, actor, id, f.current_version + 1, ctx, edits);
  const at = now();
  await commit(env, [
    s(env, "UPDATE fichas SET current_version=current_version+1,status='in_approval',row_version=CASE WHEN row_version=? THEN row_version+1 ELSE -1 END,updated_at=? WHERE id=?", f.row_version, at, id),
    s(env, "UPDATE ficha_versions SET superseded_at=? WHERE id=?", at, prev.id),
    ...v.statements,
    s(env, "UPDATE ficha_approvals SET status='invalidated',invalidated_at=?,invalidated_reason='nova versão da ficha' WHERE version_id=? AND status='approved'", at, prev.id),
    s(env, "UPDATE send_outbox SET status='superseded',updated_at=? WHERE ficha_id=? AND status IN ('pending','blocked','waiting_sequence','temp_failed')", at, id),
    auditStatement(env, actor, rid, "ficha.version_created", "ficha", id, { version: f.current_version + 1, edits: edits.length, reviewOk: v.review.ok }),
  ]);
  return { id, version: f.current_version + 1, reviewOk: v.review.ok, findings: v.review.findings.filter((x) => !x.ok) };
}

export async function getFicha(env, actor, id) {
  const f = await fichaRow(env, actor, id);
  const v = await currentVersion(env, f);
  const [msgs, approvals, outbox] = await env.DB.batch([
    s(env, "SELECT * FROM ficha_messages WHERE version_id=? ORDER BY contact_id,day_offset,step_no", v.id),
    s(env, "SELECT * FROM ficha_approvals WHERE version_id=? ORDER BY approved_at", v.id),
    s(env, "SELECT id,contact_id,channel,step_no,planned_date,status,block_reason,accepted_at FROM send_outbox WHERE ficha_id=? ORDER BY planned_date,step_no", id),
  ]);
  const messages = [];
  for (const m of msgs.results)
    messages.push({
      id: m.id, contactId: m.contact_id, channel: m.channel, step: m.step_no, kind: m.kind, day: m.day_offset,
      subject: await decryptPii(m.subject_enc, env), body: await decryptPii(m.body_enc, env), html: m.body_html_enc ? await decryptPii(m.body_html_enc, env) : null, sha256: m.message_sha256,
      // Variante "Bom dia" (A-ID8): sai antes das 12:00 no fuso do destinatário; aprovada junto com o texto principal.
      morning: m.body_am_enc ? { body: await decryptPii(m.body_am_enc, env), html: m.body_html_am_enc ? await decryptPii(m.body_html_am_enc, env) : null, sha256: m.message_am_sha256 } : null,
    });
  const groups = {};
  for (const m of messages) (groups[`${m.contactId}|${m.channel}`] ||= []).push(m);
  const toApprove = [];
  for (const [key, list] of Object.entries(groups)) {
    const [contactId, channel] = key.split("|");
    toApprove.push({ contactId, channel, messagesSha256: await approvalHash(list.sort((a, b) => a.step - b.step).map((m) => approvalItem(m.sha256, m.morning?.sha256))) });
  }
  // D5-a: cópia interna configurada (endereço fixo do parâmetro) e estado da cópia de cada passo aceito.
  const copyCfg = copyConfig(await parameters(env, actor.tenant_id));
  const copies = await copiesFor(env, actor.tenant_id, outbox.results.map((o) => o.id));
  for (const o of outbox.results) o.copy = copies.get(o.id) ? { status: copies.get(o.id).status, evidence: copies.get(o.id).evidence, acceptedAt: copies.get(o.id).accepted_at } : null;
  return {
    ficha: f,
    internalCopy: copyCfg.enabled ? { enabled: true, address: copyCfg.address, contractRef: copyCfg.contractRef } : { enabled: false },
    version: { no: v.version_no, id: v.id, purpose: v.purpose, language: v.language, reviewOk: !!v.review_ok, findings: JSON.parse(v.pv_report_json), skill: v.skill_sha256, templates: v.templates_version, generator: v.generator_version, snapshot: JSON.parse(await decryptPii(v.snapshot_enc, env)) },
    messages, approvals: approvals.results, toApprove, outbox: outbox.results,
    approvalGates: await approvalGates(env, actor, f, v, toApprove, msgs.results),
  };
}

const nextMonday = (at) => {
  const d = new Date(`${at.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + (((8 - d.getUTCDay()) % 7) || 7));
  return d.toISOString().slice(0, 10);
};
const addDays = (day, n) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// Aprovação de um destinatário em um canal da versão corrente (R18.1, R9.2). Idempotente.
export async function approve(request, env, actor, rid, id) {
  requireRole(actor, APPROVER_ROLES);
  const f = await fichaRow(env, actor, id),
    i = await bodyJson(request);
  const v = await currentVersion(env, f);
  if (i.versionNo !== v.version_no) fail(409, "version_changed", "A ficha tem versão mais nova. Revise antes de aprovar.");
  if (!v.review_ok) fail(409, "review_failed", "O revisor PV encontrou violações; corrija antes de aprovar (R17.3).");
  // O revisor rodou na criação da versão; a confirmação do endereço é conferida de novo aqui (pode ter mudado depois).
  if (!postalAddressConfirmed(env)) fail(409, "postal_address_unconfirmed", ADDRESS_PENDING);
  if (["discarded", "deferred"].includes(f.status)) fail(409, "ficha_not_open", "Ficha adiada ou descartada.");
  const contactId = str(i.contactId, "contato", 80),
    channel = oneOf(i.channel, ["email", "call", "linkedin"], "canal");
  const list = (
    await s(env, "SELECT * FROM ficha_messages WHERE version_id=? AND contact_id=? AND channel=? ORDER BY step_no", v.id, contactId, channel).all()
  ).results;
  if (!list.length) fail(422, "nothing_to_approve", "Nada a aprovar para este destinatário neste canal.");
  // Texto purgado por exclusão de dados pessoais (R23.5) nunca volta a ser aprovado.
  if (list.some((m) => m.purged_at)) fail(409, "personal_data_deleted", "Dados pessoais deste destinatário foram excluídos: o texto não pode ser aprovado.");
  if (!(await erasuresConsistent(env, actor.tenant_id))) fail(409, "erasure_reapply_required", "O banco foi restaurado para antes de uma exclusão: reaplique as exclusões antes de aprovar.");
  // Versão gerada com outro endereço (antes da confirmação ou de uma troca) não é aprovada: gere nova versão.
  for (const m of list.filter((x) => x.kind === "auto_email"))
    if (!(await decryptPii(m.body_enc, env)).includes(env.EAG_POSTAL_ADDRESS_CONFIRMED))
      fail(409, "postal_address_outdated", "A versão foi gerada com um endereço diferente do confirmado por Rogério. Gere nova versão da ficha (R19.13).");
  // R18.6: destinatário sem fuso confirmado não é aprovado (e o pré-envio também segura, se o fuso for apagado depois).
  const recipient = await s(env, "SELECT timezone FROM contacts WHERE tenant_id=? AND id=?", actor.tenant_id, contactId).first();
  if (!recipient?.timezone) fail(409, "timezone_pending", "Confirme o fuso do destinatário antes de aprovar (R18.6).");
  const agg = await approvalHash(list.map((m) => approvalItem(m.message_sha256, m.message_am_sha256)));
  if (i.messagesSha256 !== agg) fail(409, "content_changed", "O conteúdo aprovado não confere com o atual. Recarregue a ficha.");
  const campaign = await s(env, "SELECT * FROM campaigns WHERE id=?", f.campaign_id).first();
  if (campaign.status !== "active") fail(409, "campaign_not_active", "Ative a campanha antes de aprovar.");
  if (campaign.market === "international") {
    // Internacional só aprova depois da liberação registrada por Rogério (Plano 3 T12); a ausência do parâmetro não libera.
    const release = (await parameters(env, actor.tenant_id))["international_enabled:international"];
    if (release?.enabled !== true) fail(409, "international_not_enabled", "Fluxo internacional ainda não liberado (validação T12 pendente).");
    await internationalGate(env, actor.tenant_id, campaign);
  }
  const snap = JSON.parse(await decryptPii(v.snapshot_enc, env));
  if (snap.campaignVersion !== campaign.version) fail(409, "campaign_changed", "A campanha mudou depois desta versão: gere nova versão (R22.5).");
  if (channel === "email") {
    const ch = await s(env, "SELECT state FROM channels WHERE tenant_id=? AND channel='email'", actor.tenant_id).first();
    if (!ch || ch.state === "planned") fail(409, "channel_not_ready", "Canal de e-mail ainda planejado: libere o teste interno antes (R26.2).");
    // Trava T11 (2026-10-09): validação vigente do e-mail automático do país; só teste interno reconhecido fica de fora.
    const to = await decryptPii((await s(env, "SELECT email_encrypted FROM contacts WHERE id=?", contactId).first())?.email_encrypted, env);
    // Só um único endereço no formato de envio, e o mesmo da versão gerada (hash no retrato da versão).
    if (to && mailboxProblem(to)) fail(409, "email_address_unsupported", mailboxMessage(mailboxProblem(to)), { problem: mailboxProblem(to) });
    const listed = (snap.recipients ?? []).find((r) => r.contactId === contactId);
    if (!to || !listed?.emailHash || listed.emailHash !== (await identifierHash(env, actor.tenant_id, "email", to)) || (listed.recipientHash && listed.recipientHash !== (await recipientHash(env, actor.tenant_id, to))))
      fail(409, "recipient_changed", "O e-mail do destinatário difere do registrado nesta versão: gere nova versão.");
    // Versão gerada antes da identidade exata (A7): o retrato não comprova a caixa da parte local; nada é reescrito.
    if (!listed.recipientHash) fail(409, "recipient_unverified", "Esta versão foi gerada antes da conferência exata do destinatário: gere nova versão.");
    const co = await s(env, "SELECT country_code FROM companies WHERE id=?", f.company_id).first();
    if (!internalTestException(env, ch.state, to) && !(await emailT11Cleared(env, actor.tenant_id, co?.country_code)))
      fail(409, "t11_pending", `Validação T11 do e-mail automático (${String(co?.country_code || "?").toLowerCase()}_email_automatic) ausente ou revogada: o registro é do Administrador, com evidências.`);
  }
  const existing = await s(env, "SELECT * FROM ficha_approvals WHERE version_id=? AND contact_id=? AND channel=?", v.id, contactId, channel).first();
  if (existing?.status === "approved") return { approvalId: existing.id, idempotent: true };
  if (existing) fail(409, "approval_invalidated", "Aprovação invalidada nesta versão: gere nova versão.");
  const at = now();
  const approvalId = crypto.randomUUID();
  // Datas da sequência valem no fuso CONFIRMADO do destinatário (regra de 2026-09-25, a mesma do pré-envio: planned_date ×
  // localDate(agora, fuso do contato)). "Hoje" é o dia dele, não o dia UTC: à noite no Brasil o UTC já virou o dia.
  const today = localDate(at, recipient.timezone);
  const start = i.startDate ? str(i.startDate, "início", 10) : nextMonday(today);
  const real = /^\d{4}-\d{2}-\d{2}$/.test(start) && !Number.isNaN(Date.parse(`${start}T00:00:00Z`)) && new Date(`${start}T00:00:00Z`).toISOString().slice(0, 10) === start;
  if (!real || start < today)
    fail(422, "invalid_start", `Início a partir de hoje no fuso do destinatário (${today}, ${recipient.timezone}), no formato AAAA-MM-DD.`);
  const contact = await s(env, "SELECT email_hash FROM contacts WHERE id=?", contactId).first();
  const statements = [
    s(env, "INSERT INTO ficha_approvals(id,version_id,contact_id,channel,messages_sha256,approved_by,approved_at) VALUES (?,?,?,?,?,?,?)", approvalId, v.id, contactId, channel, agg, actor.id, at),
  ];
  if (channel === "email") {
    // Uma sequência ativa por endereço (R19.8): outra ficha em andamento para o mesmo e-mail → espera.
    const busy = await s(
      env,
      "SELECT 1 FROM send_outbox WHERE tenant_id=? AND email_hash=? AND ficha_id<>? AND status IN ('pending','leased','waiting_sequence','temp_failed','indeterminate') LIMIT 1",
      actor.tenant_id, contact.email_hash, id,
    ).first();
    for (const m of list.filter((x) => x.kind === "auto_email"))
      statements.push(
        s(
          env,
          `INSERT INTO send_outbox(id,tenant_id,ficha_id,message_row_id,approval_id,company_id,commodity,contact_id,email_hash,channel,step_no,planned_date,status,message_sha256,message_am_sha256)
           VALUES (?,?,?,?,?,?,?,?,?,'email',?,?,?,?,?)
           ON CONFLICT(ficha_id,contact_id,channel,step_no) DO UPDATE SET message_row_id=excluded.message_row_id,approval_id=excluded.approval_id,planned_date=excluded.planned_date,status=excluded.status,block_reason=NULL,message_sha256=excluded.message_sha256,message_am_sha256=excluded.message_am_sha256,greeting_variant=NULL,attempts=0,updated_at=excluded.updated_at
           WHERE send_outbox.status='superseded'`,
          crypto.randomUUID(), actor.tenant_id, id, m.id, approvalId, f.company_id, snap.commodity, contactId, contact.email_hash,
          m.step_no, addDays(start, m.day_offset), busy ? "waiting_sequence" : "pending", m.message_sha256, m.message_am_sha256 ?? null,
        ),
      );
  }
  if (channel !== "email") {
    const plain = [];
    // Roteiro tem o nome do contato: vai cifrado para a tarefa (marcado "enc:"), decifrado só na listagem autenticada.
    for (const m of list) plain.push({ ...m, body: `enc:${m.body_enc}` });
    // Ligação: número do destinatário com a fonte; sem número ou com divergência, a tarefa nasce pendente (R28.18).
    const phone = channel === "call" ? await recipientPhone(env, actor.tenant_id, contactId) : null;
    const phoneSuspended = await phoneSuppressed(env, actor.tenant_id, phone?.hash);
    statements.push(
      ...manualTaskStatements(env, { tenant: actor.tenant_id, ficha: f, contactId, commodity: snap.commodity, owner: f.created_by, start, messages: plain, addDays, phone, phoneSuspended }),
    );
  }
  statements.push(
    auditStatement(env, actor, rid, "ficha.approved", "ficha", id, { version: v.version_no, contactId, channel, messagesSha256: agg, start }),
  );
  await commit(env, statements);
  // Ficha aprovada quando todos os destinatários × canais da versão estão aprovados; o pipeline da empresa não muda (AT39).
  const pending = await s(
    env,
    "SELECT COUNT(*) n FROM (SELECT DISTINCT contact_id,channel FROM ficha_messages WHERE version_id=?) m WHERE NOT EXISTS (SELECT 1 FROM ficha_approvals a WHERE a.version_id=? AND a.contact_id=m.contact_id AND a.channel=m.channel AND a.status='approved')",
    v.id, v.id,
  ).first();
  if (!pending.n) await s(env, "UPDATE fichas SET status='approved',updated_at=? WHERE id=? AND status='in_approval'", at, id).run();
  return { approvalId, start, remaining: pending.n };
}

export async function setStatus(request, env, actor, rid, id, status) {
  requireRole(actor, status === "discarded" ? APPROVER_ROLES : WRITE_ROLES);
  const f = await fichaRow(env, actor, id),
    i = await bodyJson(request);
  const reason = str(i.reason, "motivo", 500);
  if (reason.length < 5) fail(422, "reason_required", "Descreva o motivo (R18.2).");
  if (f.status === "discarded") fail(409, "ficha_discarded", "Ficha já descartada.");
  const at = now();
  await commit(env, [
    s(env, "UPDATE fichas SET status=?,status_reason=?,row_version=row_version+1,updated_at=? WHERE id=?", status, reason, at, id),
    s(env, "UPDATE send_outbox SET status='cancelled',block_reason=?,updated_at=? WHERE ficha_id=? AND status IN ('pending','blocked','waiting_sequence','temp_failed')", `ficha ${status === "discarded" ? "descartada" : "adiada"}`, at, id),
    auditStatement(env, actor, rid, `ficha.${status}`, "ficha", id, { reason }),
  ]);
  return { id, status };
}

// Mudança comercial invalida aprovações vigentes e bloqueia envios ainda não aceitos (errata; R22.5).
export function invalidationStatements(env, { campaignId, contactId }, reason) {
  const at = now();
  const scope = campaignId
    ? ["version_id IN (SELECT v.id FROM ficha_versions v JOIN fichas f ON f.id=v.ficha_id WHERE f.campaign_id=? AND v.superseded_at IS NULL)", campaignId]
    : ["contact_id=?", contactId];
  return [
    s(env, `UPDATE ficha_approvals SET status='invalidated',invalidated_at=?,invalidated_reason=? WHERE status='approved' AND ${scope[0]}`, at, reason, scope[1]),
    s(
      env,
      `UPDATE send_outbox SET status='blocked',block_reason='approval_invalidated',updated_at=? WHERE status IN ('pending','waiting_sequence','temp_failed') AND approval_id IN (SELECT id FROM ficha_approvals WHERE status='invalidated' AND invalidated_at=?)`,
      at, at,
    ),
  ];
}

// Tudo o que approve() confere, na mesma ordem, para a ficha mostrar os bloqueios antes do clique; o servidor confere de
// novo ao aprovar. "send" lista o que o pré-envio ainda exige depois da aprovação (não impede aprovar).
export async function approvalGates(env, actor, f, v, toApprove, messageRows) {
  const gates = [];
  const add = (id, label, ok, why) => gates.push({ id, label, ok: !!ok, why: ok ? null : why });
  add("review", "Revisor PV sem violações", v.review_ok, "Corrija os textos e gere nova versão (R17.3).");
  add("postal", "Endereço físico confirmado (R19.13)", postalAddressConfirmed(env), ADDRESS_PENDING);
  add("open", "Ficha aberta", !["discarded", "deferred"].includes(f.status), "Ficha adiada ou descartada.");
  const campaign = await s(env, "SELECT * FROM campaigns WHERE id=?", f.campaign_id).first();
  add("campaign_active", "Campanha ativa", campaign?.status === "active", `Campanha "${campaign?.name ?? "—"}" em ${campaign?.status ?? "—"}: ativar é decisão de Rogério.`);
  if (campaign?.market === "international") {
    const release = (await parameters(env, actor.tenant_id))["international_enabled:international"];
    add("international", "Fluxo internacional liberado (P3-T12)", release?.enabled === true, "Liberação internacional ainda não registrada (validação P3-T12).");
    let why = null;
    try {
      await internationalGate(env, actor.tenant_id, campaign);
    } catch (e) {
      why = e.message || "Seleção ou validação comercial pendente.";
    }
    add("selection", "Seleção do país e validação comercial da commodity", !why, why);
  }
  const snap = JSON.parse(await decryptPii(v.snapshot_enc, env));
  add("campaign_version", "Campanha sem mudança desde esta versão", campaign && snap.campaignVersion === campaign.version, "A campanha mudou: gere nova versão da ficha (R22.5).");
  if (toApprove.some((g) => g.channel === "email")) {
    const ch = await s(env, "SELECT state FROM channels WHERE tenant_id=? AND channel='email'", actor.tenant_id).first();
    add("channel", "Canal de e-mail liberado (R26.2)", ch && ch.state !== "planned", "Canal de e-mail ainda planejado: a liberação é decisão de Rogério.");
    // Trava T11 (2026-10-09): exceção só se TODOS os destinatários de e-mail forem teste interno reconhecido.
    const co = await s(env, "SELECT country_code FROM companies WHERE id=?", f.company_id).first();
    const emails = [];
    for (const g of toApprove.filter((x) => x.channel === "email"))
      emails.push(await decryptPii((await s(env, "SELECT email_encrypted FROM contacts WHERE id=?", g.contactId).first())?.email_encrypted, env));
    const internal = emails.length > 0 && emails.every((e) => internalTestException(env, ch?.state, e));
    const scope = `${String(co?.country_code || "?").toLowerCase()}_email_automatic`;
    add("t11", `Validação T11 vigente (${scope})`, internal || (await emailT11Cleared(env, actor.tenant_id, co?.country_code)), `Sem validação T11 vigente para ${scope}: registro do Administrador, com evidências.`);
  }
  add("erasure", "Exclusões de dados reaplicadas após restauração", await erasuresConsistent(env, actor.tenant_id), "O banco voltou para antes de uma exclusão: reaplique as exclusões.");
  const compliance = await complianceStatus(env, actor.tenant_id, f.company_id);
  const validationDays = (await parameters(env, actor.tenant_id))["email_validation_max_age_days:email"];
  const at = now();
  const recipients = [];
  for (const contactId of [...new Set(toApprove.map((g) => g.contactId))]) {
    const c = await s(env, "SELECT timezone,email_validation,email_validated_at,email_validation_expires_at FROM contacts WHERE tenant_id=? AND id=?", actor.tenant_id, contactId).first();
    const purged = messageRows.some((m) => m.contact_id === contactId && m.purged_at);
    const approve = [];
    const addR = (id, label, ok, why) => approve.push({ id, label, ok: !!ok, why: ok ? null : why });
    addR("purged", "Dados do destinatário não excluídos", !purged, "Dados pessoais excluídos: este texto não pode ser aprovado.");
    addR("timezone", "Fuso do destinatário confirmado (R18.6)", c?.timezone, "Confirme o fuso no cadastro do contato.");
    const send = [];
    const addS = (id, label, ok, why) => send.push({ id, label, ok: !!ok, why: ok ? null : why });
    if (toApprove.some((g) => g.contactId === contactId && g.channel === "email")) {
      // Mesma regra do pré-envio (sending.js): vencimento gravado ou data da validação + parâmetro aprovado.
      const expires =
        c?.email_validation_expires_at ||
        (c?.email_validated_at && Number.isInteger(validationDays) ? new Date(Date.parse(c.email_validated_at) + validationDays * 86400000).toISOString() : null);
      addS(
        "email_valid",
        "E-mail validado e dentro da validade",
        c?.email_validation === "valid" && expires && expires > at,
        c?.email_validation !== "valid" ? `Validação: ${c?.email_validation ?? "não feita"}.` : expires ? `Validade venceu em ${expires.slice(0, 10)}.` : "Validação sem data de vencimento.",
      );
    }
    addS("compliance", "Triagem de sanções em dia", compliance.status === "clear", compliance.status === "unavailable" ? "Triagem ausente ou vencida (listas ou empresa)." : `Triagem: ${compliance.status}.`);
    recipients.push({ contactId, timezone: c?.timezone ?? null, approve, send });
  }
  const pending = gates.filter((g) => !g.ok).length + recipients.reduce((n, r) => n + r.approve.filter((g) => !g.ok).length, 0);
  return { gates, recipients, canApprove: pending === 0 };
}
