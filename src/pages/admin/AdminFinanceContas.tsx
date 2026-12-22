// Contas a pagar e receber — tela única (decisão #14, guia do ERP §5.5).
// Abas A pagar / A receber, painel (vencido, 7 e 30 dias, saldo previsto no fim do mês), filtros,
// baixa pelo valor real, baixa e edição em lote, conferência de valores, valor real do DAS e cancelamento.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import * as XLSX from "xlsx";
import { exportPdf, listTable } from "./finance/reports";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Ban, CheckCheck, Download, FileCheck2, History, Paperclip, PenLine, Receipt, Truck, Wallet, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { financeApiCommand, financeApiGet, FinanceApiException } from "@/lib/financeApi";
import SavedFilters from "@/components/admin/finance/SavedFilters";
import SettleDialog from "./finance/SettleDialog";
import TransactionDocsDialog from "./finance/TransactionDocsDialog";
import TransactionHistoryDialog from "@/components/admin/finance/TransactionHistoryDialog";
import { useFinanceRole } from "@/hooks/useFinanceRole";
import { docStatusStyle, type DocumentStatus } from "./finance/documents";
import {
  canCancel, dateBr, emptyFilters, errorText, isDasEstimate, isOpen, money, monthBr, parseMoney, payablesQuery, statusLabel, STATUS_STYLE,
  type Filters, type PayableRow, type PayablesSummary, type PayablesTab, type PaymentMethodOption,
} from "./finance/payables";

const db = supabase as any;
type Option = { id: string; name: string };
type Account = { id: string; code: string; name: string };
const TH = "text-admin-primary/40 font-black uppercase tracking-widest text-[10px] p-3";
const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground";
const ANY = "__any";

