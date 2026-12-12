// deno-lint-ignore-file require-await -- Async dependency doubles intentionally return settled promises.
import { createHandler } from "../handler.ts";

const assert = (ok: unknown, message = "Assertion failed") => {
  if (!ok) throw new Error(message);
};
const options = {
  supabaseUrl: "https://fixture.supabase.co",
  anonKey: "test-public-key",
  allowedOrigins: ["https://admin.example.invalid"],
};
const request = (
  path: string,
  method = "GET",
  body?: unknown,
  headers: Record<string, string> = {},
) =>
  new Request(
    `https://fixture.supabase.co/functions/v1/finance-api/v1${path}`,
    {
      method,
      headers: {
        Authorization: "Bearer test-session",
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    },
  );

Deno.test("finance handler denies missing session and disallowed origins without calling dependencies", async () => {
  let called = false;
  const handler = createHandler({
    ...options,
    fetch: (() => {
      called = true;
      throw new Error("must not call");
    }) as typeof fetch,
  });
  assert(
    (await handler(new Request("https://fixture.invalid/v1/transactions")))
      .status === 401,
  );
  assert(
    (await handler(
      request("/transactions", "GET", undefined, {
        origin: "https://other.example.invalid",
      }),
    )).status === 403,
  );
  assert(!called);
});

Deno.test("preflight has a restricted origin and no credentials", async () => {
  const handler = createHandler(options);
  const response = await handler(
    request("/transactions", "OPTIONS", undefined, {
      origin: options.allowedOrigins[0],
    }),
  );
  assert(response.status === 204);
  assert(
    response.headers.get("access-control-allow-origin") ===
      options.allowedOrigins[0],
  );
  assert(!response.headers.has("access-control-allow-credentials"));
  // supabase.functions.invoke (src/lib/financeApi.ts) always sends X-Client-Info.
  assert(
    response.headers.get("access-control-allow-headers")?.split(/,\s*/)
      .includes("x-client-info"),
    "preflight must allow x-client-info",
  );
});

Deno.test("command forwards the user JWT and idempotency key, never a service credential", async () => {
  let calls = 0;
  const fetcher: typeof fetch = async (input, init) => {
    calls++;
    assert(
      (init?.headers as Record<string, string>).Authorization ===
        "Bearer test-session",
    );
    if (String(input).endsWith("/auth/v1/user")) {
      return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
    }
    const body = JSON.parse(String(init?.body));
    assert(body.p_action === "settlement.create");
    assert(
      body.p_payload.transaction_id === "22222222-2222-4222-8222-222222222222",
    );
    assert(
      body.p_payload.amount === "1000.00" &&
        body.p_idempotency_key === "fixture-payment-01",
    );
    return Response.json({ data: { balance: "1500.00" }, replayed: false });
  };
  const response = await createHandler({ ...options, fetch: fetcher })(
    request(
      "/transactions/22222222-2222-4222-8222-222222222222/settlements",
      "POST",
      { amount: "1000.00", expected_version: 1 },
      { "idempotency-key": "fixture-payment-01" },
    ),
  );
  const body = await response.json();
  assert(response.status === 200 && body.data.balance === "1500.00");
  assert(calls === 2);
  assert(
    response.headers.get("cache-control") === "no-store" && body.request_id,
  );
});

Deno.test("invalid session cannot reach the RPC", async () => {
  let calls = 0;
  const handler = createHandler({
    ...options,
    fetch: async () => {
      calls++;
      return Response.json({ error: "invalid" }, { status: 401 });
    },
  });
  assert((await handler(request("/transactions"))).status === 401);
  assert(calls === 1);
});

Deno.test("conflicts preserve codes and redact database details", async () => {
  const handler = createHandler({
    ...options,
    fetch: async (input) =>
      String(input).endsWith("/user")
        ? Response.json({ id: "fixture-user" })
        : Response.json({
          error: {
            code: "VERSION_CONFLICT",
            sqlstate: "40001",
            detail: "private constraint and internal stack",
            retryable: false,
          },
        }),
  });
  const response = await handler(
    request("/transactions", "POST", { amount: "1.00" }, {
      "idempotency-key": "fixture-conflict-01",
    }),
  );
  const text = await response.text();
  assert(response.status === 409 && text.includes("VERSION_CONFLICT"));
  assert(!text.includes("constraint") && !text.includes("sqlstate"));
});

Deno.test("validation errors say which field to review, in Portuguese", async () => {
  const handler = createHandler({
    ...options,
    fetch: async (input) =>
      String(input).endsWith("/user")
        ? Response.json({ id: "fixture-user" })
        : Response.json({ error: { code: "INVALID_REQUEST", sqlstate: "22023", detail: "reason required", retryable: false } }),
  });
  const response = await handler(request("/transactions", "POST", { amount: "1.00" }, { "idempotency-key": "fixture-invalid-01" }));
  const body = await response.json();
  assert(response.status === 400 || response.status === 422, String(response.status));
  assert(body.error.message === "Revise os campos enviados: motivo obrigatório.", body.error.message);
  assert(!JSON.stringify(body).includes("sqlstate") && !JSON.stringify(body).includes("reason required"));
});

Deno.test("pagination and explicit report basis are forwarded as typed params", async () => {
  const handler = createHandler({
    ...options,
    fetch: async (input, init) => {
      if (String(input).endsWith("/user")) {
        return Response.json({ id: "fixture-user" });
      }
      const body = JSON.parse(String(init?.body));
      assert(body.p_action === "report.detail");
      assert(body.p_payload.basis === "cash");
      assert(body.p_payload.limit === 50);
      return Response.json({ data: {} });
    },
  });
  assert(
    (await handler(
      request(
        "/reports/detail?from=2026-11-01&to=2026-11-30&basis=cash&limit=50",
      ),
    )).status === 200,
  );
});

Deno.test("malformed body and missing idempotency key return 400", async () => {
  let rpc = false;
  const handler = createHandler({
    ...options,
    fetch: async (input) => {
      if (!String(input).endsWith("/user")) rpc = true;
      return Response.json({ id: "fixture-user" });
    },
  });
  const malformed = request("/transactions", "POST", { amount: 1 });
  assert((await handler(malformed)).status === 400);
  assert(!rpc);
  assert(
    (await handler(
      new Request(malformed.url, {
        method: "POST",
        headers: malformed.headers,
        body: "{",
      }),
    )).status === 400,
  );
});

Deno.test("database rate limit becomes 429 with Retry-After", async () => {
  const handler = createHandler({
    ...options,
    fetch: async (input) =>
      String(input).endsWith("/user")
        ? Response.json({ id: "fixture-user" })
        : Response.json({ code: "P0429", message: "private" }, { status: 400 }),
  });
  const response = await handler(request("/transactions"));
  assert(
    response.status === 429 && response.headers.get("retry-after") === "60",
  );
});

Deno.test("timeouts return retryable 504 with correlation and no input leak", async () => {
  const handler = createHandler({
    ...options,
    fetch: async () => {
      throw new DOMException("sensitive upstream payload", "TimeoutError");
    },
  });
  const response = await handler(request("/transactions"));
  const text = await response.text();
  assert(
    response.status === 504 && text.includes('"retryable":true') &&
      !text.includes("sensitive"),
  );
});
Deno.test("body deadline cancels an unfinished upload", async () => {
  let cancelled = false;
  const handler = createHandler({
    ...options,
    timeoutMs: 10,
    fetch: async () => Response.json({ id: "fixture-user" }),
  });
  const stream = new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode("{"));
    },
    cancel() {
      cancelled = true;
    },
  });
  const response = await handler(
    new Request("https://fixture.invalid/v1/transactions", {
      method: "POST",
      headers: {
        authorization: "Bearer fixture",
        "idempotency-key": "fixture-hanging-body",
      },
      body: stream,
    }),
  );
  assert(response.status === 504 && cancelled);
});
Deno.test("upload authorization and idempotency precede XLSX processing", async () => {
  let calls = 0;
  const handler = createHandler({
    ...options,
    fetch: async (input) => {
      calls++;
      return String(input).endsWith("/user")
        ? Response.json({ id: "fixture-user" })
        : Response.json({ code: "42501" }, { status: 403 });
    },
  });
  const response = await handler(
    new Request(
      "https://fixture.invalid/v1/bank-imports/file-preview?filename=fixture.xlsx&bank_account_id=fixture",
      {
        method: "POST",
        headers: {
          authorization: "Bearer fixture",
          "idempotency-key": "fixture-upload-01",
        },
        body: new Uint8Array([1, 2, 3]),
      },
    ),
  );
  assert(response.status === 403 && calls === 2);
});

