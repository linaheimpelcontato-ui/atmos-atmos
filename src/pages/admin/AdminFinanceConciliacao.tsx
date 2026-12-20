// Conciliação bancária (decisão #16, §5.8/§5.13): resumo por mês e conta igual à aba Resumo da planilha,
// extrato do mês com vínculos e sugestões, lançamento pela linha, saldo do banco, fechar e reabrir o mês.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AlertCircle, CheckCheck, Download, Link2, Lock, LockOpen, Plus, RefreshCw, Undo2, Upload } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useFinanceRole } from "@/hooks/useFinanceRole";
import { financeApiCommand, financeApiGet, FinanceApiException } from "@/lib/financeApi";
import { dateBr, isoDateSp, money, type PaymentMethodOption } from "./finance/payables";
import {
  SITUATIONS, currentMonth, lineCents, monthName, parseSignedMoney, recErrorText, suggestionAllocation,
  type MonthSummary, type Statement, type StatementLine,
} from "./finance/reconciliation";
import { exportExcel, num } from "./finance/reports";
import { ImportDialog, LineEntryDialog, MatchDialog, ReasonDialog } from "./finance/ReconciliationDialogs";

const db = supabase as any;
type Option = { id: string; name: string };
type AccountOption = { id: string; code: string; name: string };
const TH = "text-admin-primary/40 font-black uppercase tracking-widest text-[10px] p-3";
const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground";
const signedMoney = (cents: number) => `${cents < 0 ? "−" : "+"}${money(Math.abs(cents) / 100)}`;
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const apiCode = (e: unknown) => (e instanceof FinanceApiException ? e.code : undefined);

function SituationBadge({ s }: { s: MonthSummary["situation"] }) {
  return <Badge variant="outline" className={`rounded-lg text-[10px] font-bold ${SITUATIONS[s].style}`}>{SITUATIONS[s].label}</Badge>;
}

