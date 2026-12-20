/** Número para o link do WhatsApp: só dígitos e, no telefone brasileiro sem código do país (10 ou 11 dígitos), com o 55. */
export function whatsappNumber(raw: string | null | undefined): string {
  const digits = String(raw ?? "").replace(/\D/g, "");
  return digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
}
