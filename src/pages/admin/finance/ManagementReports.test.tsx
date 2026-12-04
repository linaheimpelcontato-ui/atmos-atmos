import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import AdminFinancePainel from "../AdminFinancePainel";
import AdminFinanceRelatorios from "../AdminFinanceRelatorios";
import ProjectResultPanel from "@/components/admin/finance/ProjectResultPanel";
import SavedFilters from "@/components/admin/finance/SavedFilters";
import { CashProjectionReport, ManagementDreReport } from "./ManagementReports";
import { dreTable, monthShort, num, presetRange, type Dre, type ProjectResult } from "./reports";

const state = vi.hoisted(() => ({ get: vi.fn(), command: vi.fn(), toast: vi.fn(), excel: vi.fn() }));
vi.mock("@/lib/financeApi", async importOriginal => ({
  ...await importOriginal<object>(),
  financeApiGet: (...a: unknown[]) => state.get(...a),
  financeApiCommand: (...a: unknown[]) => state.command(...a),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: state.toast }) }));
vi.mock("xlsx", async importOriginal => ({ ...await importOriginal<object>(), writeFile: (...a: unknown[]) => state.excel(...a) }));
vi.mock("./AdminFinanceReports", () => ({ default: () => <div>Relatórios antigos</div> }));
vi.mock("../AdminFinanceReports", () => ({ default: () => <div>Relatórios antigos</div> }));
vi.mock("@/integrations/supabase/client", () => {
  const q: any = { select: () => q, eq: () => q, order: () => Promise.resolve({ data: [{ id: "bank-1", name: "Nubank PJ" }] }) };
  return { supabase: { from: () => q } };
});

beforeAll(() => { Element.prototype.scrollIntoView = vi.fn(); });
afterEach(cleanup);

const months = { "2026-09": "130050.00", "2026-10": "13578.21" };
const dre: Dre = {
  basis: "competence", from: "2026-09-01", to: "2026-10-31", months: ["2026-09", "2026-10"], gross_revenue: "143628.21",
  pending_counts: { missing_competence: 0, unclassified: 0 },
  sections: [
    { key: "revenue", label: "Receita bruta", total: "143628.21", months, percent: "100.00",
      rows: [{ account_id: "acc-1", code: "1.01.001", name: "Venda principal", dre_group: "Receita bruta", total: "143628.21", months, percent: "100.00" }] },
    { key: "deduction", label: "Deduções", total: "-7803.00", months: { "2026-09": "-7803.00", "2026-10": "0" }, percent: "-5.43", rows: [] },
  ],
  subtotals: [{ key: "net_revenue", label: "Receita líquida", after: "deduction", total: "135825.21", months: { "2026-09": "122247.00", "2026-10": "13578.21" }, percent: "94.57" }],
};

const result = (over: Partial<ProjectResult> = {}): ProjectResult => ({
  project_id: "p-1", items: [], accounts: [
    { kind: "revenue", account_id: "acc-1", account_code: "1.01.001", account_name: "Venda principal", planned: "1000.00", realized: "1000.00", difference: "0", difference_percent: "0", count: 1 },
  ],
  planned: { revenue: "1000.00", das: "60.00", costs: "400.00", contribution: "540.00", margin_percent: "54.00", seller_commission: "54.00", profit: "486.00" },
  realized: { revenue: "1000.00", das: "60.00", costs: "380.00", contribution: "560.00", margin_percent: "56.00", seller_commission: "56.00", profit: "504.00" },
  das_rate: "6", das_allocation: [],
  seller_commission: { percent: "10", base: "560.00", final: "56.00", transaction_id: "t-9", current: "54.00", paid: "0", settled: false, version: 1 },
  outside: { planned: "0", realized: "0", count: 0 },
  project: { id: "p-1", name: "Galápagos · Cliente", kind: "proposal", status: "open", version: 4, segment: "b2b", start_date: null, end_date: null, closed_at: null, closed_by_name: null, closed_margin_percent: null },
  checklist: [
    { key: "received", label: "Tudo recebido", ok: true, count: 0 },
    { key: "commission", label: "Comissão do vendedor acertada", ok: false, count: 1 },
  ],
  ready_to_close: false, events: [], ...over,
});

