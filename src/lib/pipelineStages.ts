// Decisão #59: regras das etapas do pipeline pela chave fixa (pipeline_stages.key).
export interface PipelineStage {
  id: string;
  name: string;
  color: string;
  position: number;
  description?: string | null;
  key?: string | null;
  kind?: "auto" | "manual" | "exit" | null;
  is_active?: boolean | null;
}

export const LOST_REASONS = ["Preço", "Data", "Desistiu", "Escolheu outro", "Outro"] as const;

/** Etapas mostradas como colunas (ativas e que não são saída). */
export function boardStages(stages: PipelineStage[]): PipelineStage[] {
  return stages.filter((s) => s.is_active !== false && s.kind !== "exit").sort((a, b) => a.position - b.position);
}

/** Saídas (Perdido, Sem resposta), mostradas à parte. */
export function exitStages(stages: PipelineStage[]): PipelineStage[] {
  return stages.filter((s) => s.is_active !== false && s.kind === "exit").sort((a, b) => a.position - b.position);
}

export const isLostStage = (s?: PipelineStage | null) => !!s?.key && s.key.endsWith("_perdido");

/**
 * Mover à mão para uma etapa automática anterior à atual pede confirmação
 * (o servidor move sozinho; voltar pode ser desfeito pelo próximo evento).
 */
export function needsBackwardConfirm(current: PipelineStage | undefined, target: PipelineStage): boolean {
  if (!current || current.is_active === false || current.kind === "exit" || !current.key) return false;
  return target.kind === "auto" && target.position < current.position;
}

export const stageKeyIs = (s: PipelineStage | undefined, suffix: string) => !!s?.key && s.key.endsWith(`_${suffix}`);

const CLOSED_SUFFIXES = ["contrato", "validacao", "fichas", "pag_parcial", "sinal", "segunda", "pag_integral", "pre_viagem", "em_viagem", "pos_viagem"];
/** Etapas de viagem confirmada (do contrato em diante), para os painéis. */
export const isClosedStage = (s?: PipelineStage | null) =>
  !!s?.key && CLOSED_SUFFIXES.some((x) => s.key === `b2c_${x}` || s.key === `b2b_${x}`);
export const isAwaitingStage = (s?: PipelineStage | null) => !!s?.key && s.key.endsWith("_aguardando");
