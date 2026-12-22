import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import ProposalFormDialog from "./ProposalFormDialog";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), toast: vi.fn(), command: vi.fn(), update: vi.fn(), tables: {} as Record<string, unknown[]> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (table: string) => {
    const result = { data: mocks.tables[table] ?? [], error: null };
    const query: any = {
      single: () => Promise.resolve({ data: (mocks.tables[table] ?? [])[0] ?? null, error: null }),
      update: (values: unknown) => { mocks.update(table, values); return query; },
      select: () => query, eq: () => query, order: () => query, maybeSingle: () => Promise.resolve({ data: null, error: null }),
      then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve),
    };
    return query;
  },
  rpc: mocks.rpc,
} }));
vi.mock("@/lib/financeApi", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/financeApi")>()),
  financeApiCommand: mocks.command,
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
beforeEach(() => {
  vi.clearAllMocks();
  mocks.tables = {};
  mocks.command.mockResolvedValue({ id: "local-proposal", version: 1 });
});
afterEach(cleanup);

function mount(initialItineraryId?: string) {
  const onClose = vi.fn();
  function Harness() {
    const [open, setOpen] = useState(true);
    return <ProposalFormDialog open={open} segment="b2c" proposalId={null} initialItineraryId={initialItineraryId}
      onOpenChange={value => { onClose(value); setOpen(value); }} />;
  }
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <Harness />
  </QueryClientProvider>);
  return onClose;
}
const titleInput = () => screen.getByRole("textbox", { name: "Título *" });
const back = () => screen.getByRole("button", { name: "Voltar para propostas" });

