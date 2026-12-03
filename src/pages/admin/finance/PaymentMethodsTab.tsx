// Formas de pagamento com taxas (System Prompt §5.14 item 7.2, decisão #7).
// Taxas são parâmetros: vazio = "a verificar", nunca preenchido por suposição.
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { CreditCard, Pencil, Plus, Power, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { financeApiCommand, financeApiGet, financeApiPatch, FinanceApiException } from "@/lib/financeApi";

export type PaymentMethod = {
  id: string; name: string; fee_percent: string | null; fee_fixed: string | null;
  installment_fees: Record<string, string>; settlement_days: number | null;
  fee_payer: "atmos" | "client" | null; bank_account_id: string | null; notes: string | null;
  is_active: boolean; version: number;
};
type BankOption = { id: string; name: string };

const INSTALLMENTS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];
const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground ml-1";
const INPUT = "h-12 bg-admin-muted/40 border-none rounded-2xl font-bold";
const TH = "text-admin-primary/40 font-black uppercase tracking-widest text-[10px] p-4";

const emptyForm = {
  name: "", fee_percent: "", fee_fixed: "", installment_fees: {} as Record<string, string>,
  settlement_days: "", fee_payer: "", bank_account_id: "", notes: "", is_active: true,
};

/** "4,99" ou "4.99" → "4.99"; vazio → null; inválido → undefined. */
export function toDecimal(raw: string, maxDecimals: number): string | null | undefined {
  const v = raw.trim().replace(/\s/g, "");
  if (!v) return null;
  const normalized = v.includes(",") ? v.replace(/\./g, "").replace(",", ".") : v;
  return new RegExp(`^\\d{1,10}(\\.\\d{1,${maxDecimals}})?$`).test(normalized) ? normalized : undefined;
}
const show = (v: string | null) => (v === null || v === undefined ? "" : String(Number(v)).replace(".", ","));
const pct = (v: string | null) => (v === null || v === undefined ? "A verificar" : `${show(v)}%`);

