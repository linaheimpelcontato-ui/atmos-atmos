import { supabase } from "@/integrations/supabase/client";

/**
 * Client for the finance-api v1 Edge Function (backend/docs/API.md).
 * Commands require an Idempotency-Key; mutations require expected_version
 * from the aggregate being changed. Money fields are decimal text, not float.
 */

export interface FinanceApiError {
  code: string;
  message: string;
  request_id: string;
  retryable: boolean;
}

export class FinanceApiException extends Error {
  code: string;
  request_id?: string;
  retryable: boolean;

  constructor(err: FinanceApiError | { message: string }) {
    super(err.message);
    this.name = "FinanceApiException";
    this.code = "code" in err ? err.code : "UNKNOWN";
    this.request_id = "request_id" in err ? err.request_id : undefined;
    this.retryable = "retryable" in err ? !!err.retryable : false;
  }
}

interface CallOptions {
  method?: "GET" | "POST" | "PATCH";
  body?: unknown;
  idempotencyKey?: string;
}

async function readErrorBody(response: Response | undefined): Promise<FinanceApiError | undefined> {
  if (!response) return undefined;
  try {
    const parsed = await response.clone().json();
    return parsed?.error as FinanceApiError | undefined;
  } catch {
    return undefined;
  }
}

async function call<T = unknown>(path: string, opts: CallOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;

  const { data, error, response } = await supabase.functions.invoke(`finance-api/v1${path}`, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    body: opts.body,
    headers,
  });

  if (error) {
    const parsed = await readErrorBody(response as Response | undefined);
    if (parsed) throw new FinanceApiException(parsed);
    throw new FinanceApiException({ message: error.message || "Falha ao comunicar com o financeiro" });
  }

  if (data && typeof data === "object" && "error" in data && data.error) {
    throw new FinanceApiException(data.error as FinanceApiError);
  }

  const payload = data && typeof data === "object" && "data" in data ? (data as { data: T }).data : (data as T);
  return payload;
}

/** Generates a fresh idempotency key for a single logical command attempt. */
export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

export function financeApiGet<T = unknown>(path: string): Promise<T> {
  return call<T>(path, { method: "GET" });
}

export function financeApiCommand<T = unknown>(path: string, body: unknown, idempotencyKey?: string): Promise<T> {
  return call<T>(path, { method: "POST", body, idempotencyKey: idempotencyKey ?? newIdempotencyKey() });
}

export function financeApiPatch<T = unknown>(path: string, body: unknown, idempotencyKey?: string): Promise<T> {
  return call<T>(path, { method: "PATCH", body, idempotencyKey: idempotencyKey ?? newIdempotencyKey() });
}
