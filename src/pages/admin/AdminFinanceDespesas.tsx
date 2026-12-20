import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useFinanceRole } from "@/hooks/useFinanceRole";
import { financeApiCommand, financeApiPatch, FinanceApiException } from "@/lib/financeApi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Plus, Pencil, Ban, Receipt, ArrowDownCircle, Clock, Search, Filter, Wallet } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { fmt } from "./finance/financeCalcs";
import { isOpenTransaction, openAmount, paidAmount } from "./finance/financeReporting";
import { dateBr, monthBr, todaySp } from "./finance/payables";
import { SmartTh, useSmartFilters } from "@/components/admin/SmartTableHead";
import { motion } from "framer-motion";

const db = supabase as any;
const paymentMethodLabels: Record<string, string> = { pix: "PIX", boleto: "Boleto", cartao: "Cartão", transferencia: "Transferência", dinheiro: "Dinheiro" };

const statusBadge: Record<string, string> = {
  partial: "bg-blue-100 text-blue-800 border-blue-200",
  pending: "bg-yellow-100 text-yellow-800 border-yellow-200",
  paid: "bg-green-100 text-green-800 border-green-200",
  overdue: "bg-red-100 text-red-800 border-red-200",
  cancelled: "bg-muted text-muted-foreground border-border",
  canceled: "bg-muted text-muted-foreground border-border",
};
const statusLabels: Record<string, string> = { partial: "Parcial", pending: "Pendente", paid: "Pago", overdue: "Vencido", cancelled: "Cancelado", canceled: "Cancelado" };
const typeLabels: Record<string, string> = { payable: "Despesa", commission_out: "Comissão" };

