// Decisão #53: ordem e fotos escondidas por proposta, editadas no modo de edição da ATMOS.
import { ChevronLeft, ChevronRight, Eye, EyeOff, Star } from "lucide-react";
import type { PhotoPref } from "./ProposalVisualBlocks";

type Props = {
  /** Todas as fotos da galeria, na ordem atual (com as escondidas). */
  images: string[];
  pref: PhotoPref | null | undefined;
  onChange: (next: { order: string[]; hidden: string[] }) => void;
  saving?: boolean;
};

export function PhotoPrefsStrip({ images, pref, onChange, saving }: Props) {
  if (images.length === 0) return null;
  const hidden = new Set(pref?.hidden || []);
  const emit = (order: string[], nextHidden: Set<string>) => onChange({ order, hidden: [...nextHidden] });
  const move = (i: number, to: number) => {
    const order = [...images];
    const [u] = order.splice(i, 1);
    order.splice(Math.max(0, Math.min(order.length, to)), 0, u);
    emit(order, hidden);
  };
  const toggle = (u: string) => {
    const next = new Set(hidden);
    if (next.has(u)) next.delete(u); else next.add(u);
    emit(images, next);
  };
  return (
    <div className="mt-3 rounded-xl border border-white/15 bg-black/30 p-3" data-testid="photo-prefs">
      <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-white/60">
        Fotos desta proposta {saving ? "· gravando…" : `· ${images.length - hidden.size} de ${images.length} visíveis`}
      </p>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {images.map((u, i) => {
          const off = hidden.has(u);
          return (
            <div key={u} className="flex w-24 shrink-0 flex-col gap-1">
              <img src={u} alt={`Foto ${i + 1}`} loading="lazy" className={`h-16 w-24 rounded object-cover ${off ? "opacity-30 grayscale" : ""}`} />
              <div className="flex items-center justify-between text-white/80">
                <button type="button" aria-label={`Usar a foto ${i + 1} como capa`} title="Capa" disabled={i === 0} onClick={() => move(i, 0)} className="disabled:opacity-30"><Star className="h-3.5 w-3.5" /></button>
                <button type="button" aria-label={`Mover a foto ${i + 1} para a esquerda`} disabled={i === 0} onClick={() => move(i, i - 1)} className="disabled:opacity-30"><ChevronLeft className="h-3.5 w-3.5" /></button>
                <button type="button" aria-label={`Mover a foto ${i + 1} para a direita`} disabled={i === images.length - 1} onClick={() => move(i, i + 1)} className="disabled:opacity-30"><ChevronRight className="h-3.5 w-3.5" /></button>
                <button type="button" aria-label={`${off ? "Mostrar" : "Esconder"} a foto ${i + 1}`} title={off ? "Mostrar" : "Esconder"} onClick={() => toggle(u)}>
                  {off ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
