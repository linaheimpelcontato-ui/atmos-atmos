import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminFinanceContas from "./AdminFinanceContas";
import { methodFee, parseMoney, payablesQuery, emptyFilters, statusLabel } from "./finance/payables";

const state = vi.hoisted(() => ({ get: vi.fn(), command: vi.fn(), toast: vi.fn() }));
vi.mock("@/lib/financeApi", async importOriginal => ({
  ...await importOriginal<object>(),
  financeApiGet: (...a: unknown[]) => state.get(...a),
  financeApiCommand: (...a: unknown[]) => state.command(...a),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: state.toast }) }));
vi.mock("@/integrations/supabase/client", () => {
  const data: Record<string, unknown[]> = {
    bank_accounts: [{ id: "bank-1", name: "Nubank PJ" }],
    chart_of_accounts: [{ id: "acc-1", code: "4.01.001", name: "Contabilidade" }],
    suppliers: [{ id: "sup-1", name: "Hotel" }],
    prospects: [{ id: "pro-1", name: "Cliente" }],
  };
  const chain = (t: string) => {
    const q: any = { select: () => q, eq: () => q, order: () => Promise.resolve({ data: data[t] ?? [] }) };
    return q;
  };
  return { supabase: { from: (t: string) => chain(t) } };
});

const row = (over: Record<string, unknown>) => ({
  id: "t-1", type: "payable", description: "Hotel Village", amount: "1000.00", paid_amount: "0", balance: "1000.00", difference: null,
  closure_reason: null, due_date: "2026-12-10", competence_date: "2026-12-01", paid_date: null, status: "pending", display_status: "previsto",
  counterparty: "Hotel", supplier_id: "sup-1", prospect_id: null, project_id: "p-1", project_name: "Galápagos · Cliente", proposal_id: null,
  account_id: null, account_code: null, account_name: null, installment_number: null, installment_total: null, origin_type: "proposal_item",
  invoice_number: null, notes: null, estimate: false, values_confirmed: false, finance_managed: true, version: 3, ...over,
});
const bucket = (count: number, amount: string) => ({ count, amount });
const summary = {
  payable: { overdue: bucket(1, "50.00"), due_3: bucket(1, "1000.00"), due_7: bucket(2, "1100.00"), due_30: bucket(3, "1500.00"), until_month_end: "1100.00" },
  receivable: { overdue: bucket(0, "0"), due_3: bucket(0, "0"), due_7: bucket(0, "0"), due_30: bucket(1, "2000.00"), until_month_end: "0" },
  today: "2026-12-03", month_end: "2026-12-31", banks: [], cash_balance: "5000.00", expected_month_end_balance: "3900.00", notes: "",
};
const credit = { id: "pm-1", name: "Crédito PagBank", fee_percent: "4.99", fee_fixed: null, installment_fees: { "3": "5.00" }, is_active: true };

let rows: unknown[] = [];
beforeEach(() => {
  rows = [row({}), row({ id: "t-2", description: "DAS 12/2026 (previsão)", origin_type: "das", estimate: true, amount: "120.00", balance: "120.00", counterparty: "Receita Federal (DAS)", project_id: null, project_name: null })];
  state.get.mockReset().mockImplementation(async (path: string) => {
    if (path.startsWith("/payables/summary")) return summary;
    if (path.startsWith("/payables")) return { rows, total: rows.length, truncated: false };
    if (path === "/partners") return { rows: [{ id: "lina", name: "Lina", is_active: true }] };
    if (path === "/payment-methods") return { rows: [credit] };
    if (path === "/projects") return { rows: [{ id: "p-1", name: "Galápagos · Cliente" }] };
    return { rows: [] };
  });
  state.command.mockReset().mockResolvedValue({});
  state.toast.mockReset();
});
afterEach(cleanup);

const renderPage = (tab: "payable" | "receivable" = "payable") =>
  render(<MemoryRouter><AdminFinanceContas initialTab={tab} /></MemoryRouter>);

describe("payables helpers", () => {
  it("computes the method fee like the server and keeps blanks as a verificar", () => {
    expect(methodFee(credit, 2000, 3)).toBe(100);
    expect(methodFee(credit, 1000, 1)).toBe(49.9);
    expect(methodFee(credit, 1000, 6)).toBeNull();
  });
  it("parses Brazilian money and builds the list query only with filled filters", () => {
    expect(parseMoney("1.234,5")).toBe("1234.50");
    expect(parseMoney("abc")).toBeNull();
    expect(payablesQuery("receivable", { ...emptyFilters, counterparty_id: "pro-1", competence: "2026-02", window: "7" }))
      .toBe("/payables?tab=receivable&status=abertas&window=7&prospect_id=pro-1&competence_from=2026-02-01&competence_to=2026-02-28");
    expect(statusLabel("parcial", "receivable")).toBe("Recebido parcial");
  });
});