Deno.test("registry delete routes map to chart.delete and bank.account.delete with the path id", async () => {
  const seen: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    if (String(input).endsWith("/auth/v1/user")) {
      return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
    }
    const body = JSON.parse(String(init?.body));
    assert(body.p_payload.id === "33333333-3333-4333-8333-333333333333");
    assert(body.p_payload.expected_version === 2);
    seen.push(body.p_action);
    return Response.json({ data: { deleted: true }, replayed: false });
  };
  const handler = createHandler({ ...options, fetch: fetcher });
  for (const base of ["chart-of-accounts", "bank-accounts"]) {
    const response = await handler(
      request(
        `/${base}/33333333-3333-4333-8333-333333333333/delete`,
        "POST",
        { expected_version: 2 },
        { "idempotency-key": `fixture-delete-${base}` },
      ),
    );
    assert(response.status === 200, `status ${response.status}`);
  }
  assert(seen.join(",") === "chart.delete,bank.account.delete", seen.join(","));
});

Deno.test("payment method and category routes map to their v1 actions", async () => {
  const seen: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    if (String(input).endsWith("/auth/v1/user")) {
      return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
    }
    const body = JSON.parse(String(init?.body));
    seen.push(`${body.p_action}:${body.p_payload?.id ?? ""}`);
    return Response.json({ data: { rows: [] }, replayed: false });
  };
  const handler = createHandler({ ...options, fetch: fetcher });
  const id = "44444444-4444-4444-8444-444444444444";
  const calls: [string, string, unknown][] = [
    ["/payment-methods", "GET", undefined],
    ["/category-accounts", "GET", undefined],
    ["/payment-methods", "POST", { name: "Pix" }],
    [`/payment-methods/${id}`, "PATCH", { expected_version: 1 }],
    [`/payment-methods/${id}/delete`, "POST", { expected_version: 1 }],
    [`/category-accounts/${id}`, "PATCH", { expected_version: 1, account_id: null }],
    ["/category-map", "POST", { product_type: "service", category_key: null }],
    ["/proposal-parameters", "GET", undefined],
    ["/proposal-parameters", "PATCH", { expected_version: 1, min_profit_percent: "20" }],
  ];
  for (const [path, method, body] of calls) {
    const response = await handler(
      request(path, method, body, method === "GET" ? {} : { "idempotency-key": `fixture-${method}-${seen.length}` }),
    );
    assert(response.status === 200, `${method} ${path} → ${response.status}`);
  }
  assert(
    seen.join(",") ===
      `payment.methods:,category.accounts:,payment_method.save:,payment_method.save:${id},payment_method.delete:${id},category_account.save:${id},category_map.save:,proposal.parameters:,proposal_parameters.save:`,
    seen.join(","),
  );
});

