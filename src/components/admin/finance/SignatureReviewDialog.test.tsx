import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SignatureReviewDialog, { buildConditions, initialEdits, type FinancialDraft } from "./SignatureReviewDialog";

const state = vi.hoisted(() => ({ get: vi.fn(), command: vi.fn(), toast: vi.fn() }));
vi.mock("@/lib/financeApi", async importOriginal => ({
  ...await importOriginal<object>(),
  financeApiGet: (...a: unknown[]) => state.get(...a),
  financeApiCommand: (...a: unknown[]) => state.command(...a),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: state.toast }) }));

const draft: FinancialDraft = {
  proposal_id: "p-1", proposal_version: 7, calculation_version: "atmos-2026-12-v2", segment: "b2b",
  contract_status: "signed", contract_signed_on: "2026-12-03", trip_start: "2027-03-10", trip_end: "2027-03-12",
  project: { id: null, name: "Galápagos · Cliente", status: null },
  origins: [
    { key: "customer_principal", type: "receivable", origin_type: "customer_principal", amount: "980.00", description: "Proposta P-1", counterparty_name: "Cliente", prospect_id: "c-1" },
    { key: "service_cost:i-1", type: "payable", origin_type: "service_cost", amount: "200.00", description: "Cachoeira · Dia 1", counterparty_name: "Fornecedor A", supplier_id: "s-1", service_date: "2027-03-10" },
    { key: "service_cost:i-2", type: "payable", origin_type: "service_cost", amount: "50.00", description: "Lanche · Dia 2", counterparty_name: null, supplier_id: null },
    { key: "seller_commission", type: "commission_out", origin_type: "seller_commission", amount: "73.00", description: "Comissão vendedor (estimativa, acerto no fechamento)", counterparty_name: "Vendedor", seller_id: "v-1", estimate: true },
  ],
  conditions: [
    { origin: "customer_principal", installments: [
      { number: 1, amount: "98.00", due_date: "2026-12-03", label: "Na assinatura" },
      { number: 2, amount: "392.00", due_date: "2026-12-10", label: "3 meses antes da viagem" },
      { number: 3, amount: "490.00", due_date: "2027-03-03", label: "7 dias antes da viagem" },
    ] },
    { origin: "service_cost:i-1", installments: [{ number: 1, amount: "200.00", due_date: "2027-03-09", label: "1 dia antes do passeio" }] },
    { origin: "service_cost:i-2", installments: [{ number: 1, amount: "50.00", due_date: null, label: "A definir (caso a caso)" }] },
    { origin: "seller_commission", installments: [{ number: 1, amount: "73.00", due_date: "2027-03-12", label: "Fim da viagem" }] },
  ],
  pending_items: [{ code: "SUPPLIER_REQUIRED", origin: "service_cost:i-2" }],
  confirmed: false,
};

beforeEach(() => {
  state.get.mockReset().mockResolvedValue(draft);
  state.command.mockReset();
  state.toast.mockReset();
});
afterEach(cleanup);

describe("buildConditions", () => {
  it("sends the installments as shown and flags sums that do not match", () => {
    const edits = initialEdits(draft);
    const ok = buildConditions(draft.origins, edits);
    expect(ok.problems).toEqual({});
    expect(ok.conditions[0]).toEqual({ origin: "customer_principal", installments: [
      { number: 1, amount: "98.00", due_date: "2026-12-03" },
      { number: 2, amount: "392.00", due_date: "2026-12-10" },
      { number: 3, amount: "490.00", due_date: "2027-03-03" },
    ] });
    expect(ok.conditions[2].installments[0].due_date).toBeNull();
    edits.customer_principal[0].amount = "100,00";
    expect(buildConditions(draft.origins, edits).problems.customer_principal).toMatch(/somam R\$\s?982,00/);
  });
});

describe("Resumo da assinatura", () => {
  it("shows what the contract generates, grouped, with pendencies", async () => {
    render(<SignatureReviewDialog proposalId="p-1" open onOpenChange={() => {}} />);
    expect(await screen.findByText("Galápagos · Cliente")).toBeInTheDocument();
    expect(state.get).toHaveBeenCalledWith("/proposals/p-1/financial-draft");
    expect(screen.getByText("A receber do cliente")).toBeInTheDocument();
    expect(screen.getByText("A pagar a fornecedores")).toBeInTheDocument();
    expect(screen.getByText("Comissões")).toBeInTheDocument();
    expect(screen.getByText("Estimativa")).toBeInTheDocument();
    expect(screen.getByTestId("signature-pending")).toHaveTextContent("Item sem fornecedor");
  });

  it("warns when an installment falls before the signature", async () => {
    render(<SignatureReviewDialog proposalId="p-1" open onOpenChange={() => {}} />);
    const due = await screen.findByLabelText("Vencimento da parcela 2 de Proposta P-1");
    expect(screen.queryByText(/Vence antes da assinatura/)).not.toBeInTheDocument();
    fireEvent.change(due, { target: { value: "2026-12-02" } });
    expect(screen.getByText(/Vence antes da assinatura/)).toBeInTheDocument();
  });

  it("previews with the edited dates, then confirms with the preview hash", async () => {
    state.command
      .mockResolvedValueOnce({ preview_id: "pv-1", plan_hash: "h-1", lines: [1, 2, 3, 4, 5, 6], pending_items: [{ code: "SUPPLIER_REQUIRED", origin: "service_cost:i-2" }], ready: true })
      .mockResolvedValueOnce({ ids: [] });
    const onConfirmed = vi.fn();
    render(<SignatureReviewDialog proposalId="p-1" open onOpenChange={() => {}} onConfirmed={onConfirmed} />);
    const due = await screen.findByLabelText("Vencimento da parcela 1 de Lanche · Dia 2");
    fireEvent.change(due, { target: { value: "2027-03-11" } });
    fireEvent.click(screen.getByRole("button", { name: "Conferir lançamentos" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledTimes(1));
    const [path, body] = state.command.mock.calls[0];
    expect(path).toBe("/proposals/p-1/financial-preview");
    expect(body.expected_version).toBe(7);
    expect(body.conditions.find((c: { origin: string }) => c.origin === "service_cost:i-2").installments[0].due_date).toBe("2027-03-11");
    expect(await screen.findByTestId("signature-preview")).toHaveTextContent("6 conta(s)");
    fireEvent.click(screen.getByRole("button", { name: "Confirmar e lançar" }));
    await waitFor(() => expect(state.command).toHaveBeenLastCalledWith("/proposals/p-1/financial-confirmation", { preview_id: "pv-1", plan_hash: "h-1", expected_version: 7 }));
    expect(onConfirmed).toHaveBeenCalled();
  });

  it("does not allow confirming when the contract is not signed", async () => {
    state.get.mockResolvedValue({ ...draft, contract_status: "sent" });
    render(<SignatureReviewDialog proposalId="p-1" open onOpenChange={() => {}} />);
    expect(await screen.findByText(/não está marcado como assinado/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Conferir lançamentos" })).toBeDisabled();
  });
});
