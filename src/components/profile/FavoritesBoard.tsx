// Decisão #66 (J5, PDF "Perfil do usuário"): mosaico dos favoritos, coleções, link público e coleção coletiva.
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { FolderPlus, Heart, Share2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useWishlist } from "@/contexts/WishlistContext";
import { useReadyItineraries } from "@/hooks/useReadyItineraries";
import { useSiteShowPrices } from "@/hooks/useSiteShowPrices";
import { productKeys, recommendItineraries } from "@/lib/itineraryRecommend";
import { productRegion } from "@/lib/travelerProfile";
import { ItineraryRecommendationCard } from "@/components/favorites/ItineraryRecommendationCard";
import FavoriteTile from "./FavoriteTile";
import { rpc, useMyCollections, type Collection } from "./collections";

function SharePanel({ collection, run }: { collection: Collection; run: (f: () => Promise<unknown>) => Promise<boolean> }) {
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}/c/${collection.slug}`;
  const share = (isPublic: boolean, collab: boolean) => run(() => rpc("collection_share", { p_id: collection.id, p_public: isPublic, p_collaborative: collab }));
  return (
    <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-4 text-sm" data-testid="share-panel">
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={collection.is_public} onChange={(e) => share(e.target.checked, collection.collaborative)} />
        <span>Quem tem o link pode ver<span className="block text-xs text-muted-foreground">Mostra as fotos, os nomes dos lugares e o seu primeiro nome. Desmarque para desligar o link.</span></span>
      </label>
      {collection.is_public && (
        <>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={collection.collaborative} onChange={(e) => share(true, e.target.checked)} />
            <span>Amigos podem adicionar itens<span className="block text-xs text-muted-foreground">Eles precisam entrar na conta. Cada item mostra quem adicionou.</span></span>
          </label>
          <p className="break-all rounded bg-white px-2 py-1 font-mono text-xs">{url}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard?.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? "Link copiado" : "Copiar link"}</Button>
            <Button size="sm" variant="outline" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(`${collection.name}: ${url}`)}`, "_blank")}>WhatsApp</Button>
            <Button size="sm" variant="outline" asChild><a href={`mailto:?subject=${encodeURIComponent(collection.name)}&body=${encodeURIComponent(url)}`}>E-mail</a></Button>
          </div>
        </>
      )}
    </div>
  );
}