Deno.test("project, signed contract and pendency routes map to their actions", async () => {
  const seen: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    if (String(input).endsWith("/auth/v1/user")) {
      return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
    }
    const body = JSON.parse(String(init?.body));
    const p = body.p_payload ?? {};
    seen.push(`${body.p_action}:${p.id ?? p.project_id ?? p.proposal_id ?? ""}`);
    return Response.json({ data: { rows: [] }, replayed: false });
  };
  const handler = createHandler({ ...options, fetch: fetcher });
  const id = "55555555-5555-4555-8555-555555555555";
  const calls: [string, string, unknown][] = [
    [`/proposals/${id}/financial-draft`, "GET", undefined],
    ["/projects", "GET", undefined],
    [`/projects/${id}`, "GET", undefined],
    ["/signed-contracts", "GET", undefined],
    ["/pendencies", "GET", undefined],
    ["/projects", "POST", { name: "Pré-produção" }],
    [`/projects/${id}`, "PATCH", { expected_version: 1, notes: "x" }],
  ];
  for (const [path, method, body] of calls) {
    const response = await handler(
      request(path, method, body, method === "GET" ? {} : { "idempotency-key": `fixture-project-${seen.length}` }),
    );
    assert(response.status === 200, `${method} ${path} → ${response.status}`);
  }
  assert(
    seen.join(",") ===
      `proposal.financial_draft:${id},projects:,project.detail:${id},signed.contracts:,pendencies:,project.save:,project.save:${id}`,
    seen.join(","),
  );
});

