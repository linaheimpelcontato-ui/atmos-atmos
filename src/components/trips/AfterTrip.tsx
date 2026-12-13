// Decisão #55: "Depois da viagem" no perfil — registros, Passaporte da Chapada, avaliação e indicação.
import { useEffect, useState } from "react";
import { Download, Star, Copy, Check, Stamp } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

type Trip = { proposal_id: string; title: string | null; start_date: string | null; end_date: string | null; review: { rating: number; testimonial: string | null } | null };
type Stampy = { id: string; name: string; type: string; visited_on: string | null };
type AfterTripData = { trips: Trip[]; passport: Stampy[] };
type MediaFile = { name: string; url: string; isVideo: boolean };

const fmtDate = (d: string | null) => (d ? new Date(d + "T12:00:00").toLocaleDateString("pt-BR") : "");
const sb = supabase as any;

/** Passaporte: "N de total lugares" (exportado para teste). */
export function passportSummary(passport: Stampy[]) {
  const visited = passport.filter(p => p.visited_on).length;
  return `${visited} de ${passport.length} lugares`;
}

function TripMedia({ proposalId }: { proposalId: string }) {
  const [files, setFiles] = useState<MediaFile[] | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      const { data } = await sb.storage.from("trip-media").list(proposalId, { limit: 500, sortBy: { column: "name", order: "asc" } });
      const names = ((data || []) as { name: string }[]).map(f => f.name).filter(n => n && !n.startsWith("."));
      if (!names.length) { if (alive) setFiles([]); return; }
      const { data: signed } = await sb.storage.from("trip-media").createSignedUrls(names.map(n => `${proposalId}/${n}`), 3600);
      if (!alive) return;
      setFiles(((signed || []) as { signedUrl: string }[]).map((s, i) => ({ name: names[i], url: s.signedUrl, isVideo: /\.(mp4|mov|webm)$/i.test(names[i]) })).filter(f => f.url));
    })();
    return () => { alive = false; };
  }, [proposalId]);
  if (files === null) return <p className="text-sm text-muted-foreground">Carregando registros…</p>;
  if (!files.length) return <p className="text-sm text-muted-foreground">Os registros da viagem aparecem aqui quando a ATMOS enviar.</p>;
  const downloadAll = () => files.forEach((f, i) => setTimeout(() => {
    const a = document.createElement("a");
    a.href = f.url + (f.url.includes("?") ? "&" : "?") + "download=" + encodeURIComponent(f.name);
    a.download = f.name;
    document.body.appendChild(a); a.click(); a.remove();
  }, i * 400));
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{files.length} {files.length === 1 ? "arquivo" : "arquivos"}</p>
        <Button type="button" variant="outline" size="sm" onClick={downloadAll}><Download className="h-4 w-4 mr-1" />Baixar tudo</Button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {files.map(f => f.isVideo
          ? <video key={f.name} src={f.url} controls className="aspect-square w-full rounded object-cover bg-black" />
          : <a key={f.name} href={f.url} target="_blank" rel="noreferrer"><img src={f.url} alt={f.name} loading="lazy" className="aspect-square w-full rounded object-cover" /></a>)}
      </div>
    </div>
  );
}

function ReviewForm({ trip, onSaved }: { trip: Trip; onSaved: () => void }) {
  const [rating, setRating] = useState(trip.review?.rating ?? 0);
  const [text, setText] = useState(trip.review?.testimonial ?? "");
  const [state, setState] = useState<"idle" | "saving" | "saved" | string>("idle");
  const save = async () => {
    setState("saving");
    const { error } = await sb.rpc("trip_review_save", { p_proposal: trip.proposal_id, p_rating: rating, p_testimonial: text });
    if (error) { setState(error.message); return; }
    setState("saved"); onSaved();
  };
  return (
    <div className="space-y-2">
      <div className="flex gap-1" role="radiogroup" aria-label="Sua nota para a viagem">
        {[1, 2, 3, 4, 5].map(n => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} estrela${n > 1 ? "s" : ""}`} onClick={() => setRating(n)}>
            <Star className={`h-6 w-6 ${n <= rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground"}`} />
          </button>
        ))}
      </div>
      <Textarea value={text} onChange={e => setText(e.target.value)} placeholder="Conte como foi a viagem (opcional)" maxLength={4000} />
      <div className="flex items-center gap-3">
        <Button type="button" size="sm" disabled={!rating || state === "saving"} onClick={save}>{trip.review ? "Atualizar avaliação" : "Enviar avaliação"}</Button>
        {state === "saved" && <span className="text-sm text-green-700">Obrigado! A ATMOS recebeu sua avaliação.</span>}
        {state !== "idle" && state !== "saving" && state !== "saved" && <span className="text-sm text-destructive">{state}</span>}
      </div>
    </div>
  );
}

function Referral() {
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { sb.rpc("my_referral_code").then(({ data }: { data: string | null }) => setCode(data)); }, []);
  if (!code) return null;
  const link = `${window.location.origin}/?indicacao=${code}`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="rounded bg-muted px-2 py-1 text-xs break-all">{link}</code>
      <Button type="button" variant="outline" size="sm" onClick={() => { void navigator.clipboard?.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
        {copied ? <Check className="h-4 w-4 mr-1" /> : <Copy className="h-4 w-4 mr-1" />}{copied ? "Copiado" : "Copiar link"}
      </Button>
    </div>
  );
}

export default function AfterTrip() {
  const [data, setData] = useState<AfterTripData | null>(null);
  const load = () => sb.rpc("my_after_trip").then(({ data }: { data: AfterTripData | null }) => setData(data));
  useEffect(() => { load(); }, []);
  // Só aparece depois da primeira viagem realizada.
  if (!data || !data.trips?.length) return null;
  return (
    <section className="space-y-8 border-t pt-10" data-testid="after-trip">
      <h2 className="text-xl font-bold">Depois da viagem</h2>
      {data.trips.map(trip => (
        <div key={trip.proposal_id} className="space-y-6 rounded-xl border p-5">
          <div>
            <h3 className="font-semibold">{trip.title || "Sua viagem"}</h3>
            <p className="text-xs text-muted-foreground">{fmtDate(trip.start_date)} – {fmtDate(trip.end_date)}</p>
          </div>
          <div className="space-y-2">
            <h4 className="text-sm font-semibold uppercase tracking-wide">Registros da viagem</h4>
            <TripMedia proposalId={trip.proposal_id} />
          </div>
          <div className="space-y-2">
            <h4 className="text-sm font-semibold uppercase tracking-wide">Sua avaliação</h4>
            <ReviewForm trip={trip} onSaved={load} />
          </div>
        </div>
      ))}
      <div className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h3 className="font-semibold flex items-center gap-2"><Stamp className="h-4 w-4" />Passaporte da Chapada</h3>
          <span className="text-sm text-muted-foreground">{passportSummary(data.passport)}</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {data.passport.map(p => (
            <div key={p.id} className={`rounded-lg border p-2 text-xs ${p.visited_on ? "border-amber-400 bg-amber-50" : "opacity-50"}`}>
              <p className="font-semibold leading-tight">{p.name}</p>
              <p className="text-muted-foreground">{p.visited_on ? `Visitado em ${fmtDate(p.visited_on)}` : "Ainda não visitado"}</p>
            </div>
          ))}
        </div>
      </div>
      <div className="space-y-2">
        <h3 className="font-semibold">Indique um amigo</h3>
        <p className="text-sm text-muted-foreground">Envie seu link pessoal. Quem criar a conta por ele fica registrado como indicação sua.</p>
        <Referral />
      </div>
    </section>
  );
}
