import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import ProposalCostChecklist, { ProposalCostChecklistButton } from './ProposalCostChecklist';
import { costSnapshot } from '@/lib/verifiedCostIdentity';

const mocks = vi.hoisted(() => ({ data: [] as unknown[], financeVersion: 1, financeApiCommand: vi.fn(), toast: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => table === 'proposals'
      ? { select: () => ({ eq: () => ({ single: async () => ({ data: { finance_version: mocks.financeVersion }, error: null }) }) }) }
      : { select: () => ({ eq: async () => ({ data: mocks.data, error: null }) }) },
  },
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock('@/lib/financeApi', async () => {
  const actual = await vi.importActual<typeof import('@/lib/financeApi')>('@/lib/financeApi');
  return { ...actual, financeApiCommand: mocks.financeApiCommand };
});
vi.mock('@/components/ui/sheet', () => ({
  Sheet: ({ children }: any) => <div>{children}</div>,
  SheetContent: ({ children }: any) => <div>{children}</div>,
  SheetHeader: ({ children }: any) => <div>{children}</div>,
  SheetTitle: ({ children }: any) => <div>{children}</div>,
}));

afterEach(() => { cleanup(); vi.clearAllMocks(); mocks.financeVersion = 1; });

const item = { id: 'item-A', day_number: 1, item_index: 0, item_name: 'Service A', category: 'Service', catalog_item_id: 'product-A', cost: 100, value: 200, qty: 1 };

function mount(grid = [item]) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProposalCostChecklist proposalId="proposal" grid={grid} open onOpenChange={vi.fn()} />
    </QueryClientProvider>,
  );
}

it('blocks cost validation until newly imported catalog items are saved', async () => {
  const unsaved = { ...item, id: undefined };
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ProposalCostChecklistButton proposalId="proposal" grid={[unsaved]} onClick={vi.fn()} /></QueryClientProvider>);
  const button = await screen.findByRole('button', { name: /salve a proposta primeiro/i });
  expect(button).toBeDisabled();
  expect(button.parentElement).toHaveAttribute('title', 'Salve a proposta antes de validar os custos dos itens recém-adicionados.');
});

it('requires a reason before confirming, then sends cost+sale together to the v1 review command', async () => {
  mount();
  const [saleInput, costInput] = await screen.findAllByRole('spinbutton');
  expect(costInput).toHaveValue(100);
  expect(saleInput).toHaveValue(200);

  const confirmButton = screen.getByRole('button', { name: 'Confirmar' });
  expect(confirmButton).toBeDisabled();

  fireEvent.change(costInput, { target: { value: '90' } });
  fireEvent.change(screen.getByPlaceholderText(/Motivo da conferência/), { target: { value: 'Fornecedor baixou o preço' } });
  expect(confirmButton).not.toBeDisabled();

  mocks.financeApiCommand.mockResolvedValue({ version: 2 });
  fireEvent.click(confirmButton);

  await waitFor(() => expect(mocks.financeApiCommand).toHaveBeenCalledWith('/proposals/proposal/cost-sale-review', expect.objectContaining({
    proposal_id: 'proposal',
    expected_version: 1,
    entity_kind: 'item',
    entity_id: 'item-A',
    expected_snapshot: costSnapshot(item),
    unit_cost: '90.00',
    unit_sale: '200.00',
    reason: 'Fornecedor baixou o preço',
  })));
});

it('surfaces a clear message on version conflict instead of a raw error', async () => {
  mount();
  const reasonInput = await screen.findByPlaceholderText(/Motivo da conferência/);
  fireEvent.change(reasonInput, { target: { value: 'ajuste' } });
  const { FinanceApiException } = await vi.importActual<typeof import('@/lib/financeApi')>('@/lib/financeApi');
  mocks.financeApiCommand.mockRejectedValue(new FinanceApiException({ code: 'VERSION_CONFLICT', message: 'stale', request_id: 'r1', retryable: false }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({
    description: 'A proposta mudou desde que você abriu a conferência. Feche e reabra o painel.',
  })));
});

it('shows unbound history as read-only, without a bulk release action', async () => {
  mocks.data = [{ id: 'legacy', day_number: 1, item_index: 0, actual_cost: 777, is_verified: false, notes: 'OLD SLOT NOTE' }];
  mount();
  expect(await screen.findByText(/OLD SLOT NOTE/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Desmarcar conferências antigas/ })).not.toBeInTheDocument();
});