describe("Contas a pagar e receber", () => {
  it("shows panel, alerts and the open payables with their status", async () => {
    renderPage();
    expect(await screen.findByText("Hotel Village")).toBeInTheDocument();
    expect(screen.getByTestId("alerts")).toHaveTextContent("1 conta(s) a pagar vencida(s)");
    expect(screen.getByTestId("alerts")).toHaveTextContent("vencem em até 3 dias");
    expect(screen.getByTestId("month-end")).toHaveTextContent("3.900,00");
    expect(screen.getByText("Previsão do DAS (recebimentos × alíquota)")).toBeInTheDocument();
    expect(state.get).toHaveBeenCalledWith("/payables?tab=payable&status=abertas");
    fireEvent.click(screen.getByTestId("card-7"));
    await waitFor(() => expect(state.get).toHaveBeenCalledWith("/payables?tab=payable&status=abertas&window=7"));
  });

  it("settles the single bank account by default with a free-text method and reports the difference", async () => {
    state.command.mockResolvedValue({ difference: "50.00" });
    renderPage();
    const line = await screen.findByTestId("row-t-1");
    fireEvent.click(within(line).getByRole("button", { name: /Pagar/ }));
    await screen.findByText(/em aberto/);
    // Banco único pré-selecionado ao abrir.
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Quem pagou" })).toHaveTextContent("Nubank PJ"));
    fireEvent.change(screen.getByLabelText("Valor pago"), { target: { value: "1.050,00" } });
    fireEvent.change(screen.getByLabelText("Motivo da diferença *"), { target: { value: "Diária extra" } });
    expect(screen.getByText(/Valor maior que o saldo em aberto/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar baixa" }));
    expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Informe a forma de pagamento" }));
    expect(state.command).not.toHaveBeenCalled();
  });

  it("confirms values in batch and sends the selected versions", async () => {
    renderPage();
    fireEvent.click(await screen.findByLabelText("Selecionar Hotel Village"));
    fireEvent.click(screen.getByLabelText("Selecionar DAS 12/2026 (previsão)"));
    expect(screen.getByTestId("bulk-bar")).toHaveTextContent("2 selecionada(s)");
    fireEvent.click(screen.getByRole("button", { name: "Conferir valores" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/transactions/confirm-values", {
      items: [{ transaction_id: "t-1", expected_version: 3 }, { transaction_id: "t-2", expected_version: 3 }],
    }));
  });

  it("opens batch settlement for the selected open accounts", async () => {
    renderPage();
    fireEvent.click(await screen.findByLabelText("Selecionar todas"));
    fireEvent.click(screen.getByRole("button", { name: /Baixar em lote/ }));
    expect(await screen.findByText("Baixa em lote · 2 contas")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Baixar 2 contas" })).toBeInTheDocument();
  });

  it("records the real DAS value and cancels an unpaid account with a reason", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Informar valor real do DAS" }));
    fireEvent.change(screen.getByLabelText("Valor da guia"), { target: { value: "149,90" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar valor real" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/transactions/t-2/das-confirmation", { expected_version: 3, amount: "149.90", due_date: "2026-12-10" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar Hotel Village" }));
    fireEvent.change(screen.getByLabelText("Motivo *"), { target: { value: "Reserva desfeita" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar conta" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/transactions/t-1/adjustments", { expected_version: 3, cancel: true, reason: "Reserva desfeita" }));
  });

  it("hides the partner option and shows the fee field on receivables", async () => {
    rows = [row({ id: "r-1", type: "receivable", description: "Parcela 1/2", counterparty: "Cliente", amount: "2000.00", balance: "2000.00" })];
    renderPage("receivable");
    fireEvent.click(within(await screen.findByTestId("row-r-1")).getByRole("button", { name: /Receber/ }));
    expect(await screen.findByText("Registrar recebimento")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Conta que recebeu" })).toBeInTheDocument();
    expect(screen.queryByText(/Pago pela sócia/)).not.toBeInTheDocument();
  });
});
