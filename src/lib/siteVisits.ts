// Decisão #66 (J11): conta quem navega sem entrar na conta. Só números por dia e por página: o navegador guarda a data
// e as páginas já contadas hoje, e o servidor recebe "mais um". Nenhum identificador, IP ou dado da pessoa é guardado.
const KEY = "atmos_visit";

/** Grupo da página, ou null para o que não é navegação pública (painel, proposta, perfil...). */
export function visitPage(path: string): string | null {
  if (path === "/") return "inicio";
  if (/^\/(admin|guia|perfil|proposta|viagem|wishlist|c|u|reset-password|novo-roteiro)(\/|$)/.test(path)) return null;
  if (/^\/roteiros\/?$/.test(path)) return "roteiros";
  if (path.startsWith("/roteiros/")) return "roteiro";
  const cat = path.match(/^\/monte-seu-roteiro\/(cachoeiras|experiencias|hospedagens|servicos)/)?.[1];
  if (cat) return cat;
  if (path.startsWith("/monte-seu-roteiro")) return "explorar";
  if (path.startsWith("/duvidas")) return "duvidas";
  return "outras";
}

/** Marca a página de hoje e diz se é a primeira do dia e a primeira daquela página. */
export function markVisit(page: string, today: string, store: Pick<Storage, "getItem" | "setItem">, key = KEY): { firstToday: boolean; firstPage: boolean } {
  let seen: { day: string; pages: string[] } | null = null;
  try { seen = JSON.parse(store.getItem(key) || "null"); } catch { /* valor antigo */ }
  const same = seen?.day === today && Array.isArray(seen.pages);
  const pages = same ? seen!.pages : [];
  const firstPage = !pages.includes(page);
  store.setItem(key, JSON.stringify({ day: today, pages: firstPage ? [...pages, page] : pages }));
  return { firstToday: !same, firstPage };
}
/** Endereço do roteiro aberto (decisão #67): a visita dele é contada com e sem login, menos a da equipe. */
export const itinerarySlug = (path: string) => decodeURIComponent(path.match(/^\/roteiros\/([^/]+)\/?$/)?.[1] ?? "") || null;
/** Só no site oficial: prévias e cópias locais usam o mesmo banco e não podem contar. */
export const countsVisits = (host: string) => host === "atmos.tur.br" || host === "www.atmos.tur.br";
