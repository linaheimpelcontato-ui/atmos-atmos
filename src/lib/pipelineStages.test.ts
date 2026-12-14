import { describe, expect, it } from "vitest";
import { boardStages, exitStages, isLostStage, needsBackwardConfirm, type PipelineStage } from "./pipelineStages";

const st = (key: string | null, position: number, kind: PipelineStage["kind"] = "auto", is_active = true): PipelineStage =>
  ({ id: key ?? `x${position}`, name: key ?? "antiga", color: "#000", position, key, kind, is_active });

describe("pipelineStages", () => {
  const all = [st("b2c_proposta", 6), st("b2c_lead", 0), st("b2c_perdido", 51, "exit"), st(null, 100, "manual", false), st("b2c_ajustes", 7, "manual")];
  it("colunas: ativas, sem saídas, em ordem", () => {
    expect(boardStages(all).map((s) => s.key)).toEqual(["b2c_lead", "b2c_proposta", "b2c_ajustes"]);
    expect(exitStages(all).map((s) => s.key)).toEqual(["b2c_perdido"]);
  });
  it("perdido pela chave", () => {
    expect(isLostStage(st("b2b_perdido", 51, "exit"))).toBe(true);
    expect(isLostStage(st("b2b_sem_resposta", 50, "exit"))).toBe(false);
  });
  it("voltar para etapa automática anterior pede confirmação; manual e para frente não", () => {
    expect(needsBackwardConfirm(st("b2c_ajustes", 7, "manual"), st("b2c_lead", 0))).toBe(true);
    expect(needsBackwardConfirm(st("b2c_lead", 0), st("b2c_proposta", 6))).toBe(false);
    expect(needsBackwardConfirm(st("b2c_proposta", 6), st("b2c_atendimento", 5, "manual"))).toBe(false);
    expect(needsBackwardConfirm(st(null, 100, "manual", false), st("b2c_lead", 0))).toBe(false);
  });
});