export default function AdminFinanceConciliacao() {
  // Contabilidade só lê e exporta (decisão #18); o servidor já recusa, aqui só somem os botões.
  const readOnly = useFinanceRole().role === "contabilidade";
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const [banks, setBanks] = useState<Option[]>([]);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [projects, setProjects] = useState<Option[]>([]);
  const [suppliers, setSuppliers] = useState<Option[]>([]);
  const [methods, setMethods] = useState<PaymentMethodOption[]>([]);
  const bankId = params.get("conta") ?? "";
  const month = params.get("mes") ?? currentMonth();
  const tab = params.get("aba") === "extrato" ? "extrato" : "resumo";
  const setQuery = useCallback((next: Record<string, string>) => setParams(p => {
    const q = new URLSearchParams(p); for (const [k, v] of Object.entries(next)) q.set(k, v); return q;
  }, { replace: true }), [setParams]);

  const [months, setMonths] = useState<MonthSummary[]>([]);
  const [statement, setStatement] = useState<Statement | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"todas" | "sem" | "com">("sem");
  const [balanceInput, setBalanceInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [matchLine, setMatchLine] = useState<StatementLine | null>(null);
  const [entryLine, setEntryLine] = useState<StatementLine | null>(null);
  const [undoLine, setUndoLine] = useState<StatementLine | null>(null);
  const [reopenOpen, setReopenOpen] = useState(false);

  // Cadastros de apoio (uma vez).
  useEffect(() => {
    db.from("bank_accounts").select("id,name").eq("is_active", true).order("name").then(({ data }: any) => setBanks(data ?? []));
    db.from("chart_of_accounts").select("id,code,name").eq("is_active", true).order("code").then(({ data }: any) => setAccounts(data ?? []));
    db.from("suppliers").select("id,name").order("name").then(({ data }: any) => setSuppliers(data ?? []));
    financeApiGet<{ rows: Option[] }>("/projects").then(r => setProjects(r.rows ?? [])).catch(() => setProjects([]));
    financeApiGet<{ rows: PaymentMethodOption[] }>("/payment-methods").then(r => setMethods(r.rows ?? [])).catch(() => setMethods([]));
  }, []);
  useEffect(() => { if (!bankId && banks.length) setQuery({ conta: banks[0].id }); }, [bankId, banks, setQuery]);
  const bank = banks.find(b => b.id === bankId) ?? null;

  const load = useCallback(async () => {
    if (!bankId) return;
    setLoading(true);
    try {
      if (tab === "resumo") {
        const r = await financeApiGet<{ rows: MonthSummary[] }>(`/bank-months?bank_account_id=${bankId}`);
        setMonths(r.rows ?? []);
      } else {
        const r = await financeApiGet<Statement>(`/bank-statement?bank_account_id=${bankId}&month=${month}`);
        setStatement(r);
        setBalanceInput(r.summary.bank_balance !== null ? Number(r.summary.bank_balance).toFixed(2).replace(".", ",") : "");
      }
      setError(null);
    } catch (e) {
      setError((e as Error).message || "Não foi possível carregar a conciliação.");
    } finally { setLoading(false); }
  }, [bankId, tab, month]);
  useEffect(() => { load(); }, [load]);

  const s = statement?.summary;
  const closed = s?.situation === "fechado";
  const lines = useMemo(() => (statement?.lines ?? []).filter(l => filter === "todas" || (filter === "sem" ? !l.matched : l.matched)), [statement, filter]);
  // Meses antes do saldo de abertura não têm o que conciliar: ficam fora do resumo.
  const shownMonths = months.filter(m => m.situation !== "antes_abertura");
  const uniqueExact = (statement?.lines ?? []).filter(l => !l.matched && l.unique_exact && l.suggestion);

  const fail = (title: string, e: unknown) => toast({ title, description: recErrorText(apiCode(e), (e as Error).message), variant: "destructive" });

  const confirmExact = async (items: StatementLine[]) => {
    if (!items.length) return;
    setBusy(true);
    try {
      await financeApiCommand("/bank-matches/batch", { items: items.map(l => ({ line_id: l.id, expected_version: l.version, allocations: [suggestionAllocation(l.suggestion!)] })) });
      toast({ title: items.length === 1 ? "Linha vinculada" : `${items.length} linhas vinculadas` });
    } catch (e) { fail("Não foi possível vincular", e); } finally { setBusy(false); load(); }
  };

  const saveBalance = async () => {
    if (!s) return;
    const v = parseSignedMoney(balanceInput);
    if (v === undefined) return toast({ title: "Saldo inválido", description: "Use, por exemplo, 79.474,64 ou -120,00.", variant: "destructive" });
    setBusy(true);
    try {
      await financeApiCommand("/bank-months/balance", { bank_account_id: bankId, month, expected_version: s.version, bank_balance: v });
      toast({ title: v === null ? "Saldo do banco apagado" : "Saldo do banco salvo" });
    } catch (e) { fail("Não foi possível salvar o saldo", e); } finally { setBusy(false); load(); }
  };

  const closeMonth = async () => {
    if (!s) return;
    setBusy(true);
    try {
      await financeApiCommand("/bank-months/close", { bank_account_id: bankId, month, expected_version: s.version });
      toast({ title: `Mês fechado: ${monthName(month)}`, description: "Baixas, estornos e vínculos com data neste mês nesta conta ficam travados." });
    } catch (e) { fail("Não foi possível fechar o mês", e); } finally { setBusy(false); load(); }
  };

  const openMonth = (m: MonthSummary) => setQuery({ aba: "extrato", mes: m.month.slice(0, 7) });

  // Exportar a tela em Excel (decisão #17): o resumo por mês ou o extrato do mês, como estão na tela.
  const exportScreen = () => {
    const name = bank?.name ?? "conta";
    if (tab === "resumo") {
      exportExcel(`conciliacao-${name}`, [{
        title: `Conciliação · ${name}`, head: ["Mês", "Saldo inicial", "Entradas", "Saídas", "Rendimento", "Saldo calculado", "Saldo do banco", "Diferença", "Situação", "Linhas sem vínculo", "Baixas sem linha"],
        rows: shownMonths.map(m => [cap(monthName(m.month)), num(m.opening), num(m.inflows), num(m.outflows), num(m.income), num(m.calculated),
          m.bank_balance !== null ? num(m.bank_balance) : "", m.difference !== null ? num(m.difference) : "", SITUATIONS[m.situation].label, m.unmatched_lines, m.unmatched_settlements]),
      }]);
    } else if (statement) {
      exportExcel(`extrato-${name}-${month}`, [{
        title: `Extrato · ${name} · ${cap(monthName(statement.summary.month))}`, head: ["Data", "Descrição", "Valor", "Vinculada", "Vínculos"],
        rows: statement.lines.map(l => [dateBr(l.date), l.description, num((l.direction === "debit" ? -1 : 1) * Math.abs(Number(l.amount))), l.matched ? "Sim" : "Não",
          l.matches.map(m => m.description).join("; ")]),
      }, {
        title: "Baixas sem linha", head: ["Data", "Descrição", "Contraparte", "Valor"],
        rows: statement.unmatched_settlements.map(u => [dateBr(u.effective_date), u.description, u.counterparty ?? "", num((u.direction === "debit" ? -1 : 1) * Math.abs(Number(u.amount)))]),
      }]);
    }
  };

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-full mx-auto">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-admin-primary/10"><Link2 className="h-6 w-6 text-admin-primary" /></div>
            <h1 className="text-3xl font-black tracking-tight text-admin-primary">Conciliação bancária</h1>
          </div>
          <p className="ml-14 text-sm font-medium text-muted-foreground">Extrato × baixas do sistema, mês a mês e por conta. O mês só fecha com diferença zero.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={bankId} onValueChange={v => setQuery({ conta: v })}>
            <SelectTrigger className="h-10 w-56 rounded-xl text-xs font-bold" aria-label="Conta bancária"><SelectValue placeholder="Conta bancária" /></SelectTrigger>
            <SelectContent>{banks.map(b => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}</SelectContent>
          </Select>
          {!readOnly && <Button onClick={() => setImportOpen(true)} disabled={!bank} className="rounded-xl"><Upload className="mr-2 h-4 w-4" />Importar extrato</Button>}
          <Button variant="outline" className="rounded-xl" disabled={tab === "resumo" ? !shownMonths.length : !statement} onClick={exportScreen}><Download className="mr-2 h-4 w-4" />Exportar Excel</Button>
          <Button variant="ghost" onClick={load} disabled={loading} className="rounded-xl" aria-label="Atualizar"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /></Button>
        </div>
      </div>

      {error && <div role="alert" className="flex items-start gap-3 rounded-2xl border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span><strong>Conciliação indisponível:</strong> {error}</span></div>}
      {!banks.length && <p className="text-sm text-muted-foreground">Nenhuma conta bancária ativa. Cadastre em Configurações → Contas bancárias.</p>}

      <Tabs value={tab} onValueChange={v => setQuery({ aba: v })}>
        <TabsList><TabsTrigger value="resumo">Resumo por mês</TabsTrigger><TabsTrigger value="extrato">Extrato do mês</TabsTrigger></TabsList>
      </Tabs>

      {tab === "resumo" ? (
        <div className="rounded-[2rem] border border-admin-border/60 bg-white p-4 shadow-sm overflow-x-auto">
          <Table className="min-w-[1000px]">
            <TableHeader><TableRow>
              {["Mês", "Saldo inicial", "Entradas", "Saídas", "Rendimento", "Saldo calculado", "Saldo do banco", "Diferença", "Situação", "Sem vínculo"].map(h => <TableHead key={h} className={TH}>{h}</TableHead>)}
            </TableRow></TableHeader>
            <TableBody>
              {shownMonths.length === 0 && <TableRow><TableCell colSpan={10} className="py-8 text-center text-xs text-muted-foreground">Nenhum mês desde o saldo de abertura da conta. Confira a data do saldo de abertura em Configurações → Contas bancárias.</TableCell></TableRow>}
              {shownMonths.map(m => (
                <TableRow key={m.month} data-testid={`month-${m.month.slice(0, 7)}`} className="cursor-pointer hover:bg-admin-muted/30" onClick={() => openMonth(m)}>
                  <TableCell className="font-bold">{cap(monthName(m.month))}</TableCell>
                  {m.situation === "antes_abertura" ? <TableCell colSpan={7} className="text-xs text-muted-foreground">Antes do saldo de abertura ({dateBr(m.initial_balance_date)})</TableCell> : <>
                    <TableCell className="tabular-nums">{money(m.opening)}</TableCell>
                    <TableCell className="tabular-nums text-green-700">{money(m.inflows)}</TableCell>
                    <TableCell className="tabular-nums text-red-700">{money(m.outflows)}</TableCell>
                    <TableCell className="tabular-nums">{money(m.income)}</TableCell>
                    <TableCell className="tabular-nums font-bold">{money(m.calculated)}</TableCell>
                    <TableCell className="tabular-nums">{m.bank_balance !== null ? money(m.bank_balance) : "—"}</TableCell>
                    <TableCell className={`tabular-nums font-bold ${m.difference !== null && Number(m.difference) !== 0 ? "text-red-700" : ""}`}>{m.difference !== null ? money(m.difference) : "—"}</TableCell>
                  </>}
                  <TableCell><SituationBadge s={m.situation} /></TableCell>
                  <TableCell className="text-xs">{m.unmatched_lines + m.unmatched_settlements > 0 ? `${m.unmatched_lines} linha(s) · ${m.unmatched_settlements} baixa(s)` : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1"><Label className={LABEL} htmlFor="rec-month">Mês</Label>
              <Input id="rec-month" type="month" value={month} onChange={e => e.target.value && setQuery({ mes: e.target.value })} className="h-10 w-44" /></div>
            {s && <SituationBadge s={s.situation} />}
            {s?.closed_at && <span className="text-xs text-muted-foreground">Fechado em {dateBr(isoDateSp(s.closed_at))}{s.closed_by_name ? ` por ${s.closed_by_name}` : ""}</span>}
          </div>

          {s && (
            <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
              <div className="rounded-[2rem] border border-admin-border/60 bg-white p-5 shadow-sm grid grid-cols-2 gap-4 sm:grid-cols-4" data-testid="month-summary">
                {s.situation === "antes_abertura" ? <p className="col-span-4 text-sm text-muted-foreground">Mês anterior ao saldo de abertura da conta ({dateBr(s.initial_balance_date)}).</p> : ([
                  ["Saldo inicial", money(s.opening)], ["Entradas", money(s.inflows)], ["Saídas", money(s.outflows)], ["Rendimento", money(s.income)],
                  ["Saldo calculado", money(s.calculated)], ["Saldo do banco", s.bank_balance !== null ? money(s.bank_balance) : "—"],
                  ["Diferença", s.difference !== null ? money(s.difference) : "—"], ["Linhas sem vínculo", `${s.unmatched_lines}${s.legacy_lines ? ` + ${s.legacy_lines} anteriores` : ""}`],
                ] as const).map(([k, v]) => (
                  <div key={k}><p className={LABEL}>{k}</p><p className={`text-lg font-black tabular-nums ${k === "Diferença" && s.difference !== null && Number(s.difference) !== 0 ? "text-red-700" : "text-admin-primary"}`}>{v}</p></div>
                ))}
              </div>
              <div className="rounded-[2rem] border border-admin-border/60 bg-white p-5 shadow-sm space-y-3">
                <div className="space-y-1">
                  <Label className={LABEL} htmlFor="bank-balance">Saldo do banco no fim do mês {s.balance_source === "ofx" ? "(do OFX)" : s.balance_source === "manual" ? "(digitado)" : ""}</Label>
                  <div className="flex gap-2">
                    <Input id="bank-balance" value={balanceInput} disabled={readOnly || closed || busy || s.situation === "antes_abertura"} onChange={e => setBalanceInput(e.target.value)} placeholder="Ex.: 79.474,64" />
                    <Button variant="outline" onClick={saveBalance} disabled={readOnly || closed || busy || s.situation === "antes_abertura"}>Salvar</Button>
                  </div>
                </div>
                {readOnly ? null : closed ? (
                  <Button variant="outline" className="w-full" onClick={() => setReopenOpen(true)} disabled={busy}><LockOpen className="mr-2 h-4 w-4" />Reabrir mês</Button>
                ) : (
                  <Button className="w-full" onClick={closeMonth} disabled={busy || s.situation !== "conferido"}><Lock className="mr-2 h-4 w-4" />Fechar mês</Button>
                )}
                {!closed && s.situation !== "conferido" && s.situation !== "antes_abertura" && (
                  <p className="text-[11px] text-muted-foreground">{s.situation === "sem_saldo" ? "Informe o saldo do banco para fechar." : "Fecha só com diferença zero: vincule as linhas e lance o que falta."}</p>
                )}
                {!closed && s.situation === "conferido" && s.unmatched_lines + s.unmatched_settlements > 0 && (
                  <p className="text-[11px] text-amber-700">Diferença zero, mas há {s.unmatched_lines} linha(s) e {s.unmatched_settlements} baixa(s) sem vínculo.</p>
                )}
                {(statement?.events.length ?? 0) > 0 && (
                  <details className="text-[11px] text-muted-foreground"><summary className="cursor-pointer">Histórico do mês</summary>
                    <ul className="mt-1 space-y-1">{statement!.events.map((ev, i) => (
                      <li key={i}>{dateBr(isoDateSp(ev.created_at))} · {ev.event === "close" ? "Fechado" : ev.event === "reopen" ? `Reaberto: ${ev.reason}` : `${ev.reason}${ev.bank_balance ? ` (${money(ev.bank_balance)})` : ""}`}{ev.created_by_name ? ` · ${ev.created_by_name}` : ""}</li>
                    ))}</ul></details>
                )}
              </div>
            </div>
          )}

          <div className="rounded-[2rem] border border-admin-border/60 bg-white p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Tabs value={filter} onValueChange={v => setFilter(v as typeof filter)}>
                <TabsList><TabsTrigger value="sem">Sem vínculo</TabsTrigger><TabsTrigger value="com">Vinculadas</TabsTrigger><TabsTrigger value="todas">Todas</TabsTrigger></TabsList>
              </Tabs>
              {!readOnly && <Button variant="outline" onClick={() => confirmExact(uniqueExact)} disabled={busy || closed || !uniqueExact.length}>
                <CheckCheck className="mr-2 h-4 w-4" />Confirmar sugestões exatas ({uniqueExact.length})
              </Button>}
            </div>
            <div className="overflow-x-auto">
              <Table className="min-w-[1000px]">
                <TableHeader><TableRow>{["Data", "Descrição do extrato", "Valor", "Vínculo", ""].map(h => <TableHead key={h} className={TH}>{h}</TableHead>)}</TableRow></TableHeader>
                <TableBody>
                  {lines.length === 0 && <TableRow><TableCell colSpan={5} className="py-8 text-center text-xs text-muted-foreground">{statement?.lines.length ? "Nada neste filtro." : "Nenhuma linha de extrato neste mês. Importe o extrato da conta."}</TableCell></TableRow>}
                  {lines.map(l => (
                    <TableRow key={l.id} data-testid={`line-${l.id}`}>
                      <TableCell className="font-mono text-xs">{dateBr(l.date)}</TableCell>
                      <TableCell className="max-w-[280px] text-xs">{l.description || "—"}{l.legacy && <Badge variant="outline" className="ml-2 text-[9px]">anterior</Badge>}</TableCell>
                      <TableCell className={`text-right font-black tabular-nums ${l.direction === "credit" ? "text-green-700" : "text-red-700"}`}>{signedMoney(lineCents(l))}</TableCell>
                      <TableCell className="text-xs">
                        {l.matched ? (
                          <ul className="space-y-0.5">{l.matches.map(m => <li key={m.match_id}><strong>{m.description}</strong> · {money(m.amount)}{m.counterparty ? ` · ${m.counterparty}` : ""}</li>)}</ul>
                        ) : l.suggestion ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={l.suggestion.exact ? "" : "text-muted-foreground"}>{l.suggestion.exact ? "" : "Possível: "}{l.suggestion.kind === "title" ? "Baixar " : ""}<strong>{l.suggestion.description}</strong> · {money(l.suggestion.amount)} · {dateBr(l.suggestion.date)}</span>
                            {l.suggestion.exact && <Badge variant="outline" className="border-green-200 bg-green-50 text-green-700 text-[9px]">{l.unique_exact ? "Exata" : "Exata, há outras"}</Badge>}
                            {l.suggestion.name_match && <Badge variant="outline" className="border-blue-100 bg-blue-50 text-blue-700 text-[9px]">Nome</Badge>}
                          </div>
                        ) : <span className="text-muted-foreground">Sem sugestão</span>}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {closed || readOnly ? null : l.matched ? (
                          <Button size="sm" variant="ghost" onClick={() => setUndoLine(l)} aria-label={`Desfazer vínculo ${l.description}`}><Undo2 className="mr-1 h-3.5 w-3.5" />Desfazer</Button>
                        ) : <>
                          {l.suggestion?.exact && <Button size="sm" variant="ghost" disabled={busy} onClick={() => confirmExact([l])} aria-label={`Confirmar sugestão ${l.description}`}>Confirmar</Button>}
                          <Button size="sm" variant="ghost" onClick={() => setMatchLine(l)} aria-label={`Vincular ${l.description}`}><Link2 className="mr-1 h-3.5 w-3.5" />Vincular</Button>
                          <Button size="sm" variant="ghost" onClick={() => setEntryLine(l)} aria-label={`Criar lançamento ${l.description}`}><Plus className="mr-1 h-3.5 w-3.5" />Criar lançamento</Button>
                        </>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>

          {(statement?.unmatched_settlements.length ?? 0) > 0 && (
            <div className="rounded-[2rem] border border-admin-border/60 bg-white p-4 shadow-sm">
              <h2 className="mb-2 text-sm font-black uppercase tracking-widest text-admin-primary">Baixas sem linha do extrato</h2>
              <p className="mb-3 text-xs text-muted-foreground">Baixas feitas nesta conta e neste mês que nenhuma linha cobre. Confira a data e a conta da baixa, ou importe o extrato que falta.</p>
              <ul className="space-y-1 text-xs">{statement!.unmatched_settlements.map(u => (
                <li key={u.settlement_id} data-testid={`unset-${u.settlement_id}`}>{dateBr(u.effective_date)} · <strong>{u.description}</strong>{u.counterparty ? ` · ${u.counterparty}` : ""} · <span className={u.direction === "credit" ? "text-green-700" : "text-red-700"}>{u.direction === "credit" ? "+" : "−"}{money(u.amount)}</span></li>
              ))}</ul>
            </div>
          )}
        </>
      )}

      <ImportDialog open={importOpen} bank={bank} onClose={() => setImportOpen(false)} onDone={ms => {
        setImportOpen(false);
        setQuery({ aba: "extrato", ...(ms.length ? { mes: ms[ms.length - 1] } : {}) });
        load();
      }} />
      <MatchDialog line={matchLine} methods={methods} onClose={() => setMatchLine(null)} onDone={() => { setMatchLine(null); load(); }} />
      <LineEntryDialog line={entryLine} banks={banks} bankId={bankId} accounts={accounts} projects={projects} suppliers={suppliers}
        onClose={() => setEntryLine(null)} onDone={() => { setEntryLine(null); load(); }} />
      <ReasonDialog open={!!undoLine} title="Desfazer vínculo" confirmLabel="Desfazer"
        description="Os vínculos desta linha saem; as baixas continuam (para estornar uma baixa, use a tela de contas)."
        onClose={() => setUndoLine(null)} onConfirm={async reason => {
          try { await financeApiCommand(`/bank-lines/${undoLine!.id}/undo`, { reason }); toast({ title: "Vínculo desfeito" }); setUndoLine(null); load(); }
          catch (e) { fail("Não foi possível desfazer", e); }
        }} />
      <ReasonDialog open={reopenOpen} title={`Reabrir ${monthName(month)}`} confirmLabel="Reabrir"
        description="Só um sócio pode reabrir. O motivo fica registrado com quem e quando; depois de ajustar, feche de novo."
        onClose={() => setReopenOpen(false)} onConfirm={async reason => {
          try { await financeApiCommand("/bank-months/reopen", { bank_account_id: bankId, month, expected_version: s?.version ?? 0, reason }); toast({ title: "Mês reaberto" }); setReopenOpen(false); load(); }
          catch (e) { fail("Não foi possível reabrir", e); }
        }} />
    </div>
  );
}
