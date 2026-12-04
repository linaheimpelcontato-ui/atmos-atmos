import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import AdminFinancePendencias from "./AdminFinancePendencias";
import AdminFinanceDocumentos from "./AdminFinanceDocumentos";
import DocumentStatusesTab from "./finance/DocumentStatusesTab";
import { documentFiltersEmpty, documentsQuery, pendenciesQuery, pendencyFiltersEmpty, safeFileName } from "./finance/documents";

const state = vi.hoisted(() => ({ get: vi.fn(), command: vi.fn(), patch: vi.fn(), toast: vi.fn(), signed: vi.fn(), remove: vi.fn() }));
vi.mock("@/lib/financeApi", async importOriginal => ({
  ...await importOriginal<object>(),
  financeApiGet: (...a: unknown[]) => state.get(...a),
  financeApiCommand: (...a: unknown[]) => state.command(...a),
  financeApiPatch: (...a: unknown[]) => state.patch(...a),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: state.toast }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: () => ({ createSignedUrl: (...a: unknown[]) => state.signed(...a), remove: (...a: unknown[]) => state.remove(...a) }) } },
}));

const pend = (over: Record<string, unknown>) => ({
  id: "p-1", priority: "alta", competence_date: "2026-12-01", item: "Pagamento sem documento: Hotel Village", amount: "1000.00", kind: "documento_fiscal",
  next_action: "Pedir a nota ao fornecedor.", responsible: "fornecedor", situation: "pendente", project_id: null, proposal_id: null, transaction_id: "t-1",
  code: "DOC_MISSING", automatic: true, notes: null, created_at: "2026-12-03T10:00:00Z", resolved_at: null, version: 2, project_name: "Galápagos",
  transaction_description: "Hotel Village", transaction_type: "payable", ...over,
});
let rows: unknown[] = [];
beforeAll(() => { Element.prototype.scrollIntoView = vi.fn(); });
beforeEach(() => {
  rows = [pend({}), pend({ id: "p-2", automatic: false, item: "Validar ISS da Bellatrix", priority: "media", code: null, transaction_id: null, transaction_description: null, version: 1 })];
  state.get.mockReset().mockImplementation(async (path: string) => {
    if (path.startsWith("/pendencies")) return { rows, total: rows.length, counts: { abertas: 2, alta: 1, concluidas: 5 } };
    if (path === "/projects") return { rows: [{ id: "proj-1", name: "Galápagos" }] };
    return { rows: [] };
  });
  state.command.mockReset().mockResolvedValue({});
  state.patch.mockReset().mockResolvedValue({});
  state.toast.mockReset();
});
afterEach(cleanup);

describe("document helpers", () => {
  it("builds the queries only with filled filters", () => {
    expect(pendenciesQuery("abertas", { ...pendencyFiltersEmpty, kind: "fiscal", competence: "2026-02", automatic: "false" }, "t-1"))
      .toBe("/pendencies?situation=abertas&transaction_id=t-1&kind=fiscal&automatic=false&competence_from=2026-02-01&competence_to=2026-02-28");
    expect(documentsQuery(documentFiltersEmpty)).toBe("/documents");
    expect(documentsQuery({ ...documentFiltersEmpty, direction: "emitido", month: "2026-09" })).toBe("/documents?direction=emitido&date_from=2026-09-01&date_to=2026-09-30");
  });
  it("makes a safe storage file name", () => {
    expect(safeFileName("Nota Fiscal Nº 12 (Pousada).PDF")).toBe("Nota-Fiscal-N-12-Pousada.pdf");
    expect(safeFileName("ç.jpg")).toBe("c.jpg");
  });
});

