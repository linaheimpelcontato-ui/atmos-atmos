import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import AdminFinanceContas from "./AdminFinanceContas";
import { methodFee, parseMoney, payablesQuery, emptyFilters, statusLabel } from "./finance/payables";

const state = vi.hoisted(() => ({ get: vi.fn(), command: vi.fn(), toast: vi.fn(), upload: vi.fn(), remove: vi.fn() }));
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
  const storage = { from: () => ({ upload: (...a: unknown[]) => state.upload(...a), remove: (...a: unknown[]) => state.remove(...a) }) };
  return { supabase: { from: (t: string) => chain(t), storage } };
});

const row = (over: Record<string, unknown>) => ({
  id: "t-1", type: "payable", description: "Hotel Village", amount: "1000.00", paid_amount: "0", balance: "1000.00", difference: null,
  closure_reason: null, due_date: "2026-12-10", competence_date: "2026-12-01", paid_date: null, status: "pending", display_status: "previsto",
  counterparty: "Hotel", supplier_id: "sup-1", prospect_id: null, project_id: "p-1", project_name: "Galápagos · Cliente", proposal_id: null,
  account_id: null, account_code: null, account_name: null, installment_number: null, installment_total: null, origin_type: "proposal_item",
  invoice_number: null, notes: null, estimate: false, values_confirmed: false, finance_managed: true, version: 3,
  document_status: null, document_status_label: null, document_concludes: false, document_note: null, documents_count: 0, open_pendencies: 0, third_party: false, ...over,
});
const bucket = (count: number, amount: string) => ({ count, amount });
const summary = {
  payable: { overdue: bucket(1, "50.00"), due_3: bucket(1, "1000.00"), due_7: bucket(2, "1100.00"), due_30: bucket(3, "1500.00"), until_month_end: "1100.00" },
  receivable: { overdue: bucket(0, "0"), due_3: bucket(0, "0"), due_7: bucket(0, "0"), due_30: bucket(1, "2000.00"), until_month_end: "0" },
  today: "2026-12-03", month_end: "2026-12-31", banks: [], cash_balance: "5000.00", expected_month_end_balance: "3900.00", notes: "",
};
const credit = { id: "pm-1", name: "Crédito PagBank", fee_percent: "4.99", fee_fixed: null, installment_fees: { "3": "5.00" }, is_active: true };

