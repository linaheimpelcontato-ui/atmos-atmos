// Impostos (§5.7 e §5.10; decisão #18 item 3): regime da ATMOS por período (Simples por dentro / por fora),
// regra de crédito CBS/IBS por regime do fornecedor, alíquotas de referência e o DAS. Tudo é parâmetro:
// vazio = "a verificar" com a contabilidade, nunca preenchido por suposição.
import { useCallback, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { useFinanceRole } from "@/hooks/useFinanceRole";
import { financeApiCommand, financeApiGet, financeApiPatch, FinanceApiException } from "@/lib/financeApi";
import { SUPPLIER_REGIME_LABEL, type SupplierRegime } from "./documents";
import { todaySp } from "./payables";

type Regime = { id: string; start_date: string; regime: "simples_dentro" | "simples_fora"; notes: string | null; version: number };
type Rule = { supplier_regime: SupplierRegime; credit_percent: string | null; notes: string | null; version: number };
type TaxConfig = {
  regimes: Regime[]; current_regime: Regime["regime"] | null; rules: Rule[]; cbs_rate: string | null; ibs_rate: string | null;
  settings: { das_rate: string | null; das_due_day: number | null; version: number };
};

export const ATMOS_REGIME_LABEL: Record<Regime["regime"], string> = {
  simples_dentro: "Simples Nacional · CBS/IBS por dentro (no DAS)",
  simples_fora: "Simples Nacional · CBS/IBS por fora",
};
const TH = "text-admin-primary/40 font-black uppercase tracking-widest text-[10px] p-3";
const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground";
const CARD = "bg-white rounded-[2rem] border border-admin-border/60 shadow-sm p-6 space-y-4";
const monthBr = (d: string) => `${d.slice(5, 7)}/${d.slice(0, 4)}`;
/** "8,8" → "8.80"; vazio → null; inválido → undefined. */
const pct = (raw: string): string | null | undefined => {
  const t = raw.trim().replace(",", ".");
  if (!t) return null;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t) || Number(t) > 100) return undefined;
  return Number(t).toFixed(2);
};
const toInput = (v: string | null) => (v == null ? "" : v.replace(".", ","));

