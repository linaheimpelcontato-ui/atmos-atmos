// Documentos e pendências (decisão #15, §5.6) — tipos, rótulos e o arquivo privado `finance-documents`.
import { supabase } from "@/integrations/supabase/client";

export const BUCKET = "finance-documents";
export const MAX_BYTES = 20 * 1024 * 1024;
export const ACCEPT = ".pdf,.xml,.jpg,.jpeg,.png,.webp,.heic,.heif,application/pdf,application/xml,text/xml,image/jpeg,image/png,image/webp,image/heic,image/heif";

export type DocKind = "nfse" | "nfe" | "nfce" | "recibo" | "comprovante" | "guia" | "extrato" | "outro";
export const DOC_KINDS: { value: DocKind; label: string }[] = [
  { value: "nfse", label: "NFS-e" }, { value: "nfe", label: "NF-e" }, { value: "nfce", label: "NFC-e" }, { value: "recibo", label: "Recibo" },
  { value: "comprovante", label: "Comprovante" }, { value: "guia", label: "Guia" }, { value: "extrato", label: "Extrato" }, { value: "outro", label: "Outro" },
];
/** Tipos que a ATMOS pode emitir (regra do servidor). */
export const ISSUED_KINDS: DocKind[] = ["nfse", "nfe", "recibo", "outro"];
export const kindLabel = (k: string) => DOC_KINDS.find(x => x.value === k)?.label ?? k;

export type DocLink = {
  transaction_id: string; settlement_id: string | null; description: string; type: string; amount: string; due_date: string;
  document_status: string | null; document_status_label: string | null;
};
export type FinanceDocument = {
  id: string; kind: DocKind; direction: "recebido" | "emitido"; number: string | null; issue_date: string | null;
  issuer_name: string | null; issuer_document: string | null; amount: string | null; tax_base: string | null; cbs: string | null; ibs: string | null;
  storage_path: string; file_name: string; mime_type: string | null; size_bytes: number | null; project_id: string | null; project_name: string | null;
  notes: string | null; created_at: string; version: number; amount_difference: string | null; links: DocLink[];
  // Etapa 8.3 (§5.7): regime do emitente (vazio = o do cadastro do fornecedor), código de classificação das emitidas e crédito calculado.
  supplier_regime?: SupplierRegime | null; effective_supplier_regime?: SupplierRegime | null; tax_classification_code?: string | null;
  cbs_ibs_credit?: CbsIbsCredit | null;
};
export type SupplierRegime = "simples" | "mei" | "regular";
export const SUPPLIER_REGIME_LABEL: Record<SupplierRegime, string> = { simples: "Simples Nacional", mei: "MEI", regular: "Regime regular" };
export type CbsIbsCredit = {
  status: "aproveitavel" | "nao_aproveitavel" | "a_verificar"; reason: string | null; amount: string | null;
  atmos_regime?: "simples_dentro" | "simples_fora"; supplier_regime?: SupplierRegime; percent?: string;
};
export const CREDIT_STATUS_LABEL: Record<CbsIbsCredit["status"], string> = { aproveitavel: "Aproveitável", nao_aproveitavel: "Não aproveitável", a_verificar: "A verificar" };
export type DocumentStatus = {
  key: string; label: string; concludes: boolean; sort_order: number; is_active: boolean; is_system: boolean; version: number; in_use: number;
};

export type PendencySituation = "pendente" | "previsto" | "resolvido" | "resolvido_ressalva" | "resolvido_sem_nf";
export type Pendency = {
  id: string; priority: "alta" | "media" | "programada" | "concluida"; competence_date: string | null; item: string; amount: string | null;
  kind: string; next_action: string | null; responsible: string | null; situation: PendencySituation; project_id: string | null;
  proposal_id: string | null; transaction_id: string | null; code: string | null; automatic: boolean; notes: string | null;
  created_at: string; resolved_at: string | null; version: number; project_name: string | null;
  transaction_description: string | null; transaction_type: string | null;
};

