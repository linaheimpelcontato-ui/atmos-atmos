// Decisão #46 (proposta visual, parte B): blocos da prévia "Melhor aos 50".
// Só apresentação: valores e regras de cálculo continuam vindo da proposta.

export type IncludedCard = { key: string; title: string; detail: string | null; icon: string; auto: string | null; /** Subtexto escrito nesta proposta: vale no lugar do automático. */ own_detail?: boolean };

export type IncludedItem = { category: string; item_name?: string | null; vehicle_type?: string | null };

// Ícones desenhados da prévia (viewBox 48×48, traço).
const ICONS: Record<string, string[]> = {
  guias: ["M24 7.5a3.5 3.5 0 1 0 0.1 0", "M23 13 L21.5 26 L16 39", "M21.5 26 L27.5 30.5 L29 39.5", "M22.5 16.5 L29 22", "M33 13 L28.5 41"],
  transfer: ["M6 31 L6 18.5 Q6.5 15 10 15 L31 15.5 L40 22.5 L42 31 Z", "M10 19 L19 19.5 L19 23.5 L10 23 Z", "M23 19.5 L30.5 19.5 L34.5 23.5 L23 23.5 Z", "M14 34a3.2 3.2 0 1 0 0.1 0", "M34 34a3.2 3.2 0 1 0 0.1 0"],
  x4: ["M5 29.5 L8.5 21 L16.5 20 L20.5 12.5 L34 13 L37.5 20 L43 22.5 L43 29.5 Z", "M22.5 15.5 L31.5 16 L33.5 20 L21 20 Z", "M14 34a5 5 0 1 0 0.1 0", "M35 34a5 5 0 1 0 0.1 0", "M11.5 12 L11 20.5"],
  ingresso: ["M8 16 L40 14 L41 21 Q37 22 38 26 Q39 30 42 30.5 L42 36 L10 38 L9 31 Q13 30 12 26 Q11 22 8 22 Z", "M28.5 15.5 L29 18", "M28.8 22 L29 25", "M29 29 L29.3 32.5"],
  registro: ["M8 17 L16 17 L19.5 12 L29 12.5 L32 17 L40 17.5 L40 36 L8 36.5 Z", "M24 20.5a6.8 6.8 0 1 0 0.1 0", "M35 21 L36 21"],
  drone: ["M19 21 L29 21.5 L29 27 L19 27 Z", "M19 22 L11.5 15", "M29 22 L36.5 15", "M19 26 L11.5 33", "M29 26.5 L36.5 33", "M6 14 L16.5 14.5", "M31.5 14.5 L42 14", "M6 33.5 L16.5 33.5", "M31.5 33.5 L42 34", "M24 27 L24 31"],
  lanche: ["M7 22 Q24 8 41 22 Z", "M6 26 L42 26.5", "M8 30 Q24 37 40 30", "M8 22 Q11 25 14 22 Q17 25 20 22 Q23 25 26 22 Q29 25 32 22 Q35 25 38 22"],
  coord: ["M24 8a16 16 0 1 0 0.1 0", "M24 13 L28 24 L24 35 L20 24 Z", "M24 6 L24 9", "M42 24 L39 24"],
  gastro: ["M26 14a10 10 0 1 0 0.1 0", "M8 11 L8 19 Q8 22.5 10.5 22.5 L10.5 38", "M13 11 L13 19 Q13 22.5 10.5 22.5", "M41 11 Q36.5 17 38.5 24 L38.5 38"],
  atend: ["M8 12 L40 12.5 L40 30 L22 30 L14 37.5 L15 30 L8 30 Z", "M24 26 Q15.5 20 19 16.5 Q22 14.5 24 19 Q26 14.5 29 16.5 Q32.5 20 24 26"],
  kit: ["M9 20 L39 20.5 L39 26 L9 26 Z", "M11 26 L11 40 L37 40 L37 26", "M24 20 L24 40", "M24 20 Q14 9 16.5 16 Q19 20.5 24 20 Q29 20.5 31.5 16 Q34 9 24 20"],
  nf: ["M12 7 L36 7.5 L36 41 L32 38 L28 41 L24 38 L20 41 L16 38 L12 41 Z", "M17 15 L31 15.5", "M17 21 L31 21", "M17 27 L26 27.5"],
  seguro: ["M24 6 Q31 11 39 11 Q39.5 33 24 42 Q8.5 33 9 11 Q17 11 24 6 Z", "M17 24.5 L22 29.5 L31.5 19"],
  refeicoes: ["M8 22 L40 22.5 Q39 36.5 24 37 Q9 36.5 8 22 Z", "M17 17 Q15 13 18 9.5", "M24 17 Q22 13 25 9", "M31 17 Q29 13 32 9.5", "M6 22 L42 22"],
  hosp: ["M7 23.5 L24 9 L41 23.5", "M11 20.5 L11 40 L37 40 L37 20.5", "M20 40 L20 29 L28 29 L28 40"],
  tbc: ["M16 13a4 4 0 1 0 0.1 0", "M32 13a4 4 0 1 0 0.1 0", "M8 34 Q9 22 16 22 Q22 22 23 30", "M25 30 Q26 22 32 22 Q39 22 40 34", "M13 38.5 Q24 32 35 38.5"],
  folha: ["M10 38 Q10 14 38 10 Q36 36 10 38 Z", "M10 38 L28 20"],
};
export const INCLUDED_ICON_KEYS = Object.keys(ICONS);

