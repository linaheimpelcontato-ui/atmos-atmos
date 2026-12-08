// Status documental configurável (decisão #15 item 4): os 11 da planilha; "conclui" fecha as pendências
// de documento do lançamento. Os do sistema (Pendente, Recebido, Conferido, Conferido com ressalva, Emitida)
// só mudam nome e ordem.
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Pencil, Plus } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { financeApiCommand, financeApiGet, financeApiPatch, FinanceApiException } from "@/lib/financeApi";
import { docErrorText, type DocumentStatus } from "./documents";

const TH = "text-admin-primary/40 font-black uppercase tracking-widest text-[10px] p-3";
const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground";
const emptyForm = { label: "", concludes: false, sort_order: "200", is_active: true };

export default function DocumentStatusesTab() {
  const { toast } = useToast();
  const [rows, setRows] = useState<DocumentStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<DocumentStatus | "new" | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { setRows((await financeApiGet<{ rows: DocumentStatus[] }>("/document-statuses")).rows ?? []); }
    catch (e) { toast({ title: "Erro ao carregar os status", description: (e as Error).message, variant: "destructive" }); }
    finally { setLoading(false); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const system = editing !== "new" && !!editing?.is_system;
  const openEdit = (s: DocumentStatus) => { setForm({ label: s.label, concludes: s.concludes, sort_order: String(s.sort_order), is_active: s.is_active }); setEditing(s); };

  const save = async () => {
    if (!form.label.trim()) { toast({ title: "Dê um nome ao status", variant: "destructive" }); return; }
    const order = Number(form.sort_order);
    if (!Number.isInteger(order) || order < 0 || order > 10000) { toast({ title: "Ordem inválida", description: "Use um número de 0 a 10000.", variant: "destructive" }); return; }
    const body: Record<string, unknown> = { label: form.label.trim(), sort_order: order };
    if (!system) { body.concludes = form.concludes; body.is_active = form.is_active; }
    setBusy(true);
    try {
      if (editing === "new") await financeApiCommand("/document-statuses", body);
      else if (editing) await financeApiPatch(`/document-statuses/${editing.key}`, { expected_version: editing.version, ...body });
      toast({ title: editing === "new" ? "Status criado" : "Status atualizado" });
      setEditing(null); load();
    } catch (e) {
      const code = e instanceof FinanceApiException ? e.code : undefined;
      const msg = (e as Error).message;
      toast({ title: "Não foi possível salvar", description: /INVALID_REQUEST: key|key/.test(msg) && editing === "new" ? "Já existe um status com esse nome." : docErrorText(code, msg), variant: "destructive" });
      if (code === "VERSION_CONFLICT") load();
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center gap-4">
        <div>
          <h3 className="text-sm font-black uppercase tracking-[0.2em] text-admin-primary/60">Status documental</h3>
          <p className="text-xs text-muted-foreground">Usado ao conferir o documento de cada lançamento. Os que concluem fecham as pendências de documento.</p>
        </div>
        <Button size="sm" onClick={() => { setForm(emptyForm); setEditing("new"); }}><Plus className="h-4 w-4 mr-1" /> Novo status</Button>
      </div>
      <div className="bg-white rounded-[2rem] border border-admin-border/60 shadow-sm overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="bg-admin-muted/30">
              <TableHead className={TH}>Ordem</TableHead>
              <TableHead className={TH}>Status</TableHead>
              <TableHead className={`${TH} text-center`}>Conclui a pendência</TableHead>
              <TableHead className={`${TH} text-center`}>Em uso</TableHead>
              <TableHead className={`${TH} text-center`}>Situação</TableHead>
              <TableHead className="p-3" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? <TableRow><TableCell colSpan={6} className="text-center py-10 text-xs text-muted-foreground">Carregando...</TableCell></TableRow>
              : rows.map(s => (
                <TableRow key={s.key} className={s.is_active ? "" : "opacity-50"} data-testid={`status-${s.key}`}>
                  <TableCell className="p-3 tabular-nums text-xs">{s.sort_order}</TableCell>
                  <TableCell className="p-3"><span className="font-bold text-admin-primary">{s.label}</span>{s.is_system && <span className="ml-2 text-[10px] text-muted-foreground">do sistema</span>}</TableCell>
                  <TableCell className="p-3 text-center text-xs font-bold">{s.concludes ? "Sim" : "Não"}</TableCell>
                  <TableCell className="p-3 text-center text-xs tabular-nums">{s.in_use}</TableCell>
                  <TableCell className="p-3 text-center"><Badge variant="outline" className="text-[9px] font-black uppercase">{s.is_active ? "Ativo" : "Inativo"}</Badge></TableCell>
                  <TableCell className="p-3 text-right"><Button size="sm" variant="ghost" className="h-8 w-8 p-0" aria-label={`Editar ${s.label}`} onClick={() => openEdit(s)}><Pencil className="h-4 w-4" /></Button></TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!editing} onOpenChange={o => { if (!o) setEditing(null); }}>
        <DialogContent className="max-w-md rounded-[2rem]">
          <DialogHeader><DialogTitle className="font-black uppercase tracking-tight">{editing === "new" ? "Novo status documental" : "Editar status"}</DialogTitle>
            <DialogDescription>{system ? "Status do sistema: muda só o nome e a ordem; a regra continua a mesma." : "Inativo some da escolha ao conferir, mas fica nos lançamentos que já o usam."}</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label htmlFor="dst-label" className={LABEL}>Nome</Label><Input id="dst-label" value={form.label} onChange={e => setForm({ ...form, label: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="dst-order" className={LABEL}>Ordem</Label><Input id="dst-order" inputMode="numeric" value={form.sort_order} onChange={e => setForm({ ...form, sort_order: e.target.value })} /></div>
            <div className="flex items-center justify-between"><Label htmlFor="dst-concludes" className={LABEL}>Conclui a pendência de documento</Label>
              <Switch id="dst-concludes" disabled={system} checked={form.concludes} onCheckedChange={v => setForm({ ...form, concludes: v })} /></div>
            <div className="flex items-center justify-between"><Label htmlFor="dst-active" className={LABEL}>Ativo</Label>
              <Switch id="dst-active" disabled={system} checked={form.is_active} onCheckedChange={v => setForm({ ...form, is_active: v })} /></div>
          </div>
          <DialogFooter><Button variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button><Button disabled={busy} onClick={save}>Salvar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
