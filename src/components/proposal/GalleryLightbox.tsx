// Decisão #48: galeria em tela cheia (dias e estadia), com setas, contador, teclado e deslizar no celular.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

type Props = { images: string[]; start: number; alt: string; onClose: () => void; lang?: string };

const T = (lang: string | undefined, pt: string, en: string, es: string) => (lang === "en" ? en : lang === "es" ? es : pt);

export default function GalleryLightbox({ images, start, alt, onClose, lang }: Props) {
  const [idx, setIdx] = useState(Math.min(Math.max(0, start), Math.max(0, images.length - 1)));
  const touchX = useRef<number | null>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const n = images.length;
  const next = () => setIdx(i => (i + 1) % n);
  const prev = () => setIdx(i => (i - 1 + n) % n);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") setIdx(i => (i + 1) % n);
      else if (e.key === "ArrowLeft") setIdx(i => (i - 1 + n) % n);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    closeBtn.current?.focus();
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prevOverflow; };
  }, [n, onClose]);

  if (!n) return null;
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`${alt} — ${T(lang, "galeria", "gallery", "galería")}`} data-testid="gallery-lightbox"
      className="fixed inset-0 z-[200] flex items-center justify-center" style={{ background: "rgba(20,13,10,0.96)" }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onTouchStart={(e) => { touchX.current = e.touches[0]?.clientX ?? null; }}
      onTouchEnd={(e) => {
        const x0 = touchX.current; touchX.current = null;
        const x1 = e.changedTouches[0]?.clientX;
        if (x0 == null || x1 == null || Math.abs(x1 - x0) < 40 || n < 2) return;
        if (x1 < x0) next(); else prev();
      }}>
      <img key={images[idx]} src={images[idx]} alt={`${alt} — ${idx + 1}`} className="max-w-[94vw] max-h-[84vh] object-contain select-none" draggable={false} />
      <span className="absolute top-5 left-6 text-sm tabular-nums tracking-widest" style={{ color: "#E8B98A" }} data-testid="gallery-counter">{idx + 1} / {n}</span>
      <button ref={closeBtn} type="button" onClick={onClose} aria-label={T(lang, "Fechar", "Close", "Cerrar")}
        className="absolute top-3 right-3 w-12 h-12 flex items-center justify-center rounded-full text-[#F3EDE3] hover:bg-white/10">
        <X className="w-6 h-6" />
      </button>
      {n > 1 && (
        <>
          <button type="button" onClick={prev} aria-label={T(lang, "Foto anterior", "Previous photo", "Foto anterior")}
            className="absolute left-2 prop:left-6 top-1/2 -translate-y-1/2 w-12 h-12 flex items-center justify-center rounded-full text-[#F3EDE3] bg-black/30 hover:bg-black/50">
            <ChevronLeft className="w-7 h-7" />
          </button>
          <button type="button" onClick={next} aria-label={T(lang, "Próxima foto", "Next photo", "Foto siguiente")}
            className="absolute right-2 prop:right-6 top-1/2 -translate-y-1/2 w-12 h-12 flex items-center justify-center rounded-full text-[#F3EDE3] bg-black/30 hover:bg-black/50">
            <ChevronRight className="w-7 h-7" />
          </button>
        </>
      )}
      <span className="absolute bottom-5 left-1/2 -translate-x-1/2 text-xs text-white/50 max-w-[80vw] truncate">{alt}</span>
    </div>,
    document.body,
  );
}
