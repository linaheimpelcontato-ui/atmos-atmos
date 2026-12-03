import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PaymentMethodsTab, { toDecimal } from "./PaymentMethodsTab";

const state = vi.hoisted(() => ({ get: vi.fn(), command: vi.fn(), patch: vi.fn(), toast: vi.fn() }));
vi.mock("@/lib/financeApi", async importOriginal => ({
  ...await importOriginal<object>(),
  financeApiGet: (...a: unknown[]) => state.get(...a),
  financeApiCommand: (...a: unknown[]) => state.command(...a),
  financeApiPatch: (...a: unknown[]) => state.patch(...a),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: state.toast }) }));

const credit = {
  id: "pm-1", name: "Crédito – maquininha PagBank", fee_percent: "4.9900", fee_fixed: null, installment_fees: { "12": "22.59" },
  settlement_days: null, fee_payer: null, bank_account_id: null, notes: "A verificar.", is_active: true, version: 3,
};

beforeEach(() => {
  state.get.mockReset().mockResolvedValue({ rows: [credit] });
  state.command.mockReset().mockResolvedValue({});
  state.patch.mockReset().mockResolvedValue({});
  state.toast.mockReset();
});
afterEach(cleanup);

describe("Formas de pagamento", () => {
  it("converts Brazilian decimals and keeps empty as 'a verificar'", () => {
    expect(toDecimal("4,99", 4)).toBe("4.99");
    expect(toDecimal("1.234,5", 2)).toBe("1234.5");
    expect(toDecimal("", 4)).toBeNull();
    expect(toDecimal("abc", 4)).toBeUndefined();
  });

  it("lists fees from the spreadsheet with undefined values shown as pending", async () => {
    render(<PaymentMethodsTab bankAccounts={[]} />);
    expect(await screen.findByText("Crédito – maquininha PagBank")).toBeInTheDocument();
    expect(screen.getByText("4,99%")).toBeInTheDocument();
    expect(screen.getByText("12x 22,59%")).toBeInTheDocument();
    expect(screen.getByText("A definir")).toBeInTheDocument();
  });

  it("creates a method sending decimal text and only the filled installments", async () => {
    render(<PaymentMethodsTab bankAccounts={[]} />);
    fireEvent.click(await screen.findByRole("button", { name: /Nova Forma/ }));
    fireEvent.change(screen.getByLabelText("Nome *"), { target: { value: "Boleto" } });
    fireEvent.change(screen.getByLabelText("Taxa à vista (%)"), { target: { value: "1,5" } });
    fireEvent.change(screen.getByLabelText("Taxa fixa (R$)"), { target: { value: "3,49" } });
    fireEvent.change(screen.getByLabelText("Taxa 6x"), { target: { value: "9,9" } });
    fireEvent.change(screen.getByLabelText("Prazo de recebimento (dias)"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Cadastrar Forma" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/payment-methods", expect.objectContaining({
      name: "Boleto", fee_percent: "1.5", fee_fixed: "3.49", installment_fees: { "6": "9.9" }, settlement_days: 2, fee_payer: null,
    })));
  });

  it("refuses a malformed fee before calling the API", async () => {
    render(<PaymentMethodsTab bankAccounts={[]} />);
    fireEvent.click(await screen.findByRole("button", { name: /Nova Forma/ }));
    fireEvent.change(screen.getByLabelText("Nome *"), { target: { value: "X" } });
    fireEvent.change(screen.getByLabelText("Taxa à vista (%)"), { target: { value: "dez" } });
    fireEvent.click(screen.getByRole("button", { name: "Cadastrar Forma" }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Taxa ou prazo inválido" })));
    expect(state.command).not.toHaveBeenCalled();
  });

  it("deactivates with the current version", async () => {
    render(<PaymentMethodsTab bankAccounts={[]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Inativar forma de pagamento" }));
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith("/payment-methods/pm-1", { is_active: false, expected_version: 3 }));
  });
});
