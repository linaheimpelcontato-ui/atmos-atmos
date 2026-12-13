import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2, Home, Wand2, AlertTriangle } from "lucide-react";
import { formatBRL } from "@/lib/currency";
import { bedsLabel, lodgingSummary, missingOccupations, perPersonValue, saleFollowingCost, summaryText, type UnitBeds } from "@/lib/lodgingUnits";

export type RoomModality = {
  type: string;
  capacity: number;
  cost_price: number;
  sale_price: number;
  pricing_type: "per_person" | "per_room";
};

export type RoomConfig = {
  unit_label: string;
  total_units: number;
  max_capacity: number;
  modalities: RoomModality[];
  /** Decisão #57 (regra 9): quartos, banheiros e camas de cada unidade. */
  rooms_per_unit?: number;
  bathrooms_per_unit?: number;
  beds?: UnitBeds;
};

const MODALITY_TYPES = [
  { value: "single", label: "Single", defaultCapacity: 1 },
  { value: "casal", label: "Casal / Duplo", defaultCapacity: 2 },
  { value: "triplo", label: "Triplo", defaultCapacity: 3 },
  { value: "quadruplo", label: "Quádruplo", defaultCapacity: 4 },
  { value: "familia", label: "Família", defaultCapacity: 5 },
  { value: "suite", label: "Suíte", defaultCapacity: 2 },
  { value: "casa_inteira", label: "Casa inteira", defaultCapacity: 0 },
];

const optNum = (v: string) => (v === "" ? undefined : Math.max(parseInt(v) || 0, 0));
const triOptions = [["", "—"], ["sim", "Sim"], ["nao", "Não"]] as const;
const triValue = (v: boolean | null | undefined) => (v === true ? "sim" : v === false ? "nao" : "");
const triParse = (v: string) => (v === "sim" ? true : v === "nao" ? false : null);

export function emptyRoomConfig(): RoomConfig {
  return { unit_label: "", total_units: 0, max_capacity: 1, modalities: [] };
}

/** Normalize raw data to RoomConfig array */
export function normalizeRoomConfigs(raw: unknown): RoomConfig[] {
  if (!raw) return [];
  // New format: array of RoomConfig
  if (Array.isArray(raw)) {
    // Check if it's an array of RoomConfig (has modalities key)
    if (raw.length > 0 && typeof raw[0] === "object" && "modalities" in (raw[0] as any)) {
      return raw as RoomConfig[];
    }
    // Old flat modality array — wrap in single config
    if (raw.length > 0 && typeof raw[0] === "object" && "type" in (raw[0] as any)) {
      const totalUnits = raw.reduce((s: number, m: any) => s + (m.units || 0), 0);
      const maxCap = Math.max(...raw.map((m: any) => m.capacity || 1));
      return [{
        unit_label: "",
        total_units: totalUnits,
        max_capacity: maxCap,
        modalities: raw.map((m: any) => ({
          type: m.type,
          capacity: m.capacity || 1,
          cost_price: m.cost_price || 0,
          sale_price: m.sale_price || 0,
          pricing_type: m.pricing_type || "per_room",
        })),
      }];
    }
    return [];
  }
  // Single RoomConfig object (previous refactor format)
  if (typeof raw === "object" && (raw as any).modalities) {
    return [raw as RoomConfig];
  }
  return [];
}

/** Backward compat — returns the first config or null */
export function normalizeRoomConfig(raw: unknown): RoomConfig | null {
  const configs = normalizeRoomConfigs(raw);
  return configs.length > 0 ? configs[0] : null;
}

// ─── Single Unit Editor ─────────────────────────────────────────────

