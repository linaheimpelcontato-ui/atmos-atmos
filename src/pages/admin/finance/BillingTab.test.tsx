import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BillingTab, { parseDays } from "./BillingTab";

const state = vi.hoisted(() => ({ get: vi.fn(), command: vi.fn(), patch: vi.fn(), toast: vi.fn(), role: "admin" as string }));
vi.mock("@/lib/financeApi", async importOriginal => ({
  ...await importOriginal<object>(),
  financeApiGet: (...a: unknown[]) => state.get(...a),
  financeApiCommand: (...a: unknown[]) => state.command(...a),
  financeApiPatch: (...a: unknown[]) => state.patch(...a),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: state.toast }) }));
vi.mock("@/hooks/useFinanceRole", () => ({ useFinanceRole: () => ({ role: state.role, sellerName: null, loading: false }) }));

afterEach(cleanup);
beforeEach(() => {
  for (const f of [state.get, state.command, state.patch, state.toast]) f.mockReset();
  state.role = "admin";
});

const settings = {
  enabled: false, enabled_at: null, pix_key: null, pix_key_type: null, sender_name: "ATMOS", sender_email: null, reply_to: null,
  team_emails: [], reminder_days: [3], overdue_days: [1, 7], send_receipt: true, daily_summary: true,
  reminder_subject: "Lembrete {valor}", reminder_body: "Olá {cliente}", receipt_subject: "Recibo", receipt_body: "Obrigado",
  overdue_subject: "Atraso", overdue_body: "Em aberto", summary_subject: "Resumo {data}", version: 4,
};
const message = {
  id: "m1", kind: "lembrete", run_date: "2026-12-04", recipient: "cliente@example.invalid", subject: "Lembrete R$ 500,00",
  body: "Olá Maria, use a chave Pix", status: "simulado", reason: "Sem provedor de e-mail configurado", attempts: 1,
  created_at: "2026-12-04T11:00:00Z", sent_at: "2026-12-04T11:00:05Z", transaction_description: "Parcela 1/2",
};
const listing = (rows = [message]) => ({ settings, rows, counts: { simulado: rows.length } });

describe("Cobrança e avisos (8.5)", () => {
  it("dias aceitam vírgula e recusam fora de 0–60", () => {
    expect(parseDays("7, 3 3")).toEqual([3, 7]);
    expect(parseDays("")).toEqual([]);
    expect(parseDays("61")).toBeNull();
    expect(parseDays("a")).toBeNull();
  });

  it("sócio ativa com e-mail de envio, Pix e dias; ativar sem e-mail é recusado na tela", async () => {
    state.get.mockResolvedValue(listing([]));
    state.patch.mockResolvedValue({});
    render(<BillingTab />);
    fireEvent.click(await screen.findByLabelText("Desligada"));
    fireEvent.click(screen.getByRole("button", { name: "Salvar cobrança" }));
    expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Informe o e-mail de envio antes de ativar" }));
    expect(state.patch).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/E-mail de envio/), { target: { value: "financeiro@example.invalid" } });
    fireEvent.change(screen.getByLabelText("Chave Pix da ATMOS"), { target: { value: "00.000.000/0001-00" } });
    fireEvent.change(screen.getByLabelText(/dias antes/), { target: { value: "5, 1" } });
    fireEvent.change(screen.getByLabelText(/E-mails da equipe/), { target: { value: "a@example.invalid; b@example.invalid" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar cobrança" }));
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith("/billing-settings", expect.objectContaining({
      expected_version: 4, enabled: true, sender_email: "financeiro@example.invalid", pix_key: "00.000.000/0001-00",
      reminder_days: [1, 5], overdue_days: [1, 7], team_emails: ["a@example.invalid", "b@example.invalid"],
    })));
  });

  it("registro mostra a situação e o motivo; Processar agora chama a rotina e resume o resultado", async () => {
    state.get.mockResolvedValue(listing());
    state.command.mockResolvedValue({ enabled: true, created: 1, recurring_created: 0, enviado: 0, simulado: 1, falhou: 0 });
    render(<BillingTab />);
    const log = await screen.findByTestId("billing-log");
    expect(log.textContent).toContain("Simulado (sem provedor)");
    expect(log.textContent).toContain("Sem provedor de e-mail configurado");
    expect(log.textContent).toContain("Parcela 1/2");
    fireEvent.click(screen.getByText("Lembrete R$ 500,00"));
    expect(screen.getByText("Olá Maria, use a chave Pix")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Processar agora" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/billing/run", {}));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({
      title: "1 mensagem(ns) gerada(s)", description: expect.stringContaining("simuladas 1"),
    })));
  });

  it("Financeiro processa e vê o registro, sem alterar a configuração", async () => {
    state.role = "financeiro";
    state.get.mockResolvedValue(listing());
    render(<BillingTab />);
    await screen.findByTestId("billing-log");
    expect(screen.queryByRole("button", { name: "Salvar cobrança" })).toBeNull();
    expect((screen.getByLabelText("Chave Pix da ATMOS") as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Processar agora" })).toBeTruthy();
  });
});
