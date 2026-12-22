// Documentos (decisão #15 item 7, §5.6/§5.13): igual à aba "Arquivo-Documentos" da planilha —
// data, tipo, emitente, documento, valor, projeto, situação e link — com envio direto de arquivo.
import { useCallback, useEffect, useState } from "react";
import * as XLSX from "xlsx";
import { exportPdf, listTable } from "./finance/reports";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Download, ExternalLink, Pencil, Trash2, Upload, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { financeApiCommand, financeApiGet, FinanceApiException } from "@/lib/financeApi";
import SavedFilters from "@/components/admin/finance/SavedFilters";
import DocumentDialog from "./finance/DocumentDialog";
import { dateBr, isoDateSp, money } from "./finance/payables";
import { DOC_KINDS, documentFiltersEmpty as emptyFilters, documentsQuery, docErrorText, kindLabel, openFinanceFile, removeFinanceFile, sizeLabel, type FinanceDocument } from "./finance/documents";

type Option = { id: string; name: string };
const TH = "text-admin-primary/40 font-black uppercase tracking-widest text-[10px] p-3";
const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground";
const ANY = "__any";


/** Situação do documento como na planilha: pela conferência dos lançamentos ligados. */
function situation(d: FinanceDocument): string {
  if (!d.links.length) return "Sem lançamento";
  const labels = [...new Set(d.links.map(l => l.document_status_label ?? "—"))];
  return labels.join(" / ");
}

