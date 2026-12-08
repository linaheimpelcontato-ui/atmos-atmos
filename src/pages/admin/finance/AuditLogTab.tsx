// Histórico geral do financeiro, só sócio (decisão #18): cada comando com quem, quando, motivo e o que mudou.
import { useCallback, useEffect, useState } from "react";
import { History, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { financeApiGet } from "@/lib/financeApi";
import { ChangeList, type FinanceChange, actionLabel, whenBr } from "@/components/admin/finance/changeLabels";
import { exportExcel } from "./reports";

interface Event { id: string; created_at: string; action: string; actor_id: string; actor_name: string | null; entity_id: string | null; reason: string | null; changes: FinanceChange[] }
interface Data { rows: Event[]; actors: { id: string; name: string | null }[]; actions: string[]; limit: number }
const ALL = "all";
const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground";

export default function AuditLogTab() {
  const [f, setF] = useState({ from: "", to: "", actor: ALL, action: ALL });
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const q = new URLSearchParams();
    if (f.from) q.set("from", f.from);
    if (f.to) q.set("to", f.to);
    if (f.actor !== ALL) q.set("actor_id", f.actor);
    if (f.action !== ALL) q.set("action", f.action);
    try { setData(await financeApiGet<Data>(`/audit-events?${q}`)); setError(null); }
    catch (e) { setError((e as Error).message || "Não foi possível carregar o histórico."); }
    finally { setLoading(false); }
  }, [f]);
  useEffect(() => { load(); }, [load]);

  const excel = () => data && exportExcel("historico-financeiro", [{ title: "Histórico do financeiro",
    head: ["Quando", "Quem", "Ação", "Motivo", "Mudanças"],
    rows: data.rows.map(e => [whenBr(e.created_at), e.actor_name ?? "", actionLabel(e.action), e.reason ?? "", String(e.changes.length)]) }]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-[1.5rem] border border-admin-border/60 bg-white p-4 shadow-sm">
        <div className="space-y-1"><Label className={LABEL} htmlFor="audit-from">De</Label><Input id="audit-from" type="date" className="h-9 w-40 text-xs" value={f.from} onChange={e => setF({ ...f, from: e.target.value })} /></div>
        <div className="space-y-1"><Label className={LABEL} htmlFor="audit-to">Até</Label><Input id="audit-to" type="date" className="h-9 w-40 text-xs" value={f.to} onChange={e => setF({ ...f, to: e.target.value })} /></div>
        <div className="space-y-1"><Label className={LABEL}>Quem</Label>
          <Select value={f.actor} onValueChange={v => setF({ ...f, actor: v })}>
            <SelectTrigger className="h-9 w-48 rounded-xl text-xs" aria-label="Quem"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={ALL}>Todos</SelectItem>{data?.actors.map(a => <SelectItem key={a.id} value={a.id}>{a.name ?? a.id.slice(0, 8)}</SelectItem>)}</SelectContent>
          </Select></div>
        <div className="space-y-1"><Label className={LABEL}>Ação</Label>
          <Select value={f.action} onValueChange={v => setF({ ...f, action: v })}>
            <SelectTrigger className="h-9 w-56 rounded-xl text-xs" aria-label="Ação"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={ALL}>Todas</SelectItem>{data?.actions.map(a => <SelectItem key={a} value={a}>{actionLabel(a)}</SelectItem>)}</SelectContent>
          </Select></div>
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="outline" onClick={excel} disabled={!data}>Exportar Excel</Button>
          <Button size="icon" variant="ghost" onClick={load} aria-label="Atualizar histórico"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /></Button>
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {data && (
        <div className="rounded-[1.5rem] border border-admin-border/60 bg-white p-4 shadow-sm" data-testid="audit-log">
          {data.rows.length === 0 && <p className="text-sm text-muted-foreground">Nada neste filtro.</p>}
          <ul className="divide-y divide-admin-border/40">{data.rows.map(e => (
            <li key={e.id} className="py-2 text-xs">
              <button type="button" className="flex w-full flex-wrap items-center gap-2 text-left" onClick={() => setOpen(open === e.id ? null : e.id)}>
                <History className="h-3.5 w-3.5 text-muted-foreground" />
                <span className="tabular-nums">{whenBr(e.created_at)}</span> · <strong>{actionLabel(e.action)}</strong> · {e.actor_name ?? "—"}
                {e.reason && <span className="text-muted-foreground">· {e.reason}</span>}
                {e.changes.length > 0 && <span className="ml-auto text-admin-primary">{e.changes.length} mudança(s)</span>}
              </button>
              {open === e.id && <div className="mt-2"><ChangeList changes={e.changes} /></div>}
            </li>
          ))}</ul>
          {data.rows.length >= data.limit && <p className="mt-2 text-[11px] text-muted-foreground">Mostrando os {data.limit} mais recentes; use as datas para ver outros.</p>}
        </div>
      )}
    </div>
  );
}
