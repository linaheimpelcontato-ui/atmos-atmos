import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
import FavoritesRankingCard from "./FavoritesRankingCard";

it("mostra o ranking e filtra por categoria", async () => {
  rpc.mockResolvedValue({ data: [{ item_id: "a", item_type: "waterfall", item_name: "Almécegas", savers: 5, orders: 2, proposals: 1, signed: 1, last_saved: "2026-12-01" }], error: null });
  render(<QueryClientProvider client={new QueryClient()}><FavoritesRankingCard /></QueryClientProvider>);
  expect(await screen.findByText("Almécegas")).toBeTruthy();
  expect(screen.getAllByText("Cachoeira")).toHaveLength(2);
  fireEvent.change(screen.getByLabelText("Categoria"), { target: { value: "experience" } });
  await waitFor(() => expect(rpc).toHaveBeenLastCalledWith("admin_favorites_ranking", expect.objectContaining({ p_type: "experience" })));
});
