import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import TaxTab from "./TaxTab";
import CbsIbsReport, { cbsIbsTables, type CbsIbsData } from "./CbsIbsReport";
import DocumentDialog from "./DocumentDialog";
import type { FinanceDocument } from "./documents";

const state = vi.hoisted(() => ({ get: vi.fn(), command: vi.fn(), patch: vi.fn(), toast: vi.fn() }));
vi.mock("@/lib/financeApi", async importOriginal => ({
  ...await importOriginal<object>(),
  financeApiGet: (...a: unknown[]) => state.get(...a),
  financeApiCommand: (...a: unknown[]) => state.command(...a),
  financeApiPatch: (...a: unknown[]) => state.patch(...a),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: state.toast }) }));
vi.mock("@/hooks/useFinanceRole", () => ({ useFinanceRole: () => ({ role: "admin", sellerName: null, loading: false }) }));

beforeAll(() => { Element.prototype.scrollIntoView = vi.fn(); Element.prototype.hasPointerCapture = vi.fn(() => false); Element.prototype.releasePointerCapture = vi.fn(); });
afterEach(cleanup);
beforeEach(() => { state.get.mockReset(); state.command.mockReset(); state.patch.mockReset(); state.toast.mockReset(); });

const pick = async (label: string, option: string | RegExp) => {
  fireEvent.keyDown(screen.getByLabelText(label), { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};

const config = {
  regimes: [], current_regime: null, cbs_rate: null, ibs_rate: null,
  rules: [
    { supplier_regime: "simples", credit_percent: null, notes: "A verificar com a contabilidade.", version: 1 },
    { supplier_regime: "mei", credit_percent: null, notes: null, version: 1 },
    { supplier_regime: "regular", credit_percent: null, notes: null, version: 2 },
  ],
  settings: { das_rate: "6.00", das_due_day: 20, version: 4 },
};

describe("Impostos (8.3)", () => {
  it("sem regime avisa; cadastra regime pelo mês e salva a regra de crédito", async () => {
    state.get.mockResolvedValue(config);
    state.command.mockResolvedValue({});
    state.patch.mockResolvedValue({});
    render(<TaxTab />);
    expect((await screen.findByRole("alert")).textContent).toContain("a verificar");
    fireEvent.change(screen.getByLabelText("Mês de início"), { target: { value: "2027-01" } });
    await pick("Regime da ATMOS", "Simples Nacional · CBS/IBS por fora");
    fireEvent.click(screen.getByRole("button", { name: "Adicionar" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/tax-regimes", { start_date: "2027-01-01", regime: "simples_fora", notes: null }));

    const rules = screen.getByTestId("cbs-ibs-rules");
    fireEvent.change(within(rules).getByLabelText("Crédito Regime regular"), { target: { value: "150" } });
    fireEvent.click(within(rules).getAllByRole("button", { name: "Salvar" })[2]);
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Percentual inválido" })));
    fireEvent.change(within(rules).getByLabelText("Crédito Regime regular"), { target: { value: "100" } });
    fireEvent.click(within(rules).getAllByRole("button", { name: "Salvar" })[2]);
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith("/cbs-ibs-rules/regular", { expected_version: 2, credit_percent: "100.00", notes: null }));
  });

  it("salva alíquotas CBS/IBS e o DAS, com vazio = a verificar", async () => {
    state.get.mockResolvedValue(config);
    state.patch.mockResolvedValueOnce({ ...config, settings: { ...config.settings, version: 5 } }).mockResolvedValue({});
    render(<TaxTab />);
    await screen.findByLabelText("CBS %");
    fireEvent.change(screen.getByLabelText("CBS %"), { target: { value: "8,8" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar alíquotas" }));
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith("/tax-settings", { expected_version: 5, das_rate: "6.00", das_due_day: 20 }));
    expect(state.patch).toHaveBeenNthCalledWith(1, "/cbs-ibs-rates", { expected_version: 4, cbs_rate: "8.80", ibs_rate: null });
  });
});

const report: CbsIbsData = {
  month: "2027-02-01", atmos_regime: "simples_fora", cbs_rate: null, ibs_rate: null,
  received: [
    { document_id: "d1", kind: "nfse", number: "10", issue_date: "2027-02-05", issuer_name: "Transportes", amount: "1000.00", tax_base: "1000.00", cbs: "9.00", ibs: "1.00",
      supplier_regime: "regular", project_name: "Viagem", credit: { status: "aproveitavel", reason: null, amount: "10.00" } },
    { document_id: "d2", kind: "nfe", number: "11", issue_date: "2027-02-20", issuer_name: "Mercado", amount: "200.00", tax_base: null, cbs: "1.80", ibs: "0.20",
      supplier_regime: null, project_name: null, credit: { status: "a_verificar", reason: "Regime do fornecedor a verificar.", amount: null } },
  ],
  emitted: [{ document_id: "d3", kind: "nfse", number: "5", issue_date: "2027-02-25", amount: "5000.00", tax_base: null, cbs: "45.00", ibs: "5.00", tax_classification_code: null, project_name: "Viagem" }],
  totals: { received_cbs: "10.80", received_ibs: "1.20", credit: "10.00", to_verify: 1, emitted_cbs: "45.00", emitted_ibs: "5.00", emitted_without_code: 1 },
};

describe("Relatório Crédito CBS/IBS (8.3)", () => {
  it("mostra crédito, notas a verificar e emitidas sem classificação", async () => {
    state.get.mockResolvedValue(report);
    render(<CbsIbsReport />);
    const totals = await screen.findByTestId("cbs-ibs-totals");
    expect(totals.textContent).toContain("10,00");
    expect(totals.textContent).toContain("1 nota(s) a verificar");
    expect(totals.textContent).toContain("1 sem classificação tributária");
    expect(screen.getByTestId("cbs-ibs-received").textContent).toContain("Regime do fornecedor a verificar.");
    expect(state.get.mock.calls[0][0]).toMatch(/^\/reports\/cbs-ibs\?month=\d{4}-\d{2}-01$/);
  });

  it("tabelas do Excel/PDF levam o total e o motivo", () => {
    const [received, emitted] = cbsIbsTables(report);
    expect(received.rows.at(-1)).toEqual(["Total", "", "", "", "", "", "10,80", "1,20", "10,00", "1 a verificar"]);
    expect(received.rows[1][8]).toBe("A verificar");
    expect(emitted.rows[0][7]).toBe("A verificar");
  });
});

describe("Documento com dados de CBS/IBS (8.3)", () => {
  const base: FinanceDocument = {
    id: "doc-1", kind: "nfse", direction: "recebido", number: "10", issue_date: "2027-02-05", issuer_name: "Transportes", issuer_document: null,
    amount: "1000.00", tax_base: null, cbs: "9.00", ibs: "1.00", storage_path: "x", file_name: "nota.pdf", mime_type: null, size_bytes: null,
    project_id: null, project_name: null, notes: null, created_at: "2027-02-05T10:00:00Z", version: 3, amount_difference: null, links: [],
    supplier_regime: null, effective_supplier_regime: "regular", tax_classification_code: null,
    cbs_ibs_credit: { status: "aproveitavel", reason: null, amount: "10.00" },
  };

  it("nota recebida mostra o crédito e grava o regime do emitente", async () => {
    state.patch.mockResolvedValue(base);
    render(<DocumentDialog open onOpenChange={() => {}} document={base} onSaved={() => {}} />);
    expect(screen.getByTestId("doc-credit").textContent).toContain("Aproveitável");
    await pick("Regime do emitente", "MEI");
    fireEvent.click(screen.getByRole("button", { name: /Salvar/ }));
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith("/documents/doc-1", expect.objectContaining({ supplier_regime: "mei", tax_classification_code: null })));
  });

  it("nota emitida grava o código de classificação tributária", async () => {
    state.patch.mockResolvedValue(base);
    render(<DocumentDialog open onOpenChange={() => {}} document={{ ...base, direction: "emitido", cbs_ibs_credit: null }} onSaved={() => {}} />);
    fireEvent.change(screen.getByLabelText("Código de classificação tributária"), { target: { value: "000001" } });
    fireEvent.click(screen.getByRole("button", { name: /Salvar/ }));
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith("/documents/doc-1", expect.objectContaining({ tax_classification_code: "000001", supplier_regime: null })));
  });
});
