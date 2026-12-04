// Filtros salvos com nome (decisão #17, §5.9): por usuário e por tela; mesmo nome atualiza.
import { useCallback, useEffect, useState } from "react";
import { Bookmark, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { financeApiCommand, financeApiGet } from "@/lib/financeApi";

export type SavedFilter = { id: string; screen: string; name: string; filters: Record<string, unknown>; updated_at: string };

export default function SavedFilters<T extends Record<string, unknown>>({ screen, current, onApply }: {
  screen: string; current: T; onApply: (filters: T) => void;
}) {
  const { toast } = useToast();
  const [rows, setRows] = useState<SavedFilter[]>([]);
  const [selected, setSelected] = useState("");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setRows((await financeApiGet<{ rows: SavedFilter[] }>(`/saved-filters?screen=${encodeURIComponent(screen)}`)).rows ?? []); }
    catch { setRows([]); }
  }, [screen]);
  useEffect(() => { load(); }, [load]);

  const apply = (id: string) => {
    setSelected(id);
    const f = rows.find(r => r.id === id);
    if (f) onApply(f.filters as T);
  };

  const save = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const r = await financeApiCommand<SavedFilter>("/saved-filters", { screen, name: name.trim(), filters: current });
      toast({ title: `Filtro salvo: ${r.name}` });
      setOpen(false); await load(); setSelected(r.id);
    } catch (e) {
      toast({ title: "Não foi possível salvar o filtro", description: (e as Error).message, variant: "destructive" });
    } finally { setBusy(false); }
  };

  const remove = async () => {
    const f = rows.find(r => r.id === selected);
    if (!f) return;
    try { await financeApiCommand(`/saved-filters/${f.id}/delete`, {}); toast({ title: `Filtro apagado: ${f.name}` }); setSelected(""); await load(); }
    catch (e) { toast({ title: "Não foi possível apagar", description: (e as Error).message, variant: "destructive" }); }
  };

  return (
    <div className="flex items-center gap-1">
      <Select value={selected} onValueChange={apply}>
        <SelectTrigger className="h-9 w-48 rounded-xl text-xs" aria-label="Filtros salvos"><SelectValue placeholder={rows.length ? "Filtros salvos" : "Nenhum filtro salvo"} /></SelectTrigger>
        <SelectContent>{rows.map(r => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}</SelectContent>
      </Select>
      {selected && <Button size="icon" variant="ghost" className="h-9 w-9" onClick={remove} aria-label="Apagar filtro salvo"><Trash2 className="h-4 w-4" /></Button>}
      <Button size="sm" variant="outline" className="h-9 rounded-xl text-xs" onClick={() => { setName(rows.find(r => r.id === selected)?.name ?? ""); setOpen(true); }}>
        <Bookmark className="mr-1 h-3.5 w-3.5" />Salvar filtro
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Salvar filtro</DialogTitle><DialogDescription>Guarda os filtros atuais desta tela com um nome. Só você vê. Mesmo nome substitui.</DialogDescription></DialogHeader>
          <form className="space-y-4" onSubmit={e => { e.preventDefault(); if (!busy) save(); }}>
            <div className="space-y-1"><Label htmlFor="saved-filter-name">Nome</Label>
              <Input id="saved-filter-name" value={name} maxLength={80} onChange={e => setName(e.target.value)} placeholder="Ex.: Vencidos do Galápagos" /></div>
            <DialogFooter><Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button><Button type="submit" disabled={busy || !name.trim()}>Salvar</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
