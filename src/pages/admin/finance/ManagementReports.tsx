// Relatórios gerenciais (decisão #17, §5.8): DRE gerencial, fluxo de caixa e resultado por projeto,
// todos com Excel, PDF e filtros salvos.
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, Download, FileDown, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { financeApiGet } from "@/lib/financeApi";
import { supabase } from "@/integrations/supabase/client";
import SavedFilters from "@/components/admin/finance/SavedFilters";
import ProjectResultPanel from "@/components/admin/finance/ProjectResultPanel";
import { dateBr } from "./payables";
import {
  dreTable, exportExcel, exportPdf, monthShort, num, pct, presetRange,
  type CashProjection, type Dre, type DreDetailRow, type ExportTable, type PeriodPreset, type ProjectResult,
} from "./reports";

const db = supabase as any;
const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground";
const CARD = "rounded-[2rem] border border-admin-border/60 bg-white p-4 shadow-sm";
const ALL = "all";
type ProjectOption = { id: string; name: string; status: string; segment: string | null; start_date: string | null };

/** Período com atalhos (mês, semestre, ano) ou datas livres. */
function PeriodPicker({ preset, from, to, onChange }: { preset: PeriodPreset; from: string; to: string; onChange: (v: { preset: PeriodPreset; from: string; to: string }) => void }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="space-y-1"><Label className={LABEL}>Período</Label>
        <Select value={preset} onValueChange={v => onChange(v === "custom" ? { preset: "custom", from, to } : { preset: v as PeriodPreset, ...presetRange(v as Exclude<PeriodPreset, "custom">) })}>
          <SelectTrigger className="h-9 w-36 rounded-xl text-xs" aria-label="Período"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="month">Mês atual</SelectItem><SelectItem value="semester">Semestre atual</SelectItem><SelectItem value="year">Ano atual</SelectItem><SelectItem value="custom">Livre</SelectItem></SelectContent>
        </Select></div>
      <div className="space-y-1"><Label className={LABEL} htmlFor="rep-from">De</Label>
        <Input id="rep-from" type="date" className="h-9 w-40 text-xs" value={from} onChange={e => e.target.value && onChange({ preset: "custom", from: e.target.value, to })} /></div>
      <div className="space-y-1"><Label className={LABEL} htmlFor="rep-to">Até</Label>
        <Input id="rep-to" type="date" className="h-9 w-40 text-xs" value={to} onChange={e => e.target.value && onChange({ preset: "custom", from, to: e.target.value })} /></div>
    </div>
  );
}

function ExportButtons({ name, tables }: { name: string; tables: () => ExportTable[] }) {
  const { toast } = useToast();
  return (
    <div className="flex gap-1">
      <Button size="sm" variant="outline" className="h-9 rounded-xl text-xs" onClick={() => exportExcel(name, tables())}><Download className="mr-1 h-3.5 w-3.5" />Excel</Button>
      <Button size="sm" variant="outline" className="h-9 rounded-xl text-xs" onClick={() => exportPdf(name, tables()).catch(e => toast({ title: "PDF não gerado", description: (e as Error).message, variant: "destructive" }))}>
        <FileDown className="mr-1 h-3.5 w-3.5" />PDF</Button>
    </div>
  );
}

function useProjects() {
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  useEffect(() => { financeApiGet<{ rows: ProjectOption[] }>("/projects").then(r => setProjects(r.rows ?? [])).catch(() => setProjects([])); }, []);
  return projects;
}

function ErrorBox({ text }: { text: string }) {
  return <div role="alert" className="flex items-start gap-2 rounded-2xl border border-destructive/20 bg-destructive/5 p-3 text-xs text-destructive"><AlertCircle className="h-4 w-4 shrink-0" />{text}</div>;
}

// ───────────────────────── DRE gerencial ─────────────────────────
type DreFilters = { preset: PeriodPreset; from: string; to: string; basis: "competence" | "cash"; segment: string; project: string };