export default function FavoritesBoard() {
  const { items, removeItem } = useWishlist();
  const ready = useReadyItineraries();
  const showPrices = useSiteShowPrices();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: collections = [] } = useMyCollections();
  const [active, setActive] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [newName, setNewName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const current = collections.find((c) => c.id === active) ?? null;
  const regionOf = useMemo(() => {
    const m = new Map<string, string | null>();
    ready.products.forEach((p) => productKeys(p).forEach((k) => m.set(k, productRegion(p))));
    return (id: string) => m.get(id) ?? null;
  }, [ready.products]);

  const run = async (f: () => Promise<unknown>) => {
    setError(null);
    try { await f(); await qc.invalidateQueries({ queryKey: ["my-collections"] }); return true; }
    catch (e) { setError(e instanceof Error ? e.message : "Não foi possível salvar. Tente de novo."); return false; }
  };
  const create = async () => {
    if (!newName.trim()) return;
    if (await run(async () => { setActive(await rpc<string>("collection_save", { p_id: null, p_name: newName })); })) setNewName("");
  };
  const remove = async (id: string) => { removeItem(id); setTimeout(() => qc.invalidateQueries({ queryKey: ["my-collections"] }), 800); };

  const recs = recommendItineraries(ready.itineraries, ready.favoriteIds(items.map((i) => i.id)), {}).slice(0, 3);
  const saved = new Map(items.map((i) => [i.id, i]));
  const shown = current ? current.items.map((i) => ({ ...i, imageUrl: saved.get(i.id)?.imageUrl })) : items;
  const chip = (on: boolean) => `shrink-0 rounded-full border px-4 py-1.5 text-sm font-semibold ${on ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:text-foreground"}`;

  return (
    <section className="space-y-6" aria-label="Favoritos">
      <div className="flex gap-2 overflow-x-auto pb-1" data-testid="collection-tabs">
        <button type="button" aria-pressed={!current} className={chip(!current)} onClick={() => { setActive(null); setSharing(false); }}>Todos ({items.length})</button>
        {collections.map((c) => <button key={c.id} type="button" aria-pressed={active === c.id} className={chip(active === c.id)} onClick={() => { setActive(c.id!); setSharing(false); }}>{c.name} ({c.items.length})</button>)}
      </div>
      <form className="flex max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <Input value={newName} maxLength={60} onChange={(e) => setNewName(e.target.value)} placeholder="Nova coleção (ex.: Viagem de julho)" aria-label="Nome da nova coleção" />
        <Button type="submit" variant="outline" disabled={!newName.trim()}><FolderPlus className="mr-1 h-4 w-4" />Criar</Button>
      </form>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {current && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setSharing((v) => !v)}><Share2 className="mr-1 h-4 w-4" />Compartilhar</Button>
            <Button size="sm" variant="ghost" onClick={() => { const n = window.prompt("Novo nome da coleção", current.name); if (n?.trim()) void run(() => rpc("collection_save", { p_id: current.id, p_name: n })); }}>Renomear</Button>
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { if (window.confirm(`Apagar a coleção "${current.name}"? Os favoritos continuam salvos.`)) void run(() => rpc("collection_delete", { p_id: current.id })).then((ok) => ok && setActive(null)); }}>Apagar coleção</Button>
          </div>
          {sharing && <SharePanel collection={current} run={run} />}
        </div>
      )}
      {shown.length > 0 ? (
        <ul className="columns-2 gap-3 md:columns-3">
          {shown.map((item, i) => (
            <FavoriteTile key={item.id} item={item} index={i} region={regionOf(item.id)} note={"added_by" in item && item.added_by ? `Adicionado por ${item.added_by}` : null}
              actions={current
                ? <button type="button" aria-label={`Tirar ${item.name} da coleção`} className="rounded-full bg-black/50 p-2 text-white" onClick={() => run(() => rpc("collection_set_item", { p_id: current.id, p_item: item.id, p_on: false }))}><X className="h-4 w-4" /></button>
                : <button type="button" aria-label={`Remover ${item.name} dos favoritos`} className="rounded-full bg-black/50 p-2 text-white" onClick={() => remove(item.id)}><Heart className="h-4 w-4 fill-current" /></button>}>
              {!current && collections.length > 0 && (
                <Popover>
                  <PopoverTrigger asChild><button type="button" className="mt-2 text-xs font-semibold underline">Coleções</button></PopoverTrigger>
                  <PopoverContent className="w-60 space-y-2 text-sm">
                    {collections.map((c) => (
                      <label key={c.id} className="flex items-center gap-2">
                        <input type="checkbox" checked={c.items.some((x) => x.id === item.id)} onChange={(e) => run(() => rpc("collection_set_item", { p_id: c.id, p_item: item.id, p_on: e.target.checked }))} />{c.name}
                      </label>
                    ))}
                  </PopoverContent>
                </Popover>
              )}
            </FavoriteTile>
          ))}
        </ul>
      ) : current ? (
        <p className="text-sm text-muted-foreground">Coleção vazia. Em "Todos", toque em "Coleções" embaixo de um favorito para colocá-lo aqui.</p>
      ) : (
        <div className="space-y-3 rounded-2xl border border-dashed border-border p-8 text-center">
          <p className="text-muted-foreground">Você ainda não salvou nenhum lugar. Toque no coração do que gostar e ele aparece aqui.</p>
          <Button asChild><Link to="/monte-seu-roteiro">Explorar a Chapada</Link></Button>
        </div>
      )}
      {!current && recs.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-lg font-bold">{recs[0].matches.length ? "Roteiros que combinam com você" : "Roteiros em destaque"}</h3>
            <Link to="/wishlist" className="text-sm underline">Escolher os dias e pedir uma proposta</Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {recs.map((rec) => <ItineraryRecommendationCard key={rec.itinerary.productId} rec={rec} showPrices={showPrices} onRequest={() => navigate(`/roteiros/${rec.itinerary.slug}?reservar=1`)} />)}
          </div>
        </div>
      )}
    </section>
  );
}
