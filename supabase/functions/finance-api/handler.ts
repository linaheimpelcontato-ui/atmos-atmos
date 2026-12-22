import { downloadStream } from "./exports.ts";
import { parseStatement } from "./statements.ts";
import {
  buildWorkbook,
  buildZip,
  Drive,
  type Entry,
  googleAccessToken,
  mimeOf,
  type PackageData,
  packageRoot,
  parseServiceAccount,
  sendToDrive,
  sha256,
  workbookName,
  XLSX_MIME,
} from "./accounting.ts";

type Json = Record<string, unknown>;
export type Config = {
  supabaseUrl: string;
  anonKey: string;
  allowedOrigins: string[];
  fetch?: typeof fetch;
  timeoutMs?: number;
  background?: (task: Promise<unknown>) => void;
  googleServiceAccount?: string;
  resendApiKey?: string;
  cronSecret?: string;
  serviceRoleKey?: string;
  manychatApiKey?: string;
};
const errorStatuses: Record<string, number> = {
  INVALID_REQUEST: 400,
  NOT_FOUND: 404,
  MODULE_FORBIDDEN: 403,
  RECORD_FORBIDDEN: 403,
  AUTH_REQUIRED: 401,
  VERSION_CONFLICT: 409,
  IDEMPOTENCY_CONFLICT: 409,
  LEGACY_REVIEW_REQUIRED: 409,
  ADJUSTMENT_REQUIRED: 409,
  SUPPLIER_REVIEW_REQUIRED: 409,
  PIPELINE_STAGE_REQUIRED: 422,
  OVERLAP_REVIEW_REQUIRED: 409,
  UNSUPPORTED_MATCH_MODE: 422,
  EXPORT_EXPIRED: 410,
  EXPORT_NOT_READY: 409,
  DECISION_REQUIRED: 422,
  INVALID_TRANSITION: 422,
  FINANCIAL_DATA_REQUIRED: 422,
  RATE_LIMITED: 429,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_FILE: 415,
  DEPENDENCY_UNAVAILABLE: 503,
  DRIVE_NOT_CONFIGURED: 422,
  DRIVE_FOLDER_UNAVAILABLE: 422,
  DRIVE_UNAVAILABLE: 503,
  TIMEOUT: 504,
};

