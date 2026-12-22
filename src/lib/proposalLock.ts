/** Decisão #66: o banco recusa mudar proposta com contrato assinado ("INVALID_REQUEST: motivo"); aqui vira frase para a tela. */
export function proposalLockMessage(message: string): string {
  const reason = /^INVALID_REQUEST:\s*(.+)$/.exec(message.trim())?.[1];
  if (!reason) return message;
  return `${reason.charAt(0).toUpperCase()}${reason.slice(1)}.`;
}
