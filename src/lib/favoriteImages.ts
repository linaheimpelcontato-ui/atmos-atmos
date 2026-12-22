import type { WishlistItemType } from "@/contexts/WishlistContext";
import { storageUrl } from "@/lib/storage";

const wishlistBuckets: Partial<Record<WishlistItemType, string>> = {
  waterfall: "cachoeiras",
  experience: "experiencias",
  accommodation: "hospedagens",
  service: "servicos",
  itinerary: "cachoeiras",
};

/** Endereços possíveis da foto de um favorito, na ordem de tentativa. */
export function getWishlistImageSources(item: { id: string; type: WishlistItemType; imageUrl?: string }) {
  const bucket = wishlistBuckets[item.type] || "cachoeiras";
  const storageId = item.type === "waterfall"
    ? item.id.replace("macacão", "macacao").replace("canions-cariocas", "cariocas")
    : item.id;
  const canonicalBase = `produtos/${bucket}/${storageId}/${storageId}-1`;
  const localFallbacks: Record<WishlistItemType, string> = {
    waterfall: storageUrl("home/waterfall-placeholder-1.jpg"),
    experience: storageUrl("home/exp-astro.jpg"),
    accommodation: storageUrl("home/acc-placeholder-1.jpg"),
    service: storageUrl("home/svc-especial.jpg"),
    itinerary: storageUrl("home/waterfall-placeholder-1.jpg"),
  };

  return [
    item.imageUrl,
    storageUrl(`${canonicalBase}.jpg`),
    storageUrl(`${canonicalBase}.jpeg`),
    storageUrl(`${canonicalBase}.png`),
    storageUrl(`${canonicalBase}.webp`),
    localFallbacks[item.type] || localFallbacks.waterfall,
  ].filter((source): source is string => Boolean(source));
}
