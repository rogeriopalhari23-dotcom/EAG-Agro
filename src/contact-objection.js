// Oposição declarada ao uso comercial de dados ou ao recebimento de contato comercial (2026-10-27). Regra fixa, sem
// LLM, por FRASE, igual para qualquer país, nos idiomas do leitor (de, en, pt, es, it, fr, nl):
//   - só conta a declaração da PRÓPRIA empresa (ou das pessoas que ela cita): sujeito "wir", "der Anbieter", "we",
//     "nosotros"… ou forma impessoal de proibição ("ist nicht erwünscht", "is prohibited", "queda prohibido");
//   - exige verbo de oposição/proibição E objeto comercial (publicidade, contato comercial, uso comercial dos dados);
//   - palavra isolada não basta; menção ao DIREITO de se opor ("Sie haben das Recht, Widerspruch einzulegen"),
//     descadastro de newsletter, direitos autorais e a própria empresa dizendo que não vende dados NÃO são oposição;
//   - sujeito de terceiro (visitante, Google, outro site) ou frase incompleta com objeto comercial → revisão;
//   - condições expressas ("es sei denn", "unless", "salvo") ficam registradas; consentimento ou relação comercial
//     nunca são presumidos.
// Resultado é interpretação operacional automatizada, não parecer jurídico.

// Frases (a mesma divisão do leitor de pessoas: por ponto, linha ou separador).
const sentences = (text) => String(text ?? "").replace(/\s+/g, " ").split(/(?<=[.!?;])\s+(?=\p{Lu})|\s[|•·]\s/u).map((x) => x.trim()).filter((x) => x.split(" ").length >= 6);

