import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { WishlistItemType } from "@/contexts/WishlistContext";

export type CollectionItem = { id: string; type: WishlistItemType; name: string; added_by: string | null; mine: boolean };
export type Collection = { id?: string; name: string; slug: string | null; is_public: boolean; collaborative: boolean; items: CollectionItem[] };

/** Chama uma função do servidor e devolve o dado, ou lança o erro com a mensagem dele. */
export async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await (supabase as any).rpc(name, args);
  if (error) throw new Error(error.message || "Não foi possível concluir. Tente de novo.");
  return data as T;
}

export function useMyCollections(enabled = true) {
  return useQuery<Collection[]>({ queryKey: ["my-collections"], enabled, queryFn: async () => (await rpc<Collection[] | null>("my_collections")) ?? [] });
}
