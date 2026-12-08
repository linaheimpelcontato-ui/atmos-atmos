// Conta padrão por categoria do catálogo (System Prompt §5.2, decisão #7).
// Categoria sem conta = "A verificar" (Guias, Experiências, Audiovisual e Serviços Extras
// dependem da contabilidade). A troca em cada lançamento continua possível.
import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { productTypeLabels, serviceTypeLabels } from "@/components/admin/products/shared";
import { financeApiCommand, financeApiGet, financeApiPatch, FinanceApiException } from "@/lib/financeApi";
import { Button } from "@/components/ui/button";
import ConditionsEditor from "./ConditionsEditor";
import { describeRule, type ConditionRule } from "./conditions";

export type CategoryAccount = {
  id: string; key: string; label: string; account_id: string | null; account_code: string | null;
  account_name: string | null; notes: string | null; version: number;
  payment_conditions?: ConditionRule[] | null;
  products: { product_type: string; product_category: string }[];
};
type AccountOption = { id: string; code: string; name: string; is_active: boolean };

// Tipos de produto do catálogo que entram em proposta (serviço é dividido pelo subtipo).
const PRODUCT_KINDS: { product_type: string; product_category: string }[] = [
  { product_type: "waterfall", product_category: "" },
  { product_type: "experience", product_category: "" },
  { product_type: "accommodation", product_category: "" },
  ...Object.keys(serviceTypeLabels).map(c => ({ product_type: "service", product_category: c })),
  { product_type: "other", product_category: "" },
];
const kindLabel = (k: { product_type: string; product_category: string }) =>
  k.product_type === "service" && k.product_category
    ? `Serviço · ${serviceTypeLabels[k.product_category] ?? k.product_category}`
    : productTypeLabels[k.product_type] ?? k.product_type;

// Categorias de receita não têm condição de pagamento a fornecedor (o cliente segue a proposta).
const NO_SUPPLIER_CONDITION = new Set(["venda_principal", "comissao_recebida"]);

const TH = "text-admin-primary/40 font-black uppercase tracking-widest text-[10px] p-4";
const TRIGGER = "h-10 bg-admin-muted/40 border-none rounded-xl font-bold text-xs";

