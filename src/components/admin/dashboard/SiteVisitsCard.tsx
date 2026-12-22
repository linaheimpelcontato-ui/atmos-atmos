// Decisão #66 (J11): visitantes que navegam sem entrar na conta. Só contagens.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, subDays } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import ExportButton from "@/components/admin/dashboard/ExportButton";

type Visits = { since: string | null; days: { day: string; visitors: number; views: number }[]; pages: { page: string; visitors: number; views: number }[]; new_accounts: number };
const PAGE: Record<string, string> = { inicio: "Início", roteiros: "Lista de roteiros", roteiro: "Página de um roteiro", cachoeiras: "Cachoeiras", experiencias: "Experiências", hospedagens: "Hospedagens", servicos: "Serviços", explorar: "Explore a Chapada", duvidas: "Dúvidas", outras: "Outras" };
const br = (d: string) => d.split("-").reverse().join("/");

export default function SiteVisitsCard() {
  const [period, setPeriod] = useState(30);
  const { data, isLoading, error } = useQuery<Visits>({
    queryKey: ["site-visits", period],
    queryFn: async () => { const { data, error } = await (supabase as any).rpc("admin_site_visits", { p_from: format(subDays(new Date(), period - 1), "yyyy-MM-dd") }); if (error) throw error; return data; },
  });
  const visitors = data?.days.reduce((s, d) => s + d.visitors, 0) ?? 0;
  const views = data?.days.reduce((s, d) => s + d.views, 0) ?? 0;
  const num = (label: string, n: number) => <div><p className="text-2xl font-bold tabular-nums">{n.toLocaleString("pt-BR")}</p><p className="text-xs text-muted-foreground">{label}</p></div>;
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="text-base">Visitantes sem login</CardTitle>
          <CardDescription>Quem navega no site sem entrar na conta. A mesma pessoa conta uma vez por dia em cada navegador. Nenhum dado pessoal é guardado.{data?.since ? ` Contagem desde ${br(data.since)}.` : ""}</CardDescription>
        </div>
        <ExportButton filename="visitantes_sem_login" data={(data?.days ?? []).map((d) => ({ Dia: br(d.day), Visitantes: d.visitors, "Páginas vistas": d.views }))} />
      </CardHeader>
      <CardContent className="space-y-4">
        <select aria-label="Período das visitas" className="h-8 rounded-md border px-2 text-xs" value={period} onChange={(e) => setPeriod(Number(e.target.value))}>
          <option value={1}>Hoje</option><option value={7}>7 dias</option><option value={30}>30 dias</option><option value={90}>90 dias</option><option value={365}>12 meses</option>
        </select>
        {isLoading ? <p className="text-sm text-muted-foreground">Carregando…</p> : error || !data ? <p className="text-sm text-red-600">Não foi possível carregar.</p> : (
          <>
            <div className="flex flex-wrap gap-8">{num("visitantes sem login", visitors)}{num("páginas vistas", views)}{num("contas novas", data.new_accounts)}</div>
            {data.pages.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma visita contada no período.</p> : (
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">Página</th><th>Visitantes</th><th>Páginas vistas</th></tr></thead>
                <tbody>{data.pages.map((p) => <tr key={p.page} className="border-t"><td className="py-1">{PAGE[p.page] ?? p.page}</td><td className="font-semibold tabular-nums">{p.visitors}</td><td className="tabular-nums">{p.views}</td></tr>)}</tbody>
              </table>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
