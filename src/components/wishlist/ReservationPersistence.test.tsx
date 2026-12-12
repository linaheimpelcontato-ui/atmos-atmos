import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const { insert, from, rpc } = vi.hoisted(() => ({ insert: vi.fn(), from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from, rpc } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "fixture", email: "fixture@example.invalid", user_metadata: { full_name: "Fixture", phone: "11999999999" } } }) }));
vi.mock("@/contexts/WishlistContext", () => ({ useWishlist: () => ({ items: [{ id: "fav-couros", type: "waterfall", name: "Couros", details: "" }] }) }));
vi.mock("@/lib/analytics", () => ({ trackQuoteSubmit: vi.fn(), trackWhatsAppClick: vi.fn() }));
vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }: any) => children,
  motion: { div: ({ children, initial, animate, exit, transition, ...props }: any) => <div {...props}>{children}</div> },
}));
import ItineraryReservationForm from "@/components/itineraries/ItineraryReservationForm";
import WishlistReservationForm from "./WishlistReservationForm";

beforeEach(() => {
  vi.clearAllMocks();
  from.mockReturnValue({ insert });
  rpc.mockResolvedValue({ data: null, error: null });
  vi.spyOn(window, "open").mockReturnValue(null);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function completeQuestions(container: HTMLElement) {
  for (let step = 0; step < 25; step++) {
    if (screen.queryByRole("button", { name: "Solicitar via WhatsApp" })) return;
    const unsure = screen.queryByRole("button", { name: "Ainda não sei" });
    const input = container.querySelector("input, textarea") as HTMLInputElement | null;
    if (unsure) fireEvent.click(unsure);
    else if (input) fireEvent.change(input, { target: { value: input.type === "number" ? "2" : input.type === "email" ? "fixture@example.invalid" : input.type === "tel" ? "11999999999" : "Fixture" } });
    else {
      const choice = screen.getAllByRole("button").find(b => !/^(Voltar|Próxima|Solicitar Reserva|Solicitar Orçamento)$/.test(b.textContent?.trim() || ""));
      if (choice) fireEvent.click(choice);
    }
    fireEvent.click(screen.getByRole("button", { name: /^(Próxima|Solicitar Reserva|Solicitar Orçamento)$/ }));
  }
  throw new Error("Reservation confirmation was not reached");
}

describe.each(["itinerary", "wishlist"])("%s persistence", kind => {
  it("preserves the form on a failed save, then opens contact only after successful retry without reading CRM", async () => {
    insert.mockResolvedValueOnce({ error: { message: "offline" } }).mockResolvedValueOnce({ error: null });
    const onClose = vi.fn();
    const { container } = render(kind === "itinerary"
      ? <ItineraryReservationForm itinerary={{ id: "fixture-route", name: { pt: "Roteiro", en: "Trip", es: "Ruta" }, duration: 3 }} language="pt" onClose={onClose} />
      : <WishlistReservationForm items={[{ id: "fixture-waterfall", type: "waterfall", name: "Cachoeira", details: "Fixture" }] as any} language="pt" onClose={onClose} />);
    completeQuestions(container);
    fireEvent.click(screen.getByRole("button", { name: "Solicitar via WhatsApp" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Seus dados foram mantidos"));
    expect(onClose).not.toHaveBeenCalled();
    expect(window.open).not.toHaveBeenCalled();
    expect(from).toHaveBeenCalledWith("quote_requests");
    expect(from.mock.calls.every(([table]) => table === "quote_requests")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Solicitar via WhatsApp" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(window.open).toHaveBeenCalledOnce();
    expect(insert.mock.calls[1][0]).toEqual(insert.mock.calls[0][0]);
  });
});

// Decisão #33: resumo no modelo do doc de 26/11, sem sinal de compromisso e com o número do pedido.
describe.each(["itinerary", "wishlist"])("%s summary", kind => {
  it("uses the bot's first sentence, has no deposit line and ends with the order number", async () => {
    insert.mockResolvedValue({ error: null });
    rpc.mockResolvedValue({ data: "ATM-0042", error: null });
    const { container } = render(kind === "itinerary"
      ? <ItineraryReservationForm itinerary={{ id: "fixture-route", name: { pt: "Roteiro Jurássico — 2 Dias", en: "Trip", es: "Ruta" }, duration: 2 }} language="pt" onClose={vi.fn()} />
      : <WishlistReservationForm items={[{ id: "w", type: "waterfall", name: "Cachoeira", details: "" }, { id: "e", type: "experience", name: "Experiência", details: "" }] as any} language="pt" onClose={vi.fn()} />);
    completeQuestions(container);
    fireEvent.click(screen.getByRole("button", { name: "Solicitar via WhatsApp" }));
    await waitFor(() => expect(window.open).toHaveBeenCalledOnce());
    const text = decodeURIComponent(String((window.open as any).mock.calls[0][0]).split("text=")[1]);
    expect(text).not.toMatch(/sinal/i);
    expect(text.trim().endsWith("Pedido nº ATM-0042")).toBe(true);
    expect(rpc).toHaveBeenCalledWith("quote_request_code", { p_id: insert.mock.calls[0][0].id });
    if (kind === "itinerary") {
      expect(text.startsWith("Olá! Gostaria de reservar o roteiro: Roteiro Jurássico — 2 Dias.")).toBe(true);
      // Decisão #44: o pedido de roteiro pronto leva os favoritos.
      expect(text).toContain("*Meus favoritos*\n• Couros");
      expect(insert.mock.calls[0][0].items.map((i: any) => i.id)).toEqual(["fixture-route", "fav-couros"]);
    }
    else {
      expect(text.startsWith("Olá! Gostaria de solicitar um orçamento personalizado")).toBe(true);
      expect(text).toContain("*Cachoeiras*");
      expect(text).toContain("*Experiências*");
    }
  });
});