async function limitedBody(
  request: Request,
  maximum: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > maximum) throw new Error("PAYLOAD_TOO_LARGE");
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let abort: () => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    abort = () => {
      void reader.cancel().catch(() => {});
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
  try {
    while (true) {
      const { done, value } = await Promise.race([reader.read(), aborted]);
      if (signal.aborted) throw signal.reason;
      if (done) break;
      size += value.length;
      if (size > maximum) {
        await reader.cancel();
        throw new Error("PAYLOAD_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally {
    signal.removeEventListener("abort", abort);
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

const safeName = (name: string) =>
  // deno-lint-ignore no-control-regex
  name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 150) || "arquivo";
const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

function upstreamError(result: Json): string {
  const known = String(result?.message ?? "").split(":")[0];
  return Object.hasOwn(errorStatuses, known)
    ? known
    : result?.code === "P0429"
    ? "RATE_LIMITED"
    : result?.code === "42501"
    ? "MODULE_FORBIDDEN"
    : ["22023", "22P02"].includes(String(result?.code))
    ? "INVALID_REQUEST"
    : result?.code === "P0002"
    ? "NOT_FOUND"
    : "DEPENDENCY_UNAVAILABLE";
}

function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

type Claimed = {
  messages: { id: string; kind: string; to: string[] | null; subject: string; body: string }[];
  from_name: string;
  from_email: string | null;
  reply_to: string | null;
};

// Envia as mensagens reservadas pelo Resend; sem chave do provedor, registra como "simulado" (ambiente local).
export async function billingDispatch(
  config: Config,
  fetcher: typeof fetch,
  claim: (limit: number) => Promise<Json>,
  mark: (results: Json[]) => Promise<Json>,
): Promise<Json> {
  const totals: Record<string, number> = { enviado: 0, simulado: 0, falhou: 0 };
  for (let round = 0; round < 4; round++) {
    const batch = await claim(50) as unknown as Claimed;
    if (!batch.messages?.length) break;
    const results: Json[] = [];
    for (const m of batch.messages) {
      if (!config.resendApiKey) {
        results.push({ id: m.id, status: "simulado" });
        continue;
      }
      if (!batch.from_email || !m.to?.length) {
        results.push({ id: m.id, status: "falhou", error: !batch.from_email ? "Remetente não configurado." : "Sem destinatário." });
        continue;
      }
      try {
        const r = await fetcher("https://api.resend.com/emails", {
          method: "POST",
          signal: AbortSignal.timeout(15000),
          headers: { Authorization: `Bearer ${config.resendApiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: `${batch.from_name} <${batch.from_email}>`,
            to: m.to,
            subject: m.subject,
            text: m.body,
            ...(batch.reply_to ? { reply_to: batch.reply_to } : {}),
          }),
        });
        const out = await r.json().catch(() => ({}));
        results.push(
          r.ok && out?.id
            ? { id: m.id, status: "enviado", provider_id: String(out.id) }
            : { id: m.id, status: "falhou", error: `Provedor respondeu ${r.status}${out?.message ? `: ${String(out.message).slice(0, 200)}` : ""}` },
        );
      } catch {
        results.push({ id: m.id, status: "falhou", error: "Provedor de e-mail indisponível." });
      }
    }
    await mark(results);
    for (const r of results) totals[String(r.status)]++;
  }
  return totals;
}

type McItem = { id: string; contact_id: string | null; phone: string | null; action: string; name: string; value: string | null };
const MC = "https://api.manychat.com/fb";

// Decisão #60: envia a fila do ManyChat (etiquetas, campos e fluxos por nome). Sem chave = "simulated";
// contato sem código é procurado pelo telefone; sem achar = "skipped".
export async function manychatDispatch(
  config: Config,
  fetcher: typeof fetch,
  claim: (limit: number) => Promise<Json>,
  mark: (results: Json[]) => Promise<Json>,
): Promise<Json> {
  const totals: Record<string, number> = { sent: 0, simulated: 0, failed: 0, skipped: 0 };
  const call = async (path: string, init: RequestInit) => {
    const r = await fetcher(`${MC}${path}`, {
      ...init,
      signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${config.manychatApiKey}`, "Content-Type": "application/json", Accept: "application/json" },
    });
    const out = await r.json().catch(() => ({}));
    return { ok: r.ok && out?.status === "success", status: r.status, out };
  };
  for (let round = 0; round < 4; round++) {
    const batch = await claim(50) as unknown as { items: McItem[] };
    if (!batch.items?.length) break;
    const results: Json[] = [];
    for (const it of batch.items) {
      if (!config.manychatApiKey) { results.push({ id: it.id, status: "simulated" }); continue; }
      try {
        let contact = it.contact_id;
        if (!contact && it.phone) {
          const phone = "+" + it.phone.replace(/\D/g, "");
          const found = await call(`/subscriber/findBySystemField?phone=${encodeURIComponent(phone)}`, { method: "GET" });
          contact = found.ok && found.out?.data?.id ? String(found.out.data.id) : null;
          // Chave recusada, limite de chamadas ou ManyChat fora do ar não é "contato não achado": fica como falha, com o motivo.
          if (!found.ok && (found.status === 401 || found.status === 403 || found.status === 429 || found.status >= 500)) {
            results.push({ id: it.id, status: "failed", error: found.status === 401 || found.status === 403 ? "ManyChat recusou a chave da API." : `ManyChat respondeu ${found.status}` });
            continue;
          }
        }
        if (!contact) { results.push({ id: it.id, status: "skipped", error: "Contato não encontrado no ManyChat." }); continue; }
        const subscriber_id = /^\d+$/.test(contact) ? Number(contact) : contact;
        const r = it.action === "add_tag"
          ? await call("/subscriber/addTagByName", { method: "POST", body: JSON.stringify({ subscriber_id, tag_name: it.name }) })
          : it.action === "remove_tag"
          ? await call("/subscriber/removeTagByName", { method: "POST", body: JSON.stringify({ subscriber_id, tag_name: it.name }) })
          : it.action === "set_field"
          ? await call("/subscriber/setCustomFieldByName", { method: "POST", body: JSON.stringify({ subscriber_id, field_name: it.name, field_value: it.value ?? "" }) })
          : await call("/sending/sendFlow", { method: "POST", body: JSON.stringify({ subscriber_id, flow_ns: it.name }) });
        results.push(r.ok
          ? { id: it.id, status: "sent", contact_id: String(contact) }
          : { id: it.id, status: "failed", error: `ManyChat respondeu ${r.status}${r.out?.message ? `: ${String(r.out.message).slice(0, 200)}` : ""}` });
      } catch {
        results.push({ id: it.id, status: "failed", error: "ManyChat indisponível." });
      }
    }
    await mark(results);
    for (const r of results) totals[String(r.status)]++;
  }
  return totals;
}

// POST /accounting/packages {month}: monta o pacote do mês, entrega no Drive ou guarda o .zip, e registra o envio.
async function accountingPackage(ctx: {
  config: Config;
  fetcher: typeof fetch;
  headers: Record<string, string>;
  key: string;
  request: Request;
  fail: (code: string) => Response;
  respond: (data: Json) => Response;
}): Promise<Response> {
  const { config, fetcher, headers, fail } = ctx;
  let input: Json;
  try {
    input = JSON.parse(new TextDecoder().decode(await limitedBody(ctx.request, 4096, AbortSignal.timeout(15000))));
  } catch (error) {
    if (error instanceof Error && error.message === "PAYLOAD_TOO_LARGE") return fail("PAYLOAD_TOO_LARGE");
    return fail("INVALID_REQUEST");
  }
  if (
    !input || typeof input !== "object" || Array.isArray(input) ||
    Object.keys(input).some((k) => k !== "month") || !/^\d{4}-\d{2}-01$/.test(String(input.month))
  ) return fail("INVALID_REQUEST");
  const signal = AbortSignal.timeout(Math.max(config.timeoutMs ?? 15000, 120000));
  const rpc = async (query: boolean, action: string, payload: Json): Promise<Json> => {
    const response = await fetcher(`${config.supabaseUrl}/rest/v1/rpc/${query ? "finance_query_v1" : "finance_command_v1"}`, {
      method: "POST",
      headers,
      signal,
      body: JSON.stringify({ p_action: action, p_payload: payload, ...(query ? {} : { p_idempotency_key: ctx.key }) }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(upstreamError(result));
    if (result?.error) throw new Error(String(result.error.code));
    return result.data as Json;
  };
  const data = await rpc(true, "accounting.package_data", { month: input.month }) as unknown as PackageData;
  const sa = parseServiceAccount(config.googleServiceAccount);
  if (data.drive_folder_id && !sa) return fail("DRIVE_NOT_CONFIGURED");

  const entries: Entry[] = [{ name: workbookName(data), bytes: await buildWorkbook(data.sheets), mime: XLSX_MIME }];
  const missing: string[] = [];
  let total = entries[0].bytes.length;
  for (const file of data.files) {
    const response = await fetcher(
      `${config.supabaseUrl}/storage/v1/object/authenticated/${file.bucket}/${encodePath(file.path)}`,
      { headers: { apikey: headers.apikey, Authorization: headers.Authorization }, signal },
    );
    if (!response.ok) {
      await response.arrayBuffer().catch(() => undefined);
      missing.push(file.name);
      continue;
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    total += bytes.length;
    if (total > 150 * 1024 * 1024) return fail("PAYLOAD_TOO_LARGE");
    entries.push({ name: file.name, bytes, mime: mimeOf(file.name) });
  }
  const manifest: Json = {
    workbook: entries[0].name,
    sheets: data.sheets.map((s) => ({ name: s.name, rows: s.rows.length })),
    files: entries.slice(1).map((e) => e.name),
    missing,
  };
  const register: Json = {
    month: data.month,
    version: data.next_version,
    file_count: entries.length,
    manifest,
  };
  if (data.drive_folder_id && sa) {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(new Date()).map((p) => [p.type, p.value]),
    );
    const drive = new Drive(await googleAccessToken(sa, fetcher, signal), fetcher, signal);
    const folder = await sendToDrive(
      drive,
      data.drive_folder_id,
      data,
      entries,
      `${parts.day}-${parts.month}-${parts.year} ${parts.hour}h${parts.minute}`,
    );
    Object.assign(register, {
      destination: "drive",
      drive_folder_id: folder,
      size_bytes: entries.reduce((n, e) => n + e.bytes.length, 0),
    });
  } else {
    const zip = await buildZip(packageRoot(data), entries);
    const path = `pacotes/${data.month.slice(0, 7)}/v${data.next_version}-${crypto.randomUUID().slice(0, 8)}.zip`;
    const stored = await fetcher(`${config.supabaseUrl}/storage/v1/object/finance-accounting/${path}`, {
      method: "POST",
      signal,
      headers: { apikey: headers.apikey, Authorization: headers.Authorization, "Content-Type": "application/zip", "x-upsert": "false" },
      body: new Uint8Array(zip),
    });
    await stored.arrayBuffer().catch(() => undefined);
    if (!stored.ok) return fail(stored.status === 413 ? "PAYLOAD_TOO_LARGE" : stored.status === 403 ? "MODULE_FORBIDDEN" : "DEPENDENCY_UNAVAILABLE");
    Object.assign(register, { destination: "zip", storage_path: path, size_bytes: zip.length, sha256: await sha256(zip) });
  }
  return ctx.respond({ data: await rpc(false, "accounting.package.register", register) });
}

function route(
  method: string,
  path: string,
  body: Json,
  search: URLSearchParams,
): { query: boolean; action: string; payload: Json } {
  const params = Object.fromEntries(search.entries()) as Json;
  if (typeof params.limit === "string") params.limit = Number(params.limit);
  if (typeof params.part_number === "string") {
    params.part_number = Number(params.part_number);
  }
  if (params.overdue === "true" || params.overdue === "false") {
    params.overdue = params.overdue === "true";
  }
  let match: RegExpMatchArray | null;
  if (method === "POST" && (match = path.match(/^\/commands\/([a-z.]+)$/))) {
    return { query: false, action: match[1], payload: body };
  }
  if (method === "GET" && (match = path.match(/^\/queries\/([a-z.]+)$/))) {
    return { query: true, action: match[1], payload: params };
  }
  const queries: Record<string, string> = {
    "/transactions": "transactions",
    "/reports/dre": "report",
    "/reports/cash-flow": "report",
    "/reports/detail": "report.detail",
    "/chart-of-accounts": "chart.accounts",
    "/bank-accounts": "bank.accounts",
    "/pending-items": "pending.items",
    "/bank-lines": "bank.lines",
    "/branches": "branches",
    "/settings": "settings",
    "/payment-methods": "payment.methods",
    "/category-accounts": "category.accounts",
    "/proposal-parameters": "proposal.parameters",
    "/projects": "projects",
    "/signed-contracts": "signed.contracts",
    "/pendencies": "pendencies",
    "/payables": "payables.list",
    "/payables/summary": "payables.summary",
    "/partners": "partners",
    "/tax-settings": "tax.settings",
    "/recurring-costs": "recurring.costs",
    "/documents": "documents",
    "/document-statuses": "document.statuses",
    "/bank-months": "bank.months",
    "/bank-statement": "bank.statement",
    "/reports/management-dre": "report.dre_v2",
    "/reports/management-dre/detail": "report.dre_detail",
    "/reports/cash-projection": "report.cash_projection",
    "/management-panel": "management.panel",
    "/saved-filters": "filters",
    "/me/finance-role": "me.role",
    "/team/finance-roles": "team.roles",
    "/audit-events": "audit.events",
    "/client-credits": "client.credits",
    "/tax-config": "tax.config",
    "/reports/cbs-ibs": "report.cbs_ibs",
    "/accounting/packages": "accounting.packages",
    "/billing/messages": "billing.messages",
  };
  if (method === "GET" && queries[path]) {
    return {
      query: true,
      action: queries[path],
      payload: path === "/reports/cash-flow"
        ? { ...params, basis: "cash" }
        : params,
    };
  }
  if (
    method === "GET" && (match = path.match(/^\/operations\/([^/]+)\/result$/))
  ) {
    return {
      query: true,
      action: "proposal.result",
      payload: { proposal_id: match[1] },
    };
  }
  if (
    method === "GET" &&
    (match = path.match(/^\/proposals\/([^/]+)\/financial-draft$/))
  ) {
    return {
      query: true,
      action: "proposal.financial_draft",
      payload: { proposal_id: match[1] },
    };
  }
  if (method === "GET" && (match = path.match(/^\/transactions\/([^/]+)\/history$/))) {
    return {
      query: true,
      action: "transaction.history",
      payload: { transaction_id: match[1] },
    };
  }
  if (method === "GET" && (match = path.match(/^\/projects\/([^/]+)\/cancel-draft$/))) {
    return {
      query: true,
      action: "project.cancel_draft",
      payload: { project_id: match[1] },
    };
  }
  if (method === "GET" && (match = path.match(/^\/projects\/([^/]+)\/result$/))) {
    return {
      query: true,
      action: "project.result",
      payload: { project_id: match[1] },
    };
  }
  if (method === "GET" && (match = path.match(/^\/projects\/([^/]+)$/))) {
    return {
      query: true,
      action: "project.detail",
      payload: { project_id: match[1] },
    };
  }
  if (
    method === "GET" && (match = path.match(/^\/proposals\/([^/]+)\/context$/))
  ) {
    return {
      query: true,
      action: "proposal.context",
      payload: { proposal_id: match[1] },
    };
  }
  if (
    method === "GET" && (match = path.match(/^\/products\/([^/]+)\/suppliers$/))
  ) {
    return {
      query: true,
      action: "product.suppliers",
      payload: { product_id: match[1] },
    };
  }
  if (method === "GET" && (match = path.match(/^\/exports\/([^/]+)$/))) {
    return { query: true, action: "export.job", payload: { job_id: match[1] } };
  }
  if (
    method === "GET" &&
    (match = path.match(/^\/bank-lines\/([^/]+)\/candidates$/))
  ) {
    return {
      query: true,
      action: "bank.candidates",
      payload: { ...params, line_id: match[1] },
    };
  }
  if (
    method === "GET" &&
    (match = path.match(/^\/bank-lines\/([^/]+)\/suggestions$/))
  ) {
    return {
      query: true,
      action: "bank.suggestions",
      payload: { ...params, line_id: match[1] },
    };
  }
  if (method === "GET" && (match = path.match(/^\/bank-imports\/([^/]+)$/))) {
    return {
      query: true,
      action: "bank.batch",
      payload: { batch_id: match[1] },
    };
  }
  if (
    method === "GET" &&
    (match = path.match(/^\/bank-imports\/([^/]+)\/status$/))
  ) return { query: true, action: "bank.job", payload: { batch_id: match[1] } };
  if (method === "GET" && (match = path.match(/^\/transactions\/([^/]+)$/))) {
    return {
      query: true,
      action: "transaction.detail",
      payload: { transaction_id: match[1] },
    };
  }
  if (
    method === "PATCH" &&
    (match = path.match(/^\/(chart-of-accounts|bank-accounts|payment-methods|category-accounts)\/([^/]+)$/))
  ) {
    const saveActions: Record<string, string> = {
      "chart-of-accounts": "chart.save",
      "bank-accounts": "bank.account.save",
      "payment-methods": "payment_method.save",
      "category-accounts": "category_account.save",
    };
    return {
      query: false,
      action: saveActions[match[1]],
      payload: { ...body, id: match[2] },
    };
  }
  if (method === "PATCH" && (match = path.match(/^\/projects\/([^/]+)$/))) {
    return {
      query: false,
      action: "project.save",
      payload: { ...body, id: match[1] },
    };
  }
  if (method === "PATCH" && (match = path.match(/^\/partners\/([^/]+)$/))) {
    return {
      query: false,
      action: "partner.save",
      payload: { ...body, id: match[1] },
    };
  }
  if (method === "PATCH" && (match = path.match(/^\/recurring-costs\/([^/]+)$/))) {
    return {
      query: false,
      action: "recurring.save",
      payload: { ...body, id: match[1] },
    };
  }
  if (method === "PATCH" && (match = path.match(/^\/documents\/([^/]+)$/))) {
    return {
      query: false,
      action: "document.save",
      payload: { ...body, document_id: match[1] },
    };
  }
  if (method === "PATCH" && (match = path.match(/^\/document-statuses\/([^/]+)$/))) {
    return {
      query: false,
      action: "document_status.save",
      payload: { ...body, key: match[1] },
    };
  }
  if (method === "PATCH" && (match = path.match(/^\/pendencies\/([^/]+)$/))) {
    return {
      query: false,
      action: "pendency.save",
      payload: { ...body, pendency_id: match[1] },
    };
  }
  if (method === "PATCH" && (match = path.match(/^\/tax-regimes\/([^/]+)$/))) {
    return { query: false, action: "tax_regime.save", payload: { ...body, id: match[1] } };
  }
  if (method === "PATCH" && (match = path.match(/^\/cbs-ibs-rules\/([^/]+)$/))) {
    return { query: false, action: "cbs_ibs_rule.save", payload: { ...body, supplier_regime: match[1] } };
  }
  if (method === "PATCH" && path === "/billing-settings") {
    return { query: false, action: "billing.settings.save", payload: body };
  }
  if (method === "PATCH" && path === "/accounting-settings") {
    return { query: false, action: "accounting.settings.save", payload: body };
  }
  if (method === "PATCH" && path === "/cbs-ibs-rates") {
    return { query: false, action: "cbs_ibs_rates.save", payload: body };
  }
  if (method === "PATCH" && path === "/tax-settings") {
    return { query: false, action: "tax_settings.save", payload: body };
  }
  if (method === "PATCH" && path === "/proposal-parameters") {
    return { query: false, action: "proposal_parameters.save", payload: body };
  }
  const commands: Record<string, string> = {
    "/suppliers/with-product-link": "supplier.link",
    "/transactions": "transaction.create",
    "/proposals": "proposal.save",
    "/bank-imports/preview": "bank.preview",
    "/settings": "settings.configure",
    "/exports": "export.create",
    "/chart-of-accounts": "chart.save",
    "/bank-accounts": "bank.account.save",
    "/payment-methods": "payment_method.save",
    "/category-map": "category_map.save",
    "/prospects": "prospect.create",
    "/projects": "project.save",
    "/settlements/batch": "settlement.batch",
    "/transactions/batch": "transaction.batch_patch",
    "/transactions/confirm-values": "transaction.confirm_values",
    "/partners": "partner.save",
    "/tax-regimes": "tax_regime.save",
    "/das-rates": "das_rate.save",
    "/recurring-costs": "recurring.save",
    "/recurring-costs/sync": "recurring.sync",
    "/documents": "document.save",
    "/document-statuses": "document_status.save",
    "/pendencies": "pendency.save",
    "/bank-matches/batch": "bank.match_batch",
    "/bank-months/balance": "bank.month.balance",
    "/bank-months/close": "bank.month.close",
    "/bank-months/reopen": "bank.month.reopen",
    "/saved-filters": "filter.save",
    "/team/finance-roles": "team.role.save",
  };
  if (method === "POST" && commands[path]) {
    return { query: false, action: commands[path], payload: body };
  }
  if (method === "PATCH" && (match = path.match(/^\/transactions\/([^/]+)$/))) {
    return {
      query: false,
      action: "transaction.patch",
      payload: { ...body, transaction_id: match[1] },
    };
  }
  const patterns: [RegExp, string, string][] = [
    [
      /^\/proposals\/([^/]+)\/transitions$/,
      "proposal.transition",
      "proposal_id",
    ],
    [/^\/bank-imports\/([^/]+)\/run$/, "bank.run", "batch_id"],
    [/^\/exports\/([^/]+)\/run$/, "export.run", "job_id"],
    [
      /^\/transactions\/([^/]+)\/legacy-review$/,
      "legacy.adopt",
      "transaction_id",
    ],
    [
      /^\/proposals\/([^/]+)\/financial-preview$/,
      "plan.preview",
      "proposal_id",
    ],
    [
      /^\/proposals\/([^/]+)\/cost-sale-review$/,
      "proposal.review",
      "proposal_id",
    ],
    [
      /^\/proposals\/([^/]+)\/cost-sale-review\/release$/,
      "proposal.review.release",
      "proposal_id",
    ],
    [
      /^\/transactions\/([^/]+)\/settlements$/,
      "settlement.create",
      "transaction_id",
    ],
    [
      /^\/transactions\/([^/]+)\/adjustments$/,
      "transaction.adjust",
      "transaction_id",
    ],
    [
      /^\/settlements\/([^/]+)\/corrections$/,
      "settlement.correct",
      "settlement_id",
    ],
    [/^\/bank-imports\/([^/]+)\/confirm$/, "bank.queue", "batch_id"],
    [/^\/bank-lines\/([^/]+)\/matches$/, "bank.match", "line_id"],
    [/^\/matches\/([^/]+)\/undo$/, "bank.undo", "match_id"],
    [/^\/bank-lines\/([^/]+)\/undo$/, "bank.undo", "line_id"],
    [/^\/bank-lines\/([^/]+)\/entries$/, "bank.line.create", "line_id"],
    [/^\/chart-of-accounts\/([^/]+)\/delete$/, "chart.delete", "id"],
    [/^\/bank-accounts\/([^/]+)\/delete$/, "bank.account.delete", "id"],
    [/^\/payment-methods\/([^/]+)\/delete$/, "payment_method.delete", "id"],
    [/^\/transactions\/([^/]+)\/das-confirmation$/, "das.confirm", "transaction_id"],
    [/^\/recurring-costs\/([^/]+)\/delete$/, "recurring.delete", "id"],
    [/^\/documents\/([^/]+)\/delete$/, "document.delete", "document_id"],
    [/^\/transactions\/([^/]+)\/document-status$/, "transaction.document_status", "transaction_id"],
    [/^\/transactions\/([^/]+)\/supplier$/, "transaction.supplier", "transaction_id"],
    [/^\/pendencies\/([^/]+)\/resolve$/, "pendency.resolve", "pendency_id"],
    [/^\/pendencies\/([^/]+)\/delete$/, "pendency.delete", "pendency_id"],
    [/^\/projects\/([^/]+)\/close$/, "project.close", "project_id"],
    [/^\/projects\/([^/]+)\/reopen$/, "project.reopen", "project_id"],
    [/^\/projects\/([^/]+)\/cancel$/, "project.cancel", "project_id"],
    [/^\/tax-regimes\/([^/]+)\/delete$/, "tax_regime.delete", "id"],
    [/^\/projects\/([^/]+)\/seller-commission$/, "project.commission", "project_id"],
    [/^\/saved-filters\/([^/]+)\/delete$/, "filter.delete", "filter_id"],
  ];
  if (method === "POST") {
    for (const [pattern, action, key] of patterns) {
      if ((match = path.match(pattern))) {
        return { query: false, action, payload: { ...body, [key]: match[1] } };
      }
    }
  }
  if (
    method === "POST" &&
    /^\/proposals\/[^/]+\/financial-confirmation$/.test(path)
  ) {
    return {
      query: false,
      action: "plan.confirm",
      payload: { ...body, proposal_id: path.split("/")[2] },
    };
  }
  throw new Error("NOT_FOUND");
}

export function createHandler(
  config: Config,
): (request: Request) => Promise<Response> {
  const fetcher = config.fetch ?? fetch;
  return async (request) => {
    const requestId = crypto.randomUUID();
    const started = performance.now();
    const origin = request.headers.get("origin");
    const headers = new Headers({
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Request-ID": requestId,
      "Vary": "Origin",
    });
    if (origin && config.allowedOrigins.includes(origin)) {
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set(
        "Access-Control-Allow-Headers",
        // x-client-info: supabase-js sends it on every functions.invoke call.
        "authorization, apikey, content-type, idempotency-key, x-client-info",
      );
      headers.set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS");
      headers.set(
        "Access-Control-Expose-Headers",
        "X-Request-ID, Retry-After, Content-Disposition",
      );
    }
    const respond = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), { status, headers });
    const messages: Record<string, string> = {
      AUTH_REQUIRED: "Entre novamente para continuar.",
      MODULE_FORBIDDEN: "Seu acesso não permite esta operação.",
      RECORD_FORBIDDEN: "Você não tem acesso a este registro.",
      NOT_FOUND: "Registro não encontrado.",
      INVALID_REQUEST: "Revise os campos enviados.",
      VERSION_CONFLICT: "O registro mudou. Recarregue antes de continuar.",
      IDEMPOTENCY_CONFLICT: "Esta chave já identifica outra solicitação.",
      LEGACY_REVIEW_REQUIRED:
        "Revise e classifique o registro antigo antes de continuar.",
      ADJUSTMENT_REQUIRED: "A alteração exige revisão ou ajuste explícito.",
      DECISION_REQUIRED:
        "A política operacional precisa ser definida e registrada.",
      FINANCIAL_DATA_REQUIRED: "Complete as informações financeiras indicadas.",
      INVALID_TRANSITION: "Esta operação não é permitida no estado atual.",
      OVERLAP_REVIEW_REQUIRED: "Revise a possível sobreposição entre extratos.",
      UNSUPPORTED_MATCH_MODE:
        "Este modo de conciliação depende de uma política aprovada.",
      EXPORT_EXPIRED: "A exportação expirou. Solicite um novo arquivo.",
      EXPORT_NOT_READY: "A exportação ainda não está pronta.",
      PIPELINE_STAGE_REQUIRED: "Configure uma etapa para este segmento.",
      RATE_LIMITED: "Aguarde antes de repetir a solicitação.",
      PAYLOAD_TOO_LARGE: "O arquivo ou solicitação excede o limite permitido.",
      UNSUPPORTED_FILE: "Este formato de arquivo não é aceito.",
      TIMEOUT:
        "O prazo da operação foi excedido. Consulte o estado antes de repetir.",
      DRIVE_NOT_CONFIGURED:
        "A pasta do Drive está configurada, mas falta a conta de serviço do Google no servidor.",
      DRIVE_FOLDER_UNAVAILABLE:
        "A pasta do Drive não foi encontrada ou não está compartilhada com a conta de serviço.",
      DRIVE_UNAVAILABLE: "O Google Drive não respondeu. Tente de novo.",
    };
    const fail = (code: string, status?: number, retryable = false, detail?: string | null) => {
      if (code === "RATE_LIMITED") headers.set("Retry-After", "60");
      const base = messages[code] ?? "Não foi possível concluir a operação.";
      const said = detail ? describeErrorDetail(detail) : null;
      return respond({
        error: {
          code,
          message: said ? `${base.replace(/\.$/, "")}: ${said}.` : base,
          request_id: requestId,
          retryable,
        },
      }, status ?? errorStatuses[code] ?? 500);
    };
    try {
      if (origin && !config.allowedOrigins.includes(origin)) {
        return fail("MODULE_FORBIDDEN");
      }
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers });
      }
      if (!["GET", "POST", "PATCH"].includes(request.method)) {
        return fail("INVALID_REQUEST", 405);
      }
      if (request.method === "POST" && /\/billing\/send$/.test(new URL(request.url).pathname)) {
        // Rotina diária (pg_cron → pg_net): só com o segredo do agendamento; usa a chave de serviço.
        const given = request.headers.get("x-finance-cron-secret") ?? "";
        if (!config.cronSecret || !config.serviceRoleKey || !config.supabaseUrl || !safeEqual(given, config.cronSecret)) {
          return fail("AUTH_REQUIRED");
        }
        const service = { apikey: config.serviceRoleKey, Authorization: `Bearer ${config.serviceRoleKey}`, "Content-Type": "application/json" };
        const cron = async (action: string, payload: Json): Promise<Json> => {
          const r = await fetcher(`${config.supabaseUrl}/rest/v1/rpc/finance_billing_cron_v1`, {
            method: "POST",
            headers: service,
            signal: AbortSignal.timeout(30000),
            body: JSON.stringify({ p_action: action, p_payload: payload }),
          });
          const result = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(upstreamError(result));
          return result.data as Json;
        };
        const sent = await billingDispatch(config, fetcher, (limit) => cron("claim", { limit }), (results) => cron("mark", { results }));
        const manychat = await manychatDispatch(config, fetcher, (limit) => cron("mc_claim", { limit }), (results) => cron("mc_mark", { results }));
        return respond({ data: { ...sent, manychat }, request_id: requestId });
      }
      const key = request.headers.get("idempotency-key");
      if (
        request.method !== "GET" && (!key || key.length < 8 || key.length > 200)
      ) return fail("INVALID_REQUEST");
      if (!config.supabaseUrl || !config.anonKey) {
        return fail("DEPENDENCY_UNAVAILABLE");
      }
      const authorization = request.headers.get("authorization");
      if (!authorization?.match(/^Bearer\s+\S+$/i)) {
        return fail("AUTH_REQUIRED");
      }
      const signal = AbortSignal.timeout(config.timeoutMs ?? 15000);
      const upstreamHeaders = {
        apikey: config.anonKey,
        Authorization: authorization,
        "Content-Type": "application/json",
      };
      const auth = await fetcher(`${config.supabaseUrl}/auth/v1/user`, {
        headers: upstreamHeaders,
        signal,
      });
      if (!auth.ok) {
        return fail(
          auth.status >= 500 ? "DEPENDENCY_UNAVAILABLE" : "AUTH_REQUIRED",
        );
      }
      const user = await auth.json();
      if (!user?.id || typeof user.id !== "string") {
        return fail("AUTH_REQUIRED");
      }
      const url = new URL(request.url);
      const path =
        url.pathname.replace(/^.*\/finance-api\/v1(?=\/|$)/, "").replace(
          /^\/v1(?=\/|$)/,
          "",
        ) || "/";
      const download = request.method === "GET"
        ? path.match(/^\/exports\/([^/]+)\/download$/)
        : null;
      if (download) {
        const rpcQuery = async (
          action: string,
          payload: Json,
        ): Promise<Json> => {
          const response = await fetcher(
            `${config.supabaseUrl}/rest/v1/rpc/finance_query_v1`,
            {
              method: "POST",
              headers: upstreamHeaders,
              signal: AbortSignal.timeout(15000),
              body: JSON.stringify({ p_action: action, p_payload: payload }),
            },
          );
          const result = await response.json();
          if (!response.ok || result.error) {
            throw new Error(
              Object.hasOwn(
                  errorStatuses,
                  String(result?.message ?? "").split(":")[0],
                )
                ? String(result.message).split(":")[0]
                : result?.code === "42501"
                ? "MODULE_FORBIDDEN"
                : "NOT_FOUND",
            );
          }
          return result.data;
        };
        const job = await rpcQuery("export.job", { job_id: download[1] });
        if (job.state === "expired") return fail("EXPORT_EXPIRED");
        if (job.state !== "completed") return fail("EXPORT_NOT_READY");
        headers.set(
          "Content-Type",
          job.format === "csv"
            ? "text/csv; charset=utf-8"
            : "application/json; charset=utf-8",
        );
        headers.set(
          "Content-Disposition",
          `attachment; filename="atmos-finance-${download[1]}.${job.format}"`,
        );
        headers.set("X-Content-Type-Options", "nosniff");
        return new Response(
          downloadStream(job, async (part) =>
            (await rpcQuery("export.part", {
              job_id: download[1],
              part_number: part,
            })).rows as Json[]),
          { headers },
        );
      }
      if (request.method === "POST" && path === "/billing/run") {
        // "Processar agora" na tela: gera as mensagens do dia e envia (ou simula sem provedor).
        const command = async (action: string, payload: Json, suffix: string): Promise<Json> => {
          const r = await fetcher(`${config.supabaseUrl}/rest/v1/rpc/finance_command_v1`, {
            method: "POST",
            headers: upstreamHeaders,
            signal: AbortSignal.timeout(30000),
            body: JSON.stringify({ p_action: action, p_payload: payload, p_idempotency_key: `${key}${suffix}`.slice(0, 200) }),
          });
          const result = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(upstreamError(result));
          if (result?.error) throw new Error(String(result.error.code));
          return result.data as Json;
        };
        await limitedBody(request, 4096, signal);
        const enqueued = await command("billing.run", {}, "");
        let round = 0;
        const sent = await billingDispatch(
          config,
          fetcher,
          (limit) => command("billing.claim", { limit }, `:claim:${round++}`),
          (results) => command("billing.mark", { results }, `:mark:${round}`),
        );
        return respond({ data: { ...enqueued, ...sent }, request_id: requestId });
      }
      if (request.method === "POST" && path === "/accounting/packages") {
        return await accountingPackage({
          config,
          fetcher,
          headers: upstreamHeaders,
          key: key!,
          request,
          fail,
          respond: (data) => respond({ ...data, request_id: requestId }),
        });
      }
      let body: Json = {};
      if (request.method !== "GET") {
        const fileUpload = path === "/bank-imports/file-preview";
        if (fileUpload) {
          const check = await fetcher(
            `${config.supabaseUrl}/rest/v1/rpc/finance_query_v1`,
            {
              method: "POST",
              headers: upstreamHeaders,
              signal,
              body: JSON.stringify({
                p_action: "upload.authorize",
                p_payload: {},
              }),
            },
          );
          if (!check.ok) {
            const result = await check.json();
            return fail(
              result?.code === "P0429" ? "RATE_LIMITED" : "MODULE_FORBIDDEN",
            );
          }
        }
        const bytes = await limitedBody(
          request,
          fileUpload ? 10 * 1024 * 1024 : 1048576,
          signal,
        );
        if (fileUpload) {
          const name = url.searchParams.get("filename");
          const bank = url.searchParams.get("bank_account_id");
          if (!name || !bank) return fail("INVALID_REQUEST");
          const parsed = await parseStatement(bytes, name);
          if (signal.aborted) throw signal.reason;
          const hash = Array.from(
            new Uint8Array(
              await crypto.subtle.digest(
                "SHA-256",
                new Uint8Array(bytes).buffer,
              ),
            ),
          ).map((v) => v.toString(16).padStart(2, "0")).join("");
          // Guarda o arquivo original do extrato para o pacote da contabilidade (falha não impede a importação).
          let storagePath: string | undefined;
          try {
            const candidate = `extratos/${hash}/${safeName(name)}`;
            const stored = await fetcher(
              `${config.supabaseUrl}/storage/v1/object/finance-accounting/${encodePath(candidate)}`,
              {
                method: "POST",
                signal,
                headers: { apikey: config.anonKey, Authorization: authorization, "Content-Type": "application/octet-stream", "x-upsert": "false" },
                body: new Uint8Array(bytes),
              },
            );
            const text = await stored.text().catch(() => "");
            // Mesmo arquivo já guardado: o Storage responde 409 ou 400 "Duplicate", conforme a versão.
            if (stored.ok || stored.status === 409 || /duplicate|already exists/i.test(text)) storagePath = candidate;
          } catch {
            storagePath = undefined;
          }
          body = {
            ...(storagePath ? { source_storage_path: storagePath } : {}),
            bank_account_id: bank,
            source_name: name,
            file_sha256: hash,
            rows: parsed.rows,
            parser_rejected: parsed.rejected,
            ...(parsed.ledger
              ? {
                ledger_balance: parsed.ledger.balance,
                ledger_date: parsed.ledger.date,
              }
              : {}),
          };
        } else {
          try {
            body = JSON.parse(new TextDecoder().decode(bytes));
          } catch {
            return fail("INVALID_REQUEST");
          }
          if (!body || Array.isArray(body) || typeof body !== "object") {
            return fail("INVALID_REQUEST");
          }
        }
      }
      const selected = path === "/bank-imports/file-preview"
        ? { query: false, action: "bank.preview", payload: body }
        : route(request.method, path, body, url.searchParams);
      const rpc = selected.action === "bank.run"
        ? "finance_bank_run_v1"
        : selected.action === "export.run"
        ? "finance_export_run_v1"
        : selected.query
        ? "finance_query_v1"
        : "finance_command_v1";
      const upstream = await fetcher(
        `${config.supabaseUrl}/rest/v1/rpc/${rpc}`,
        {
          method: "POST",
          headers: upstreamHeaders,
          signal,
          body: JSON.stringify(
            selected.action === "bank.run"
              ? { p_batch_id: selected.payload.batch_id }
              : selected.action === "export.run"
              ? { p_job_id: selected.payload.job_id }
              : {
                p_action: selected.action,
                p_payload: selected.payload,
                ...(selected.query ? {} : { p_idempotency_key: key }),
              },
          ),
        },
      );
      const result = await upstream.json();
      if (!upstream.ok) {
        const known = String(result?.message ?? "").split(":")[0];
        const code = Object.hasOwn(errorStatuses, known)
          ? known
          : result?.code === "P0429"
          ? "RATE_LIMITED"
          : result?.code === "42501"
          ? "MODULE_FORBIDDEN"
          : ["22023", "22P02"].includes(result?.code)
          ? "INVALID_REQUEST"
          : result?.code === "P0002"
          ? "NOT_FOUND"
          : "DEPENDENCY_UNAVAILABLE";
        if (code === "RATE_LIMITED") headers.set("Retry-After", "60");
        return fail(code);
      }
      if (result?.error) {
        return fail(
          result.error.code,
          undefined,
          result.error.retryable === true,
          result.error.code === "INVALID_REQUEST" && typeof result.error.detail === "string" ? result.error.detail : null,
        );
      }
      if (selected.action === "accounting.packages" && result?.data) {
        result.data.drive_credentials = parseServiceAccount(config.googleServiceAccount) !== null;
      }
      if (selected.action === "bank.queue" && result?.data?.run_required) {
        const task = fetcher(
          `${config.supabaseUrl}/rest/v1/rpc/finance_bank_run_v1`,
          {
            method: "POST",
            headers: upstreamHeaders,
            signal: AbortSignal.timeout(60000),
            body: JSON.stringify({ p_batch_id: result.data.batch_id }),
          },
        ).then((r) => r.arrayBuffer()).catch(() => undefined);
        config.background?.(task);
      }
      if (selected.action === "export.create" && result?.data?.id) {
        const task = fetcher(
          `${config.supabaseUrl}/rest/v1/rpc/finance_export_run_v1`,
          {
            method: "POST",
            headers: upstreamHeaders,
            signal: AbortSignal.timeout(60000),
            body: JSON.stringify({ p_job_id: result.data.id }),
          },
        ).then((r) => r.arrayBuffer()).catch(() => undefined);
        config.background?.(task);
      }
      return respond({ ...result, request_id: requestId });
    } catch (error) {
      const code = error instanceof DOMException &&
          ["TimeoutError", "AbortError"].includes(error.name)
        ? "TIMEOUT"
        : error instanceof Error &&
            (Object.hasOwn(errorStatuses, error.message) ||
              /^(INVALID_|STATEMENT_|UNSUPPORTED_)/.test(error.message))
        ? Object.hasOwn(errorStatuses, error.message)
          ? error.message
          : "INVALID_REQUEST"
        : "INTERNAL_ERROR";
      // Log only classification and timing; never the URL, request body, JWT or upstream error text.
      console.error(
        JSON.stringify({
          request_id: requestId,
          code,
          duration_ms: Math.round(performance.now() - started),
        }),
      );
      return fail(code, undefined, code === "TIMEOUT");
    }
  };
}

// Decisão #32: o detalhe das nossas mensagens de validação ("supplier name required") vira português
// para a tela dizer qual campo revisar. Palavra sem tradução fica como veio.
const ERROR_WORDS: [RegExp, string][] = [
  [/\bunknown field or invalid object\b/g, "campo desconhecido ou formato inválido"],
  [/\bsupplier_id\b|\bsupplier\b|\bsuppliers\b/g, "fornecedor"],
  [/\bbank account\b|\bbank_account_id\b/g, "conta bancária"],
  [/\bchart account\b|\baccount_id\b|\baccount\b/g, "conta do plano"],
  [/\bpayment method\b|\bpayment_method_id\b/g, "forma de pagamento"],
  [/\breason\b/g, "motivo"], [/\bamount\b/g, "valor"], [/\bdue_date\b|\bdue date\b/g, "vencimento"],
  [/\bcompetence_date\b|\bcompetence\b/g, "competência"], [/\bproject_id\b|\bproject\b/g, "projeto"],
  [/\bseller commission\b/g, "comissão do vendedor"], [/\bseller\b/g, "vendedor"], [/\bname\b/g, "nome"],
  [/\bdescription\b/g, "descrição"], [/\bitems\b/g, "itens"], [/\bitem cost\b/g, "custo do item"],
  [/\bstatus\b/g, "situação"], [/\bsituation\b/g, "situação"], [/\bkind\b/g, "tipo"], [/\btype\b/g, "tipo"],
  [/\bnotes\b/g, "observação"], [/\bstart_date\b/g, "data de início"], [/\bregime\b/g, "regime"],
  [/\bgroup_composition\b/g, "composição do grupo"], [/\bconditions\b/g, "condições de pagamento"],
  [/\bpartner\b/g, "sócia"], [/\btitle\b/g, "conta"], [/\bsettlement\b/g, "baixa"],
  [/\bfirst day of month\b/g, "use o primeiro dia do mês"], [/\btext too long\b/g, "texto longo demais"],
  [/\bonly on payables\b/g, "só em conta a pagar"], [/\bduplicate code\b/g, "código repetido"],
  [/\brequired\b/g, "obrigatório"], [/\bmismatch\b/g, "não confere"], [/\band\b/g, "e"], [/\bor\b/g, "ou"],
];
export function describeErrorDetail(detail: string): string {
  let out = detail.trim().slice(0, 160);
  for (const [re, pt] of ERROR_WORDS) out = out.replace(re, pt);
  return out;
}
