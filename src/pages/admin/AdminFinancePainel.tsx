// Painel de gestão (decisão #17, §5.9): primeira tela do financeiro. Os números abrem as telas com os lançamentos.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, Gauge, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { financeApiGet } from "@/lib/financeApi";
import { dateBr, money } from "./finance/payables";
import { monthShort, pct, presetRange, type ManagementPanel } from "./finance/reports";

const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground";
const ALL = "all";

function Card({ title, value, hint, to, tone = "", testId }: { title: string; value: string; hint?: string; to?: string; tone?: string; testId?: string }) {
  const body = (
    <div className={`h-full rounded-[1.5rem] border border-admin-border/60 bg-white p-5 shadow-sm transition-all ${to ? "hover:ring-2 hover:ring-admin-primary/40" : ""} ${tone}`} data-testid={testId}>
      <p className={LABEL}>{title}</p>
      <p className="mt-2 text-2xl font-black tabular-nums text-admin-primary">{value}</p>
      {hint && <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
  return to ? <Link to={to} className="block">{body}</Link> : body;
}

export default function AdminFinancePainel() {
  const [range, setRange] = useState(presetRange("year"));
  const [segment, setSegment] = useState(ALL);
  const [data, setData] = useState<ManagementPanel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const q = new URLSearchParams({ from: range.from, to: range.to });
    if (segment !== ALL) q.set("segment", segment);
    try { setData(await financeApiGet<ManagementPanel>(`/management-panel?${q}`)); setError(null); }
    catch (e) { setError((e as Error).message || "Não foi possível carregar o painel."); }
    finally { setLoading(false); }
  }, [range, segment]);
  useEffect(() => { load(); }, [load]);

  const d = data;
  const months = d?.cash.months;
  return (
    <div className="p-4 md:p-8 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-black tracking-tight text-admin-primary"><Gauge className="h-6 w-6" /> Painel de gestão</h1>
          <p className="text-sm text-muted-foreground">Visão do mês e do ano. Clique num número para ver os lançamentos.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1"><Label className={LABEL} htmlFor="painel-from">De</Label>
            <Input id="painel-from" type="date" className="h-9 w-40 text-xs" value={range.from} onChange={e => e.target.value && setRange({ ...range, from: e.target.value })} /></div>
          <div className="space-y-1"><Label className={LABEL} htmlFor="painel-to">Até</Label>
            <Input id="painel-to" type="date" className="h-9 w-40 text-xs" value={range.to} onChange={e => e.target.value && setRange({ ...range, to: e.target.value })} /></div>
          <div className="space-y-1"><Label className={LABEL}>Cliente</Label>
            <Select value={segment} onValueChange={setSegment}>
              <SelectTrigger className="h-9 w-28 rounded-xl text-xs" aria-label="Tipo de cliente"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={ALL}>Todos</SelectItem><SelectItem value="b2c">B2C</SelectItem><SelectItem value="b2b">B2B</SelectItem></SelectContent>
            </Select></div>
          <Button size="icon" variant="ghost" onClick={load} aria-label="Atualizar painel"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /></Button>
        </div>
      </div>

      {error && <div role="alert" className="flex items-start gap-2 rounded-2xl border border-destructive/20 bg-destructive/5 p-3 text-xs text-destructive"><AlertCircle className="h-4 w-4 shrink-0" />{error}</div>}

      {d && (
        <>
          {(d.overdue.receivable_count > 0 || d.overdue.payable_count > 0) && (
            <div className="grid gap-3 md:grid-cols-2">
              {d.overdue.receivable_count > 0 && <Card testId="card-overdue-receivable" title="Vencidos a receber" value={money(d.overdue.receivable)} hint={`${d.overdue.receivable_count} conta(s)`} to="/admin/financeiro/contas-receber?window=overdue" tone="border-red-100 bg-red-50/60" />}
              {d.overdue.payable_count > 0 && <Card testId="card-overdue-payable" title="Vencidos a pagar" value={money(d.overdue.payable)} hint={`${d.overdue.payable_count} conta(s)`} to="/admin/financeiro/contas-pagar?window=overdue" tone="border-red-100 bg-red-50/60" />}
            </div>
          )}

          <section className="space-y-3">
            <h2 className="text-sm font-black uppercase tracking-[0.2em] text-admin-primary/60">Faturamento (competência)</h2>
            <div className="grid gap-3 md:grid-cols-3">
              <Card testId="card-revenue-month" title={`Mês · ${monthShort(d.revenue.month_start.slice(0, 7))}`} value={money(d.revenue.month)} to="/admin/financeiro/relatorios?tab=dre" />
              <Card testId="card-revenue-year" title={`Ano · ${d.revenue.year_start.slice(0, 4)}`} value={money(d.revenue.year)} to="/admin/financeiro/relatorios?tab=dre" />
              <Card testId="card-revenue-period" title="Período escolhido" value={money(d.revenue.period)} hint={`${dateBr(d.from)} a ${dateBr(d.to)}`} to="/admin/financeiro/relatorios?tab=dre" />
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-black uppercase tracking-[0.2em] text-admin-primary/60">Projetos e vendas</h2>
            <div className="grid gap-3 md:grid-cols-3">
              <Card testId="card-margin" title="Margem média dos projetos fechados" value={pct(d.closed_projects.average_margin_percent)}
                hint={d.closed_projects.count ? `${d.closed_projects.count} projeto(s) fechado(s) no período` : "Nenhum projeto fechado no período"} to="/admin/financeiro/relatorios?tab=projetos" />
              <Card testId="card-pipeline" title="Receita no forno" value={money(d.pipeline.total)} hint={`${d.pipeline.count} proposta(s) enviadas ou em negociação`} />
              <div className="rounded-[1.5rem] border border-admin-border/60 bg-white p-5 shadow-sm" data-testid="card-tickets">
                <p className={LABEL}>Ticket médio</p>
                {d.tickets.length === 0 ? <p className="mt-2 text-xs text-muted-foreground">Sem projetos no período.</p> : (
                  <table className="mt-2 w-full text-xs"><thead><tr className="text-muted-foreground"><th className="text-left font-bold" /><th className="text-right font-bold">Projeto</th><th className="text-right font-bold">Pessoa</th></tr></thead>
                    <tbody>{d.tickets.map(t => (
                      <tr key={t.segment}><td className="font-black uppercase">{t.segment}</td>
                        <td className="text-right tabular-nums">{t.per_project ? money(t.per_project) : "—"}</td>
                        <td className="text-right tabular-nums">{t.per_person ? money(t.per_person) : "—"}</td></tr>
                    ))}</tbody></table>
                )}
                <Link to="/admin/financeiro/relatorios?tab=projetos" className="mt-2 block text-[11px] text-admin-primary hover:underline">Ver projetos</Link>
              </div>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-black uppercase tracking-[0.2em] text-admin-primary/60">Caixa e próximos 30 dias</h2>
            <div className="grid gap-3 md:grid-cols-3">
              <Card testId="card-cash" title="Caixa em meses" value={months != null ? `${Number(months).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} meses` : "—"}
                hint={`Saldo ${money(d.cash.balance)} ÷ despesas médias ${money(d.cash.average_expenses)}/mês (${dateBr(d.cash.expenses_from)} a ${dateBr(d.cash.expenses_to)})`} to="/admin/financeiro/relatorios?tab=fluxo" />
              <Card testId="card-receivable-30" title="A receber em 30 dias" value={money(d.next_30.receivable)} to="/admin/financeiro/contas-receber?window=30" />
              <Card testId="card-payable-30" title="A pagar em 30 dias" value={money(d.next_30.payable)} to="/admin/financeiro/contas-pagar?window=30" />
            </div>
          </section>
        </>
      )}
    </div>
  );
}
