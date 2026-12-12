import { useState, useRef, useEffect } from "react";
import PageSEO from "@/components/seo/PageSEO";
import { trackQuestionnaireStart } from "@/lib/analytics";
import Layout from "@/components/layout/Layout";
import { useLanguage, type Language } from "@/contexts/LanguageContext";
import { useWishlist, type WishlistItemType } from "@/contexts/WishlistContext";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useReadyItineraries } from "@/hooks/useReadyItineraries";
import { useSiteShowPrices } from "@/hooks/useSiteShowPrices";
import { recommendItineraries, readTripDays, saveTripDays } from "@/lib/itineraryRecommend";
import { ItineraryRecommendationCard } from "@/components/favorites/ItineraryRecommendationCard";
import { favT } from "@/components/favorites/favoritesTexts";
import { Button } from "@/components/ui/button";
import { motion, AnimatePresence } from "framer-motion";
import {
  Heart,
  Trash2,
  Droplets,
  Sparkles,
  Home,
  Wrench,
  Map,
  ArrowRight,
  MessageCircle,
  X,
  ClipboardList,
  ChevronRight,
  ChevronLeft,
  Check
} from "lucide-react";
import { storageUrl } from "@/lib/storage";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import WishlistReservationForm from "@/components/wishlist/WishlistReservationForm";
import { OptimizedImage } from "@/components/ui/OptimizedImage";

/* ── i18n helpers ─────────────────────────────────────────── */

const txt = (lang: Language, pt: string, en: string, es: string) =>
  lang === "en" ? en : lang === "es" ? es : pt;

const typeLabel: Record<WishlistItemType, Record<Language, string>> = {
  itinerary: { pt: "Roteiros", en: "Itineraries", es: "Itinerarios" },
  waterfall: { pt: "Cachoeiras", en: "Waterfalls", es: "Cascadas" },
  experience: { pt: "Experiências", en: "Experiences", es: "Experiencias" },
  accommodation: { pt: "Hospedagens", en: "Stays", es: "Hospedajes" },
  service: { pt: "Serviços", en: "Services", es: "Servicios" },
};

const typeIcon: Record<WishlistItemType, React.ElementType> = {
  itinerary: Map,
  waterfall: Droplets,
  experience: Sparkles,
  accommodation: Home,
  service: Wrench,
};

const groupOrder: WishlistItemType[] = [
  "itinerary",
  "waterfall",
  "experience",
  "accommodation",
  "service",
];

const wishlistBuckets: Partial<Record<WishlistItemType, string>> = {
  waterfall: "cachoeiras",
  experience: "experiencias",
  accommodation: "hospedagens",
  service: "servicos",
  itinerary: "cachoeiras",
};

