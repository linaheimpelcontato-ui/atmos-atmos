// Decisão #56: favoritos do cliente (conta do site com o mesmo e-mail), no cadastro e no editor de propostas.
import { useQuery } from "@tanstack/react-query";
import { Heart } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export type ClientFavorite = { item_id: string; item_type: string; item_name: string; created_at: string };
const TYPE_LABEL: Record<string, string> = {
  waterfall: "Cachoeiras", experience: "Experiências", accommodation: "Hospedagens", service: "Serviços", itinerary: "Roteiros",
};
const norm = (s: string | null | undefined) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/** O favorito está na proposta se o id, a origem ou o nome bate com um item da proposta. */
export function favoriteInProposal(f: ClientFavorite, refs: { ids: Set<string>; names: Set<string> }): boolean {
  return refs.ids.has(f.item_id) || refs.names.has(norm(f.item_name));
}
export function proposalRefs(products: { id: string; source_id?: string | null; name?: string | null }[], itemNames: (string | null | undefined)[]) {
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const p of products) { ids.add(p.id); if (p.source_id) ids.add(p.source_id); if (p.name) names.add(norm(p.name)); }
  for (const n of itemNames) if (n) names.add(norm(n));
  return { ids, names };
}

export function useClientFavorites(prospectId: string | null | undefined) {
  return useQuery({
    queryKey: ["client-favorites", prospectId],
    enabled: !!prospectId,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("admin_client_favorites", { p_prospect: prospectId });
      if (error) throw error;
      return data as { linked: boolean; items: ClientFavorite[] };
    },
  });
}

export default function ClientFavorites({ prospectId, refs }: { prospectId: string; refs?: { ids: Set<string>; names: Set<string> } }) {
  const { data, isLoading, error } = useClientFavorites(prospectId);
  if (isLoading) return <p className="text-sm text-muted-foreground p-4">Carregando favoritos…</p>;
  if (error) return <p className="text-sm text-destructive p-4">Não foi possível ler os favoritos.</p>;
  if (!data?.linked) return <p className="text-sm text-muted-foreground p-4">Este cliente não tem conta no site com este e-mail.</p>;
  if (!data.items.length) return <p className="text-sm text-muted-foreground p-4">O cliente ainda não salvou favoritos no site.</p>;
  const groups = data.items.reduce<Record<string, ClientFavorite[]>>((acc, f) => { (acc[f.item_type] ||= []).push(f); return acc; }, {});
  return (
    <div className="space-y-4 p-4" data-testid="client-favorites">
      {Object.entries(groups).map(([type, list]) => (
        <div key={type}>
          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">{TYPE_LABEL[type] || type} ({list.length})</p>
          <ul className="space-y-1">
            {list.map(f => {
              const inProposal = refs ? favoriteInProposal(f, refs) : false;
              return (
                <li key={`${f.item_type}-${f.item_id}`} className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-1.5"><Heart className="h-3.5 w-3.5 fill-rose-400 text-rose-400" />{f.item_name}</span>
                  <span className="text-xs text-muted-foreground">
                    {refs && (inProposal ? <span className="text-green-700 font-semibold mr-2">na proposta</span> : <span className="mr-2">fora da proposta</span>)}
                    {new Date(f.created_at).toLocaleDateString("pt-BR")}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
