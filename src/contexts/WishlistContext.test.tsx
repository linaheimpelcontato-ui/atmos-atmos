import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  sent: [] as string[],
  user: { id: "u1", email: "x@example.invalid" },
  rows: [{ item_id: "agua-fria", item_type: "waterfall", item_name: "Água Fria" }, { item_id: "funil", item_type: "waterfall", item_name: "Funil" }],
}));

// Como no supabase-js: a consulta só é enviada quando alguém chama then (ou await).
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const steps: string[] = [];
      const b: any = {
        select: () => { steps.push("select"); return b; },
        upsert: () => { steps.push("upsert"); return b; },
        delete: () => { steps.push("delete"); return b; },
        eq: (c: string, v: string) => { steps.push(`${c}=${v}`); return b; },
        then: (ok: any, ko: any) => {
          m.sent.push(steps.join(" "));
          return Promise.resolve({ data: steps[0] === "select" ? m.rows : null, error: null }).then(ok, ko);
        },
      };
      return b;
    },
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: m.user }) }));
vi.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ language: "pt" }) }));
vi.mock("@/components/auth/AuthModal", () => ({ default: () => null }));
vi.mock("@/lib/analytics", () => ({ trackWishlistAdd: vi.fn(), trackWishlistRemove: vi.fn() }));

import { WishlistProvider, useWishlist } from "./WishlistContext";

const Probe = () => {
  const { count, removeItem, clearWishlist } = useWishlist();
  return <><span>total {count}</span><button onClick={() => removeItem("agua-fria")}>tirar</button><button onClick={clearWishlist}>limpar</button></>;
};

describe("favoritos de quem está logado", () => {
  beforeEach(async () => {
    m.sent.length = 0;
    localStorage.clear();
    render(<QueryClientProvider client={new QueryClient()}><WishlistProvider><Probe /></WishlistProvider></QueryClientProvider>);
    await screen.findByText("total 2");
  });

  it("tirar um favorito apaga do banco", async () => {
    await act(async () => { fireEvent.click(screen.getByText("tirar")); });
    expect(screen.getByText("total 1")).toBeInTheDocument();
    await waitFor(() => expect(m.sent).toContain("delete user_id=u1 item_id=agua-fria"));
  });

  it("limpar a lista apaga do banco", async () => {
    await act(async () => { fireEvent.click(screen.getByText("limpar")); });
    await waitFor(() => expect(m.sent).toContain("delete user_id=u1"));
  });
});