describe("proposal editor scrolling and exit", () => {
  it("keeps header and footer outside the single bounded scroll region", () => {
    mount();
    const dialog = screen.getByRole("dialog", { name: "Nova Proposta" });
    const scroller = dialog.querySelector("[data-proposal-scroll]")!;
    expect(dialog).toHaveClass("h-[90dvh]", "overflow-hidden", "gap-0");
    expect(scroller).toHaveClass("relative", "min-h-0", "overflow-y-auto", "overscroll-contain");
    expect(scroller.contains(back())).toBe(false);
    expect(scroller.contains(screen.getByRole("button", { name: "Salvar Proposta" }))).toBe(false);
    expect(dialog.querySelector("[data-proposal-header]")).not.toHaveClass("sticky", "backdrop-blur-xl");
    expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
    const form = dialog.querySelector("form")!;
    expect(screen.getByRole("button", { name: "Salvar Proposta" })).toHaveAttribute("form", form.id);
  });

  it.each(["Voltar para propostas", "Cancelar"])("closes a pristine proposal using %s without saving", async name => {
    const onClose = mount();
    fireEvent.click(screen.getByRole("button", { name }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(onClose).toHaveBeenCalledWith(false);
    expect(mocks.command).not.toHaveBeenCalled();
  });

  it("Escape closes a pristine proposal", async () => {
    mount();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape", code: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("protects unsaved edits, allows continuing, then explicitly discarding", async () => {
    const onClose = mount();
    fireEvent.change(titleInput(), { target: { value: "Rascunho não salvo" } });
    fireEvent.click(back());
    expect(await screen.findByRole("alertdialog", { name: "Alterações não salvas" })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Continuar editando" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(titleInput()).toHaveValue("Rascunho não salvo");
    fireEvent.click(back());
    fireEvent.click(await screen.findByRole("button", { name: "Sair sem salvar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(onClose).toHaveBeenCalledWith(false);
    expect(mocks.command).not.toHaveBeenCalled();
  });

  it("does not bypass required fields through Save and exit", async () => {
    mount();
    fireEvent.change(titleInput(), { target: { value: "Só título" } });
    fireEvent.click(back());
    fireEvent.click(await screen.findByRole("button", { name: "Salvar e sair" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("textbox", { name: "Valor do serviço por pessoa/dia" })).toBeInvalid();
    expect(mocks.command).not.toHaveBeenCalled();
  });

  it.each(["footer", "confirmation"])("saves valid data from %s and closes only after success", async source => {
    mount();
    fireEvent.change(titleInput(), { target: { value: "Proposta válida" } });
    const service = screen.getByRole("textbox", { name: "Valor do serviço por pessoa/dia" });
    fireEvent.change(service, { target: { value: "1000" } });
    fireEvent.blur(service);
    if (source === "confirmation") {
      fireEvent.click(back());
      fireEvent.click(await screen.findByRole("button", { name: "Salvar e sair" }));
    } else fireEvent.click(screen.getByRole("button", { name: "Salvar Proposta" }));
    await waitFor(() => expect(mocks.command).toHaveBeenCalledWith("/proposals", expect.objectContaining({
      proposal: expect.objectContaining({ title: "Proposta válida", atmos_service: expect.objectContaining({ price_per_person_day: 1000 }) }),
    })));
    // finance-api: status/contrato/pagamento e totais não vão no proposal.save (decisão #9).
    const sent = mocks.command.mock.calls[0][1].proposal;
    for (const field of ["status", "contract_status", "payment_status", "subtotal", "total"]) expect(sent).not.toHaveProperty(field);
    expect(mocks.rpc).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("sends general trip items (day 0) with client visibility and cost validation", async () => {
    mount();
    fireEvent.change(titleInput(), { target: { value: "Itens gerais" } });
    const service = screen.getByRole("textbox", { name: "Valor do serviço por pessoa/dia" });
    fireEvent.change(service, { target: { value: "100" } });
    fireEvent.blur(service);
    fireEvent.click(screen.getByRole("button", { name: "Adicionar item geral" }));
    const name = screen.getByPlaceholderText("Nome do item");
    fireEvent.change(name, { target: { value: "Seguro aventura" } });
    fireEvent.blur(name);
    const cost = screen.getByRole("textbox", { name: "Custo unitário do item geral" });
    fireEvent.change(cost, { target: { value: "35" } });
    fireEvent.blur(cost);
    const general = screen.getByRole("button", { name: "Remover item geral" }).closest("div")!.parentElement!;
    fireEvent.click(within(general).getByRole("checkbox", { name: "Mostrar ao cliente" }));
    fireEvent.click(within(general).getByRole("checkbox", { name: "Custo validado" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar Proposta" }));
    await waitFor(() => expect(mocks.command).toHaveBeenCalled());
    const items = mocks.command.mock.calls[0][1].items;
    expect(items).toEqual([expect.objectContaining({
      day_number: 0, category: "Itens gerais", item_name: "Seguro aventura", quantity: 1,
      cost_price: 35, value: 0, show_to_client: false, cost_validation: "new",
    })]);
  });

  it("creates a proposal from a catalog itinerary with its days and items, leaving lodging out (decisão #44)", async () => {
    mocks.tables.products = [
      { id: "w1", name: "Cachoeira A", type: "waterfall", is_active: true, unit_price: 50, cost_price: 50, supplier_id: null, variables: {} },
      { id: "e1", name: "Experiência B", type: "experience", is_active: true, unit_price: 200, cost_price: 120, supplier_id: null, variables: { pricingType: "per_person" } },
      { id: "h1", name: "Pousada C", type: "accommodation", is_active: true, unit_price: 500, cost_price: 400, supplier_id: null, variables: {} },
      { id: "it1", name: "Roteiro Pronto X", type: "itinerary", is_active: true, unit_price: 0, cost_price: 0, supplier_id: null,
        variables: { duration: 2, days: [{ day: 1, items: [{ catalog_item_id: "e1" }, { catalog_item_id: "w1" }, { catalog_item_id: "h1" }] }, { day: 2, items: [{ catalog_item_id: "e1" }] }] } },
    ];
    mount("it1");
    await waitFor(() => expect(titleInput()).toHaveValue("Roteiro Pronto X"));
    const service = screen.getByRole("textbox", { name: "Valor do serviço por pessoa/dia" });
    fireEvent.change(service, { target: { value: "100" } });
    fireEvent.blur(service);
    fireEvent.click(screen.getByRole("button", { name: "Salvar Proposta" }));
    await waitFor(() => expect(mocks.command).toHaveBeenCalled());
    const { proposal, items } = mocks.command.mock.calls[0][1];
    expect(proposal).toMatchObject({ num_days: 2 });
    const ids = items.map((i: { catalog_item_id?: string; day_number: number }) => `${i.day_number}:${i.catalog_item_id ?? ""}`);
    expect(ids).toContain("1:w1");
    expect(ids).toContain("2:e1");
    expect(ids.some((x: string) => x.endsWith(":h1"))).toBe(false);
    // Teste em produção (12/12): itens de categorias diferentes no mesmo dia não podem repetir a posição.
    const day1 = items.filter((i: { day_number: number }) => i.day_number === 1).map((i: { item_index: number }) => i.item_index);
    expect(day1.length).toBeGreaterThan(1);
    expect(new Set(day1).size).toBe(day1.length);
    expect(items.find((i: { catalog_item_id?: string }) => i.catalog_item_id === "e1")).toMatchObject({ value: 200, cost_price: 120 });
  });

  it("keeps a 'por grupo' catalog item at quantity 1 when another item is added (decisão #25)", async () => {
    mocks.tables.products = [{ id: "p-transfer", name: "Transfer aeroporto", type: "service", category: "transfer", is_active: true,
      unit_price: 900, cost_price: 600, supplier_id: null, variables: { pricingType: "total" } }];
    mount();
    fireEvent.change(titleInput(), { target: { value: "Por grupo" } });
    const people = screen.getByText("Nº Total Grupo").parentElement!.querySelector("input")!;
    fireEvent.change(people, { target: { value: "4" } });
    fireEvent.blur(people);
    const service = screen.getByRole("textbox", { name: "Valor do serviço por pessoa/dia" });
    fireEvent.change(service, { target: { value: "100" } });
    fireEvent.blur(service);
    fireEvent.click(screen.getByRole("button", { name: "Adicionar item geral" }));
    fireEvent.click((await screen.findByText("Selecionar do catálogo")).closest("button")!);
    fireEvent.click(await screen.findByRole("option", { name: /Transfer aeroporto/ }));
    fireEvent.click(screen.getByRole("button", { name: "Adicionar item geral" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar Proposta" }));
    await waitFor(() => expect(mocks.command).toHaveBeenCalled());
    const transfer = mocks.command.mock.calls[0][1].items.find((i: { catalog_item_id?: string }) => i.catalog_item_id === "p-transfer");
    expect(transfer).toMatchObject({ quantity: 1, value: 900, cost_price: 600 });
  });

  it("sends the catalog supplier of the selected lodging (decisão #25)", async () => {
    mocks.tables.products = [{ id: "p-pousada", name: "Pousada Sol", type: "accommodation", category: "pousada", is_active: true,
      unit_price: 0, cost_price: 0, supplier_id: "s-pousada", variables: { comissao: 10, room_modalities: [] } }];
    mount();
    fireEvent.change(titleInput(), { target: { value: "Hospedagem" } });
    const service = screen.getByRole("textbox", { name: "Valor do serviço por pessoa/dia" });
    fireEvent.change(service, { target: { value: "100" } });
    fireEvent.blur(service);
    const trigger = within((await screen.findByText("Hospedagens do Roteiro")).closest("div")!).getByRole("combobox");
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Pousada Sol" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar Proposta" }));
    await waitFor(() => expect(mocks.command).toHaveBeenCalled());
    expect(mocks.command.mock.calls[0][1].accommodations).toEqual([expect.objectContaining({ product_id: "p-pousada", supplier_id: "s-pousada" })]);
  });

  it("derives days from the trip dates and sends the group composition (§5.14 1.1/1.2)", async () => {
    mount();
    expect(screen.queryByText("Nº de dias")).not.toBeInTheDocument();
    expect(screen.getByTestId("trip-duration")).toHaveTextContent("defina início e fim");
    fireEvent.change(titleInput(), { target: { value: "Composição" } });
    const service = screen.getByRole("textbox", { name: "Valor do serviço por pessoa/dia" });
    fireEvent.change(service, { target: { value: "100" } });
    fireEvent.blur(service);
    fireEvent.change(screen.getByLabelText("Adultos"), { target: { value: "1" } });
    expect(screen.getByTestId("group-composition")).toHaveTextContent("Composição confere com o grupo (1)");
    fireEvent.change(screen.getByLabelText("60+"), { target: { value: "1" } });
    expect(screen.getByTestId("group-composition")).toHaveTextContent("A composição soma 2 pessoas; o grupo tem 1");
    fireEvent.click(screen.getByRole("button", { name: "Salvar Proposta" }));
    await waitFor(() => expect(mocks.command).toHaveBeenCalled());
    expect(mocks.command.mock.calls[0][1].proposal).toMatchObject({ num_days: 1, group_composition: { adults: 1, children_6_12: 0, seniors_60: 1 } });
  });

  it("keeps the editor and entered values when saving fails", async () => {
    mocks.command.mockRejectedValue(new Error("Falha local simulada"));
    mount();
    fireEvent.change(titleInput(), { target: { value: "Não perder" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Valor do serviço por pessoa/dia" }), { target: { value: "100" } });
    fireEvent.click(back());
    fireEvent.click(await screen.findByRole("button", { name: "Salvar e sair" }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Erro ao salvar" })));
    expect(titleInput()).toHaveValue("Não perder");
    expect(back()).toBeEnabled();
  });

  it("explains a version conflict instead of overwriting someone else's save", async () => {
    const { FinanceApiException } = await import("@/lib/financeApi");
    mocks.command.mockRejectedValue(new FinanceApiException({ code: "VERSION_CONFLICT", message: "VERSION_CONFLICT" } as never));
    mount();
    fireEvent.change(titleInput(), { target: { value: "Conflito" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Valor do serviço por pessoa/dia" }), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar Proposta" }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining("Alguém salvou esta proposta") })));
    expect(titleInput()).toHaveValue("Conflito");
  });
});

describe("proposta com contrato assinado (decisão #66)", () => {
  function open(contract: string | null) {
    mocks.tables = { proposals: [{ id: "p1", title: "Viagem", status: "approved", contract_status: contract, payment_status: null, prospect_id: null, num_people: 2, num_days: 1, discount_percent: 0, discount_fixed: 0, tax_percent: 11, total: 100, finance_version: 3, atmos_service: { price_per_person_day: 50, internal_costs: [] } }] };
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProposalFormDialog open segment="b2c" proposalId="p1" onOpenChange={vi.fn()} />
    </QueryClientProvider>);
  }
  it("mostra o aviso, desliga o conteúdo e não manda a proposta de novo ao salvar", async () => {
    open("signed");
    expect(await screen.findByRole("note")).toHaveTextContent("Contrato assinado: o conteúdo desta proposta não muda mais.");
    expect(titleInput()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Salvar andamento" }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Proposta atualizada" })));
    expect(mocks.command).not.toHaveBeenCalled();
  });
  it("sem contrato assinado continua editável", async () => {
    open("sent");
    await waitFor(() => expect(titleInput()).toHaveValue("Viagem"));
    expect(titleInput()).toBeEnabled();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });
});
