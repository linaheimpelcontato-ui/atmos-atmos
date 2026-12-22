// Pendências (decisão #15 item 6, §5.6/§5.13): igual à aba "Pendências" da planilha de controle —
// prioridade, competência, item, valor, tipo, próxima ação, responsável, situação. Automáticas e manuais;
// aba Arquivo com as concluídas (como "Arquivo-Pendências").
import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import * as XLSX from "xlsx";
import { exportPdf, listTable } from "./finance/reports";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Archive, CheckCircle2, Download, ListChecks, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { financeApiCommand, financeApiGet, financeApiPatch, FinanceApiException } from "@/lib/financeApi";
import SavedFilters from "@/components/admin/finance/SavedFilters";
import { dateBr, isoDateSp, money, monthBr, parseMoney } from "./finance/payables";
import {
  PENDENCY_KINDS, PRIORITIES, PRIORITY_STYLE, RESPONSIBLES, docErrorText, isOpenPendency, pendencyKindLabel, priorityLabel, responsibleLabel,
  pendenciesQuery, pendencyFiltersEmpty as emptyFilters, situationLabel, type Pendency,
} from "./finance/documents";

type Option = { id: string; name: string };
type Counts = { abertas: number; alta: number; concluidas: number };
const TH = "text-admin-primary/40 font-black uppercase tracking-widest text-[10px] p-3";
const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground";
const ANY = "__any";
const emptyForm = { priority: "media", competence: "", item: "", amount: "", kind: "documento_fiscal", next_action: "", responsible: "", situation: "pendente", project_id: "", notes: "" };


