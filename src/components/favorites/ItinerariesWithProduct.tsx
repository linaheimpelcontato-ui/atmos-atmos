import { Link, useNavigate } from "react-router-dom";
import { useLanguage } from "@/contexts/LanguageContext";
import { useWishlist } from "@/contexts/WishlistContext";
import { useReadyItineraries } from "@/hooks/useReadyItineraries";
import { useSiteShowPrices } from "@/hooks/useSiteShowPrices";
import { itinerariesWithProduct } from "@/lib/itineraryRecommend";
import { ItineraryRecommendationCard } from "./ItineraryRecommendationCard";
import { ATMOS_WHATSAPP, favT } from "./favoritesTexts";

/**
 * Decisão #44: bloco "Roteiros com {atrativo}" na página de cada produto, logo abaixo da ficha.
 * 2 a 4 roteiros prontos que incluem o produto, ordenados pelos favoritos; sem roteiro, o caminho sob medida.
 */
export function ItinerariesWithProduct({ productId, name, onNavigate }: { productId: string; name: string; onNavigate?: () => void }) {
  const { language } = useLanguage();
  const t = favT(language);
  const navigate = useNavigate();
  const { items } = useWishlist();
  const { itineraries, canonical, favoriteIds, query } = useReadyItineraries();
  const showPrices = useSiteShowPrices();
  if (query.isLoading) return null;
  const id = canonical(productId);
  const recs = itinerariesWithProduct(itineraries, [id], favoriteIds(items.map((i) => i.id)));
  const go = (to: string) => { onNavigate?.(); navigate(to); };

  return (
    <section className="max-w-[1600px] mx-auto px-6 mb-24" data-testid="itineraries-with-product">
      <h2 className="font-display text-3xl md:text-4xl text-[#1A261B] mb-3">{t.blockTitle(name)}</h2>
      {recs.length === 0 ? (
        <div className="max-w-2xl space-y-5">
          <p className="text-[#1A261B]/60 font-light leading-relaxed">{t.noItinerary}</p>
          <a href={`https://wa.me/${ATMOS_WHATSAPP}?text=${encodeURIComponent(`Olá! Tenho interesse em ${name}.`)}`} target="_blank" rel="noreferrer"
            className="inline-block rounded-full bg-[#1A261B] px-6 py-3 text-[10px] font-bold uppercase tracking-widest text-white">{t.talk}</a>
        </div>
      ) : (
        <>
          <p className="text-[#1A261B]/60 font-light leading-relaxed max-w-2xl mb-8">{t.blockSupport(name)}</p>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {recs.slice(0, 4).map((rec) => (
              <div key={rec.itinerary.productId} onClickCapture={(e) => { if ((e.target as HTMLElement).closest("a")) onNavigate?.(); }}>
                <ItineraryRecommendationCard rec={rec} showPrices={showPrices} excludeId={id}
                  onRequest={() => go(`/roteiros/${rec.itinerary.slug}?reservar=1`)} />
              </div>
            ))}
          </div>
          {recs.length > 4 && (
            <Link to={`/roteiros?com=${encodeURIComponent(id)}`} onClick={() => onNavigate?.()} className="mt-6 inline-block text-xs font-bold uppercase tracking-widest text-[#1A261B] underline underline-offset-4">
              {t.seeAllWith(name)}
            </Link>
          )}
        </>
      )}
    </section>
  );
}
