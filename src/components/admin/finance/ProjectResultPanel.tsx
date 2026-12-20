// Resultado do projeto (decisão #17, §5.9): previsto × realizado por conta e item, DAS rateado,
// comissão final do vendedor e checklist de fechamento (fechar trava a margem; reabrir com motivo, só sócio).
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, Lock, LockOpen, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { financeApiCommand, financeApiGet, FinanceApiException } from "@/lib/financeApi";
import { useFinanceRole } from "@/hooks/useFinanceRole";
import { dateBr, isoDateSp, money, statusLabel, type DisplayStatus } from "@/pages/admin/finance/payables";
import { num, pct, reportErrorText, type ProjectResult, type ResultAccount, type ResultBlock } from "@/pages/admin/finance/reports";
import { ReasonDialog } from "@/pages/admin/finance/ReconciliationDialogs";

const KIND: Record<ResultAccount["kind"], string> = { revenue: "Receita", cost: "Custo", seller: "Comissão do vendedor", outside: "Fora do resultado" };
const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground";
const diffClass = (planned: string, realized: string, revenue: boolean) => {
  const d = Number(realized) - Number(planned);
  if (Math.abs(d) < 0.005) return "";
  return (revenue ? d > 0 : d < 0) ? "text-green-700" : "text-red-700";
};

function SummaryRow({ label, k, p, r, revenue = false, strong = false }: { label: string; k: keyof ResultBlock; p: ResultBlock; r: ResultBlock; revenue?: boolean; strong?: boolean }) {
  const isPct = k === "margin_percent";
  return (
    <TableRow className={strong ? "font-black" : ""}>
      <TableCell>{label}</TableCell>
      <TableCell className="text-right tabular-nums">{isPct ? pct(p[k]) : num(p[k])}</TableCell>
      <TableCell className="text-right tabular-nums">{isPct ? pct(r[k]) : num(r[k])}</TableCell>
      <TableCell className={`text-right tabular-nums ${isPct ? "" : diffClass(p[k] as string, r[k] as string, revenue)}`}>
        {isPct ? (p[k] != null && r[k] != null ? `${(Number(r[k]) - Number(p[k])).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} p.p.` : "—") : num(Number(r[k]) - Number(p[k]))}
      </TableCell>
    </TableRow>
  );
}

