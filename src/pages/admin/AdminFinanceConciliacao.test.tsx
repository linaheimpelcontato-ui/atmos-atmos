import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import AdminFinanceConciliacao from "./AdminFinanceConciliacao";
import { lineCents, monthName, parseSignedMoney, suggestionAllocation } from "./finance/reconciliation";

const state = vi.hoisted(() => ({ get: vi.fn(), command: vi.fn(), toast: vi.fn() }));
vi.mock("@/lib/financeApi", async importOriginal => ({
  ...await importOriginal<object>(),
  financeApiGet: (...a: unknown[]) => state.get(...a),
  financeApiCommand: (...a: unknown[]) => state.command(...a),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: state.toast }) }));
vi.mock("@/integrations/supabase/client", () => {
  const data: Record<string, unknown[]> = {
    bank_accounts: [{ id: "bank-1", name: "Nubank PJ" }, { id: "bank-2", name: "PagBank" }],
    chart_of_accounts: [{ id: "acc-1", code: "4.01.001", name: "Contabilidade" }],
    suppliers: [{ id: "sup-1", name: "Hotel Village" }],
  };
  const chain = (t: string) => {
    const q: any = { select: () => q, eq: () => q, order: () => Promise.resolve({ data: data[t] ?? [] }) };
    return q;
  };
  return { supabase: { from: (t: string) => chain(t) } };
});

const summary = (over: Record<string, unknown> = {}) => ({
  bank_account_id: "bank-1", bank_account_name: "Nubank PJ", month: "2026-10-01",
  opening: "79474.64", inflows: "13578.21", outflows: "36409.95", income: "12.98", calculated: "56655.88",
  bank_balance: "56655.88", balance_source: "ofx", difference: "0.00", situation: "conferido",
  statement_lines: 3, unmatched_lines: 2, legacy_lines: 0, unmatched_settlements: 1,
  initial_balance_date: "2026-09-01", closed_at: null, closed_by_name: null, version: 4, ...over,
});
const suggestion = { kind: "settlement", transaction_id: "t-1", settlement_id: "s-1", title_version: 2, description: "Hotel Village", counterparty: "Hotel Village", type: "payable", direction: "debit", amount: "500.00", date: "2026-10-05", date_diff: 0, exact: true, name_match: true, score: 85 };
const line = (over: Record<string, unknown>) => ({
  id: "l-1", date: "2026-10-05", description: "PIX HOTEL VILLAGE", amount: "500.00", direction: "debit", external_id: "F1", version: 1,
  legacy: false, source_name: "out.ofx", matched: false, matches: [], suggestion, exact_count: 1, unique_exact: true, ...over,
});
let statement: any;

beforeAll(() => { Element.prototype.scrollIntoView = vi.fn(); });
beforeEach(() => {
  statement = {
    summary: summary(),
    lines: [
      line({}),
      line({ id: "l-2", description: "RENDIMENTO", amount: "12.98", direction: "credit", suggestion: null, exact_count: 0, unique_exact: false }),
      line({ id: "l-3", description: "PIX CLIENTE", amount: "1000.00", direction: "credit", matched: true, suggestion: null,
        matches: [{ match_id: "m-1", transaction_id: "t-9", settlement_id: "s-9", amount: "1000.00", description: "Parcela 1/2", type: "receivable", counterparty: "Cliente", effective_date: "2026-10-02", payment_method: null }] }),
    ],
    unmatched_settlements: [{ settlement_id: "s-7", transaction_id: "t-7", description: "Guia sem extrato", type: "payable", counterparty: "Guia", amount: "300.00", effective_date: "2026-10-20", payment_method: null, direction: "debit" }],
    events: [],
  };
  state.get.mockReset().mockImplementation(async (path: string) => {
    if (path.startsWith("/bank-months")) return { rows: [summary({ month: "2026-09-01", opening: "0", calculated: "79474.64", bank_balance: "79474.64", situation: "fechado", unmatched_lines: 0, unmatched_settlements: 0 }), summary({ situation: "diferenca", difference: "-10.00" })] };
    if (path.startsWith("/bank-statement")) return statement;
    if (path === "/payment-methods") return { rows: [] };
    if (path === "/projects") return { rows: [{ id: "p-1", name: "Galápagos" }] };
    if (path.startsWith("/bank-lines/l-2/suggestions")) return { line: statement.lines[1], candidates: [] };
    return { rows: [] };
  });
  state.command.mockReset().mockResolvedValue({});
  state.toast.mockReset();
});
afterEach(cleanup);

const renderPage = (q = "?conta=bank-1&aba=extrato&mes=2026-10") =>
  render(<MemoryRouter initialEntries={[`/admin/financeiro/conciliacao${q}`]}><AdminFinanceConciliacao /></MemoryRouter>);