const uniq = (xs: string[]) => [...new Set(xs.map(x => x.trim()).filter(Boolean))];
const has = (cat: string, ...parts: string[]) => parts.some(p => cat.toLowerCase().includes(p));

/** Detalhe dos cards automáticos, montado pelos itens da proposta. null = nenhum item: o card não aparece. */
export function autoIncludedDetail(auto: string, items: IncludedItem[], lang = "pt"): string | null {
  const names = (pred: (i: IncludedItem) => boolean) => uniq(items.filter(pred).map(i => i.item_name || ""));
  let list: string[] = [];
  switch (auto) {
    case "guides": list = names(i => has(i.category, "guia")); break;
    case "transfer": list = names(i => has(i.category, "transfer", "transporte") || has(i.item_name || "", "transfer", "aeroporto")); break;
    case "vehicle4x4": {
      const v = new Set(items.map(i => i.vehicle_type || ""));
      if (v.has("4x4Atmos")) list.push("4×4 ATMOS");
      if (v.has("4x4Guia")) list.push(lang === "pt" ? "4×4 do guia" : lang === "es" ? "4×4 del guía" : "Guide's 4×4");
      break;
    }
    case "waterfalls": list = names(i => has(i.category, "cachoeira", "ingresso")); break;
    case "snacks": list = names(i => has(i.category, "lanche") || has(i.item_name || "", "lanche")); break;
    case "experiences": list = names(i => has(i.category, "experi", "gastro", "restaurante", "alimenta")); break;
    case "insurance": list = names(i => has(i.item_name || "", "seguro") || has(i.category, "seguro")); break;
    default: return null;
  }
  return list.length ? list.join(" · ") : null;
}

/** Cards que o cliente vê: os ligados; os automáticos só com item, e com o detalhe pelos itens. */
export function visibleIncludedCards(cards: IncludedCard[], items: IncludedItem[], lang = "pt"): IncludedCard[] {
  return cards.flatMap(c => {
    // Subtexto escrito nesta proposta: a ATMOS quer o card, mesmo sem item que o preencha sozinho.
    if (!c.auto || c.own_detail) return [c];
    const detail = autoIncludedDetail(c.auto, items, lang);
    return detail ? [{ ...c, detail }] : [];
  });
}

export function IncludedIcon({ icon }: { icon: string }) {
  const paths = ICONS[icon] || ICONS.folha;
  return (
    <span className="relative flex items-center justify-center w-16 h-16" aria-hidden="true">
      <svg width="64" height="64" viewBox="0 0 64 64" className="absolute inset-0">
        <path d="M32 6 C46 5 58 15 58 30 C59 46 47 58 31 58 C16 59 6 47 6 32 C5 17 17 7 32 6 Z" fill="#EADFCD" />
      </svg>
      <svg width="44" height="44" viewBox="0 0 48 48" className="relative">
        <g fill="none" stroke="#B4531E" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          {paths.map((d, i) => <path key={i} d={d} />)}
        </g>
      </svg>
    </span>
  );
}

