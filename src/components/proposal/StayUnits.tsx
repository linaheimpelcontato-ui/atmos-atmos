// Decisão #57 (regra 9): linhas da hospedagem na Estadia. B2C: unidade, pessoas, noites e valor.
// B2B: distribuição de quartos (unidade, pessoas, camas, noites, valor) com total e valor por pessoa.
import { formatBRL } from "@/lib/currency";
import { bedsLabel, modalityLabel, type UnitBeds } from "@/lib/lodgingUnits";

export type StayLine = {
  product_id: string; payment_type: string; nights: number; unit: string | null; modality: string;
  units: number; people: number; beds: UnitBeds | null; value: number | null;
};

export function stayTotals(lines: StayLine[]) {
  const people = lines.reduce((s, l) => s + (l.people || 0), 0);
  const hasValue = lines.length > 0 && lines.every(l => l.value != null);
  const total = hasValue ? Math.round(lines.reduce((s, l) => s + Number(l.value), 0) * 100) / 100 : null;
  return { people, total, perPerson: total != null && people > 0 ? Math.round((total / people) * 100) / 100 : null };
}

const T = {
  pt: { unit: "Unidade", people: "Pessoas", beds: "Camas", nights: "Noites", value: "Valor", total: "Total", perPerson: "por pessoa", direct: "Pagamento direto à hospedagem", person: (n: number) => `${n} ${n === 1 ? "pessoa" : "pessoas"}`, night: (n: number) => `${n} ${n === 1 ? "noite" : "noites"}` },
  en: { unit: "Unit", people: "Guests", beds: "Beds", nights: "Nights", value: "Price", total: "Total", perPerson: "per person", direct: "Paid directly to the property", person: (n: number) => `${n} ${n === 1 ? "guest" : "guests"}`, night: (n: number) => `${n} ${n === 1 ? "night" : "nights"}` },
  es: { unit: "Unidad", people: "Personas", beds: "Camas", nights: "Noches", value: "Valor", total: "Total", perPerson: "por persona", direct: "Pago directo al alojamiento", person: (n: number) => `${n} ${n === 1 ? "persona" : "personas"}`, night: (n: number) => `${n} ${n === 1 ? "noche" : "noches"}` },
};

export default function StayUnits({ lines, segment, lang }: { lines: StayLine[]; segment: string | null | undefined; lang: string }) {
  if (!lines.length) return null;
  const t = T[lang as keyof typeof T] || T.pt;
  const totals = stayTotals(lines);
  const unitName = (l: StayLine) => [l.unit, modalityLabel(l.modality)].filter(Boolean).join(" · ") + (l.units > 1 ? ` (${l.units}×)` : "");
  const direct = lines.some(l => l.payment_type === "hospedagem");
  if (segment !== "b2b") {
    return (
      <div className="mt-8 max-w-2xl space-y-2" data-testid="stay-units">
        {lines.map((l, i) => (
          <div key={i} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#e8dfd2] pb-2 text-sm" style={{ color: "#2e2019" }}>
            <span className="font-semibold">{unitName(l)}</span>
            <span className="text-[#5c4a32]">{t.person(l.people)} · {t.night(l.nights)}{l.value != null ? ` · ${formatBRL(l.value)}` : ""}</span>
          </div>
        ))}
        {direct && <p className="text-xs text-[#8a7656]">{t.direct}</p>}
      </div>
    );
  }
  return (
    <div className="mt-8 max-w-3xl overflow-x-auto" data-testid="stay-units">
      <table className="w-full text-sm" style={{ color: "#2e2019" }}>
        <thead>
          <tr className="text-left text-[10px] uppercase tracking-widest text-[#8a7656]">
            <th className="py-2 pr-3">{t.unit}</th><th className="pr-3">{t.people}</th><th className="pr-3">{t.beds}</th><th className="pr-3">{t.nights}</th>
            {totals.total != null && <th className="text-right">{t.value}</th>}
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i} className="border-t border-[#e8dfd2]">
              <td className="py-2 pr-3 font-semibold">{unitName(l)}</td>
              <td className="pr-3">{l.people}</td>
              <td className="pr-3 text-[#5c4a32]">{bedsLabel(l.beds) || "—"}</td>
              <td className="pr-3">{l.nights}</td>
              {totals.total != null && <td className="text-right tabular-nums">{formatBRL(Number(l.value))}</td>}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-[#c4a97d] font-semibold">
            <td className="py-2 pr-3">{t.total}</td><td className="pr-3">{totals.people}</td><td /><td />
            {totals.total != null && <td className="text-right tabular-nums">{formatBRL(totals.total)}<span className="block text-[11px] font-normal text-[#8a7656]">{formatBRL(Number(totals.perPerson))} {t.perPerson}</span></td>}
          </tr>
        </tfoot>
      </table>
      {direct && <p className="mt-2 text-xs text-[#8a7656]">{t.direct}</p>}
    </div>
  );
}