// Objeto: atividade comercial restringida.
const ADVERTISING = /\b(werb\w*|reklame|advertis\w*|marketing|promotion\w*|publicidad\w*|publicidade|propaganda|pubblicit\w*|publicit\w*|reclame|spam|unsolicited|unverlangt\w*|unaufgefordert\w*|no solicitad\w*|não solicitad\w*|non richiest\w*|non sollicit\w*|ongevraagd\w*|kaltakquise|cold (call|email)\w*)\b/i;
const COMMERCIAL_CONTACT = /\b(gewerblich\w*|kommerziell\w*|commercial\w*|comerciais|comercial\w*|commerciale|commerciali|commerciaux|commerciële|commerciel\w*|akquise|prospect\w*|prospecção|prospección|prospezione|acquisition)\b/i;
const DATA_USE = /\b(verwendung|nutzung|weitergabe|verarbeitung|use|usage|processing|disclosure|uso|utilización|utilização|tratamento|tratamiento|utilizzo|trattamento|utilisation|traitement|gebruik)\b[^.]{0,80}\b(daten|data|dados|datos|dati|données|gegevens|kontaktdaten|contact (details|data|information)|informações de contato|datos de contacto|dati di contatto|coordonnées)\b|\b(daten|data|dados|datos|dati|données|gegevens)\b[^.]{0,40}\b(verwendung|nutzung|weitergabe|use|uso|utilizzo|utilisation|gebruik)\b/i;
const CONTACT_DATA = /\b(kontaktdaten|kontaktangaben|contact (details|data|information)|dados de contato|datos de contacto|dati di contatto|coordonnées|contactgegevens)\b/i;
const CONTACT_DATA_GLOBAL = new RegExp(CONTACT_DATA.source, "gi");
const GENERAL_DATA = /\b(daten|data|dados|datos|dati|données|gegevens)\b/i;
// Verbo de oposição ou proibição (com a própria empresa como sujeito, ou impessoal).
const OBJECT_VERB = /\b(w(ü|ue)nsch\w* keine|m(ö|oe)chte\w* keine|does not wish|do not wish|does not want|no desea\w*|não desej\w*|non desider\w*|ne souhaite\w* pas|widersprech\w*|widerspricht|widersprochen|untersag\w*|nicht erw(ü|ue)nscht|unerw(ü|ue)nscht|nicht gestattet|nicht zul(ä|ae)ssig|unzul(ä|ae)ssig|verbiete\w*|verboten|object(s|ed)? to|we object|(is|are) (strictly |expressly )?(prohibited|not permitted|not allowed|forbidden|not wanted|unwanted)|do not (wish|want|consent) to|nos opomos|opomo-nos|(é|são) (expressamente )?proibid[oa]s?|não (é|são) permitid[oa]s?|não autoriza\w*|não desejamos|nos oponemos|(queda|quedan|está|están) (expresamente |terminantemente )?prohibid[oa]s?|no (se )?permit\w*|no deseamos|no autoriza\w*|ci opponiamo|(è|e|sono) (espressamente |severamente )?vietat[oaie]|non (è|e) consentit[oa]|non desideriamo|non autorizz\w*|nous nous opposons|(est|sont) (strictement |expressément )?interdit\w*|n'est pas autoris\w*|ne souhaitons pas|maken bezwaar|(is|zijn) niet toegestaan|verboden)\b/i;
const OWN_SUBJECT = /\b(wir|uns|der anbieter|die anbieterin|der betreiber|die betreiberin|das unternehmen|die firma|die gesellschaft|we|us|the (company|provider|operator|owner)|nós|nosotros|nuestra empresa|a empresa|la empresa|noi|la società|l'azienda|nous|la société|l'entreprise|wij|het bedrijf|alle auf dieser (website|seite|homepage) genannten personen|all (persons|people) (named|mentioned) on this (website|site)|todas as pessoas (citadas|mencionadas)|todas las personas (citadas|mencionadas)|tutte le persone (citate|menzionate)|toutes les personnes (citées|mentionnées))\b/i;
const OWN_VERB = /\b(desideriamo|autorizziamo|vogliamo|accettiamo|deseamos|queremos|autorizamos|aceptamos|desejamos|aceitamos|souhaitons|acceptons|autorisons|w(ü|ue)nschen wir|m(ö|oe)chten wir|wollen wir|willen wij|wensen wij)\b/i;
// Não é oposição exercida: direito do visitante, descadastro, direitos autorais, a empresa sobre os próprios dados.
const RIGHT_TO_OBJECT = /\b(sie haben das recht|recht auf widerspruch|widerspruchsrecht|you (have the|may) right|right to object|tem o direito|direito de oposição|tiene derecho|derecho de oposición|ha il diritto|diritto di opposizione|vous avez le droit|droit d'opposition|heeft het recht)\b|\b(sie|you|usted|ustedes|você|vocês|lei|voi|vous|u)\s+(k(ö|oe)nnen|can|may|puede\w*|pode\w*|pu(ò|o)|potete|pouvez|kunt)\b[^.]{0,100}\b(widersprech\w*|object|oponerse|opor-se|opporsi|vous opposer|bezwaar)\b/i;
const UNSUBSCRIBE = /\b(newsletter\w*|abmelden|abbestellen|unsubscribe|opt-?out|descadastr\w*|darse de baja|cancelar la suscripción|disiscriv\w*|désinscri\w*|afmelden)\b/i;
const COPYRIGHT = /\b(urheber\w*|copyright|vervielf(ä|ae)ltigung|direitos autorais|derechos de autor|diritto d'autore|droits d'auteur|auteursrecht)\b/i;
const OWN_PRACTICE = /\b(findet nicht statt|geben (wir )?(keine|nicht)|we do not (sell|share|pass)|não (vendemos|compartilhamos)|no (vendemos|compartimos)|non (vendiamo|cediamo)|nous ne (vendons|partageons))\b/i;
const THIRD_SUBJECT = /\b(der nutzer|die nutzerin|der besucher|die besucherin|the user|the visitor|o usuário|o visitante|el usuario|el visitante|l'utente|il visitatore|l'utilisateur|le visiteur|unsere kunden|kunden|kundinnen|customers|clients|clientes|clienti|partner\w*|agentur|agency|agencia|agência|agenzia|agence|lieferanten|suppliers|fornecedores|proveedores|google|facebook|meta|dritte\w*|third part(y|ies)|terceiros|terceros|terzi|tiers)\b|\b(sagt|says|said|diz|dice|dit)\b/i;
const CONDITION = /\b(es sei denn|au(ß|ss)er|sofern (nicht|kein\w*)|ohne vorherige|unless|except (where|with|if)|without (prior|our)|salvo (se|que|quando|cuando)?|a menos que|exceto|excepto|sin (el |la )?(previo|previa|consentimiento)|a meno che|senza (il )?previo|sauf|à moins que|tenzij|zonder voorafgaande)\b/i;
const WRITTEN_CONSENT = /\b(schriftlich\w* einwilligung|einwilligung|zustimmung|consent|consentimento|consentimiento|consenso|consentement|toestemming)\b/i;
const EXISTING_RELATION = /\b(gesch(ä|ae)ftsbeziehung|business relationship|relação comercial|relación comercial|rapporto commerciale|relation commerciale|zakelijke relatie)\b/i;
const LEGAL_NOTICE_CONTACTS = /\b(kontaktdaten des impressums|im impressum (genannten|ver(ö|oe)ffentlichten)|impressumsdaten|contact (details|data|information) (in|of|from) (this|the) (legal notice|imprint)|dados de contato (deste|do) aviso legal|datos de contacto (de este|del) aviso legal|dati di contatto (di questa|della) (nota legale|pagina)|coordonnées (des|de ces) mentions légales)\b/i;
const EMAIL_ONLY = /\b(e-?mail\w*|correo electrónico|posta elettronica|courriel)\b/i;
const PHONE_ONLY = /\b(telefon\w*|anruf\w*|werbeanruf\w*|phone|telephone|call(s|ing)?|telefone|teléfono|llamad\w*|telefonat\w*|téléphon\w*|appels?)\b/i;
const FAX = /\b(fax|telefax)\b/i;
const PERSON_NAMED = /(?:^|[^\p{L}])(Herr|Frau|Mr\.?|Mrs\.?|Ms\.?|Sr\.?|Sra\.?|Sig\.?|Sig\.ra|M\.|Mme)\s+(\p{Lu}[\p{Ll}'’-]+(?:\s+\p{Lu}[\p{Ll}'’-]+)?)/u;
const ALL_PERSONS = /\b(alle auf dieser (website|seite|homepage) genannten personen|all (persons|people) (named|mentioned)|todas as pessoas (citadas|mencionadas)|todas las personas (citadas|mencionadas)|tutte le persone (citate|menzionate)|toutes les personnes (citées|mentionnées)|alle (op deze website )?genoemde personen)\b/i;
const PROVIDER = /\b(der anbieter|die anbieterin|der betreiber|die betreiberin|wir|we|nós|nosotros|noi|nous|wij|the (company|provider)|la empresa|a empresa|la società|la société|het bedrijf)\b/i;

// Uma frase → oposição (status identified | review) ou null.
export function classifySentence(sn) {
  const ad = ADVERTISING.test(sn), cc = COMMERCIAL_CONTACT.test(sn), du = DATA_USE.test(sn);
  if (!ad && !cc && !du) return null; // sem objeto comercial
  if (!(ad || cc)) return null; // uso de dados sem finalidade comercial (ex.: estatística de acesso)
  const verb = OBJECT_VERB.test(sn);
  // Possibilidade de se opor (direito do visitante), descadastro, direitos autorais, prática da própria empresa: não.
  if (RIGHT_TO_OBJECT.test(sn) || COPYRIGHT.test(sn) || (UNSUBSCRIBE.test(sn) && !verb) || (OWN_PRACTICE.test(sn) && !verb)) return null;
  if (!verb) return null;
  // Pessoa citada como sujeito ("Herr Max Muster wünscht keine…") também é declaração própria, só dela.
  const namedSubject = PERSON_NAMED.exec(sn);
  const own = OWN_SUBJECT.test(sn) || OWN_VERB.test(sn) || (!!namedSubject && namedSubject.index <= 2);
  const third = THIRD_SUBJECT.test(sn) && !own;
  // Forma impessoal ("ist ausdrücklich nicht erwünscht", "is prohibited") vale como declaração da empresa no próprio site.
  const impersonal = !own && !third && /\b(ist|sind|is|are|é|são|está|están|queda|quedan|è|sono|est|sont|wordt|zijn)\b/i.test(sn);
  // Uso dos DADOS DE CONTATO para publicidade = restrição ao contato por esses canais; uso dos dados em geral (ou
  // repasse) com finalidade comercial = restrição também ao uso para prospecção.
  const contactDataOnly = CONTACT_DATA.test(sn) && !GENERAL_DATA.test(sn.replace(CONTACT_DATA_GLOBAL, " "));
  const activities = [...new Set([ad || cc ? "contact" : null, du && (cc || ad) && !contactDataOnly ? "data_use" : null].filter(Boolean))];
  const channels = LEGAL_NOTICE_CONTACTS.test(sn) ? ["legal_notice_contacts"] : EMAIL_ONLY.test(sn) && !PHONE_ONLY.test(sn) && !FAX.test(sn) ? ["email"] : PHONE_ONLY.test(sn) && !EMAIL_ONLY.test(sn) ? ["phone"] : ["all"];
  const subjects = [];
  if (ALL_PERSONS.test(sn)) subjects.push("persons_on_site");
  if (PROVIDER.test(sn) || impersonal) subjects.push("company");
  const person = PERSON_NAMED.exec(sn)?.[2] ?? null;
  if (person && !subjects.length) subjects.push("person");
  const conditions = [];
  if (CONDITION.test(sn)) {
    if (WRITTEN_CONSENT.test(sn)) conditions.push("consentimento prévio (por escrito, quando a fonte diz)");
    if (EXISTING_RELATION.test(sn)) conditions.push("relação comercial já existente");
    if (!conditions.length) conditions.push("exceção mencionada na fonte, sem tipo reconhecido (ler o trecho)");
  }
  // Terceiro (visitante, cliente, agência, outro serviço) ou sujeito indeterminado: a frase NÃO é atribuída à empresa;
  // fica registrada como dúvida para revisão, sem bloquear a empresa (revisão de 2026-10-27). Pessoa nomeada como
  // sujeito fica com ela.
  if (third || (!own && !impersonal && !(person && subjects.includes("person")))) {
    return { status: "review", activities, channels, subjects: [third ? "third_party" : "undetermined"], person: null, conditions, reason: third ? "o sujeito da frase é um terceiro (visitante, cliente, agência ou outro serviço): não é oposição da empresa; registrada como dúvida, sem bloqueio" : "sujeito da frase não identificado: dúvida registrada, sem afirmar oposição da empresa e sem bloqueio" };
  }
  return { status: "identified", activities, channels, subjects: subjects.length ? subjects : ["company"], person, conditions, reason: subjects.includes("person") && !subjects.includes("company") ? "a pessoa citada declara a oposição na própria frase" : "a própria empresa declara a oposição, com verbo de oposição/proibição e finalidade comercial na mesma frase" };
}

// Parágrafos da página (blocos de HTML), para ler as frases com o contexto em que foram publicadas.
export function paragraphsOf(html) {
  return String(html ?? "").replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<br\s*\/?>/gi, " ").replace(/<\/(p|div|li|h\d|td|tr|section|article|dd|dt)>/gi, "\n").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .split("\n").map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
}
// Página → oposições, uma por frase, lidas por parágrafo: a condição de uma frase vizinha não se perde. Sem html,
// o texto inteiro é um parágrafo.
export function detectObjections(text, { url = null, lang = null, html = null } = {}) {
  const out = [];
  for (const para of html ? paragraphsOf(html) : [String(text ?? "")]) {
    const sns = sentences(para);
    const conditional = sns.filter((x) => CONDITION.test(x) && (WRITTEN_CONSENT.test(x) || EXISTING_RELATION.test(x) || OBJECT_VERB.test(x)));
    for (const sn of sns) {
      const c = classifySentence(sn);
      if (!c) continue;
      const siblings = conditional.filter((x) => x !== sn);
      const contextConditions = siblings.length ? [...new Set(siblings.flatMap((x) => [WRITTEN_CONSENT.test(x) ? "consentimento prévio (por escrito, quando a fonte diz)" : null, EXISTING_RELATION.test(x) ? "relação comercial já existente" : null].filter(Boolean)))] : [];
      const conditionScope = c.conditions.length ? "this_sentence" : contextConditions.length ? "context_uncertain" : "none_found";
      const o = { ...c, contextConditions, conditionScope, quote: sn.slice(0, 600), url, lang };
      out.push({ ...o, summary: summaryPt(o, lang) });
    }
  }
  return out;
}

