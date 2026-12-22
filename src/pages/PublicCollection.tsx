// Decisão #66 (J5): coleção compartilhada (atmos.tur.br/c/...). Quem abre vê as fotos; salvar e adicionar pedem login.
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Heart, X } from "lucide-react";
import Layout from "@/components/layout/Layout";
import PageSEO from "@/components/seo/PageSEO";
import AuthModal from "@/components/auth/AuthModal";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useWishlist } from "@/contexts/WishlistContext";
import FavoriteTile, { TYPE_LABEL } from "@/components/profile/FavoriteTile";
import { rpc, type Collection } from "@/components/profile/collections";

export default function PublicCollection() {
  const { slug = "" } = useParams();
  const { user } = useAuth();
  const { items: favorites, addItem, removeItem, isInWishlist } = useWishlist();
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [login, setLogin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = ["public-collection", slug, user?.id];
  const { data, isLoading } = useQuery<(Collection & { owner: string; is_owner: boolean }) | null>({ queryKey: key, queryFn: () => rpc("public_collection", { p_slug: slug }) });
  const set = async (id: string, on: boolean) => {
    setError(null);
    try { await rpc("shared_collection_set_item", { p_slug: slug, p_item: id, p_on: on }); await qc.invalidateQueries({ queryKey: key }); }
    catch (e) { setError(e instanceof Error ? e.message : "Não foi possível salvar."); }
  };
  const inside = new Set(data?.items.map((i) => i.id));
  const mineOutside = favorites.filter((f) => !inside.has(f.id));
  return (
    <Layout>
      <PageSEO title={data ? `${data.name} — ATMOS` : "Coleção — ATMOS"} description="Lugares da Chapada dos Veadeiros salvos na ATMOS." path={`/c/${slug}`} />
      <div className="container max-w-4xl space-y-6 py-28">
        {isLoading ? <p className="text-muted-foreground">Carregando...</p> : !data ? (
          <div className="space-y-4 text-center"><h1 className="text-2xl font-bold">Esta coleção não está disponível</h1><p className="text-muted-foreground">O link foi desligado ou não existe.</p><Button asChild><Link to="/monte-seu-roteiro">Explorar a Chapada</Link></Button></div>
        ) : (
          <>
            <header className="space-y-1"><p className="text-sm text-muted-foreground">Coleção de {data.owner}</p><h1 className="text-4xl font-display">{data.name}</h1></header>
            {data.collaborative && !data.is_owner && (
              <div className="space-y-3 rounded-xl border border-border p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2"><p>{data.owner} deixou os amigos adicionarem lugares.</p>
                  <Button size="sm" onClick={() => (user ? setAdding((v) => !v) : setLogin(true))}>{user ? "Adicionar dos meus favoritos" : "Entrar para adicionar"}</Button></div>
                {adding && user && (mineOutside.length ? (
                  <ul className="divide-y divide-border">{mineOutside.map((f) => <li key={f.id} className="flex items-center justify-between gap-2 py-2"><span>{f.name} <span className="text-muted-foreground">· {TYPE_LABEL[f.type]}</span></span><Button size="sm" variant="outline" onClick={() => set(f.id, true)}>Adicionar</Button></li>)}</ul>
                ) : <p className="text-muted-foreground">Os seus favoritos já estão aqui. Salve mais lugares no site para adicionar.</p>)}
              </div>
            )}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            {data.items.length === 0 && <p className="text-muted-foreground">Ainda não há lugares nesta coleção.</p>}
            <ul className="columns-2 gap-3 md:columns-3">
              {data.items.map((item, i) => (
                <FavoriteTile key={item.id} item={item} index={i} note={item.added_by ? `Adicionado por ${item.added_by}` : null}
                  actions={<>
                    {data.collaborative && !data.is_owner && item.mine && <button type="button" aria-label={`Tirar ${item.name} da coleção`} className="rounded-full bg-black/50 p-2 text-white" onClick={() => set(item.id, false)}><X className="h-4 w-4" /></button>}
                    <button type="button" aria-label={isInWishlist(item.id) ? `Remover ${item.name} dos favoritos` : `Salvar ${item.name} nos favoritos`} className="rounded-full bg-black/50 p-2 text-white"
                      onClick={() => (isInWishlist(item.id) ? removeItem(item.id) : addItem({ id: item.id, type: item.type, name: item.name }))}><Heart className={`h-4 w-4 ${isInWishlist(item.id) ? "fill-current" : ""}`} /></button>
                  </>} />
              ))}
            </ul>
          </>
        )}
      </div>
      <AuthModal open={login} onClose={() => setLogin(false)} onSuccess={() => setLogin(false)} />
    </Layout>
  );
}
