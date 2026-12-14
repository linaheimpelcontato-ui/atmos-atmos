import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ update: vi.fn(), eq: vi.fn(), rpc: vi.fn(), toast: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: mocks.rpc,
    from: (table: string) => ({
      select: () => ({
        order: () => table === "notify_templates"
          ? Promise.resolve({ data: [{ key: "pedido_recebido", grp: "antes", audience: "cliente", name: "Recebemos seu pedido (B2C)", trigger_label: "Formulário enviado", subject: "S", body: "B", enabled: false, approved: false, sort: 1 }], error: null })
          : { limit: () => Promise.resolve({ data: [{ id: "m", action: "add_tag", name: "B2C_LOGIN_FEITO", value: null, status: "simulated", error: null, created_at: "2026-12-14T10:00:00Z", reason: "Login no site" }], error: null }) },
      }),
      update: (patch: unknown) => { mocks.update(table, patch); return { eq: mocks.eq }; },
    }),
  },
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
import NotifyTemplatesCard from "./NotifyTemplatesCard";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.rpc.mockResolvedValue({ data: [], error: null });
  mocks.eq.mockResolvedValue({ error: null });
});

it("lista os modelos desligados, liga um e mostra o registro do ManyChat", async () => {
  render(<QueryClientProvider client={new QueryClient()}><NotifyTemplatesCard /></QueryClientProvider>);
  expect(await screen.findByText(/Recebemos seu pedido \(B2C\)/)).toBeTruthy();
  expect(screen.getByText("texto a aprovar")).toBeTruthy();
  expect(await screen.findByText("B2C_LOGIN_FEITO")).toBeTruthy();
  expect(screen.getByText(/Simulado \(sem chave\)/)).toBeTruthy();
  fireEvent.click(screen.getByRole("switch", { name: /Ligar Recebemos seu pedido/ }));
  await waitFor(() => expect(mocks.update).toHaveBeenCalledWith("notify_templates", expect.objectContaining({ enabled: true })));
  expect(mocks.eq).toHaveBeenCalledWith("key", "pedido_recebido");
});
