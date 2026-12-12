import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import Layout from "@/components/layout/Layout";
import PageSEO from "@/components/seo/PageSEO";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import TripForm from "@/components/trips/TripForm";

type Info = { proposal_id: string; title: string; start_date: string | null; end_date: string | null; slots: number; taken: number; share_link: string | null; show_values: boolean; already_in: boolean };

/** Link de convite da viagem (decisão #38): cada pessoa que entra ocupa uma vaga e preenche a própria ficha. */
export default function TripInvite() {
  const { code = "" } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [slot, setSlot] = useState<number | null>(null);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const { data: info, isLoading } = useQuery<Info | null>({
    queryKey: ["trip-invite", code],
    queryFn: async () => {
      const { data, error: e } = await (supabase as any).rpc("trip_invite_info", { p_code: code });
      if (e) throw e;
      return data ?? null;
    },
  });

  const join = async () => {
    setJoining(true); setError(null);
    const { data, error: e } = await (supabase as any).rpc("trip_join", { p_code: code });
    setJoining(false);
    if (e) { setError(e.message); return; }
    setSlot(data?.slot ?? null);
  };

  const dates = info?.start_date ? `${new Date(`${info.start_date}T12:00:00`).toLocaleDateString("pt-BR")}${info.end_date ? ` – ${new Date(`${info.end_date}T12:00:00`).toLocaleDateString("pt-BR")}` : ""}` : "";
  const full = info ? info.taken >= info.slots && !info.already_in : false;

  return (
    <Layout>
      <PageSEO title="Convite para a viagem | ATMOS" description="Entre na viagem e preencha a sua ficha de participante." path={`/viagem/${code}`} />
      <div className="container max-w-2xl py-32 space-y-6">
        {isLoading ? <p className="text-muted-foreground">Carregando convite...</p> : !info ? (
          <p role="alert">Este convite não existe ou a viagem ainda não foi confirmada.</p>
        ) : done ? (
          <div className="space-y-4">
            <h1 className="text-2xl font-bold">Ficha salva!</h1>
            <p className="text-muted-foreground">Você encontra esta viagem em Minhas viagens, no seu perfil.</p>
            <Button onClick={() => navigate("/perfil")}>Ir para o meu perfil</Button>
          </div>
        ) : (
          <>
            <div>
              <p className="text-xs uppercase tracking-[0.3em] text-muted-foreground">Você foi convidado para</p>
              <h1 className="text-3xl font-bold">{info.title}</h1>
              <p className="text-muted-foreground">{dates}{dates ? " · " : ""}{info.slots} {info.slots === 1 ? "pessoa" : "pessoas"}</p>
            </div>
            {info.share_link && <Button asChild variant="outline"><a href={`/proposta/${info.share_link}`} target="_blank" rel="noopener noreferrer">Ver o roteiro</a></Button>}
            {slot === null && !info.already_in && (
              full ? <p role="alert">As vagas desta viagem já foram preenchidas. Para aumentar o grupo, fale com a ATMOS.</p>
                : <Button onClick={join} disabled={joining}>{joining ? "Entrando..." : "Preencher minha ficha"}</Button>
            )}
            {slot === null && info.already_in && <Button onClick={join} disabled={joining}>Abrir minha ficha</Button>}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            {slot !== null && <TripForm proposalId={info.proposal_id} slot={slot} onSaved={() => setDone(true)} />}
          </>
        )}
      </div>
    </Layout>
  );
}
