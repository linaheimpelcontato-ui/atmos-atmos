// Decisão #47 (proposta visual, parte C): mapa real (MapLibre + OpenFreeMap) com a base e os pontos de cada dia.
import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { LatLng } from "@/lib/mapCoords";

export type MapPoint = LatLng & { key: string; name: string };
export type MapDay = {
  num: number;
  label: string;
  date: string | null;
  img: string | null;
  stats: { k: string; v: string }[];
  highlights: string[];
  points: MapPoint[];
};

type Props = {
  base: (LatLng & { name: string }) | null;
  days: MapDay[];
  lang: string;
  onOpenDay: (num: number) => void;
};

const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
const T = (lang: string, pt: string, en: string, es: string) => (lang === "en" ? en : lang === "es" ? es : pt);

function pinEl(text: string, kind: "base" | "point", active: boolean) {
  const el = document.createElement("button");
  el.type = "button";
  el.textContent = text;
  const size = kind === "base" ? 34 : 28;
  Object.assign(el.style, {
    width: `${size}px`, height: `${size}px`, borderRadius: kind === "base" ? "8px" : "999px",
    display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer",
    font: "700 12px 'Inter Tight', sans-serif", border: "2px solid #F6F1E8",
    boxShadow: "0 2px 6px rgba(46,31,26,0.35)",
    background: kind === "base" ? "#2E1F1A" : active ? "#B4531E" : "#E8B98A",
    color: kind === "base" ? "#E8B98A" : active ? "#F3EDE3" : "#2E1F1A",
    opacity: kind === "point" && !active ? "0.85" : "1",
  } as CSSStyleDeclaration);
  return el;
}