export const PRIORITIES = [
  { value: "alta", label: "Alta" }, { value: "media", label: "Média" }, { value: "programada", label: "Programada" }, { value: "concluida", label: "Concluída" },
] as const;
export const PENDENCY_KINDS = [
  { value: "fiscal", label: "Fiscal" }, { value: "documento_fiscal", label: "Documento fiscal" }, { value: "reembolso", label: "Reembolso" },
  { value: "conta_receber", label: "Conta a receber" }, { value: "conta_pagar", label: "Conta a pagar" }, { value: "tributo", label: "Tributo" },
  { value: "encargo", label: "Encargo" }, { value: "receita", label: "Receita" }, { value: "conciliacao", label: "Conciliação" }, { value: "cadastro", label: "Cadastro" },
] as const;
export const RESPONSIBLES = [{ value: "atmos", label: "ATMOS" }, { value: "contador", label: "Contador" }, { value: "fornecedor", label: "Fornecedor" }] as const;
export const SITUATIONS: { value: PendencySituation; label: string }[] = [
  { value: "pendente", label: "Pendente" }, { value: "previsto", label: "Previsto" }, { value: "resolvido", label: "Resolvido" },
  { value: "resolvido_ressalva", label: "Resolvido com ressalva" }, { value: "resolvido_sem_nf", label: "Resolvido sem NF" },
];
const labelOf = (list: readonly { value: string; label: string }[], v: string | null | undefined) => (v ? list.find(x => x.value === v)?.label ?? v : "—");
export const priorityLabel = (v: string | null) => labelOf(PRIORITIES, v);
export const pendencyKindLabel = (v: string | null) => labelOf(PENDENCY_KINDS, v);
export const responsibleLabel = (v: string | null) => labelOf(RESPONSIBLES, v);
export const situationLabel = (v: string | null) => labelOf(SITUATIONS, v);
export const isOpenPendency = (p: Pendency) => p.situation === "pendente" || p.situation === "previsto";
export const PRIORITY_STYLE: Record<string, string> = {
  alta: "bg-red-50 text-red-700 border-red-100",
  media: "bg-amber-50 text-amber-700 border-amber-200",
  programada: "bg-blue-50 text-blue-700 border-blue-100",
  concluida: "bg-green-50 text-green-700 border-green-100",
};

/** Estilo do status documental na lista de contas: pendente em vermelho, concluído em verde. */
export function docStatusStyle(status: string | null, concludes: boolean): string {
  if (!status) return "bg-muted text-muted-foreground border-transparent";
  if (status === "pendente") return "bg-red-50 text-red-700 border-red-100";
  if (status === "conferido_ressalva") return "bg-amber-50 text-amber-700 border-amber-200";
  if (concludes) return "bg-green-50 text-green-700 border-green-100";
  return "bg-blue-50 text-blue-700 border-blue-100";
}

/** Nome de arquivo seguro para o caminho no bucket (sem acento nem barra). */
export function safeFileName(name: string): string {
  const dot = name.lastIndexOf(".");
  const base = (dot > 0 ? name.slice(0, dot) : name).normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120) || "documento";
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) : "";
  return ext ? `${base}.${ext}` : base;
}

/** Recusa antes de enviar o que o bucket recusaria (tamanho e tipo). */
export function fileProblem(file: File): string | null {
  if (file.size > MAX_BYTES) return "O arquivo passa de 20 MB.";
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!["pdf", "xml", "jpg", "jpeg", "png", "webp", "heic", "heif"].includes(ext)) return "Use PDF, XML ou imagem (JPG, PNG, WEBP, HEIC).";
  return null;
}

const CONTENT_TYPES: Record<string, string> = {
  pdf: "application/pdf", xml: "application/xml", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif",
};

