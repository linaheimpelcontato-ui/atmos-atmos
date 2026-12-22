import { getWishlistImageSources } from "@/lib/favoriteImages";
import { OptimizedImage } from "@/components/ui/OptimizedImage";
import { useReadyItineraries } from "@/hooks/useReadyItineraries";
import { useStorageImages } from "@/hooks/useStorageImages";
import { productKeys } from "@/lib/itineraryRecommend";
import { storageUrl } from "@/lib/storage";
import type { WishlistItemType } from "@/contexts/WishlistContext";

const FOLDER: Record<WishlistItemType, string> = { waterfall: "produtos/cachoeiras", experience: "produtos/experiencias", accommodation: "produtos/hospedagens", service: "produtos/serviços", itinerary: "produtos/roteiros" };

/** Foto de um item do catálogo: a que foi salva com o favorito ou, sem ela, a primeira da pasta do produto. */
export default function FavoritePhoto({ item, alt, className }: { item: { id: string; type: WishlistItemType; imageUrl?: string }; alt: string; className: string }) {
  const { products, itineraries } = useReadyItineraries();
  const product = item.imageUrl ? undefined : products.find((p) => productKeys(p).includes(item.id));
  const cover = item.type === "itinerary" ? itineraries.find((i) => i.productId === product?.id)?.coverImage : null;
  const prefix = String((product?.variables as { storage_id?: string } | undefined)?.storage_id || product?.source_id || product?.id || "");
  const { data: photos, isLoading } = useStorageImages(FOLDER[item.type], prefix, !!product && !cover);
  const found = item.imageUrl ?? (cover ? storageUrl(cover) : photos?.find((u) => !/\.(mp4|mov)$/i.test(u)));
  if (isLoading && !found) return <div className={`${className} animate-pulse bg-[#1A261B]`} />;
  const [src, ...fallback] = getWishlistImageSources({ ...item, id: prefix || item.id, imageUrl: found });
  return <OptimizedImage src={src} fallbackSrcs={fallback} alt={alt} loading="lazy" containerClassName={className} className="h-full w-full object-cover" />;
}
