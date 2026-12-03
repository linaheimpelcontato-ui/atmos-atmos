import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { InlinePrice } from "./shared";
import { PRICE_TIERS, priceTierLabels as tierLabels, type GuideTariff, type PaxKey, type TariffVehicle } from "@/lib/guideTariffs";

const tariffVehicles: { key: TariffVehicle; label: string }[] = [
  { key: "carroTurista", label: "Carro do turista (e Van)" },
  { key: "4x4", label: "4×4 (ATMOS ou do guia)" },
];

/** Tabela única de tarifas de venda do guia, por pessoa (aba "Tarifas guias"). Alterar aqui reflete em todas as cachoeiras da faixa. */
export function GuideTariffsCard() {
  const qc = useQueryClient();
  const { data: tariffs = [] } = useQuery<GuideTariff[]>({
    queryKey: ["guide-tariffs"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("guide_tariffs").select("tier, vehicle, pax, price");
      if (error) throw error;
      return data || [];
    },
  });
  const priceOf = (tier: string, vehicle: string, pax: string) => {
    const row = tariffs.find(t => t.tier === tier && t.vehicle === vehicle && t.pax === pax);
    return row?.price === null || row?.price === undefined ? 0 : Number(row.price);
  };
  const save = async (tier: string, vehicle: TariffVehicle, pax: PaxKey, price: number) => {
    const { error } = await (supabase as any).from("guide_tariffs").update({ price }).eq("tier", tier).eq("vehicle", vehicle).eq("pax", pax);
    if (error) { toast.error("Não foi possível salvar a tarifa"); return; }
    qc.invalidateQueries({ queryKey: ["guide-tariffs"] });
  };
  return (
    <details className="mb-4 rounded-lg border border-border bg-muted/10 p-3" data-testid="guide-tariffs">
      <summary className="cursor-pointer text-sm font-semibold">Tarifas dos guias (venda por pessoa, por faixa)</summary>
      <p className="text-xs text-muted-foreground mt-1 mb-2">Valor por pessoa. A "Faixa do guia" de cada cachoeira (no cadastro dela) puxa estes valores; mudou aqui, muda em todas as propostas novas ou em edição. O custo do guia continua no cadastro de cada guia.</p>
      <table className="text-xs">
        <thead>
          <tr className="border-b border-border">
            <th className="text-left p-1.5 font-medium">Faixa</th>
            <th className="text-left p-1.5 font-medium">Veículo</th>
            <th className="p-1.5 font-medium">1 pessoa</th>
            <th className="p-1.5 font-medium">2 pessoas</th>
            <th className="p-1.5 font-medium">3+ pessoas</th>
          </tr>
        </thead>
        <tbody>
          {PRICE_TIERS.flatMap(tier => tariffVehicles.map(v => (
            <tr key={`${tier}-${v.key}`} className="border-b border-border/50">
              <td className="p-1.5 font-medium">{tierLabels[tier]}</td>
              <td className="p-1.5 whitespace-nowrap">{v.label}</td>
              {(["1", "2", "3plus"] as const).map(pax => (
                <td key={pax} className="p-1.5">
                  <InlinePrice value={priceOf(tier, v.key, pax)} onSave={(val) => save(tier, v.key, pax, val)} />
                </td>
              ))}
            </tr>
          )))}
        </tbody>
      </table>
    </details>
  );
}
