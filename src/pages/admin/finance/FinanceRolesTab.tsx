// Perfis de acesso do financeiro (decisão #18, §5.11). Só sócio vê e altera; o servidor confere.
import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { financeApiCommand, financeApiGet, FinanceApiException } from "@/lib/financeApi";
import { FINANCE_ROLE_LABEL } from "@/hooks/useFinanceRole";

interface Person { user_id: string; email: string; name: string | null; allowed_modules: string[]; is_partner: boolean;
  finance_role: string | null; effective_role: string | null; seller_id: string | null; seller_name: string | null }
interface Data { rows: Person[]; sellers: { id: string; name: string }[] }
const NONE = "none";

const RULES: [string, string][] = [
  ["Administrador (sócio)", "Tudo, inclusive reabrir mês e projeto, plano de contas, dados bancários e perfis."],
  ["Financeiro", "Lança, dá baixa, anexa, concilia e exporta. Não reabre mês nem projeto, não edita o plano de contas, não vê dados bancários de fornecedor."],
  ["Contabilidade", "Só leitura e exportação. Não vê propostas nem dados bancários de fornecedor."],
  ["Comercial", "Só o resultado dos projetos em que é o vendedor (menu \"Meus projetos\")."],
];

export default function FinanceRolesTab() {
  const { toast } = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [edit, setEdit] = useState<Record<string, { role: string; seller: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setData(await financeApiGet<Data>("/team/finance-roles")); setError(null); }
    catch (e) { setError((e as Error).message || "Não foi possível carregar os perfis."); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const current = (p: Person) => edit[p.user_id] ?? { role: p.effective_role ?? NONE, seller: p.seller_id ?? "" };
  const save = async (p: Person) => {
    const c = current(p);
    setBusy(p.user_id);
    try {
      await financeApiCommand("/team/finance-roles", { user_id: p.user_id, finance_role: c.role === NONE ? null : c.role, seller_id: c.role === "comercial" ? c.seller || null : null });
      toast({ title: `Perfil atualizado: ${p.name || p.email}` });
      setEdit(e => { const n = { ...e }; delete n[p.user_id]; return n; });
      await load();
    } catch (e) {
      const code = e instanceof FinanceApiException ? e.code : "";
      toast({ variant: "destructive", title: "Não foi possível salvar",
        description: code === "DECISION_REQUIRED" ? "A pessoa ficaria sem nenhum módulo (o que daria acesso total). Dê outro módulo em Configurações → Equipe antes."
          : code === "INVALID_REQUEST" && c.role === "comercial" ? "Escolha o vendedor ligado a esta pessoa." : (e as Error).message });
    } finally { setBusy(null); }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-[1.5rem] border border-admin-border/60 bg-white p-5 shadow-sm">
        <p className="mb-2 flex items-center gap-2 text-sm font-black text-admin-primary"><ShieldCheck className="h-4 w-4" /> O que cada perfil pode</p>
        <ul className="space-y-1 text-xs">{RULES.map(([k, v]) => <li key={k}><strong>{k}:</strong> {v}</li>)}</ul>
        <p className="mt-2 text-[11px] text-muted-foreground">Financeiro e Contabilidade recebem o módulo Financeiro; Comercial e "Sem acesso" tiram esse módulo. Os outros módulos se mudam em Configurações → Equipe.</p>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {data && (
        <div className="rounded-[1.5rem] border border-admin-border/60 bg-white p-2 shadow-sm">
          <Table className="text-xs" data-testid="finance-roles">
            <TableHeader><TableRow><TableHead>Pessoa</TableHead><TableHead>Perfil no financeiro</TableHead><TableHead>Vendedor</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{data.rows.map(p => { const c = current(p); const dirty = !!edit[p.user_id]; return (
              <TableRow key={p.user_id}>
                <TableCell><div className="font-bold">{p.name || "—"}</div><div className="text-muted-foreground">{p.email}</div></TableCell>
                {p.is_partner ? <TableCell colSpan={3}>{FINANCE_ROLE_LABEL.admin}</TableCell> : <>
                  <TableCell>
                    <Select value={c.role} onValueChange={v => setEdit(e => ({ ...e, [p.user_id]: { ...c, role: v } }))}>
                      <SelectTrigger className="h-8 w-44 rounded-xl text-xs" aria-label={`Perfil de ${p.name || p.email}`}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>Sem acesso</SelectItem>
                        <SelectItem value="financeiro">Financeiro</SelectItem>
                        <SelectItem value="contabilidade">Contabilidade</SelectItem>
                        <SelectItem value="comercial">Comercial</SelectItem>
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>{c.role === "comercial" ? (
                    <Select value={c.seller} onValueChange={v => setEdit(e => ({ ...e, [p.user_id]: { ...c, seller: v } }))}>
                      <SelectTrigger className="h-8 w-44 rounded-xl text-xs" aria-label={`Vendedor de ${p.name || p.email}`}><SelectValue placeholder="Escolha o vendedor" /></SelectTrigger>
                      <SelectContent>{data.sellers.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
                    </Select>) : <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell className="text-right">{dirty && <Button size="sm" disabled={busy === p.user_id} onClick={() => save(p)}>Salvar</Button>}</TableCell>
                </>}
              </TableRow>); })}</TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
