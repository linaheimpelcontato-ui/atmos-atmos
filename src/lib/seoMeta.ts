// Decisão #62: título, descrição e URL canônica de cada página pública já no HTML entregue pelo servidor
// (middleware da Vercel), para buscador e prévia de link que não rodam JavaScript. Sem dependências do navegador.
export const SEO_BASE_URL = "https://atmos.tur.br";
const SUFFIX = " | ATMOS";

export type SeoMeta = { title: string; description: string; path: string; image?: string };

const STATIC: Record<string, Omit<SeoMeta, "path">> = {
  "/": {
    title: "ATMOS — Experiências na Chapada dos Veadeiros",
    description: "Roteiros personalizados, cachoeiras fora da rota convencional, experiências e hospedagens na Chapada dos Veadeiros. Planeje sua viagem com curadoria ATMOS.",
  },
  "/roteiros": {
    title: "Roteiros prontos na Chapada dos Veadeiros | ATMOS",
    description: "Roteiros de 2 a 7 dias com as melhores cachoeiras, trilhas e experiências da Chapada dos Veadeiros, para turistas e para grupos e empresas.",
  },
  "/monte-seu-roteiro": {
    title: "Explore a Chapada dos Veadeiros | ATMOS",
    description: "Cachoeiras, experiências, hospedagens e serviços selecionados pela ATMOS para montar a sua viagem à Chapada dos Veadeiros.",
  },
  "/monte-seu-roteiro/cachoeiras": {
    title: "Cachoeiras da Chapada dos Veadeiros | ATMOS",
    description: "Cachoeiras e atrativos da Chapada dos Veadeiros com dificuldade, trilha, estrada, época e fotos.",
  },
  "/monte-seu-roteiro/experiencias": {
    title: "Experiências na Chapada dos Veadeiros | ATMOS",
    description: "Cavalgadas, canionismo, rafting, astroturismo, vivências culturais e outras experiências na Chapada dos Veadeiros.",
  },
  "/monte-seu-roteiro/hospedagens": {
    title: "Hospedagens na Chapada dos Veadeiros | ATMOS",
    description: "Pousadas, chalés e casas selecionadas pela ATMOS em Alto Paraíso, São Jorge e Cavalcante.",
  },
  "/monte-seu-roteiro/servicos": {
    title: "Serviços para a sua viagem à Chapada | ATMOS",
    description: "Transfer, lanches de trilha, drone e serviços especiais para personalizar a sua viagem à Chapada dos Veadeiros.",
  },
  "/grupos-e-imersoes": {
    title: "DMC na Chapada dos Veadeiros | Grupos, Empresas e Imersões | ATMOS",
    description: "A ATMOS é DMC (Destination Management Company) na Chapada dos Veadeiros: roteiros, logística e receptivo para grupos corporativos, agências, facilitadores e imersões.",
  },
  "/duvidas": {
    title: "Dúvidas sobre a Chapada dos Veadeiros | ATMOS",
    description: "Clima, como chegar, melhor época, o que levar e como funciona o turismo na Chapada dos Veadeiros.",
  },
  "/termos": { title: "Termos de Uso | ATMOS", description: "Termos e condições de uso da plataforma ATMOS." },
  "/privacidade": { title: "Política de Privacidade | ATMOS", description: "Saiba como a ATMOS protege seus dados." },
};
const ALIASES: Record<string, string> = {
  "/cachoeiras": "/monte-seu-roteiro/cachoeiras",
  "/experiencias": "/monte-seu-roteiro/experiencias",
  "/hospedagens": "/monte-seu-roteiro/hospedagens",
  "/servicos": "/monte-seu-roteiro/servicos",
};

/** Páginas logadas ou privadas (a proposta) nunca recebem meta própria nem são indexadas. */
const PRIVATE = /^\/(admin|guia|perfil|proposta|viagem|c|u|wishlist|novo-roteiro|reset-password)(\/|$)/;

export function normalizePath(pathname: string): string {
  const p = pathname.replace(/\/+$/, "") || "/";
  return ALIASES[p] ?? p;
}

export function isPrivatePath(pathname: string): boolean {
  return PRIVATE.test(pathname);
}

/** Meta fixa da rota, ou null se a rota depende do catálogo ou não é pública. */
export function staticMeta(pathname: string): SeoMeta | null {
  const path = normalizePath(pathname);
  const m = STATIC[path];
  return m ? { ...m, path } : null;
}

/** Para /roteiros/<apelido ou id>, o identificador do roteiro. */
export function itineraryKey(pathname: string): string | null {
  const m = /^\/roteiros\/([^/?#]+)\/?$/.exec(pathname);
  return m ? decodeURIComponent(m[1]) : null;
}

type PublicProduct = { id: string; source_id?: string | null; name?: string | null; description?: string | null; type?: string };

export function itineraryMeta(key: string, products: PublicProduct[]): SeoMeta | null {
  const it = products.find((p) => p.type === "itinerary" && (p.source_id === key || p.id === key));
  if (!it?.name) return null;
  const desc = (it.description || "").replace(/\s+/g, " ").trim();
  return {
    title: `${it.name}${SUFFIX}`,
    description: (desc || `Roteiro ${it.name} na Chapada dos Veadeiros, com curadoria ATMOS.`).slice(0, 300),
    path: `/roteiros/${key}`,
  };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Troca título, descrição, canônica e as marcações de prévia do index.html. */
export function applyMeta(html: string, meta: SeoMeta): string {
  const url = `${SEO_BASE_URL}${meta.path === "/" ? "/" : meta.path}`;
  const t = esc(meta.title);
  const d = esc(meta.description);
  const swaps: [RegExp, string][] = [
    [/<title>[^<]*<\/title>/, `<title>${t}</title>`],
    [/<meta([^>]*?)name="description"[^>]*>/, `<meta data-rh="true" name="description" content="${d}" />`],
    [/<link([^>]*?)rel="canonical"[^>]*>/, `<link data-rh="true" rel="canonical" href="${url}" />`],
    [/<meta([^>]*?)property="og:url"[^>]*>/, `<meta data-rh="true" property="og:url" content="${url}" />`],
    [/<meta([^>]*?)property="og:title"[^>]*>/, `<meta data-rh="true" property="og:title" content="${t}" />`],
    [/<meta([^>]*?)property="og:description"[^>]*>/, `<meta data-rh="true" property="og:description" content="${d}" />`],
    [/<meta([^>]*?)property="twitter:url"[^>]*>/, `<meta data-rh="true" property="twitter:url" content="${url}" />`],
    [/<meta([^>]*?)property="twitter:title"[^>]*>/, `<meta data-rh="true" property="twitter:title" content="${t}" />`],
    [/<meta([^>]*?)property="twitter:description"[^>]*>/, `<meta data-rh="true" property="twitter:description" content="${d}" />`],
  ];
  let out = html;
  for (const [re, rep] of swaps) out = out.replace(re, rep);
  return out;
}

/** Página privada: pede para não indexar. */
export function applyNoIndex(html: string): string {
  return html.includes('name="robots"') ? html : html.replace("</head>", '  <meta name="robots" content="noindex" />\n  </head>');
}