describe("Pendências", () => {
  it("lists open pendencies like the spreadsheet and links to the entry", async () => {
    render(<MemoryRouter><AdminFinancePendencias /></MemoryRouter>);
    const line = await screen.findByTestId("pend-p-1");
    expect(line).toHaveTextContent("Alta");
    expect(line).toHaveTextContent("Pedir a nota ao fornecedor.");
    expect(line).toHaveTextContent("Fornecedor");
    expect(within(line).getByRole("link", { name: "ver lançamento" })).toHaveAttribute("href", "/admin/financeiro/contas-pagar?search=Hotel%20Village");
    expect(screen.getByTestId("count-high")).toHaveTextContent("1");
    expect(state.get).toHaveBeenCalledWith("/pendencies?situation=abertas");
    // Automática não se exclui; manual sim.
    expect(within(line).queryByRole("button", { name: /Excluir/ })).not.toBeInTheDocument();
    expect(within(screen.getByTestId("pend-p-2")).getByRole("button", { name: /Excluir/ })).toBeInTheDocument();
  });

  it("requires a note to resolve with ressalva", async () => {
    render(<MemoryRouter><AdminFinancePendencias /></MemoryRouter>);
    fireEvent.click(within(await screen.findByTestId("pend-p-1")).getByRole("button", { name: /Resolver/ }));
    fireEvent.click(screen.getByRole("combobox", { name: "Como foi resolvida" }));
    fireEvent.click(await screen.findByRole("option", { name: "Resolvido com ressalva" }));
    fireEvent.click(screen.getByRole("button", { name: "Resolver" }));
    expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Explique na observação" }));
    expect(state.command).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Observação/), { target: { value: "Pago bruto com ISS retido" } });
    fireEvent.click(screen.getByRole("button", { name: "Resolver" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/pendencies/p-1/resolve",
      { expected_version: 2, situation: "resolvido_ressalva", notes: "Pago bruto com ISS retido" }));
  });

  it("creates a manual pendency and edits only the free fields of an automatic one", async () => {
    render(<MemoryRouter><AdminFinancePendencias /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /Nova pendência/ }));
    fireEvent.change(screen.getByLabelText("Item *"), { target: { value: "Cobrar NFS-e do guia" } });
    fireEvent.change(screen.getByLabelText("Valor"), { target: { value: "1.200,00" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/pendencies", expect.objectContaining({
      item: "Cobrar NFS-e do guia", amount: "1200.00", kind: "documento_fiscal", priority: "media", situation: "pendente",
    })));
    fireEvent.click(await screen.findByRole("button", { name: "Editar Pagamento sem documento: Hotel Village" }));
    expect(screen.getByLabelText("Item *")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Próxima ação"), { target: { value: "Ligar para a pousada" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith("/pendencies/p-1",
      { expected_version: 2, priority: "alta", next_action: "Ligar para a pousada", responsible: "fornecedor", notes: null }));
  });

  it("reopens a resolved pendency from the archive", async () => {
    rows = [pend({ situation: "resolvido", priority: "concluida", resolved_at: "2026-12-03T12:00:00Z" })];
    render(<MemoryRouter><AdminFinancePendencias /></MemoryRouter>);
    fireEvent.mouseDown(await screen.findByRole("tab", { name: /Arquivo/ }));
    await waitFor(() => expect(state.get).toHaveBeenCalledWith("/pendencies?situation=concluidas"));
    fireEvent.click(within(await screen.findByTestId("pend-p-1")).getByRole("button", { name: /Reabrir/ }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/pendencies/p-1/resolve", { expected_version: 2, situation: "pendente" }));
  });
});

describe("Documentos", () => {
  it("lists documents and deletes the record before the file", async () => {
    const doc = { id: "d-1", kind: "nfse", direction: "emitido", number: "4", issue_date: "2026-10-15", issuer_name: null, issuer_document: null, amount: "200.00",
      tax_base: null, cbs: null, ibs: null, storage_path: "2026/10/u/nfse-4.pdf", file_name: "nfse-4.pdf", mime_type: "application/pdf", size_bytes: 5000,
      project_id: "proj-1", project_name: "Galápagos", notes: null, created_at: "2026-10-15T10:00:00Z", version: 3, amount_difference: null,
      links: [{ transaction_id: "t-9", settlement_id: "s-1", description: "Comissão Village", type: "receivable", amount: "200.00", due_date: "2026-10-20", document_status: "emitida", document_status_label: "Emitida" }] };
    state.get.mockImplementation(async (path: string) => (path.startsWith("/documents") ? { rows: [doc], total: 1 } : { rows: [] }));
    state.remove.mockResolvedValue({ error: null });
    render(<MemoryRouter><AdminFinanceDocumentos /></MemoryRouter>);
    const line = await screen.findByTestId("docrow-d-1");
    expect(line).toHaveTextContent("NFS-e nº 4");
    expect(line).toHaveTextContent("ATMOS");
    expect(line).toHaveTextContent("Emitida");
    fireEvent.click(within(line).getByRole("button", { name: "Excluir nfse-4.pdf" }));
    fireEvent.click(screen.getByRole("button", { name: "Excluir" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/documents/d-1/delete", { expected_version: 3 }));
    await waitFor(() => expect(state.remove).toHaveBeenCalledWith(["2026/10/u/nfse-4.pdf"]));
  });
});

describe("Status documental", () => {
  it("keeps the rule of a system status and creates a new one", async () => {
    state.get.mockResolvedValue({ rows: [
      { key: "conferido", label: "Conferido", concludes: true, sort_order: 70, is_active: true, is_system: true, version: 1, in_use: 3 },
    ] });
    render(<DocumentStatusesTab />);
    fireEvent.click(await screen.findByRole("button", { name: "Editar Conferido" }));
    expect(screen.getByLabelText("Conclui a pendência de documento")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Conferida" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith("/document-statuses/conferido", { expected_version: 1, label: "Conferida", sort_order: 70 }));
    fireEvent.click(screen.getByRole("button", { name: /Novo status/ }));
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Aguardando contador" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/document-statuses", { label: "Aguardando contador", sort_order: 200, concludes: false, is_active: true }));
  });
});