export default function TaxTab() {
  const { toast } = useToast();
  const { role } = useFinanceRole();
  const canEdit = role === "admin" || role === "financeiro";
  const [cfg, setCfg] = useState<TaxConfig | null>(null);
  const [newRegime, setNewRegime] = useState({ month: "", regime: "" as "" | Regime["regime"], notes: "" });
  const [rules, setRules] = useState<Record<string, { percent: string; notes: string }>>({});
  const [rates, setRates] = useState({ cbs: "", ibs: "", das: "", dasDay: "" });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const c = await financeApiGet<TaxConfig>("/tax-config");
      setCfg(c);
      setRules(Object.fromEntries(c.rules.map(r => [r.supplier_regime, { percent: toInput(r.credit_percent), notes: r.notes ?? "" }])));
      setRates({ cbs: toInput(c.cbs_rate), ibs: toInput(c.ibs_rate), das: toInput(c.settings.das_rate), dasDay: c.settings.das_due_day ? String(c.settings.das_due_day) : "" });
    } catch (e) {
      toast({ title: "Erro ao carregar os impostos", description: (e as Error).message, variant: "destructive" });
    }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); toast({ title: ok }); await load(); }
    catch (e) {
      const conflict = e instanceof FinanceApiException && e.code === "VERSION_CONFLICT";
      toast({ title: "Não foi possível salvar", description: conflict ? "Alguém alterou estes parâmetros. Recarreguei; tente de novo." : (e as Error).message, variant: "destructive" });
      if (conflict) await load();
    } finally { setBusy(false); }
  };

  const addRegime = () => {
    if (!newRegime.month || !newRegime.regime) { toast({ title: "Escolha o mês de início e o regime", variant: "destructive" }); return; }
    run(() => financeApiCommand("/tax-regimes", { start_date: `${newRegime.month}-01`, regime: newRegime.regime, notes: newRegime.notes.trim() || null }), "Regime cadastrado")
      .then(() => setNewRegime({ month: "", regime: "", notes: "" }));
  };
  const saveRule = (r: Rule) => {
    const v = pct(rules[r.supplier_regime]?.percent ?? "");
    if (v === undefined) { toast({ title: "Percentual inválido", description: "Use um número de 0 a 100, ou deixe vazio (a verificar).", variant: "destructive" }); return; }
    run(() => financeApiPatch(`/cbs-ibs-rules/${r.supplier_regime}`, { expected_version: r.version, credit_percent: v, notes: rules[r.supplier_regime]?.notes.trim() || null }), "Regra salva");
  };
  const saveRates = () => {
    if (!cfg) return;
    const cbs = pct(rates.cbs), ibs = pct(rates.ibs), das = pct(rates.das);
    if (cbs === undefined || ibs === undefined || das === undefined || Number(cbs ?? 0) >= 100 || Number(ibs ?? 0) >= 100 || Number(das ?? 0) >= 100) {
      toast({ title: "Alíquota inválida", description: "Use um número como 8,8 ou deixe vazio (a verificar).", variant: "destructive" }); return;
    }
    const day = rates.dasDay.trim() ? Number(rates.dasDay) : null;
    if (day !== null && (!Number.isInteger(day) || day < 1 || day > 31)) { toast({ title: "Dia de vencimento inválido", variant: "destructive" }); return; }
    run(async () => {
      const after = await financeApiPatch<TaxConfig>("/cbs-ibs-rates", { expected_version: cfg.settings.version, cbs_rate: cbs, ibs_rate: ibs });
      await financeApiPatch("/tax-settings", { expected_version: after.settings.version, das_rate: das, das_due_day: day });
    }, "Alíquotas salvas");
  };

  if (!cfg) return <p className="text-sm text-muted-foreground p-6">Carregando...</p>;
  const today = todaySp();
  const currentId = cfg.regimes.filter(r => r.start_date <= today).at(-1)?.id;

  return (
    <div className="space-y-6">
      <section className={CARD}>
        <div>
          <h3 className="font-black text-admin-primary uppercase tracking-tight">Regime da ATMOS</h3>
          <p className="text-xs text-muted-foreground">Vale a partir do mês de início até o próximo cadastro. O crédito de CBS/IBS das notas recebidas só conta no regime por fora, pela competência da nota.</p>
        </div>
        {cfg.regimes.length === 0
          ? <p className="text-xs rounded-xl bg-amber-50 text-amber-900 p-3" role="alert">Nenhum regime cadastrado: o crédito CBS/IBS das notas fica "a verificar". O mês da troca de regime é ponto a confirmar com a contabilidade.</p>
          : (
            <Table className="text-xs" data-testid="tax-regimes">
              <TableHeader><TableRow><TableHead className={TH}>A partir de</TableHead><TableHead className={TH}>Regime</TableHead><TableHead className={TH}>Observação</TableHead><TableHead className={TH} /></TableRow></TableHeader>
              <TableBody>
                {cfg.regimes.map(r => (
                  <TableRow key={r.id}>
                    <TableCell className="font-mono">{monthBr(r.start_date)}</TableCell>
                    <TableCell>{ATMOS_REGIME_LABEL[r.regime]}{r.id === currentId ? " · vigente" : ""}</TableCell>
                    <TableCell>{r.notes ?? "—"}</TableCell>
                    <TableCell className="text-right">
                      {canEdit && <Button size="sm" variant="ghost" aria-label={`Excluir regime de ${monthBr(r.start_date)}`} disabled={busy}
                        onClick={() => run(() => financeApiCommand(`/tax-regimes/${r.id}/delete`, { expected_version: r.version }), "Regime excluído")}>
                        <Trash2 className="h-4 w-4" /></Button>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        {canEdit && (
          <div className="grid grid-cols-1 md:grid-cols-[10rem_1fr_1fr_auto] gap-3 items-end">
            <div className="space-y-1"><Label htmlFor="tx-month" className={LABEL}>Mês de início</Label><Input id="tx-month" type="month" value={newRegime.month} onChange={e => setNewRegime(n => ({ ...n, month: e.target.value }))} /></div>
            <div className="space-y-1"><Label className={LABEL}>Regime</Label>
              <Select value={newRegime.regime} onValueChange={v => setNewRegime(n => ({ ...n, regime: v as Regime["regime"] }))}>
                <SelectTrigger aria-label="Regime da ATMOS"><SelectValue placeholder="Escolher" /></SelectTrigger>
                <SelectContent>{(Object.keys(ATMOS_REGIME_LABEL) as Regime["regime"][]).map(k => <SelectItem key={k} value={k}>{ATMOS_REGIME_LABEL[k]}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="space-y-1"><Label htmlFor="tx-notes" className={LABEL}>Observação</Label><Input id="tx-notes" value={newRegime.notes} onChange={e => setNewRegime(n => ({ ...n, notes: e.target.value }))} /></div>
            <Button onClick={addRegime} disabled={busy}>Adicionar</Button>
          </div>
        )}
      </section>

      <section className={CARD}>
        <div>
          <h3 className="font-black text-admin-primary uppercase tracking-tight">Crédito CBS/IBS por regime do fornecedor</h3>
          <p className="text-xs text-muted-foreground">Quanto do CBS/IBS destacado na nota vira crédito, conforme o regime de quem emitiu. Vazio = a verificar com a contabilidade.</p>
        </div>
        <Table className="text-xs" data-testid="cbs-ibs-rules">
          <TableHeader><TableRow><TableHead className={TH}>Regime do fornecedor</TableHead><TableHead className={TH}>% do destacado</TableHead><TableHead className={TH}>Observação</TableHead><TableHead className={TH} /></TableRow></TableHeader>
          <TableBody>
            {cfg.rules.map(r => (
              <TableRow key={r.supplier_regime}>
                <TableCell className="font-bold">{SUPPLIER_REGIME_LABEL[r.supplier_regime]}</TableCell>
                <TableCell className="w-32">
                  <Input aria-label={`Crédito ${SUPPLIER_REGIME_LABEL[r.supplier_regime]}`} inputMode="decimal" className="font-mono" placeholder="A verificar" disabled={!canEdit}
                    value={rules[r.supplier_regime]?.percent ?? ""} onChange={e => setRules(x => ({ ...x, [r.supplier_regime]: { ...x[r.supplier_regime], percent: e.target.value } }))} />
                </TableCell>
                <TableCell>
                  <Input aria-label={`Observação ${SUPPLIER_REGIME_LABEL[r.supplier_regime]}`} disabled={!canEdit}
                    value={rules[r.supplier_regime]?.notes ?? ""} onChange={e => setRules(x => ({ ...x, [r.supplier_regime]: { ...x[r.supplier_regime], notes: e.target.value } }))} />
                </TableCell>
                <TableCell className="text-right">{canEdit && <Button size="sm" variant="outline" disabled={busy} onClick={() => saveRule(r)}>Salvar</Button>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <section className={CARD}>
        <div>
          <h3 className="font-black text-admin-primary uppercase tracking-tight">Alíquotas</h3>
          <p className="text-xs text-muted-foreground">CBS e IBS de referência (vazio = a verificar). DAS: alíquota do Simples usada na previsão mensal (aba Parâmetros: 6% ref. set/2026, a confirmar com a contabilidade) e dia de vencimento no mês seguinte.</p>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 items-end">
          <div className="space-y-1"><Label htmlFor="tx-cbs" className={LABEL}>CBS %</Label><Input id="tx-cbs" inputMode="decimal" className="font-mono" placeholder="A verificar" disabled={!canEdit} value={rates.cbs} onChange={e => setRates(r => ({ ...r, cbs: e.target.value }))} /></div>
          <div className="space-y-1"><Label htmlFor="tx-ibs" className={LABEL}>IBS %</Label><Input id="tx-ibs" inputMode="decimal" className="font-mono" placeholder="A verificar" disabled={!canEdit} value={rates.ibs} onChange={e => setRates(r => ({ ...r, ibs: e.target.value }))} /></div>
          <div className="space-y-1"><Label htmlFor="tx-das" className={LABEL}>DAS %</Label><Input id="tx-das" inputMode="decimal" className="font-mono" placeholder="A verificar" disabled={!canEdit} value={rates.das} onChange={e => setRates(r => ({ ...r, das: e.target.value }))} /></div>
          <div className="space-y-1"><Label htmlFor="tx-das-day" className={LABEL}>Vence no dia</Label><Input id="tx-das-day" inputMode="numeric" className="font-mono" disabled={!canEdit} value={rates.dasDay} onChange={e => setRates(r => ({ ...r, dasDay: e.target.value }))} /></div>
          {canEdit && <Button onClick={saveRates} disabled={busy}>Salvar alíquotas</Button>}
        </div>
      </section>
    </div>
  );
}
