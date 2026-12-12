import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";

export type ProposalTextDefault = { key: string; label: string; text: string; sort_order: number };

export function useProposalTextDefaults() {
  return useQuery<ProposalTextDefault[]>({
    queryKey: ["proposal-text-defaults"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("proposal_text_defaults").select("key, label, text, sort_order").order("sort_order");
      if (error) throw error;
      return data ?? [];
    },
  });
}

/**
 * Decisão #36: textos padrão da proposta (PDF "Proposta visual"). Entram em toda proposta nova;
 * em cada proposta a ATMOS pode trocar qualquer um, e a troca vale só para ela.
 */
export default function ProposalTextsCard() {
  const { data: defaults = [], isLoading } = useProposalTextDefaults();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const qc = useQueryClient();
  const { toast } = useToast();
  useEffect(() => { setDraft(Object.fromEntries(defaults.map(d => [d.key, d.text]))); }, [defaults]);

  const changed = defaults.filter(d => (draft[d.key] ?? d.text) !== d.text);
  const save = async () => {
    setSaving(true);
    try {
      for (const d of changed) {
        const text = (draft[d.key] ?? "").trim();
        if (!text) throw new Error(`"${d.label}" não pode ficar vazio.`);
        const { error } = await (supabase as any).from("proposal_text_defaults").update({ text, updated_at: new Date().toISOString() }).eq("key", d.key);
        if (error) throw error;
      }
      await qc.invalidateQueries({ queryKey: ["proposal-text-defaults"] });
      toast({ title: "Textos padrão salvos", description: "Valem para as propostas que não trocaram o texto." });
    } catch (e) {
      toast({ title: "Não foi possível salvar", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally { setSaving(false); }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-white p-5" aria-labelledby="proposal-texts-title">
      <div>
        <h2 id="proposal-texts-title" className="text-base font-bold">Textos padrão da proposta</h2>
        <p className="text-xs text-muted-foreground">Entram em toda proposta. Em cada proposta dá para trocar o texto só dela, no editor.</p>
      </div>
      {isLoading ? <p className="text-sm text-muted-foreground">Carregando...</p> : defaults.map(d => (
        <label key={d.key} className="block space-y-1">
          <span className="text-xs font-semibold">{d.label}</span>
          <Textarea rows={2} value={draft[d.key] ?? ""} onChange={(e) => setDraft(prev => ({ ...prev, [d.key]: e.target.value }))} className="text-sm" />
        </label>
      ))}
      <Button type="button" disabled={saving || changed.length === 0} onClick={save}>{saving ? "Salvando..." : `Salvar textos${changed.length ? ` (${changed.length})` : ""}`}</Button>
    </section>
  );
}