describe("reconciliation helpers", () => {
  it("parses signed money and names months", () => {
    expect(parseSignedMoney("79.474,64")).toBe("79474.64");
    expect(parseSignedMoney("−120,00")).toBe("-120.00");
    expect(parseSignedMoney("")).toBeNull();
    expect(parseSignedMoney("abc")).toBeUndefined();
    expect(monthName("2026-09-01")).toBe("setembro de 2026");
    expect(lineCents({ amount: "12.98", direction: "debit" })).toBe(-1298);
  });
  it("builds the allocation for a settlement or a title to settle", () => {
    expect(suggestionAllocation(suggestion as any)).toEqual({ settlement_id: "s-1" });
    expect(suggestionAllocation({ ...suggestion, settlement_id: null, kind: "title" } as any)).toEqual({ transaction_id: "t-1", expected_version: 2 });
  });
});

describe("AdminFinanceConciliacao", () => {
  it("shows the monthly summary like the Resumo tab", async () => {
    renderPage("?conta=bank-1");
    const sep = await screen.findByTestId("month-2026-09");
    expect(within(sep).getByText("Fechado")).toBeInTheDocument();
    const oct = screen.getByTestId("month-2026-10");
    expect(within(oct).getByText("Diferença")).toBeInTheDocument();
    expect(within(oct).getByText(/2 linha\(s\) · 1 baixa\(s\)/)).toBeInTheDocument();
    expect(state.get).toHaveBeenCalledWith("/bank-months?bank_account_id=bank-1");
  });

  it("lists the month's lines, confirms exact suggestions in batch and lists settlements without a line", async () => {
    renderPage();
    expect(await screen.findByText("PIX HOTEL VILLAGE")).toBeInTheDocument();
    expect(screen.queryByText("PIX CLIENTE")).not.toBeInTheDocument(); // filtro padrão: sem vínculo
    expect(screen.getByTestId("unset-s-7")).toHaveTextContent("Guia sem extrato");
    fireEvent.click(screen.getByRole("button", { name: /Confirmar sugestões exatas \(1\)/ }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/bank-matches/batch", {
      items: [{ line_id: "l-1", expected_version: 1, allocations: [{ settlement_id: "s-1" }] }],
    }));
  });

  it("saves the bank balance and closes a reconciled month", async () => {
    renderPage();
    const input = await screen.findByLabelText(/Saldo do banco no fim do mês/);
    expect(input).toHaveValue("56655,88");
    fireEvent.change(input, { target: { value: "56.600,00" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/bank-months/balance", { bank_account_id: "bank-1", month: "2026-10", expected_version: 4, bank_balance: "56600.00" }));
    fireEvent.click(screen.getByRole("button", { name: /Fechar mês/ }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/bank-months/close", { bank_account_id: "bank-1", month: "2026-10", expected_version: 4 }));
  });

  it("keeps close disabled with a difference and shows the reason", async () => {
    statement.summary = summary({ situation: "diferenca", difference: "-10.00" });
    renderPage();
    expect(await screen.findByRole("button", { name: /Fechar mês/ })).toBeDisabled();
    expect(screen.getByText(/Fecha só com diferença zero/)).toBeInTheDocument();
  });

  it("reopens a closed month with a reason and hides line actions", async () => {
    statement.summary = summary({ situation: "fechado", closed_at: "2026-11-05T10:00:00Z", closed_by_name: "Lina" });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Reabrir mês/ }));
    expect(screen.queryByRole("button", { name: /Vincular PIX HOTEL/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: "Extrato corrigido" } });
    fireEvent.click(screen.getByRole("button", { name: "Reabrir" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/bank-months/reopen", { bank_account_id: "bank-1", month: "2026-10", expected_version: 4, reason: "Extrato corrigido" }));
  });

  it("undoes a match with a reason", async () => {
    renderPage();
    await screen.findByText("PIX HOTEL VILLAGE");
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Vinculadas" }));
    fireEvent.click(await screen.findByRole("button", { name: /Desfazer vínculo PIX CLIENTE/ }));
    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: "Vínculo errado" } });
    fireEvent.click(screen.getByRole("button", { name: "Desfazer" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/bank-lines/l-3/undo", { reason: "Vínculo errado" }));
  });

  it("creates an income entry from a line", async () => {
    state.command.mockResolvedValue({ account_missing: false });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Criar lançamento RENDIMENTO/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Criar e vincular" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/bank-lines/l-2/entries", expect.objectContaining({ kind: "rendimento", expected_version: 1 })));
  });
});
