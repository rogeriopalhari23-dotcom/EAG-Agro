// Endereço de e-mail destinado ao envio: um único endereço (RFC 5321/5322, forma dot-atom), sem lista, grupo, nome de
// exibição, comentário, parte local entre aspas, caractere de controle ou espaço. A ponte tem a mesma regra
// (bridge/src/address.js; tests/endereco-email.test.mjs confere que as duas decidem igual).
// Só sintaxe: não diz que a caixa existe, que a identidade está confirmada nem que o contato está autorizado.
// Nada é corrigido nem normalizado aqui: o valor é aceito como veio ou recusado com o motivo.
// Fora do suportado, de propósito (formas que o analisador de endereços da ponte reinterpreta):
//  - parte local entre aspas ("a b"@x.com) e comentários (a(b)@x.com);
//  - caracteres não ASCII na parte local ou no domínio (informe o domínio na forma publicada em ASCII, xn--…);
//  - domínio literal ([192.0.2.1]) e domínio sem ponto.
const ATEXT = "A-Za-z0-9!#$%&'*+/=?^_`{|}~-";
const LOCAL = new RegExp(`^[${ATEXT}]+(?:\\.[${ATEXT}]+)*$`);
const LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const TLD = /^(?:[A-Za-z]{2,63}|xn--[A-Za-z0-9-]{1,59})$/;

export const MAILBOX_PROBLEMS = {
  empty: "endereço vazio",
  control_char: "contém caractere de controle (quebra de linha, tabulação, NUL ou similar)",
  whitespace: "contém espaço",
  list: "contém vírgula ou ponto e vírgula (lista de endereços)",
  display_name: "contém < ou > (nome de exibição ou endereço entre sinais)",
  quoted_or_comment: "contém aspas, parênteses ou barra invertida (parte local entre aspas ou comentário)",
  non_ascii: "contém caractere fora do ASCII (não suportado no envio)",
  not_single_address: "não é um único endereço com uma só @",
  too_long: "longo demais (até 64 caracteres antes da @ e 254 no total)",
  local_part: "parte antes da @ fora do formato suportado",
  domain: "domínio fora do formato suportado",
};

export function mailboxProblem(value) {
  if (typeof value !== "string" || value === "") return "empty";
  if (/[\u0000-\u001f\u007f-\u009f]/.test(value)) return "control_char";
  if (/[,;]/.test(value)) return "list";
  if (/[<>]/.test(value)) return "display_name";
  if (/["()\\]/.test(value)) return "quoted_or_comment";
  if (/[\s\u00a0\u1680\u2000-\u200b\u2028\u2029\u202f\u205f\u3000\ufeff]/.test(value)) return "whitespace";
  if (/[^\x00-\x7f]/.test(value)) return "non_ascii";
  const at = value.indexOf("@");
  if (at < 1 || at !== value.lastIndexOf("@") || at === value.length - 1) return "not_single_address";
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (value.length > 254 || local.length > 64) return "too_long";
  if (!LOCAL.test(local)) return "local_part";
  const labels = domain.split(".");
  if (domain.length > 253 || labels.length < 2 || !labels.every((l) => LABEL.test(l)) || !TLD.test(labels[labels.length - 1])) return "domain";
  return null;
}

// Identidade do destinatário no envio (A7, 2026-10-28): parte local exata (sem mudar maiúsculas, remover pontos nem
// sufixo +) e domínio sem distinção de maiúsculas. É a regra de sameMailbox na ponte (bridge/src/address.js). O hash das
// supressões, da oposição e do descadastro (normalizeIdentifier) continua sem distinção de maiúsculas no endereço todo:
// reconhece também a outra caixa (proteção mais ampla), mas não comprova o destinatário aprovado.
export function recipientIdentity(value) {
  const at = value.lastIndexOf("@");
  return `${value.slice(0, at)}@${value.slice(at + 1).toLowerCase()}`;
}

export const mailboxMessage = (problem) => `E-mail não aceito para envio: ${MAILBOX_PROBLEMS[problem] ?? problem}. Informe um único endereço, como publicado na fonte.`;
