import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as XLSX from "xlsx";
import TripAfterAdmin from "./TripAfterAdmin";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Row = {
  id: string; slot: number; user_id: string | null; filled_by_organizer: boolean; full_name: string | null; document_type: string | null;
  document: string | null; birth_date: string | null; phone: string | null; email: string | null; dietary: string | null;
  emergency_name: string | null; emergency_phone: string | null; health_notes: string | null; terms_accepted_at: string | null; completed_at: string | null;
};
const STATUS = (r: Row | undefined) => !r || (!r.user_id && !r.filled_by_organizer) ? "Vaga livre"
  : r.completed_at ? "Ficha completa" : !r.full_name && !r.terms_accepted_at ? "Aguardando ficha" : "Ficha incompleta";
const EDITABLE: [keyof Row, string][] = [["full_name", "Nome"], ["document", "Documento"], ["birth_date", "Nascimento (AAAA-MM-DD)"], ["phone", "Telefone"], ["email", "E-mail"],
  ["dietary", "Restrições alimentares"], ["emergency_name", "Contato de emergência"], ["emergency_phone", "Telefone de emergência"], ["health_notes", "Saúde / mobilidade"]];

/**
 * Participantes da viagem para a ATMOS (decisão #38): status de cada vaga, data da ficha completa, exportação para a
 * seguradora (formato da Roca a confirmar), resumo das restrições alimentares e edição registrada.
 */
export default function TripParticipantsPanel({ proposalId, slots, startDate }: { proposalId: string; slots: number; startDate: string | null }) {
  const qc = useQueryClient();
  const { data: rows = [] } = useQuery<Row[]>({
    queryKey: ["trip-participants", proposalId],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("trip_participants").select("*").eq("proposal_id", proposalId).order("slot");
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: deadlineDays = null } = useQuery<number | null>({
    queryKey: ["site-settings", "participant_form_deadline_days"],
    queryFn: async () => {
      const { data } = await (supabase as any).from("site_settings").select("participant_form_deadline_days").maybeSingle();
      return data?.participant_form_deadline_days ?? null;
    },
  });
  const [editing, setEditing] = useState<Row | null>(null);
  const [draft, setDraft] = useState<Partial<Row>>({});
  const [msg, setMsg] = useState<string | null>(null);

  const total = Math.max(slots || 1, 1);
  const bySlot = new Map(rows.map(r => [r.slot, r]));
  const complete = rows.filter(r => r.completed_at).length;
  const deadline = deadlineDays !== null && startDate ? new Date(new Date(`${startDate}T12:00:00`).getTime() - deadlineDays * 86_400_000) : null;
  const overdue = deadline && Date.now() > deadline.getTime() && complete < total;
  const diets = rows.map(r => (r.dietary || "").trim()).filter(d => d && !/^nenhuma$/i.test(d));

  const exportXlsx = () => {
    const sheet = XLSX.utils.json_to_sheet(Array.from({ length: total }, (_, i) => {
      const r = bySlot.get(i + 1);
      return { Vaga: i + 1, Situação: STATUS(r), Nome: r?.full_name ?? "", Documento: r?.document_type === "passaporte" ? "Passaporte" : r?.document ? "CPF" : "",
        Número: r?.document ?? "", Nascimento: r?.birth_date ? r.birth_date.split("-").reverse().join("/") : "", Telefone: r?.phone ?? "", "E-mail": r?.email ?? "",
        "Restrições alimentares": r?.dietary ?? "", "Contato de emergência": r?.emergency_name ?? "", "Telefone de emergência": r?.emergency_phone ?? "",
        "Saúde/mobilidade": r?.health_notes ?? "", "Ficha completa em": r?.completed_at ? new Date(r.completed_at).toLocaleDateString("pt-BR") : "" };
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, "Participantes");
    XLSX.writeFile(wb, `participantes-${proposalId.slice(0, 8)}.xlsx`);
  };

  const saveEdit = async () => {
    if (!editing) return;
    const { error } = await (supabase as any).from("trip_participants").update(draft).eq("id", editing.id);
    if (error) { setMsg(error.message); return; }
    setEditing(null); setDraft({}); setMsg("Ficha atualizada (a edição fica registrada).");
    qc.invalidateQueries({ queryKey: ["trip-participants", proposalId] });
  };

  return (
    <section className="space-y-3 rounded-[2rem] border border-black/[0.04] bg-white p-5 shadow-sm" data-trip-participants>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-black uppercase tracking-widest">Quem vai · fichas {complete}/{total}</h3>
        <Button type="button" size="sm" variant="outline" onClick={exportXlsx}>Exportar para a seguradora (Excel)</Button>
      </div>
      {deadlineDays === null && <p className="text-[11px] text-muted-foreground">Prazo das fichas ainda não definido (Configurações).</p>}
      {overdue && <p role="alert" className="text-xs font-semibold text-destructive">Prazo das fichas vencido em {deadline!.toLocaleDateString("pt-BR")}: {total - complete} pendente(s).</p>}
      <ul className="divide-y divide-border rounded-xl border border-border text-sm">
        {Array.from({ length: total }, (_, i) => {
          const r = bySlot.get(i + 1);
          return (
            <li key={i} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span>Vaga {i + 1}{r?.full_name ? ` · ${r.full_name}` : ""}{r?.filled_by_organizer ? " · preenchida pelo organizador" : ""}</span>
              <span className="flex items-center gap-2 text-xs">
                <span className="text-muted-foreground">{STATUS(r)}{r?.completed_at ? ` em ${new Date(r.completed_at).toLocaleDateString("pt-BR")}` : ""}</span>
                {r && <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => { setEditing(r); setDraft({}); setMsg(null); }}>Editar</Button>}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-xs"><span className="font-semibold">Restrições alimentares do grupo:</span> {diets.length ? diets.join(" · ") : "nenhuma informada"}</p>
      {editing && (
        <div className="space-y-2 rounded-xl border border-border p-3">
          <p className="text-xs font-semibold">Editar ficha da vaga {editing.slot}</p>
          {EDITABLE.map(([k, label]) => (
            <label key={k} className="block text-xs space-y-1"><span>{label}</span>
              <Input value={String((draft[k] ?? editing[k]) ?? "")} onChange={(e) => setDraft(prev => ({ ...prev, [k]: e.target.value || null }))} className="h-8 text-xs" /></label>
          ))}
          <div className="flex gap-2"><Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button><Button type="button" size="sm" onClick={saveEdit}>Salvar</Button></div>
        </div>
      )}
      {msg && <p className="text-xs text-muted-foreground">{msg}</p>}
      <TripAfterAdmin proposalId={proposalId} />
    </section>
  );
}