/** Envia o arquivo ao bucket privado e devolve o caminho: AAAA/MM/<uuid>/<nome>. */
export async function uploadFinanceFile(file: File): Promise<string> {
  const now = new Date();
  const name = safeFileName(file.name);
  const path = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}/${crypto.randomUUID()}/${name}`;
  const ext = name.split(".").pop() ?? "";
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || CONTENT_TYPES[ext], upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

/** Apaga um arquivo que não chegou a ser registrado (ou cujo documento foi excluído). Falha silenciosa. */
export async function removeFinanceFile(path: string): Promise<void> {
  try { await supabase.storage.from(BUCKET).remove([path]); } catch { /* fica no bucket; não atrapalha */ }
}

/** Abre o arquivo por link temporário (5 minutos). */
export async function openFinanceFile(path: string): Promise<void> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 300);
  if (error || !data?.signedUrl) throw new Error(error?.message ?? "Link indisponível");
  window.open(data.signedUrl, "_blank", "noopener,noreferrer");
}

export const sizeLabel = (n: number | null) =>
  n == null ? "" : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;

/** Mensagem em português para os erros de documentos e pendências. */
export function docErrorText(code: string | undefined, message: string): string {
  if (code === "VERSION_CONFLICT") return "Alguém alterou este registro enquanto você editava. A lista foi recarregada; tente de novo.";
  if (code === "ADJUSTMENT_REQUIRED") return "O valor da nota é diferente do pago: use \"Conferido com ressalva\" e explique na observação.";
  if (/attach the document/.test(message)) return "Anexe a nota ou o recibo antes de marcar como Conferido.";
  if (/note required for ressalva/.test(message)) return "\"Conferido com ressalva\" pede uma observação.";
  if (/notes required/.test(message)) return "Resolver com ressalva ou sem NF pede uma observação.";
  if (/CPF or CNPJ/.test(message)) return "CPF ou CNPJ do emitente inválido (11 ou 14 dígitos).";
  if (/issued document kind/.test(message)) return "A ATMOS só emite NFS-e, NF-e, recibo ou outro.";
  if (/automatic pendency/.test(message)) return "Pendência automática: só muda prioridade, próxima ação, responsável e observação; fecha sozinha ou por Resolver.";
  if (/reopen before editing/.test(message)) return "Reabra a pendência antes de editar.";
  if (/file not uploaded/.test(message)) return "O arquivo não chegou ao servidor. Tente enviar de novo.";
  return message;
}

/** Filtros das telas de Pendências e Documentos e as consultas correspondentes. */
export const pendencyFiltersEmpty = { kind: "", responsible: "", priority: "", project_id: "", competence: "", automatic: "", search: "" };
export function pendenciesQuery(tab: "abertas" | "concluidas", f: typeof pendencyFiltersEmpty, transactionId: string | null): string {
  const q = new URLSearchParams({ situation: tab });
  if (transactionId) q.set("transaction_id", transactionId);
  for (const k of ["kind", "responsible", "priority", "project_id", "automatic"] as const) if (f[k]) q.set(k, f[k]);
  if (/^\d{4}-\d{2}$/.test(f.competence)) {
    const [y, m] = f.competence.split("-").map(Number);
    q.set("competence_from", `${f.competence}-01`);
    q.set("competence_to", `${f.competence}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`);
  }
  if (f.search.trim()) q.set("search", f.search.trim());
  return `/pendencies?${q}`;
}

export const documentFiltersEmpty = { kind: "", direction: "", project_id: "", month: "", search: "" };
export function documentsQuery(f: typeof documentFiltersEmpty): string {
  const q = new URLSearchParams();
  for (const k of ["kind", "direction", "project_id"] as const) if (f[k]) q.set(k, f[k]);
  if (/^\d{4}-\d{2}$/.test(f.month)) {
    const [y, m] = f.month.split("-").map(Number);
    q.set("date_from", `${f.month}-01`);
    q.set("date_to", `${f.month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`);
  }
  if (f.search.trim()) q.set("search", f.search.trim());
  const s = q.toString();
  return s ? `/documents?${s}` : "/documents";
}
