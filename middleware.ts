// Decisão #62: entrega o index.html com título, descrição e URL canônica da página pública
// (buscadores e prévias de link não rodam JavaScript). Qualquer falha devolve a página normal.
import { applyMeta, applyNoIndex, isPrivatePath, itineraryKey, itineraryMeta, staticMeta, type SeoMeta } from "./src/lib/seoMeta";

export const config = { matcher: ["/((?!api/|assets/|_vercel/|.*\\.[a-zA-Z0-9]+$).*)"] };

// Chave pública (anon), a mesma que vai no site; só lê o catálogo público.
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || "https://ekbsqckzelabjabuodmo.supabase.co";
const SUPABASE_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVrYnNxY2t6ZWxhYmphYnVvZG1vIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU3OTE3MDcsImV4cCI6MjA5MTM2NzcwN30.WAOy0sx2qlXkBVSL7CvxGJ8x8WBZ8n4gHGSsxwt8rgE";

const pass = () => new Response(null, { headers: { "x-middleware-next": "1" } });

export default async function middleware(request: Request): Promise<Response> {
  try {
    if (request.method !== "GET") return pass();
    const url = new URL(request.url);
    const priv = isPrivatePath(url.pathname);
    let meta: SeoMeta | null = priv ? null : staticMeta(url.pathname);
    const key = priv ? null : itineraryKey(url.pathname);
    if (!meta && key) {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_public_products`, {
        method: "POST",
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ p_type: "itinerary" }),
        signal: AbortSignal.timeout(2500),
      });
      if (r.ok) meta = itineraryMeta(key, await r.json());
    }
    if (!meta && !priv) return pass();
    const page = await fetch(new URL("/index.html", url), { headers: { accept: "text/html" } });
    if (!page.ok) return pass();
    const html = await page.text();
    return new Response(meta ? applyMeta(html, meta) : applyNoIndex(html), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=0, s-maxage=300, stale-while-revalidate=86400" },
    });
  } catch {
    return pass();
  }
}
