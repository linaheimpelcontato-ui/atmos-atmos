import { useMemo } from "react";
import { useProducts } from "@/hooks/useProducts";
import { useLanguage } from "@/contexts/LanguageContext";
import { buildReadyItineraries, favoriteProductIds, itineraryCountByProduct, productKeys, type CatalogProduct, type Lang } from "@/lib/itineraryRecommend";

/** Decisão #44: roteiros prontos ativos do catálogo público, prontos para recomendar. */
export function useReadyItineraries() {
  const query = useProducts();
  const { language } = useLanguage();
  const products = (query.data ?? []) as unknown as CatalogProduct[];
  const value = useMemo(() => {
    const itineraries = buildReadyItineraries(products, (language as Lang) || "pt");
    const counts = itineraryCountByProduct(itineraries);
    const keyToId = new Map<string, string>();
    products.forEach((p) => productKeys(p).forEach((k) => keyToId.set(k, p.id)));
    const canonical = (id: string) => keyToId.get(id) ?? id;
    return {
      itineraries,
      products,
      canonical,
      countFor: (id: string) => counts.get(canonical(id)) ?? 0,
      favoriteIds: (ids: string[]) => favoriteProductIds(ids, products),
    };
  }, [products, language]);
  return { ...value, query };
}
