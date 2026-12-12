import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Item = { id: string; label: string; sort_order: number; is_active: boolean };

/** Decisão #41: lista padrão do checklist operacional, copiada para cada viagem quando o contrato é assinado. */
export default function ChecklistDefaultsCard() {
  const qc = useQueryClient();
  const { data: items = [] } = useQuery<Item[]>({
    queryKey: ["checklist-default-items"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("checklist_default_items").select("id, label, sort_order, is_active").order("sort_order").order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });
  const [newLabel, setNewLabel] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["checklist-default-items"] });
  const run = async (p: PromiseLike<{ error: { message: string } | null }>) => { const { error } = await p; if (error) setMsg(error.message); else { setMsg(null); refresh(); } };

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-white p-5" aria-labelledby="checklist-defaults-title">
      <div>
        <h2 id="checklist-defaults-title" className="text-base font-bold">Checklist operacional padrão</h2>
        <p className="text-xs text-muted-foreground">Entra sozinho em cada viagem quando o contrato é assinado. Na viagem, cada item pode ser feito ou "não se aplica", e dá para acrescentar itens.</p>
      </div>
      <ul className="divide-y divide-border rounded-xl border border-border">
        {items.map((it, idx) => (
          <li key={it.id} className="flex items-center gap-2 px-3 py-2 text-sm">
            <span className={`flex-1 ${it.is_active ? "" : "text-muted-foreground line-through"}`}>{it.label}</span>
            <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" disabled={idx === 0}
              onClick={() => run((supabase as any).from("checklist_default_items").update({ sort_order: items[idx - 1].sort_order - 1 }).eq("id", it.id))}>Subir</Button>
            <Button type="button" size="sm" variant="ghost" className="h-7 text-xs"
              onClick={() => run((supabase as any).from("checklist_default_items").update({ is_active: !it.is_active }).eq("id", it.id))}>{it.is_active ? "Desativar" : "Ativar"}</Button>
            <Button type="button" size="sm" variant="ghost" className="h-7 text-xs text-destructive"
              onClick={() => { if (window.confirm(`Apagar "${it.label}" da lista padrão? As viagens que já têm o item não mudam.`)) run((supabase as any).from("checklist_default_items").delete().eq("id", it.id)); }}>Apagar</Button>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Input aria-label="Novo item do checklist" placeholder="Ex.: Confirmar cadeirinha de criança" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} className="h-9" />
        <Button type="button" disabled={!newLabel.trim()} onClick={async () => {
          await run((supabase as any).from("checklist_default_items").insert({ label: newLabel.trim(), sort_order: (items.at(-1)?.sort_order ?? 0) + 1 }));
          setNewLabel("");
        }}>Adicionar</Button>
      </div>
      {msg && <p role="alert" className="text-xs text-destructive">{msg}</p>}
    </section>
  );
}