beforeEach(() => {
  state.command.mockReset();
  state.toast.mockReset();
  state.excel.mockReset();
  state.get.mockReset().mockImplementation(async (path: string) => {
    if (path.startsWith("/saved-filters")) return { rows: [{ id: "f-1", screen: "dre-gerencial", name: "Só B2B", filters: { segment: "b2b", basis: "cash" }, updated_at: "" }] };
    if (path.startsWith("/reports/management-dre/detail")) return { rows: [{ movement_id: "m-1", transaction_id: "t-1", date: "2026-09-10", description: "Parcela 1 Galápagos", counterparty: "Cliente", type: "receivable", value: "130050.00", account_code: "1.01.001", account_name: "Venda principal", project_name: "Galápagos", status: "paid" }], total: "130050.00", truncated: false };
    if (path.startsWith("/reports/management-dre")) return dre;
    if (path.startsWith("/reports/cash-projection")) return {
      from: "2026-12-01", to: "2027-01-31", granularity: "month", today: "2026-12-04", opening: "1000.00", unassigned_projected: "0",
      periods: [
        { start: "2026-12-01", finish: "2026-12-31", inflow_realized: "500.00", outflow_realized: "200.00", inflow_projected: "0", outflow_projected: "100.00", overdue_projected: "100.00", opening: "1000.00", closing: "1200.00" },
        { start: "2027-01-01", finish: "2027-01-31", inflow_realized: "0", outflow_realized: "0", inflow_projected: "2000.00", outflow_projected: "300.00", overdue_projected: "0", opening: "1200.00", closing: "2900.00" },
      ],
      banks: [{ bank_account_id: "bank-1", name: "Nubank PJ", is_active: true, opening: "1000.00", inflows: "500.00", outflows: "200.00", closing: "1300.00" }],
    };
    if (path.startsWith("/management-panel")) return {
      today: "2026-12-04", from: "2026-01-01", to: "2026-12-31", segment: null,
      revenue: { month: "13578.21", year: "143628.21", period: "143628.21", month_start: "2026-12-01", year_start: "2026-01-01" },
      closed_projects: { count: 1, average_margin_percent: "42.16" },
      tickets: [{ segment: "b2b", projects: 1, revenue: "143628.21", people: 22, per_project: "143628.21", per_person: "6528.56" }],
      cash: { balance: "56655.88", average_expenses: "2000.00", months: "28.33", expenses_from: "2026-09-01", expenses_to: "2026-11-30" },
      pipeline: { count: 2, total: "99269.66" },
      next_30: { receivable: "5000.00", payable: "1200.00" },
      overdue: { receivable: "0", receivable_count: 0, payable: "300.00", payable_count: 1 },
    };
    if (path.startsWith("/projects/p-1/result")) return result();
    if (path === "/projects") return { rows: [{ id: "p-1", name: "Galápagos · Cliente", status: "open", segment: "b2b", start_date: null }] };
    return { rows: [] };
  });
});

describe("helpers dos relatórios", () => {
  it("monta os atalhos de período e a DRE para exportar", () => {
    expect(presetRange("month", new Date(2026, 11, 4))).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(presetRange("semester", new Date(2026, 1, 10))).toEqual({ from: "2026-01-01", to: "2026-06-30" });
    expect(presetRange("year", new Date(2026, 5, 1))).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(monthShort("2026-09")).toBe("set/26");
    expect(num("68054.64")).toBe("68.054,64");
    const t = dreTable(dre);
    expect(t.head).toEqual(["Conta", "set/26", "out/26", "Total", "% RB"]);
    expect(t.rows.map(r => r[0])).toEqual(["RECEITA BRUTA", "   1.01.001 Venda principal", "DEDUÇÕES", "= Receita líquida"]);
    expect(t.rows[3][3]).toBe("135.825,21");
  });
});

describe("Painel de gestão", () => {
  it("mostra os números e liga cada um à tela dos lançamentos", async () => {
    render(<MemoryRouter><AdminFinancePainel /></MemoryRouter>);
    const year = await screen.findByTestId("card-revenue-year");
    expect(year.textContent).toContain("143.628,21");
    expect(year.closest("a")?.getAttribute("href")).toBe("/admin/financeiro/relatorios?tab=dre");
    expect(screen.getByTestId("card-margin").textContent).toContain("42,16%");
    expect(screen.getByTestId("card-cash").textContent).toContain("28,3 meses");
    expect(screen.getByTestId("card-pipeline").textContent).toContain("99.269,66");
    expect(screen.getByTestId("card-tickets").textContent).toContain("6.528,56");
    expect(screen.getByTestId("card-overdue-payable").closest("a")?.getAttribute("href")).toBe("/admin/financeiro/contas-pagar?window=overdue");
    expect(screen.queryByTestId("card-overdue-receivable")).toBeNull();
    expect(screen.getByTestId("card-receivable-30").closest("a")?.getAttribute("href")).toBe("/admin/financeiro/contas-receber?window=30");
    expect(state.get.mock.calls[0][0]).toMatch(/^\/management-panel\?from=\d{4}-01-01&to=\d{4}-12-31$/);
  });
});