export default function AdminFinanceDespesas() {
  // Contabilidade só lê e exporta (decisão #18); o servidor já recusa, aqui só some o botão.
  const readOnly = useFinanceRole().role === "contabilidade";
  const { toast } = useToast();
  const [transactions, setTransactions] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [bankAccounts, setBankAccounts] = useState<any[]>([]);
  const [proposals, setProposals] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [sellers, setSellers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterFrom, setFilterFrom] = useState(format(new Date(new Date().getFullYear(), 0, 1), "yyyy-MM-dd"));
  const [filterTo, setFilterTo] = useState(format(new Date(), "yyyy-MM-dd"));

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    type: "payable", description: "", amount: 0, due_date: format(new Date(), "yyyy-MM-dd"),
    competence_date: "", account_id: "", proposal_id: "", supplier_id: "", seller_id: "", counterparty_label: "", invoice_number: "", notes: "",
  });
  const [saving, setSaving] = useState(false);

  const [editing, setEditing] = useState<any | null>(null);
  const [editForm, setEditForm] = useState({ invoice_number: "", competence_date: "", account_id: "", notes: "" });

  const [settling, setSettling] = useState<any | null>(null);
  const [settleForm, setSettleForm] = useState({ amount: "0", effective_date: format(new Date(), "yyyy-MM-dd"), bank_account_id: "", payment_method: "pix", reference: "" });

  const [cancelling, setCancelling] = useState<any | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  const smartFilters = useSmartFilters();

  const fetchAll = useCallback(async () => {
    setLoading(true);
    const results = await Promise.all([
      db.from("financial_transactions").select("*, settlements:finance_settlements!finance_settlements_transaction_id_fkey(amount, kind)")
        .in("type", ["payable", "commission_out"])
        .gte("due_date", filterFrom).lte("due_date", filterTo)
        .order("due_date", { ascending: false }),
      db.from("chart_of_accounts").select("id, code, name, type").eq("is_active", true).order("code"),
      db.from("bank_accounts").select("id, name, bank, account_number").eq("is_active", true).order("name"),
      db.from("sellers").select("id, name").eq("is_active", true).order("name"),
      db.from("proposals").select("id, title, code").order("created_at", { ascending: false }),
      db.from("suppliers").select("id, name").eq("is_active", true).order("name"),
    ]);
    const error = results.find(result => result.error)?.error;
    if (error) {
      toast({ title: "Falha ao carregar lançamentos", description: error.message, variant: "destructive" });
      setLoading(false);
      return;
    }
    const [{ data: txs }, { data: accs }, { data: banks }, { data: sls }, { data: props }, { data: sups }] = results;
    setTransactions((txs || []).filter((t: any) => filterStatus === "all" || t.status === filterStatus));
    setAccounts(accs || []);
    setBankAccounts(banks || []);
    setSellers(sls || []);
    setProposals(props || []);
    setSuppliers(sups || []);
    setLoading(false);
  }, [filterStatus, filterFrom, filterTo]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const resetCreateForm = () => setCreateForm({ type: "payable", description: "", amount: 0, due_date: format(new Date(), "yyyy-MM-dd"), competence_date: "", account_id: "", proposal_id: "", supplier_id: "", seller_id: "", counterparty_label: "", invoice_number: "", notes: "" });
  const openNew = () => { resetCreateForm(); setCreateOpen(true); };

  const handleCreate = async () => {
    if (!createForm.description.trim() || createForm.amount <= 0) {
      toast({ title: "Preencha descrição e valor", variant: "destructive" });
      return;
    }
    if (!createForm.supplier_id && !createForm.counterparty_label.trim()) {
      toast({ title: "Informe a contraparte", description: "Escolha um fornecedor ou preencha o campo de contraparte.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await financeApiCommand("/transactions", {
        type: createForm.type,
        description: createForm.description,
        amount: createForm.amount.toFixed(2),
        due_date: createForm.due_date,
        competence_date: createForm.competence_date || undefined,
        account_id: createForm.account_id || undefined,
        proposal_id: createForm.proposal_id || undefined,
        supplier_id: createForm.supplier_id || undefined,
        seller_id: createForm.seller_id || undefined,
        counterparty_label: !createForm.supplier_id ? createForm.counterparty_label.trim() : undefined,
        invoice_number: createForm.invoice_number || undefined,
        notes: createForm.notes || undefined,
      });
      toast({ title: "Despesa criada" });
      setCreateOpen(false);
      fetchAll();
    } catch (error) {
      toast({ title: "Erro ao criar despesa", description: error instanceof FinanceApiException ? error.message : String(error), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (tx: any) => { setEditing(tx); setEditForm({ invoice_number: tx.invoice_number || "", competence_date: tx.competence_date || "", account_id: tx.account_id || "", notes: tx.notes || "" }); };
  const handleSaveEdit = async () => {
    if (!editing) return;
    try {
      await financeApiPatch(`/transactions/${editing.id}`, { ...editForm, competence_date: editForm.competence_date || undefined, account_id: editForm.account_id || undefined, expected_version: editing.finance_version });
      toast({ title: "Detalhes atualizados" });
      setEditing(null);
      fetchAll();
    } catch (error) {
      toast({ title: "Não foi possível atualizar", description: error instanceof FinanceApiException ? error.message : String(error), variant: "destructive" });
    }
  };

  const openSettle = (tx: any) => { setSettling(tx); setSettleForm({ amount: openAmount(tx).toFixed(2), effective_date: format(new Date(), "yyyy-MM-dd"), bank_account_id: "", payment_method: "pix", reference: "" }); };
  const handleSettle = async () => {
    if (!settling) return;
    if (!settleForm.bank_account_id) { toast({ title: "Escolha a conta bancária do pagamento", variant: "destructive" }); return; }
    try {
      await financeApiCommand(`/transactions/${settling.id}/settlements`, {
        expected_version: settling.finance_version,
        amount: Number(settleForm.amount).toFixed(2),
        effective_date: settleForm.effective_date,
        bank_account_id: settleForm.bank_account_id,
        payment_method: settleForm.payment_method,
        reference: settleForm.reference || undefined,
      });
      toast({ title: "Pagamento registrado" });
      setSettling(null);
      fetchAll();
    } catch (error) {
      const description = error instanceof FinanceApiException && error.code === "INVALID_REQUEST"
        ? "O valor informado não pode passar do saldo em aberto deste lançamento."
        : error instanceof FinanceApiException ? error.message : String(error);
      toast({ title: "Não foi possível registrar o pagamento", description, variant: "destructive" });
    }
  };

  const handleCancel = async () => {
    if (!cancelling || !cancelReason.trim()) return;
    try {
      await financeApiCommand(`/transactions/${cancelling.id}/adjustments`, { expected_version: cancelling.finance_version, cancel: true, reason: cancelReason.trim() });
      toast({ title: "Lançamento cancelado" });
      setCancelling(null);
      setCancelReason("");
      fetchAll();
    } catch (error) {
      const description = error instanceof FinanceApiException && error.code === "ADJUSTMENT_REQUIRED"
        ? "Este lançamento já tem pagamento ou conciliação registrada — não pode mais ser cancelado por aqui."
        : error instanceof FinanceApiException ? error.message : String(error);
      toast({ title: "Não foi possível cancelar", description, variant: "destructive" });
    }
  };

  const getAccountLabel = (tx: any) => {
    const acc = accounts.find((a: any) => a.id === tx.account_id);
    return acc ? `${acc.code} ${acc.name}` : "—";
  };
  const getBankAccountLabel = (tx: any) => {
    const bank = bankAccounts.find((account: any) => account.id === tx.bank_account_id);
    return bank ? `${bank.name}${bank.bank ? ` — ${bank.bank}` : ""}` : "Não informada";
  };
  const getSupplierLabel = (tx: any) => suppliers.find((s: any) => s.id === tx.supplier_id)?.name || tx.counterparty_label || "Não informado";
  const filteredTxs = smartFilters.applyFilters(transactions);

  const totalPago = transactions.reduce((s: number, t: any) => s + paidAmount(t), 0);
  const totalPendente = transactions.reduce((s: number, t: any) => s + openAmount(t), 0);

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="p-4 md:p-8 space-y-8 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-6">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-destructive/10"><Receipt className="h-6 w-6 text-destructive" /></div>
            <h1 className="text-3xl font-black tracking-tight text-admin-primary">Despesas</h1>
          </div>
          <p className="text-muted-foreground text-sm font-medium ml-14">Controle de saídas e custos</p>
        </div>
        {!readOnly && (
        <Button size="lg" onClick={openNew} className="rounded-2xl shadow-lg shadow-destructive/20 bg-destructive hover:bg-destructive/90 transition-all active:scale-95">
          <Plus className="h-5 w-5 mr-2" /> Nova Despesa
        </Button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <motion.div whileHover={{ y: -4 }} className="bg-white rounded-[2rem] p-6 border border-admin-border/60 shadow-sm relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-8 opacity-5 group-hover:opacity-10 transition-opacity"><ArrowDownCircle className="h-24 w-24 text-destructive" /></div>
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground mb-1">Total Pago</p>
          <p className="text-3xl font-black text-destructive tracking-tight">{fmt(totalPago)}</p>
        </motion.div>
        <motion.div whileHover={{ y: -4 }} className="bg-white rounded-[2rem] p-6 border border-admin-border/60 shadow-sm relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-8 opacity-5 group-hover:opacity-10 transition-opacity"><Clock className="h-24 w-24 text-yellow-600" /></div>
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground mb-1">Pendente</p>
          <p className="text-3xl font-black text-yellow-600 tracking-tight">{fmt(totalPendente)}</p>
        </motion.div>
      </div>

      <div className="rounded-2xl border border-admin-border/40 bg-admin-muted/20 p-4 text-xs text-muted-foreground">
        Custos fixos recorrentes (contador, pró-labore, INSS, sistemas…) se cadastram uma vez em Configurações Financeiras → Custos Fixos: os lançamentos de cada mês são criados sozinhos, até o fim do mês seguinte.
      </div>

      <div className="flex flex-col sm:flex-row gap-4 items-center bg-white/50 backdrop-blur-sm p-2 rounded-[2rem] border border-admin-border/40">
        <div className="relative flex-1 w-full">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Filtrar despesas..." className="pl-11 h-12 bg-transparent border-none focus-visible:ring-0 text-base" value={smartFilters.search} onChange={(e) => smartFilters.setSearch(e.target.value)} />
        </div>
        <div className="flex items-center gap-2 pr-2">
          <Select value={filterStatus} onValueChange={setFilterStatus}>
            <SelectTrigger className="h-10 border-none bg-admin-muted/40 rounded-xl min-w-[120px] font-bold text-xs uppercase tracking-wider">
              <Filter className="h-3 w-3 mr-2 opacity-40" /><SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-2xl border-none shadow-xl">
              <SelectItem value="all">Todos</SelectItem>
              <SelectItem value="pending">Pendente</SelectItem>
              <SelectItem value="partial">Parcial</SelectItem>
              <SelectItem value="paid">Pago</SelectItem>
              <SelectItem value="overdue">Vencido</SelectItem>
              <SelectItem value="cancelled">Cancelado</SelectItem>
            </SelectContent>
          </Select>
          <DatePicker size="sm" className="h-10 rounded-xl border-none bg-admin-muted/40 font-bold text-xs" value={filterFrom} onChange={setFilterFrom} />
          <span className="text-[10px] font-black text-muted-foreground/40 uppercase">Até</span>
          <DatePicker size="sm" className="h-10 rounded-xl border-none bg-admin-muted/40 font-bold text-xs" value={filterTo} onChange={setFilterTo} />
        </div>
      </div>

      <div className="bg-white rounded-[2rem] border border-admin-border/60 shadow-sm overflow-hidden relative">
        <div className="overflow-x-auto">
          <Table className="w-full text-sm border-collapse">
            <TableHeader>
              <TableRow className="border-b border-admin-border/60 bg-admin-muted/30 hover:bg-transparent">
                <SmartTh label="Vencimento" sortKey="due_date" filterState={smartFilters} data={transactions} className="text-admin-primary/40 font-black uppercase tracking-widest text-[10px]" />
                <SmartTh label="Tipo" sortKey="type" filterState={smartFilters} data={transactions} labelMap={typeLabels} className="text-admin-primary/40 font-black uppercase tracking-widest text-[10px]" />
                <SmartTh label="Descrição" sortKey="description" filterState={smartFilters} data={transactions} className="text-admin-primary/40 font-black uppercase tracking-widest text-[10px]" />
                <SmartTh label="Conta" sortKey="account" filterState={smartFilters} data={transactions} valueExtractor={(r: any) => getAccountLabel(r)} className="text-admin-primary/40 font-black uppercase tracking-widest text-[10px]" />
                <SmartTh label="Valor" sortKey="amount" filterState={smartFilters} data={transactions} className="text-admin-primary/40 font-black uppercase tracking-widest text-[10px] text-right" />
                <SmartTh label="Status" sortKey="status" filterState={smartFilters} data={transactions} labelMap={statusLabels} className="text-admin-primary/40 font-black uppercase tracking-widest text-[10px] text-center" />
                <th className="p-4 w-32" />
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-admin-border/40">
              {loading ? (
                <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-20 font-black uppercase tracking-widest text-[10px] opacity-40">Carregando...</TableCell></TableRow>
              ) : filteredTxs.length === 0 ? (
                <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-20 font-black uppercase tracking-widest text-[10px] opacity-40">Nenhuma despesa encontrada</TableCell></TableRow>
              ) : filteredTxs.map((tx: any) => {
                const open = openAmount(tx);
                const cancellable = tx.status === "pending" && open === Number(tx.amount);
                return (
                  <TableRow key={tx.id} className="group transition-all duration-300 hover:bg-admin-muted/50">
                    <TableCell className="p-4 font-bold text-admin-primary tabular-nums">{dateBr(tx.due_date)}</TableCell>
                    <TableCell className="p-4">
                      <span className={`text-[10px] font-black uppercase tracking-wider ${tx.type === "commission_out" ? "text-purple-600" : "text-destructive"}`}>{typeLabels[tx.type]}</span>
                    </TableCell>
                    <TableCell className="p-4 text-muted-foreground font-medium min-w-[220px]">
                      <div>{tx.description}</div>
                      <div className="mt-1 text-xs space-y-1">
                        <div>Conta financeira: {getBankAccountLabel(tx)}</div>
                        <div>Fornecedor: {getSupplierLabel(tx)}</div>
                        <div>NF: {tx.invoice_number || "Não informada"}</div>
                        <div>Competência: {tx.competence_date ? monthBr(tx.competence_date) : "Não informada"}</div>
                        {tx.status === "paid" && paidAmount(tx) !== Number(tx.amount) && <div className="font-bold text-admin-primary">Realizado: {fmt(paidAmount(tx))}</div>}
                        {tx.status === "partial" && <div className="font-bold text-admin-primary">Saldo em aberto: {fmt(open)}</div>}
                      </div>
                    </TableCell>
                    <TableCell className="p-4 text-[11px] font-mono text-muted-foreground/60">{getAccountLabel(tx)}</TableCell>
                    <TableCell className="p-4 text-right font-black text-destructive tabular-nums text-base">{fmt(Number(tx.amount))}</TableCell>
                    <TableCell className="p-4 text-center">
                      <Badge variant="outline" className={`rounded-lg border px-2 py-0.5 text-[9px] font-black uppercase tracking-wider ${statusBadge[tx.status]}`}>{statusLabels[tx.status]}</Badge>
                    </TableCell>
                    <TableCell className="p-4">
                      {!readOnly && (
                      <div className="flex gap-1 justify-end opacity-0 group-hover:opacity-100 transition-opacity">
                        {open > 0 && tx.status !== "cancelled" && tx.status !== "canceled" && (
                          <Button size="sm" variant="ghost" className="h-8 px-2 rounded-xl bg-green-50 text-green-600 hover:bg-green-600 hover:text-white transition-all font-bold text-[9px] uppercase tracking-wider" onClick={() => openSettle(tx)}>
                            <Wallet className="h-3.5 w-3.5 mr-1" /> Pagar
                          </Button>
                        )}
                        <Button size="icon" variant="ghost" className="h-8 w-8 rounded-xl hover:bg-admin-primary/10 hover:text-admin-primary" onClick={() => openEdit(tx)}><Pencil className="h-4 w-4" /></Button>
                        {cancellable && (
                          <Button size="icon" variant="ghost" className="h-8 w-8 rounded-xl text-destructive hover:bg-destructive/10" onClick={() => setCancelling(tx)}><Ban className="h-4 w-4" /></Button>
                        )}
                      </div>)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Create */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto rounded-[2rem] border-none shadow-2xl">
          <DialogHeader><DialogTitle className="flex items-center gap-3 text-2xl font-black text-admin-primary"><Plus className="h-5 w-5" /> Nova Despesa</DialogTitle></DialogHeader>
          <div className="space-y-6 pt-4">
            <div className="space-y-2">
              <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground/60 ml-1">Tipo</Label>
              <Select value={createForm.type} onValueChange={v => setCreateForm({ ...createForm, type: v })}>
                <SelectTrigger className="h-12 rounded-xl bg-admin-muted/50 border-none font-bold text-xs"><SelectValue /></SelectTrigger>
                <SelectContent className="rounded-xl border-none shadow-xl">
                  <SelectItem value="payable">A Pagar</SelectItem>
                  <SelectItem value="commission_out">Comissão a Pagar</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground/60 ml-1">Descrição *</Label>
              <Input className="h-12 rounded-xl bg-admin-muted/50 border-none" value={createForm.description} onChange={e => setCreateForm({ ...createForm, description: e.target.value })} placeholder="Ex: Aluguel Escritório" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-destructive/60 ml-1">Valor (R$) *</Label>
                <Input className="h-11 rounded-xl bg-admin-muted/50 border-none font-black tabular-nums" type="number" step="0.01" min={0} value={createForm.amount} onChange={e => setCreateForm({ ...createForm, amount: parseFloat(e.target.value) || 0 })} />
              </div>
              <div className="space-y-2">
                <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-destructive/60 ml-1">Vencimento *</Label>
                <DatePicker size="sm" className="h-11 rounded-xl bg-admin-muted/50 border-none text-xs font-bold" value={createForm.due_date} onChange={v => setCreateForm({ ...createForm, due_date: v })} />
              </div>
            </div>
            <div className="space-y-2">
              <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground/60 ml-1">Fornecedor</Label>
              <Select value={createForm.supplier_id || "none"} onValueChange={v => setCreateForm({ ...createForm, supplier_id: v === "none" ? "" : v })}>
                <SelectTrigger className="h-11 rounded-xl bg-admin-muted/50 border-none text-xs font-bold"><SelectValue placeholder="Selecionar..." /></SelectTrigger>
                <SelectContent className="rounded-xl border-none shadow-xl max-h-[250px]"><SelectItem value="none">Nenhum</SelectItem>{suppliers.map((s: any) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {!createForm.supplier_id && (
              <div className="space-y-2">
                <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground/60 ml-1">Contraparte (quem recebe) *</Label>
                <Input className="h-11 rounded-xl bg-admin-muted/50 border-none text-xs font-bold" value={createForm.counterparty_label} onChange={e => setCreateForm({ ...createForm, counterparty_label: e.target.value })} placeholder="Nome de quem está sendo pago" />
              </div>
            )}
            <div className="space-y-2">
              <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground/60 ml-1">Proposta vinculada</Label>
              <Select value={createForm.proposal_id || "none"} onValueChange={v => setCreateForm({ ...createForm, proposal_id: v === "none" ? "" : v })}>
                <SelectTrigger className="h-11 rounded-xl bg-admin-muted/50 border-none text-xs font-bold"><SelectValue placeholder="Selecionar..." /></SelectTrigger>
                <SelectContent className="rounded-xl border-none shadow-xl max-h-[250px]"><SelectItem value="none">Sem vínculo</SelectItem>{proposals.map((p: any) => <SelectItem key={p.id} value={p.id}>{p.code || p.title}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground/60 ml-1">Conta contábil</Label>
                <Select value={createForm.account_id || "none"} onValueChange={v => setCreateForm({ ...createForm, account_id: v === "none" ? "" : v })}>
                  <SelectTrigger className="h-11 rounded-xl bg-admin-muted/50 border-none text-xs font-bold"><SelectValue placeholder="Selecionar..." /></SelectTrigger>
                  <SelectContent className="rounded-xl border-none shadow-xl"><SelectItem value="none">Nenhuma</SelectItem>{accounts.map((a: any) => <SelectItem key={a.id} value={a.id}>{a.code} — {a.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground/60 ml-1">Vendedor (se comissão)</Label>
                <Select value={createForm.seller_id || "none"} onValueChange={v => setCreateForm({ ...createForm, seller_id: v === "none" ? "" : v })}>
                  <SelectTrigger className="h-11 rounded-xl bg-admin-muted/50 border-none text-xs font-bold"><SelectValue placeholder="Selecionar..." /></SelectTrigger>
                  <SelectContent className="rounded-xl border-none shadow-xl"><SelectItem value="none">Nenhum</SelectItem>{sellers.map((s: any) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground/60 ml-1">Observações</Label>
              <Textarea className="rounded-2xl bg-admin-muted/50 border-none p-4 min-h-[80px]" rows={2} value={createForm.notes} onChange={e => setCreateForm({ ...createForm, notes: e.target.value })} />
            </div>
            <DialogFooter className="pt-4 border-t border-admin-border/40">
              <Button variant="ghost" onClick={() => setCreateOpen(false)} className="rounded-xl font-bold">Cancelar</Button>
              <Button onClick={handleCreate} disabled={saving} className="rounded-xl bg-destructive text-white hover:bg-destructive/90 px-8 font-black shadow-lg shadow-destructive/20">{saving ? "Criando..." : "Criar Despesa"}</Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit (limited fields) */}
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent className="sm:max-w-md rounded-[2rem] border-none shadow-2xl">
          <DialogHeader><DialogTitle className="text-2xl font-black text-admin-primary">Editar detalhes</DialogTitle></DialogHeader>
          <div className="space-y-4 pt-2">
            <p className="text-xs text-muted-foreground">Valor, vencimento e status não são editáveis diretamente — eles vêm do pagamento registrado. Para corrigir um valor, cancele e lance de novo; para registrar o pagamento, use "Pagar".</p>
            <div className="space-y-2"><Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60">Nota Fiscal</Label><Input className="h-11 rounded-xl bg-admin-muted/50 border-none" value={editForm.invoice_number} onChange={e => setEditForm({ ...editForm, invoice_number: e.target.value })} /></div>
            <div className="space-y-2"><Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60">Competência</Label><DatePicker size="sm" className="h-11 rounded-xl bg-admin-muted/50 border-none text-xs font-bold" value={editForm.competence_date} onChange={v => setEditForm({ ...editForm, competence_date: v })} /></div>
            <div className="space-y-2">
              <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60">Conta contábil</Label>
              <Select value={editForm.account_id || "none"} onValueChange={v => setEditForm({ ...editForm, account_id: v === "none" ? "" : v })}>
                <SelectTrigger className="h-11 rounded-xl bg-admin-muted/50 border-none text-xs font-bold"><SelectValue /></SelectTrigger>
                <SelectContent className="rounded-xl border-none shadow-xl"><SelectItem value="none">Nenhuma</SelectItem>{accounts.map((a: any) => <SelectItem key={a.id} value={a.id}>{a.code} — {a.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2"><Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60">Observações</Label><Textarea className="rounded-2xl bg-admin-muted/50 border-none p-4" rows={2} value={editForm.notes} onChange={e => setEditForm({ ...editForm, notes: e.target.value })} /></div>
            <DialogFooter className="pt-4 border-t border-admin-border/40">
              <Button variant="ghost" onClick={() => setEditing(null)} className="rounded-xl font-bold">Cancelar</Button>
              <Button onClick={handleSaveEdit} className="rounded-xl bg-admin-primary text-white px-8 font-black">Salvar</Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Settle */}
      <Dialog open={!!settling} onOpenChange={(v) => !v && setSettling(null)}>
        <DialogContent className="sm:max-w-md rounded-[2rem] border-none shadow-2xl">
          <DialogHeader><DialogTitle className="text-2xl font-black text-admin-primary">Registrar pagamento</DialogTitle></DialogHeader>
          {settling && (
            <div className="space-y-4 pt-2">
              <p className="text-sm text-muted-foreground">{settling.description} — saldo em aberto <strong>{fmt(openAmount(settling))}</strong></p>
              <div className="space-y-2"><Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60">Valor pago *</Label><Input type="number" step="0.01" min={0} className="h-11 rounded-xl bg-admin-muted/50 border-none font-black tabular-nums" value={settleForm.amount} onChange={e => setSettleForm({ ...settleForm, amount: e.target.value })} /></div>
              <div className="space-y-2"><Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60">Data do pagamento *</Label><DatePicker size="sm" className="h-11 rounded-xl bg-admin-muted/50 border-none text-xs font-bold" value={settleForm.effective_date} onChange={v => setSettleForm({ ...settleForm, effective_date: v })} /></div>
              <div className="space-y-2">
                <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60">Conta bancária *</Label>
                <Select value={settleForm.bank_account_id} onValueChange={v => setSettleForm({ ...settleForm, bank_account_id: v })}>
                  <SelectTrigger className="h-11 rounded-xl bg-admin-muted/50 border-none text-xs font-bold"><SelectValue placeholder="Selecionar..." /></SelectTrigger>
                  <SelectContent className="rounded-xl border-none shadow-xl">{bankAccounts.map((b: any) => <SelectItem key={b.id} value={b.id}>{b.name}{b.bank ? ` — ${b.bank}` : ""}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60">Forma de pagamento *</Label>
                <Select value={settleForm.payment_method} onValueChange={v => setSettleForm({ ...settleForm, payment_method: v })}>
                  <SelectTrigger className="h-11 rounded-xl bg-admin-muted/50 border-none text-xs font-bold"><SelectValue /></SelectTrigger>
                  <SelectContent className="rounded-xl border-none shadow-xl">{Object.entries(paymentMethodLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-2"><Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60">Referência</Label><Input className="h-11 rounded-xl bg-admin-muted/50 border-none" value={settleForm.reference} onChange={e => setSettleForm({ ...settleForm, reference: e.target.value })} placeholder="Nº do comprovante, opcional" /></div>
              <DialogFooter className="pt-4 border-t border-admin-border/40">
                <Button variant="ghost" onClick={() => setSettling(null)} className="rounded-xl font-bold">Cancelar</Button>
                <Button onClick={handleSettle} className="rounded-xl bg-green-600 text-white hover:bg-green-700 px-8 font-black">Confirmar pagamento</Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Cancel */}
      <Dialog open={!!cancelling} onOpenChange={(v) => !v && setCancelling(null)}>
        <DialogContent className="sm:max-w-md rounded-[2rem] border-none shadow-2xl">
          <DialogHeader><DialogTitle className="text-2xl font-black text-destructive">Cancelar lançamento?</DialogTitle></DialogHeader>
          {cancelling && (
            <div className="space-y-4 pt-2">
              <p className="text-sm text-muted-foreground">{cancelling.description} — {fmt(Number(cancelling.amount))}. Só é possível cancelar enquanto não houver pagamento registrado.</p>
              <div className="space-y-2"><Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60">Motivo *</Label><Textarea className="rounded-2xl bg-admin-muted/50 border-none p-4" rows={2} value={cancelReason} onChange={e => setCancelReason(e.target.value)} /></div>
              <DialogFooter className="pt-4 border-t border-admin-border/40">
                <Button variant="ghost" onClick={() => setCancelling(null)} className="rounded-xl font-bold">Voltar</Button>
                <Button onClick={handleCancel} disabled={!cancelReason.trim()} className="rounded-xl bg-destructive text-white hover:bg-destructive/90 px-8 font-black">Confirmar cancelamento</Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
