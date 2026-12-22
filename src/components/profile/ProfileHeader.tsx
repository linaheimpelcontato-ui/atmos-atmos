// Decisão #66 (J4, PDF "Perfil do usuário"): capa, foto, nome, "Viajante ATMOS desde", perfil de viajante e números.
import { useState } from "react";
import type { User } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { Pencil, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWishlist } from "@/contexts/WishlistContext";
import { useReadyItineraries } from "@/hooks/useReadyItineraries";
import { storageUrl } from "@/lib/storage";
import { travelerTags } from "@/lib/travelerProfile";
import { rpc, useMyCollections } from "./collections";
import { useProfileExtras } from "./photos";

export default function ProfileHeader({ user, fullName, tripsCount, visited, onEdit }: { user: User; fullName: string; tripsCount: number; visited: number; onEdit: () => void }) {
  const { items } = useWishlist();
  const { products } = useReadyItineraries();
  const { data: collections = [] } = useMyCollections();
  const { data: extras } = useProfileExtras(user.id);
  const qc = useQueryClient();
  const [sharing, setSharing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);
  const tags = travelerTags(items, products);
  const url = extras?.public_slug ? `${window.location.origin}/u/${extras.public_slug}` : "";
  const setPublic = async (on: boolean) => {
    setError(false);
    try { await rpc("profile_share", { p_on: on }); await qc.invalidateQueries({ queryKey: ["profile-extras", user.id] }); } catch { setError(true); }
  };
  const plural = (n: number, one: string, many: string) => ({ n, label: n === 1 ? one : many });
  const numbers = [plural(items.length, "favorito", "favoritos"), plural(collections.length, "coleção", "coleções"), plural(tripsCount, "viagem", "viagens"), plural(visited, "lugar visitado", "lugares visitados")];
  const name = fullName || user.email || "";
  return (
    <header>
      <div className="h-48 bg-[#1A261B] sm:h-64">
        <img src={extras?.coverUrl || storageUrl("preferencias/preferencias-bg.jpeg")} alt="" className="h-full w-full object-cover" />
      </div>
      <div className="container max-w-4xl pb-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="-mt-12 h-24 w-24 overflow-hidden rounded-full border-4 border-background bg-primary text-primary-foreground sm:h-28 sm:w-28">
            {extras?.avatarUrl ? <img src={extras.avatarUrl} alt="Sua foto" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-3xl font-bold">{name.charAt(0).toUpperCase()}</span>}
          </div>
          <div className="flex flex-wrap gap-2 pt-3">
            <Button size="sm" variant="outline" onClick={() => setSharing((v) => !v)}><Share2 className="mr-1 h-4 w-4" />Compartilhar perfil</Button>
            <Button size="sm" variant="outline" onClick={onEdit}><Pencil className="mr-1 h-4 w-4" />Editar perfil</Button>
          </div>
        </div>
        <h1 className="mt-3 text-2xl font-bold">{name}</h1>
        <p className="text-sm text-muted-foreground">Viajante ATMOS desde {new Date(user.created_at).getFullYear()}</p>
        {tags.length > 0 && <p className="mt-2 text-sm font-semibold" data-testid="traveler-tags">{tags.join(" · ")}</p>}
        <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-sm">{numbers.map((x) => <li key={x.label}><strong className="tabular-nums">{x.n}</strong> <span className="text-muted-foreground">{x.label}</span></li>)}</ul>
        {sharing && (
          <div className="mt-4 space-y-3 rounded-xl border border-border bg-muted/40 p-4 text-sm">
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-1" checked={!!extras?.public_enabled} onChange={(e) => setPublic(e.target.checked)} />
              <span>Quem tem o link pode ver o meu perfil<span className="block text-xs text-muted-foreground">Mostra só o seu nome, as coleções que você compartilhou e o Passaporte da Chapada. Nunca as suas viagens nem os seus dados. Desmarque para desligar o link.</span></span>
            </label>
            {extras?.public_enabled && <><p className="break-all rounded bg-white px-2 py-1 font-mono text-xs">{url}</p>
              <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard?.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? "Link copiado" : "Copiar link"}</Button></>}
            {error && <p role="alert" className="text-destructive">Não foi possível salvar. Tente de novo.</p>}
          </div>
        )}
      </div>
    </header>
  );
}
