// Condições de pagamento/recebimento (decisão #13): regra = % + base + deslocamento.
// Guardadas como parâmetro (Configurações), nunca fixas no código.
export type ConditionBase = "signature" | "trip_start" | "trip_end" | "service_day";
export type ConditionRule = {
  percent: number;
  base: ConditionBase | null;
  offset_days?: number;
  offset_months?: number;
  label?: string;
};

export const CONDITION_BASE_LABELS: Record<ConditionBase, string> = {
  signature: "Na assinatura (reserva)",
  trip_start: "Início da viagem",
  trip_end: "Fim da viagem",
  service_day: "Dia do serviço",
};

/** Texto curto da regra: "50% · 7 dias antes do início da viagem". */
export function describeRule(r: ConditionRule): string {
  const pct = `${String(r.percent).replace(".", ",")}%`;
  if (r.label?.trim()) return `${pct} · ${r.label.trim()}`;
  if (!r.base) return `${pct} · a definir`;
  const parts: string[] = [];
  const m = r.offset_months ?? 0;
  const d = r.offset_days ?? 0;
  if (m) parts.push(`${Math.abs(m)} ${Math.abs(m) === 1 ? "mês" : "meses"}`);
  if (d) parts.push(`${Math.abs(d)} ${Math.abs(d) === 1 ? "dia" : "dias"}`);
  const base = CONDITION_BASE_LABELS[r.base].toLowerCase();
  if (!parts.length) return `${pct} · ${base}`;
  const dir = (m || d) < 0 ? "antes" : "depois";
  return `${pct} · ${parts.join(" e ")} ${dir} (${base})`;
}

/** Erro de validação em português, ou null se a lista é válida (mesmas regras do servidor). */
export function validateRules(rules: ConditionRule[]): string | null {
  if (rules.length < 1 || rules.length > 12) return "Use de 1 a 12 parcelas.";
  for (const r of rules) {
    if (!(r.percent > 0 && r.percent <= 100) || Math.round(r.percent * 100) !== r.percent * 100) return "Cada % precisa estar entre 0,01 e 100.";
    if (!Number.isInteger(r.offset_days ?? 0) || Math.abs(r.offset_days ?? 0) > 3650) return "Dias: número inteiro (negativo = antes).";
    if (!Number.isInteger(r.offset_months ?? 0) || Math.abs(r.offset_months ?? 0) > 120) return "Meses: número inteiro (negativo = antes).";
  }
  const sum = Math.round(rules.reduce((s, r) => s + r.percent, 0) * 100) / 100;
  if (sum !== 100) return `As parcelas somam ${String(sum).replace(".", ",")}%; precisam somar 100%.`;
  return null;
}

/** Limpa a regra para o formato aceito pelo servidor (sem campos vazios). */
export function cleanRule(r: ConditionRule): ConditionRule {
  const out: ConditionRule = { percent: r.percent, base: r.base };
  if (r.offset_days) out.offset_days = r.offset_days;
  if (r.offset_months) out.offset_months = r.offset_months;
  if (r.label?.trim()) out.label = r.label.trim();
  return out;
}