export default function ProposalMap({ base, days, lang, onOpenDay }: Props) {
  const mapDays = useMemo(() => days.filter(d => d.points.length > 0), [days]);
  const [current, setCurrent] = useState<number>(mapDays[0]?.num ?? days[0]?.num ?? 1);
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const markers = useRef<maplibregl.Marker[]>([]);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const cur = days.find(d => d.num === current) ?? days[0];

  // Cria o mapa uma vez.
  useEffect(() => {
    if (!box.current) return;
    const all = [...(base ? [base] : []), ...mapDays.flatMap(d => d.points)];
    if (!all.length) return;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
        container: box.current,
        style: STYLE_URL,
        center: [all[0].lng, all[0].lat],
        zoom: 9,
        attributionControl: { compact: true },
        cooperativeGestures: true,
      });
    } catch {
      setFailed(true);
      return;
    }
    map.current = m;
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    m.on("error", () => { /* falha de rede em um bloco não derruba o mapa */ });
    m.on("load", () => {
      try {
        for (const layer of m.getStyle().layers ?? []) {
          if (layer.type === "background") m.setPaintProperty(layer.id, "background-color", "#F6F1E8");
          if (layer.type === "fill" && /water/.test(layer.id)) m.setPaintProperty(layer.id, "fill-color", "#CFDCD6");
          if (layer.type === "fill" && /(park|wood|forest|landcover|grass)/.test(layer.id)) m.setPaintProperty(layer.id, "fill-color", "#E4E2CC");
        }
      } catch { /* cores são só estética */ }
      m.addSource("route", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({ id: "route", type: "line", source: "route", paint: { "line-color": "#B4531E", "line-width": 2, "line-opacity": 0.8, "line-dasharray": [1, 2.5] } });
      setReady(true);
    });
    return () => { markers.current.forEach(mk => mk.remove()); markers.current = []; m.remove(); map.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Pontos, caminho e enquadramento do dia escolhido.
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    markers.current.forEach(mk => mk.remove());
    markers.current = [];
    const seen = new Set<string>();
    for (const d of mapDays) {
      for (const p of d.points) {
        const k = `${p.key}:${d.num}`;
        if (seen.has(k)) continue;
        seen.add(k);
        const el = pinEl(String(d.num), "point", d.num === current);
        el.setAttribute("aria-label", `${T(lang, "Dia", "Day", "Día")} ${d.num} · ${p.name}`);
        el.title = p.name;
        el.onclick = () => setCurrent(d.num);
        markers.current.push(new maplibregl.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(m));
      }
    }
    if (base) {
      const el = pinEl("H", "base", true);
      el.title = base.name;
      el.setAttribute("aria-label", `${T(lang, "Base", "Base", "Base")} · ${base.name}`);
      markers.current.push(new maplibregl.Marker({ element: el }).setLngLat([base.lng, base.lat]).addTo(m));
    }
    const pts = days.find(d => d.num === current)?.points ?? [];
    const src = m.getSource("route") as maplibregl.GeoJSONSource | undefined;
    src?.setData({
      type: "FeatureCollection",
      features: base ? pts.map(p => ({ type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: [[base.lng, base.lat], [p.lng, p.lat]] } })) : [],
    });
    const frame = [...(base ? [base] : []), ...(pts.length ? pts : mapDays.flatMap(d => d.points))];
    if (frame.length) {
      const b = new maplibregl.LngLatBounds([frame[0].lng, frame[0].lat], [frame[0].lng, frame[0].lat]);
      frame.forEach(p => b.extend([p.lng, p.lat]));
      m.fitBounds(b, { padding: 60, maxZoom: 12, duration: 800 });
    }
  }, [ready, current, base, mapDays, days, lang]);

  if (!cur) return null;
  return (
    <section id="b-mapa" data-testid="proposal-map" style={{ background: "#E9E0D1" }}>
      <div className="px-6 prop:px-[5vw] py-20 prop:py-28 flex flex-col gap-7 max-w-[1360px] mx-auto">
        <div className="flex justify-between items-end flex-wrap gap-4">
          <h2 className="m-0 font-extrabold text-5xl prop:text-8xl tracking-tighter leading-[0.9]" style={{ color: "#2E1F1A" }}>{T(lang, "Mapa.", "Map.", "Mapa.")}</h2>
          <span className="text-[13px]" style={{ color: "#7A6555" }}>{T(lang, "Toque em um dia ou num ponto", "Tap a day or a point", "Toca un día o un punto")}</span>
        </div>
        <div className="flex flex-wrap gap-5 items-stretch">
          <div className="relative min-w-0 min-h-[420px] prop:min-h-[520px]" style={{ flex: "999 1 640px", background: "#F6F1E8", border: "1px solid #D9CCBA" }}>
            {/* posição inline: o CSS do MapLibre põe "position: relative" no contêiner e zeraria a altura */}
            <div ref={box} style={{ position: "absolute", inset: 0 }} />
            {failed && <p className="absolute inset-0 flex items-center justify-center text-sm" style={{ color: "#7A6555" }}>{T(lang, "Não foi possível carregar o mapa.", "The map could not be loaded.", "No se pudo cargar el mapa.")}</p>}
          </div>
          <div className="min-w-0 flex flex-col" style={{ flex: "1 1 360px", background: "#F6F1E8", border: "1px solid #D9CCBA" }} data-testid="map-day-card">
            <div className="relative h-[260px] prop:h-[300px]" style={{ background: "#DDD2C0" }}>
              {cur.img && <img key={cur.img} src={cur.img} alt={cur.label} className="absolute inset-0 w-full h-full object-cover" loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }} />}
              <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(30,20,16,0) 40%, rgba(30,20,16,0.8) 100%)" }} />
              <div className="absolute left-[22px] right-[22px] bottom-[18px] flex flex-col gap-1 text-[#F3EFE8]">
                <span className="text-[13px] opacity-85">{T(lang, "Dia", "Day", "Día")} {cur.num}{cur.date ? ` · ${cur.date}` : ""}</span>
                <span className="font-extrabold text-3xl prop:text-[38px] tracking-tight leading-none">{cur.label}</span>
              </div>
            </div>
            <div className="p-5 flex flex-col gap-4 flex-1">
              {cur.stats.length > 0 && (
                <div className="grid grid-cols-2 gap-px" style={{ background: "#D9CCBA" }}>
                  {cur.stats.map((s, i) => (
                    <div key={i} className="p-3 flex flex-col gap-0.5" style={{ background: "#F6F1E8" }}>
                      <span className="text-[11px]" style={{ color: "#7A6555" }}>{s.k}</span>
                      <span className="text-base font-bold" style={{ color: "#2B1D17" }}>{s.v}</span>
                    </div>
                  ))}
                </div>
              )}
              {cur.highlights.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] tracking-[2px] uppercase" style={{ color: "#7A6555" }}>{T(lang, "Neste dia", "On this day", "En este día")}</span>
                  {cur.highlights.map((h, i) => <span key={i} className="text-sm leading-snug" style={{ color: "#2B1D17" }}>· {h}</span>)}
                </div>
              )}
              <button type="button" onClick={() => onOpenDay(cur.num)} className="mt-auto self-start text-sm font-semibold px-5 py-3 min-h-[44px] rounded-full border-0 cursor-pointer" style={{ background: "#2B1D17", color: "#F3EDE3" }}>
                {T(lang, "Ver o dia completo ↓", "See the full day ↓", "Ver el día completo ↓")}
              </button>
            </div>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap" data-testid="map-day-pills">
          {days.map(d => {
            const on = d.num === current;
            return (
              <button key={d.num} type="button" onClick={() => setCurrent(d.num)} aria-pressed={on}
                className="text-[13px] px-4 py-2.5 rounded-full cursor-pointer"
                style={on ? { background: "#2B1D17", color: "#F3EDE3", border: "1px solid #2B1D17" } : { background: "transparent", color: "#2B1D17", border: "1px solid rgba(43,29,23,0.35)", opacity: d.points.length ? 1 : 0.6 }}>
                {T(lang, "Dia", "Day", "Día")} {d.num}{d.label && d.label !== `Dia ${d.num}` ? ` · ${d.label}` : ""}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
