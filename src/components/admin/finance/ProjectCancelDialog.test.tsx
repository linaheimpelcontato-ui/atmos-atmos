import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import ProjectCancelDialog, { type CancelDraft } from "./ProjectCancelDialog";
import SettleDialog from "@/pages/admin/finance/SettleDialog";
import type { PayableRow } from "@/pages/admin/finance/payables";

const state = vi.hoisted(() => ({ get: vi.fn(), command: vi.fn(), toast: vi.fn() }));
vi.mock("@/lib/financeApi", async importOriginal => ({
  ...await importOriginal<object>(),
  financeApiGet: (...a: unknown[]) => state.get(...a),
  financeApiCommand: (...a: unknown[]) => state.command(...a),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: state.toast }) }));

beforeAll(() => { Element.prototype.scrollIntoView = vi.fn(); Element.prototype.hasPointerCapture = vi.fn(() => false); Element.prototype.releasePointerCapture = vi.fn(); });
afterEach(cleanup);
beforeEach(() => { state.get.mockReset(); state.command.mockReset(); state.toast.mockReset(); });

const pick = async (label: string, option: string | RegExp) => {
  fireEvent.keyDown(screen.getByLabelText(label), { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};

const draft: CancelDraft = {
  project: { id: "p-1", name: "Roteiro · Cliente", version: 3, status: "open" },
  received: "1000.00", client_credit_balance: "0", cancellations: [],
  titles: [
    { id: "r-2", type: "receivable", description: "Parcela 2/2", amount: "1000.00", due_date: "2027-01-10", status: "pending", paid: "0", balance: "1000.00", closed: false, counterparty: "Cliente" },
    { id: "f-1", type: "payable", description: "Van", amount: "600.00", due_date: "2026-12-10", status: "partial", paid: "180.00", balance: "420.00", closed: false, counterparty: "Transportes" },
  ],
};

describe("Cancelamento do projeto (8.2)", () => {
  it("total exige destinar todo o recebido e envia reembolso, crédito e sinal devolvido", async () => {
    state.get.mockResolvedValue(draft);
    state.command.mockResolvedValue({ status: "cancelled" });
    const done = vi.fn();
    render(<ProjectCancelDialog projectId="p-1" open onOpenChange={() => {}} onDone={done} />);
    expect((await screen.findByTestId("cancel-received")).textContent).toContain("1.000,00");
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "Cliente desistiu" } });
    fireEvent.change(screen.getByLabelText("Reembolso"), { target: { value: "600,00" } });
    expect(screen.getByTestId("cancel-remaining").textContent).toContain("Falta destinar");
    expect((screen.getByRole("button", { name: "Revisar" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Crédito p/ viagem futura"), { target: { value: "400,00" } });
    await pick("Sinal de Transportes", "Devolvido");
    fireEvent.click(screen.getByRole("button", { name: "Revisar" }));
    expect((await screen.findByTestId("cancel-review")).textContent).toContain("Transportes: devolve");
    fireEvent.click(screen.getByRole("button", { name: "Confirmar cancelamento" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/projects/p-1/cancel", expect.objectContaining({
      expected_version: 3, total: true, reason: "Cliente desistiu", refund_amount: "600.00", credit_amount: "400.00",
      suppliers: [expect.objectContaining({ transaction_id: "f-1", outcome: "returned", amount: "180.00" })],
    })));
    expect(done).toHaveBeenCalled();
  });

  it("parcial envia só as contas marcadas", async () => {
    state.get.mockResolvedValue(draft);
    state.command.mockResolvedValue({});
    render(<ProjectCancelDialog projectId="p-1" open onOpenChange={() => {}} onDone={() => {}} />);
    await screen.findByTestId("cancel-received");
    await pick("Tipo de cancelamento", "Parcial (cancelar só algumas contas)");
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "Tirou um dia" } });
    fireEvent.click(screen.getByLabelText("Cancelar Parcela 2/2"));
    fireEvent.click(screen.getByRole("button", { name: "Revisar" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar cancelamento" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/projects/p-1/cancel", { expected_version: 3, reason: "Tirou um dia", total: false, cancel_ids: ["r-2"] }));
  });
});

describe("Baixa com crédito do cliente (8.2)", () => {
  const row = {
    id: "r-9", type: "receivable", description: "Nova viagem 1/1", amount: "300.00", paid_amount: "0", balance: "300.00", due_date: "2027-02-01",
    status: "pending", display_status: "a_vencer", counterparty: "Cliente", supplier_id: null, prospect_id: "c-1", version: 2,
  } as unknown as PayableRow;

  it("mostra o saldo e baixa sem banco nem forma", async () => {
    state.get.mockResolvedValue({ balance: "400.00" });
    state.command.mockResolvedValue({ settlement_id: "s-1" });
    render(<SettleDialog tab="receivable" rows={[row]} banks={[{ id: "b-1", name: "Nubank" }, { id: "b-2", name: "PagBank" }]} partners={[]} methods={[]} open onOpenChange={() => {}} onDone={() => {}} />);
    await waitFor(() => expect(state.get).toHaveBeenCalledWith("/client-credits?prospect_id=c-1"));
    await pick("Conta que recebeu", /Crédito do cliente \(saldo R\$\s400,00\)/);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar baixa" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/transactions/r-9/settlements", expect.objectContaining({ client_credit: true, amount: "300.00", expected_version: 2 })));
    const body = state.command.mock.calls[0][1] as Record<string, unknown>;
    expect(body.bank_account_id).toBeUndefined();
    expect(body.payment_method_id).toBeUndefined();
  });
});