Deno.test("payables, batch, partner, DAS and recurring routes map to their actions", async () => {
  const seen: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    if (String(input).endsWith("/auth/v1/user")) {
      return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
    }
    const body = JSON.parse(String(init?.body));
    const p = body.p_payload ?? {};
    seen.push(`${body.p_action}:${p.id ?? p.transaction_id ?? p.tab ?? ""}`);
    return Response.json({ data: { rows: [] }, replayed: false });
  };
  const handler = createHandler({ ...options, fetch: fetcher });
  const id = "66666666-6666-4666-8666-666666666666";
  const calls: [string, string, unknown][] = [
    ["/payables?tab=payable&window=7", "GET", undefined],
    ["/payables/summary", "GET", undefined],
    ["/partners", "GET", undefined],
    ["/tax-settings", "GET", undefined],
    ["/settlements/batch", "POST", { items: [] }],
    ["/transactions/batch", "POST", { items: [], notes: "x" }],
    ["/transactions/confirm-values", "POST", { items: [] }],
    [`/transactions/${id}/das-confirmation`, "POST", { expected_version: 1, amount: "10.00" }],
    ["/partners", "POST", { name: "Sócia" }],
    [`/partners/${id}`, "PATCH", { expected_version: 1, is_active: false }],
    ["/tax-settings", "PATCH", { expected_version: 1, das_due_day: 20 }],
    ["/das-rates", "POST", { competence_month: "2026-12-01", rate: "6.00" }],
    ["/recurring-costs", "GET", undefined],
    ["/recurring-costs", "POST", { description: "Contador", amount: "800.00", due_day: 10 }],
    [`/recurring-costs/${id}`, "PATCH", { expected_version: 1, amount: "850.00" }],
    [`/recurring-costs/${id}/delete`, "POST", { expected_version: 1 }],
    ["/recurring-costs/sync", "POST", {}],
  ];
  for (const [path, method, body] of calls) {
    const [pathname, query] = path.split("?");
    const response = await handler(
      request(pathname + (query ? `?${query}` : ""), method, body, method === "GET" ? {} : { "idempotency-key": `fixture-payables-${seen.length}` }),
    );
    assert(response.status === 200, `${method} ${path} → ${response.status}`);
  }
  assert(
    seen.join(",") ===
      `payables.list:payable,payables.summary:,partners:,tax.settings:,settlement.batch:,transaction.batch_patch:,transaction.confirm_values:,das.confirm:${id},partner.save:,partner.save:${id},tax_settings.save:,das_rate.save:,recurring.costs:,recurring.save:,recurring.save:${id},recurring.delete:${id},recurring.sync:`,
    seen.join(","),
  );
});

