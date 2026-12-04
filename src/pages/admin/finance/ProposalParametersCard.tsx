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
import ConditionsEditor from "./ConditionsEditor";
import { describeRule, type ConditionRule } from "./conditions";

type Segment = "b2c" | "b2b";
type Params = {
  default_tax_percent: string | null; min_profit_percent: string | null; notes: string | null; version: number;
  default_client_terms?: Partial<Record<Segment, ConditionRule[]>> | null;
  hotel_commission_days_after_end?: number | null;
};
const show = (v: string | null) => (v == null ? "" : String(Number(v)).replace(".", ","));

export default function ProposalParametersCard() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [params, setParams] = useState<Params | null>(null);
  const [tax, setTax] = useState("");
  const [minProfit, setMinProfit] = useState("");
  const [hotelDays, setHotelDays] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingSegment, setEditingSegment] = useState<Segment | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await financeApiGet<Params>("/proposal-parameters");
      setParams(res);
      setTax(show(res.default_tax_percent));
      setMinProfit(show(res.min_profit_percent));
      setHotelDays(res.hotel_commission_days_after_end == null ? "" : String(res.hotel_commission_days_after_end));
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
    const days = hotelDays.trim();
    if (days && !/^\d{1,3}$/.test(days)) {
      toast({ title: "Valor inválido", description: "Prazo da comissão do hotel: número de dias (0 a 999).", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await financeApiPatch("/proposal-parameters", {
        expected_version: params.version, default_tax_percent: taxValue, min_profit_percent: minValue,
        hotel_commission_days_after_end: days ? Number(days) : null,
      });
      toast({ title: "Parâmetros da proposta salvos" });
      queryClient.invalidateQueries({ queryKey: ["finance-proposal-parameters"] });
      load();
    } catch (e) {
      const conflict = e instanceof FinanceApiException && e.code === "VERSION_CONFLICT";
      toast({ title: "Não foi possível salvar", description: conflict ? "Alguém alterou os parâmetros. Recarreguei; tente de novo." : (e as Error).message, variant: "destructive" });
      load();
    } finally { setSaving(false); }
  };

  const saveTerms = async (rules: ConditionRule[] | null) => {
    if (!params || !editingSegment || !rules) return;
    setSaving(true);
    try {
      await financeApiPatch("/proposal-parameters", {
        expected_version: params.version,
        default_client_terms: { ...(params.default_client_terms ?? {}), [editingSegment]: rules },
      });
      toast({ title: `Parcelas padrão ${editingSegment.toUpperCase()} salvas` });
      setEditingSegment(null);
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
      <div className="space-y-1">
        <Label htmlFor="pp-hotel" className="text-xs">Comissão de hotel: vence quantos dias após o fim do roteiro</Label>
        <Input id="pp-hotel" inputMode="numeric" className="max-w-[10rem]" value={hotelDays} onChange={e => setHotelDays(e.target.value)} disabled={!params} />
        <p className="text-[11px] text-muted-foreground">Vazio = a definir no resumo da assinatura. Salva com o botão acima.</p>
      </div>
      <div className="space-y-2 pt-2 border-t border-admin-border/40">
        <h4 className="text-xs font-black uppercase tracking-[0.2em] text-admin-primary/60">Parcelas padrão do cliente</h4>
        <p className="text-[11px] text-muted-foreground">Usadas no resumo da assinatura quando a proposta não tem parcelas próprias.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {(["b2c", "b2b"] as Segment[]).map(seg => (
            <div key={seg} className="rounded-xl bg-admin-muted/30 p-4 space-y-1" data-testid={`client-terms-${seg}`}>
              <span className="block text-[10px] font-black uppercase tracking-widest text-admin-primary/60">{seg.toUpperCase()}</span>
              {params?.default_client_terms?.[seg]?.length
                ? params.default_client_terms[seg]!.map((r, i) => <span key={i} className="block text-xs font-bold">{describeRule(r)}</span>)
                : <span className="block text-xs text-muted-foreground">A definir</span>}
              <Button type="button" variant="link" className="h-auto p-0 text-[11px]" disabled={!params} onClick={() => setEditingSegment(seg)}>Editar</Button>
            </div>
          ))}
        </div>
      </div>
      <ConditionsEditor
        open={!!editingSegment}
        title={editingSegment ? `Parcelas padrão do cliente · ${editingSegment.toUpperCase()}` : ""}
        rules={editingSegment ? params?.default_client_terms?.[editingSegment] ?? null : null}
        saving={saving}
        onOpenChange={o => { if (!o) setEditingSegment(null); }}
        onSave={saveTerms}
      />
      {params?.notes && <p className="text-[11px] text-muted-foreground">{params.notes}</p>}
    </div>
  );
}
