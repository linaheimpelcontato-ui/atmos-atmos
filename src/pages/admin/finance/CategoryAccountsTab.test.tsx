import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import CategoryAccountsTab from "./CategoryAccountsTab";

const state = vi.hoisted(() => ({ get: vi.fn(), command: vi.fn(), patch: vi.fn(), toast: vi.fn() }));
vi.mock("@/lib/financeApi", async importOriginal => ({
  ...await importOriginal<object>(),
  financeApiGet: (...a: unknown[]) => state.get(...a),
  financeApiCommand: (...a: unknown[]) => state.command(...a),
  financeApiPatch: (...a: unknown[]) => state.patch(...a),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: state.toast }) }));

const rows = [
  { id: "c-1", key: "cachoeiras", label: "Cachoeiras / ingressos", account_id: "a-1", account_code: "3.01.004", account_name: "Ingressos e atrações", notes: null, version: 1, products: [{ product_type: "waterfall", product_category: "" }] },
  { id: "c-2", key: "guias", label: "Guias", account_id: null, account_code: null, account_name: null, notes: "A confirmar com a contabilidade.", version: 4, products: [] },
];
const accounts = [
  { id: "a-1", code: "3.01.004", name: "Ingressos e atrações", is_active: true },
  { id: "a-2", code: "3.01.003", name: "Guias e benefícios", is_active: true },
];

beforeAll(() => { Element.prototype.scrollIntoView = vi.fn(); });
beforeEach(() => {
  state.get.mockReset().mockResolvedValue({ rows });
  state.command.mockReset().mockResolvedValue({});
  state.patch.mockReset().mockResolvedValue({});
  state.toast.mockReset();
});
afterEach(cleanup);

describe("Contas por categoria", () => {
  it("flags categories without an account as 'A verificar'", async () => {
    render(<CategoryAccountsTab accounts={accounts} />);
    expect(await screen.findByText("Guias")).toBeInTheDocument();
    expect(screen.getAllByText("A verificar", { selector: "div[class*=rounded-lg], span, div" }).length).toBeGreaterThan(0);
    expect(screen.getByText("A confirmar com a contabilidade.")).toBeInTheDocument();
    expect(screen.getAllByText("Cachoeira").length).toBe(2); // linked in the first table and listed in the second
  });

  it("sets a category's account with its version", async () => {
    render(<CategoryAccountsTab accounts={accounts} />);
    const trigger = await screen.findByRole("combobox", { name: "Conta de Guias" });
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "3.01.003 — Guias e benefícios" }));
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith("/category-accounts/c-2", { account_id: "a-2", expected_version: 4 }));
  });

  it("links a product type to a category", async () => {
    render(<CategoryAccountsTab accounts={accounts} />);
    await screen.findByText("Guias");
    const trigger = screen.getByRole("combobox", { name: "Categoria de Serviço · Registro Drone" });
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Guias" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/category-map", { product_type: "service", product_category: "drone", category_key: "guias" }));
  });
});
