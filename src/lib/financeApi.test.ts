import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: vi.fn() } },
}));

import { supabase } from "@/integrations/supabase/client";
import { financeApiCommand, financeApiGet, FinanceApiException } from "./financeApi";

const invoke = supabase.functions.invoke as unknown as ReturnType<typeof vi.fn>;

describe("financeApi", () => {
  beforeEach(() => {
    invoke.mockReset();
  });

  it("unwraps the data envelope on success", async () => {
    invoke.mockResolvedValue({ data: { data: { id: "abc" }, request_id: "r1" }, error: null, response: undefined });
    const result = await financeApiGet<{ id: string }>("/proposals/abc/context");
    expect(result).toEqual({ id: "abc" });
    expect(invoke).toHaveBeenCalledWith("finance-api/v1/proposals/abc/context", expect.objectContaining({ method: "GET" }));
  });

  it("sends an Idempotency-Key header on commands", async () => {
    invoke.mockResolvedValue({ data: { data: { id: "p1" } }, error: null, response: undefined });
    await financeApiCommand("/proposals", { proposal: {} }, "fixed-key");
    const [, options] = invoke.mock.calls[0];
    expect(options.headers["Idempotency-Key"]).toBe("fixed-key");
    expect(options.method).toBe("POST");
  });

  it("throws a FinanceApiException with the domain error code on HTTP failure", async () => {
    const response = {
      clone: () => ({
        json: async () => ({ error: { code: "VERSION_CONFLICT", message: "Recarregue a proposta", request_id: "r2", retryable: false } }),
      }),
    };
    invoke.mockResolvedValue({ data: null, error: new Error("Edge Function returned a non-2xx status code"), response });
    await expect(financeApiCommand("/proposals", {})).rejects.toMatchObject({
      code: "VERSION_CONFLICT",
      message: "Recarregue a proposta",
    });
  });

  it("throws when the envelope itself carries a domain error", async () => {
    invoke.mockResolvedValue({
      data: { error: { code: "PIPELINE_STAGE_REQUIRED", message: "Defina a etapa", request_id: "r3", retryable: false } },
      error: null,
      response: undefined,
    });
    await expect(financeApiGet("/pending-items")).rejects.toBeInstanceOf(FinanceApiException);
  });
});
