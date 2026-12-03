// Parâmetros da proposta (§5.10 e §5.14 item 6, decisão #8): imposto estimado que vem
// preenchido nas propostas novas e lucro mínimo que dispara o alerta no resumo da proposta.
import { useCallback, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { financeApiGet, financeApiPatch, FinanceApiException } from "@/lib/financeApi";
import { toDecimal } from "./PaymentMethodsTab";

type Params = { default_tax_percent: string | null; min_profit_percent: string | null; notes: string | null; version: number };
const show = (v: string | null) => (v == null ? "" : String(Number(v)).replace(".", ","));

export default function ProposalParametersCard() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [params, setParams] = useState<Params | null>(null);
  const [tax, setTax] = useState("");
  const [minProfit, setMinProfit] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await financeApiGet<Params>("/proposal-parameters");
      setParams(res);
      setTax(show(res.default_tax_percent));
      setMinProfit(show(res.min_profit_percent));
    } catch (e) {
      toast({ title: "Erro ao carregar parâmetros da proposta", description: (e as Error).message, variant: "destructive" });
    }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    if (!params) return;
    const taxValue = toDecimal(tax, 2);
    const negative = minProfit.trim().startsWith("-");
    const minAbs = toDecimal(negative ? minProfit.trim().slice(1) : minProfit, 2);
    if (taxValue === undefined || minAbs === undefined || (taxValue !== null && Number(taxValue) >= 100) || (minAbs !== null && Number(minAbs) >= 100)) {
      toast({ title: "Valor inválido", description: "Use números como 11 ou 11,5 (abaixo de 100).", variant: "destructive" });
      return;
    }
    const minValue = minAbs === null ? null : negative ? `-${minAbs}` : minAbs;
    setSaving(true);
    try {
      await financeApiPatch("/proposal-parameters", { expected_version: params.version, default_tax_percent: taxValue, min_profit_percent: minValue });
      toast({ title: "Parâmetros da proposta salvos" });
      queryClient.invalidateQueries({ queryKey: ["finance-proposal-parameters"] });
      load();
    } catch (e) {
      const conflict = e instanceof FinanceApiException && e.code === "VERSION_CONFLICT";
      toast({ title: "Não foi possível salvar", description: conflict ? "Alguém alterou os parâmetros. Recarreguei; tente de novo." : (e as Error).message, variant: "destructive" });
      load();
    } finally { setSaving(false); }
  };

  return (
    <div className="bg-white rounded-[2rem] border border-admin-border/60 shadow-sm p-6 space-y-4">
      <div>
        <h3 className="text-sm font-black uppercase tracking-[0.2em] text-admin-primary/60">Parâmetros da proposta</h3>
        <p className="text-xs text-muted-foreground">Imposto estimado (por dentro) que vem preenchido em toda proposta nova, e lucro mínimo (% da receita líquida) abaixo do qual o resumo da proposta mostra alerta. Vazio = sem padrão / sem alerta.</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
        <div className="space-y-1">
          <Label htmlFor="pp-tax" className="text-xs">Imposto estimado (%)</Label>
          <Input id="pp-tax" inputMode="decimal" value={tax} onChange={e => setTax(e.target.value)} disabled={!params} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="pp-min" className="text-xs">Lucro mínimo (%)</Label>
          <Input id="pp-min" inputMode="decimal" value={minProfit} onChange={e => setMinProfit(e.target.value)} disabled={!params} />
        </div>
        <Button onClick={save} disabled={!params || saving} className="h-10 rounded-xl bg-admin-primary text-white font-black text-xs uppercase tracking-widest">
          {saving ? "Salvando..." : "Salvar parâmetros"}
        </Button>
      </div>
      {params?.notes && <p className="text-[11px] text-muted-foreground">{params.notes}</p>}
    </div>
  );
}
