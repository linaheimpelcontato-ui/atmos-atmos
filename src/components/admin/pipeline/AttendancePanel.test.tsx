import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), toast: vi.fn(), maybeSingle: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const k of ["select", "eq", "gte", "order", "limit"]) chain[k] = () => chain;
  chain.maybeSingle = mocks.maybeSingle;
  return { supabase: { rpc: mocks.rpc, from: () => chain } };
});
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
import AttendancePanel from "./AttendancePanel";

const id = "bb170000-0000-4000-8000-000000000001";
beforeEach(() => {
  vi.resetAllMocks();
  mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null });
  mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
});

it("Assumir chama o servidor e recarrega", async () => {
  const onChanged = vi.fn();
  render(<AttendancePanel prospect={{ id, segment: "b2c" }} onChanged={onChanged} />);
  fireEvent.click(screen.getByRole("button", { name: /Assumir/ }));
  await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith("pipeline_assume", { p_prospect: id }));
  await waitFor(() => expect(onChanged).toHaveBeenCalled());
  expect(screen.queryByText(/Agendar reunião/)).toBeNull();
});

it("perder exige motivo e manda motivo + detalhe", async () => {
  render(<AttendancePanel prospect={{ id, segment: "b2c" }} />);
  fireEvent.click(screen.getByRole("button", { name: /Perdido/ }));
  fireEvent.click(screen.getByRole("button", { name: /Confirmar perda/ }));
  expect(mocks.rpc).not.toHaveBeenCalled();
  fireEvent.change(screen.getByPlaceholderText(/Detalhe/), { target: { value: "achou caro" } });
  fireEvent.click(screen.getByRole("button", { name: /Confirmar perda/ }));
  await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith("pipeline_mark_lost", { p_prospect: id, p_reason: "achou caro" }));
});

it("B2B mostra datas sugeridas e agenda reunião", async () => {
  render(<AttendancePanel prospect={{ id, segment: "b2b", suggested_dates: "12/05 10h", human_attendance: true }} assignedName="Lina" />);
  expect(screen.getByText(/Em atendimento com Lina/)).toBeTruthy();
  expect((screen.getByPlaceholderText(/Ex\.:/) as HTMLTextAreaElement).value).toBe("12/05 10h");
  fireEvent.change(screen.getByLabelText("Data e hora da reunião"), { target: { value: "2027-05-12T10:00" } });
  fireEvent.click(screen.getByRole("button", { name: /Agendar reunião/ }));
  await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith("pipeline_schedule_meeting",
    expect.objectContaining({ p_prospect: id, p_event: null })));
});