export default function AdminFinanceContas({ initialTab }: { initialTab: PayablesTab }) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const linkedSearch = params.get("search") ?? "";
  // Link do Painel de gestão abre já filtrado: ?window=overdue|7|30.
  const linkedWindow = ["overdue", "7", "30"].includes(params.get("window") ?? "") ? params.get("window")! : "";
  const [tab, setTab] = useState<PayablesTab>(initialTab);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [rows, setRows] = useState<PayableRow[]>([]);
  const [total, setTotal] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [summary, setSummary] = useState<PayablesSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [banks, setBanks] = useState<Option[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [partners, setPartners] = useState<Option[]>([]);
  const [methods, setMethods] = useState<PaymentMethodOption[]>([]);
  const [projects, setProjects] = useState<Option[]>([]);
  const [counterparties, setCounterparties] = useState<Option[]>([]);
  const [settleRows, setSettleRows] = useState<PayableRow[]>([]);
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({ competence: "", account_id: "", notes: "" });
  const [das, setDas] = useState<PayableRow | null>(null);
  const [dasForm, setDasForm] = useState({ amount: "", due_date: "" });
  const [cancelling, setCancelling] = useState<PayableRow | null>(null);
  const [history, setHistory] = useState<PayableRow | null>(null);
  const readOnly = useFinanceRole().role === "contabilidade";
  const [cancelReason, setCancelReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [statuses, setStatuses] = useState<DocumentStatus[]>([]);
  const [docsRowId, setDocsRowId] = useState<string | null>(null);

  // ?search= vem do link "ver lançamento" das Pendências: mostra em qualquer situação.
  useEffect(() => {
    setTab(initialTab); setSelected(new Set());
    setFilters(linkedSearch ? { ...emptyFilters, status: "todas", search: linkedSearch }
      : linkedWindow ? { ...emptyFilters, window: linkedWindow } : emptyFilters);
  }, [initialTab, linkedSearch, linkedWindow]);

  // Cadastros de apoio (uma vez).
  useEffect(() => {
    db.from("bank_accounts").select("id,name").eq("is_active", true).order("name").then(({ data }: any) => setBanks(data ?? []));
    db.from("chart_of_accounts").select("id,code,name").eq("is_active", true).order("code").then(({ data }: any) => setAccounts(data ?? []));
    financeApiGet<{ rows: (Option & { is_active: boolean })[] }>("/partners").then(r => setPartners((r.rows ?? []).filter(p => p.is_active))).catch(() => setPartners([]));
    financeApiGet<{ rows: PaymentMethodOption[] }>("/payment-methods").then(r => setMethods(r.rows ?? [])).catch(() => setMethods([]));
    financeApiGet<{ rows: Option[] }>("/projects").then(r => setProjects(r.rows ?? [])).catch(() => setProjects([]));
    financeApiGet<{ rows: DocumentStatus[] }>("/document-statuses").then(r => setStatuses(r.rows ?? [])).catch(() => setStatuses([]));
  }, []);
  useEffect(() => {
    const table = tab === "payable" ? "suppliers" : "prospects";
    db.from(table).select("id,name").order("name").then(({ data }: any) => setCounterparties(data ?? []));
  }, [tab]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, sum] = await Promise.all([
        financeApiGet<{ rows: PayableRow[]; total: number; truncated: boolean }>(payablesQuery(tab, filters)),
        financeApiGet<PayablesSummary>("/payables/summary"),
      ]);
      setRows(list.rows ?? []); setTotal(list.total ?? 0); setTruncated(!!list.truncated); setSummary(sum);
      setSelected(prev => new Set([...prev].filter(id => (list.rows ?? []).some(r => r.id === id))));
    } catch (e) {
      toast({ title: "Erro ao carregar as contas", description: (e as Error).message, variant: "destructive" });
    } finally { setLoading(false); }
  }, [tab, filters, toast]);
  useEffect(() => {
    const t = setTimeout(load, filters.search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, filters.search]);

  const changeTab = (v: string) => navigate(v === "payable" ? "/admin/financeiro/contas-pagar" : "/admin/financeiro/contas-receber");
  const setF = (patch: Partial<Filters>) => setFilters(f => ({ ...f, ...patch }));
  const s = summary?.[tab];
  const other = tab === "payable" ? summary?.receivable : summary?.payable;
  const word = tab === "payable" ? "a pagar" : "a receber";

  const selectedRows = useMemo(() => rows.filter(r => selected.has(r.id)), [rows, selected]);
  const selectable = rows.filter(r => r.finance_managed && r.display_status !== "cancelado");
  const allSelected = selectable.length > 0 && selectable.every(r => selected.has(r.id));
  const toggle = (id: string) => setSelected(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const fail = (title: string, e: unknown) => {
    const code = e instanceof FinanceApiException ? e.code : undefined;
    toast({ title, description: errorText(code, (e as Error).message), variant: "destructive" });
    if (code === "VERSION_CONFLICT") load();
  };

  const confirmValues = async (list: PayableRow[]) => {
    const items = list.filter(r => isOpen(r) && !r.values_confirmed).map(r => ({ transaction_id: r.id, expected_version: r.version }));
    if (!items.length) { toast({ title: "Nada a conferir", description: "As contas escolhidas já estão conferidas, pagas ou canceladas." }); return; }
    setBusy(true);
    try { await financeApiCommand("/transactions/confirm-values", { items }); toast({ title: `${items.length} conta(s) conferida(s)`, description: "Passaram de Previsto para A vencer." }); load(); }
    catch (e) { fail("Não foi possível conferir", e); }
    finally { setBusy(false); }
  };

  const openSettle = (list: PayableRow[]) => {
    const open = list.filter(isOpen);
    if (!open.length) { toast({ title: "Nenhuma conta em aberto entre as escolhidas" }); return; }
    if (open.length < list.length) toast({ title: `${list.length - open.length} conta(s) já paga(s), cancelada(s) ou antiga(s) ficaram de fora` });
    setSettleRows(open);
  };

  const saveBatchEdit = async () => {
    const patch: Record<string, unknown> = {};
    if (editForm.competence) patch.competence_date = `${editForm.competence}-01`;
    if (editForm.account_id) patch.account_id = editForm.account_id;
    if (editForm.notes.trim()) patch.notes = editForm.notes.trim();
    if (!Object.keys(patch).length) { toast({ title: "Preencha ao menos um campo", variant: "destructive" }); return; }
    const items = selectedRows.filter(r => r.finance_managed).map(r => ({ transaction_id: r.id, expected_version: r.version }));
    setBusy(true);
    try { await financeApiCommand("/transactions/batch", { ...patch, items }); toast({ title: `${items.length} conta(s) atualizada(s)` }); setEditOpen(false); load(); }
    catch (e) { fail("Não foi possível editar em lote", e); }
    finally { setBusy(false); }
  };

  const saveDas = async () => {
    if (!das) return;
    const amount = parseMoney(dasForm.amount);
    if (!amount || Number(amount) <= 0) { toast({ title: "Valor da guia inválido", variant: "destructive" }); return; }
    setBusy(true);
    try {
      await financeApiCommand(`/transactions/${das.id}/das-confirmation`, { expected_version: das.version, amount, ...(dasForm.due_date ? { due_date: dasForm.due_date } : {}) });
      toast({ title: "Valor real do DAS gravado", description: "A previsão deixa de ser recalculada para este mês." });
      setDas(null); load();
    } catch (e) { fail("Não foi possível gravar o DAS", e); }
    finally { setBusy(false); }
  };

  // Decisão #32: conta a pagar nascida sem fornecedor ("A verificar") ganha o fornecedor aqui.
  const [linking, setLinking] = useState<any | null>(null);
  const [linkSupplierId, setLinkSupplierId] = useState("");
  const [supplierOptions, setSupplierOptions] = useState<{ id: string; name: string }[]>([]);
  const needsSupplier = (r: any) => tab === "payable" && !["cancelled", "canceled"].includes(r.status) && (!r.counterparty || /a verificar/i.test(r.counterparty));
  const openLink = async (r: any) => {
    setLinking(r); setLinkSupplierId("");
    if (!supplierOptions.length) {
      const { data } = await (supabase as any).from("suppliers").select("id, name").eq("is_active", true).order("name");
      setSupplierOptions(data ?? []);
    }
  };
  const doLink = async () => {
    if (!linking || !linkSupplierId) return;
    setBusy(true);
    try {
      const res: any = await financeApiCommand(`/transactions/${linking.id}/supplier`, { expected_version: linking.version, supplier_id: linkSupplierId });
      const extra = Number(res?.titles_updated ?? 1) - 1;
      toast({ title: "Fornecedor ligado", description: `${res?.supplier_name ?? ""}${extra > 0 ? ` · mais ${extra} parcela(s) do mesmo item` : ""}${res?.pendencies_resolved ? " · pendência fechada" : ""}` });
      setLinking(null); load();
    } catch (e) { fail("Não foi possível ligar o fornecedor", e); }
    finally { setBusy(false); }
  };

  const doCancel = async () => {
    if (!cancelling || !cancelReason.trim()) return;
    setBusy(true);
    try {
      await financeApiCommand(`/transactions/${cancelling.id}/adjustments`, { expected_version: cancelling.version, cancel: true, reason: cancelReason.trim() });
      toast({ title: "Conta cancelada", description: "Fica no histórico e sai dos totais." });
      setCancelling(null); setCancelReason(""); load();
    } catch (e) { fail("Não foi possível cancelar", e); }
    finally { setBusy(false); }
  };

  const exportRows = () => {
    const list = selectedRows.length ? selectedRows : rows;
    return list.map(r => ({
      Vencimento: dateBr(r.due_date), Competência: monthBr(r.competence_date), Descrição: r.description, Contraparte: r.counterparty ?? "",
      Projeto: r.project_name ?? "", Conta: r.account_code ? `${r.account_code} ${r.account_name}` : "A verificar",
      Previsto: Number(r.amount), Realizado: Number(r.paid_amount ?? 0), "Em aberto": Number(r.balance ?? 0),
      Diferença: r.difference ? Number(r.difference) : "", Status: statusLabel(r.display_status, tab),
      "Status documental": r.document_status_label ?? "", Documentos: r.documents_count ?? 0, Observação: r.notes ?? "",
    }));
  };
  const pdf = async () => {
    const list = exportRows();
    await exportPdf(tab === "payable" ? "contas-a-pagar" : "contas-a-receber", [listTable(tab === "payable" ? "Contas a pagar" : "Contas a receber", `${list.length} ${list.length === 1 ? "conta" : "contas"}, com os filtros da tela`, list,
      ["Vencimento", "Descrição", "Contraparte", "Projeto", "Conta", "Previsto", "Realizado", "Em aberto", "Status", "Status documental"], ["Previsto", "Realizado", "Em aberto"])]);
  };
  const exportExcel = () => {
    const ws = XLSX.utils.json_to_sheet(exportRows());
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, tab === "payable" ? "A pagar" : "A receber");
    XLSX.writeFile(wb, tab === "payable" ? "contas-a-pagar.xlsx" : "contas-a-receber.xlsx");
  };

  const card = (label: string, b: { count: number; amount: string } | undefined, window: string, tone: string) => (
    <button type="button" onClick={() => setF({ window: filters.window === window ? "" : window, status: "abertas" })}
      className={`text-left rounded-[1.5rem] p-5 border shadow-sm transition-all ${filters.window === window ? "ring-2 ring-admin-primary" : ""} ${tone}`}
      aria-pressed={filters.window === window} data-testid={`card-${window}`}>
      <p className={LABEL}>{label}</p>
      <p className="text-2xl font-black tracking-tight mt-1">{money(b?.amount)}</p>
      <p className="text-[10px] font-bold text-muted-foreground mt-1">{b?.count ?? 0} conta(s)</p>
    </button>
  );

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-admin-primary tracking-tight">Contas a pagar e receber</h1>
          <p className="text-sm text-muted-foreground">Previsto, a vencer, vencido e baixado, em uma tela só.</p>
        </div>
        <Tabs value={tab} onValueChange={changeTab}>
          <TabsList className="bg-admin-muted/40 p-1 rounded-2xl">
            <TabsTrigger value="payable" className="rounded-xl font-black text-[10px] uppercase tracking-widest gap-2"><ArrowUpRight className="h-3.5 w-3.5" /> A pagar</TabsTrigger>
            <TabsTrigger value="receivable" className="rounded-xl font-black text-[10px] uppercase tracking-widest gap-2"><ArrowDownLeft className="h-3.5 w-3.5" /> A receber</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {summary && ((s?.overdue.count ?? 0) > 0 || (s?.due_3.count ?? 0) > 0 || (other?.overdue.count ?? 0) > 0) && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 flex gap-3" role="status" data-testid="alerts">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <div className="space-y-0.5">
            {(s?.overdue.count ?? 0) > 0 && <p><strong>{s!.overdue.count} conta(s) {word} vencida(s)</strong> · {money(s!.overdue.amount)}</p>}
            {(s?.due_3.count ?? 0) > 0 && <p>{s!.due_3.count} conta(s) {word} vencem em até 3 dias · {money(s!.due_3.amount)}</p>}
            {(other?.overdue.count ?? 0) > 0 && <p className="text-amber-800/80">Na outra aba: {other!.overdue.count} vencida(s) · {money(other!.overdue.amount)}</p>}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {card("Vencido", s?.overdue, "overdue", "bg-red-50/60 border-red-100 text-red-800")}
        {card("Vence em 7 dias", s?.due_7, "7", "bg-white border-admin-border/60 text-admin-primary")}
        {card("Vence em 30 dias", s?.due_30, "30", "bg-white border-admin-border/60 text-admin-primary")}
        <div className="rounded-[1.5rem] p-5 border border-admin-border/60 bg-admin-primary text-white shadow-sm" title={summary?.notes} data-testid="month-end">
          <p className="text-[10px] font-black uppercase tracking-widest text-white/60">Saldo previsto em {dateBr(summary?.month_end)}</p>
          <p className="text-2xl font-black tracking-tight mt-1">{money(summary?.expected_month_end_balance)}</p>
          <p className="text-[10px] font-bold text-white/60 mt-1">Bancos hoje {money(summary?.cash_balance)} + a receber − a pagar até o fim do mês</p>
        </div>
      </div>

      <div className="bg-white rounded-[1.5rem] border border-admin-border/60 p-4 grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3">
        <div className="space-y-1 col-span-2 md:col-span-1 xl:col-span-2"><Label htmlFor="f-search" className={LABEL}>Busca</Label>
          <Input id="f-search" placeholder="Descrição ou contraparte" value={filters.search} onChange={e => setF({ search: e.target.value })} /></div>
        <div className="space-y-1"><Label className={LABEL}>Status</Label>
          <Select value={filters.status} onValueChange={v => setF({ status: v })}>
            <SelectTrigger aria-label="Status"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="abertas">Em aberto</SelectItem>
              {(["previsto", "a_vencer", "vencido", "parcial", "pago", "cancelado"] as const).map(x => <SelectItem key={x} value={x}>{statusLabel(x, tab)}</SelectItem>)}
              <SelectItem value="todas">Todas</SelectItem>
            </SelectContent>
          </Select></div>
        <div className="space-y-1"><Label className={LABEL}>Projeto</Label>
          <Select value={filters.project_id || ANY} onValueChange={v => setF({ project_id: v === ANY ? "" : v })}>
            <SelectTrigger aria-label="Projeto"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={ANY}>Todos</SelectItem>{projects.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
          </Select></div>
        <div className="space-y-1"><Label className={LABEL}>{tab === "payable" ? "Fornecedor" : "Cliente"}</Label>
          <Select value={filters.counterparty_id || ANY} onValueChange={v => setF({ counterparty_id: v === ANY ? "" : v })}>
            <SelectTrigger aria-label={tab === "payable" ? "Fornecedor" : "Cliente"}><SelectValue /></SelectTrigger>
            <SelectContent className="max-h-72"><SelectItem value={ANY}>Todos</SelectItem>{counterparties.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
          </Select></div>
        <div className="space-y-1"><Label className={LABEL}>Conta do plano</Label>
          <Select value={filters.account_id || ANY} onValueChange={v => setF({ account_id: v === ANY ? "" : v })}>
            <SelectTrigger aria-label="Conta do plano"><SelectValue /></SelectTrigger>
            <SelectContent className="max-h-72"><SelectItem value={ANY}>Todas</SelectItem>{accounts.map(a => <SelectItem key={a.id} value={a.id}>{a.code} {a.name}</SelectItem>)}</SelectContent>
          </Select></div>
        <div className="space-y-1"><Label className={LABEL}>Status documental</Label>
          <Select value={filters.document_status || ANY} onValueChange={v => setF({ document_status: v === ANY ? "" : v })}>
            <SelectTrigger aria-label="Status documental"><SelectValue /></SelectTrigger>
            <SelectContent className="max-h-72"><SelectItem value={ANY}>Todos</SelectItem>
              {statuses.map(st => <SelectItem key={st.key} value={st.key}>{st.label}</SelectItem>)}
              <SelectItem value="sem">Sem status</SelectItem></SelectContent>
          </Select></div>
        <div className="space-y-1"><Label htmlFor="f-comp" className={LABEL}>Competência</Label>
          <Input id="f-comp" type="month" value={filters.competence} onChange={e => setF({ competence: e.target.value })} /></div>
        {JSON.stringify(filters) !== JSON.stringify(emptyFilters) && (
          <div className="flex items-end"><Button variant="ghost" size="sm" onClick={() => setFilters(emptyFilters)}><X className="h-3.5 w-3.5 mr-1" /> Limpar filtros</Button></div>
        )}
      </div>

      {selected.size > 0 && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-2xl bg-admin-primary text-white p-3 shadow-lg" data-testid="bulk-bar">
          <span className="text-xs font-black uppercase tracking-widest px-2">{selected.size} selecionada(s) · {money(selectedRows.reduce((a, r) => a + Number(r.balance ?? 0), 0))} em aberto</span>
          <Button size="sm" variant="secondary" onClick={() => openSettle(selectedRows)}><Wallet className="h-3.5 w-3.5 mr-1" /> Baixar em lote</Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => confirmValues(selectedRows)}><CheckCheck className="h-3.5 w-3.5 mr-1" /> Conferir valores</Button>
          <Button size="sm" variant="secondary" onClick={() => { setEditForm({ competence: "", account_id: "", notes: "" }); setEditOpen(true); }}><PenLine className="h-3.5 w-3.5 mr-1" /> Editar em lote</Button>
          <Button size="sm" variant="secondary" onClick={exportExcel}><Download className="h-3.5 w-3.5 mr-1" /> Exportar</Button>
          <Button size="sm" variant="secondary" onClick={() => void pdf().catch(e => fail("Não foi possível gerar o PDF", e))}><Download className="h-3.5 w-3.5 mr-1" /> PDF</Button>
          <Button size="sm" variant="ghost" className="text-white hover:bg-white/10 ml-auto" onClick={() => setSelected(new Set())}>Limpar seleção</Button>
        </div>
      )}

      <div className="bg-white rounded-[1.5rem] border border-admin-border/60 shadow-sm overflow-x-auto">
        <div className="flex items-center justify-between px-4 pt-3">
          <p className="text-[11px] font-bold text-muted-foreground">{total} conta(s){truncated ? " — mostrando as primeiras; use os filtros" : ""}</p>
          {selected.size === 0 && <div className="flex items-center gap-2"><SavedFilters screen={`contas-${tab}`} current={filters} onApply={v => setFilters({ ...emptyFilters, ...v })} /><Button size="sm" variant="ghost" onClick={exportExcel} disabled={!rows.length}><Download className="h-3.5 w-3.5 mr-1" /> Exportar Excel</Button><Button size="sm" variant="ghost" disabled={!rows.length} onClick={() => void pdf().catch(e => fail("Não foi possível gerar o PDF", e))}><Download className="h-3.5 w-3.5 mr-1" /> PDF</Button></div>}
        </div>
        <Table className="w-full text-sm">
          <TableHeader>
            <TableRow className="border-b border-admin-border/60 bg-admin-muted/30">
              <TableHead className="w-10 p-3"><Checkbox aria-label="Selecionar todas" checked={allSelected}
                onCheckedChange={v => setSelected(v ? new Set(selectable.map(r => r.id)) : new Set())} /></TableHead>
              <TableHead className={TH}>Vencimento</TableHead>
              <TableHead className={TH}>Descrição</TableHead>
              <TableHead className={TH}>Conta</TableHead>
              <TableHead className={`${TH} text-center`}>Competência</TableHead>
              <TableHead className={`${TH} text-right`}>Previsto</TableHead>
              <TableHead className={`${TH} text-right`}>Realizado</TableHead>
              <TableHead className={`${TH} text-center`}>Status</TableHead>
              <TableHead className={`${TH} text-center`}>Documento</TableHead>
              <TableHead className="p-3" />
            </TableRow>
          </TableHeader>
          <TableBody className="divide-y divide-admin-border/40">
            {loading ? (
              <TableRow><TableCell colSpan={10} className="text-center py-16 opacity-40 font-black text-[10px] uppercase tracking-widest">Carregando...</TableCell></TableRow>
            ) : rows.length === 0 ? (
              <TableRow><TableCell colSpan={10} className="text-center py-16 opacity-40 font-black text-[10px] uppercase tracking-widest">Nenhuma conta {word} com esses filtros.</TableCell></TableRow>
            ) : rows.map(r => (
              <TableRow key={r.id} className={`hover:bg-admin-muted/40 ${r.display_status === "cancelado" ? "opacity-50" : ""}`} data-testid={`row-${r.id}`}>
                <TableCell className="p-3"><Checkbox aria-label={`Selecionar ${r.description}`} checked={selected.has(r.id)} disabled={!r.finance_managed || r.display_status === "cancelado"} onCheckedChange={() => toggle(r.id)} /></TableCell>
                <TableCell className="p-3 font-bold tabular-nums whitespace-nowrap">{dateBr(r.due_date)}</TableCell>
                <TableCell className="p-3">
                  <div className="flex flex-col max-w-[26rem]">
                    <span className="font-bold text-admin-primary">{r.description}{r.installment_total ? ` (${r.installment_number}/${r.installment_total})` : ""}</span>
                    <span className="text-[11px] text-muted-foreground">{r.counterparty ?? "—"}{r.project_name ? ` · ${r.project_name}` : ""}</span>
                    {r.estimate && r.display_status !== "cancelado" && <span className="text-[10px] font-bold text-amber-700">{r.origin_type === "das" ? "Previsão do DAS (recebimentos × alíquota)" : "Estimativa"}</span>}
                    {r.difference && <span className="text-[10px] font-bold text-amber-700">Diferença {money(r.difference)}: {r.closure_reason}</span>}
                    {!r.finance_managed && <span className="text-[10px] font-bold text-muted-foreground">Lançamento antigo: revisar antes de dar baixa</span>}
                    {r.third_party && <span className="text-[10px] font-bold text-red-700">Conta de terceiro: titular da conta bancária ≠ fornecedor</span>}
                  </div>
                </TableCell>
                <TableCell className="p-3 text-[11px]">{r.account_code ? `${r.account_code} ${r.account_name}` : <span className="text-amber-700 font-bold">A verificar</span>}</TableCell>
                <TableCell className="p-3 text-center text-[11px] tabular-nums">{monthBr(r.competence_date)}</TableCell>
                <TableCell className="p-3 text-right font-black tabular-nums">{money(r.amount)}</TableCell>
                <TableCell className="p-3 text-right tabular-nums text-[12px]">
                  {Number(r.paid_amount ?? 0) > 0 ? money(r.paid_amount) : "—"}
                  {r.display_status === "parcial" || (r.display_status === "vencido" && Number(r.paid_amount ?? 0) > 0)
                    ? <span className="block text-[10px] text-muted-foreground">falta {money(r.balance)}</span> : null}
                </TableCell>
                <TableCell className="p-3 text-center">
                  <Badge variant="outline" className={`rounded-lg px-2 py-0.5 text-[9px] font-black uppercase whitespace-nowrap ${STATUS_STYLE[r.display_status]}`}>{statusLabel(r.display_status, tab)}</Badge>
                </TableCell>
                <TableCell className="p-3 text-center">
                  <button type="button" className="inline-flex flex-col items-center gap-0.5" onClick={() => setDocsRowId(r.id)} aria-label={`Documentos de ${r.description}`} data-testid={`docs-${r.id}`}>
                    {r.document_status_label
                      ? <Badge variant="outline" className={`rounded-lg px-2 py-0.5 text-[9px] font-black uppercase whitespace-nowrap ${docStatusStyle(r.document_status, r.document_concludes)}`}>{r.document_status_label}</Badge>
                      : <span className="text-[10px] text-muted-foreground">—</span>}
                    <span className="text-[10px] text-muted-foreground inline-flex items-center gap-1"><Paperclip className="h-3 w-3" />{r.documents_count ?? 0}
                      {(r.open_pendencies ?? 0) > 0 && <span className="text-red-700 font-bold">· {r.open_pendencies} pend.</span>}</span>
                  </button>
                </TableCell>
                <TableCell className="p-3">
                  <div className="flex justify-end gap-1">
                    {!readOnly && isOpen(r) && <Button size="sm" variant="outline" className="h-8 rounded-xl text-[10px] font-black uppercase" onClick={() => openSettle([r])}><Receipt className="h-3.5 w-3.5 mr-1" />{tab === "payable" ? "Pagar" : "Receber"}</Button>}
                    {!readOnly && isOpen(r) && !r.values_confirmed && <Button size="sm" variant="ghost" className="h-8 w-8 p-0" aria-label={`Conferir valores de ${r.description}`} title="Conferir valor e vencimento (Previsto → A vencer)" disabled={busy} onClick={() => confirmValues([r])}><CheckCheck className="h-4 w-4" /></Button>}
                    {!readOnly && isDasEstimate(r) && <Button size="sm" variant="ghost" className="h-8 w-8 p-0" aria-label="Informar valor real do DAS" title="Informar o valor real da guia" onClick={() => { setDas(r); setDasForm({ amount: Number(r.amount).toFixed(2).replace(".", ","), due_date: r.due_date }); }}><FileCheck2 className="h-4 w-4" /></Button>}
                    {!readOnly && needsSupplier(r) && <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-amber-700" aria-label={`Ligar fornecedor de ${r.description}`} title="Ligar o fornecedor a esta conta" onClick={() => openLink(r)}><Truck className="h-4 w-4" /></Button>}
                    <Button size="sm" variant="ghost" className="h-8 w-8 p-0" aria-label={`Histórico de ${r.description}`} title="Histórico (quem, quando, o que mudou)" onClick={() => setHistory(r)}><History className="h-4 w-4" /></Button>
                    {!readOnly && canCancel(r) && <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-destructive" aria-label={`Cancelar ${r.description}`} title="Cancelar (fica no histórico)" onClick={() => { setCancelling(r); setCancelReason(""); }}><Ban className="h-4 w-4" /></Button>}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <SettleDialog tab={tab} rows={settleRows} banks={banks} partners={partners} methods={methods}
        open={settleRows.length > 0} onOpenChange={o => { if (!o) setSettleRows([]); }} onDone={() => { setSelected(new Set()); load(); }} />

      <TransactionDocsDialog row={rows.find(r => r.id === docsRowId) ?? null} statuses={statuses} projects={projects}
        onOpenChange={o => { if (!o) setDocsRowId(null); }} onChanged={load} />

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-md rounded-[2rem]">
          <DialogHeader><DialogTitle className="font-black uppercase tracking-tight">Editar {selected.size} conta(s)</DialogTitle>
            <DialogDescription>Só os campos preenchidos mudam. Valor e vencimento mudam conta a conta (ajuste com motivo).</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label htmlFor="be-comp" className={LABEL}>Competência</Label><Input id="be-comp" type="month" value={editForm.competence} onChange={e => setEditForm({ ...editForm, competence: e.target.value })} /></div>
            <div className="space-y-1"><Label className={LABEL}>Conta do plano</Label>
              <Select value={editForm.account_id || ANY} onValueChange={v => setEditForm({ ...editForm, account_id: v === ANY ? "" : v })}>
                <SelectTrigger aria-label="Nova conta do plano"><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-72"><SelectItem value={ANY}>Não mudar</SelectItem>{accounts.map(a => <SelectItem key={a.id} value={a.id}>{a.code} {a.name}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="space-y-1"><Label htmlFor="be-notes" className={LABEL}>Observação</Label><Textarea id="be-notes" rows={2} value={editForm.notes} onChange={e => setEditForm({ ...editForm, notes: e.target.value })} /></div>
          </div>
          <DialogFooter><Button variant="ghost" onClick={() => setEditOpen(false)}>Cancelar</Button><Button disabled={busy} onClick={saveBatchEdit}>Aplicar</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!das} onOpenChange={o => { if (!o) setDas(null); }}>
        <DialogContent className="max-w-md rounded-[2rem]">
          <DialogHeader><DialogTitle className="font-black uppercase tracking-tight">Valor real do DAS</DialogTitle>
            <DialogDescription>{das?.description}. O valor da guia substitui a previsão; daí em diante este mês não é mais recalculado.</DialogDescription></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1"><Label htmlFor="das-amount" className={LABEL}>Valor da guia</Label><Input id="das-amount" inputMode="decimal" className="font-mono" value={dasForm.amount} onChange={e => setDasForm({ ...dasForm, amount: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="das-due" className={LABEL}>Vencimento</Label><Input id="das-due" type="date" value={dasForm.due_date} onChange={e => setDasForm({ ...dasForm, due_date: e.target.value })} /></div>
          </div>
          <DialogFooter><Button variant="ghost" onClick={() => setDas(null)}>Cancelar</Button><Button disabled={busy} onClick={saveDas}>Gravar valor real</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!linking} onOpenChange={o => { if (!o) setLinking(null); }}>
        <DialogContent className="max-w-md rounded-[2rem]">
          <DialogHeader><DialogTitle className="font-black uppercase tracking-tight">Ligar fornecedor</DialogTitle>
            <DialogDescription>{linking?.description} · {money(linking?.amount)}. As outras parcelas abertas do mesmo item sem fornecedor recebem o mesmo, e a pendência "Fornecedor a verificar" fecha.</DialogDescription></DialogHeader>
          <div className="space-y-1"><Label htmlFor="link-supplier" className={LABEL}>Fornecedor *</Label>
            <Select value={linkSupplierId || ANY} onValueChange={v => setLinkSupplierId(v === ANY ? "" : v)}>
              <SelectTrigger id="link-supplier" className="h-10 rounded-xl"><SelectValue placeholder="Escolha" /></SelectTrigger>
              <SelectContent className="max-h-72">{[<SelectItem key={ANY} value={ANY}>Escolha</SelectItem>, ...supplierOptions.map(o => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)]}</SelectContent>
            </Select></div>
          <DialogFooter><Button variant="ghost" onClick={() => setLinking(null)}>Voltar</Button><Button disabled={busy || !linkSupplierId} onClick={doLink}>Ligar fornecedor</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!cancelling} onOpenChange={o => { if (!o) setCancelling(null); }}>
        <DialogContent className="max-w-md rounded-[2rem]">
          <DialogHeader><DialogTitle className="font-black uppercase tracking-tight">Cancelar conta</DialogTitle>
            <DialogDescription>{cancelling?.description} · {money(cancelling?.amount)}. Fica no histórico como Cancelado e sai dos totais.</DialogDescription></DialogHeader>
          <div className="space-y-1"><Label htmlFor="cx-reason" className={LABEL}>Motivo *</Label><Textarea id="cx-reason" rows={2} value={cancelReason} onChange={e => setCancelReason(e.target.value)} /></div>
          <DialogFooter><Button variant="ghost" onClick={() => setCancelling(null)}>Voltar</Button><Button variant="destructive" disabled={busy || !cancelReason.trim()} onClick={doCancel}>Cancelar conta</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <TransactionHistoryDialog transactionId={history?.id ?? null} title={history?.description} onClose={() => setHistory(null)} />
    </div>
  );
}
