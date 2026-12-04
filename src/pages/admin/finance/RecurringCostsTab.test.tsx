import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RecurringCostsTab from "./RecurringCostsTab";

const state = vi.hoisted(() => ({ get: vi.fn(), command: vi.fn(), patch: vi.fn(), toast: vi.fn() }));
vi.mock("@/lib/financeApi", async importOriginal => ({
  ...await importOriginal<object>(),
  financeApiGet: (...a: unknown[]) => state.get(...a),
  financeApiCommand: (...a: unknown[]) => state.command(...a),
  financeApiPatch: (...a: unknown[]) => state.patch(...a),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: state.toast }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ order: () => Promise.resolve({ data: [{ id: "sup-1", name: "LOCAL Contador" }] }) }) }) },
}));

const base = {
  type: "payable", supplier_id: "sup-1", supplier_name: "LOCAL Contador", counterparty_label: null,
  account_id: null, account_code: null, account_name: null, bank_account_id: null, due_day: 10, frequency: "monthly",
  end_month: null, notes: null, open_titles: 2, next_due: "2026-12-10",
};
const active = { ...base, id: "rc-1", description: "Contabilidade", amount: "800.00", start_month: "2026-10-01", review_required: false, status: "ativo", titles: 3, version: 4 };
const legacy = {
  ...base, id: "rc-2", description: "Sistema antigo", amount: "99.90", start_month: "2026-12-01", review_required: true, status: "revisar",
  titles: 0, open_titles: 0, next_due: null, version: 1, notes: "Migrado do lançamento recorrente antigo: conferir valor, dia, fornecedor e conta antes de ativar.",
};

beforeEach(() => {
  state.get.mockReset().mockResolvedValue({ rows: [legacy, active], monthly_total: "800.00" });
  state.command.mockReset().mockResolvedValue({ created_titles: 0 });
  state.patch.mockReset().mockResolvedValue({ created_titles: 0 });
  state.toast.mockReset();
});
afterEach(cleanup);

describe("Custos fixos recorrentes", () => {
  it("syncs the titles on open and lists the registry with legacy items to review", async () => {
    render(<RecurringCostsTab accounts={[]} bankAccounts={[]} />);
    expect(await screen.findByText("Contabilidade")).toBeInTheDocument();
    expect(state.command).toHaveBeenCalledWith("/recurring-costs/sync", {});
    expect(screen.getByTestId("recurring-monthly-total")).toHaveTextContent("800,00");
    expect(screen.getAllByText("A revisar")).toHaveLength(2); // painel + selo da linha
    expect(screen.getByText("10/2026 → sem fim")).toBeInTheDocument();
    // Com lançamentos não dá para excluir; sem lançamentos dá.
    expect(screen.getAllByRole("button", { name: "Excluir custo fixo" })).toHaveLength(1);
  });

  it("creates a cost with decimal text, month start and a counterparty when there is no supplier", async () => {
    state.command.mockImplementation(async (path: string) => (path === "/recurring-costs" ? { created_titles: 2 } : { created_titles: 0 }));
    render(<RecurringCostsTab accounts={[{ id: "acc-1", code: "4.03.002", name: "INSS", nature: "expense", is_active: true }]} bankAccounts={[]} />);
    fireEvent.click(await screen.findByRole("button", { name: /Novo Custo Fixo/ }));
    fireEvent.change(screen.getByLabelText("Descrição *"), { target: { value: "INSS" } });
    fireEvent.change(screen.getByLabelText("A quem se paga *"), { target: { value: "Receita Federal" } });
    fireEvent.change(screen.getByLabelText("Valor (R$) *"), { target: { value: "1.518,00" } });
    fireEvent.change(screen.getByLabelText("Dia de vencimento *"), { target: { value: "20" } });
    fireEvent.change(screen.getByLabelText("Primeiro mês"), { target: { value: "2026-11" } });
    fireEvent.click(screen.getByRole("button", { name: "Cadastrar Custo Fixo" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/recurring-costs", expect.objectContaining({
      description: "INSS", supplier_id: null, counterparty_label: "Receita Federal", amount: "1518.00", due_day: 20,
      frequency: "monthly", start_month: "2026-11-01", account_id: null,
    })));
    expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ description: "2 lançamento(s) criado(s) em Contas a pagar." }));
  });

  it("refuses an invalid due day before calling the API", async () => {
    render(<RecurringCostsTab accounts={[]} bankAccounts={[]} />);
    fireEvent.click(await screen.findByRole("button", { name: /Novo Custo Fixo/ }));
    fireEvent.change(screen.getByLabelText("Descrição *"), { target: { value: "X" } });
    fireEvent.change(screen.getByLabelText("A quem se paga *"), { target: { value: "Y" } });
    fireEvent.change(screen.getByLabelText("Valor (R$) *"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Dia de vencimento *"), { target: { value: "32" } });
    fireEvent.click(screen.getByRole("button", { name: "Cadastrar Custo Fixo" }));
    expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Dia de vencimento entre 1 e 31" }));
    expect(state.command).not.toHaveBeenCalledWith("/recurring-costs", expect.anything());
  });

  it("confirms a legacy item, activating it, and keeps start month locked once there are titles", async () => {
    render(<RecurringCostsTab accounts={[]} bankAccounts={[]} />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Conferir e ativar custo fixo" }))[0]);
    fireEvent.click(screen.getByRole("button", { name: "Conferido — ativar" }));
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith("/recurring-costs/rc-2", expect.objectContaining({
      review_done: true, expected_version: 1, amount: "99.90", start_month: "2026-12-01",
    })));
    fireEvent.click(screen.getByRole("button", { name: "Editar custo fixo" }));
    expect(screen.getByLabelText("Primeiro mês")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Atualizar Custo Fixo" }));
    await waitFor(() => expect(state.patch).toHaveBeenLastCalledWith("/recurring-costs/rc-1", expect.not.objectContaining({ start_month: expect.anything() })));
  });

  it("ends a cost at the current month after confirmation", async () => {
    render(<RecurringCostsTab accounts={[]} bankAccounts={[]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Encerrar custo fixo" }));
    fireEvent.click(screen.getByRole("button", { name: "Encerrar" }));
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith("/recurring-costs/rc-1", expect.objectContaining({
      end_month: expect.stringMatching(/^\d{4}-\d{2}-01$/), expected_version: 4,
    })));
  });
});
