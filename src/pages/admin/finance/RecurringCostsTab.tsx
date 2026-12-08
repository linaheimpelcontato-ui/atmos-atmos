// Custos fixos recorrentes (System Prompt §5.4, decisão #14 item 8 — Etapa 4.2).
// Cadastro uma vez; o servidor mantém os lançamentos criados até o fim do mês seguinte, como "Previsto" e sem projeto.
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { AlertTriangle, CalendarX, Download, Pencil, Plus, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { financeApiCommand, financeApiGet, financeApiPatch, FinanceApiException } from "@/lib/financeApi";
import { fmt } from "./financeCalcs";
import { exportExcel, num } from "./reports";
import { toDecimal } from "./PaymentMethodsTab";

export type RecurringCost = {
  id: string; description: string; type: "payable" | "commission_out";
  supplier_id: string | null; supplier_name: string | null; counterparty_label: string | null;
  account_id: string | null; account_code: string | null; account_name: string | null; bank_account_id: string | null;
  amount: string; due_day: number; frequency: "monthly" | "quarterly" | "annual";
  start_month: string; end_month: string | null; review_required: boolean; notes: string | null;
  status: "ativo" | "encerrado" | "revisar"; titles: number; open_titles: number; next_due: string | null; version: number;
};
type Option = { id: string; name: string };
type AccountOption = { id: string; code: string; name: string; nature: string; is_active: boolean };

export const FREQUENCY_LABELS: Record<RecurringCost["frequency"], string> = { monthly: "Mensal", quarterly: "Trimestral", annual: "Anual" };
const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground ml-1";
const INPUT = "h-12 bg-admin-muted/40 border-none rounded-2xl font-bold";
const TH = "text-admin-primary/40 font-black uppercase tracking-widest text-[10px] p-4";

const currentMonth = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).slice(0, 7);
const monthLabel = (d: string | null) => (d ? `${d.slice(5, 7)}/${d.slice(0, 4)}` : "—");
const dateLabel = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "—");
const showMoney = (v: string) => Number(v).toFixed(2).replace(".", ",");

const emptyForm = {
  description: "", supplier_id: "", counterparty_label: "", account_id: "", bank_account_id: "",
  amount: "", due_day: "", frequency: "monthly" as RecurringCost["frequency"], start_month: currentMonth(), notes: "",
};