Deno.test("documents, document status and pendency routes map to their actions", async () => {
  const seen: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    if (String(input).endsWith("/auth/v1/user")) {
      return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
    }
    const body = JSON.parse(String(init?.body));
    const p = body.p_payload ?? {};
    seen.push(`${body.p_action}:${p.document_id ?? p.transaction_id ?? p.pendency_id ?? p.key ?? p.situation ?? ""}`);
    return Response.json({ data: { rows: [] }, replayed: false });
  };
  const handler = createHandler({ ...options, fetch: fetcher });
  const id = "77777777-7777-4777-8777-777777777777";
  const calls: [string, string, unknown][] = [
    [`/documents?transaction_id=${id}`, "GET", undefined],
    ["/document-statuses", "GET", undefined],
    ["/pendencies?situation=abertas", "GET", undefined],
    ["/documents", "POST", { storage_path: "2026/12/x.pdf", kind: "nfse" }],
    [`/documents/${id}`, "PATCH", { expected_version: 1, number: "12" }],
    [`/documents/${id}/delete`, "POST", { expected_version: 1 }],
    [`/transactions/${id}/document-status`, "POST", { expected_version: 1, status: "conferido" }],
    [`/transactions/${id}/supplier`, "POST", { expected_version: 1, supplier_id: id }],
    ["/document-statuses", "POST", { label: "Aguardando contador" }],
    ["/document-statuses/validar_iss", "PATCH", { expected_version: 1, label: "Validar ISS retido" }],
    ["/pendencies", "POST", { item: "NFC-e sem CNPJ", kind: "documento_fiscal" }],
    [`/pendencies/${id}`, "PATCH", { expected_version: 1, priority: "alta" }],
    [`/pendencies/${id}/resolve`, "POST", { expected_version: 2, situation: "resolvido" }],
    [`/pendencies/${id}/delete`, "POST", { expected_version: 3 }],
  ];
  for (const [path, method, body] of calls) {
    const [pathname, query] = path.split("?");
    const response = await handler(
      request(pathname + (query ? `?${query}` : ""), method, body, method === "GET" ? {} : { "idempotency-key": `fixture-documents-${seen.length}` }),
    );
    assert(response.status === 200, `${method} ${path} → ${response.status}`);
  }
  assert(
    seen.join(",") ===
      `documents:${id},document.statuses:,pendencies:abertas,document.save:,document.save:${id},document.delete:${id},transaction.document_status:${id},transaction.supplier:${id},document_status.save:,document_status.save:validar_iss,pendency.save:,pendency.save:${id},pendency.resolve:${id},pendency.delete:${id}`,
    seen.join(","),
  );
});
Deno.test("reconciliation routes map to their actions", async () => {
  const seen: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    if (String(input).endsWith("/auth/v1/user")) {
      return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
    }
    const body = JSON.parse(String(init?.body));
    const p = body.p_payload ?? {};
    seen.push(`${body.p_action}:${p.line_id ?? p.match_id ?? p.month ?? p.bank_account_id ?? ""}`);
    return Response.json({ data: { rows: [] }, replayed: false });
  };
  const handler = createHandler({ ...options, fetch: fetcher });
  const id = "88888888-8888-4888-8888-888888888888";
  const calls: [string, string, unknown][] = [
    [`/bank-months?bank_account_id=${id}`, "GET", undefined],
    [`/bank-statement?bank_account_id=${id}&month=2026-09`, "GET", undefined],
    [`/bank-lines/${id}/suggestions`, "GET", undefined],
    [`/bank-lines/${id}/matches`, "POST", { expected_version: 1, allocations: [{ settlement_id: id }] }],
    ["/bank-matches/batch", "POST", { items: [] }],
    [`/bank-lines/${id}/entries`, "POST", { expected_version: 1, kind: "rendimento" }],
    [`/bank-lines/${id}/undo`, "POST", { reason: "Vínculo errado" }],
    [`/matches/${id}/undo`, "POST", { reason: "Vínculo errado" }],
    ["/bank-months/balance", "POST", { bank_account_id: id, month: "2026-09", expected_version: 0, bank_balance: "10.00" }],
    ["/bank-months/close", "POST", { bank_account_id: id, month: "2026-09", expected_version: 1 }],
    ["/bank-months/reopen", "POST", { bank_account_id: id, month: "2026-09", expected_version: 2, reason: "Atraso" }],
  ];
  for (const [path, method, body] of calls) {
    const [pathname, query] = path.split("?");
    const response = await handler(
      request(pathname + (query ? `?${query}` : ""), method, body, method === "GET" ? {} : { "idempotency-key": `fixture-bank-${seen.length}` }),
    );
    assert(response.status === 200, `${method} ${path} → ${response.status}`);
  }
  assert(
    seen.join(",") ===
      `bank.months:${id},bank.statement:2026-09,bank.suggestions:${id},bank.match:${id},bank.match_batch:,bank.line.create:${id},bank.undo:${id},bank.undo:${id},bank.month.balance:2026-09,bank.month.close:2026-09,bank.month.reopen:2026-09`,
    seen.join(","),
  );
});
Deno.test("report, management panel, project closing and saved filter routes map to their actions", async () => {
  const seen: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    if (String(input).endsWith("/auth/v1/user")) {
      return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
    }
    const body = JSON.parse(String(init?.body));
    const p = body.p_payload ?? {};
    seen.push(`${body.p_action}:${p.project_id ?? p.filter_id ?? p.screen ?? p.basis ?? p.granularity ?? p.segment ?? ""}`);
    return Response.json({ data: { rows: [] }, replayed: false });
  };
  const handler = createHandler({ ...options, fetch: fetcher });
  const id = "99999999-9999-4999-8999-999999999999";
  const calls: [string, string, unknown][] = [
    ["/reports/management-dre?from=2026-09-01&to=2026-10-31&basis=competence", "GET", undefined],
    ["/reports/management-dre/detail?from=2026-09-01&to=2026-10-31&basis=cash&section=cost", "GET", undefined],
    ["/reports/cash-projection?from=2026-09-01&to=2026-10-31&granularity=week", "GET", undefined],
    ["/management-panel?segment=b2b", "GET", undefined],
    ["/saved-filters?screen=contas", "GET", undefined],
    [`/projects/${id}/result`, "GET", undefined],
    [`/projects/${id}/seller-commission`, "POST", { expected_version: 1 }],
    [`/projects/${id}/close`, "POST", { expected_version: 2 }],
    [`/projects/${id}/reopen`, "POST", { expected_version: 3, reason: "Nota nova" }],
    ["/saved-filters", "POST", { screen: "contas", name: "Vencidos", filters: { status: "vencido" } }],
    [`/saved-filters/${id}/delete`, "POST", {}],
  ];
  for (const [path, method, body] of calls) {
    const [pathname, query] = path.split("?");
    const response = await handler(
      request(pathname + (query ? `?${query}` : ""), method, body, method === "GET" ? {} : { "idempotency-key": `fixture-report-${seen.length}` }),
    );
    assert(response.status === 200, `${method} ${path} → ${response.status}`);
  }
  assert(
    seen.join(",") ===
      `report.dre_v2:competence,report.dre_detail:cash,report.cash_projection:week,management.panel:b2b,filters:contas,project.result:${id},project.commission:${id},project.close:${id},project.reopen:${id},filter.save:contas,filter.delete:${id}`,
    seen.join(","),
  );
});

