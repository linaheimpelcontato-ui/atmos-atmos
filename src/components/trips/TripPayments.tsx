import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

type Receipt = { id: string; date: string; amount: string; method: string | null };
type Inst = { receipts?: Receipt[]; description: string; due_date: string | null; amount: string; paid: string; status: string };
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Pagamentos da viagem (decisão #39): parcelas das contas a receber do financeiro, só para o organizador. */
export default function TripPayments({ proposalId, tripTitle = "" }: { proposalId: string; tripTitle?: string }) {
  const downloadReceipt = async (i: Inst) => {
    const { exportPdf } = await import("@/pages/admin/finance/reports");
    await exportPdf(`recibo-atmos-${i.receipts!.at(-1)!.date}`, [{
      title: "Recibo", subtitle: tripTitle ? `Viagem: ${tripTitle}` : undefined, head: ["Parcela", "Recebido em", "Forma", "Valor"], textColumns: [1, 2],
      rows: i.receipts!.map(r => [i.description, new Date(`${r.date}T12:00:00`).toLocaleDateString("pt-BR"), r.method || "-", brl(Number(r.amount))]),
    }]);
  };
  const [showPix, setShowPix] = useState(false);
  const { data } = useQuery<{ pix: { key: string; type: string | null } | null; installments: Inst[] } | null>({
    queryKey: ["my-trip-payments", proposalId],
    queryFn: async () => {
      const { data: d, error } = await (supabase as any).rpc("my_trip_payments", { p_proposal: proposalId });
      if (error) throw error;
      return d ?? null;
    },
  });
  if (!data || data.installments.length === 0) return null;
  const total = data.installments.reduce((s, i) => s + Number(i.amount), 0);
  const paid = data.installments.reduce((s, i) => s + Math.min(Number(i.paid), Number(i.amount)), 0);
  const nextIdx = data.installments.findIndex(i => Number(i.paid) < Number(i.amount));
  return (
    <div className="space-y-2" data-trip-payments>
      <h4 className="text-sm font-semibold">Pagamentos</h4>
      <div className="h-2 rounded-full bg-muted overflow-hidden" aria-label={`Pago ${brl(paid)} de ${brl(total)}`}>
        <div className="h-full bg-emerald-600" style={{ width: `${total > 0 ? Math.round((paid / total) * 100) : 0}%` }} />
      </div>
      <p className="text-xs text-muted-foreground">{brl(paid)} pagos de {brl(total)}</p>
      <ul className="divide-y divide-border rounded-xl border border-border text-sm">
        {data.installments.map((i, idx) => {
          const done = Number(i.paid) >= Number(i.amount);
          const label = done ? "Paga" : idx === nextIdx ? "Próxima" : Number(i.paid) > 0 ? "Paga em parte" : "A vencer";
          return (
            <li key={idx} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span>{i.description}{i.due_date ? ` · vence ${new Date(`${i.due_date}T12:00:00`).toLocaleDateString("pt-BR")}` : ""}</span>
              <span className="flex items-center gap-2">
                <span className="tabular-nums">{brl(Number(i.amount))}</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${done ? "bg-emerald-100 text-emerald-800" : idx === nextIdx ? "bg-amber-100 text-amber-800" : "bg-muted text-muted-foreground"}`}>{label}</span>
                {!!i.receipts?.length && <Button size="sm" variant="ghost" className="h-7 text-xs underline" onClick={() => downloadReceipt(i)}>Recibo</Button>}
                {!done && idx === nextIdx && data.pix && <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setShowPix(v => !v)}>Pagar</Button>}
              </span>
            </li>
          );
        })}
      </ul>
      {showPix && data.pix && (
        <div className="rounded-xl border border-border p-3 text-sm space-y-1">
          <p>Pague por Pix com a chave {data.pix.type ? `(${data.pix.type})` : ""}:</p>
          <p className="font-mono break-all">{data.pix.key}</p>
          <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => navigator.clipboard.writeText(data.pix!.key)}>Copiar chave</Button>
          <p className="text-xs text-muted-foreground">Depois de pagar, a ATMOS confere e a parcela aparece como paga.</p>
        </div>
      )}
    </div>
  );
}
