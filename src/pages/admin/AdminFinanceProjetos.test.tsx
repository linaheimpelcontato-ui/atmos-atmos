import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminFinanceProjetos from "./AdminFinanceProjetos";

const state = vi.hoisted(() => ({ get: vi.fn(), command: vi.fn(), patch: vi.fn(), toast: vi.fn() }));
vi.mock("@/lib/financeApi", async importOriginal => ({
  ...await importOriginal<object>(),
  financeApiGet: (...a: unknown[]) => state.get(...a),
  financeApiCommand: (...a: unknown[]) => state.command(...a),
  financeApiPatch: (...a: unknown[]) => state.patch(...a),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: state.toast }) }));

const project = { id: "pj-1", name: "Galápagos · Cliente", kind: "proposal", proposal_id: "p-1", prospect_name: "Cliente", segment: "b2b",
  start_date: "2027-03-10", end_date: "2027-03-12", status: "open", notes: null, version: 2, receivable: "980.00", payable: "323.00", open_pendencies: 2 };

beforeEach(() => {
  state.get.mockReset().mockImplementation(async (path: string) => {
    if (path === "/signed-contracts") return { rows: [{ proposal_id: "p-2", code: "P-2", title: "Melhor aos 50", segment: "b2c", prospect_name: null, total: "99269.66", start_date: "2027-08-14", end_date: "2027-08-20", contract_signed_on: "2026-12-03", calculation_version: "v2", legacy_titles: 1 }] };
    if (path === "/projects") return { rows: [project] };
    if (path === "/projects/pj-1") return { ...project, titles: [{ id: "t-1", type: "payable", description: "Lanche · Dia 2", amount: "50.00", due_date: "2027-03-11", status: "pending", installment_number: 1, installment_total: 1, counterparty: "A verificar", estimate: false }], pendencies: [{ id: "d-1", priority: "media", item: "Lanche · Dia 2", amount: "50.00", kind: "cadastro", next_action: "Informar o fornecedor", responsible: "atmos", situation: "pendente", code: "SUPPLIER_REQUIRED" }] };
    throw new Error(`unexpected ${path}`);
  });
  state.command.mockReset().mockResolvedValue({ id: "pj-2" });
  state.patch.mockReset().mockResolvedValue({});
  state.toast.mockReset();
});
afterEach(cleanup);

describe("Projetos", () => {
  it("lists signed contracts waiting for launch and the projects", async () => {
    render(<AdminFinanceProjetos />);
    expect(await screen.findByText("Melhor aos 50")).toBeInTheDocument();
    expect(screen.getByText(/1 lançamento\(s\) antigo\(s\)/)).toBeInTheDocument();
    expect(screen.getByText("Galápagos · Cliente")).toBeInTheDocument();
    expect(screen.getByText("2 aberta(s)")).toBeInTheDocument();
  });

  it("creates a manual project", async () => {
    render(<AdminFinanceProjetos />);
    await screen.findByText("Melhor aos 50");
    fireEvent.click(screen.getByRole("button", { name: /Projeto manual/ }));
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Pré-produção Galápagos 2027" } });
    fireEvent.change(screen.getByLabelText("Início"), { target: { value: "2027-01-10" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/projects", {
      name: "Pré-produção Galápagos 2027", notes: null, segment: null, start_date: "2027-01-10", end_date: null,
    }));
  });

  it("edits only name and notes of a proposal project", async () => {
    render(<AdminFinanceProjetos />);
    await screen.findByText("Galápagos · Cliente");
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    expect(screen.queryByLabelText("Início")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Observação"), { target: { value: "Extras pagos por outra empresa" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith("/projects/pj-1", { name: "Galápagos · Cliente", notes: "Extras pagos por outra empresa", expected_version: 2 }));
  });

  it("opens a project with its accounts and pendencies", async () => {
    render(<AdminFinanceProjetos />);
    fireEvent.click(await screen.findByText("Galápagos · Cliente"));
    expect(await screen.findByText("Informar o fornecedor · Pendente")).toBeInTheDocument();
    expect(screen.getAllByText("A verificar").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Revisar lançamentos da proposta" }));
    await waitFor(() => expect(state.get).toHaveBeenCalledWith("/proposals/p-1/financial-draft"));
  });
});
