// Etapa 8.4 — Pacote da contabilidade: planilha do mês (exceljs), arquivos renomeados e destino (.zip no arquivo
// privado ou pasta do Google Drive por conta de serviço). Nada aqui grava no banco: o registro do envio é feito
// pelo comando accounting.package.register, depois que o destino recebeu tudo.

type Json = Record<string, unknown>;
export type Sheet = { name: string; columns: string[]; rows: unknown[][] };
export type PackageData = {
  month: string;
  year: string;
  month_label: string;
  next_version: number;
  drive_folder_id: string | null;
  sheets: Sheet[];
  files: { bucket: string; path: string; name: string }[];
};
export type Entry = { name: string; bytes: Uint8Array; mime: string };

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function buildWorkbook(sheets: Sheet[]): Promise<Uint8Array> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  wb.creator = "ATMOS · Financeiro";
  for (const sheet of sheets) {
    const ws = wb.addWorksheet(sheet.name.slice(0, 31));
    ws.addRow(sheet.columns).font = { bold: true };
    for (const row of sheet.rows) {
      ws.addRow(row.map((v) => {
        if (v === null || v === undefined) return null;
        if (typeof v === "number") return v;
        const text = String(v);
        // Texto começando com fórmula vira texto puro.
        return /^[=+@-]/.test(text) && !/^-?\d/.test(text) ? `'${text}` : text;
      }));
    }
    ws.columns.forEach((col, i) => {
      const values = [sheet.columns[i], ...sheet.rows.map((r) => r[i])];
      if (values.slice(1).some((v) => typeof v === "number")) col.numFmt = "#,##0.00";
      col.width = Math.min(60, Math.max(10, ...values.map((v) => String(v ?? "").length + 2)));
    });
    ws.views = [{ state: "frozen", ySplit: 1 }];
  }
  return new Uint8Array(await wb.xlsx.writeBuffer() as ArrayBuffer);
}

export async function buildZip(root: string, entries: Entry[]): Promise<Uint8Array> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  for (const e of entries) zip.file(`${root}/${e.name}`, e.bytes, { binary: true });
  return await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

export async function sha256(bytes: Uint8Array): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes).buffer)))
    .map((v) => v.toString(16).padStart(2, "0")).join("");
}

export function packageRoot(data: PackageData): string {
  return `ATMOS Contabilidade ${data.year}-${data.month.slice(5, 7)} v${data.next_version}`;
}

export function workbookName(data: PackageData): string {
  return `ATMOS Contabilidade ${data.year}-${data.month.slice(5, 7)} v${data.next_version}.xlsx`;
}

export function mimeOf(name: string): string {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  return ({
    pdf: "application/pdf",
    xml: "application/xml",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    heic: "image/heic",
    ofx: "application/x-ofx",
    csv: "text/csv",
    xlsx: XLSX_MIME,
  } as Record<string, string>)[ext] ?? "application/octet-stream";
}

export { XLSX_MIME };

// ---- Google Drive (conta de serviço) ----

type ServiceAccount = { client_email: string; private_key: string; token_uri?: string };

const b64url = (bytes: Uint8Array | string) => {
  const raw = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  let s = "";
  for (const b of raw) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};

export function parseServiceAccount(raw: string | undefined): ServiceAccount | null {
  if (!raw) return null;
  try {
    const sa = JSON.parse(raw);
    return typeof sa?.client_email === "string" && typeof sa?.private_key === "string" ? sa : null;
  } catch {
    return null;
  }
}

export async function googleAccessToken(sa: ServiceAccount, fetcher: typeof fetch, signal: AbortSignal): Promise<string> {
  const der = Uint8Array.from(
    atob(sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")),
    (c) => c.charCodeAt(0),
  );
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const aud = sa.token_uri ?? "https://oauth2.googleapis.com/token";
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${
    b64url(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/drive", aud, iat: now, exp: now + 3600 }))
  }`;
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)));
  const response = await fetcher(aud, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${b64url(sig)}` }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || typeof result.access_token !== "string") throw new Error("DRIVE_UNAVAILABLE");
  return result.access_token;
}

const DRIVE = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER = "application/vnd.google-apps.folder";

export class Drive {
  constructor(private token: string, private fetcher: typeof fetch, private signal: AbortSignal) {}

  private async call(url: string, init: RequestInit = {}): Promise<Json> {
    const response = await this.fetcher(url, {
      ...init,
      signal: this.signal,
      headers: { Authorization: `Bearer ${this.token}`, ...(init.headers ?? {}) },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(response.status === 404 || response.status === 403 ? "DRIVE_FOLDER_UNAVAILABLE" : "DRIVE_UNAVAILABLE");
    return result as Json;
  }

  // Pasta filha pelo nome; cria se não existir (exceto quando `create` é falso).
  async folder(parent: string, name: string, create = true): Promise<string> {
    const q = `'${parent}' in parents and name='${name.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}' and mimeType='${FOLDER}' and trashed=false`;
    const found = await this.call(
      `${DRIVE}?${new URLSearchParams({ q, fields: "files(id)", supportsAllDrives: "true", includeItemsFromAllDrives: "true" })}`,
    );
    const id = (found.files as { id: string }[] | undefined)?.[0]?.id;
    if (id || !create) return id ?? "";
    const made = await this.call(`${DRIVE}?supportsAllDrives=true&fields=id`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, mimeType: FOLDER, parents: [parent] }),
    });
    return String(made.id);
  }

  async check(folderId: string): Promise<void> {
    await this.call(`${DRIVE}/${encodeURIComponent(folderId)}?supportsAllDrives=true&fields=id`);
  }

  async upload(parent: string, name: string, mime: string, bytes: Uint8Array): Promise<string> {
    const boundary = `atmos${crypto.randomUUID().replaceAll("-", "")}`;
    const head = new TextEncoder().encode(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [parent] })}\r\n` +
        `--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`,
    );
    const tail = new TextEncoder().encode(`\r\n--${boundary}--`);
    const body = new Uint8Array(head.length + bytes.length + tail.length);
    body.set(head);
    body.set(bytes, head.length);
    body.set(tail, head.length + bytes.length);
    const made = await this.call(`${UPLOAD}?uploadType=multipart&supportsAllDrives=true&fields=id`, {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    });
    return String(made.id);
  }
}

// Envia ao Drive: <pasta configurada>/AAAA/MM - Mês/Envio N - data/ com a planilha e as subpastas dos arquivos.
export async function sendToDrive(
  drive: Drive,
  rootFolder: string,
  data: PackageData,
  entries: Entry[],
  sentAt: string,
): Promise<string> {
  await drive.check(rootFolder);
  const year = await drive.folder(rootFolder, data.year);
  const month = await drive.folder(year, data.month_label);
  const send = await drive.folder(month, `Envio ${data.next_version} - ${sentAt}`);
  const subfolders = new Map<string, string>();
  for (const e of entries) {
    const parts = e.name.split("/");
    let parent = send;
    for (let i = 0; i < parts.length - 1; i++) {
      const path = parts.slice(0, i + 1).join("/");
      if (!subfolders.has(path)) subfolders.set(path, await drive.folder(parent, parts[i]));
      parent = subfolders.get(path)!;
    }
    await drive.upload(parent, parts[parts.length - 1], e.mime, e.bytes);
  }
  return send;
}
