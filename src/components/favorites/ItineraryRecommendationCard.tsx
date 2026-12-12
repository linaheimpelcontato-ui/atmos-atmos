import { Link } from "react-router-dom";
import { Clock, Heart } from "lucide-react";
import { storageUrl } from "@/lib/storage";
import { useLanguage } from "@/contexts/LanguageContext";
import { formatBRL } from "@/lib/currency";
import type { Recommendation } from "@/lib/itineraryRecommend";
import { favT } from "./favoritesTexts";

const coverSrc = (cover: string | null) => (cover ? (cover.startsWith("http") ? cover : storageUrl(cover)) : undefined);

/** Decisão #44: card de roteiro pronto recomendado (página do atrativo, Favoritos, Roteiros). */
export function ItineraryRecommendationCard({ rec, showPrices, excludeId, favoriteThumbs, onRequest }: {
  rec: Recommendation;
  showPrices: boolean;
  /** Atrativo da página atual: sai da linha "+ outros atrativos". */
  excludeId?: string;
  favoriteThumbs?: { id: string; name: string; imageUrl?: string }[];
  onRequest?: () => void;
}) {
  const { language } = useLanguage();
  const t = favT(language);
  const it = rec.itinerary;
  const others = it.attractions.filter((a) => a.id !== excludeId).slice(0, 3).map((a) => a.name);
  const priceVisible = it.showPrice ?? showPrices;
  return (
    <article className="flex flex-col overflow-hidden rounded-[2px] border border-[#1A261B]/10 bg-white" data-testid="itinerary-rec-card">
      <Link to={`/roteiros/${it.slug}`} className="block aspect-[4/3] bg-[#1A261B]/5 overflow-hidden">
        {coverSrc(it.coverImage) && <img loading="lazy" src={coverSrc(it.coverImage)} alt={it.name} className="h-full w-full object-cover" />}
      </Link>
      <div className="flex flex-1 flex-col gap-2 p-5">
        {rec.matches.length > 0 && (
          <div className="flex items-center gap-2 text-[11px] font-bold text-[#C5A267]">
            <Heart className="h-3.5 w-3.5 fill-[#C5A267]" /> {t.matches(rec.matches.length)}
          </div>
        )}
        {favoriteThumbs && favoriteThumbs.length > 0 && (
          <div className="flex -space-x-2">
            {favoriteThumbs.slice(0, 5).map((f) => (
              f.imageUrl
                ? <img key={f.id} src={f.imageUrl} alt={f.name} title={f.name} className="h-8 w-8 rounded-full border-2 border-white object-cover" />
                : <span key={f.id} title={f.name} className="h-8 w-8 rounded-full border-2 border-white bg-[#1A261B]/10" />
            ))}
          </div>
        )}
        <h3 className="font-display text-2xl leading-tight text-[#1A261B]">{it.name}</h3>
        <div className="flex flex-wrap items-center gap-3 text-[10px] font-bold uppercase tracking-widest text-[#1A261B]/50">
          <span className="flex items-center gap-1"><Clock className="h-3 w-3" />{it.duration} {t.days}</span>
          {it.level && <span>{t.level[it.level]}</span>}
        </div>
        {others.length > 0 && <p className="text-sm text-[#1A261B]/60">+ {others.join(" · ")}</p>}
        <p className="text-sm text-[#1A261B]">
          {priceVisible && it.fromPrice
            ? <>{t.from} <strong>{formatBRL(it.fromPrice)}</strong> {t.perPerson}</>
            : <span className="text-[#1A261B]/50">{t.onRequest}</span>}
        </p>
        <div className="mt-auto flex flex-wrap gap-2 pt-2">
          <Link to={`/roteiros/${it.slug}`} className="rounded-full border border-[#1A261B]/15 px-4 py-2 text-[10px] font-bold uppercase tracking-widest text-[#1A261B]">{t.seeItinerary}</Link>
          {onRequest && (
            <button type="button" onClick={onRequest} className="rounded-full bg-[#1A261B] px-4 py-2 text-[10px] font-bold uppercase tracking-widest text-white">{t.requestReservation}</button>
          )}
        </div>
      </div>
    </article>
  );
}
