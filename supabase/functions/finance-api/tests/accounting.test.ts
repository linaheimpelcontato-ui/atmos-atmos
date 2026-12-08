// deno-lint-ignore-file require-await -- Async dependency doubles intentionally return settled promises.
import JSZip from "jszip";
import ExcelJS from "exceljs";
import { createHandler } from "../handler.ts";

const assert = (ok: unknown, message = "Assertion failed") => {
  if (!ok) throw new Error(message);
};
const options = {
  supabaseUrl: "https://fixture.supabase.co",
  anonKey: "test-public-key",
  allowedOrigins: [],
};
const user = Response.json({ id: "11111111-1111-4111-8111-111111111111" });
const post = (path: string, body: unknown, extra: Record<string, string> = {}) =>
  new Request(`https://fixture.supabase.co/functions/v1/finance-api/v1${path}`, {
    method: "POST",
    headers: { Authorization: "Bearer test-session", "Content-Type": "application/json", "idempotency-key": "fixture-package-01", ...extra },
    body: JSON.stringify(body),
  });

const packageData = (drive: string | null) => ({
  month: "2026-11-01",
  year: "2026",
  month_label: "11 - Novembro",
  next_version: 2,
  drive_folder_id: drive,
  sheets: [
    { name: "Resumo", columns: ["Item", "Valor"], rows: [["Mês", "11 - Novembro / 2026"], ["Receita", 450]] },
    { name: "Lançamentos", columns: ["Descrição", "Valor"], rows: [["=HYPERLINK(1)", 10.5]] },
  ],
  files: [
    { bucket: "finance-documents", path: "2026/11/doc/nota.pdf", name: "Notas e comprovantes/2026-11-05 NFS-e 10 Hotel R$ 100,00.pdf" },
    { bucket: "finance-accounting", path: "extratos/abc/set.ofx", name: "Extratos/Nubank - 2026-12-01 - set.ofx" },
    { bucket: "finance-documents", path: "2026/11/gone/x.pdf", name: "Notas e comprovantes/sumiu.pdf" },
  ],
});

Deno.test("pacote sem Drive: monta planilha e .zip, guarda no arquivo privado e registra a versão", async () => {
  let register: Record<string, unknown> = {};
  let uploaded: { url: string; bytes: Uint8Array } | null = null;
  const handler = createHandler({
    ...options,
    fetch: async (input, init) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) return user.clone();
      if (url.includes("/storage/v1/object/authenticated/")) {
        if (url.includes("gone")) return new Response("not found", { status: 404 });
        return new Response(url.endsWith(".pdf") ? "%PDF-fixture" : "OFXHEADER:100");
      }
      if (url.includes("/storage/v1/object/finance-accounting/pacotes/")) {
        uploaded = { url, bytes: init?.body as Uint8Array };
        return Response.json({ Key: "ok" });
      }
      const body = JSON.parse(String(init?.body));
      if (body.p_action === "accounting.package_data") {
        assert(body.p_payload.month === "2026-11-01");
        return Response.json({ data: packageData(null) });
      }
      assert(body.p_action === "accounting.package.register" && body.p_idempotency_key === "fixture-package-01", body.p_action);
      register = body.p_payload;
      return Response.json({ data: { id: "pkg", ...body.p_payload }, replayed: false });
    },
  });
  const response = await handler(post("/accounting/packages", { month: "2026-11-01" }));
  assert(response.status === 200, String(response.status));
  assert(register.destination === "zip" && register.version === 2 && register.file_count === 3, JSON.stringify(register));
  assert(/^pacotes\/2026-11\/v2-[0-9a-f]{8}\.zip$/.test(String(register.storage_path)), String(register.storage_path));
  assert(/^[0-9a-f]{64}$/.test(String(register.sha256)));
  const manifest = register.manifest as { missing: string[]; files: string[] };
  assert(JSON.stringify(manifest.missing) === JSON.stringify(["Notas e comprovantes/sumiu.pdf"]), JSON.stringify(manifest));
  const zip = await JSZip.loadAsync(uploaded!.bytes);
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir).sort();
  assert(
    JSON.stringify(names) === JSON.stringify([
      "ATMOS Contabilidade 2026-11 v2/ATMOS Contabilidade 2026-11 v2.xlsx",
      "ATMOS Contabilidade 2026-11 v2/Extratos/Nubank - 2026-12-01 - set.ofx",
      "ATMOS Contabilidade 2026-11 v2/Notas e comprovantes/2026-11-05 NFS-e 10 Hotel R$ 100,00.pdf",
    ]),
    JSON.stringify(names),
  );
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await zip.file("ATMOS Contabilidade 2026-11 v2/ATMOS Contabilidade 2026-11 v2.xlsx")!.async("uint8array")).buffer as ArrayBuffer);
  assert(wb.worksheets.map((w) => w.name).join(",") === "Resumo,Lançamentos");
  const cell = wb.getWorksheet("Lançamentos")!.getRow(2);
  assert(cell.getCell(1).value === "'=HYPERLINK(1)" && cell.getCell(2).value === 10.5, String(cell.getCell(1).value));
});

