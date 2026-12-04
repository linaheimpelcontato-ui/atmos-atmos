// Editor de condições de pagamento (decisão #13): % · base · deslocamento · rótulo.
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CONDITION_BASE_LABELS, cleanRule, validateRules, type ConditionBase, type ConditionRule } from "./conditions";

type Props = {
  open: boolean;
  title: string;
  description?: string;
  rules: ConditionRule[] | null;
  /** Permite salvar "caso a caso" (sem condição). */
  allowEmpty?: boolean;
  saving?: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (rules: ConditionRule[] | null) => void;
};

const toInt = (v: string) => (v.trim() === "" || v.trim() === "-" ? 0 : Number(v));
const toNum = (v: string) => Number(v.replace(",", "."));

export default function ConditionsEditor({ open, title, description, rules, allowEmpty, saving, onOpenChange, onSave }: Props) {
  const [rows, setRows] = useState<ConditionRule[]>([]);
  useEffect(() => {
    if (open) setRows(rules?.length ? rules.map(r => ({ ...r })) : []);
  }, [open, rules]);

  const set = (i: number, patch: Partial<ConditionRule>) => setRows(rs => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const error = rows.length ? validateRules(rows) : allowEmpty ? null : "Inclua ao menos uma parcela.";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <div className="space-y-2">
          {rows.length === 0 && <p className="text-sm text-muted-foreground">Sem condição: caso a caso (a data é definida no resumo da assinatura).</p>}
          {rows.length > 0 && (
            <div className="grid grid-cols-[70px_1fr_80px_80px_1fr_32px] gap-2 text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              <span>%</span><span>A partir de</span><span>Meses</span><span>Dias</span><span>Rótulo</span><span />
            </div>
          )}
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[70px_1fr_80px_80px_1fr_32px] gap-2 items-center" data-testid={`condition-row-${i}`}>
              <Input aria-label={`Percentual da parcela ${i + 1}`} inputMode="decimal" value={String(r.percent).replace(".", ",")}
                onChange={e => set(i, { percent: toNum(e.target.value) || 0 })} />
              <Select value={r.base ?? "none"} onValueChange={v => set(i, { base: v === "none" ? null : (v as ConditionBase) })}>
                <SelectTrigger aria-label={`Base da parcela ${i + 1}`}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">A definir</SelectItem>
                  {(Object.keys(CONDITION_BASE_LABELS) as ConditionBase[]).map(b => <SelectItem key={b} value={b}>{CONDITION_BASE_LABELS[b]}</SelectItem>)}
                </SelectContent>
              </Select>
              <Input aria-label={`Meses da parcela ${i + 1}`} inputMode="numeric" value={r.offset_months ?? 0} onChange={e => set(i, { offset_months: toInt(e.target.value) })} />
              <Input aria-label={`Dias da parcela ${i + 1}`} inputMode="numeric" value={r.offset_days ?? 0} onChange={e => set(i, { offset_days: toInt(e.target.value) })} />
              <Input aria-label={`Rótulo da parcela ${i + 1}`} value={r.label ?? ""} placeholder="Ex.: 7 dias antes da viagem" onChange={e => set(i, { label: e.target.value })} />
              <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-destructive" aria-label={`Remover parcela ${i + 1}`}
                onClick={() => setRows(rs => rs.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" /></Button>
            </div>
          ))}
          <p className="text-[11px] text-muted-foreground">Meses e dias negativos = antes da data base; positivos = depois.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setRows(rs => [...rs, { percent: Math.max(0, 100 - rs.reduce((s, r) => s + r.percent, 0)) || 100, base: "signature" }])}>
            <Plus className="h-3.5 w-3.5 mr-1" /> Parcela
          </Button>
          {error && <p className="text-xs font-bold text-destructive" role="alert">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button disabled={!!error || saving} onClick={() => onSave(rows.length ? rows.map(cleanRule) : null)}>
            {saving ? "Salvando..." : "Salvar condições"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
