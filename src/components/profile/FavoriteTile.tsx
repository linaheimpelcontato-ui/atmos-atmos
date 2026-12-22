import type { ReactNode } from "react";
import { getWishlistImageSources } from "@/lib/favoriteImages";
import { OptimizedImage } from "@/components/ui/OptimizedImage";
import type { WishlistItemType } from "@/contexts/WishlistContext";

export const TYPE_LABEL: Record<WishlistItemType, string> = { waterfall: "Cachoeira", experience: "Experiência", accommodation: "Hospedagem", service: "Serviço", itinerary: "Roteiro" };

/** Foto do mosaico de favoritos: categoria, nome, região e os botões do canto. */
export default function FavoriteTile({ item, index, region, note, actions, children }: {
  item: { id: string; type: WishlistItemType; name: string; imageUrl?: string };
  index: number; region?: string | null; note?: string | null; actions?: ReactNode; children?: ReactNode;
}) {
  const [src, ...fallback] = getWishlistImageSources(item);
  return (
    <li className="mb-3 break-inside-avoid overflow-hidden rounded-xl border border-border bg-white" data-favorite={item.id}>
      <div className={`relative bg-[#1A261B] ${index % 3 === 1 ? "aspect-square" : "aspect-[3/4]"}`}>
        <OptimizedImage src={src} fallbackSrcs={fallback} alt={item.name} loading="lazy" containerClassName="h-full w-full" className="h-full w-full object-cover" />
        {actions && <div className="absolute right-2 top-2 flex gap-1">{actions}</div>}
      </div>
      <div className="p-3">
        <p className="text-[11px] text-muted-foreground">{TYPE_LABEL[item.type]}{region ? ` · ${region}` : ""}</p>
        <p className="text-sm font-semibold leading-tight">{item.name}</p>
        {note && <p className="mt-1 text-[11px] text-muted-foreground">{note}</p>}
        {children}
      </div>
    </li>
  );
}
