import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SupplierCombobox, type Supplier } from "./shared";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: vi.fn(() => { throw new Error("Unexpected database call"); }) },
}));
vi.mock("@/lib/financeApi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/financeApi")>("@/lib/financeApi");
  return { ...actual, financeApiCommand: vi.fn() };
});

import { financeApiCommand } from "@/lib/financeApi";

afterEach(() => cleanup());

function mount(productId?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["admin-suppliers"], [{ id: "sup-1", name: "Transportes Veadeiros" } as Supplier]);
  const onSelect = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <SupplierCombobox productId={productId} onSelect={onSelect} />
    </QueryClientProvider>,
  );
  return { onSelect };
}

describe("SupplierCombobox with product context", () => {
  beforeEach(() => vi.mocked(financeApiCommand).mockReset());

  it("creates a new supplier atomically linked to the product, not an orphaned row", async () => {
    vi.mocked(financeApiCommand).mockResolvedValue({ supplier_id: "sup-new" });
    const { onSelect } = mount("product-1");

    fireEvent.click(screen.getByRole("button", { name: "Selecionar Fornecedor" }));
    fireEvent.change(screen.getByPlaceholderText("Buscar parceiro..."), { target: { value: "Fornecedor B" } });
    fireEvent.click(await screen.findByRole("button", { name: /Criar "Fornecedor B"/ }));

    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "sup-new" })));
    expect(financeApiCommand).toHaveBeenCalledWith("/suppliers/with-product-link", {
      product_id: "product-1",
      supplier: { name: "Fornecedor B" },
    });
  });

  it("links an existing supplier to the product as an alternative", async () => {
    vi.mocked(financeApiCommand).mockResolvedValue({ supplier_id: "sup-1", product_supplier_id: "link-1" });
    const { onSelect } = mount("product-1");

    fireEvent.click(screen.getByRole("button", { name: "Selecionar Fornecedor" }));
    fireEvent.click(await screen.findByText("Transportes Veadeiros"));

    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "sup-1" }));
    await waitFor(() => expect(financeApiCommand).toHaveBeenCalledWith("/suppliers/with-product-link", {
      product_id: "product-1",
      supplier_id: "sup-1",
    }));
  });

  it("does not call the finance API without a product in context", async () => {
    const { onSelect } = mount(undefined);
    fireEvent.click(screen.getByRole("button", { name: "Selecionar Fornecedor" }));
    fireEvent.click(await screen.findByText("Transportes Veadeiros"));

    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "sup-1" }));
    expect(financeApiCommand).not.toHaveBeenCalled();
  });
});