export default function ProjectResultPanel({ projectId, onChanged }: { projectId: string; onChanged?: () => void }) {
  const { toast } = useToast();
  // Contabilidade e Comercial só leem (decisão #18).
  const { role } = useFinanceRole();
  const readOnly = role === "contabilidade" || role === "comercial";
  const [data, setData] = useState<ProjectResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [showItems, setShowItems] = useState(false);

  const load = useCallback(async () => {
    try { setData(await financeApiGet<ProjectResult>(`/projects/${projectId}/result`)); setError(null); }
    catch (e) { setError((e as Error).message || "Não foi possível carregar o resultado."); }
  }, [projectId]);
  useEffect(() => { load(); }, [load]);

  const run = async (path: string, body: Record<string, unknown>, ok: string) => {
    if (!data) return;
    setBusy(true);
    try {
      await financeApiCommand(path, { expected_version: data.project.version, ...body });
      toast({ title: ok });
      onChanged?.();
    } catch (e) {
      toast({ title: "Não foi possível concluir", description: reportErrorText(e instanceof FinanceApiException ? e.code : undefined, (e as Error).message), variant: "destructive" });
    } finally { setBusy(false); await load(); }
  };

  if (error) return <p role="alert" className="text-xs text-destructive">{error}</p>;
  if (!data) return <p className="text-xs text-muted-foreground">Carregando resultado…</p>;
  const { planned: p, realized: r, project, seller_commission: sc } = data;
  const closed = project.status === "closed";

  return (
    <div className="space-y-4" data-testid="project-result">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-xs font-black uppercase tracking-[0.2em] text-admin-primary/70">Previsto × realizado</h3>
        {closed && <Badge variant="outline" className="border-blue-100 bg-blue-50 text-blue-700 text-[10px]"><Lock className="mr-1 h-3 w-3" />Fechado em {dateBr(project.closed_at && isoDateSp(project.closed_at))}{project.closed_by_name ? ` por ${project.closed_by_name}` : ""} · margem travada {pct(project.closed_margin_percent)}</Badge>}
        <Button size="sm" variant="ghost" className="ml-auto h-7" onClick={load} aria-label="Atualizar resultado"><RefreshCw className="h-3.5 w-3.5" /></Button>
      </div>

      <Table className="text-xs">
        <TableHeader><TableRow><TableHead /><TableHead className="text-right">Previsto</TableHead><TableHead className="text-right">Realizado</TableHead><TableHead className="text-right">Diferença</TableHead></TableRow></TableHeader>
        <TableBody>
          <SummaryRow label="Receita" k="revenue" p={p} r={r} revenue />
          <SummaryRow label={`DAS rateado${data.das_rate ? ` (previsto ${pct(data.das_rate)})` : ""}`} k="das" p={p} r={r} />
          <SummaryRow label="Custos" k="costs" p={p} r={r} />
          <SummaryRow label="Margem de contribuição" k="contribution" p={p} r={r} revenue strong />
          <SummaryRow label="Margem %" k="margin_percent" p={p} r={r} />
          <SummaryRow label="Comissão do vendedor" k="seller_commission" p={p} r={r} />
          <SummaryRow label="Lucro do projeto" k="profit" p={p} r={r} revenue strong />
        </TableBody>
      </Table>
      {data.outside.count > 0 && <p className="text-[11px] text-muted-foreground">Fora do resultado (contas Não DRE, ex.: reembolsos): {money(data.outside.realized)} realizado em {data.outside.count} conta(s).</p>}

      <div>
        <p className={LABEL}>Por conta do plano</p>
        <Table className="text-xs">
          <TableHeader><TableRow><TableHead>Tipo</TableHead><TableHead>Conta</TableHead><TableHead className="text-right">Previsto</TableHead><TableHead className="text-right">Realizado</TableHead><TableHead className="text-right">Diferença</TableHead><TableHead className="text-right">%</TableHead></TableRow></TableHeader>
          <TableBody>
            {data.accounts.map(a => (
              <TableRow key={`${a.kind}-${a.account_id ?? "none"}`}>
                <TableCell>{KIND[a.kind]}</TableCell>
                <TableCell>{a.account_code ? `${a.account_code} ` : ""}{a.account_name} <span className="text-muted-foreground">({a.count})</span></TableCell>
                <TableCell className="text-right tabular-nums">{num(a.planned)}</TableCell>
                <TableCell className="text-right tabular-nums">{num(a.realized)}</TableCell>
                <TableCell className={`text-right tabular-nums ${diffClass(a.planned, a.realized, a.kind === "revenue")}`}>{num(a.difference)}</TableCell>
                <TableCell className="text-right tabular-nums">{pct(a.difference_percent)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Button size="sm" variant="link" className="h-7 px-0 text-xs" onClick={() => setShowItems(v => !v)}>{showItems ? "Esconder itens" : `Ver os ${data.items.length} itens`}</Button>
        {showItems && (
          <Table className="text-xs">
            <TableHeader><TableRow><TableHead>Item</TableHead><TableHead>Contraparte</TableHead><TableHead className="text-right">Previsto</TableHead><TableHead className="text-right">Realizado</TableHead><TableHead className="text-right">Diferença</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>
              {data.items.map(i => (
                <TableRow key={i.transaction_id} className={i.cancelled ? "opacity-50" : ""}>
                  <TableCell>{i.description}{i.estimate && <Badge variant="outline" className="ml-1 text-[9px]">Estimativa</Badge>}</TableCell>
                  <TableCell>{i.counterparty ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(i.planned)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(i.realized)}</TableCell>
                  <TableCell className={`text-right tabular-nums ${diffClass(i.planned, i.realized, i.kind === "revenue")}`}>{num(i.difference)}{i.difference_percent ? ` (${pct(i.difference_percent)})` : ""}</TableCell>
                  <TableCell>{statusLabel(i.status as DisplayStatus, i.kind === "revenue" ? "receivable" : "payable")}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="rounded-2xl border border-admin-border/60 p-4 space-y-3">
        <p className={LABEL}>Fechamento do projeto</p>
        <ul className="space-y-1 text-xs" data-testid="checklist">
          {data.checklist.map(c => (
            <li key={c.key} className="flex items-center gap-2">
              {c.ok ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <CircleAlert className="h-4 w-4 text-amber-600" />}
              <span className={c.ok ? "" : "font-bold"}>{c.label}</span>
              {!c.ok && c.count > 0 && <span className="text-muted-foreground">({c.count} em aberto)</span>}
              {c.key === "commission" && sc.percent !== "0" && (
                <span className="text-muted-foreground">· {pct(sc.percent)} de {money(sc.base)} = <strong>{money(sc.final)}</strong>{sc.transaction_id ? ` (lançado ${money(sc.current)})` : ""}</span>
              )}
            </li>
          ))}
        </ul>
        {sc.percent !== "0" && <p className="text-[11px] text-muted-foreground">Comissão final = % da proposta × (recebido − pago − DAS rateado). Regra a confirmar com a contabilidade.</p>}
        {!readOnly && <div className="flex flex-wrap gap-2">
          {!closed && project.kind === "proposal" && !sc.settled && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => run(`/projects/${project.id}/seller-commission`, {}, "Comissão acertada")}>Acertar comissão</Button>
          )}
          {!closed && (
            <Button size="sm" disabled={busy || !data.ready_to_close} onClick={() => run(`/projects/${project.id}/close`, {}, "Projeto fechado")}><Lock className="mr-1 h-3.5 w-3.5" />Fechar projeto</Button>
          )}
          {closed && <Button size="sm" variant="outline" disabled={busy} onClick={() => setReopenOpen(true)}><LockOpen className="mr-1 h-3.5 w-3.5" />Reabrir projeto</Button>}
        </div>}
        {!closed && !data.ready_to_close && <p className="text-[11px] text-muted-foreground">Fecha só com o checklist completo. Fechado, o projeto não aceita conta nova, baixa nem estorno.</p>}
        {data.events.length > 0 && (
          <details className="text-[11px] text-muted-foreground"><summary className="cursor-pointer">Histórico</summary>
            <ul className="mt-1 space-y-0.5">{data.events.map((e, i) => (
              <li key={i}>{dateBr(isoDateSp(e.created_at))} · {e.event === "close" ? "Fechado" : e.event === "reopen" ? `Reaberto: ${e.reason}` : e.reason}{e.created_by_name ? ` · ${e.created_by_name}` : ""}</li>
            ))}</ul>
          </details>
        )}
      </div>

      <ReasonDialog open={reopenOpen} title={`Reabrir ${project.name}`} confirmLabel="Reabrir"
        description="Só um sócio pode reabrir. O motivo fica registrado; depois de ajustar, feche de novo."
        onClose={() => setReopenOpen(false)} onConfirm={async reason => { setReopenOpen(false); await run(`/projects/${project.id}/reopen`, { reason }, "Projeto reaberto"); }} />
    </div>
  );
}
