import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminFinanceConfig from "./AdminFinanceConfig";

const state = vi.hoisted(() => ({
  tables: {} as Record<string, any[]>,
  command: vi.fn(),
  patch: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => {
  const query = (table: string) => {
    const result = Promise.resolve({ data: state.tables[table] ?? [], error: null });
    const chain: any = { select: () => chain, order: () => result, eq: () => chain };
    return chain;
  };
  return { supabase: { from: query } };
});
vi.mock("@/lib/financeApi", async importOriginal => ({
  ...await importOriginal<object>(),
  financeApiCommand: (...args: unknown[]) => state.command(...args),
  financeApiPatch: (...args: unknown[]) => state.patch(...args),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: state.toast }) }));

const account = (over: Record<string, unknown>) => ({
  id: "acc-1", code: "3.01.001", name: "Hospedagem", type: "expense", nature: "cost", in_dre: true,
  dre_group: "Custos diretos", management_category: "Custo direto", subcategory: "Hospedagem", notes: null,
  parent_id: null, is_active: true, finance_version: 3, ...over,
});

beforeEach(() => {
  state.tables = {
    chart_of_accounts: [
      account({}),
      account({ id: "acc-2", code: "6.02.001", name: "Aporte de sócios", type: "neutral", nature: "non_dre", in_dre: false, dre_group: "Não DRE", management_category: "Aporte", subcategory: "Aporte de sócios" }),
    ],
    bank_accounts: [{ id: "bank-1", name: "Nubank PJ", bank: "Nubank", agency: "", account_number: "", account_type: "digital", initial_balance: 79474.64, initial_balance_date: "2026-10-01", is_active: true, finance_version: 2 }],
    branches: [],
    financial_transactions: [],
  };
  state.command.mockReset().mockResolvedValue({});
  state.patch.mockReset().mockResolvedValue({});
  state.toast.mockReset();
});
afterEach(cleanup);

const openBanksTab = () => fireEvent.mouseDown(screen.getByRole("tab", { name: /Contas Bancárias/ }), { button: 0 });

describe("Configurações financeiras — Etapa 1", () => {
  it("shows the nature and DRE group of each account, flagging non-DRE ones", async () => {
    render(<AdminFinanceConfig />);
    expect(await screen.findByText("Custo")).toBeInTheDocument();
    expect(screen.getByText("Não DRE", { selector: "div[class*=rounded-lg], span, div" })).toBeInTheDocument();
    expect(screen.getByText("Fora da DRE")).toBeInTheDocument();
    expect(screen.getAllByText("Custos diretos").length).toBeGreaterThan(0);
  });

  it("deletes an unused account through the v1 delete command with its version", async () => {
    render(<AdminFinanceConfig />);
    await screen.findByText("3.01.001");
    fireEvent.click(screen.getAllByRole("button", { name: "Excluir conta" })[0]);
    fireEvent.click(await screen.findByRole("button", { name: "Excluir" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/chart-of-accounts/acc-1/delete", { expected_version: 3 }));
  });

  it("tells the user to deactivate when the account is already used", async () => {
    const { FinanceApiException } = await import("@/lib/financeApi");
    state.command.mockRejectedValueOnce(new FinanceApiException({ code: "ADJUSTMENT_REQUIRED", message: "x", retryable: false } as any));
    render(<AdminFinanceConfig />);
    await screen.findByText("3.01.001");
    fireEvent.click(screen.getAllByRole("button", { name: "Excluir conta" })[0]);
    fireEvent.click(await screen.findByRole("button", { name: "Excluir" }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringMatching(/Inative-a/) })));
  });

  it("shows the digital account with its dated opening balance", async () => {
    render(<AdminFinanceConfig />);
    openBanksTab();
    expect(await screen.findByText("Conta Digital")).toBeInTheDocument();
    expect(screen.getByText("em 01/10/2026")).toBeInTheDocument();
  });

  it("sends the opening balance in decimal text with its date", async () => {
    render(<AdminFinanceConfig />);
    openBanksTab();
    fireEvent.click(await screen.findByRole("button", { name: /Nova Conta Bancária/ }));
    fireEvent.change(screen.getByPlaceholderText("Ex: Principal Itaú"), { target: { value: "PagBank" } });
    fireEvent.change(screen.getByLabelText("Saldo de abertura"), { target: { value: "1.234,56" } });
    fireEvent.change(screen.getByLabelText("Data do saldo"), { target: { value: "2026-09-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Cadastrar Conta Bancária" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/bank-accounts", expect.objectContaining({
      name: "PagBank", initial_balance: "1234.56", initial_balance_date: "2026-09-01",
    })));
  });

  it("refuses a malformed opening balance before calling the API", async () => {
    render(<AdminFinanceConfig />);
    openBanksTab();
    fireEvent.click(await screen.findByRole("button", { name: /Nova Conta Bancária/ }));
    fireEvent.change(screen.getByPlaceholderText("Ex: Principal Itaú"), { target: { value: "PagBank" } });
    fireEvent.change(screen.getByLabelText("Saldo de abertura"), { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Cadastrar Conta Bancária" }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Saldo de abertura inválido" })));
    expect(state.command).not.toHaveBeenCalled();
  });
});
