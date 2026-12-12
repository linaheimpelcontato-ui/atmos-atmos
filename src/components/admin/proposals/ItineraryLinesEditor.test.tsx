import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ItineraryLinesEditor, { BREAKFAST_TEXT, lineOf, type ItineraryLine } from "./ItineraryLinesEditor";

afterEach(cleanup);

// Decisão #36: itinerário do dia editável (PDF "Proposta visual", 25/11).
describe("ItineraryLinesEditor", () => {
  const suggested: ItineraryLine[] = [lineOf("Cachoeira Água Fria", "item-1"), lineOf("Lanche de trilha", "item-2")];

  it("starts from the suggested lines when the day was never edited and adds breakfast on top", () => {
    const onChange = vi.fn();
    render(<ItineraryLinesEditor dayNumber={1} lines={null} suggested={suggested} onChange={onChange} />);
    expect(screen.getByDisplayValue("Cachoeira Água Fria")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /café da manhã/i }));
    const next = onChange.mock.calls[0][0] as ItineraryLine[];
    expect(next.map(l => l.text)).toEqual([BREAKFAST_TEXT, "Cachoeira Água Fria", "Lanche de trilha"]);
  });

  it("inserts a free line in the middle and deletes only from the itinerary", () => {
    const onChange = vi.fn();
    render(<ItineraryLinesEditor dayNumber={2} lines={suggested} suggested={suggested} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Inserir linha depois da linha 1" }));
    expect((onChange.mock.calls[0][0] as ItineraryLine[]).map(l => l.text)).toEqual(["Cachoeira Água Fria", "", "Lanche de trilha"]);
    fireEvent.click(screen.getByRole("button", { name: "Apagar linha 1 do dia 2" }));
    expect((onChange.mock.calls[1][0] as ItineraryLine[]).map(l => l.text)).toEqual(["Lanche de trilha"]);
  });

  it("edits the optional time and offers lines for items added later", () => {
    const onChange = vi.fn();
    render(<ItineraryLinesEditor dayNumber={3} lines={[suggested[0]]} suggested={suggested} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("Horário da linha 1 do dia 3"), { target: { value: "08h00" } });
    expect((onChange.mock.calls[0][0] as ItineraryLine[])[0].time).toBe("08h00");
    fireEvent.click(screen.getByRole("button", { name: /itens novos \(1\)/i }));
    expect((onChange.mock.calls[1][0] as ItineraryLine[]).map(l => l.item_id)).toEqual(["item-1", "item-2"]);
  });
});