export function IncludedSection({ cards, title, kicker, notIncludedLabel, notIncludedText }: {
  cards: IncludedCard[]; title: string; kicker: string; notIncludedLabel: string; notIncludedText: string;
}) {
  return (
    <section id="b-incluso" data-testid="included-section" className="px-6 prop:px-[5vw] py-20 prop:py-28" style={{ background: "#F3EDE3" }}>
      <div className="max-w-[1280px] mx-auto flex flex-col gap-10">
        <div className="flex flex-col gap-2">
          <span className="text-[13px] tracking-[3px] uppercase" style={{ color: "#B4531E" }}>{kicker}</span>
          <h2 className="m-0 font-extrabold text-5xl prop:text-8xl tracking-tighter leading-[0.9]" style={{ color: "#2E1F1A" }}>{title}</h2>
        </div>
        {cards.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {cards.map(c => (
              <div key={c.key} data-testid="included-card" className="flex flex-col gap-3 items-start text-left min-h-[200px] p-6" style={{ background: "#FBF8F2", border: "1px solid #E2D7C6", color: "#2B1D17" }}>
                <IncludedIcon icon={c.icon} />
                <span className="font-bold text-[17px] leading-tight" style={{ color: "#6B3F2A" }}>{c.title}</span>
                {c.detail && <span className="text-[13px] leading-snug" style={{ color: "#7A6555" }}>{c.detail}</span>}
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-6 items-baseline px-7 py-6" style={{ background: "#E9E0D1" }}>
          <span className="text-xs tracking-[2px] uppercase flex-none" style={{ color: "#7A6555" }}>{notIncludedLabel}</span>
          <span className="text-[15px] leading-relaxed flex-1 min-w-[260px]" style={{ color: "#5A463B" }}>{notIncludedText}</span>
        </div>
      </div>
    </section>
  );
}

/** Título do dia (teste em produção, 12/12; mesma regra da página do roteiro, decisão #33): o título escrito pela ATMOS
 * vale; se for só "Dia N" (ou vazio), o título são os atrativos do dia (cachoeiras e experiências, até 3). */
export function proposalDayTitle(label: string | null | undefined, items: { category: string; item_name?: string | null }[], fallback: string): string {
  const own = (label || "").trim();
  if (own && !/^(dia|day|d[ií]a)\s*\d+$/i.test(own)) return own;
  const names = [...new Set(items
    .filter(i => /cachoeira|experi/i.test(i.category))
    .map(i => (i.item_name || "").trim())
    .filter(Boolean))].slice(0, 3);
  return names.length ? names.join(" · ") : (own || fallback);
}

/** "Neste dia" (destaques): o que a ATMOS escreveu ou, sem isso, os itens principais do dia. */
export function dayHighlights(own: string[] | null | undefined, items: { category: string; item_name?: string | null }[]): string[] {
  const written = (own || []).map(x => x.trim()).filter(Boolean);
  if (written.length) return written;
  return uniq(items.filter(i => i.item_name && !/(guia|monitor|servi[cç]o atmos)/i.test(i.category)).map(i => i.item_name as string)).slice(0, 5);
}

/** Dia sem trilha (chegada, retorno): "Dia leve" e o trecho do transporte. null = dia com atrativo ou sem itens. */
export function lightDay(items: { category: string; item_name?: string | null }[]): { route: string | null } | null {
  if (!items.length || items.some(i => /cachoeira|ingresso|experi/i.test(i.category))) return null;
  return { route: uniq(items.filter(i => /transfer|transporte/i.test(i.category) || /\b(transfer|translado|van)\b/i.test(i.item_name || "")).map(i => i.item_name || ""))[0] ?? null };
}

/** "1 noite" / "2 noites" (o texto saía "1 noites"). */
export function nightsLabel(nights: number, lang = "pt"): string {
  if (lang === "en") return `${nights} ${nights === 1 ? "night" : "nights"}`;
  if (lang === "es") return `${nights} ${nights === 1 ? "noche" : "noches"}`;
  return `${nights} ${nights === 1 ? "noite" : "noites"}`;
}

export type PhotoPref = { order?: string[] | null; hidden?: string[] | null };

/** Decisão #53: ordem escolhida pela ATMOS primeiro, foto nova do catálogo no fim; escondidas saem (showHidden mantém para a edição). */
export function applyPhotoPrefs(images: string[], pref?: PhotoPref | null, showHidden = false): string[] {
  if (!pref) return images;
  const order = (pref.order || []).filter(u => images.includes(u));
  const rest = images.filter(u => !order.includes(u));
  const all = [...order, ...rest];
  if (showHidden) return all;
  const hidden = new Set(pref.hidden || []);
  return all.filter(u => !hidden.has(u));
}

/** Rótulo da forma de pagamento da parcela no "Como pagar" (ex.: "Crédito PagBank em 6x"). */
export function paymentMethodLabel(name: string | null | undefined, cardInstallments?: number | null, lang = "pt"): string | null {
  if (!name) return null;
  const n = Number(cardInstallments) || 0;
  if (n > 1) return `${name} ${lang === "en" ? "in" : "em"} ${n}x`;
  return name;
}

export type PayStep = { percent: number; label: string; when: string; value: string; method?: string | null };

export function PaymentTimeline({ steps, title }: { steps: PayStep[]; title: string }) {
  if (!steps.length) return null;
  return (
    <div className="mt-16 pt-10 border-t border-white/10 flex flex-col gap-8" data-testid="payment-timeline">
      <span className="text-xs tracking-[2.5px] uppercase text-white/60">{title}</span>
      <div className="relative grid gap-8" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(200px, 1fr))` }}>
        <div aria-hidden="true" className="hidden prop:block absolute left-[22px] right-[22px] top-[22px] h-px" style={{ background: "#6A574C" }} />
        {steps.map((s, i) => (
          <div key={i} className="relative flex flex-col gap-2">
            <span className="w-11 h-11 rounded-full flex items-center justify-center font-extrabold text-sm"
              style={i === 0 ? { background: "#E8B98A", color: "#2E1F1A" } : { background: "#2E1F1A", border: "1px solid #E8B98A", color: "#E8B98A" }}>
              {s.percent}%
            </span>
            <span className="font-bold text-lg text-white mt-1">{s.label}</span>
            <span className="text-[13px] text-white/65">{s.when}</span>
            <span className="font-extrabold text-3xl tracking-tight text-white">{s.value}</span>
            {s.method && <span className="text-xs text-white/50">{s.method}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}
