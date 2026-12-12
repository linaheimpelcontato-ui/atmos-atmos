import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { IncludedIcon } from "@/components/proposal/ProposalVisualBlocks";

export type IncludedDefault = {
  key: string; title: string; detail: string | null; icon: string; auto: string | null;
  default_on: boolean; active: boolean; sort_order: number;
};

export const AUTO_LABEL: Record<string, string> = {
  guides: "guias da proposta", transfer: "transfers", vehicle4x4: "veículos 4×4", waterfalls: "cachoeiras",
  snacks: "lanches", experiences: "experiências e gastronomia", insurance: "seguro",
};

export function useIncludedDefaults() {
  return useQuery<IncludedDefault[]>({
    queryKey: ["proposal-included-defaults"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("proposal_included_defaults")
        .select("key, title, detail, icon, auto, default_on, active, sort_order").order("sort_order");
      if (error) throw error;
      return data ?? [];
    },
  });
}

/** Decisão #46: lista padrão dos cards do Incluso. Cada proposta liga ou desliga no editor. */
export default function IncludedDefaultsCard() {
  const { data: rows = [], isLoading } = useIncludedDefaults();
  const [newTitle, setNewTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const { toast } = useToast();
  const db = supabase as any;

  const run = async (fn: () => Promise<{ error: any }>, ok?: string) => {
    setBusy(true);
    try {
      const { error } = await fn();
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["proposal-included-defaults"] });
      if (ok) toast({ title: ok });
    } catch (e: any) {
      toast({ title: "Não foi possível salvar", description: e?.message ?? String(e), variant: "destructive" });
    } finally { setBusy(false); }
  };
  const update = (key: string, patch: Partial<IncludedDefault>) =>
    run(() => db.from("proposal_included_defaults").update({ ...patch, updated_at: new Date().toISOString() }).eq("key", key));
  const add = () => {
    const title = newTitle.trim();
    if (!title) return;
    const key = "p_" + Date.now().toString(36);
    const sort = Math.max(0, ...rows.map(r => r.sort_order)) + 1;
    run(() => db.from("proposal_included_defaults").insert({ key, title, icon: "folha", default_on: true, sort_order: sort }), "Card criado").then(() => setNewTitle(""));
  };

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-white p-5" aria-labelledby="included-defaults-title">
      <div>
        <h2 id="included-defaults-title" className="text-base font-bold">Incluso da proposta (cards)</h2>
        <p className="text-xs text-muted-foreground">
          Cards que aparecem no bloco "Incluso." da proposta. "Padrão" = já vem ligado em toda proposta; no editor dá para ligar ou desligar só para ela.
          Os marcados "automático" mostram o que a proposta tem (ex.: nomes dos guias) e só aparecem quando ela tem esse item.
        </p>
      </div>
      {isLoading ? <p className="text-sm text-muted-foreground">Carregando...</p> : (
        <ul className="divide-y divide-border">
          {rows.map(r => (
            <li key={r.key} className={`flex items-center gap-3 py-2 ${r.active ? "" : "opacity-50"}`} data-testid="included-default">
              <span className="scale-75 -my-2"><IncludedIcon icon={r.icon} /></span>
              <Input defaultValue={r.title} className="h-9 text-sm flex-1" aria-label={`Título do card ${r.title}`}
                onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== r.title) update(r.key, { title: v }); }} />
              {r.auto && <span className="text-[10px] text-muted-foreground w-32">automático: {AUTO_LABEL[r.auto] ?? r.auto}</span>}
              <label className="flex items-center gap-1.5 text-[11px]">
                <Switch checked={r.default_on} disabled={busy} onCheckedChange={(v) => update(r.key, { default_on: v })} aria-label={`Padrão: ${r.title}`} /> Padrão
              </label>
              <label className="flex items-center gap-1.5 text-[11px]">
                <Switch checked={r.active} disabled={busy} onCheckedChange={(v) => update(r.key, { active: v })} aria-label={`Ativo: ${r.title}`} /> Ativo
              </label>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Novo card (ex.: Fotógrafo profissional)" className="h-9 text-sm"
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
        <Button type="button" size="sm" disabled={busy || !newTitle.trim()} onClick={add}>Adicionar</Button>
      </div>
    </section>
  );
}