export default function PaymentMethodsTab({ bankAccounts }: { bankAccounts: BankOption[] }) {
  const { toast } = useToast();
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<PaymentMethod | null>(null);
  const [form, setForm] = useState(emptyForm);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await financeApiGet<{ rows: PaymentMethod[] }>("/payment-methods");
      setMethods(res.rows ?? []);
    } catch (e) {
      toast({ title: "Erro ao carregar formas de pagamento", description: (e as Error).message, variant: "destructive" });
    } finally { setLoading(false); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const fail = (title: string, e: unknown) => {
    const code = e instanceof FinanceApiException ? e.code : undefined;
    toast({
      title,
      description: code === "VERSION_CONFLICT" ? "Alguém alterou esta forma de pagamento. Recarreguei a lista; tente de novo." : (e as Error).message,
      variant: "destructive",
    });
    if (code === "VERSION_CONFLICT") load();
  };

  const openNew = () => { setEditing(null); setForm({ ...emptyForm, installment_fees: {} }); setOpen(true); };
  const openEdit = (m: PaymentMethod) => {
    setEditing(m);
    setForm({
      name: m.name, fee_percent: show(m.fee_percent), fee_fixed: show(m.fee_fixed),
      installment_fees: Object.fromEntries(Object.entries(m.installment_fees ?? {}).map(([k, v]) => [k, show(v)])),
      settlement_days: m.settlement_days === null ? "" : String(m.settlement_days), fee_payer: m.fee_payer ?? "",
      bank_account_id: m.bank_account_id ?? "", notes: m.notes ?? "", is_active: m.is_active,
    });
    setOpen(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) { toast({ title: "Informe o nome da forma de pagamento", variant: "destructive" }); return; }
    const fee_percent = toDecimal(form.fee_percent, 4);
    const fee_fixed = toDecimal(form.fee_fixed, 2);
    const installment_fees: Record<string, string> = {};
    let badInstallment = false;
    for (const n of INSTALLMENTS) {
      const v = toDecimal(form.installment_fees[n] ?? "", 4);
      if (v === undefined || (v !== null && Number(v) > 100)) badInstallment = true;
      else if (v !== null) installment_fees[n] = v;
    }
    const days = form.settlement_days.trim();
    if (fee_percent === undefined || (fee_percent !== null && Number(fee_percent) > 100) || fee_fixed === undefined || badInstallment || (days && !/^\d{1,3}$/.test(days))) {
      toast({ title: "Taxa ou prazo inválido", description: "Use números como 4,99 (taxa em %) e dias inteiros.", variant: "destructive" });
      return;
    }
    const payload = {
      name: form.name.trim(), fee_percent, fee_fixed, installment_fees,
      settlement_days: days ? Number(days) : null, fee_payer: form.fee_payer || null,
      bank_account_id: form.bank_account_id || null, notes: form.notes.trim() || null, is_active: form.is_active,
    };
    try {
      if (editing) await financeApiPatch(`/payment-methods/${editing.id}`, { ...payload, expected_version: editing.version });
      else await financeApiCommand("/payment-methods", payload);
      toast({ title: editing ? "Forma de pagamento atualizada" : "Forma de pagamento criada" });
      setOpen(false);
      load();
    } catch (e) { fail("Não foi possível salvar", e); }
  };

  const toggle = async (m: PaymentMethod) => {
    try { await financeApiPatch(`/payment-methods/${m.id}`, { is_active: !m.is_active, expected_version: m.version }); load(); }
    catch (e) { fail("Não foi possível alterar", e); }
  };
  const remove = async (m: PaymentMethod) => {
    try { await financeApiCommand(`/payment-methods/${m.id}/delete`, { expected_version: m.version }); toast({ title: "Forma de pagamento excluída" }); load(); }
    catch (e) { fail("Não foi possível excluir", e); }
  };

  const bankName = (id: string | null) => bankAccounts.find(b => b.id === id)?.name;

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h3 className="text-sm font-black uppercase tracking-[0.2em] text-admin-primary/60">Formas de pagamento e taxas</h3>
        <Button onClick={openNew} size="sm" className="h-10 px-4 rounded-xl bg-admin-primary text-white hover:bg-admin-primary/90 font-black text-xs uppercase tracking-widest flex items-center gap-2">
          <Plus className="h-4 w-4" /> Nova Forma
        </Button>
      </div>
      <div className="bg-white rounded-[2rem] border border-admin-border/60 shadow-sm overflow-hidden">
        <Table className="w-full text-sm">
          <TableHeader>
            <TableRow className="border-b border-admin-border/60 bg-admin-muted/30">
              <TableHead className={TH}>Forma</TableHead>
              <TableHead className={`${TH} text-right`}>Taxa à vista</TableHead>
              <TableHead className={TH}>Parcelado</TableHead>
              <TableHead className={`${TH} text-center`}>Prazo</TableHead>
              <TableHead className={`${TH} text-center`}>Quem paga a taxa</TableHead>
              <TableHead className={`${TH} text-center`}>Status</TableHead>
              <TableHead className="w-24 p-4" />
            </TableRow>
          </TableHeader>
          <TableBody className="divide-y divide-admin-border/40">
            {loading ? (
              <TableRow><TableCell colSpan={7} className="text-center py-20 opacity-40 font-black text-[10px] uppercase tracking-widest">Carregando...</TableCell></TableRow>
            ) : methods.length === 0 ? (
              <TableRow><TableCell colSpan={7} className="text-center py-20 opacity-40 font-black text-[10px] uppercase tracking-widest">Nenhuma forma de pagamento</TableCell></TableRow>
            ) : methods.map(m => {
              const inst = Object.entries(m.installment_fees ?? {}).sort((a, b) => Number(a[0]) - Number(b[0]));
              return (
                <TableRow key={m.id} className={`group hover:bg-admin-muted/50 ${!m.is_active ? "opacity-50" : ""}`}>
                  <TableCell className="p-4">
                    <div className="flex flex-col">
                      <span className="font-black text-admin-primary tracking-tight">{m.name}</span>
                      {bankName(m.bank_account_id) && <span className="text-[10px] font-bold text-muted-foreground/60">Recebe em {bankName(m.bank_account_id)}</span>}
                      {m.notes && <span className="text-[10px] text-muted-foreground/70 max-w-[22rem]">{m.notes}</span>}
                    </div>
                  </TableCell>
                  <TableCell className="p-4 text-right font-black tabular-nums text-admin-primary/80">
                    {pct(m.fee_percent)}{m.fee_fixed !== null && <span className="block text-[10px] font-bold text-muted-foreground/60">+ R$ {show(m.fee_fixed)}</span>}
                  </TableCell>
                  <TableCell className="p-4 text-[11px] font-bold text-muted-foreground">
                    {inst.length === 0 ? "—" : inst.map(([n, v]) => `${n}x ${show(v)}%`).join(" · ")}
                  </TableCell>
                  <TableCell className="p-4 text-center text-[11px] font-bold">{m.settlement_days === null ? "A verificar" : `${m.settlement_days} dia(s)`}</TableCell>
                  <TableCell className="p-4 text-center text-[11px] font-bold">{m.fee_payer === "atmos" ? "ATMOS" : m.fee_payer === "client" ? "Cliente" : "A definir"}</TableCell>
                  <TableCell className="p-4 text-center">
                    <Badge variant="outline" className={`rounded-lg px-2 py-0.5 text-[9px] font-black uppercase ${m.is_active ? "bg-green-50 text-green-700 border-green-100" : "bg-muted text-muted-foreground"}`}>{m.is_active ? "Ativa" : "Inativa"}</Badge>
                  </TableCell>
                  <TableCell className="p-4">
                    <div className="flex justify-end gap-1 opacity-0 group-hover:opacity-100 transition-all">
                      <Button size="sm" variant="ghost" aria-label="Editar forma de pagamento" className="h-8 w-8 rounded-xl bg-admin-muted/40 text-admin-primary" onClick={() => openEdit(m)}><Pencil className="h-4 w-4" /></Button>
                      <Button size="sm" variant="ghost" aria-label={m.is_active ? "Inativar forma de pagamento" : "Ativar forma de pagamento"} className="h-8 w-8 rounded-xl bg-admin-muted/40 text-admin-primary" onClick={() => toggle(m)}><Power className="h-4 w-4" /></Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button size="sm" variant="ghost" aria-label="Excluir forma de pagamento" className="h-8 w-8 rounded-xl bg-destructive/10 text-destructive"><Trash2 className="h-4 w-4" /></Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent className="rounded-[2rem] border-none shadow-2xl">
                          <AlertDialogHeader><AlertDialogTitle className="text-xl font-black text-admin-primary uppercase tracking-tight">Excluir forma de pagamento?</AlertDialogTitle><AlertDialogDescription>Excluir <strong>{m.name}</strong>. Para só tirar da lista de escolha, inative-a.</AlertDialogDescription></AlertDialogHeader>
                          <AlertDialogFooter className="mt-4"><AlertDialogCancel className="rounded-xl font-bold uppercase tracking-widest text-[10px]">Cancelar</AlertDialogCancel><AlertDialogAction onClick={() => remove(m)} className="bg-destructive text-white hover:bg-destructive/90 rounded-xl font-black uppercase tracking-widest text-[10px]">Excluir</AlertDialogAction></AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg rounded-[2rem] border-none shadow-2xl overflow-hidden p-0">
          <div className="bg-admin-primary p-8 text-white relative">
            <div className="absolute top-0 right-0 p-10 opacity-10"><CreditCard className="h-24 w-24" /></div>
            <DialogHeader><DialogTitle className="text-2xl font-black uppercase tracking-tight">{editing ? "Editar Forma" : "Nova Forma de Pagamento"}</DialogTitle></DialogHeader>
          </div>
          <div className="p-8 space-y-5 max-h-[70vh] overflow-y-auto">
            <div className="space-y-2"><Label htmlFor="pm-name" className={LABEL}>Nome *</Label><Input id="pm-name" className={INPUT} placeholder="Ex: Pix – conta Nubank PJ" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2"><Label htmlFor="pm-pct" className={LABEL}>Taxa à vista (%)</Label><Input id="pm-pct" inputMode="decimal" className={`${INPUT} font-mono`} placeholder="A verificar" value={form.fee_percent} onChange={e => setForm({ ...form, fee_percent: e.target.value })} /></div>
              <div className="space-y-2"><Label htmlFor="pm-fixed" className={LABEL}>Taxa fixa (R$)</Label><Input id="pm-fixed" inputMode="decimal" className={`${INPUT} font-mono`} placeholder="—" value={form.fee_fixed} onChange={e => setForm({ ...form, fee_fixed: e.target.value })} /></div>
            </div>
            <div className="space-y-2">
              <Label className={LABEL}>Taxa por nº de parcelas (%)</Label>
              <div className="grid grid-cols-4 gap-2">
                {INSTALLMENTS.map(n => (
                  <div key={n} className="flex items-center gap-1">
                    <span className="w-7 text-right text-[10px] font-black text-muted-foreground">{n}x</span>
                    <Input aria-label={`Taxa ${n}x`} inputMode="decimal" className="h-9 bg-admin-muted/40 border-none rounded-xl font-mono text-xs" value={form.installment_fees[n] ?? ""}
                      onChange={e => setForm({ ...form, installment_fees: { ...form.installment_fees, [n]: e.target.value } })} />
                  </div>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2"><Label htmlFor="pm-days" className={LABEL}>Prazo de recebimento (dias)</Label><Input id="pm-days" inputMode="numeric" className={`${INPUT} font-mono`} placeholder="A verificar" value={form.settlement_days} onChange={e => setForm({ ...form, settlement_days: e.target.value })} /></div>
              <div className="space-y-2"><Label className={LABEL}>Quem paga a taxa</Label>
                <Select value={form.fee_payer || "unset"} onValueChange={v => setForm({ ...form, fee_payer: v === "unset" ? "" : v })}>
                  <SelectTrigger aria-label="Quem paga a taxa" className={INPUT}><SelectValue /></SelectTrigger>
                  <SelectContent className="rounded-2xl border-none shadow-xl">
                    <SelectItem value="unset">A definir</SelectItem><SelectItem value="atmos">ATMOS absorve</SelectItem><SelectItem value="client">Repassa ao cliente</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2"><Label className={LABEL}>Conta que recebe</Label>
              <Select value={form.bank_account_id || "none"} onValueChange={v => setForm({ ...form, bank_account_id: v === "none" ? "" : v })}>
                <SelectTrigger aria-label="Conta que recebe" className={INPUT}><SelectValue /></SelectTrigger>
                <SelectContent className="rounded-2xl border-none shadow-xl">
                  <SelectItem value="none">A definir</SelectItem>
                  {bankAccounts.map(b => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2"><Label htmlFor="pm-notes" className={LABEL}>Observação</Label><Textarea id="pm-notes" className="bg-admin-muted/40 border-none rounded-2xl" rows={2} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></div>
            <div className="flex items-center gap-4 bg-admin-muted/20 p-4 rounded-2xl"><Switch checked={form.is_active} onCheckedChange={v => setForm({ ...form, is_active: v })} /><Label className="text-[10px] font-black uppercase tracking-widest text-admin-primary/80">Ativa</Label></div>
            <Button onClick={handleSave} className="w-full h-12 rounded-xl bg-admin-primary text-white font-black uppercase tracking-widest text-[10px]">{editing ? "Atualizar Forma" : "Cadastrar Forma"}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
