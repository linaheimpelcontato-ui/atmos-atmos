import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import TripForm from "./TripForm";
import TripPayments from "./TripPayments";
import { getWishlistImageSources } from "@/lib/favoriteImages";
import { OptimizedImage } from "@/components/ui/OptimizedImage";

type Slot = { slot: number; status: string; name: string | null; filled_by_organizer: boolean };
type Trip = {
  proposal_id: string; title: string; start_date: string | null; end_date: string | null; slots: number;
  show_values?: boolean | null; is_organizer: boolean; invite_code: string | null; share_link: string | null; my_slot: number | null; my_status: string | null; group: Slot[] | null;
};

/** Um cartão por proposta ou viagem (decisão #66). */
export type TripCard = {
  proposal_id: string; title: string; start_date: string | null; end_date: string | null; slots: number; is_organizer: boolean;
  status: "negociacao" | "confirmada" | "realizada" | "cancelada"; sent_at: string | null; valid_until: string | null; share_link: string | null;
  contract_url: string | null; invited: boolean; attendant: string | null; stay: string | null; cover: { id: string; type: "waterfall" | "experience" } | null;
};
export const CARD_STATUS: Record<TripCard["status"], { label: string; tone: string }> = {
  negociacao: { label: "Em negociação", tone: "bg-amber-100 text-amber-800" },
  confirmada: { label: "Confirmada", tone: "bg-emerald-100 text-emerald-800" },
  realizada: { label: "Realizada", tone: "bg-sky-100 text-sky-800" },
  cancelada: { label: "Cancelada", tone: "bg-muted text-muted-foreground" },
};
export function useTripCards(enabled = true) {
  return useQuery<TripCard[]>({
    queryKey: ["my-trip-cards"], enabled,
    queryFn: async () => { const { data, error } = await (supabase as any).rpc("my_trip_cards"); if (error) throw error; return (data ?? []) as TripCard[]; },
  });
}
const fmt = (d: string | null) => (d ? new Date(d.length > 10 ? d : `${d}T12:00:00`).toLocaleDateString("pt-BR") : "");
const tripDays = (a: string | null, b: string | null) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1 : null);
const atmosWhatsApp = (title: string) => `https://wa.me/5511933697400?text=${encodeURIComponent(`Olá! Quero falar sobre a minha viagem "${title}".`)}`;