function UnitEditor({
  config,
  onChange,
  onRemove,
  unitIndex,
}: {
  config: RoomConfig;
  onChange: (c: RoomConfig) => void;
  onRemove: () => void;
  unitIndex: number;
}) {
  const updateConfig = (patch: Partial<RoomConfig>) => onChange({ ...config, ...patch });

  const addModality = () => {
    const usedTypes = new Set(config.modalities.map((m) => m.type));
    const next = MODALITY_TYPES.find((t) => !usedTypes.has(t.value));
    updateConfig({
      modalities: [
        ...config.modalities,
        {
          type: next?.value || "single",
          capacity: next?.defaultCapacity || 1,
          cost_price: 0,
          sale_price: 0,
          pricing_type: "per_room",
        },
      ],
    });
  };

  const updateModality = (idx: number, patch: Partial<RoomModality>) => {
    const arr = [...config.modalities];
    arr[idx] = { ...arr[idx], ...patch };
    onChange({ ...config, modalities: arr });
  };

  const removeModality = (idx: number) => {
    onChange({ ...config, modalities: config.modalities.filter((_, i) => i !== idx) });
  };

  return (
    <div className="border border-border rounded-lg p-3 space-y-3 bg-background">
      {/* Unit header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Home className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
            Unidade {unitIndex + 1}
          </span>
        </div>
        <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={onRemove}>
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>

      {/* Unit-level fields */}
      <div className="grid grid-cols-3 gap-3">
        <div className="space-y-1">
          <Label className="text-xs">Nome da unidade</Label>
          <Input
            className="h-8 text-xs"
            placeholder="Ex: Standard, Premium..."
            value={config.unit_label}
            onChange={(e) => updateConfig({ unit_label: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Total de unidades</Label>
          <Input
            className="h-8 text-xs text-center tabular-nums"
            type="number" min={0}
            value={config.total_units}
            onChange={(e) => updateConfig({ total_units: parseInt(e.target.value) || 0 })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Capac. máx / unid.</Label>
          <Input
            className="h-8 text-xs text-center tabular-nums"
            type="number" min={1}
            value={config.max_capacity}
            onChange={(e) => updateConfig({ max_capacity: parseInt(e.target.value) || 1 })}
          />
        </div>
      </div>

      {/* Decisão #57: quartos, banheiros e camas da unidade (distribuição de quartos no B2B). */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {([["rooms_per_unit", "Quartos / unid."], ["bathrooms_per_unit", "Banheiros / unid."]] as const).map(([k, label]) => (
          <div key={k} className="space-y-0.5">
            <Label className="text-[10px] text-muted-foreground">{label}</Label>
            <Input className="h-7 text-xs text-center tabular-nums" type="number" min={0} value={config[k] ?? ""}
              onChange={(e) => updateConfig({ [k]: optNum(e.target.value) } as Partial<RoomConfig>)} />
          </div>
        ))}
        {([["double", "Camas de casal"], ["single", "Camas de solteiro"], ["sofa", "Sofá-cama"]] as const).map(([k, label]) => (
          <div key={k} className="space-y-0.5">
            <Label className="text-[10px] text-muted-foreground">{label}</Label>
            <Input className="h-7 text-xs text-center tabular-nums" type="number" min={0} value={config.beds?.[k] ?? ""}
              onChange={(e) => updateConfig({ beds: { ...config.beds, [k]: optNum(e.target.value) } })} />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {([["splittable", "Casal separável em 2?"], ["extra", "Cama extra?"]] as const).map(([k, label]) => (
          <div key={k} className="space-y-0.5">
            <Label className="text-[10px] text-muted-foreground">{label}</Label>
            <select aria-label={label} className="h-7 w-full rounded-md border border-input bg-background px-2 text-xs" value={triValue(config.beds?.[k])}
              onChange={(e) => updateConfig({ beds: { ...config.beds, [k]: triParse(e.target.value) } })}>
              {triOptions.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
        ))}
        <div className="space-y-0.5 col-span-2">
          <Label className="text-[10px] text-muted-foreground">Obs. camas</Label>
          <Input className="h-7 text-xs" placeholder="Ex.: cama extra só no triplo" value={config.beds?.notes ?? ""}
            onChange={(e) => updateConfig({ beds: { ...config.beds, notes: e.target.value || undefined } })} />
        </div>
      </div>
      {bedsLabel(config.beds) && <p className="text-[11px] text-muted-foreground">Camas: {bedsLabel(config.beds)}</p>}

      {/* Modalities header */}
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
          Modalidades de Ocupação
        </h4>
        <div className="flex gap-1.5">
          {missingOccupations(config.max_capacity, config.modalities.map(m => m.type)).length > 0 && (
            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => updateConfig({
              modalities: [...config.modalities, ...missingOccupations(config.max_capacity, config.modalities.map(m => m.type))
                .map(o => ({ type: o.type, capacity: o.capacity, cost_price: 0, sale_price: 0, pricing_type: "per_room" as const }))],
            })}>
              <Wand2 className="h-3 w-3 mr-1" /> Ocupações pela capacidade
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" onClick={addModality} className="h-7 text-xs">
            <Plus className="h-3 w-3 mr-1" /> Modalidade
          </Button>
        </div>
      </div>

      {config.modalities.map((m, idx) => (
        <div key={idx} className="border border-border rounded-md p-2.5 space-y-2 bg-muted/20">
          <div className="flex items-center justify-between">
            <Select value={m.type} onValueChange={(v) => {
              const def = MODALITY_TYPES.find((t) => t.value === v);
              updateModality(idx, v === "casa_inteira"
                ? { type: v, capacity: config.max_capacity || m.capacity, pricing_type: "per_room" }
                : { type: v, capacity: def?.defaultCapacity || m.capacity });
            }}>
              <SelectTrigger className="h-8 text-xs w-[140px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {MODALITY_TYPES.map((t) => (
                  <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-destructive shrink-0" onClick={() => removeModality(idx)}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="space-y-0.5">
              <Label className="text-[10px] text-muted-foreground">Capac.</Label>
              <Input
                className="h-7 text-xs text-center tabular-nums"
                type="number" min={1} max={10}
                value={m.capacity}
                onChange={(e) => updateModality(idx, { capacity: parseInt(e.target.value) || 1 })}
              />
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px] text-muted-foreground">Custo R$</Label>
              <Input
                className="h-7 text-xs text-right tabular-nums"
                type="number" step="0.01" min={0}
                value={m.cost_price || ""}
                onChange={(e) => {
                  const cost = parseFloat(e.target.value) || 0;
                  updateModality(idx, { cost_price: cost, sale_price: saleFollowingCost(m.cost_price || 0, m.sale_price || 0, cost) });
                }}
              />
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px] text-muted-foreground">Venda R$</Label>
              <Input
                className="h-7 text-xs text-right tabular-nums"
                type="number" step="0.01" min={0}
                value={m.sale_price || ""}
                onChange={(e) => updateModality(idx, { sale_price: parseFloat(e.target.value) || 0 })}
              />
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px] text-muted-foreground">Precificação</Label>
              <Select value={m.pricing_type} onValueChange={(v: "per_person" | "per_room") => updateModality(idx, { pricing_type: v })}>
                <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="per_room">Por quarto</SelectItem>
                  <SelectItem value="per_person">Por pessoa</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
            {m.sale_price > 0 && <span>Por pessoa: <strong className="text-foreground">{formatBRL(perPersonValue(m))}</strong>{m.pricing_type !== "per_person" ? ` (${m.capacity} ${m.capacity === 1 ? "pessoa" : "pessoas"})` : ""}</span>}
            {config.max_capacity > 0 && m.capacity > config.max_capacity && (
              <span className="flex items-center gap-1 text-amber-700"><AlertTriangle className="h-3 w-3" />Acima da capacidade da unidade ({config.max_capacity})</span>
            )}
          </div>
        </div>
      ))}

      {config.modalities.length === 0 && (
        <p className="text-xs text-muted-foreground py-2">Nenhuma modalidade cadastrada.</p>
      )}

      {config.total_units > 0 && (
        <div className="text-xs text-muted-foreground pt-1 border-t border-border">
          {config.unit_label || "Unidade"}: {config.total_units} unidades · capacidade máxima: {config.total_units * config.max_capacity} pessoas
        </div>
      )}
    </div>
  );
}

// ─── Main Multi-Unit Editor ─────────────────────────────────────────

export default function RoomModalitiesEditor({
  configs,
  onChange,
}: {
  configs: RoomConfig[];
  onChange: (c: RoomConfig[]) => void;
}) {
  const addUnit = () => {
    onChange([...configs, emptyRoomConfig()]);
  };

  const updateUnit = (idx: number, config: RoomConfig) => {
    const arr = [...configs];
    arr[idx] = config;
    onChange(arr);
  };

  const removeUnit = (idx: number) => {
    onChange(configs.filter((_, i) => i !== idx));
  };

  const totalUnits = configs.reduce((s, c) => s + c.total_units, 0);
  const totalCapacity = configs.reduce((s, c) => s + c.total_units * c.max_capacity, 0);

  const summary = lodgingSummary(configs);
  return (
    <div className="space-y-4">
      {summary.units > 0 && (
        <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs" data-testid="lodging-summary">
          <p className="font-semibold">Propriedade: {summaryText(summary)}</p>
          {summary.modalities.length > 0 && <p className="text-muted-foreground">Modalidades: {summary.modalities.join(" · ")}</p>}
        </div>
      )}
      {configs.map((config, idx) => (
        <UnitEditor
          key={idx}
          config={config}
          onChange={(c) => updateUnit(idx, c)}
          onRemove={() => removeUnit(idx)}
          unitIndex={idx}
        />
      ))}

      <Button type="button" variant="outline" onClick={addUnit} className="w-full h-9 text-xs">
        <Plus className="h-3.5 w-3.5 mr-1.5" /> Adicionar Tipo de Unidade
      </Button>

      {configs.length > 1 && totalUnits > 0 && (
        <div className="text-xs text-muted-foreground pt-1 border-t border-border">
          Total geral: {totalUnits} unidades · capacidade máxima: {totalCapacity} pessoas
        </div>
      )}
    </div>
  );
}