Deno.test("finance role and history routes map to their actions", async () => {
  const seen: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    if (String(input).endsWith("/auth/v1/user")) {
      return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
    }
    const body = JSON.parse(String(init?.body));
    const p = body.p_payload ?? {};
    seen.push(`${body.p_action}:${p.transaction_id ?? p.user_id ?? p.actor_id ?? ""}`);
    return Response.json({ data: { rows: [] }, replayed: false });
  };
  const handler = createHandler({ ...options, fetch: fetcher });
  const id = "99999999-9999-4999-8999-999999999999";
  const calls: [string, string, unknown][] = [
    ["/me/finance-role", "GET", undefined],
    ["/team/finance-roles", "GET", undefined],
    ["/team/finance-roles", "POST", { user_id: id, finance_role: "contabilidade" }],
    [`/audit-events?actor_id=${id}`, "GET", undefined],
    [`/transactions/${id}/history`, "GET", undefined],
  ];
  for (const [path, method, body] of calls) {
    const [pathname, query] = path.split("?");
    const response = await handler(
      request(pathname + (query ? `?${query}` : ""), method, body, method === "GET" ? {} : { "idempotency-key": `fixture-role-${seen.length}` }),
    );
    assert(response.status === 200, `${method} ${path} → ${response.status}`);
  }
  assert(
    seen.join(",") === `me.role:,team.roles:,team.role.save:${id},audit.events:${id},transaction.history:${id}`,
    seen.join(","),
  );
});