export default function AdminFinancePendencias() {
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const transactionId = params.get("transaction_id");
  const [tab, setTab] = useState<"abertas" | "concluidas">("abertas");
  const [filters, setFilters] = useState(emptyFilters);
  const [rows, setRows] = useState<Pendency[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [loading, setLoading] = useState(true);
  const [projects, setProjects] = useState<Option[]>([]);
  const [editing, setEditing] = useState<Pendency | "new" | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [resolving, setResolving] = useState<Pendency | null>(null);
  const [resolution, setResolution] = useState({ situation: "resolvido", notes: "" });
  const [deleting, setDeleting] = useState<Pendency | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    financeApiGet<{ rows: Option[] }>("/projects").then(r => setProjects(r.rows ?? [])).catch(() => setProjects([]));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await financeApiGet<{ rows: Pendency[]; total: number; counts: Counts }>(pendenciesQuery(tab, filters, transactionId));
      setRows(r.rows ?? []); setTotal(r.total ?? 0); setCounts(r.counts ?? null);
    } catch (e) {
      toast({ title: "Erro ao carregar as pendências", description: (e as Error).message, variant: "destructive" });
    } finally { setLoading(false); }
  }, [tab, filters, transactionId, toast]);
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

  const openNew = () => { setForm(emptyForm); setEditing("new"); };
  const openEdit = (p: Pendency) => {
    setForm({ priority: p.priority, competence: p.competence_date?.slice(0, 7) ?? "", item: p.item, amount: p.amount ? Number(p.amount).toFixed(2).replace(".", ",") : "",
      kind: p.kind, next_action: p.next_action ?? "", responsible: p.responsible ?? "", situation: p.situation, project_id: p.project_id ?? "", notes: p.notes ?? "" });
    setEditing(p);
  };
  const auto = editing !== "new" && !!editing?.automatic;

  const save = async () => {
    if (!auto && !form.item.trim()) { toast({ title: "Descreva o item", variant: "destructive" }); return; }
    const amount = form.amount.trim() ? parseMoney(form.amount) : null;
    if (form.amount.trim() && amount === null) { toast({ title: "Valor inválido", description: "Use um valor como 1.234,56.", variant: "destructive" }); return; }
    const body: Record<string, unknown> = { priority: form.priority, next_action: form.next_action.trim() || null, responsible: form.responsible || null, notes: form.notes.trim() || null };
    if (!auto) Object.assign(body, {
      item: form.item.trim(), kind: form.kind, amount, situation: form.situation,
      competence_date: form.competence ? `${form.competence}-01` : null, project_id: form.project_id || null,
    });
    setBusy(true);
    try {
      if (editing === "new") {
        if (transactionId) body.transaction_id = transactionId;
        await financeApiCommand("/pendencies", body);
        toast({ title: "Pendência criada" });
      } else if (editing) {
        await financeApiPatch(`/pendencies/${editing.id}`, { expected_version: editing.version, ...body });
        toast({ title: "Pendência atualizada" });
      }
      setEditing(null); load();
    } catch (e) { fail("Não foi possível salvar", e); }
    finally { setBusy(false); }
  };

  const resolve = async (p: Pendency, situation: string, notes: string) => {
    if ((situation === "resolvido_ressalva" || situation === "resolvido_sem_nf") && !notes.trim()) {
      toast({ title: "Explique na observação", description: "Resolver com ressalva ou sem NF pede uma observação.", variant: "destructive" }); return;
    }
    setBusy(true);
    try {
      await financeApiCommand(`/pendencies/${p.id}/resolve`, { expected_version: p.version, situation, ...(notes.trim() ? { notes: notes.trim() } : {}) });
      toast({ title: situation === "pendente" ? "Pendência reaberta" : "Pendência resolvida", description: situation === "pendente" ? "Voltou para as abertas." : "Foi para o Arquivo." });
      setResolving(null); load();
    } catch (e) { fail("Não foi possível mudar a situação", e); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try { await financeApiCommand(`/pendencies/${deleting.id}/delete`, { expected_version: deleting.version }); toast({ title: "Pendência excluída" }); setDeleting(null); load(); }
    catch (e) { fail("Não foi possível excluir", e); }
    finally { setBusy(false); }
  };

  const exportRows = () => rows.map(p => ({
      Prioridade: priorityLabel(p.priority), Competência: monthBr(p.competence_date), Item: p.item, Valor: p.amount ? Number(p.amount) : "",
      Tipo: pendencyKindLabel(p.kind), "Próxima ação": p.next_action ?? "", "Responsável / validação": responsibleLabel(p.responsible),
      Situação: situationLabel(p.situation), Projeto: p.project_name ?? "", Lançamento: p.transaction_description ?? "",
      Origem: p.automatic ? "Automática" : "Manual", Observações: p.notes ?? "",
    }));
  const pdf = async () => {
    await exportPdf(tab === "abertas" ? "pendencias" : "arquivo-pendencias", [listTable(tab === "abertas" ? "Pendências" : "Arquivo de pendências", `${rows.length} ${rows.length === 1 ? 'pendência' : 'pendências'}, com os filtros da tela`, exportRows(), ["Prioridade", "Competência", "Item", "Valor", "Tipo", "Próxima ação", "Responsável / validação", "Situação", "Projeto"], ["Valor"])]);
  };
  const exportExcel = () => {
    const ws = XLSX.utils.json_to_sheet(exportRows());
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, tab === "abertas" ? "Pendências" : "Arquivo-Pendências");
    XLSX.writeFile(wb, tab === "abertas" ? "pendencias.xlsx" : "arquivo-pendencias.xlsx");
  };

  const contasLink = (p: Pendency) => {
    const base = p.transaction_type === "receivable" || p.transaction_type === "commission_in" ? "/admin/financeiro/contas-receber" : "/admin/financeiro/contas-pagar";
    return `${base}?search=${encodeURIComponent(p.transaction_description ?? "")}`;
  };
  const filtered = JSON.stringify(filters) !== JSON.stringify(emptyFilters);

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-admin-primary tracking-tight">Pendências</h1>
          <p className="text-sm text-muted-foreground">Documentos, cobranças e conferências que faltam. As automáticas nascem e fecham sozinhas.</p>
        </div>
        <div className="flex gap-2">
          <SavedFilters screen="pendencias" current={filters} onApply={v => setFilters({ ...emptyFilters, ...v })} />
          <Button variant="outline" onClick={exportExcel} disabled={!rows.length}><Download className="h-4 w-4 mr-1" /> Exportar Excel</Button>
          <Button variant="outline" onClick={() => void pdf().catch(e => toast({ title: "Não foi possível gerar o PDF", description: e instanceof Error ? e.message : undefined, variant: "destructive" }))} disabled={!rows.length}><Download className="h-4 w-4 mr-1" /> PDF</Button>
          <Button onClick={openNew}><Plus className="h-4 w-4 mr-1" /> Nova pendência</Button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <div className="rounded-[1.5rem] p-5 border bg-white border-admin-border/60"><p className={LABEL}>Abertas</p><p className="text-2xl font-black text-admin-primary" data-testid="count-open">{counts?.abertas ?? "—"}</p></div>
        <div className="rounded-[1.5rem] p-5 border bg-red-50/60 border-red-100 text-red-800"><p className={LABEL}>Prioridade alta</p><p className="text-2xl font-black" data-testid="count-high">{counts?.alta ?? "—"}</p></div>
        <div className="rounded-[1.5rem] p-5 border bg-white border-admin-border/60"><p className={LABEL}>Concluídas</p><p className="text-2xl font-black text-admin-primary">{counts?.concluidas ?? "—"}</p></div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onValueChange={v => setTab(v as "abertas" | "concluidas")}>
          <TabsList className="bg-admin-muted/40 p-1 rounded-2xl">
            <TabsTrigger value="abertas" className="rounded-xl font-black text-[10px] uppercase tracking-widest gap-2"><ListChecks className="h-3.5 w-3.5" /> Abertas</TabsTrigger>
            <TabsTrigger value="concluidas" className="rounded-xl font-black text-[10px] uppercase tracking-widest gap-2"><Archive className="h-3.5 w-3.5" /> Arquivo</TabsTrigger>
          </TabsList>
        </Tabs>
        {transactionId && (
          <Badge variant="outline" className="rounded-xl px-3 py-1 gap-2">Só de um lançamento
            <button type="button" aria-label="Ver todas as pendências" onClick={() => { params.delete("transaction_id"); setParams(params); }}><X className="h-3 w-3" /></button>
          </Badge>
        )}
      </div>

      <div className="bg-white rounded-[1.5rem] border border-admin-border/60 p-4 grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
        <div className="space-y-1 col-span-2 md:col-span-1"><Label htmlFor="pf-search" className={LABEL}>Busca</Label>
          <Input id="pf-search" placeholder="Item, ação ou observação" value={filters.search} onChange={e => setF({ search: e.target.value })} /></div>
        {([
          ["priority", "Prioridade", tab === "abertas" ? PRIORITIES.filter(p => p.value !== "concluida") : PRIORITIES],
          ["kind", "Tipo", PENDENCY_KINDS],
          ["responsible", "Responsável", RESPONSIBLES],
          ["automatic", "Origem", [{ value: "true", label: "Automática" }, { value: "false", label: "Manual" }]],
        ] as const).map(([key, label, list]) => (
          <div key={key} className="space-y-1"><Label className={LABEL}>{label}</Label>
            <Select value={filters[key] || ANY} onValueChange={v => setF({ [key]: v === ANY ? "" : v })}>
              <SelectTrigger aria-label={label}><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={ANY}>Todas</SelectItem>{list.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
            </Select></div>
        ))}
        <div className="space-y-1"><Label className={LABEL}>Projeto</Label>
          <Select value={filters.project_id || ANY} onValueChange={v => setF({ project_id: v === ANY ? "" : v })}>
            <SelectTrigger aria-label="Projeto"><SelectValue /></SelectTrigger>
            <SelectContent className="max-h-72"><SelectItem value={ANY}>Todos</SelectItem>{projects.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
          </Select></div>
        <div className="space-y-1"><Label htmlFor="pf-comp" className={LABEL}>Competência</Label>
          <Input id="pf-comp" type="month" value={filters.competence} onChange={e => setF({ competence: e.target.value })} /></div>
        {filtered && <div className="flex items-end"><Button variant="ghost" size="sm" onClick={() => setFilters(emptyFilters)}><X className="h-3.5 w-3.5 mr-1" /> Limpar filtros</Button></div>}
      </div>

      <div className="bg-white rounded-[1.5rem] border border-admin-border/60 shadow-sm overflow-x-auto">
        <p className="text-[11px] font-bold text-muted-foreground px-4 pt-3">{total} pendência(s)</p>
        <Table className="w-full text-sm">
          <TableHeader>
            <TableRow className="border-b border-admin-border/60 bg-admin-muted/30">
              <TableHead className={TH}>Prioridade</TableHead>
              <TableHead className={`${TH} text-center`}>Competência</TableHead>
              <TableHead className={TH}>Item</TableHead>
              <TableHead className={`${TH} text-right`}>Valor</TableHead>
              <TableHead className={TH}>Tipo</TableHead>
              <TableHead className={TH}>Próxima ação</TableHead>
              <TableHead className={TH}>Responsável</TableHead>
              <TableHead className={`${TH} text-center`}>Situação</TableHead>
              <TableHead className="p-3" />
            </TableRow>
          </TableHeader>
          <TableBody className="divide-y divide-admin-border/40">
            {loading ? (
              <TableRow><TableCell colSpan={9} className="text-center py-16 opacity-40 font-black text-[10px] uppercase tracking-widest">Carregando...</TableCell></TableRow>
            ) : rows.length === 0 ? (
              <TableRow><TableCell colSpan={9} className="text-center py-16 opacity-40 font-black text-[10px] uppercase tracking-widest">{tab === "abertas" ? "Nenhuma pendência aberta com esses filtros." : "Nada no arquivo com esses filtros."}</TableCell></TableRow>
            ) : rows.map(p => (
              <TableRow key={p.id} className="hover:bg-admin-muted/40 align-top" data-testid={`pend-${p.id}`}>
                <TableCell className="p-3"><Badge variant="outline" className={`rounded-lg px-2 py-0.5 text-[9px] font-black uppercase ${PRIORITY_STYLE[p.priority]}`}>{priorityLabel(p.priority)}</Badge></TableCell>
                <TableCell className="p-3 text-center text-[11px] tabular-nums">{monthBr(p.competence_date)}</TableCell>
                <TableCell className="p-3">
                  <div className="flex flex-col max-w-[24rem]">
                    <span className="font-bold text-admin-primary">{p.item}</span>
                    <span className="text-[11px] text-muted-foreground">
                      {p.automatic ? "Automática" : "Manual"}{p.project_name ? ` · ${p.project_name}` : ""}
                      {p.transaction_description && <> · <Link className="underline" to={contasLink(p)}>ver lançamento</Link></>}
                    </span>
                    {p.notes && <span className="text-[11px] text-muted-foreground italic">{p.notes}</span>}
                    {p.resolved_at && <span className="text-[10px] text-muted-foreground">Concluída em {dateBr(isoDateSp(p.resolved_at))}</span>}
                  </div>
                </TableCell>
                <TableCell className="p-3 text-right tabular-nums">{p.amount ? money(p.amount) : "—"}</TableCell>
                <TableCell className="p-3 text-[11px]">{pendencyKindLabel(p.kind)}</TableCell>
                <TableCell className="p-3 text-[11px] max-w-[16rem]">{p.next_action ?? "—"}</TableCell>
                <TableCell className="p-3 text-[11px]">{responsibleLabel(p.responsible)}</TableCell>
                <TableCell className="p-3 text-center text-[11px] font-bold whitespace-nowrap">{situationLabel(p.situation)}</TableCell>
                <TableCell className="p-3">
                  <div className="flex justify-end gap-1">
                    {isOpenPendency(p) ? (
                      <>
                        <Button size="sm" variant="outline" className="h-8 rounded-xl text-[10px] font-black uppercase" onClick={() => { setResolving(p); setResolution({ situation: "resolvido", notes: "" }); }}><CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Resolver</Button>
                        <Button size="sm" variant="ghost" className="h-8 w-8 p-0" aria-label={`Editar ${p.item}`} onClick={() => openEdit(p)}><Pencil className="h-4 w-4" /></Button>
                      </>
                    ) : (
                      <Button size="sm" variant="ghost" className="h-8 rounded-xl text-[10px] font-black uppercase" disabled={busy} onClick={() => resolve(p, "pendente", "")}><RotateCcw className="h-3.5 w-3.5 mr-1" /> Reabrir</Button>
                    )}
                    {!p.automatic && <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-destructive" aria-label={`Excluir ${p.item}`} onClick={() => setDeleting(p)}><Trash2 className="h-4 w-4" /></Button>}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!editing} onOpenChange={o => { if (!o) setEditing(null); }}>
        <DialogContent className="max-w-xl rounded-[2rem]">
          <DialogHeader><DialogTitle className="font-black uppercase tracking-tight">{editing === "new" ? "Nova pendência" : "Editar pendência"}</DialogTitle>
            <DialogDescription>{auto ? "Pendência automática: item, valor, tipo e competência vêm do lançamento e não mudam." : transactionId && editing === "new" ? "Fica ligada ao lançamento escolhido." : "Pendência manual, como as da planilha."}</DialogDescription></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1 col-span-2"><Label htmlFor="pe-item" className={LABEL}>Item *</Label><Input id="pe-item" disabled={auto} value={form.item} onChange={e => setForm({ ...form, item: e.target.value })} /></div>
            <div className="space-y-1"><Label className={LABEL}>Prioridade</Label>
              <Select value={form.priority} onValueChange={v => setForm({ ...form, priority: v })}>
                <SelectTrigger aria-label="Prioridade da pendência"><SelectValue /></SelectTrigger>
                <SelectContent>{PRIORITIES.filter(p => p.value !== "concluida").map(p => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="space-y-1"><Label className={LABEL}>Tipo</Label>
              <Select value={form.kind} onValueChange={v => setForm({ ...form, kind: v })} disabled={auto}>
                <SelectTrigger aria-label="Tipo da pendência"><SelectValue /></SelectTrigger>
                <SelectContent>{PENDENCY_KINDS.map(p => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="space-y-1"><Label htmlFor="pe-comp" className={LABEL}>Competência</Label><Input id="pe-comp" type="month" disabled={auto} value={form.competence} onChange={e => setForm({ ...form, competence: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="pe-amount" className={LABEL}>Valor</Label><Input id="pe-amount" inputMode="decimal" className="font-mono" disabled={auto} value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} /></div>
            <div className="space-y-1"><Label className={LABEL}>Responsável / validação</Label>
              <Select value={form.responsible || ANY} onValueChange={v => setForm({ ...form, responsible: v === ANY ? "" : v })}>
                <SelectTrigger aria-label="Responsável"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={ANY}>A definir</SelectItem>{RESPONSIBLES.map(p => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}</SelectContent>
              </Select></div>
            {!auto && (
              <div className="space-y-1"><Label className={LABEL}>Situação</Label>
                <Select value={form.situation} onValueChange={v => setForm({ ...form, situation: v })}>
                  <SelectTrigger aria-label="Situação"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="pendente">Pendente</SelectItem><SelectItem value="previsto">Previsto</SelectItem></SelectContent>
                </Select></div>
            )}
            {!auto && !transactionId && (
              <div className="space-y-1 col-span-2"><Label className={LABEL}>Projeto</Label>
                <Select value={form.project_id || ANY} onValueChange={v => setForm({ ...form, project_id: v === ANY ? "" : v })}>
                  <SelectTrigger aria-label="Projeto da pendência"><SelectValue /></SelectTrigger>
                  <SelectContent className="max-h-72"><SelectItem value={ANY}>Sem projeto (ATMOS)</SelectItem>{projects.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
                </Select></div>
            )}
            <div className="space-y-1 col-span-2"><Label htmlFor="pe-next" className={LABEL}>Próxima ação</Label><Input id="pe-next" value={form.next_action} onChange={e => setForm({ ...form, next_action: e.target.value })} /></div>
            <div className="space-y-1 col-span-2"><Label htmlFor="pe-notes" className={LABEL}>Observações</Label><Textarea id="pe-notes" rows={2} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></div>
          </div>
          <DialogFooter><Button variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button><Button disabled={busy} onClick={save}>Salvar</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!resolving} onOpenChange={o => { if (!o) setResolving(null); }}>
        <DialogContent className="max-w-md rounded-[2rem]">
          <DialogHeader><DialogTitle className="font-black uppercase tracking-tight">Resolver pendência</DialogTitle>
            <DialogDescription>{resolving?.item}. Vai para o Arquivo; pode ser reaberta depois.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label className={LABEL}>Como foi resolvida</Label>
              <Select value={resolution.situation} onValueChange={v => setResolution({ ...resolution, situation: v })}>
                <SelectTrigger aria-label="Como foi resolvida"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="resolvido">Resolvido</SelectItem><SelectItem value="resolvido_ressalva">Resolvido com ressalva</SelectItem><SelectItem value="resolvido_sem_nf">Resolvido sem NF</SelectItem></SelectContent>
              </Select></div>
            <div className="space-y-1"><Label htmlFor="pr-notes" className={LABEL}>Observação{resolution.situation !== "resolvido" ? " *" : ""}</Label>
              <Textarea id="pr-notes" rows={2} value={resolution.notes} onChange={e => setResolution({ ...resolution, notes: e.target.value })} /></div>
            {resolving?.automatic && <p className="text-[11px] text-muted-foreground">Pendência automática de documento também fecha sozinha quando o lançamento é conferido na tela de contas.</p>}
          </div>
          <DialogFooter><Button variant="ghost" onClick={() => setResolving(null)}>Cancelar</Button>
            <Button disabled={busy} onClick={() => resolving && resolve(resolving, resolution.situation, resolution.notes)}>Resolver</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleting} onOpenChange={o => { if (!o) setDeleting(null); }}>
        <DialogContent className="max-w-md rounded-[2rem]">
          <DialogHeader><DialogTitle className="font-black uppercase tracking-tight">Excluir pendência</DialogTitle>
            <DialogDescription>{deleting?.item}. Some de vez (não vai para o Arquivo). Para guardar o histórico, use Resolver.</DialogDescription></DialogHeader>
          <DialogFooter><Button variant="ghost" onClick={() => setDeleting(null)}>Voltar</Button><Button variant="destructive" disabled={busy} onClick={remove}>Excluir</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
