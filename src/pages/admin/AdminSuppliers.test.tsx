import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import AdminSuppliers from "./AdminSuppliers";

const state = vi.hoisted(() => ({
  fullAdmin: false,
  tables: {} as Record<string, any[]>,
  writes: [] as { table: string; op: string; value?: unknown; eq?: [string, unknown] }[],
  toast: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    const result = () => Promise.resolve({ data: state.tables[table] ?? [], error: null });
    const write = (op: string, value?: unknown) => {
      const entry: { table: string; op: string; value?: unknown; eq?: [string, unknown] } = { table, op, value };
      state.writes.push(entry);
      const done = Promise.resolve({ data: { id: "new-id" }, error: null });
      const chain: any = {
        eq: (k: string, v: unknown) => { entry.eq = [k, v]; return done; },
        select: () => ({ single: () => done }),
        then: (res: any, rej: any) => done.then(res, rej),
      };
      return chain;
    };
    return {
      select: () => ({
        order: result,
        then: (res: any, rej: any) => result().then(res, rej),
        eq: (k: string, v: unknown) => ({
          maybeSingle: () => Promise.resolve({ data: (state.tables[table] ?? []).find(r => r[k] === v) ?? null, error: null }),
        }),
      }),
      update: (v: unknown) => write("update", v),
      insert: (v: unknown) => write("insert", v),
      upsert: (v: unknown) => write("upsert", v),
      delete: () => write("delete"),
    };
  };
  return { supabase: { from, rpc: async () => ({ data: state.fullAdmin, error: null }) } };
});
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "user-1" }, loading: false }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: state.toast }) }));

const supplier = {
  id: "s-1", name: "Guia Teste", contact_name: "", phone: "", email: "", instagram: "", website: "",
  cnpj: "11.111.111/0001-11", cpf: null, pix_key: "", bank_name: "", bank_agency: "", bank_account: "",
  payment_terms: "", notes: "", is_active: true, created_at: "", updated_at: "",
  person_type: "PJ", legal_name: "Guia Teste MEI", city: "Alto Paraíso", fiscal_address: null,
  issues_invoice: true, document_required: null, bank_third_party: true,
};

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
beforeEach(() => {
  state.fullAdmin = false;
  state.tables = {
    suppliers: [supplier],
    supplier_bank_accounts: [{ supplier_id: "s-1", holder_name: "Outra Pessoa", holder_document: "22.222.222/0001-22", bank_name: "Banco X", bank_agency: "0001", bank_account: "123", account_kind: null, pix_key_type: null, pix_key: "chave" }],
  };
  state.writes = [];
  state.toast.mockReset();
});
afterEach(cleanup);

const renderPage = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <AdminSuppliers />
  </QueryClientProvider>,
);
const openEdit = async () => {
  await screen.findByText("Guia Teste");
  const row = screen.getByText("Guia Teste").closest("tr")!;
  fireEvent.click(row.querySelectorAll("button:not([role])")[0]); // pencil (checkbox and switch carry roles)
};

describe("Fornecedores — dados fiscais e bancários (decisão #7)", () => {
  it("flags a third-party account in the list", async () => {
    renderPage();
    expect(await screen.findByText(/Conta de terceiro/)).toBeInTheDocument();
  });

  it("hides bank data from users who are not full admins", async () => {
    renderPage();
    await openEdit();
    expect(await screen.findByText(/Dados bancários visíveis só para administradores/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Titular da conta")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Atualizar Registro" }));
    await waitFor(() => expect(state.writes.some(w => w.table === "suppliers" && w.op === "update")).toBe(true));
    expect(state.writes.some(w => w.table === "supplier_bank_accounts")).toBe(false);
    const update = state.writes.find(w => w.table === "suppliers")!.value as Record<string, unknown>;
    expect(update).not.toHaveProperty("pix_key");
    expect(update).toMatchObject({ legal_name: "Guia Teste MEI", issues_invoice: true, document_required: null, person_type: "PJ" });
  });

  it("lets a full admin edit bank data, warns on third-party holder and saves it apart", async () => {
    state.fullAdmin = true;
    renderPage();
    await waitFor(() => expect(state.writes).toEqual([]));
    await openEdit();
    const holderDoc = await screen.findByLabelText("CPF/CNPJ do titular");
    expect(holderDoc).toHaveValue("22.222.222/0001-22");
    expect(screen.getByRole("alert")).toHaveTextContent("Conta de terceiro: o pagamento vai para Outra Pessoa");
    fireEvent.change(holderDoc, { target: { value: "11.111.111/0001-11" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Atualizar Registro" }));
    await waitFor(() => expect(state.writes.some(w => w.table === "supplier_bank_accounts" && w.op === "upsert")).toBe(true));
    expect(state.writes.find(w => w.table === "supplier_bank_accounts")!.value).toMatchObject({
      supplier_id: "s-1", holder_document: "11.111.111/0001-11", pix_key: "chave", account_kind: null,
    });
  });
});