export default function RecurringCostsTab({ accounts, bankAccounts }: { accounts: AccountOption[]; bankAccounts: Option[] }) {
  const { toast } = useToast();
  const [rows, setRows] = useState<RecurringCost[]>([]);
  const [monthlyTotal, setMonthlyTotal] = useState("0");
  const [suppliers, setSuppliers] = useState<Option[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringCost | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (sync = false) => {
    setLoading(true);
    try {
      // Ao abrir, garante os lançamentos até o fim do mês seguinte (idempotente).
      if (sync) await financeApiCommand("/recurring-costs/sync", {});
      const res = await financeApiGet<{ rows: RecurringCost[]; monthly_total: string }>("/recurring-costs");
      setRows(res.rows ?? []);
      setMonthlyTotal(res.monthly_total ?? "0");
    } catch (e) {
      toast({ title: "Erro ao carregar custos fixos", description: (e as Error).message, variant: "destructive" });
    } finally { setLoading(false); }
  }, [toast]);
  useEffect(() => { load(true); }, [load]);
  useEffect(() => {
    supabase.from("suppliers").select("id,name").order("name").then(({ data }) => setSuppliers((data as Option[]) ?? []));
  }, []);

  const expenseAccounts = useMemo(
    () => accounts.filter(a => a.is_active && ["expense", "cost", "deduction", "non_dre"].includes(a.nature)),
    [accounts],
  );

  const fail = (title: string, e: unknown) => {
    const code = e instanceof FinanceApiException ? e.code : undefined;
    const description = code === "VERSION_CONFLICT" ? "Alguém alterou este custo fixo. Recarreguei a lista; tente de novo."
      : code === "ADJUSTMENT_REQUIRED" ? "Este custo fixo já tem lançamentos: encerre em vez de excluir, e o início não pode mudar."
      : (e as Error).message;
    toast({ title, description, variant: "destructive" });
    if (code === "VERSION_CONFLICT") load();
  };

  const openNew = () => { setEditing(null); setForm({ ...emptyForm, start_month: currentMonth() }); setOpen(true); };
  const openEdit = (r: RecurringCost) => {
    setEditing(r);
    setForm({
      description: r.description, supplier_id: r.supplier_id ?? "", counterparty_label: r.counterparty_label ?? "",
      account_id: r.account_id ?? "", bank_account_id: r.bank_account_id ?? "", amount: showMoney(r.amount),
      due_day: String(r.due_day), frequency: r.frequency, start_month: r.start_month.slice(0, 7), notes: r.notes ?? "",
    });
    setOpen(true);
  };

  const handleSave = async () => {
    const amount = toDecimal(form.amount, 2);
    const day = Number(form.due_day);
    if (!form.description.trim()) { toast({ title: "Informe a descrição", variant: "destructive" }); return; }
    if (!form.supplier_id && !form.counterparty_label.trim()) { toast({ title: "Escolha o fornecedor ou escreva a quem se paga", variant: "destructive" }); return; }
    if (!amount || Number(amount) <= 0) { toast({ title: "Valor inválido", description: "Use um valor como 800,00.", variant: "destructive" }); return; }
    if (!Number.isInteger(day) || day < 1 || day > 31) { toast({ title: "Dia de vencimento entre 1 e 31", variant: "destructive" }); return; }
    if (!/^\d{4}-\d{2}$/.test(form.start_month)) { toast({ title: "Informe o mês de início", variant: "destructive" }); return; }
    const payload: Record<string, unknown> = {
      description: form.description.trim(), supplier_id: form.supplier_id || null,
      counterparty_label: form.supplier_id ? null : form.counterparty_label.trim(),
      account_id: form.account_id || null, bank_account_id: form.bank_account_id || null,
      amount, due_day: day, frequency: form.frequency, notes: form.notes.trim() || null,
    };
    // Início só muda enquanto não há lançamentos (o servidor recusa depois).
    if (!editing || editing.titles === 0) payload.start_month = `${form.start_month}-01`;
    if (editing?.review_required) payload.review_done = true;
    setSaving(true);
    try {
      const res = editing
        ? await financeApiPatch<{ created_titles: number }>(`/recurring-costs/${editing.id}`, { ...payload, expected_version: editing.version })
        : await financeApiCommand<{ created_titles: number }>("/recurring-costs", payload);
      const n = res?.created_titles ?? 0;
      toast({ title: editing ? "Custo fixo atualizado" : "Custo fixo cadastrado", description: n ? `${n} lançamento(s) criado(s) em Contas a pagar.` : undefined });
      setOpen(false);
      load();
    } catch (e) { fail("Não foi possível salvar", e); }
    finally { setSaving(false); }
  };

  const end = async (r: RecurringCost, endMonth: string | null) => {
    try {
      await financeApiPatch(`/recurring-costs/${r.id}`, { end_month: endMonth, expected_version: r.version });
      toast({ title: endMonth ? `Encerrado em ${monthLabel(endMonth)}` : "Custo fixo reativado" });
      load(!endMonth);
    } catch (e) { fail("Não foi possível alterar", e); }
  };
  const remove = async (r: RecurringCost) => {
    try { await financeApiCommand(`/recurring-costs/${r.id}/delete`, { expected_version: r.version }); toast({ title: "Custo fixo excluído" }); load(); }
    catch (e) { fail("Não foi possível excluir", e); }
  };

  const active = rows.filter(r => r.status === "ativo").length;
  const toReview = rows.filter(r => r.review_required).length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white rounded-[2rem] p-6 border border-admin-border/60 shadow-sm relative overflow-hidden">
          <div className="absolute top-0 right-0 p-8 opacity-5"><RefreshCw className="h-24 w-24 text-admin-primary" /></div>
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground mb-1">Custo fixo por mês</p>
          <p className="text-3xl font-black text-admin-primary tracking-tighter" data-testid="recurring-monthly-total">{fmt(Number(monthlyTotal))}</p>
          <p className="text-[10px] font-bold text-muted-foreground/60 uppercase mt-2">Trimestral ÷ 3 · anual ÷ 12</p>
        </div>
        <div className="bg-white rounded-[2rem] p-6 border border-admin-border/60 shadow-sm">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground mb-1">Ativos</p>
          <p className="text-3xl font-black text-admin-primary tracking-tighter">{active}</p>
        </div>
        <div className={`rounded-[2rem] p-6 border shadow-sm ${toReview ? "bg-amber-50 border-amber-200" : "bg-white border-admin-border/60"}`}>
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground mb-1">A revisar</p>
          <p className="text-3xl font-black text-admin-primary tracking-tighter">{toReview}</p>
          {toReview > 0 && <p className="text-[10px] font-bold text-amber-700 mt-2">Vieram dos lançamentos recorrentes antigos e só geram contas depois de conferidos.</p>}
        </div>
      </div>

      <div className="flex justify-between items-center gap-4">
        <p className="text-xs text-muted-foreground max-w-2xl">
          Cadastre uma vez: os lançamentos ficam criados em Contas a pagar até o fim do mês seguinte, como "Previsto" e sem projeto.
          Para mudar o valor de um mês só, ajuste o lançamento daquele mês. Mudar aqui leva junto os lançamentos em aberto do mês atual em diante que ainda não foram conferidos, pagos ou ajustados.
        </p>
        <div className="flex shrink-0 gap-2">
        <Button size="sm" variant="outline" className="h-10 rounded-xl text-xs" disabled={!rows.length} onClick={() => exportExcel("custos-fixos", [{
          title: "Custos fixos", head: ["Descrição", "A quem se paga", "Conta", "Recorrência", "Dia", "Valor", "Início", "Fim", "Próximo vencimento", "Situação", "Lançamentos", "Em aberto"],
          rows: rows.map(r => [r.description, r.supplier_name ?? r.counterparty_label ?? "", r.account_code ? `${r.account_code} ${r.account_name}` : "A verificar",
            FREQUENCY_LABELS[r.frequency], r.due_day, num(r.amount), monthLabel(r.start_month), r.end_month ? monthLabel(r.end_month) : "sem fim", dateLabel(r.next_due),
            r.status === "revisar" ? "A revisar" : r.status === "encerrado" ? "Encerrado" : "Ativo", r.titles, r.open_titles]),
        }])}><Download className="h-4 w-4 mr-1" /> Exportar Excel</Button>
        <Button onClick={openNew} size="sm" className="h-10 px-4 rounded-xl bg-admin-primary text-white hover:bg-admin-primary/90 font-black text-xs uppercase tracking-widest flex items-center gap-2 shrink-0">
          <Plus className="h-4 w-4" /> Novo Custo Fixo
        </Button>
        </div>
      </div>

      <div className="bg-white rounded-[2rem] border border-admin-border/60 shadow-sm overflow-hidden">
        <Table className="w-full text-sm">
          <TableHeader>
            <TableRow className="border-b border-admin-border/60 bg-admin-muted/30">
              <TableHead className={TH}>Descrição</TableHead>
              <TableHead className={TH}>Conta</TableHead>
              <TableHead className={`${TH} text-center`}>Frequência</TableHead>
              <TableHead className={`${TH} text-center`}>Dia</TableHead>
              <TableHead className={`${TH} text-right`}>Valor</TableHead>
              <TableHead className={`${TH} text-center`}>Período</TableHead>
              <TableHead className={`${TH} text-center`}>Próximo vencimento</TableHead>
              <TableHead className={`${TH} text-center`}>Status</TableHead>
              <TableHead className="w-28 p-4" />
            </TableRow>
          </TableHeader>
          <TableBody className="divide-y divide-admin-border/40">
            {loading ? (
              <TableRow><TableCell colSpan={9} className="text-center py-20 opacity-40 font-black text-[10px] uppercase tracking-widest">Carregando custos fixos...</TableCell></TableRow>
            ) : rows.length === 0 ? (
              <TableRow><TableCell colSpan={9} className="text-center py-20 opacity-40 font-black text-[10px] uppercase tracking-widest">Nenhum custo fixo cadastrado.</TableCell></TableRow>
            ) : rows.map(r => (
              <TableRow key={r.id} className={`group hover:bg-admin-muted/50 ${r.status === "encerrado" ? "opacity-50" : ""}`} data-testid={`recurring-row-${r.id}`}>
                <TableCell className="p-4">
                  <div className="flex flex-col">
                    <span className="font-black text-admin-primary tracking-tight">{r.description}</span>
                    <span className="text-[10px] font-bold text-muted-foreground/70">{r.supplier_name ?? r.counterparty_label}</span>
                    {r.review_required && r.notes && <span className="text-[10px] text-amber-700 max-w-[22rem]">{r.notes}</span>}
                  </div>
                </TableCell>
                <TableCell className="p-4 text-[11px] font-bold">{r.account_code ? `${r.account_code} ${r.account_name}` : <span className="text-amber-700">A verificar</span>}</TableCell>
                <TableCell className="p-4 text-center text-[11px] font-bold">{FREQUENCY_LABELS[r.frequency]}</TableCell>
                <TableCell className="p-4 text-center font-black tabular-nums text-admin-primary/60">{r.due_day}</TableCell>
                <TableCell className="p-4 text-right font-black tabular-nums text-admin-primary/80">{fmt(Number(r.amount))}</TableCell>
                <TableCell className="p-4 text-center text-[11px] font-bold">{monthLabel(r.start_month)} → {r.end_month ? monthLabel(r.end_month) : "sem fim"}</TableCell>
                <TableCell className="p-4 text-center text-[11px] font-bold tabular-nums">{dateLabel(r.next_due)}</TableCell>
                <TableCell className="p-4 text-center">
                  {r.status === "revisar" ? (
                    <Badge variant="outline" className="rounded-lg px-2 py-0.5 text-[9px] font-black uppercase bg-amber-50 text-amber-700 border-amber-200"><AlertTriangle className="h-3 w-3 mr-1 inline" />A revisar</Badge>
                  ) : (
                    <Badge variant="outline" className={`rounded-lg px-2 py-0.5 text-[9px] font-black uppercase ${r.status === "ativo" ? "bg-green-50 text-green-700 border-green-100" : "bg-muted text-muted-foreground"}`}>{r.status === "ativo" ? "Ativo" : "Encerrado"}</Badge>
                  )}
                </TableCell>
                <TableCell className="p-4">
                  <div className="flex justify-end gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-all">
                    <Button size="sm" variant="ghost" aria-label={r.review_required ? "Conferir e ativar custo fixo" : "Editar custo fixo"} className="h-8 w-8 rounded-xl bg-admin-muted/40 text-admin-primary" onClick={() => openEdit(r)}><Pencil className="h-4 w-4" /></Button>
                    {r.end_month && !r.review_required ? (
                      <Button size="sm" variant="ghost" aria-label="Reativar custo fixo" className="h-8 w-8 rounded-xl bg-admin-muted/40 text-admin-primary" onClick={() => end(r, null)}><RotateCcw className="h-4 w-4" /></Button>
                    ) : !r.review_required && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button size="sm" variant="ghost" aria-label="Encerrar custo fixo" className="h-8 w-8 rounded-xl bg-admin-muted/40 text-admin-primary"><CalendarX className="h-4 w-4" /></Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent className="rounded-[2rem] border-none shadow-2xl">
                          <AlertDialogHeader>
                            <AlertDialogTitle className="text-xl font-black text-admin-primary uppercase tracking-tight">Encerrar {r.description}?</AlertDialogTitle>
                            <AlertDialogDescription>O último lançamento será o de {monthLabel(`${currentMonth()}-01`)}. Os meses seguintes que ainda estão em aberto são cancelados; o histórico fica.</AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter className="mt-4">
                            <AlertDialogCancel className="rounded-xl font-bold uppercase tracking-widest text-[10px]">Cancelar</AlertDialogCancel>
                            <AlertDialogAction onClick={() => end(r, `${currentMonth()}-01`)} className="bg-admin-primary text-white rounded-xl font-black uppercase tracking-widest text-[10px]">Encerrar</AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                    {r.titles === 0 && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button size="sm" variant="ghost" aria-label="Excluir custo fixo" className="h-8 w-8 rounded-xl bg-destructive/10 text-destructive"><Trash2 className="h-4 w-4" /></Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent className="rounded-[2rem] border-none shadow-2xl">
                          <AlertDialogHeader><AlertDialogTitle className="text-xl font-black text-admin-primary uppercase tracking-tight">Excluir custo fixo?</AlertDialogTitle><AlertDialogDescription>Excluir <strong>{r.description}</strong>. Ele ainda não tem lançamentos.</AlertDialogDescription></AlertDialogHeader>
                          <AlertDialogFooter className="mt-4"><AlertDialogCancel className="rounded-xl font-bold uppercase tracking-widest text-[10px]">Cancelar</AlertDialogCancel><AlertDialogAction onClick={() => remove(r)} className="bg-destructive text-white hover:bg-destructive/90 rounded-xl font-black uppercase tracking-widest text-[10px]">Excluir</AlertDialogAction></AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg rounded-[2rem] border-none shadow-2xl overflow-hidden p-0">
          <div className="bg-admin-primary p-8 text-white relative">
            <div className="absolute top-0 right-0 p-10 opacity-10"><RefreshCw className="h-24 w-24" /></div>
            <DialogHeader><DialogTitle className="text-2xl font-black uppercase tracking-tight">{editing?.review_required ? "Conferir Custo Fixo" : editing ? "Editar Custo Fixo" : "Novo Custo Fixo"}</DialogTitle></DialogHeader>
          </div>
          <div className="p-8 space-y-5 max-h-[70vh] overflow-y-auto">
            {editing?.review_required && (
              <p className="text-xs font-bold text-amber-700 bg-amber-50 rounded-2xl p-3">Veio de um lançamento recorrente antigo. Confira valor, dia, fornecedor e conta; ao salvar, ele passa a gerar os lançamentos.</p>
            )}
            <div className="space-y-2"><Label htmlFor="rc-desc" className={LABEL}>Descrição *</Label><Input id="rc-desc" className={INPUT} placeholder="Ex: Contabilidade" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></div>
            <div className="space-y-2"><Label className={LABEL}>Fornecedor</Label>
              <Select value={form.supplier_id || "none"} onValueChange={v => setForm({ ...form, supplier_id: v === "none" ? "" : v })}>
                <SelectTrigger aria-label="Fornecedor" className={INPUT}><SelectValue /></SelectTrigger>
                <SelectContent className="rounded-2xl border-none shadow-xl max-h-72">
                  <SelectItem value="none">Sem cadastro (escrever abaixo)</SelectItem>
                  {suppliers.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {!form.supplier_id && (
              <div className="space-y-2"><Label htmlFor="rc-cp" className={LABEL}>A quem se paga *</Label><Input id="rc-cp" className={INPUT} placeholder="Ex: Receita Federal (INSS)" value={form.counterparty_label} onChange={e => setForm({ ...form, counterparty_label: e.target.value })} /></div>
            )}
            <div className="space-y-2"><Label className={LABEL}>Conta do plano</Label>
              <Select value={form.account_id || "none"} onValueChange={v => setForm({ ...form, account_id: v === "none" ? "" : v })}>
                <SelectTrigger aria-label="Conta do plano" className={INPUT}><SelectValue /></SelectTrigger>
                <SelectContent className="rounded-2xl border-none shadow-xl max-h-72">
                  <SelectItem value="none">A verificar</SelectItem>
                  {expenseAccounts.map(a => <SelectItem key={a.id} value={a.id}>{a.code} {a.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2"><Label htmlFor="rc-amount" className={LABEL}>Valor (R$) *</Label><Input id="rc-amount" inputMode="decimal" className={`${INPUT} font-mono`} placeholder="800,00" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} /></div>
              <div className="space-y-2"><Label htmlFor="rc-day" className={LABEL}>Dia de vencimento *</Label><Input id="rc-day" inputMode="numeric" className={`${INPUT} font-mono`} placeholder="10" value={form.due_day} onChange={e => setForm({ ...form, due_day: e.target.value })} /></div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2"><Label className={LABEL}>Frequência</Label>
                <Select value={form.frequency} onValueChange={v => setForm({ ...form, frequency: v as RecurringCost["frequency"] })}>
                  <SelectTrigger aria-label="Frequência" className={INPUT}><SelectValue /></SelectTrigger>
                  <SelectContent className="rounded-2xl border-none shadow-xl">
                    {(Object.keys(FREQUENCY_LABELS) as RecurringCost["frequency"][]).map(f => <SelectItem key={f} value={f}>{FREQUENCY_LABELS[f]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2"><Label htmlFor="rc-start" className={LABEL}>Primeiro mês</Label>
                <Input id="rc-start" type="month" className={`${INPUT} font-mono`} disabled={!!editing && editing.titles > 0} value={form.start_month} onChange={e => setForm({ ...form, start_month: e.target.value })} />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">Dia 31 em mês curto vence no último dia do mês. Primeiro mês no passado cria os meses que faltam.</p>
            <div className="space-y-2"><Label className={LABEL}>Conta bancária de pagamento</Label>
              <Select value={form.bank_account_id || "none"} onValueChange={v => setForm({ ...form, bank_account_id: v === "none" ? "" : v })}>
                <SelectTrigger aria-label="Conta bancária de pagamento" className={INPUT}><SelectValue /></SelectTrigger>
                <SelectContent className="rounded-2xl border-none shadow-xl">
                  <SelectItem value="none">A definir na baixa</SelectItem>
                  {bankAccounts.map(b => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2"><Label htmlFor="rc-notes" className={LABEL}>Observação</Label><Textarea id="rc-notes" className="bg-admin-muted/40 border-none rounded-2xl" rows={2} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></div>
            <Button onClick={handleSave} disabled={saving} className="w-full h-12 rounded-xl bg-admin-primary text-white font-black uppercase tracking-widest text-[10px]">
              {saving ? "Salvando..." : editing?.review_required ? "Conferido — ativar" : editing ? "Atualizar Custo Fixo" : "Cadastrar Custo Fixo"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