Deno.test("pacote com pasta do Drive e sem conta de serviço é recusado antes de montar", async () => {
  const actions: string[] = [];
  const handler = createHandler({
    ...options,
    fetch: async (input, init) => {
      if (String(input).endsWith("/auth/v1/user")) return user.clone();
      const body = JSON.parse(String(init?.body));
      actions.push(body.p_action);
      return Response.json({ data: packageData("FolderFixture123") });
    },
  });
  const response = await handler(post("/accounting/packages", { month: "2026-11-01" }));
  assert(response.status === 422 && (await response.json()).error.code === "DRIVE_NOT_CONFIGURED");
  assert(actions.join(",") === "accounting.package_data");
  const bad = await handler(post("/accounting/packages", { month: "2026-11-15" }));
  assert(bad.status === 400);
});

Deno.test("pacote com Drive: cria AAAA / MM - Mês / Envio N e envia planilha e arquivos", async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der))}\n-----END PRIVATE KEY-----\n`;
  const folders: string[] = [];
  const uploads: string[] = [];
  let register: Record<string, unknown> = {};
  let assertionOk = false;
  const handler = createHandler({
    ...options,
    googleServiceAccount: JSON.stringify({ client_email: "atmos@fixture.iam.gserviceaccount.com", private_key: pem }),
    fetch: async (input, init) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) return user.clone();
      if (url === "https://oauth2.googleapis.com/token") {
        const assertion = new URLSearchParams(String(init?.body)).get("assertion")!;
        const [h, c, s] = assertion.split(".");
        const dec = (x: string) => Uint8Array.from(atob(x.replaceAll("-", "+").replaceAll("_", "/")), (ch) => ch.charCodeAt(0));
        assertionOk = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", pair.publicKey, dec(s), new TextEncoder().encode(`${h}.${c}`));
        return Response.json({ access_token: "drive-token" });
      }
      if (url.startsWith("https://www.googleapis.com/drive/v3/files/FolderFixture123")) return Response.json({ id: "FolderFixture123" });
      if (url.startsWith("https://www.googleapis.com/drive/v3/files?q=")) return Response.json({ files: [] });
      if (url.startsWith("https://www.googleapis.com/drive/v3/files?")) {
        const meta = JSON.parse(String(init?.body));
        folders.push(`${meta.parents[0]}>${meta.name}`);
        return Response.json({ id: `F${folders.length}` });
      }
      if (url.startsWith("https://www.googleapis.com/upload/drive/v3/files")) {
        assert((init?.headers as Record<string, string>).Authorization === "Bearer drive-token");
        const text = new TextDecoder().decode(init?.body as Uint8Array);
        const meta = JSON.parse(text.split("\r\n\r\n")[1].split("\r\n")[0]);
        uploads.push(`${meta.parents[0]}>${meta.name}`);
        return Response.json({ id: `U${uploads.length}` });
      }
      if (url.includes("/storage/v1/object/authenticated/")) {
        return url.includes("gone") ? new Response("x", { status: 404 }) : new Response("bytes");
      }
      const body = JSON.parse(String(init?.body));
      if (body.p_action === "accounting.package_data") return Response.json({ data: packageData("FolderFixture123") });
      register = body.p_payload;
      return Response.json({ data: body.p_payload, replayed: false });
    },
  });
  const response = await handler(post("/accounting/packages", { month: "2026-11-01" }));
  assert(response.status === 200, String(response.status));
  assert(assertionOk, "JWT signature");
  assert(folders[0] === "FolderFixture123>2026" && folders[1] === "F1>11 - Novembro", folders.join(" | "));
  assert(/^F2>Envio 2 - \d{2}-\d{2}-\d{4} \d{2}h\d{2}$/.test(folders[2]), folders[2]);
  assert(folders.slice(3).join(",") === "F3>Notas e comprovantes,F3>Extratos", folders.join(" | "));
  assert(
    uploads.join(",") ===
      "F3>ATMOS Contabilidade 2026-11 v2.xlsx,F4>2026-11-05 NFS-e 10 Hotel R$ 100,00.pdf,F5>Nubank - 2026-12-01 - set.ofx",
    uploads.join(" | "),
  );
  assert(register.destination === "drive" && register.drive_folder_id === "F3" && register.file_count === 3, JSON.stringify(register));
});

Deno.test("extrato enviado é guardado no arquivo privado e o caminho vai para bank.preview", async () => {
  let payload: Record<string, unknown> = {};
  let stored = "";
  const handler = createHandler({
    ...options,
    fetch: async (input, init) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) return user.clone();
      if (url.includes("/storage/v1/object/finance-accounting/extratos/")) {
        stored = url;
        return new Response(JSON.stringify({ statusCode: "409", error: "Duplicate" }), { status: 400 });
      }
      const body = JSON.parse(String(init?.body));
      if (body.p_action === "upload.authorize") return Response.json({ ok: true });
      payload = body.p_payload;
      return Response.json({ data: { batch_id: "b" }, replayed: false });
    },
  });
  const csv = "Data,Valor,Descrição\n05/09/2026,-300.00,Pix enviado\n";
  const response = await handler(
    new Request("https://fixture.invalid/v1/bank-imports/file-preview?filename=set%2Fnov.csv&bank_account_id=fixture", {
      method: "POST",
      headers: { authorization: "Bearer fixture", "idempotency-key": "fixture-csv-store" },
      body: new TextEncoder().encode(csv),
    }),
  );
  assert(response.status === 200, String(response.status));
  assert(/\/finance-accounting\/extratos\/[0-9a-f]{64}\/set-nov\.csv$/.test(stored), stored);
  assert(/^extratos\/[0-9a-f]{64}\/set-nov\.csv$/.test(String(payload.source_storage_path)), String(payload.source_storage_path));
});

Deno.test("rotas de histórico e pasta da contabilidade", async () => {
  const seen: string[] = [];
  const handler = createHandler({
    ...options,
    fetch: async (input, init) => {
      if (String(input).endsWith("/auth/v1/user")) return user.clone();
      const body = JSON.parse(String(init?.body));
      seen.push(body.p_action);
      return Response.json({ data: { rows: [] }, replayed: false });
    },
  });
  const list = await handler(new Request("https://fixture.invalid/v1/accounting/packages?month=2026-11-01", { headers: { authorization: "Bearer x" } }));
  const json = await list.json();
  assert(list.status === 200 && json.data.drive_credentials === false, JSON.stringify(json));
  const patch = await handler(
    new Request("https://fixture.invalid/v1/accounting-settings", {
      method: "PATCH",
      headers: { authorization: "Bearer x", "idempotency-key": "fixture-acc-settings" },
      body: JSON.stringify({ expected_version: 1, drive_folder_id: null }),
    }),
  );
  assert(patch.status === 200);
  assert(seen.join(",") === "accounting.packages,accounting.settings.save", seen.join(","));
});