export default function CategoryAccountsTab({ accounts }: { accounts: AccountOption[] }) {
  const { toast } = useToast();
  const [rows, setRows] = useState<CategoryAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<CategoryAccount | null>(null);
  const [savingConditions, setSavingConditions] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await financeApiGet<{ rows: CategoryAccount[] }>("/category-accounts");
      setRows(res.rows ?? []);
    } catch (e) {
      toast({ title: "Erro ao carregar contas por categoria", description: (e as Error).message, variant: "destructive" });
    } finally { setLoading(false); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const fail = (e: unknown) => {
    const conflict = e instanceof FinanceApiException && e.code === "VERSION_CONFLICT";
    toast({ title: "Não foi possível salvar", description: conflict ? "Alguém alterou esta categoria. Recarreguei; tente de novo." : (e as Error).message, variant: "destructive" });
    load();
  };

  const setAccount = async (row: CategoryAccount, accountId: string | null) => {
    try {
      await financeApiPatch(`/category-accounts/${row.id}`, { account_id: accountId, expected_version: row.version });
      toast({ title: `Conta de ${row.label} atualizada` });
      load();
    } catch (e) { fail(e); }
  };

  const saveConditions = async (rules: ConditionRule[] | null) => {
    if (!editing) return;
    setSavingConditions(true);
    try {
      await financeApiPatch(`/category-accounts/${editing.id}`, { payment_conditions: rules, expected_version: editing.version });
      toast({ title: `Condição de ${editing.label} atualizada` });
      setEditing(null);
      load();
    } catch (e) { fail(e); } finally { setSavingConditions(false); }
  };

  const categoryOf = (k: { product_type: string; product_category: string }) =>
    rows.find(r => r.products.some(p => p.product_type === k.product_type && p.product_category === k.product_category))?.key ?? null;

  const setKind = async (k: { product_type: string; product_category: string }, categoryKey: string | null) => {
    try {
      await financeApiCommand("/category-map", { ...k, category_key: categoryKey });
      load();
    } catch (e) { fail(e); }
  };

  const active = accounts.filter(a => a.is_active);

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <h3 className="text-sm font-black uppercase tracking-[0.2em] text-admin-primary/60">Conta padrão por categoria</h3>
        <p className="text-xs text-muted-foreground">Conta do plano usada quando um item dessa categoria vira lançamento. Pode ser trocada em cada lançamento. A condição de pagamento ao fornecedor é a sugestão usada no resumo da assinatura (editável lá).</p>
        <div className="bg-white rounded-[2rem] border border-admin-border/60 shadow-sm overflow-hidden">
          <Table className="w-full text-sm">
            <TableHeader>
              <TableRow className="border-b border-admin-border/60 bg-admin-muted/30">
                <TableHead className={TH}>Categoria</TableHead>
                <TableHead className={TH}>Conta do plano</TableHead>
                <TableHead className={TH}>Pagamento ao fornecedor</TableHead>
                <TableHead className={TH}>Tipos de produto ligados</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-admin-border/40">
              {loading ? (
                <TableRow><TableCell colSpan={4} className="text-center py-20 opacity-40 font-black text-[10px] uppercase tracking-widest">Carregando...</TableCell></TableRow>
              ) : rows.map(r => (
                <TableRow key={r.id}>
                  <TableCell className="p-4">
                    <span className="font-black text-admin-primary tracking-tight">{r.label}</span>
                    {!r.account_id && <Badge variant="outline" className="ml-2 rounded-lg px-2 py-0.5 text-[9px] font-black uppercase bg-amber-50 text-amber-800 border-amber-100">A verificar</Badge>}
                    {r.notes && <span className="block text-[10px] text-muted-foreground/70">{r.notes}</span>}
                  </TableCell>
                  <TableCell className="p-4 min-w-[18rem]">
                    <Select value={r.account_id ?? "none"} onValueChange={v => setAccount(r, v === "none" ? null : v)}>
                      <SelectTrigger aria-label={`Conta de ${r.label}`} className={TRIGGER}><SelectValue /></SelectTrigger>
                      <SelectContent className="rounded-2xl border-none shadow-xl max-h-[300px]">
                        <SelectItem value="none">A verificar</SelectItem>
                        {r.account_id && !active.some(a => a.id === r.account_id) && (
                          <SelectItem value={r.account_id}>{r.account_code} — {r.account_name} (inativa)</SelectItem>
                        )}
                        {active.map(a => <SelectItem key={a.id} value={a.id}>{a.code} — {a.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell className="p-4 text-[11px] font-bold text-admin-primary/80 min-w-[14rem]">
                    {NO_SUPPLIER_CONDITION.has(r.key) ? <span className="text-muted-foreground">—</span> : (
                      <div className="space-y-1">
                        {r.payment_conditions?.length
                          ? r.payment_conditions.map((c, i) => <span key={i} className="block">{describeRule(c)}</span>)
                          : <span className="block text-muted-foreground">Caso a caso</span>}
                        <Button type="button" variant="link" className="h-auto p-0 text-[11px]" aria-label={`Editar condição de ${r.label}`} onClick={() => setEditing(r)}>Editar</Button>
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="p-4 text-[11px] font-bold text-muted-foreground">
                    {r.products.length === 0 ? "—" : r.products.map(kindLabel).join(" · ")}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      <div className="space-y-4">
        <h3 className="text-sm font-black uppercase tracking-[0.2em] text-admin-primary/60">Tipo de produto do catálogo → categoria</h3>
        <div className="bg-white rounded-[2rem] border border-admin-border/60 shadow-sm overflow-hidden">
          <Table className="w-full text-sm">
            <TableHeader>
              <TableRow className="border-b border-admin-border/60 bg-admin-muted/30">
                <TableHead className={TH}>Tipo de produto</TableHead>
                <TableHead className={TH}>Categoria</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-admin-border/40">
              {PRODUCT_KINDS.map(k => {
                const current = categoryOf(k);
                return (
                  <TableRow key={`${k.product_type}|${k.product_category}`}>
                    <TableCell className="p-4 font-black text-admin-primary tracking-tight">{kindLabel(k)}</TableCell>
                    <TableCell className="p-4 min-w-[16rem]">
                      <Select value={current ?? "none"} onValueChange={v => setKind(k, v === "none" ? null : v)} disabled={loading}>
                        <SelectTrigger aria-label={`Categoria de ${kindLabel(k)}`} className={TRIGGER}><SelectValue /></SelectTrigger>
                        <SelectContent className="rounded-2xl border-none shadow-xl">
                          <SelectItem value="none">A verificar</SelectItem>
                          {rows.map(r => <SelectItem key={r.key} value={r.key}>{r.label}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </div>
      <ConditionsEditor
        open={!!editing}
        title={editing ? `Pagamento ao fornecedor · ${editing.label}` : ""}
        description="Sugestão de vencimento das contas a pagar desta categoria quando o contrato é assinado. Sem parcelas = caso a caso."
        rules={editing?.payment_conditions ?? null}
        allowEmpty
        saving={savingConditions}
        onOpenChange={o => { if (!o) setEditing(null); }}
        onSave={saveConditions}
      />
    </div>
  );
}
