// Decisão #59: Assumir / Encerrar atendimento, marcar como perdido, datas sugeridas (B2B) e reunião (B2B).
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Headset, LogOut, XCircle, CalendarClock, CalendarX, Save } from "lucide-react";
import { LOST_REASONS } from "@/lib/pipelineStages";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface AttendanceProspect {
  id: string;
  segment: string;
  human_attendance?: boolean | null;
  assigned_at?: string | null;
  suggested_dates?: string | null;
  change_request?: string | null;
  tags?: string[] | null;
  lost_reason?: string | null;
}

interface Meeting { id: string; event_date: string; meeting_url: string | null }

export default function AttendancePanel({ prospect, assignedName, onChanged }: {
  prospect: AttendanceProspect;
  assignedName?: string | null;
  onChanged?: () => void;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [lostOpen, setLostOpen] = useState(false);
  const [lostReason, setLostReason] = useState<string>("");
  const [lostText, setLostText] = useState("");
  const [dates, setDates] = useState(prospect.suggested_dates ?? "");
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [when, setWhen] = useState("");
  const [url, setUrl] = useState("");
  const isB2B = prospect.segment === "b2b";

  useEffect(() => { setDates(prospect.suggested_dates ?? ""); }, [prospect.id, prospect.suggested_dates]);

  useEffect(() => {
    if (!isB2B) return;
    (async () => {
      const { data } = await db.from("calendar_events").select("id, event_date, meeting_url")
        .eq("prospect_id", prospect.id).eq("event_type", "meeting").gte("event_date", new Date().toISOString())
        .order("event_date").limit(1).maybeSingle();
      setMeeting(data ?? null);
      setWhen(data ? format(new Date(data.event_date), "yyyy-MM-dd'T'HH:mm") : "");
      setUrl(data?.meeting_url ?? "");
    })();
  }, [prospect.id, isB2B]);

  const run = async (fn: string, args: Record<string, unknown>, ok: string) => {
    setBusy(true);
    const { error } = await db.rpc(fn, args);
    setBusy(false);
    if (error) { toast({ title: "Não foi possível", description: error.message, variant: "destructive" }); return false; }
    toast({ title: ok });
    onChanged?.();
    return true;
  };

  const confirmLost = async () => {
    const reason = lostReason === "Outro" || !lostReason ? lostText.trim() : [lostReason, lostText.trim()].filter(Boolean).join(" — ");
    if (reason.length < 2) { toast({ title: "Escolha ou escreva o motivo", variant: "destructive" }); return; }
    if (await run("pipeline_mark_lost", { p_prospect: prospect.id, p_reason: reason }, "Marcado como perdido")) setLostOpen(false);
  };

  const saveMeeting = async () => {
    if (!when) { toast({ title: "Escolha a data e a hora", variant: "destructive" }); return; }
    const ok = await run("pipeline_schedule_meeting",
      { p_prospect: prospect.id, p_when: new Date(when).toISOString(), p_url: url, p_event: meeting?.id ?? null },
      meeting ? "Reunião reagendada" : "Reunião agendada");
    if (ok) {
      const { data } = await db.from("calendar_events").select("id, event_date, meeting_url").eq("prospect_id", prospect.id)
        .eq("event_type", "meeting").gte("event_date", new Date().toISOString()).order("event_date").limit(1).maybeSingle();
      setMeeting(data ?? null);
    }
  };

  const cancelMeeting = async () => {
    if (!meeting) return;
    const reason = window.prompt("Motivo do cancelamento (opcional):") ?? "";
    if (await run("pipeline_cancel_meeting", { p_event: meeting.id, p_reason: reason }, "Reunião cancelada")) {
      setMeeting(null); setWhen(""); setUrl("");
    }
  };

  return (
    <div className="rounded-xl border border-admin-border/50 p-3 space-y-3" data-testid="attendance-panel">
      <div className="flex flex-wrap items-center gap-2">
        {prospect.human_attendance ? (
          <span className="text-xs font-medium text-emerald-700">
            Em atendimento{assignedName ? ` com ${assignedName}` : ""}
            {prospect.assigned_at ? ` · desde ${format(new Date(prospect.assigned_at), "dd/MM HH:mm", { locale: ptBR })}` : ""}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">Ninguém assumiu este atendimento.</span>
        )}
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="outline" disabled={busy} className="gap-1.5 text-xs"
            onClick={() => run("pipeline_assume", { p_prospect: prospect.id }, "Atendimento assumido")}>
            <Headset className="h-3.5 w-3.5" /> Assumir
          </Button>
          {prospect.human_attendance && (
            <Button size="sm" variant="outline" disabled={busy} className="gap-1.5 text-xs"
              onClick={() => run("pipeline_end_attendance", { p_prospect: prospect.id }, "Atendimento encerrado")}>
              <LogOut className="h-3.5 w-3.5" /> Encerrar atendimento
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={busy} className="gap-1.5 text-xs text-destructive"
            onClick={() => setLostOpen((v) => !v)}>
            <XCircle className="h-3.5 w-3.5" /> Perdido
          </Button>
        </div>
      </div>

      {prospect.change_request && prospect.tags?.includes("Pediu alteração") && (
        <p className="text-xs whitespace-pre-line"><span className="font-semibold">Alteração pedida:</span> {prospect.change_request}</p>
      )}
      {prospect.lost_reason && <p className="text-xs text-destructive">Motivo da perda: {prospect.lost_reason}</p>}

      {lostOpen && (
        <div className="space-y-2 rounded-lg bg-destructive/5 p-2">
          <Select value={lostReason} onValueChange={setLostReason}>
            <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Motivo" /></SelectTrigger>
            <SelectContent>{LOST_REASONS.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
          </Select>
          <Input className="h-8 text-xs" placeholder="Detalhe (obrigatório em Outro)" value={lostText} onChange={(e) => setLostText(e.target.value)} />
          <Button size="sm" variant="destructive" disabled={busy} onClick={confirmLost} className="text-xs">Confirmar perda</Button>
        </div>
      )}

      {isB2B && (
        <>
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Datas sugeridas pelo grupo</p>
            <div className="flex gap-2">
              <Textarea rows={2} className="text-xs" value={dates} onChange={(e) => setDates(e.target.value)}
                placeholder="Ex.: 12/05 às 10h · 13/05 às 15h · 14/05 às 9h" />
              <Button size="icon" variant="outline" disabled={busy} aria-label="Salvar datas sugeridas"
                onClick={() => run("pipeline_set_suggested_dates", { p_prospect: prospect.id, p_text: dates }, "Datas salvas")}>
                <Save className="h-4 w-4" />
              </Button>
            </div>
          </div>
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {meeting ? `Reunião em ${format(new Date(meeting.event_date), "dd/MM/yyyy HH:mm", { locale: ptBR })}` : "Reunião"}
            </p>
            <div className="flex flex-wrap gap-2">
              <Input type="datetime-local" className="h-8 w-auto text-xs" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Data e hora da reunião" />
              <Input className="h-8 flex-1 min-w-[160px] text-xs" placeholder="Link da chamada" value={url} onChange={(e) => setUrl(e.target.value)} />
              <Button size="sm" disabled={busy} onClick={saveMeeting} className="gap-1.5 text-xs">
                <CalendarClock className="h-3.5 w-3.5" /> {meeting ? "Reagendar" : "Agendar reunião"}
              </Button>
              {meeting && (
                <Button size="sm" variant="outline" disabled={busy} onClick={cancelMeeting} className="gap-1.5 text-xs">
                  <CalendarX className="h-3.5 w-3.5" /> Cancelar
                </Button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
