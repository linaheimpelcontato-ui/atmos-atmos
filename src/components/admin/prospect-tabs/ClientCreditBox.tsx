import { useEffect, useState } from "react";
import { financeApiGet } from "@/lib/financeApi";

type Credits = { balance: string; credits?: { id?: string; amount: string; note?: string | null; created_at?: string }[]; uses?: { settlement_id: string; amount: string; effective_date: string; description: string | null; reversed: boolean }[] };
const brl = (v: string | number) => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Crédito para viagem futura no cadastro do cliente (decisão #66, J9). Quem não tem o financeiro não vê. */
export default function ClientCreditBox({ prospectId }: { prospectId: string }) {
  const [data, setData] = useState<Credits | null>(null);
  useEffect(() => {
    let alive = true;
    setData(null);
    // Sem acesso ao financeiro, a API recusa e nada aparece.
    financeApiGet<Credits>(`/client-credits?prospect_id=${prospectId}`).then((d) => { if (alive) setData(d); }, () => undefined);
    return () => { alive = false; };
  }, [prospectId]);
  if (!data || (Number(data.balance) === 0 && !data.credits?.length && !data.uses?.length)) return null;
  return (
    <section className="space-y-2 rounded-xl border border-admin-border/60 p-4 text-sm" data-testid="client-credit">
      <p className="font-semibold">Crédito para viagem futura: <span className="tabular-nums">{brl(data.balance)}</span></p>
      <ul className="space-y-1 text-xs text-muted-foreground">
        {data.credits?.map((c, i) => <li key={c.id ?? i}>+ {brl(c.amount)}{c.created_at ? ` em ${new Date(c.created_at).toLocaleDateString("pt-BR")}` : ""}{c.note ? ` · ${c.note}` : ""}</li>)}
        {data.uses?.filter((u) => !u.reversed).map((u) => <li key={u.settlement_id}>− {brl(u.amount)} em {new Date(`${u.effective_date}T12:00:00`).toLocaleDateString("pt-BR")}{u.description ? ` · ${u.description}` : ""}</li>)}
      </ul>
    </section>
  );
}
