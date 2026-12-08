import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import FinanceRolesTab from "./FinanceRolesTab";
import AuditLogTab from "./AuditLogTab";
import TransactionHistoryDialog from "@/components/admin/finance/TransactionHistoryDialog";
import { canAccessAdminRoute } from "@/lib/adminRouteAccess";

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

const team = {
  rows: [
    { user_id: "u-socio", email: "socio@x.invalid", name: "Sócia", allowed_modules: [], is_partner: true, finance_role: null, effective_role: "admin", seller_id: null, seller_name: null },
    { user_id: "u-ana", email: "ana@x.invalid", name: "Ana", allowed_modules: ["financeiro", "b2c"], is_partner: false, finance_role: null, effective_role: "financeiro", seller_id: null, seller_name: null },
  ],
  sellers: [{ id: "s-1", name: "Vendedora Um" }],
};

const pick = async (label: string, option: string) => {
  fireEvent.keyDown(screen.getByLabelText(label), { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};

describe("Perfis de acesso (8.1)", () => {
  it("sócio aparece como administrador e Comercial pede o vendedor antes de salvar", async () => {
    state.get.mockResolvedValue(team);
    state.command.mockResolvedValue({});
    render(<FinanceRolesTab />);
    const table = await screen.findByTestId("finance-roles");
    expect(within(table).getByText("Administrador (sócio)")).toBeTruthy();
    await pick("Perfil de Ana", "Comercial");
    await pick("Vendedor de Ana", "Vendedora Um");
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/team/finance-roles", { user_id: "u-ana", finance_role: "comercial", seller_id: "s-1" }));
  });

  it("explica quando a pessoa ficaria sem módulos", async () => {
    state.get.mockResolvedValue(team);
    const { FinanceApiException } = await import("@/lib/financeApi");
    state.command.mockRejectedValue(new FinanceApiException({ code: "DECISION_REQUIRED", message: "x", request_id: "r", retryable: false }));
    render(<FinanceRolesTab />);
    await screen.findByTestId("finance-roles");
    await pick("Perfil de Ana", "Sem acesso");
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining("sem nenhum módulo") })));
  });
});

describe("Histórico (8.1)", () => {
  const change = { id: 2, table: "financial_transactions", row_id: "t-1", transaction_id: "t-1", op: "update", actor_id: "u-ana", actor_name: "Ana",
    action: "transaction.patch", reason: null, before: { invoice_number: "NF-1" }, after: { invoice_number: "NF-77" }, created_at: "2026-12-04T13:00:00Z" };

  it("lançamento mostra quem, ação e antes → depois", async () => {
    state.get.mockResolvedValue({ changes: [change], commands: [{ id: "e1", action: "settlement.create", actor_name: "Ana", reason: null, created_at: "2026-11-01T10:00:00Z" }] });
    render(<TransactionHistoryDialog transactionId="t-1" title="Guia" onClose={() => {}} />);
    const box = await screen.findByTestId("transaction-history");
    expect(state.get).toHaveBeenCalledWith("/transactions/t-1/history");
    expect(within(box).getByText(/Lançamento editado/)).toBeTruthy();
    expect(within(box).getByText("Nota")).toBeTruthy();
    expect(within(box).getByText("NF-77")).toBeTruthy();
    expect(within(box).getByText(/Antes do registro detalhado/)).toBeTruthy();
  });

  it("histórico geral filtra por pessoa e abre as mudanças do comando", async () => {
    state.get.mockResolvedValue({ rows: [{ id: "e2", created_at: change.created_at, action: "transaction.patch", actor_id: "u-ana", actor_name: "Ana", entity_id: "t-1", reason: "corrigir nota", changes: [change] }],
      actors: [{ id: "u-ana", name: "Ana" }], actions: ["transaction.patch"], limit: 200 });
    render(<AuditLogTab />);
    const log = await screen.findByTestId("audit-log");
    fireEvent.click(within(log).getByText(/1 mudança/));
    expect(within(log).getByText("NF-77")).toBeTruthy();
    await pick("Quem", "Ana");
    await waitFor(() => expect(state.get).toHaveBeenLastCalledWith("/audit-events?actor_id=u-ana"));
  });
});

describe("Rota Meus projetos", () => {
  it("abre sem o módulo financeiro; o servidor filtra", () => {
    expect(canAccessAdminRoute("/admin/financeiro/meus-projetos", "", ["b2b"])).toBe(true);
    expect(canAccessAdminRoute("/admin/financeiro/projetos", "", ["b2b"])).toBe(false);
  });
});
