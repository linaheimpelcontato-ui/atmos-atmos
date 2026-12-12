import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** Decisão #34: chave geral "Mostrar os preços dos roteiros no site". */
export function useSiteShowPrices(): boolean {
  const { data = true } = useQuery({
    queryKey: ["site-settings", "show_itinerary_prices"],
    queryFn: async () => {
      const { data } = await (supabase as any).from("site_settings").select("show_itinerary_prices").maybeSingle();
      return data?.show_itinerary_prices ?? true;
    },
    staleTime: 5 * 60 * 1000,
  });
  return data;
}