function getWishlistImageSources(item: { id: string; type: WishlistItemType; imageUrl?: string }) {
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

const DAY_OPTIONS = [2, 3, 4, 5, 7] as const;

const Wishlist = () => {
  const { language } = useLanguage();
  const { items, removeItem, clearWishlist, count } = useWishlist();
  useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [isFormOpen, setIsFormOpen] = useState(false);
  // Decisão #44: "Quantos dias você tem na Chapada?" fica guardado no navegador.
  const [tripDays, setTripDays] = useState<number | null>(() => readTripDays());
  const ready = useReadyItineraries();
  const showPrices = useSiteShowPrices();
  const ft = favT(language);

  useEffect(() => {
    if (window.location.hash === "#combinam") {
      setTimeout(() => document.getElementById("combinam")?.scrollIntoView({ behavior: "smooth" }), 300);
    } else {
      window.scrollTo(0, 0);
    }
  }, []);
  // Vindo de "Quero algo sob medida" em outra página (ex.: Roteiros sem resultado).
  useEffect(() => {
    if (searchParams.get("sob-medida") === "1") {
      setIsFormOpen(true);
      const next = new URLSearchParams(searchParams); next.delete("sob-medida");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const chooseDays = (d: number | null) => { setTripDays(d); saveTripDays(d); };

  const favIds = ready.favoriteIds(items.map((i) => i.id));
  const recs = recommendItineraries(ready.itineraries, favIds, { days: tripDays });
  const hasMatches = recs.some((r) => r.matches.length > 0);
  const featuredFallback = recommendItineraries(ready.itineraries, [], {}).slice(0, 3);
  const thumbsFor = (matches: string[]) => items
    .filter((i) => matches.includes(ready.canonical(i.id)))
    .map((i) => ({ id: i.id, name: i.name, imageUrl: i.imageUrl }));

  const handleStartQuote = () => {
    setIsFormOpen(true);
    trackQuestionnaireStart("quote");
  };

  const pageTitle = txt(language, "Seus favoritos", "Your favorites", "Tus favoritos");
  const pageSubtitle = txt(
    language,
    "Sua Chapada. Aqui ficam os lugares e experiências que mais combinam com você, para esta viagem ou para a próxima. Com base nos seus favoritos, separamos os roteiros Atmos ideais para o seu perfil.",
    "Your Chapada. Here are the places and experiences that suit you best, for this trip or the next. Based on your favorites, we picked the Atmos itineraries that fit your profile.",
    "Tu Chapada. Aquí están los lugares y experiencias que más combinan contigo, para este viaje o el próximo. Según tus favoritos, separamos los itinerarios Atmos ideales para tu perfil."
  );

  const formDialog = (
    <Dialog open={isFormOpen} onOpenChange={setIsFormOpen}>
      <DialogContent className="w-[calc(100%-1rem)] max-w-4xl h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)] overflow-hidden bg-[#fcfaf7] border border-[#e4dbcc] p-0 text-[#2e2019] rounded-2xl focus:outline-none focus-visible:outline-none">
        <div className="h-full min-h-0 overflow-y-auto overscroll-contain p-5 pt-12 sm:p-8 sm:pt-14 md:p-12 md:pt-16">
          <WishlistReservationForm items={items} language={language} onClose={() => setIsFormOpen(false)}
            initialDays={tripDays} introText={ft.bespokeIntro} introButton={ft.start} />
        </div>
      </DialogContent>
    </Dialog>
  );

  const daysPicker = (
    <div className="space-y-4 text-center" data-testid="trip-days">
      <h2 className="text-2xl md:text-3xl font-display text-[#1A261B]">{ft.daysQuestion}</h2>
      <div className="flex flex-wrap justify-center gap-2">
        {DAY_OPTIONS.map((d) => (
          <button key={d} type="button" aria-pressed={tripDays === d} onClick={() => chooseDays(d)}
            className={`px-5 py-2.5 rounded-full text-xs font-bold border transition-colors ${tripDays === d ? "bg-[#1A261B] text-white border-[#1A261B]" : "border-[#1A261B]/15 text-[#1A261B]/70 hover:text-[#1A261B]"}`}>
            {d} {ft.days}
          </button>
        ))}
        <button type="button" aria-pressed={tripDays === null} onClick={() => chooseDays(null)}
          className={`px-5 py-2.5 rounded-full text-xs font-bold border transition-colors ${tripDays === null ? "bg-[#1A261B] text-white border-[#1A261B]" : "border-[#1A261B]/15 text-[#1A261B]/70 hover:text-[#1A261B]"}`}>
          {ft.notSure}
        </button>
      </div>
    </div>
  );

  const bespokeBlock = (
    <div className="mt-20 border-t border-[#1A261B]/10 pt-12 max-w-3xl mx-auto text-center space-y-5" data-testid="bespoke-block">
      <h2 className="text-xl md:text-2xl font-display text-[#1A261B]">{ft.bespokeTitle}</h2>
      <p className="text-[#2C3E2D]/60 font-light leading-relaxed">{ft.bespokeText}</p>
      <Button variant="outline" className="rounded-full px-8 py-5 border-[#1A261B] text-[#1A261B] font-bold uppercase tracking-widest text-[10px]" onClick={handleStartQuote}>
        {ft.bespokeButton}
      </Button>
    </div>
  );

  if (count === 0) {
    return (
      <Layout hideWishlist={true}>
        <PageSEO title="Meus favoritos — ATMOS" description="Seus favoritos na Chapada dos Veadeiros e os roteiros Atmos que combinam com você." path="/wishlist" />
        <section className="bg-[#1A261B] text-white py-32">
          <div className="container px-4 text-center">
            <h1 className="text-4xl md:text-6xl font-display mb-6">{pageTitle}</h1>
            <p className="text-xl opacity-60 max-w-2xl mx-auto font-light italic">{pageSubtitle}</p>
          </div>
        </section>

        <section className="py-24 flex flex-col items-center justify-center">
          <Heart className="h-16 w-16 text-[#2C3E2D]/10 mb-8" />
          <p className="text-[#2C3E2D]/60 mb-10 max-w-md text-center">
            {txt(language,
              "Explore nossa curadoria e salve o que mais te inspira. Com seus favoritos, mostramos os roteiros que combinam com você.",
              "Explore our curation and save what inspires you most. With your favorites, we show the itineraries that suit you.",
              "Explora nuestra curaduría y guarda lo que más te inspira. Con tus favoritos, te mostramos los itinerarios que combinan contigo.")}
          </p>
          <Button asChild className="rounded-full px-10 py-6 bg-[#1A261B] hover:bg-black text-white font-bold uppercase tracking-widest text-xs">
            <Link to="/monte-seu-roteiro">{txt(language, "Começar a explorar", "Start exploring", "Empezar a explorar")}</Link>
          </Button>
        </section>

        {featuredFallback.length > 0 && (
          <section className="pb-16 container px-4 max-w-7xl mx-auto" id="combinam">
            <h2 className="text-2xl md:text-3xl font-display text-[#1A261B] mb-8 text-center">{ft.featuredTitle}</h2>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {featuredFallback.map((rec) => (
                <ItineraryRecommendationCard key={rec.itinerary.productId} rec={rec} showPrices={showPrices}
                  onRequest={() => navigate(`/roteiros/${rec.itinerary.slug}?reservar=1`)} />
              ))}
            </div>
          </section>
        )}
        <section className="pb-24 container px-4">{bespokeBlock}</section>
        {formDialog}
      </Layout>
    );
  }

  const grouped = groupOrder
    .map((type) => ({
      type,
      items: items.filter((i) => i.type === type),
    }))
    .filter((g) => g.items.length > 0);

  return (
    <Layout hideWishlist={true}>
      <PageSEO title="Meus favoritos — ATMOS" description="Seus favoritos na Chapada dos Veadeiros e os roteiros Atmos que combinam com você." path="/wishlist" />

      <section className="relative min-h-[40vh] flex items-center bg-[#1A261B] overflow-hidden">
        <div className="absolute inset-0 z-0">
          <img loading="lazy" src={storageUrl("preferencias/preferencias-bg.jpeg")} className="w-full h-full object-cover" alt="" />
          <div className="absolute inset-0 bg-black/40" />
        </div>
        <div className="container relative z-10 px-6 max-w-7xl mx-auto py-20">
          <div className="max-w-4xl">
            <motion.h1 initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="text-5xl md:text-8xl font-display text-white mb-8 leading-tight">
              {pageTitle}
            </motion.h1>
            <motion.p initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="text-white/70 font-light text-xl max-w-2xl leading-relaxed">
              {pageSubtitle}
            </motion.p>
          </div>
        </div>
      </section>

      <section className="py-12 md:py-16 bg-[#FAF9F6]">
        <div className="container px-4 max-w-7xl mx-auto space-y-12">
          {daysPicker}

          <div id="combinam" className="scroll-mt-28 space-y-8">
            <h2 className="text-3xl md:text-4xl font-display text-[#1A261B] text-center">{hasMatches ? ft.matchTitle : ft.featuredTitle}</h2>
            {!hasMatches && tripDays && <p className="text-center text-[#2C3E2D]/60 max-w-xl mx-auto">{ft.noMatchForDays}</p>}
            {recs.length > 0 ? (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3" data-testid="matching-itineraries">
                {recs.slice(0, 6).map((rec) => (
                  <ItineraryRecommendationCard key={rec.itinerary.productId} rec={rec} showPrices={showPrices}
                    favoriteThumbs={thumbsFor(rec.matches)}
                    onRequest={() => navigate(`/roteiros/${rec.itinerary.slug}?reservar=1`)} />
                ))}
              </div>
            ) : (
              <p className="text-center text-[#2C3E2D]/60">{ft.noMatchForDays}</p>
            )}
          </div>
        </div>
      </section>

      <section className="py-8 md:py-16 bg-white">
        <div className="container px-4 max-w-7xl mx-auto">
          <div className="space-y-10">
            <div className="flex items-center justify-between border-b border-[#1A261B]/10 pb-4">
              <div>
                <h2 className="text-2xl font-display text-[#1A261B]">{txt(language, "Meus favoritos", "My favorites", "Mis favoritos")}</h2>
                <p className="text-sm text-[#2C3E2D]/50 mt-1 uppercase tracking-widest font-bold">{count}</p>
              </div>
              <button onClick={clearWishlist} className="text-[10px] uppercase tracking-widest font-bold text-red-800 hover:text-red-600 transition-colors flex items-center gap-2">
                <Trash2 className="h-3 w-3" />
                {txt(language, "Remover todos", "Remove all", "Eliminar todos")}
              </button>
            </div>

            {grouped.map(({ type, items: groupItems }) => {
              const Icon = typeIcon[type];
              return (
                <div key={type} className="space-y-8">
                  <div className="flex items-center gap-6">
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-full bg-[#1A261B]/5 flex items-center justify-center text-[#1A261B]"><Icon className="h-5 w-5" /></div>
                      <h3 className="text-xl font-display text-[#1A261B] uppercase tracking-widest pt-1">{typeLabel[type][language]}</h3>
                    </div>
                    <div className="h-[1px] flex-1 bg-[#1A261B]/10" />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {groupItems.map((item) => {
                      const n = type === "itinerary" ? 0 : ready.countFor(item.id);
                      const sources = getWishlistImageSources(item);
                      const [primarySource, ...fallbackSources] = sources;
                      return (
                        <motion.div layout key={item.id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
                          className="group relative aspect-[3/4] rounded-[2px] bg-[#1A261B] shadow-lg overflow-hidden">
                          <div className="absolute inset-0 w-full h-full">
                            {primarySource ? (
                              <OptimizedImage src={primarySource} fallbackSrcs={fallbackSources} alt={item.name} loading="lazy"
                                containerClassName="w-full h-full" className="w-full h-full object-cover transition-transform duration-1000 group-hover:scale-110" />
                            ) : <div className="w-full h-full bg-[#1A261B]" />}
                            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent" />
                          </div>
                          <div className="absolute top-4 right-4 z-20">
                            <button onClick={() => removeItem(item.id)} aria-label={txt(language, "Remover", "Remove", "Eliminar")}
                              className="h-9 w-9 bg-black/30 backdrop-blur-md border border-white/10 text-white rounded-full flex items-center justify-center hover:bg-rose-500 transition-all">
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                          <div className="absolute bottom-0 left-0 right-0 p-6 z-10">
                            {n > 0 && (
                              <Link to={`/roteiros?com=${encodeURIComponent(ready.canonical(item.id))}`} className="mb-3 inline-block text-[9px] uppercase tracking-[0.2em] font-bold text-white bg-[#C5A267]/80 px-3 py-1.5 rounded-full" data-testid="in-itineraries">
                                {txt(language, `Em ${n} roteiro${n === 1 ? "" : "s"}`, `In ${n} itinerar${n === 1 ? "y" : "ies"}`, `En ${n} itinerario${n === 1 ? "" : "s"}`)}
                              </Link>
                            )}
                            <h4 className="text-2xl font-display text-white mb-2 leading-tight">{item.name}</h4>
                            <p className="text-[10px] text-white/60 font-light uppercase tracking-[0.2em] line-clamp-1">{item.details}</p>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            <div className="text-center pt-4">
              <Link to="/monte-seu-roteiro" className="text-[11px] uppercase tracking-[0.3em] font-bold text-[#1A261B]/40 hover:text-[#1A261B] transition-colors border-b border-transparent hover:border-[#1A261B] pb-1">
                {txt(language, "Explorar mais", "Explore more", "Explorar más")}
              </Link>
            </div>

            {bespokeBlock}
          </div>
        </div>
      </section>
      {formDialog}
    </Layout>
  );
};

export default Wishlist;
