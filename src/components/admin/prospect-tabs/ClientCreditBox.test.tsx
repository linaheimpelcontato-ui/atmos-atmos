import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ClientCreditBox from "./ClientCreditBox";

const get = vi.hoisted(() => vi.fn());
vi.mock("@/lib/financeApi", () => ({ financeApiGet: get }));

describe("crédito no cadastro do cliente (decisão #66)", () => {
  beforeEach(() => { get.mockReset(); });
  it("mostra o saldo, de onde veio e o uso que não foi estornado", async () => {
    get.mockResolvedValue({ balance: "150.00", credits: [{ amount: "250.00", note: "Viagem cancelada" }], uses: [
      { settlement_id: "a", amount: "100.00", effective_date: "2026-12-10", description: "Parcela 1", reversed: false },
      { settlement_id: "b", amount: "33.00", effective_date: "2026-12-11", description: "Estornada", reversed: true }] });
    render(<ClientCreditBox prospectId="c1" />);
    const box = await screen.findByTestId("client-credit");
    expect(box).toHaveTextContent(/R\$\s*150,00/); expect(box).toHaveTextContent("Viagem cancelada"); expect(box).toHaveTextContent("Parcela 1"); expect(box).not.toHaveTextContent("Estornada");
  });
  it("sem acesso ao financeiro ou sem crédito, não aparece", async () => {
    get.mockRejectedValue(new Error("FORBIDDEN"));
    const { container } = render(<ClientCreditBox prospectId="c1" />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
