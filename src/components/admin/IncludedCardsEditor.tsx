import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useIncludedDefaults, AUTO_LABEL } from "@/components/admin/settings/IncludedDefaultsCard";

type Override = { key: string; enabled: boolean; custom: boolean; title: string | null; detail: string | null; sort_order: number };

/**
 * Decisão #46: no editor, a proposta liga ou desliga cards do Incluso e acrescenta cards próprios.
 * Grava na hora (fora da versão financeira da proposta). Proposta nova: salvar antes.
 */
export default function IncludedCardsEditor({ proposalId }: { proposalId: string | null }) {
  const { data: defaults = [] } = useIncludedDefaults();
  const [overrides, setOverrides] = useState<Override[]>([]);
  const [newTitle, setNewTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  const db = supabase as any;

  const load = async () => {
    if (!proposalId) return;
    const { data } = await db.from("proposal_included_cards").select("key, enabled, custom, title, detail, sort_order").eq("proposal_id", proposalId).order("sort_order");
    setOverrides(data ?? []);
  };
  useEffect(() => { void load(); }, [proposalId]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn: () => Promise<{ error: any }>) => {
    setBusy(true);
    try { const { error } = await fn(); if (error) throw error; await load(); }
    catch (e: any) { toast({ title: "Não foi possível salvar o Incluso", description: e?.message ?? String(e), variant: "destructive" }); }
    finally { setBusy(false); }
  };

  if (!proposalId) {
    return <p className="text-xs text-muted-foreground">Salve a proposta para escolher os cards do Incluso.</p>;
  }
  const active = defaults.filter(d => d.active);
  const isOn = (key: string, def: boolean) => overrides.find(o => o.key === key && !o.custom)?.enabled ?? def;
  const toggle = (key: string, value: boolean) =>
    run(() => db.from("proposal_included_cards").upsert({ proposal_id: proposalId, key, enabled: value, custom: false }, { onConflict: "proposal_id,key" }));
  const customs = overrides.filter(o => o.custom);
  // Subtexto só desta proposta (decisão #66); vazio volta ao padrão ou aos itens da proposta.
  const detailField = (key: string, custom: boolean, placeholder: string, on: boolean) => {
    const saved = overrides.find(o => o.key === key && o.custom === custom)?.detail ?? "";
    return (
      <input key={`${key}:${saved}`} defaultValue={saved} maxLength={300} disabled={busy} placeholder={placeholder} aria-label={`Subtexto do card ${key}`}
        className="mt-1 h-7 w-full rounded border border-input bg-background px-2 text-xs"
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
        onBlur={(e) => {
          const detail = e.target.value.trim() || null;
          if (detail === (saved || null)) return;
          void run(() => custom
            ? db.from("proposal_included_cards").update({ detail }).eq("proposal_id", proposalId).eq("key", key)
            : db.from("proposal_included_cards").upsert({ proposal_id: proposalId, key, enabled: on, custom: false, detail }, { onConflict: "proposal_id,key" }));
        }} />
    );
  };
  const addCustom = () => {
    const title = newTitle.trim();
    if (!title) return;
    const sort = Math.max(0, ...customs.map(c => c.sort_order)) + 1;
    run(() => db.from("proposal_included_cards").insert({ proposal_id: proposalId, key: "c_" + Date.now().toString(36), enabled: true, custom: true, title, sort_order: sort }))
      .then(() => setNewTitle(""));
  };

  return (
    <div className="space-y-3" data-testid="included-cards-editor">
      <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1.5">
        {active.map(d => (
          <li key={d.key} className="text-sm"><div className="flex items-center gap-2">
            <Switch checked={isOn(d.key, d.default_on)} disabled={busy} onCheckedChange={(v) => toggle(d.key, v)} aria-label={d.title} />
            <span className="flex-1">{d.title}</span>
            {d.auto && <span className="text-[10px] text-muted-foreground">só com {AUTO_LABEL[d.auto] ?? d.auto}</span>}</div>
            {isOn(d.key, d.default_on) && detailField(d.key, false, d.auto ? "Subtexto (vazio = itens da proposta)" : (d as { detail?: string | null }).detail || "Subtexto (opcional)", true)}
          </li>
        ))}
        {customs.map(c => (
          <li key={c.key} className="text-sm"><div className="flex items-center gap-2">
            <Switch checked={c.enabled} disabled={busy} aria-label={c.title ?? ""}
              onCheckedChange={(v) => run(() => db.from("proposal_included_cards").update({ enabled: v }).eq("proposal_id", proposalId).eq("key", c.key))} />
            <span className="flex-1">{c.title} <span className="text-[10px] text-muted-foreground">(só desta proposta)</span></span>
            <button type="button" className="text-[11px] text-destructive hover:underline" disabled={busy}
              onClick={() => run(() => db.from("proposal_included_cards").delete().eq("proposal_id", proposalId).eq("key", c.key))}>Apagar</button></div>
            {c.enabled && detailField(c.key, true, "Subtexto (opcional)", true)}
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Card só desta proposta (ex.: Fotógrafo profissional)" className="h-9 text-sm"
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }} />
        <Button type="button" size="sm" variant="outline" disabled={busy || !newTitle.trim()} onClick={addCustom}>Adicionar</Button>
      </div>
    </div>
  );
}