beforeAll(() => { Element.prototype.scrollIntoView = vi.fn(); });
let rows: unknown[] = [];
let docs: unknown[] = [];
const statuses = [
  { key: "pendente", label: "Pendente", concludes: false, sort_order: 10, is_active: true, is_system: true, version: 1, in_use: 0 },
  { key: "conferido", label: "Conferido", concludes: true, sort_order: 70, is_active: true, is_system: true, version: 1, in_use: 0 },
  { key: "conferido_ressalva", label: "Conferido com ressalva", concludes: true, sort_order: 80, is_active: true, is_system: true, version: 1, in_use: 0 },
];
beforeEach(() => {
  rows = [row({}), row({ id: "t-2", description: "DAS 12/2026 (previsão)", origin_type: "das", estimate: true, amount: "120.00", balance: "120.00", counterparty: "Receita Federal (DAS)", project_id: null, project_name: null })];
  state.get.mockReset().mockImplementation(async (path: string) => {
    if (path.startsWith("/payables/summary")) return summary;
    if (path.startsWith("/payables")) return { rows, total: rows.length, truncated: false };
    if (path === "/partners") return { rows: [{ id: "lina", name: "Lina", is_active: true }] };
    if (path === "/payment-methods") return { rows: [credit] };
    if (path === "/projects") return { rows: [{ id: "p-1", name: "Galápagos · Cliente" }] };
    if (path === "/document-statuses") return { rows: statuses };
    if (path.startsWith("/documents")) return { rows: docs };
    return { rows: [] };
  });
  state.command.mockReset().mockResolvedValue({});
  state.upload.mockReset().mockResolvedValue({ error: null });
  state.remove.mockReset().mockResolvedValue({ error: null });
  docs = [];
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
  it("opens already filtered when the management panel links with ?window", async () => {
    render(<MemoryRouter initialEntries={["/admin/financeiro/contas-pagar?window=overdue"]}><AdminFinanceContas initialTab="payable" /></MemoryRouter>);
    await waitFor(() => expect(state.get.mock.calls.some(c => String(c[0]).startsWith("/payables?") && String(c[0]).includes("window=overdue"))).toBe(true));
    expect((await screen.findByTestId("card-overdue")).getAttribute("aria-pressed")).toBe("true");
  });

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

  it("does not book the fee as expense when the client paid the surcharge", async () => {
    rows = [row({ id: "r-1", type: "receivable", description: "Parcela 1/2", counterparty: "Cliente", amount: "2000.00", balance: "2000.00" })];
    state.command.mockResolvedValue({ settlement_id: "s-1", fee_status: "none" });
    renderPage("receivable");
    fireEvent.click(within(await screen.findByTestId("row-r-1")).getByRole("button", { name: /Receber/ }));
    fireEvent.click(await screen.findByRole("combobox", { name: "Forma" }));
    fireEvent.click(await screen.findByRole("option", { name: "Crédito PagBank" }));
    fireEvent.click(await screen.findByLabelText(/O cliente pagou a taxa/));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar baixa" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/transactions/r-1/settlements", expect.objectContaining({ fee_amount: 0, payment_method_id: "pm-1" })));
  });

  it("shows the document status column and filters by it", async () => {
    rows = [row({ document_status: "pendente", document_status_label: "Pendente", open_pendencies: 1, paid_amount: "1000.00", balance: "0", display_status: "pago" })];
    renderPage();
    const cell = await screen.findByTestId("docs-t-1");
    expect(cell).toHaveTextContent("Pendente");
    expect(cell).toHaveTextContent("1 pend.");
    fireEvent.click(screen.getByRole("combobox", { name: "Status documental" }));
    fireEvent.click(await screen.findByRole("option", { name: "Sem status" }));
    await waitFor(() => expect(state.get).toHaveBeenCalledWith("/payables?tab=payable&status=abertas&document_status=sem"));
  });

  it("confers the document status with a ressalva only when a note is given", async () => {
    rows = [row({ third_party: true, document_status: "recebido", document_status_label: "Recebido", documents_count: 1 })];
    docs = [{ id: "d-1", kind: "nfse", direction: "recebido", number: "12", issue_date: "2026-12-01", issuer_name: "Hotel", issuer_document: null, amount: "950.00",
      tax_base: null, cbs: null, ibs: null, storage_path: "2026/12/x/nota.pdf", file_name: "nota.pdf", mime_type: "application/pdf", size_bytes: 2048,
      project_id: null, project_name: null, notes: null, created_at: "2026-12-03T10:00:00Z", version: 1, amount_difference: "-50.00",
      links: [{ transaction_id: "t-1", settlement_id: null, description: "Hotel Village", type: "payable", amount: "1000.00", due_date: "2026-12-10", document_status: "recebido", document_status_label: "Recebido" }] }];
    renderPage();
    fireEvent.click(await screen.findByTestId("docs-t-1"));
    expect(await screen.findByTestId("doc-d-1")).toHaveTextContent("Valor da nota difere do pago");
    expect(screen.getByRole("alert")).toHaveTextContent("Conta de terceiro");
    expect(state.get).toHaveBeenCalledWith("/documents?transaction_id=t-1");
    fireEvent.click(screen.getByRole("combobox", { name: "Novo status documental" }));
    fireEvent.click(await screen.findByRole("option", { name: /Conferido com ressalva/ }));
    fireEvent.click(screen.getByRole("button", { name: "Gravar status" }));
    expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Explique a ressalva" }));
    expect(state.command).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Observação/), { target: { value: "Nota de 950; pago 1.000" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar status" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/transactions/t-1/document-status",
      { expected_version: 3, status: "conferido_ressalva", note: "Nota de 950; pago 1.000" }));
  });

  it("warns about a third-party account and attaches the receipt to the settlement", async () => {
    rows = [row({ third_party: true })];
    state.command.mockImplementation(async (path: string) => (path.includes("/settlements") ? { settlement_id: "s-9" } : {}));
    renderPage();
    fireEvent.click(within(await screen.findByTestId("row-t-1")).getByRole("button", { name: /Pagar/ }));
    expect(await screen.findByTestId("third-party-alert")).toHaveTextContent("Conta de terceiro");
    fireEvent.click(screen.getByRole("combobox", { name: "Forma" }));
    fireEvent.click(await screen.findByRole("option", { name: "Outra (escrever)" }));
    fireEvent.change(screen.getByLabelText("Qual forma"), { target: { value: "Pix" } });
    const file = new File(["%PDF"], "Comprovante Pix.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByLabelText("Anexar arquivo (opcional)"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar baixa" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/documents", expect.objectContaining({
      kind: "comprovante", direction: "recebido", links: [{ transaction_id: "t-1", settlement_id: "s-9" }],
    })));
    const path = state.upload.mock.calls[0][0] as string;
    expect(path).toMatch(/^\d{4}\/\d{2}\/[0-9a-f-]{36}\/Comprovante-Pix\.pdf$/);
    expect(state.command.mock.calls.find(c => c[0] === "/documents")?.[1]).toMatchObject({ storage_path: path });
  });
});