Deno.test("cancellation and client credit routes reach their actions", async () => {
  const seen: string[] = [];
  const handler = createHandler({
    ...options,
    fetch: async (input, init) => {
      if (String(input).endsWith("/auth/v1/user")) return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
      const body = JSON.parse(String(init?.body));
      const p = body.p_payload ?? {};
      seen.push(`${body.p_action}:${p.project_id ?? p.prospect_id ?? ""}`);
      return Response.json({ data: {}, replayed: false });
    },
  });
  const id = "99999999-9999-4999-8999-999999999999";
  const calls: [string, string, unknown][] = [
    [`/projects/${id}/cancel-draft`, "GET", undefined],
    [`/projects/${id}/cancel`, "POST", { expected_version: 1, reason: "Cliente desistiu", total: true }],
    [`/client-credits?prospect_id=${id}`, "GET", undefined],
  ];
  for (const [path, method, body] of calls) {
    const [pathname, query] = path.split("?");
    const response = await handler(
      request(pathname + (query ? `?${query}` : ""), method, body, method === "GET" ? {} : { "idempotency-key": "fixture-cancel-01" }),
    );
    assert(response.status === 200, `${method} ${path} → ${response.status}`);
  }
  assert(
    seen.join(",") === `project.cancel_draft:${id},project.cancel:${id},client.credits:${id}`,
    seen.join(","),
  );
});

Deno.test("OFX upload sends rows and the ledger balance to bank.preview", async () => {
  let payload: Record<string, unknown> = {};
  const handler = createHandler({
    ...options,
    fetch: async (input, init) => {
      if (String(input).endsWith("/auth/v1/user")) return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
      const body = JSON.parse(String(init?.body));
      if (body.p_action === "upload.authorize") return Response.json({ ok: true });
      payload = body.p_payload;
      return Response.json({ data: { batch_id: "b" }, replayed: false });
    },
  });
  const ofx = `OFXHEADER:100\nDATA:OFXSGML\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260905000000[-3:BRT]<TRNAMT>-300.00<FITID>N1<MEMO>Pix enviado</STMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>3091.48<DTASOF>20260930</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
  const response = await handler(
    new Request("https://fixture.invalid/v1/bank-imports/file-preview?filename=set.ofx&bank_account_id=fixture", {
      method: "POST",
      headers: { authorization: "Bearer fixture", "idempotency-key": "fixture-ofx-01" },
      body: new TextEncoder().encode(ofx),
    }),
  );
  assert(response.status === 200, String(response.status));
  assert(payload.ledger_balance === "3091.48" && payload.ledger_date === "2026-09-30", JSON.stringify(payload));
  assert(JSON.stringify(payload.rows) === JSON.stringify([{ source_row: 1, date: "2026-09-05", amount: "300.00", direction: "debit", description: "Pix enviado", external_id: "N1" }]), JSON.stringify(payload.rows));
});

Deno.test("CBS/IBS routes reach their actions", async () => {
  const seen: string[] = [];
  const handler = createHandler({
    ...options,
    fetch: async (input, init) => {
      if (String(input).endsWith("/auth/v1/user")) return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
      const body = JSON.parse(String(init?.body));
      const p = body.p_payload ?? {};
      seen.push(`${body.p_action}:${p.id ?? p.supplier_regime ?? p.month ?? ""}`);
      return Response.json({ data: {}, replayed: false });
    },
  });
  const id = "99999999-9999-4999-8999-999999999999";
  const calls: [string, string, unknown][] = [
    ["/tax-config", "GET", undefined],
    ["/reports/cbs-ibs?month=2027-02-01", "GET", undefined],
    ["/tax-regimes", "POST", { start_date: "2027-01-01", regime: "simples_fora" }],
    [`/tax-regimes/${id}`, "PATCH", { expected_version: 1, notes: "x" }],
    [`/tax-regimes/${id}/delete`, "POST", { expected_version: 1 }],
    ["/cbs-ibs-rules/regular", "PATCH", { expected_version: 1, credit_percent: "100" }],
    ["/cbs-ibs-rates", "PATCH", { expected_version: 1, cbs_rate: "8.80" }],
  ];
  for (const [path, method, body] of calls) {
    const [pathname, query] = path.split("?");
    const response = await handler(
      request(pathname + (query ? `?${query}` : ""), method, body, method === "GET" ? {} : { "idempotency-key": `fixture-tax-${seen.length}0` }),
    );
    assert(response.status === 200, `${method} ${path} → ${response.status}`);
  }
  assert(
    seen.join(",") === `tax.config:,report.cbs_ibs:2027-02-01,tax_regime.save:,tax_regime.save:${id},tax_regime.delete:${id},cbs_ibs_rule.save:regular,cbs_ibs_rates.save:`,
    seen.join(","),
  );
});
