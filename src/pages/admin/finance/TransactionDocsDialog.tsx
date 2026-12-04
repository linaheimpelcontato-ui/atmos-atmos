// Documentos de um lançamento (decisão #15 itens 2–4 e 8): lista, anexar, abrir, editar, excluir
// e conferir o status documental (Conferido, Conferido com ressalva com observação, Encerrado sem NF…).
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertTriangle, ExternalLink, FileText, Pencil, Plus, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { financeApiCommand, financeApiGet, FinanceApiException } from "@/lib/financeApi";
import DocumentDialog from "./DocumentDialog";
import { dateBr, money, type PayableRow } from "./payables";
import {
  docErrorText, docStatusStyle, kindLabel, openFinanceFile, removeFinanceFile, sizeLabel,
  type DocumentStatus, type FinanceDocument,
} from "./documents";

type Option = { id: string; name: string };
type Props = {
  row: PayableRow | null;
  statuses: DocumentStatus[];
  projects: Option[];
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
};
const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground";

export default function TransactionDocsDialog({ row, statuses, projects, onOpenChange, onChanged }: Props) {
  const { toast } = useToast();
  const [docs, setDocs] = useState<FinanceDocument[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<FinanceDocument | null>(null);
  const [adding, setAdding] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const rowId = row?.id;

  const load = useCallback(async () => {
    if (!rowId) return;
    setLoading(true);
    try { setDocs((await financeApiGet<{ rows: FinanceDocument[] }>(`/documents?transaction_id=${rowId}`)).rows ?? []); }
    catch (e) { toast({ title: "Erro ao carregar os documentos", description: (e as Error).message, variant: "destructive" }); }
    finally { setLoading(false); }
  }, [rowId, toast]);

  useEffect(() => { if (rowId) { load(); setConfirmDelete(null); } }, [rowId, load]);
  useEffect(() => { setStatus(""); setNote(row?.document_note ?? ""); }, [rowId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!row) return null;
  const incoming = row.type === "receivable" || row.type === "commission_in";
  const chosen = statuses.find(s => s.key === status);
  const fail = (title: string, e: unknown) => {
    const code = e instanceof FinanceApiException ? e.code : undefined;
    toast({ title, description: docErrorText(code, (e as Error).message), variant: "destructive" });
    if (code === "VERSION_CONFLICT") { load(); onChanged(); }
  };
  const changed = () => { load(); onChanged(); };

  const open = async (d: FinanceDocument) => {
    try { await openFinanceFile(d.storage_path); } catch (e) { fail("Não foi possível abrir o arquivo", e); }
  };
  const remove = async (d: FinanceDocument) => {
    setBusy(true);
    try {
      await financeApiCommand(`/documents/${d.id}/delete`, { expected_version: d.version });
      await removeFinanceFile(d.storage_path);
      toast({ title: "Documento excluído", description: d.links.length > 1 ? `Saiu também dos outros ${d.links.length - 1} lançamento(s).` : undefined });
      setConfirmDelete(null); changed();
    } catch (e) { fail("Não foi possível excluir", e); }
    finally { setBusy(false); }
  };
  const saveStatus = async () => {
    if (!status) return;
    if (status === "conferido_ressalva" && !note.trim()) { toast({ title: "Explique a ressalva", description: "\"Conferido com ressalva\" pede uma observação.", variant: "destructive" }); return; }
    setBusy(true);
    try {
      await financeApiCommand(`/transactions/${row.id}/document-status`, { expected_version: row.version, status, note: note.trim() || null });
      toast({ title: "Status documental gravado", description: chosen?.concludes ? "As pendências de documento deste lançamento foram concluídas." : undefined });
      setStatus(""); changed();
    } catch (e) { fail("Não foi possível gravar o status", e); }
    finally { setBusy(false); }
  };

  return (
    <>
      <Dialog open={!!row && !adding && !editing} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-2xl rounded-[2rem] max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-black uppercase tracking-tight">Documentos do lançamento</DialogTitle>
            <DialogDescription>{row.description} · {row.counterparty ?? "—"} · {money(row.amount)} · vence {dateBr(row.due_date)}</DialogDescription>
          </DialogHeader>

          {row.third_party && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex gap-2" role="alert">
              <AlertTriangle className="h-4 w-4 shrink-0" /> Conta de terceiro: o titular da conta bancária do fornecedor não é o próprio fornecedor. Confira antes de pagar.
            </div>
          )}

          <div className="flex items-center gap-2 flex-wrap">
            <span className={LABEL}>Status documental</span>
            <Badge variant="outline" className={`rounded-lg px-2 py-0.5 text-[9px] font-black uppercase ${docStatusStyle(row.document_status, row.document_concludes)}`}>{row.document_status_label ?? "Sem documento exigido"}</Badge>
            {row.document_note && <span className="text-[11px] text-muted-foreground">“{row.document_note}”</span>}
            {row.open_pendencies > 0 && (
              <Link to={`/admin/financeiro/pendencias?transaction_id=${row.id}`} className="text-[11px] font-bold text-red-700 underline" onClick={() => onOpenChange(false)}>
                {row.open_pendencies} pendência(s) aberta(s)
              </Link>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className={LABEL}>Arquivos ({docs.length})</p>
              <Button size="sm" onClick={() => setAdding(true)}><Plus className="h-3.5 w-3.5 mr-1" /> Anexar documento</Button>
            </div>
            {loading ? <p className="text-xs text-muted-foreground">Carregando...</p>
              : docs.length === 0 ? <p className="text-xs text-muted-foreground">Nenhum documento anexado.</p>
              : docs.map(d => (
                <div key={d.id} className="rounded-2xl border border-admin-border/60 p-3 text-xs space-y-1" data-testid={`doc-${d.id}`}>
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-admin-primary shrink-0" />
                    <span className="font-black">{kindLabel(d.kind)}{d.number ? ` nº ${d.number}` : ""}</span>
                    <span className="text-muted-foreground">{d.direction === "emitido" ? "emitido pela ATMOS" : d.issuer_name ?? ""}</span>
                    <span className="ml-auto tabular-nums font-bold">{d.amount ? money(d.amount) : "valor não informado"}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <span>{d.file_name} {sizeLabel(d.size_bytes)}</span>
                    {d.issue_date && <span>· emissão {dateBr(d.issue_date)}</span>}
                    {d.links.length > 1 && <span>· cobre {d.links.length} lançamentos</span>}
                    {d.links.some(l => l.transaction_id === row.id && l.settlement_id) && <span>· da baixa</span>}
                  </div>
                  {d.amount_difference && <p className="text-[11px] font-bold text-amber-700">Valor da nota difere do pago em {money(d.amount_difference)}.</p>}
                  <div className="flex gap-1 justify-end">
                    <Button size="sm" variant="ghost" className="h-7 text-[10px]" onClick={() => open(d)}><ExternalLink className="h-3.5 w-3.5 mr-1" /> Abrir</Button>
                    <Button size="sm" variant="ghost" className="h-7 text-[10px]" onClick={() => setEditing(d)}><Pencil className="h-3.5 w-3.5 mr-1" /> Editar</Button>
                    {confirmDelete === d.id
                      ? <Button size="sm" variant="destructive" className="h-7 text-[10px]" disabled={busy} onClick={() => remove(d)}>Confirmar exclusão</Button>
                      : <Button size="sm" variant="ghost" className="h-7 text-[10px] text-destructive" aria-label={`Excluir ${d.file_name}`} onClick={() => setConfirmDelete(d.id)}><Trash2 className="h-3.5 w-3.5" /></Button>}
                  </div>
                </div>
              ))}
          </div>

          {row.finance_managed && (
            <div className="rounded-2xl bg-admin-muted/30 p-3 space-y-2">
              <p className={LABEL}>Conferir</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger aria-label="Novo status documental"><SelectValue placeholder="Escolher status" /></SelectTrigger>
                  <SelectContent>{statuses.filter(s => s.is_active && s.key !== "pendente").map(s => <SelectItem key={s.key} value={s.key}>{s.label}{s.concludes ? " (conclui)" : ""}</SelectItem>)}</SelectContent>
                </Select>
                <Button disabled={busy || !status} onClick={saveStatus}>Gravar status</Button>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ds-note" className={LABEL}>Observação{status === "conferido_ressalva" ? " *" : ""}</Label>
                <Textarea id="ds-note" rows={2} placeholder={status === "conferido_ressalva" ? "Ex.: nota de R$ 3.200 cobre 2 parcelas; pago a mais R$ 60,72" : "Opcional"} value={note} onChange={e => setNote(e.target.value)} />
              </div>
              <p className="text-[11px] text-muted-foreground">
                Conferido pede o documento anexado; se o valor da nota não bater com o pago, use “Conferido com ressalva”. Status que concluem fecham as pendências de documento do lançamento.
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <DocumentDialog open={adding} onOpenChange={setAdding} projects={projects}
        defaultDirection={incoming ? "emitido" : "recebido"} defaultKind="nfse"
        initialLinks={[{ transaction_id: row.id, description: row.description, amount: row.amount, due_date: row.due_date }]}
        onSaved={changed} />
      <DocumentDialog open={!!editing} onOpenChange={o => { if (!o) setEditing(null); }} document={editing} projects={projects} onSaved={changed} />
    </>
  );
}