export const SLOT_STATUS: Record<string, { label: string; tone: string }> = {
  livre: { label: "Vaga livre", tone: "bg-muted text-muted-foreground" },
  convidado: { label: "Convite enviado", tone: "bg-sky-100 text-sky-800" },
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
  const { data: cards = [], isLoading: cardsLoading } = useTripCards();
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

  const markSent = async (proposalId: string) => {
    await (supabase as any).rpc("trip_invite_sent", { p_proposal: proposalId });
    qc.invalidateQueries({ queryKey: ["my-trip-cards"] });
  };

  if (isLoading || cardsLoading) return <p className="text-sm text-muted-foreground">Carregando viagens...</p>;
  if (cards.length === 0) return (
    <div className="space-y-3 rounded-2xl border border-dashed border-border p-8 text-center">
      <p className="text-muted-foreground">Você ainda não tem proposta nem viagem com a ATMOS. Quando tiver, ela aparece aqui.</p>
      <Button asChild><Link to="/roteiros">Ver roteiros prontos</Link></Button>
    </div>
  );

  return (
    <section className="space-y-6" aria-labelledby="my-trips-title">
      <h2 id="my-trips-title" className="text-lg font-bold">Minhas viagens</h2>
      {cards.map(card => {
        const trip = card.status === "confirmada" ? trips.find(t => t.proposal_id === card.proposal_id) : undefined;
        const badge = <span className={`rounded-full px-3 py-1 text-xs font-semibold ${CARD_STATUS[card.status].tone}`}>{CARD_STATUS[card.status].label}</span>;
        if (!trip) return (
          <article key={card.proposal_id} className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-white p-5 ${card.status === "cancelada" ? "opacity-70" : ""}`} data-trip={card.proposal_id} data-status={card.status}>
            <div>
              <h3 className="font-bold">{card.title}</h3>
              <p className="text-xs text-muted-foreground">
                {card.status === "negociacao"
                  ? [card.sent_at && `Enviada em ${fmt(card.sent_at)}`, card.valid_until && `válida até ${fmt(card.valid_until)}`].filter(Boolean).join(" · ")
                  : [fmt(card.start_date), fmt(card.end_date)].filter(Boolean).join(" – ")}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {badge}
              {card.share_link && <Button asChild size="sm" variant="outline"><a href={`/proposta/${card.share_link}`} target="_blank" rel="noopener noreferrer">Ver proposta</a></Button>}
            </div>
          </article>
        );
        const [coverSrc, ...coverFallback] = card.cover ? getWishlistImageSources(card.cover) : [];
        const days = tripDays(card.start_date, card.end_date);
        const left = daysUntil(trip.start_date);
        const inviteUrl = trip.invite_code ? `${window.location.origin}/viagem/${trip.invite_code}` : null;
        const inviteText = `Vamos juntos para a Chapada! Entre no link para fazer parte da viagem "${trip.title}" e preencher a sua ficha: ${inviteUrl}`;
        return (
          <article key={trip.proposal_id} className="overflow-hidden rounded-2xl border border-border bg-white" data-trip={trip.proposal_id} data-status={card.status}>
            {coverSrc && <OptimizedImage src={coverSrc} fallbackSrcs={coverFallback} alt="" loading="lazy" containerClassName="h-48 w-full bg-[#1A261B] sm:h-60" className="h-full w-full object-cover" />}
            <div className="space-y-4 p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-bold">{trip.title}</h3>
                <p className="text-xs text-muted-foreground">
                  {trip.start_date ? new Date(`${trip.start_date}T12:00:00`).toLocaleDateString("pt-BR") : ""}{trip.end_date ? ` – ${new Date(`${trip.end_date}T12:00:00`).toLocaleDateString("pt-BR")}` : ""}{days ? ` · ${days} ${days === 1 ? "dia" : "dias"}` : ""} · {trip.slots} {trip.slots === 1 ? "pessoa" : "pessoas"}
                </p>
              </div>
              <div className="flex flex-col items-end gap-1">
                {badge}
                {left !== null && left > 0 && <span className="text-xs text-muted-foreground">{left} {left === 1 ? "dia" : "dias"} para a sua viagem</span>}
              </div>
            </div>
            {card.stay && <p className="text-sm"><span className="text-muted-foreground">Hospedagem:</span> {card.stay}</p>}
            <div className="flex flex-wrap gap-2">
              {trip.share_link && <Button asChild size="sm" variant="outline"><a href={`/proposta/${trip.share_link}`} target="_blank" rel="noopener noreferrer">{trip.is_organizer ? "Ver proposta" : "Ver o roteiro"}</a></Button>}
              {trip.my_slot && (
                <Button size="sm" onClick={() => setEditing({ proposalId: trip.proposal_id, slot: trip.my_slot!, byOrganizer: false })}>
                  {trip.my_status === "completa" ? "Ver minha ficha" : "Preencher minha ficha"}
                </Button>
              )}
            </div>
            {trip.is_organizer && (
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {card.contract_url && <a className="underline" href={card.contract_url} target="_blank" rel="noopener noreferrer">Contrato assinado</a>}
                <a className="underline" href={atmosWhatsApp(trip.title)} target="_blank" rel="noopener noreferrer">Falar com a ATMOS{card.attendant ? ` (${card.attendant})` : ""}</a>
              </p>
            )}
            {trip.is_organizer && <TripPayments proposalId={trip.proposal_id} tripTitle={trip.title} />}
            {trip.is_organizer && trip.group && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold">Quem vai com você</h4>
                  {inviteUrl && (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(inviteUrl); void markSent(trip.proposal_id); setCopied(trip.proposal_id); setTimeout(() => setCopied(null), 2000); }}>
                        {copied === trip.proposal_id ? "Link copiado" : "+ Convidar pessoa (copiar link)"}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => { void markSent(trip.proposal_id); window.open(`https://wa.me/?text=${encodeURIComponent(inviteText)}`, "_blank"); }}>WhatsApp</Button>
                      <Button size="sm" variant="outline" asChild><a href={`mailto:?subject=${encodeURIComponent(`Convite para a viagem "${trip.title}"`)}&body=${encodeURIComponent(inviteText)}`} onClick={() => void markSent(trip.proposal_id)}>E-mail</a></Button>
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
                    const st = SLOT_STATUS[s.status === "livre" && card.invited ? "convidado" : s.status] ?? SLOT_STATUS.livre;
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
            </div>
          </article>
        );
      })}
    </section>
  );
}