export default function AdminFinanceDocumentos() {
  const { toast } = useToast();
  const [filters, setFilters] = useState(emptyFilters);
  const [rows, setRows] = useState<FinanceDocument[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [projects, setProjects] = useState<Option[]>([]);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<FinanceDocument | null>(null);
  const [deleting, setDeleting] = useState<FinanceDocument | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    financeApiGet<{ rows: Option[] }>("/projects").then(r => setProjects(r.rows ?? [])).catch(() => setProjects([]));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await financeApiGet<{ rows: FinanceDocument[]; total: number }>(documentsQuery(filters));
      setRows(r.rows ?? []); setTotal(r.total ?? 0);
    } catch (e) {
      toast({ title: "Erro ao carregar os documentos", description: (e as Error).message, variant: "destructive" });
    } finally { setLoading(false); }
  }, [filters, toast]);
  useEffect(() => {
    const t = setTimeout(load, filters.search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, filters.search]);

  const setF = (patch: Partial<typeof emptyFilters>) => setFilters(f => ({ ...f, ...patch }));
  const fail = (title: string, e: unknown) => {
    const code = e instanceof FinanceApiException ? e.code : undefined;
    toast({ title, description: docErrorText(code, (e as Error).message), variant: "destructive" });
    if (code === "VERSION_CONFLICT") load();
  };
  const open = async (d: FinanceDocument) => { try { await openFinanceFile(d.storage_path); } catch (e) { fail("Não foi possível abrir o arquivo", e); } };
  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await financeApiCommand(`/documents/${deleting.id}/delete`, { expected_version: deleting.version });
      await removeFinanceFile(deleting.storage_path);
      toast({ title: "Documento excluído" }); setDeleting(null); load();
    } catch (e) { fail("Não foi possível excluir", e); }
    finally { setBusy(false); }
  };

  const exportRows = () => rows.map(d => ({
      Data: dateBr(d.issue_date ?? isoDateSp(d.created_at)), Tipo: d.direction === "emitido" ? "Emitida" : d.kind === "guia" ? "Guia" : d.kind === "extrato" ? "Extrato" : "Recebida",
      Documento: `${kindLabel(d.kind)}${d.number ? ` ${d.number}` : ""}`, Emitente: d.direction === "emitido" ? "ATMOS" : d.issuer_name ?? "",
      Valor: d.amount ? Number(d.amount) : "", Projeto: d.project_name ?? "", Situação: situation(d),
      Lançamentos: d.links.map(l => l.description).join("; "), Arquivo: d.file_name, Observações: d.notes ?? "",
    }));
  const pdf = async () => {
    await exportPdf("arquivo-documentos", [listTable("Documentos", `${rows.length} ${rows.length === 1 ? 'documento' : 'documentos'}, com os filtros da tela`, exportRows(), ["Data", "Tipo", "Documento", "Emitente", "Valor", "Projeto", "Situação", "Lançamentos"], ["Valor"])]);
  };
  const exportExcel = () => {
    const ws = XLSX.utils.json_to_sheet(exportRows());
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Arquivo-Documentos");
    XLSX.writeFile(wb, "arquivo-documentos.xlsx");
  };
  const filtered = JSON.stringify(filters) !== JSON.stringify(emptyFilters);

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-admin-primary tracking-tight">Documentos</h1>
          <p className="text-sm text-muted-foreground">Notas, recibos, comprovantes, guias e extratos. Arquivos privados: abrem por link temporário.</p>
        </div>
        <div className="flex gap-2">
          <SavedFilters screen="documentos" current={filters} onApply={v => setFilters({ ...emptyFilters, ...v })} />
          <Button variant="outline" onClick={exportExcel} disabled={!rows.length}><Download className="h-4 w-4 mr-1" /> Exportar Excel</Button>
          <Button variant="outline" onClick={() => void pdf().catch(e => toast({ title: "Não foi possível gerar o PDF", description: e instanceof Error ? e.message : undefined, variant: "destructive" }))} disabled={!rows.length}><Download className="h-4 w-4 mr-1" /> PDF</Button>
          <Button onClick={() => setAdding(true)}><Upload className="h-4 w-4 mr-1" /> Enviar documento</Button>
        </div>
      </div>

      <div className="bg-white rounded-[1.5rem] border border-admin-border/60 p-4 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <div className="space-y-1 col-span-2 md:col-span-1"><Label htmlFor="df-search" className={LABEL}>Busca</Label>
          <Input id="df-search" placeholder="Número, emitente, CNPJ, arquivo" value={filters.search} onChange={e => setF({ search: e.target.value })} /></div>
        <div className="space-y-1"><Label className={LABEL}>Tipo</Label>
          <Select value={filters.kind || ANY} onValueChange={v => setF({ kind: v === ANY ? "" : v })}>
            <SelectTrigger aria-label="Tipo"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={ANY}>Todos</SelectItem>{DOC_KINDS.map(k => <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>)}</SelectContent>
          </Select></div>
        <div className="space-y-1"><Label className={LABEL}>Recebido ou emitido</Label>
          <Select value={filters.direction || ANY} onValueChange={v => setF({ direction: v === ANY ? "" : v })}>
            <SelectTrigger aria-label="Recebido ou emitido"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={ANY}>Todos</SelectItem><SelectItem value="recebido">Recebidos</SelectItem><SelectItem value="emitido">Emitidos pela ATMOS</SelectItem></SelectContent>
          </Select></div>
        <div className="space-y-1"><Label className={LABEL}>Projeto</Label>
          <Select value={filters.project_id || ANY} onValueChange={v => setF({ project_id: v === ANY ? "" : v })}>
            <SelectTrigger aria-label="Projeto"><SelectValue /></SelectTrigger>
            <SelectContent className="max-h-72"><SelectItem value={ANY}>Todos</SelectItem>{projects.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
          </Select></div>
        <div className="space-y-1"><Label htmlFor="df-month" className={LABEL}>Mês da emissão</Label>
          <Input id="df-month" type="month" value={filters.month} onChange={e => setF({ month: e.target.value })} /></div>
        {filtered && <div className="flex items-end"><Button variant="ghost" size="sm" onClick={() => setFilters(emptyFilters)}><X className="h-3.5 w-3.5 mr-1" /> Limpar filtros</Button></div>}
      </div>

      <div className="bg-white rounded-[1.5rem] border border-admin-border/60 shadow-sm overflow-x-auto">
        <p className="text-[11px] font-bold text-muted-foreground px-4 pt-3">{total} documento(s)</p>
        <Table className="w-full text-sm">
          <TableHeader>
            <TableRow className="border-b border-admin-border/60 bg-admin-muted/30">
              <TableHead className={TH}>Data</TableHead>
              <TableHead className={TH}>Documento</TableHead>
              <TableHead className={TH}>Emitente</TableHead>
              <TableHead className={`${TH} text-right`}>Valor</TableHead>
              <TableHead className={TH}>Projeto</TableHead>
              <TableHead className={TH}>Lançamentos / situação</TableHead>
              <TableHead className="p-3" />
            </TableRow>
          </TableHeader>
          <TableBody className="divide-y divide-admin-border/40">
            {loading ? (
              <TableRow><TableCell colSpan={7} className="text-center py-16 opacity-40 font-black text-[10px] uppercase tracking-widest">Carregando...</TableCell></TableRow>
            ) : rows.length === 0 ? (
              <TableRow><TableCell colSpan={7} className="text-center py-16 opacity-40 font-black text-[10px] uppercase tracking-widest">Nenhum documento com esses filtros.</TableCell></TableRow>
            ) : rows.map(d => (
              <TableRow key={d.id} className="hover:bg-admin-muted/40 align-top" data-testid={`docrow-${d.id}`}>
                <TableCell className="p-3 tabular-nums whitespace-nowrap">{dateBr(d.issue_date ?? isoDateSp(d.created_at))}{!d.issue_date && <span className="block text-[10px] text-muted-foreground">envio</span>}</TableCell>
                <TableCell className="p-3">
                  <div className="flex flex-col">
                    <span className="font-bold text-admin-primary">{kindLabel(d.kind)}{d.number ? ` nº ${d.number}` : ""}</span>
                    <span className="text-[10px] text-muted-foreground">{d.direction === "emitido" ? "Emitida pela ATMOS" : "Recebida"} · {d.file_name} {sizeLabel(d.size_bytes)}</span>
                    {d.notes && <span className="text-[11px] text-muted-foreground italic">{d.notes}</span>}
                  </div>
                </TableCell>
                <TableCell className="p-3 text-[12px]">{d.direction === "emitido" ? "ATMOS" : d.issuer_name ?? "—"}</TableCell>
                <TableCell className="p-3 text-right tabular-nums">
                  {d.amount ? money(d.amount) : "—"}
                  {d.amount_difference && <span className="block text-[10px] font-bold text-amber-700">difere do pago em {money(d.amount_difference)}</span>}
                </TableCell>
                <TableCell className="p-3 text-[11px]">{d.project_name ?? "—"}</TableCell>
                <TableCell className="p-3 text-[11px] max-w-[18rem]">
                  {d.links.length ? d.links.map(l => <span key={l.transaction_id} className="block">{l.description} · {money(l.amount)}</span>) : <span className="text-muted-foreground">Sem lançamento</span>}
                  <Badge variant="outline" className="mt-1 rounded-lg px-2 py-0 text-[9px] font-black uppercase">{situation(d)}</Badge>
                </TableCell>
                <TableCell className="p-3">
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant="ghost" className="h-8 w-8 p-0" aria-label={`Abrir ${d.file_name}`} onClick={() => open(d)}><ExternalLink className="h-4 w-4" /></Button>
                    <Button size="sm" variant="ghost" className="h-8 w-8 p-0" aria-label={`Editar ${d.file_name}`} onClick={() => setEditing(d)}><Pencil className="h-4 w-4" /></Button>
                    <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-destructive" aria-label={`Excluir ${d.file_name}`} onClick={() => setDeleting(d)}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <DocumentDialog open={adding} onOpenChange={setAdding} projects={projects} onSaved={load} />
      <DocumentDialog open={!!editing} onOpenChange={o => { if (!o) setEditing(null); }} document={editing} projects={projects} onSaved={load} />

      <Dialog open={!!deleting} onOpenChange={o => { if (!o) setDeleting(null); }}>
        <DialogContent className="max-w-md rounded-[2rem]">
          <DialogHeader><DialogTitle className="font-black uppercase tracking-tight">Excluir documento</DialogTitle>
            <DialogDescription>
              {deleting?.file_name}. O arquivo é apagado{deleting && deleting.links.length > 0 ? ` e sai de ${deleting.links.length} lançamento(s), que voltam a ficar sem documento` : ""}.
            </DialogDescription></DialogHeader>
          <DialogFooter><Button variant="ghost" onClick={() => setDeleting(null)}>Voltar</Button><Button variant="destructive" disabled={busy} onClick={remove}>Excluir</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
