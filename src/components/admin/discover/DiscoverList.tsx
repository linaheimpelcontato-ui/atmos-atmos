import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";

export type DiscoverProspect = {
  id: string; name: string; kind: string | null; city: string | null; website: string | null; instagram: string | null;
  contact_name: string | null; email: string | null; phone: string | null; notes: string | null; status: string;
  source: string; converted_prospect_id: string | null; created_at: string;
};
type Template = { id: string; title: string; subject: string | null; body: string; channel: string | null };

export const DISCOVER_STATUS: Record<string, string> = { mapeado: "Mapeado", contatado: "Contatado", respondeu: "Respondeu", sem_interesse: "Sem interesse" };
const KINDS: Record<string, string> = { agencia: "Agência", empresa: "Empresa", facilitador: "Facilitador de retiro", outro: "Outro" };
const db = supabase as any;
const waNumber = (raw: string | null) => { const d = String(raw ?? "").replace(/\D/g, ""); return d.length === 10 || d.length === 11 ? `55${d}` : d; };
const fill = (text: string, p: DiscoverProspect) => text.replace(/\{\{?\s*(nome|name|empresa|company)\s*\}?\}/gi, (_m, k) => (/nome|name/i.test(k) ? (p.contact_name || p.name) : p.name));

/** Decisão #42: lista do Descobrir — status próprio, modelos de mensagem, "Virou lead" e as agências do "Mapeado". */
export default function DiscoverList() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<string>("todos");
  const [open, setOpen] = useState<string | null>(null);
  const [templateId, setTemplateId] = useState<string>("");
  const [manual, setManual] = useState({ name: "", kind: "agencia", city: "", phone: "", email: "" });
  const { data: rows = [] } = useQuery<DiscoverProspect[]>({
    queryKey: ["discover-prospects"],
    queryFn: async () => {
      const { data, error } = await db.from("discover_prospects").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: templates = [] } = useQuery<Template[]>({
    queryKey: ["message-templates-discover"],
    queryFn: async () => {
      const { data } = await db.from("email_templates").select("id, title, subject, body, channel").order("title");
      return data ?? [];
    },
  });
  const { data: mapeado } = useQuery<{ to_move: number; kept: number } | null>({
    queryKey: ["discover-mapeado"],
    queryFn: async () => {
      const { data, error } = await db.rpc("discover_import_mapeado", { p_apply: false });
      if (error) return null;
      return data;
    },
  });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["discover-prospects"] }); qc.invalidateQueries({ queryKey: ["discover-mapeado"] }); };
  const shown = useMemo(() => rows.filter(r => filter === "todos" || (filter === "lead" ? !!r.converted_prospect_id : r.status === filter && !r.converted_prospect_id)), [rows, filter]);

  const update = async (id: string, patch: Partial<DiscoverProspect>) => {
    const { error } = await db.from("discover_prospects").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) toast({ title: "Não foi possível salvar", description: error.message, variant: "destructive" }); else refresh();
  };
  const toLead = async (p: DiscoverProspect) => {
    const { error } = await db.rpc("discover_to_lead", { p_id: p.id });
    if (error) toast({ title: "Não foi possível criar o lead", description: error.message, variant: "destructive" });
    else { toast({ title: `${p.name} virou lead`, description: "O card está no pipeline B2B, em Lead recebido." }); refresh(); }
  };
  const importMapeado = async () => {
    if (!mapeado?.to_move) return;
    if (!window.confirm(`Trazer ${mapeado.to_move} agência(s) do "Mapeado" para o Descobrir? Elas saem do pipeline B2B.${mapeado.kept ? ` ${mapeado.kept} com proposta ou financeiro ficam no pipeline.` : ""}`)) return;
    const { data, error } = await db.rpc("discover_import_mapeado", { p_apply: true });
    if (error) toast({ title: "Não foi possível trazer as agências", description: error.message, variant: "destructive" });
    else { toast({ title: `${data?.to_move ?? 0} agência(s) trazidas para o Descobrir` }); refresh(); }
  };
  const addManual = async () => {
    if (!manual.name.trim()) return;
    const { error } = await db.from("discover_prospects").insert({ name: manual.name.trim(), kind: manual.kind, city: manual.city || null, phone: manual.phone || null, email: manual.email || null });
    if (error) toast({ title: "Não foi possível salvar", description: error.message, variant: "destructive" });
    else { setManual({ name: "", kind: "agencia", city: "", phone: "", email: "" }); refresh(); }
  };

  return (
    <section className="space-y-4" aria-labelledby="discover-list-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="discover-list-title" className="text-lg font-bold">Lista de prospecção ({rows.length})</h2>
        {!!mapeado?.to_move && <Button size="sm" variant="outline" onClick={importMapeado}>Trazer {mapeado.to_move} do "Mapeado" do pipeline</Button>}
      </div>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filtrar por status">
        {[["todos", "Todos"], ...Object.entries(DISCOVER_STATUS), ["lead", "Viraram lead"]].map(([k, l]) => (
          <Button key={k} size="sm" variant={filter === k ? "default" : "outline"} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}>
            {l} ({k === "todos" ? rows.length : k === "lead" ? rows.filter(r => r.converted_prospect_id).length : rows.filter(r => r.status === k && !r.converted_prospect_id).length})
          </Button>
        ))}
      </div>
      <ul className="divide-y divide-border rounded-xl border border-border bg-white">
        {shown.length === 0 && <li className="px-4 py-6 text-sm text-muted-foreground">Nenhum contato aqui.</li>}
        {shown.map(p => {
          const tpl = templates.find(t => t.id === templateId);
          const text = tpl ? fill(tpl.body, p) : "";
          return (
            <li key={p.id} className="px-4 py-3 space-y-2" data-discover={p.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" className="text-left" onClick={() => setOpen(open === p.id ? null : p.id)}>
                  <span className="font-semibold">{p.name}</span>
                  <span className="text-xs text-muted-foreground"> · {KINDS[p.kind ?? ""] ?? "—"}{p.city ? ` · ${p.city}` : ""}{p.contact_name ? ` · ${p.contact_name}` : ""}</span>
                </button>
                <span className="flex items-center gap-2">
                  {p.converted_prospect_id ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">Virou lead</span> : (
                    <>
                      <select aria-label={`Status de ${p.name}`} value={p.status} onChange={e => update(p.id, { status: e.target.value })} className="h-8 rounded-md border border-input bg-background px-2 text-xs">
                        {Object.entries(DISCOVER_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                      </select>
                      <Button size="sm" className="h-8 text-xs" onClick={() => toLead(p)}>Virou lead</Button>
                    </>
                  )}
                </span>
              </div>
              {open === p.id && (
                <div className="space-y-2 rounded-lg bg-muted/30 p-3 text-sm">
                  <div className="grid sm:grid-cols-2 gap-2">
                    {(["contact_name", "phone", "email", "website", "instagram", "city"] as const).map(k => (
                      <Input key={k} aria-label={k} placeholder={{ contact_name: "Contato", phone: "Telefone/WhatsApp", email: "E-mail", website: "Site", instagram: "Instagram", city: "Cidade" }[k]}
                        defaultValue={p[k] ?? ""} onBlur={e => e.target.value !== (p[k] ?? "") && update(p.id, { [k]: e.target.value || null } as any)} className="h-8 text-xs" />
                    ))}
                  </div>
                  <Textarea aria-label="Observações" rows={2} placeholder="Observações" defaultValue={p.notes ?? ""} onBlur={e => e.target.value !== (p.notes ?? "") && update(p.id, { notes: e.target.value || null })} className="text-xs" />
                  <div className="flex flex-wrap items-center gap-2">
                    <select aria-label="Modelo de mensagem" value={templateId} onChange={e => setTemplateId(e.target.value)} className="h-8 rounded-md border border-input bg-background px-2 text-xs">
                      <option value="">Modelo de mensagem...</option>
                      {templates.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
                    </select>
                    <Button size="sm" variant="outline" className="h-8 text-xs" disabled={!tpl || !p.phone}
                      onClick={() => window.open(`https://api.whatsapp.com/send?phone=${waNumber(p.phone)}&text=${encodeURIComponent(text)}`, "_blank")}>WhatsApp</Button>
                    <Button size="sm" variant="outline" className="h-8 text-xs" disabled={!tpl || !p.email}
                      onClick={() => window.open(`mailto:${p.email}?subject=${encodeURIComponent(tpl?.subject ?? "")}&body=${encodeURIComponent(text)}`, "_blank")}>E-mail</Button>
                    <Button size="sm" variant="ghost" className="h-8 text-xs text-destructive" onClick={async () => {
                      if (!window.confirm(`Apagar ${p.name} do Descobrir?`)) return;
                      const { error } = await db.from("discover_prospects").delete().eq("id", p.id); if (!error) refresh();
                    }}>Apagar</Button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="rounded-xl border border-dashed border-border p-3 space-y-2">
        <p className="text-xs font-semibold">Adicionar contato à mão</p>
        <div className="flex flex-wrap gap-2">
          <Input aria-label="Nome do contato novo" placeholder="Nome / empresa" value={manual.name} onChange={e => setManual(m => ({ ...m, name: e.target.value }))} className="h-8 w-48 text-xs" />
          <select aria-label="Tipo do contato novo" value={manual.kind} onChange={e => setManual(m => ({ ...m, kind: e.target.value }))} className="h-8 rounded-md border border-input bg-background px-2 text-xs">
            {Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <Input placeholder="Cidade" value={manual.city} onChange={e => setManual(m => ({ ...m, city: e.target.value }))} className="h-8 w-32 text-xs" />
          <Input placeholder="Telefone" value={manual.phone} onChange={e => setManual(m => ({ ...m, phone: e.target.value }))} className="h-8 w-36 text-xs" />
          <Input placeholder="E-mail" value={manual.email} onChange={e => setManual(m => ({ ...m, email: e.target.value }))} className="h-8 w-48 text-xs" />
          <Button size="sm" className="h-8 text-xs" disabled={!manual.name.trim()} onClick={addManual}>Adicionar</Button>
        </div>
      </div>
    </section>
  );
}
