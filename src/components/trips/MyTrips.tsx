import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import TripForm from "./TripForm";
import TripPayments from "./TripPayments";

type Slot = { slot: number; status: string; name: string | null; filled_by_organizer: boolean };
type Trip = {
  proposal_id: string; title: string; start_date: string | null; end_date: string | null; slots: number;
  show_values?: boolean | null; is_organizer: boolean; invite_code: string | null; share_link: string | null; my_slot: number | null; my_status: string | null; group: Slot[] | null;
};

export const SLOT_STATUS: Record<string, { label: string; tone: string }> = {
  livre: { label: "Vaga livre", tone: "bg-muted text-muted-foreground" },
  aguardando: { label: "Aguardando ficha", tone: "bg-amber-100 text-amber-800" },
  incompleta: { label: "Ficha incompleta", tone: "bg-amber-100 text-amber-800" },
  completa: { label: "Ficha completa", tone: "bg-emerald-100 text-emerald-800" },
};

const daysUntil = (d: string | null) => {
  if (!d) return null;
  const ms = new Date(`${d}T12:00:00`).getTime() - Date.now();
  return Math.ceil(ms / 86_400_000);
};

/** "Minhas viagens" com "Quem vai com você" (decisão #38, PDF "Perfil do usuário"). */
export default function MyTrips() {
  const qc = useQueryClient();
  const { data: trips = [], isLoading } = useQuery<Trip[]>({
    queryKey: ["my-trips"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("my_trips");
      if (error) throw error;
      return (data ?? []) as Trip[];
    },
  });
  const [editing, setEditing] = useState<{ proposalId: string; slot: number; byOrganizer: boolean } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const [valuesError, setValuesError] = useState<string | null>(null);
  const setValues = async (proposalId: string, show: boolean) => {
    const { error } = await (supabase as any).rpc("trip_invite_set_values", { p_proposal: proposalId, p_show: show });
    setValuesError(error ? proposalId : null);
    qc.invalidateQueries({ queryKey: ["my-trips"] });
  };
  // A ficha abre no fim do cartão, depois das vagas: leva a tela até ela.
  useEffect(() => { if (editing) formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [editing]);

  if (isLoading) return <p className="text-sm text-muted-foreground">Carregando viagens...</p>;
  if (trips.length === 0) return null;

  return (
    <section className="space-y-6" aria-labelledby="my-trips-title">
      <h2 id="my-trips-title" className="text-lg font-bold">Minhas viagens</h2>
      {trips.map(trip => {
        const left = daysUntil(trip.start_date);
        const inviteUrl = trip.invite_code ? `${window.location.origin}/viagem/${trip.invite_code}` : null;
        const inviteText = `Vamos juntos para a Chapada! Entre no link para fazer parte da viagem "${trip.title}" e preencher a sua ficha: ${inviteUrl}`;
        return (
          <article key={trip.proposal_id} className="rounded-2xl border border-border bg-white p-5 space-y-4" data-trip={trip.proposal_id}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-bold">{trip.title}</h3>
                <p className="text-xs text-muted-foreground">
                  {trip.start_date ? new Date(`${trip.start_date}T12:00:00`).toLocaleDateString("pt-BR") : ""}{trip.end_date ? ` – ${new Date(`${trip.end_date}T12:00:00`).toLocaleDateString("pt-BR")}` : ""} · {trip.slots} {trip.slots === 1 ? "pessoa" : "pessoas"}
                </p>
              </div>
              <div className="flex flex-col items-end gap-1">
                <Badge>Confirmada</Badge>
                {left !== null && left > 0 && <span className="text-xs text-muted-foreground">{left} {left === 1 ? "dia" : "dias"} para a sua viagem</span>}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {trip.share_link && <Button asChild size="sm" variant="outline"><a href={`/proposta/${trip.share_link}`} target="_blank" rel="noopener noreferrer">{trip.is_organizer ? "Ver proposta" : "Ver o roteiro"}</a></Button>}
              {trip.my_slot && (
                <Button size="sm" onClick={() => setEditing({ proposalId: trip.proposal_id, slot: trip.my_slot!, byOrganizer: false })}>
                  {trip.my_status === "completa" ? "Ver minha ficha" : "Preencher minha ficha"}
                </Button>
              )}
            </div>
            {trip.is_organizer && <TripPayments proposalId={trip.proposal_id} />}
            {trip.is_organizer && trip.group && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold">Quem vai com você</h4>
                  {inviteUrl && (
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(inviteUrl); setCopied(trip.proposal_id); setTimeout(() => setCopied(null), 2000); }}>
                        {copied === trip.proposal_id ? "Link copiado" : "+ Convidar pessoa (copiar link)"}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(inviteText)}`, "_blank")}>WhatsApp</Button>
                    </div>
                  )}
                </div>
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={trip.show_values === true} onChange={(e) => setValues(trip.proposal_id, e.target.checked)} />
                  <span>Mostrar os valores da viagem aos convidados
                    <span className="block text-xs text-muted-foreground">{trip.show_values ? "Quem entra pelo convite vê a proposta com os valores." : "Quem entra pelo convite vê o roteiro sem nenhum valor. Para convidar, use o link do convite, não o da proposta."}</span>
                  </span>
                </label>
                {valuesError === trip.proposal_id && <p role="alert" className="text-sm text-destructive">Não foi possível salvar. Tente de novo.</p>}
                <ul className="divide-y divide-border rounded-xl border border-border">
                  {trip.group.map(s => {
                    const st = SLOT_STATUS[s.status] ?? SLOT_STATUS.livre;
                    const canFillForOther = s.slot !== trip.my_slot && (s.status === "livre" || s.filled_by_organizer);
                    return (
                      <li key={s.slot} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                        <span>Vaga {s.slot}{s.slot === trip.my_slot ? " · você" : s.name ? ` · ${s.name}` : ""}{s.filled_by_organizer ? " · preenchida pelo organizador" : ""}</span>
                        <span className="flex items-center gap-2">
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.tone}`}>{st.label}</span>
                          {canFillForOther && <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setEditing({ proposalId: trip.proposal_id, slot: s.slot, byOrganizer: true })}>{s.filled_by_organizer ? "Editar ficha" : "Preencher por outra pessoa"}</Button>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {editing?.proposalId === trip.proposal_id && (
              <div ref={formRef} className="rounded-xl border border-border p-4 scroll-mt-24">
                <TripForm proposalId={editing.proposalId} slot={editing.slot} byOrganizer={editing.byOrganizer}
                  onCancel={() => setEditing(null)}
                  onSaved={() => { setEditing(null); qc.invalidateQueries({ queryKey: ["my-trips"] }); }} />
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}
