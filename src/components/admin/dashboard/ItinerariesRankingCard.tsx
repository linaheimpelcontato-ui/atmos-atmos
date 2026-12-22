// Decisão #67: roteiros mais vistos e mais pedidos, para decidir quais roteiros novos criar. Só contagens.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, subDays } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import ExportButton from "@/components/admin/dashboard/ExportButton";

type Rank = { id: string; name: string; active: boolean; visitors: number; views: number; orders: number };

export default function ItinerariesRankingCard() {
  const [period, setPeriod] = useState("90");
  const { data = [], isLoading, error } = useQuery({
    queryKey: ["itineraries-ranking", period],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("admin_itineraries_ranking", { p_from: period === "all" ? null : format(subDays(new Date(), Number(period)), "yyyy-MM-dd") });
      if (error) throw error;
      return (data ?? []) as Rank[];
    },
  });
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="text-base">Roteiros mais vistos e mais pedidos</CardTitle>
          <CardDescription>Pedidos feitos pela página do roteiro. A mesma pessoa conta uma vez por dia em cada navegador, com ou sem login; a equipe não conta. As visitas começam a contar em dezembro de 2026.</CardDescription>
        </div>
        <ExportButton filename="roteiros_mais_vistos" data={data.map((r) => ({ Roteiro: r.name, Situação: r.active ? "Ativo" : "Inativo", Pedidos: r.orders, Visitantes: r.visitors, "Vezes aberto": r.views }))} />
      </CardHeader>
      <CardContent className="space-y-3">
        <select aria-label="Período dos roteiros" className="h-8 rounded-md border px-2 text-xs" value={period} onChange={(e) => setPeriod(e.target.value)}>
          <option value="30">30 dias</option><option value="90">90 dias</option><option value="365">12 meses</option><option value="all">Tudo</option>
        </select>
        {isLoading ? <p className="text-sm text-muted-foreground">Carregando…</p> : error ? <p className="text-sm text-red-600">Não foi possível carregar.</p> : data.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum roteiro ativo.</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">Roteiro</th><th>Pedidos</th><th>Visitantes</th><th>Vezes aberto</th></tr></thead>
            <tbody>{data.map((r) => (
              <tr key={r.id} className="border-t"><td className="py-1">{r.name}{!r.active && <span className="ml-2 text-[10px] text-muted-foreground">inativo</span>}</td>
                <td className="font-semibold tabular-nums">{r.orders}</td><td className="tabular-nums">{r.visitors}</td><td className="tabular-nums">{r.views}</td></tr>
            ))}</tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}
