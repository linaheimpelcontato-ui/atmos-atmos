import { useReadyItineraries } from "@/hooks/useReadyItineraries";
import { useLanguage } from "@/contexts/LanguageContext";

/** Decisão #44: etiqueta "Em N roteiros" nos cards de atrativos. */
export function InItinerariesTag({ productId, className = "" }: { productId: string; className?: string }) {
  const { countFor } = useReadyItineraries();
  const { language } = useLanguage();
  const n = countFor(productId);
  if (n === 0) return null;
  const label = language === "en" ? `In ${n} itinerar${n === 1 ? "y" : "ies"}` : language === "es" ? `En ${n} itinerario${n === 1 ? "" : "s"}` : `Em ${n} roteiro${n === 1 ? "" : "s"}`;
  return <span className={className} data-testid="in-itineraries">{label}</span>;
}