describe("DRE gerencial", () => {
  it("mostra seções, contas e subtotais; o valor abre os lançamentos; exporta Excel", async () => {
    render(<MemoryRouter><ManagementDreReport /></MemoryRouter>);
    const table = await screen.findByTestId("dre-table");
    expect(within(screen.getByTestId("dre-section-revenue")).getByText("Receita bruta")).toBeTruthy();
    expect(within(screen.getByTestId("dre-sub-net_revenue")).getByText("= Receita líquida")).toBeTruthy();
    fireEvent.click(within(table).getAllByText("130.050,00")[1]);
    expect(await screen.findByText("Parcela 1 Galápagos")).toBeTruthy();
    const detail = state.get.mock.calls.map(c => c[0] as string).find(p => p.startsWith("/reports/management-dre/detail"))!;
    expect(detail).toContain("account_id=acc-1");
    expect(detail).toContain("month=2026-09");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: /Excel/ }));
    expect(state.excel).toHaveBeenCalledWith(expect.anything(), expect.stringMatching(/^dre-gerencial-.*\.xlsx$/));
  });

  it("aplica um filtro salvo e salva o atual com nome", async () => {
    state.command.mockResolvedValue({ id: "f-2", name: "Ano caixa" });
    render(<MemoryRouter><ManagementDreReport /></MemoryRouter>);
    await screen.findByTestId("dre-table");
    fireEvent.click(screen.getByRole("combobox", { name: "Filtros salvos" }));
    fireEvent.click(await screen.findByRole("option", { name: "Só B2B" }));
    await waitFor(() => expect(state.get.mock.calls.some(c => String(c[0]).startsWith("/reports/management-dre?") && String(c[0]).includes("basis=cash") && String(c[0]).includes("segment=b2b"))).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: /Salvar filtro/ }));
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Ano caixa" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/saved-filters", expect.objectContaining({ screen: "dre-gerencial", name: "Ano caixa", filters: expect.objectContaining({ basis: "cash", segment: "b2b" }) })));
  });
});

describe("Fluxo de caixa", () => {
  it("mostra realizado, previsto, vencidos e saldo por conta", async () => {
    render(<MemoryRouter><CashProjectionReport /></MemoryRouter>);
    const table = await screen.findByTestId("cash-table");
    expect(within(table).getByText("dez/26")).toBeTruthy();
    expect(within(table).getByText("projetado")).toBeTruthy();
    expect(within(table).getByText("2.900,00")).toBeTruthy();
    expect(within(table).getByText(/previstos incluem 100,00 vencidos/)).toBeTruthy();
    expect(screen.getByText("1.300,00")).toBeTruthy();
  });
});

describe("Relatórios", () => {
  it("abre na aba pedida pelo link e mantém os consolidados antigos", async () => {
    render(<MemoryRouter initialEntries={["/admin/financeiro/relatorios?tab=projetos"]}><AdminFinanceRelatorios /></MemoryRouter>);
    const list = await screen.findByTestId("project-results");
    await waitFor(() => expect(within(list).getByText("1.000,00 / 1.000,00")).toBeTruthy());
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Consolidados" }));
    expect(await screen.findByText("Relatórios antigos")).toBeTruthy();
  });
});

describe("Resultado do projeto", () => {
  it("mostra previsto × realizado e só deixa fechar com o checklist completo", async () => {
    state.command.mockResolvedValue({});
    render(<ProjectResultPanel projectId="p-1" />);
    await screen.findByTestId("project-result");
    expect(screen.getByText("Lucro do projeto").closest("tr")!.textContent).toContain("504,00");
    expect(screen.getByRole("button", { name: /Fechar projeto/ }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByTestId("checklist").textContent).toMatch(/= R\$\s56,00/);
    fireEvent.click(screen.getByRole("button", { name: "Acertar comissão" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/projects/p-1/seller-commission", { expected_version: 4 }));
  });

  it("projeto fechado mostra a margem travada e pede motivo para reabrir", async () => {
    state.get.mockImplementation(async () => result({
      ready_to_close: true,
      project: { ...result().project, status: "closed", closed_at: "2026-12-04T10:00:00Z", closed_by_name: "Lina", closed_margin_percent: "56.00" },
    }));
    state.command.mockResolvedValue({});
    render(<ProjectResultPanel projectId="p-1" />);
    expect(await screen.findByText(/margem travada 56%/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Fechar projeto/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Reabrir projeto/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Nota do hotel corrigida" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Reabrir" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/projects/p-1/reopen", { expected_version: 4, reason: "Nota do hotel corrigida" }));
  });
});

describe("Filtros salvos", () => {
  it("apaga o filtro escolhido", async () => {
    state.command.mockResolvedValue({});
    const apply = vi.fn();
    render(<SavedFilters screen="dre-gerencial" current={{ a: 1 }} onApply={apply} />);
    fireEvent.click(await screen.findByRole("combobox", { name: "Filtros salvos" }));
    fireEvent.click(await screen.findByRole("option", { name: "Só B2B" }));
    expect(apply).toHaveBeenCalledWith({ segment: "b2b", basis: "cash" });
    fireEvent.click(screen.getByRole("button", { name: "Apagar filtro salvo" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/saved-filters/f-1/delete", {}));
  });
});
