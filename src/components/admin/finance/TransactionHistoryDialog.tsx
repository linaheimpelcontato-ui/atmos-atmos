// Histórico de um lançamento (decisão #18): quem, quando, ação, motivo e o que mudou (antes → depois).
import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { financeApiGet } from "@/lib/financeApi";
import { ChangeList, type FinanceChange, actionLabel, whenBr } from "./changeLabels";

interface LegacyCommand { id: string; action: string; actor_name: string | null; reason: string | null; created_at: string }
interface History { changes: FinanceChange[]; commands: LegacyCommand[] }

export default function TransactionHistoryDialog({ transactionId, title, onClose }: { transactionId: string | null; title?: string; onClose: () => void }) {
  const [data, setData] = useState<History | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!transactionId) return;
    setData(null); setError(null);
    financeApiGet<History>(`/transactions/${transactionId}/history`).then(setData).catch(e => setError((e as Error).message || "Não foi possível carregar o histórico."));
  }, [transactionId]);
  return (
    <Dialog open={!!transactionId} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><History className="h-5 w-5" /> Histórico{title ? ` · ${title}` : ""}</DialogTitle></DialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!data && !error && <p className="text-sm text-muted-foreground">Carregando…</p>}
        {data && (
          <div className="space-y-4" data-testid="transaction-history">
            {data.changes.length === 0 && data.commands.length === 0 && <p className="text-sm text-muted-foreground">Sem registros.</p>}
            <ChangeList changes={data.changes} />
            {data.commands.length > 0 && (
              <div className="space-y-1">
                <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Antes do registro detalhado</p>
                <ul className="space-y-1 text-xs">{data.commands.map(c => (
                  <li key={c.id}>{whenBr(c.created_at)} · <strong>{actionLabel(c.action)}</strong> · {c.actor_name ?? "sistema"}{c.reason ? ` · ${c.reason}` : ""}</li>
                ))}</ul>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
