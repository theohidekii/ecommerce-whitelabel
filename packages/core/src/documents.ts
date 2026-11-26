/** CPF e CNPJ (inclusive o CNPJ com letras, emitido desde julho de 2026). */
import { isValidCpf } from "./orders";

/** Só letras e números, em maiúsculas. */
export const normalizeDocument = (value: string) => value.replace(/[.\-/\s]/g, "").toUpperCase();

function isValidCnpj(cnpj: string) {
  if (!/^[0-9A-Z]{12}\d{2}$/.test(cnpj) || /^(.)\1{13}$/.test(cnpj)) return false;
  // Cada caractere vale o código dele menos 48 (os dígitos continuam valendo 0 a 9).
  const digit = (length: number) => {
    let sum = 0;
    for (let i = 0; i < length; i++) {
      const weight = ((length - 1 - i) % 8) + 2;
      sum += (cnpj.charCodeAt(i) - 48) * weight;
    }
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return digit(12) === Number(cnpj[12]) && digit(13) === Number(cnpj[13]);
}

export function isValidDocument(value: string) {
  const document = normalizeDocument(value);
  return document.length === 11 ? isValidCpf(document) : isValidCnpj(document);
}

export function formatDocument(value: string) {
  const d = normalizeDocument(value);
  return d.length === 11
    ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
    : `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}