const ACTIVITY_PT = { contact: "receber publicidade ou contato comercial", data_use: "uso comercial dos dados (inclusive para prospecção)" };
const CHANNEL_PT = { all: "todos os canais", legal_notice_contacts: "os dados de contato publicados no aviso legal", email: "e-mail", phone: "telefone" };
const SUBJECT_PT = { company: "a empresa", persons_on_site: "as pessoas citadas no site", person: "a pessoa citada", third_party: "um terceiro (não a empresa)", undetermined: "sujeito não identificado" };
const LANG = { de: "alemão", it: "italiano", fr: "francês", nl: "neerlandês", en: "inglês", es: "espanhol", pt: "português" };
// Resumo em português, marcado como resumo traduzido quando a fonte é de outro idioma (nunca citação).
export function summaryPt(c, lang) {
  const who = c.subjects.map((x) => (x === "person" && c.person ? `${SUBJECT_PT.person} (${c.person})` : SUBJECT_PT[x])).join(" e ");
  const tr = lang && lang !== "pt" ? ` (resumo traduzido do ${LANG[lang] ?? lang})` : "";
  const ctx = c.conditionScope === "context_uncertain" ? `; nenhuma condição nesta frase, mas o mesmo parágrafo cita ${(c.contextConditions ?? []).join(" e ")} — se valem para esta frase fica a confirmar` : c.conditionScope === "none_found" ? "; nenhuma condição encontrada no parágrafo lido" : "";
  return `${c.status === "identified" ? "Oposição declarada" : "Dúvida registrada"}: ${who} — ${c.activities.map((a) => ACTIVITY_PT[a]).join("; ")}; alcance: ${c.channels.map((x) => CHANNEL_PT[x]).join(", ")}${c.conditions.length ? `; condições citadas: ${c.conditions.join("; ")}` : ""}${ctx}${tr}.`;
}

// Interpretação operacional: o que o Compass bloqueia por causa desta oposição (servidor; src/objections.js).
export function operationalEffect(o) {
  const blocks = [];
  if (o.subjects.some((x) => x === "third_party" || x === "undetermined")) return [];
  if (o.activities.includes("contact") || o.activities.includes("data_use")) {
    if (o.subjects.includes("company") && o.channels.includes("all")) blocks.push("qualquer contato comercial com a empresa, inclusive a ficha de identificação pelo canal geral");
    else if (o.subjects.includes("company")) blocks.push(`contato comercial pelos canais citados (${o.channels.map((x) => CHANNEL_PT[x]).join(", ")})`);
    if (o.subjects.includes("persons_on_site")) blocks.push("contato com as pessoas identificadas como citadas nas páginas lidas (as demais: alcance a confirmar)");
    if (o.subjects.includes("person")) blocks.push(`contato com a pessoa citada${o.person ? ` (${o.person})` : ""}`);
  }
  if (o.activities.includes("data_use")) blocks.push(`uso dos dados para prospecção: pesquisa e cadastro de pessoas${o.subjects.includes("company") ? ", leitura e cadastro de canais da empresa" : ""} (registro de evidências, correção cadastral e histórico continuam)`);
  return blocks;
}
