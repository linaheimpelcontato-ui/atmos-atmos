// Decisão #62: mais favoritados no site, com quantos viraram pedido, proposta e contrato (só contagens).
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, subDays } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import ExportButton from "@/components/admin/dashboard/ExportButton";

export type FavoriteRank = { item_id: string; item_type: string; item_name: string | null; savers: number; orders: number; proposals: number; signed: number; last_saved: string };

export const TYPE_LABEL: Record<string, string> = {
  waterfall: "Cachoeira", experience: "Experiência", accommodation: "Hospedagem", service: "Serviço", itinerary: "Roteiro",
};
const PERIODS = [{ v: "30", l: "30 dias" }, { v: "90", l: "90 dias" }, { v: "365", l: "12 meses" }, { v: "all", l: "Tudo" }];

export default function FavoritesRankingCard() {
  const [period, setPeriod] = useState("90");
  const [type, setType] = useState("all");
  const { data = [], isLoading, error } = useQuery({
    queryKey: ["favorites-ranking", period, type],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("admin_favorites_ranking", {
        p_from: period === "all" ? null : format(subDays(new Date(), Number(period)), "yyyy-MM-dd"),
        p_to: null,
        p_type: type === "all" ? null : type,
      });
      if (error) throw error;
      return (data ?? []) as FavoriteRank[];
    },
  });
  const rows = data.slice(0, 20);
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="text-base">Mais favoritados</CardTitle>
          <CardDescription>Quantas pessoas salvaram cada item e quantas depois fizeram pedido, receberam proposta ou assinaram.</CardDescription>
        </div>
        <ExportButton filename="mais_favoritados" data={data.map((r) => ({
          Item: r.item_name ?? r.item_id, Categoria: TYPE_LABEL[r.item_type] ?? r.item_type, Salvaram: r.savers,
          "Fizeram pedido": r.orders, "Receberam proposta": r.proposals, Assinaram: r.signed,
        }))} />
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2 text-xs">
          <select aria-label="Período" className="h-8 rounded-md border px-2" value={period} onChange={(e) => setPeriod(e.target.value)}>
            {PERIODS.map((p) => <option key={p.v} value={p.v}>{p.l}</option>)}
          </select>
          <select aria-label="Categoria" className="h-8 rounded-md border px-2" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="all">Todas as categorias</option>
            {Object.entries(TYPE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        {isLoading ? <p className="text-sm text-muted-foreground">Carregando…</p> : error ? (
          <p className="text-sm text-red-600">Não foi possível carregar.</p>
        ) : rows.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum favorito no período.</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground">
              <th className="py-1">Item</th><th>Salvaram</th><th>Pedido</th><th>Proposta</th><th>Assinaram</th>
            </tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={`${r.item_type}:${r.item_id}`} className="border-t">
                <td className="py-1">{r.item_name ?? r.item_id}<span className="ml-2 text-[10px] text-muted-foreground">{TYPE_LABEL[r.item_type] ?? r.item_type}</span></td>
                <td className="tabular-nums font-semibold">{r.savers}</td>
                <td className="tabular-nums">{r.orders}</td>
                <td className="tabular-nums">{r.proposals}</td>
                <td className="tabular-nums">{r.signed}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}
