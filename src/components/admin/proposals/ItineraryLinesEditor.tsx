import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Coffee, GripVertical, Plus, Trash2, Wand2 } from "lucide-react";

/** Linha do itinerário do dia (decisão #36): horário opcional + texto; item_id liga a linha sugerida ao item do dia. */
export type ItineraryLine = { key: string; time: string; text: string; item_id: string | null };

export const BREAKFAST_TEXT = "Café da manhã na hospedagem";

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random()));
export const lineOf = (text: string, item_id: string | null = null, time = ""): ItineraryLine => ({ key: newKey(), time, text, item_id });

interface Props {
  dayNumber: number;
  /** Linhas gravadas do dia, ou null quando a ATMOS ainda não editou (aí valem as sugeridas). */
  lines: ItineraryLine[] | null;
  /** Uma linha por item do dia (atração, transporte, lanche, refeição, experiência), com o nome do catálogo. */
  suggested: ItineraryLine[];
  onChange: (lines: ItineraryLine[]) => void;
  disabled?: boolean;
}

/**
 * Itinerário do dia no editor (PDF "Proposta visual", 25/11): adicionar em qualquer posição, editar horário e texto,
 * apagar, reordenar arrastando (a ordem é a da ATMOS, sem ordenar pelo horário), linha livre e atalho "Café da manhã".
 * Apagar uma linha sugerida tira só do itinerário: o item continua na proposta e nos valores.
 */
export default function ItineraryLinesEditor({ dayNumber, lines, suggested, onChange, disabled }: Props) {
  const current = lines ?? suggested;
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const update = (next: ItineraryLine[]) => onChange(next);
  const insertAt = (index: number, line: ItineraryLine) => update([...current.slice(0, index), line, ...current.slice(index)]);
  const missingSuggested = suggested.filter(s => s.item_id && !current.some(c => c.item_id === s.item_id));

  return (
    <div className="space-y-1.5" data-itinerary-day={dayNumber}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Itinerário do dia</span>
        {lines === null && <span className="text-[10px] text-muted-foreground">(sugerido pelos itens do dia — edite para ajustar)</span>}
        <div className="ml-auto flex gap-1">
          <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[11px]" disabled={disabled || current.some(l => l.text === BREAKFAST_TEXT)}
            onClick={() => insertAt(0, lineOf(BREAKFAST_TEXT))}><Coffee className="h-3.5 w-3.5 mr-1" />Café da manhã</Button>
          {missingSuggested.length > 0 && (
            <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[11px]" disabled={disabled}
              title="Acrescenta no fim as linhas dos itens que ainda não estão no itinerário"
              onClick={() => update([...current, ...missingSuggested.map(s => lineOf(s.text, s.item_id))])}><Wand2 className="h-3.5 w-3.5 mr-1" />Itens novos ({missingSuggested.length})</Button>
          )}
        </div>
      </div>
      {current.length === 0 && <p className="text-xs text-muted-foreground">Sem linhas. Use "Adicionar linha".</p>}
      <ol className="space-y-1">
        {current.map((line, i) => (
          <li key={line.key}
            draggable={!disabled}
            onDragStart={() => setDragIndex(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (dragIndex === null || dragIndex === i) return;
              const next = [...current];
              const [moved] = next.splice(dragIndex, 1);
              next.splice(i, 0, moved);
              setDragIndex(null);
              update(next);
            }}
            className="group flex items-center gap-1.5 rounded-md border border-border/60 bg-white px-1.5 py-1">
            <GripVertical className="h-3.5 w-3.5 text-muted-foreground cursor-grab shrink-0" aria-hidden />
            <Input aria-label={`Horário da linha ${i + 1} do dia ${dayNumber}`} placeholder="--h--" value={line.time} disabled={disabled}
              onChange={(e) => update(current.map((l, j) => j === i ? { ...l, time: e.target.value.slice(0, 20) } : l))}
              className="h-7 w-20 text-xs tabular-nums" />
            <Input aria-label={`Texto da linha ${i + 1} do dia ${dayNumber}`} value={line.text} disabled={disabled}
              onChange={(e) => update(current.map((l, j) => j === i ? { ...l, text: e.target.value.slice(0, 300) } : l))}
              className="h-7 flex-1 text-xs" />
            {line.item_id && <span className="text-[9px] uppercase tracking-wider text-muted-foreground shrink-0" title="Linha de um item do dia">item</span>}
            <Button type="button" size="sm" variant="ghost" className="h-7 w-7 p-0 opacity-60 group-hover:opacity-100" disabled={disabled}
              aria-label={`Inserir linha depois da linha ${i + 1}`} title="Inserir linha aqui embaixo" onClick={() => insertAt(i + 1, lineOf(""))}><Plus className="h-3.5 w-3.5" /></Button>
            <Button type="button" size="sm" variant="ghost" className="h-7 w-7 p-0 text-destructive opacity-60 group-hover:opacity-100" disabled={disabled}
              aria-label={`Apagar linha ${i + 1} do dia ${dayNumber}`} title="Apaga só do itinerário (o item continua nos valores)"
              onClick={() => update(current.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" /></Button>
          </li>
        ))}
      </ol>
      <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-[11px]" disabled={disabled} onClick={() => insertAt(current.length, lineOf(""))}>
        <Plus className="h-3.5 w-3.5 mr-1" />Adicionar linha
      </Button>
    </div>
  );
}
