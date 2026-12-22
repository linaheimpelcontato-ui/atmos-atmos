import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { countsVisits, itinerarySlug, markVisit, visitPage } from '@/lib/siteVisits';

declare global {
  interface Window {
    dataLayer: any[];
    gtag?: (...args: unknown[]) => void;
  }
}

export function RouteTracker() {
  const location = useLocation();
  const { user, loading } = useAuth();

  // Visita sem login: só contagem, sem dado pessoal (decisão #66).
  useEffect(() => {
    if (loading || user || !countsVisits(window.location.hostname)) return;
    const page = visitPage(location.pathname);
    if (!page) return;
    try {
      const { firstToday, firstPage } = markVisit(page, new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }), localStorage);
      void (supabase as any).rpc('site_visit', { p_page: page, p_first_today: firstToday, p_first_page: firstPage }).then(() => undefined, () => undefined);
    } catch { /* sem localStorage: não conta */ }
  }, [location.pathname, user, loading]);

  // Roteiros mais vistos (decisão #67): só contagem; o servidor não conta a equipe.
  useEffect(() => {
    if (loading || !countsVisits(window.location.hostname)) return;
    try {
      const slug = itinerarySlug(location.pathname);
      if (!slug) return;
      const { firstPage } = markVisit(slug, new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }), localStorage, 'atmos_itinerary_visit');
      void (supabase as any).rpc('itinerary_view', { p_slug: slug, p_first: firstPage }).then(() => undefined, () => undefined);
    } catch { /* sem localStorage: não conta */ }
  }, [location.pathname, user?.id, loading]);

  useEffect(() => {
    // Only track if consent is granted (we'll read from localStorage)
    const cookieConsent = localStorage.getItem('cookie_consent');
    if (cookieConsent !== 'accepted') return;

    // Google Tag Manager pageview event
    if (window.dataLayer) {
      window.dataLayer.push({
        event: 'page_view',
        page_path: location.pathname + location.search,
      });
    }

    // Fallback for direct gtag (GA4) if GTM is not used
    if (window.gtag) {
      window.gtag('event', 'page_view', {
        page_path: location.pathname + location.search,
      });
    }
  }, [location]);

  return null;
}