export function ManagementDreReport() {
  const projects = useProjects();
  const [f, setF] = useState<DreFilters>({ preset: "year", ...presetRange("year"), basis: "competence", segment: ALL, project: ALL });
  const [data, setData] = useState<Dre | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [cell, setCell] = useState<{ title: string; query: string } | null>(null);

  const query = useMemo(() => {
    const q = new URLSearchParams({ from: f.from, to: f.to, basis: f.basis });
    if (f.segment !== ALL) q.set("segment", f.segment);
    if (f.project !== ALL) q.set("project_id", f.project);
    return q;
  }, [f]);
  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await financeApiGet<Dre>(`/reports/management-dre?${query}`)); setError(null); }
    catch (e) { setError((e as Error).message || "Não foi possível montar a DRE."); setData(null); }
    finally { setLoading(false); }
  }, [query]);
  useEffect(() => { load(); }, [load]);

  const openCell = (title: string, extra: Record<string, string>) => {
    const q = new URLSearchParams(query); for (const [k, v] of Object.entries(extra)) q.set(k, v);
    setCell({ title, query: q.toString() });
  };
  const subAfter = (key: string) => data?.subtotals.filter(s => s.after === key) ?? [];
  const cellBtn = (v: string, title: string, extra: Record<string, string>) => (
    <button type="button" className="tabular-nums hover:underline" onClick={() => openCell(title, extra)}>{num(v)}</button>
  );

  return (
    <div className="space-y-4">
      <div className={`${CARD} flex flex-wrap items-end gap-3`}>
        <PeriodPicker preset={f.preset} from={f.from} to={f.to} onChange={v => setF({ ...f, ...v })} />
        <div className="space-y-1"><Label className={LABEL}>Base</Label>
          <Select value={f.basis} onValueChange={v => setF({ ...f, basis: v as DreFilters["basis"] })}>
            <SelectTrigger className="h-9 w-36 rounded-xl text-xs" aria-label="Base"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="competence">Competência</SelectItem><SelectItem value="cash">Caixa</SelectItem></SelectContent>
          </Select></div>
        <div className="space-y-1"><Label className={LABEL}>Cliente</Label>
          <Select value={f.segment} onValueChange={v => setF({ ...f, segment: v })}>
            <SelectTrigger className="h-9 w-28 rounded-xl text-xs" aria-label="Tipo de cliente"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={ALL}>Todos</SelectItem><SelectItem value="b2c">B2C</SelectItem><SelectItem value="b2b">B2B</SelectItem></SelectContent>
          </Select></div>
        <div className="space-y-1"><Label className={LABEL}>Projeto</Label>
          <Select value={f.project} onValueChange={v => setF({ ...f, project: v })}>
            <SelectTrigger className="h-9 w-52 rounded-xl text-xs" aria-label="Projeto"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={ALL}>Todos (inclui empresa)</SelectItem>{projects.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
          </Select></div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <SavedFilters screen="dre-gerencial" current={f} onApply={v => setF({ ...f, ...v })} />
          {data && <ExportButtons name={`dre-gerencial-${f.from}-${f.to}`} tables={() => [dreTable(data)]} />}
          <Button size="icon" variant="ghost" onClick={load} aria-label="Atualizar DRE"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /></Button>
        </div>
      </div>
      {error && <ErrorBox text={error} />}
      {data && (data.pending_counts.unclassified > 0 || data.pending_counts.missing_competence > 0) && (
        <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
          {data.pending_counts.unclassified > 0 && <>{data.pending_counts.unclassified} lançamento(s) sem conta do plano (seção "Sem classificação"). </>}
          {data.pending_counts.missing_competence > 0 && <>{data.pending_counts.missing_competence} conta(s) sem competência ficam fora da DRE por competência.</>}
        </p>
      )}
      {data && (
        <div className={`${CARD} overflow-x-auto`}>
          <Table className="text-xs" data-testid="dre-table">
            <TableHeader><TableRow>
              <TableHead className="min-w-[240px]">Conta</TableHead>
              {data.months.map(m => <TableHead key={m} className="text-right">{monthShort(m)}</TableHead>)}
              <TableHead className="text-right">Total</TableHead><TableHead className="text-right">% RB</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {data.sections.map(s => (
                <Fragment key={s.key}>
                  <TableRow className="bg-admin-muted/30 font-black" data-testid={`dre-section-${s.key}`}>
                    <TableCell>{s.label}</TableCell>
                    {data.months.map(m => <TableCell key={m} className="text-right">{cellBtn(s.months[m] ?? "0", `${s.label} · ${monthShort(m)}`, { section: s.key, month: m })}</TableCell>)}
                    <TableCell className="text-right">{cellBtn(s.total, s.label, { section: s.key })}</TableCell>
                    <TableCell className="text-right">{pct(s.percent)}</TableCell>
                  </TableRow>
                  {s.rows.map(r => (
                    <TableRow key={`${s.key}-${r.account_id ?? "none"}`}>
                      <TableCell className="pl-6">{r.code ? `${r.code} ` : ""}{r.name}</TableCell>
                      {data.months.map(m => <TableCell key={m} className="text-right">{cellBtn(r.months[m] ?? "0", `${r.name} · ${monthShort(m)}`, { account_id: r.account_id ?? "none", month: m })}</TableCell>)}
                      <TableCell className="text-right">{cellBtn(r.total, r.name, { account_id: r.account_id ?? "none" })}</TableCell>
                      <TableCell className="text-right">{pct(r.percent)}</TableCell>
                    </TableRow>
                  ))}
                  {subAfter(s.key).map(sub => (
                    <TableRow key={sub.key} className="border-t-2 font-black text-admin-primary" data-testid={`dre-sub-${sub.key}`}>
                      <TableCell>= {sub.label}</TableCell>
                      {data.months.map(m => <TableCell key={m} className="text-right">{cellBtn(sub.months[m] ?? "0", `${sub.label} · ${monthShort(m)}`, { section: sub.key, month: m })}</TableCell>)}
                      <TableCell className="text-right">{cellBtn(sub.total, sub.label, { section: sub.key })}</TableCell>
                      <TableCell className="text-right">{pct(sub.percent)}</TableCell>
                    </TableRow>
                  ))}
                </Fragment>
              ))}
              {data.subtotals.filter(x => !data.sections.some(s => s.key === x.after)).map(sub => (
                <TableRow key={sub.key} className="border-t-2 font-black text-admin-primary" data-testid={`dre-sub-${sub.key}`}>
                  <TableCell>= {sub.label}</TableCell>
                  {data.months.map(m => <TableCell key={m} className="text-right">{cellBtn(sub.months[m] ?? "0", `${sub.label} · ${monthShort(m)}`, { section: sub.key, month: m })}</TableCell>)}
                  <TableCell className="text-right">{cellBtn(sub.total, sub.label, { section: sub.key })}</TableCell>
                  <TableCell className="text-right">{pct(sub.percent)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="mt-2 text-[11px] text-muted-foreground">Clique num valor para ver os lançamentos. Contas Não DRE (transferências, aportes, reembolsos, retiradas) ficam fora. {data.basis === "competence" ? "Por competência, conta quitada com diferença entra pelo valor realizado." : "Por caixa, entra cada baixa na data dela."}</p>
        </div>
      )}
      <DreDetailDialog cell={cell} onClose={() => setCell(null)} />
    </div>
  );
}

function DreDetailDialog({ cell, onClose }: { cell: { title: string; query: string } | null; onClose: () => void }) {
  const [rows, setRows] = useState<DreDetailRow[] | null>(null);
  const [total, setTotal] = useState("0");
  const [truncated, setTruncated] = useState(false);
  useEffect(() => {
    if (!cell) return;
    setRows(null);
    financeApiGet<{ rows: DreDetailRow[]; total: string; truncated: boolean }>(`/reports/management-dre/detail?${cell.query}`)
      .then(r => { setRows(r.rows); setTotal(r.total); setTruncated(r.truncated); }).catch(() => setRows([]));
  }, [cell]);
  return (
    <Dialog open={!!cell} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{cell?.title}</DialogTitle><DialogDescription>Lançamentos que formam o valor · total {num(total)}{truncated ? " (mostrando os 500 primeiros)" : ""}</DialogDescription></DialogHeader>
        {!rows ? <p className="text-xs text-muted-foreground">Carregando…</p> : (
          <Table className="text-xs">
            <TableHeader><TableRow><TableHead>Data</TableHead><TableHead>Descrição</TableHead><TableHead>Contraparte</TableHead><TableHead>Conta</TableHead><TableHead>Projeto</TableHead><TableHead className="text-right">Valor</TableHead></TableRow></TableHeader>
            <TableBody>
              {rows.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Nenhum lançamento.</TableCell></TableRow>}
              {rows.map(r => (
                <TableRow key={r.movement_id}>
                  <TableCell>{dateBr(r.date)}</TableCell><TableCell>{r.description}</TableCell><TableCell>{r.counterparty ?? "—"}</TableCell>
                  <TableCell>{r.account_code ?? "—"}</TableCell><TableCell>{r.project_name ?? "—"}</TableCell>
                  <TableCell className={`text-right tabular-nums ${Number(r.value) < 0 ? "text-red-700" : "text-green-700"}`}>{num(r.value)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ───────────────────────── Fluxo de caixa ─────────────────────────
type CashFilters = { preset: PeriodPreset; from: string; to: string; granularity: "day" | "week" | "month"; bank: string };
const GRAN: Record<CashFilters["granularity"], string> = { day: "Diário", week: "Semanal", month: "Mensal" };

export function CashProjectionReport() {
  const [banks, setBanks] = useState<{ id: string; name: string }[]>([]);
  const [f, setF] = useState<CashFilters>({ preset: "year", ...presetRange("year"), granularity: "month", bank: ALL });
  const [data, setData] = useState<CashProjection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => { db.from("bank_accounts").select("id,name").order("name").then(({ data: b }: any) => setBanks(b ?? [])); }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const q = new URLSearchParams({ from: f.from, to: f.to, granularity: f.granularity });
    if (f.bank !== ALL) q.set("bank_account_id", f.bank);
    try { setData(await financeApiGet<CashProjection>(`/reports/cash-projection?${q}`)); setError(null); }
    catch (e) { setError((e as Error).message || "Não foi possível montar o fluxo de caixa."); setData(null); }
    finally { setLoading(false); }
  }, [f]);
  useEffect(() => { load(); }, [load]);

  const periodLabel = (p: { start: string; finish: string }) =>
    f.granularity === "month" ? monthShort(p.start.slice(0, 7)) : f.granularity === "week" ? `${dateBr(p.start).slice(0, 5)}–${dateBr(p.finish).slice(0, 5)}` : dateBr(p.start);
  const tables = (): ExportTable[] => data ? [{
    title: "Fluxo de caixa", subtitle: `${GRAN[f.granularity]} · ${dateBr(data.from)} a ${dateBr(data.to)} · realizado até ${dateBr(data.today)}, projetado depois`,
    head: ["Período", "Saldo inicial", "Entradas realizadas", "Saídas realizadas", "Entradas previstas", "Saídas previstas", "Saldo final"],
    rows: data.periods.map(p => [periodLabel(p), num(p.opening), num(p.inflow_realized), num(p.outflow_realized), num(p.inflow_projected), num(p.outflow_projected), num(p.closing)]),
  }, {
    title: "Saldo por conta", head: ["Conta", "Saldo inicial", "Entradas", "Saídas", "Saldo realizado"],
    rows: data.banks.map(b => [b.name, num(b.opening), num(b.inflows), num(b.outflows), num(b.closing)]),
  }] : [];

  return (
    <div className="space-y-4">
      <div className={`${CARD} flex flex-wrap items-end gap-3`}>
        <PeriodPicker preset={f.preset} from={f.from} to={f.to} onChange={v => setF({ ...f, ...v })} />
        <div className="space-y-1"><Label className={LABEL}>Visão</Label>
          <Select value={f.granularity} onValueChange={v => setF({ ...f, granularity: v as CashFilters["granularity"] })}>
            <SelectTrigger className="h-9 w-32 rounded-xl text-xs" aria-label="Visão"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(GRAN).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
          </Select></div>
        <div className="space-y-1"><Label className={LABEL}>Conta</Label>
          <Select value={f.bank} onValueChange={v => setF({ ...f, bank: v })}>
            <SelectTrigger className="h-9 w-48 rounded-xl text-xs" aria-label="Conta bancária"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={ALL}>Todas as contas</SelectItem>{banks.map(b => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}</SelectContent>
          </Select></div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <SavedFilters screen="fluxo-caixa" current={f} onApply={v => setF({ ...f, ...v })} />
          {data && <ExportButtons name={`fluxo-caixa-${f.from}-${f.to}`} tables={tables} />}
          <Button size="icon" variant="ghost" onClick={load} aria-label="Atualizar fluxo"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /></Button>
        </div>
      </div>
      {error && <ErrorBox text={error} />}
      {data && (
        <>
          <div className={`${CARD} overflow-x-auto`}>
            <Table className="text-xs" data-testid="cash-table">
              <TableHeader><TableRow>
                <TableHead>Período</TableHead><TableHead className="text-right">Saldo inicial</TableHead>
                <TableHead className="text-right">Entradas realizadas</TableHead><TableHead className="text-right">Saídas realizadas</TableHead>
                <TableHead className="text-right">Entradas previstas</TableHead><TableHead className="text-right">Saídas previstas</TableHead>
                <TableHead className="text-right">Saldo final</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {data.periods.map(p => {
                  const future = p.start > data.today;
                  return (
                    <TableRow key={p.start} className={future ? "bg-admin-muted/10" : ""}>
                      <TableCell className="font-bold">{periodLabel(p)}{future && <Badge variant="outline" className="ml-2 text-[9px]">projetado</Badge>}
                        {Number(p.overdue_projected) > 0 && <span className="block text-[10px] font-normal text-amber-700">previstos incluem {num(p.overdue_projected)} vencidos (a receber + a pagar)</span>}</TableCell>
                      <TableCell className="text-right tabular-nums">{num(p.opening)}</TableCell>
                      <TableCell className="text-right tabular-nums text-green-700">{num(p.inflow_realized)}</TableCell>
                      <TableCell className="text-right tabular-nums text-red-700">{num(p.outflow_realized)}</TableCell>
                      <TableCell className="text-right tabular-nums text-green-700/70">{num(p.inflow_projected)}</TableCell>
                      <TableCell className="text-right tabular-nums text-red-700/70">{num(p.outflow_projected)}</TableCell>
                      <TableCell className={`text-right font-black tabular-nums ${Number(p.closing) < 0 ? "text-red-700" : ""}`}>{num(p.closing)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <p className="mt-2 text-[11px] text-muted-foreground">Realizado = baixas nas contas bancárias (pago pela sócia fica fora). Previsto = saldo em aberto das contas pelo vencimento, a partir de hoje; vencidas entram hoje.</p>
          </div>
          <div className={CARD}>
            <p className={LABEL}>Saldo por conta</p>
            <Table className="text-xs">
              <TableHeader><TableRow><TableHead>Conta</TableHead><TableHead className="text-right">Saldo inicial</TableHead><TableHead className="text-right">Entradas</TableHead><TableHead className="text-right">Saídas</TableHead><TableHead className="text-right">Saldo realizado</TableHead></TableRow></TableHeader>
              <TableBody>{data.banks.map(b => (
                <TableRow key={b.bank_account_id}><TableCell>{b.name}{!b.is_active && " (inativa)"}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(b.opening)}</TableCell><TableCell className="text-right tabular-nums">{num(b.inflows)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(b.outflows)}</TableCell><TableCell className="text-right font-bold tabular-nums">{num(b.closing)}</TableCell></TableRow>
              ))}</TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}

// ───────────────────────── Resultado por projeto ─────────────────────────
type ProjectFilters = { status: string; segment: string };
const PSTATUS: Record<string, string> = { open: "Aberto", closed: "Fechado", cancelled: "Cancelado" };

export function ProjectResultsReport() {
  const projects = useProjects();
  const [f, setF] = useState<ProjectFilters>({ status: ALL, segment: ALL });
  const [results, setResults] = useState<Record<string, ProjectResult>>({});
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const shown = useMemo(() => projects.filter(p => (f.status === ALL || p.status === f.status) && (f.segment === ALL || p.segment === f.segment)).slice(0, 60), [projects, f]);

  const load = useCallback(async () => {
    setLoading(true);
    const out: Record<string, ProjectResult> = {};
    await Promise.all(shown.map(async p => { try { out[p.id] = await financeApiGet<ProjectResult>(`/projects/${p.id}/result`); } catch { /* sem acesso */ } }));
    setResults(out); setLoading(false);
  }, [shown]);
  useEffect(() => { load(); }, [load]);

  // Consolidado por conta do plano (categoria gerencial) nos projetos filtrados.
  const byAccount = useMemo(() => {
    const m = new Map<string, { label: string; kind: string; planned: number; realized: number }>();
    for (const r of Object.values(results)) for (const a of r.accounts) {
      const k = `${a.kind}|${a.account_id ?? "none"}`;
      const cur = m.get(k) ?? { label: `${a.account_code ? `${a.account_code} ` : ""}${a.account_name}`, kind: a.kind, planned: 0, realized: 0 };
      cur.planned += Number(a.planned); cur.realized += Number(a.realized); m.set(k, cur);
    }
    return [...m.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label));
  }, [results]);
  const KIND: Record<string, string> = { revenue: "Receita", cost: "Custo", seller: "Comissão", outside: "Fora do resultado" };

  const tables = (): ExportTable[] => [{
    title: "Resultado por projeto", subtitle: "Previsto × realizado (margem de contribuição = receita − DAS rateado − custos)",
    head: ["Projeto", "Situação", "Receita prev.", "Receita real.", "Custos prev.", "Custos real.", "Margem prev.", "Margem real.", "Margem % real.", "Lucro real."], textColumns: [1],
    rows: shown.filter(p => results[p.id]).map(p => { const r = results[p.id]; return [p.name, PSTATUS[p.status] ?? p.status, num(r.planned.revenue), num(r.realized.revenue),
      num(r.planned.costs), num(r.realized.costs), num(r.planned.contribution), num(r.realized.contribution), pct(r.realized.margin_percent), num(r.realized.profit)]; }),
  }, {
    title: "Consolidado por conta", head: ["Tipo", "Conta", "Previsto", "Realizado", "Diferença"], textColumns: [1],
    rows: byAccount.map(a => [KIND[a.kind] ?? a.kind, a.label, num(a.planned), num(a.realized), num(a.realized - a.planned)]),
  }];

  return (
    <div className="space-y-4">
      <div className={`${CARD} flex flex-wrap items-end gap-3`}>
        <div className="space-y-1"><Label className={LABEL}>Situação</Label>
          <Select value={f.status} onValueChange={v => setF({ ...f, status: v })}>
            <SelectTrigger className="h-9 w-32 rounded-xl text-xs" aria-label="Situação do projeto"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={ALL}>Todas</SelectItem>{Object.entries(PSTATUS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
          </Select></div>
        <div className="space-y-1"><Label className={LABEL}>Cliente</Label>
          <Select value={f.segment} onValueChange={v => setF({ ...f, segment: v })}>
            <SelectTrigger className="h-9 w-28 rounded-xl text-xs" aria-label="Tipo de cliente"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={ALL}>Todos</SelectItem><SelectItem value="b2c">B2C</SelectItem><SelectItem value="b2b">B2B</SelectItem></SelectContent>
          </Select></div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <SavedFilters screen="resultado-projetos" current={f} onApply={v => setF({ ...f, ...v })} />
          <ExportButtons name="resultado-por-projeto" tables={tables} />
          <Button size="icon" variant="ghost" onClick={load} aria-label="Atualizar resultados"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /></Button>
        </div>
      </div>
      <div className={`${CARD} overflow-x-auto`}>
        <Table className="text-xs" data-testid="project-results">
          <TableHeader><TableRow>
            <TableHead>Projeto</TableHead><TableHead>Situação</TableHead>
            <TableHead className="text-right">Receita prev. / real.</TableHead><TableHead className="text-right">Custos prev. / real.</TableHead>
            <TableHead className="text-right">Margem prev. / real.</TableHead><TableHead className="text-right">Margem %</TableHead><TableHead className="text-right">Lucro real.</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {shown.length === 0 && <TableRow><TableCell colSpan={7} className="py-6 text-center text-muted-foreground">Nenhum projeto neste filtro.</TableCell></TableRow>}
            {shown.map(p => { const r = results[p.id]; return (
              <TableRow key={p.id} className="cursor-pointer hover:bg-admin-muted/30" onClick={() => setOpen(p.id)}>
                <TableCell className="font-bold">{p.name}</TableCell><TableCell>{PSTATUS[p.status] ?? p.status}</TableCell>
                {r ? <>
                  <TableCell className="text-right tabular-nums">{num(r.planned.revenue)} / {num(r.realized.revenue)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(r.planned.costs)} / {num(r.realized.costs)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(r.planned.contribution)} / {num(r.realized.contribution)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pct(r.planned.margin_percent)} / {pct(r.realized.margin_percent)}</TableCell>
                  <TableCell className="text-right font-bold tabular-nums">{num(r.realized.profit)}</TableCell>
                </> : <TableCell colSpan={5} className="text-muted-foreground">{loading ? "Carregando…" : "—"}</TableCell>}
              </TableRow>); })}
          </TableBody>
        </Table>
        {projects.length > 60 && <p className="mt-2 text-[11px] text-muted-foreground">Mostrando 60 projetos; use os filtros para ver outros.</p>}
      </div>
      {byAccount.length > 0 && (
        <div className={CARD}>
          <p className={LABEL}>Consolidado por conta do plano (projetos filtrados)</p>
          <Table className="text-xs">
            <TableHeader><TableRow><TableHead>Tipo</TableHead><TableHead>Conta</TableHead><TableHead className="text-right">Previsto</TableHead><TableHead className="text-right">Realizado</TableHead><TableHead className="text-right">Diferença</TableHead></TableRow></TableHeader>
            <TableBody>{byAccount.map(a => (
              <TableRow key={`${a.kind}-${a.label}`}><TableCell>{KIND[a.kind] ?? a.kind}</TableCell><TableCell>{a.label}</TableCell>
                <TableCell className="text-right tabular-nums">{num(a.planned)}</TableCell><TableCell className="text-right tabular-nums">{num(a.realized)}</TableCell>
                <TableCell className="text-right tabular-nums">{num(a.realized - a.planned)}</TableCell></TableRow>
            ))}</TableBody>
          </Table>
        </div>
      )}
      <Dialog open={!!open} onOpenChange={o => !o && setOpen(null)}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{projects.find(p => p.id === open)?.name}</DialogTitle><DialogDescription>Previsto × realizado e fechamento</DialogDescription></DialogHeader>
          {open && <ProjectResultPanel projectId={open} onChanged={load} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
