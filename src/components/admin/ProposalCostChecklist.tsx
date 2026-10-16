import { formatBRL } from "@/lib/currency";
import { boundCheckMatches, checklistSavedValues, costSnapshot, type CostIdentity } from "@/lib/verifiedCostIdentity";
import { financeApiCommand, FinanceApiException } from "@/lib/financeApi";
import { useState, useEffect, useCallback, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import { ClipboardCheck, Save, Search, AlertTriangle, Filter, Check } from "lucide-react";

const money2 = (n: number) => (Number.isFinite(n) ? n : 0).toFixed(2);

const db = supabase as any;

type DayItem = CostIdentity & {
  day_number: number;
  item_index: number;
  item_name: string;
  category: string;
  cost: number;
  value: number;
  qty: number;
  catalog_item_id: string | null;
};

type CheckRow = {
  item_id?: string | null;
  identity_snapshot?: CostIdentity | null;
  expected_snapshot?: ReturnType<typeof costSnapshot>;
  id?: string;
  day_number: number;
  item_index: number;
  catalog_cost: number;
  proposal_cost: number;
  actual_cost: number;
  /** Negotiated unit sale price, edited in the same context as cost (FIN-05). */
  unit_sale: number;
  /** Required by the v1 review command; becomes the audit note. */
  reason: string;
  is_verified: boolean;
  notes: string;
};

const EMPTY_CHECKS: CheckRow[] = [];

type Props = {
  proposalId: string | null;
  grid: DayItem[];
  open: boolean;
  onOpenChange: (v: boolean) => void;
  catalogCostResolver?: (item: DayItem) => number;
  isTotalCostResolver?: (item: DayItem) => boolean;
  catalogSalePriceResolver?: (item: DayItem) => number;
};

export function ProposalCostChecklistButton({ proposalId, grid, onClick }: { proposalId: string | null; grid: DayItem[]; onClick: () => void }) {
  const costItems = grid.filter(i => !!i.catalog_item_id && i.category !== "Hospedagem");
  const hasUnsavedItems = costItems.some(item => !item.id);

  const { data: checks = EMPTY_CHECKS } = useQuery({
    queryKey: ["cost-checks", proposalId],
    queryFn: async () => {
      if (!proposalId) return [];
      const { data, error } = await db.from("proposal_cost_checks").select("*").eq("proposal_id", proposalId);
      if (error) throw error;
      return (data || []) as CheckRow[];
    },
    select: (data: CheckRow[]) => data.filter(c => c.day_number >= 0),
    enabled: !!proposalId,
  });

  const pending = costItems.filter(item => !checks.some(c => c.is_verified && boundCheckMatches(item,c))).length;

  if (!proposalId || costItems.length === 0) return null;

  const button = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="gap-1.5"
      onClick={onClick}
      disabled={hasUnsavedItems}
      aria-label={hasUnsavedItems ? "Validar Custos — salve a proposta primeiro" : "Validar Custos"}
    >
      <ClipboardCheck className="h-3.5 w-3.5" />
      Validar Custos
      {pending > 0 && (
        <Badge variant="destructive" className="ml-1 h-5 min-w-[20px] px-1.5 text-[10px]">
          {pending}
        </Badge>
      )}
    </Button>
  );

  return hasUnsavedItems ? (
    <span title="Salve a proposta antes de validar os custos dos itens recém-adicionados.">
      {button}
    </span>
  ) : button;
}

export default function ProposalCostChecklist({ proposalId, grid, open, onOpenChange, catalogCostResolver, isTotalCostResolver, catalogSalePriceResolver }: Props) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const costItems = grid.filter(i => !!i.catalog_item_id && i.category !== "Hospedagem");

  const { data: savedChecks = EMPTY_CHECKS, isLoading, error: loadError } = useQuery({
    queryKey: ["cost-checks", proposalId],
    queryFn: async () => {
      if (!proposalId) return [];
      const { data, error } = await db.from("proposal_cost_checks").select("*").eq("proposal_id", proposalId);
      if (error) throw error;
      return (data || []) as (CheckRow & { id: string })[];
    },
    select: (data: CheckRow[]) => data.filter(c => c.day_number >= 0),
    enabled: !!proposalId && open,
  });

  const { data: financeVersion } = useQuery({
    queryKey: ["proposal-finance-version", proposalId],
    queryFn: async () => {
      const { data, error } = await db.from("proposals").select("finance_version").eq("id", proposalId).single();
      if (error) throw error;
      return data.finance_version as number;
    },
    enabled: !!proposalId && open,
  });
  const [version, setVersion] = useState<number | null>(null);
  useEffect(() => { if (open && financeVersion != null) setVersion(financeVersion); }, [open, financeVersion]);

  const [rows, setRows] = useState<CheckRow[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterCategories, setFilterCategories] = useState<string[]>([]);
  const [filterPending, setFilterPending] = useState(false);

  const costItemsKey = useMemo(() => {
    return costItems.map(item => {
      const catalogCost = catalogCostResolver ? catalogCostResolver(item) : item.cost;
      return `${JSON.stringify(costSnapshot(item))}-${catalogCost}-${item.cost}`;
    }).join("|");
  }, [costItems, catalogCostResolver]);

  useEffect(() => {
    if (!open) return;
    const merged = costItems.map(item => {
      const existing = checklistSavedValues(item,savedChecks) as CheckRow | undefined;
      const catalogCost = catalogCostResolver ? catalogCostResolver(item) : item.cost;
      const isTotal = isTotalCostResolver ? isTotalCostResolver(item) : false;
      
      const proposalCostTotal = isTotal ? (item.cost * (item.qty || 1)) : item.cost;
      
      // Never import amount/notes from an unrelated or unbound positional check. Zero is valid.
      const actual = existing ? Number(existing.actual_cost) : proposalCostTotal;

      return {
        id: existing?.id,
        item_id: item.id,
        expected_snapshot: costSnapshot(item),
        day_number: item.day_number,
        item_index: item.item_index,
        catalog_cost: catalogCost,
        proposal_cost: proposalCostTotal,
        actual_cost: actual,
        unit_sale: Number(item.value || 0),
        reason: "",
        is_verified: existing?.is_verified ?? false,
        notes: existing?.notes ?? "",
      };
    });
    setRows(merged);
  }, [open, savedChecks, costItemsKey, isTotalCostResolver]);

  // Reset filters when closing
  useEffect(() => {
    if (!open) {
      setSearchTerm("");
      setFilterCategories([]);
      setFilterPending(false);
    }
  }, [open]);

  const uniqueCategories = useMemo(() => {
    const cats = new Set<string>();
    costItems.forEach(i => { if (i.category) cats.add(i.category); });
    return Array.from(cats).sort();
  }, [costItems]);

  const toggleCategory = useCallback((cat: string) => {
    setFilterCategories(prev =>
      prev.includes(cat) ? prev.filter(c => c !== cat) : [...prev, cat]
    );
  }, []);

  const pendingItems = useMemo(() => {
    return rows.filter(r => !r.is_verified).map(r => {
      const item = costItems.find(i => i.day_number === r.day_number && i.item_index === r.item_index);
      return { ...r, item };
    }).filter(r => r.item);
  }, [rows, costItems]);

  const filteredRows = useMemo(() => {
    return rows.filter(r => {
      const item = costItems.find(i => i.day_number === r.day_number && i.item_index === r.item_index);
      if (!item) return false;
      if (filterPending && r.is_verified) return false;
      if (filterCategories.length > 0 && !filterCategories.includes(item.category)) return false;
      if (searchTerm) {
        const term = searchTerm.toLowerCase();
        const name = (item.item_name || "").toLowerCase();
        const cat = (item.category || "").toLowerCase();
        if (!name.includes(term) && !cat.includes(term)) return false;
      }
      return true;
    });
  }, [rows, costItems, filterCategories, searchTerm, filterPending]);

  const updateRow = useCallback((dayNum: number, idx: number, patch: Partial<CheckRow>) => {
    setRows(prev => prev.map(r => {
      if (r.day_number === dayNum && r.item_index === idx) {
        return { ...r, ...patch };
      }
      return r;
    }));
  }, []);

  // v1 reviews one item at a time, with an explicit reason, and edits cost AND
  // sale together (FIN-05). Each confirmed review bumps the proposal's
  // finance_version, which the next review in this session must carry.
  const reviewMutation = useMutation({
    mutationFn: async ({ row, item }: { row: CheckRow; item: DayItem }) => {
      if (!proposalId) throw new Error("Proposta não identificada.");
      if (version == null) throw new Error("Recarregue antes de confirmar: versão da proposta ainda não carregou.");
      if (!row.reason.trim()) throw new Error("Informe o motivo da conferência.");
      return financeApiCommand<{ version: number }>(`/proposals/${proposalId}/cost-sale-review`, {
        proposal_id: proposalId,
        expected_version: version,
        entity_kind: "item",
        entity_id: item.id,
        expected_snapshot: costSnapshot(item),
        unit_cost: money2(row.actual_cost),
        unit_sale: money2(row.unit_sale),
        reason: row.reason.trim(),
      });
    },
    onError: (error: Error, { row, item }) => {
      const description = error instanceof FinanceApiException && error.code === "VERSION_CONFLICT"
        ? "A proposta mudou desde que você abriu a conferência. Feche e reabra o painel."
        : error.message;
      toast({ title: `Conferência de "${item.item_name || item.category}" não salva`, description, variant: "destructive" });
    },
    onSuccess: (result, { row, item }) => {
      setVersion(result.version);
      updateRow(row.day_number, row.item_index, { is_verified: true, reason: "" });
      qc.invalidateQueries({ queryKey: ["cost-checks", proposalId] });
      toast({ title: `Conferência de "${item.item_name || item.category}" salva` });
    },
  });

  // Checks left behind when an item's identity changed underneath them
  // (composition edited after a conference). The v1 release command only
  // operates on a *live, matching* item — it has no bulk cleanup for checks
  // that no longer bind to anything, so this list is read-only history now.
  const unresolved = savedChecks.filter(c => !costItems.some(item => boundCheckMatches(item,c)));

  const verified = rows.filter(r => r.is_verified).length;
  const total = rows.length;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-lg overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-primary" />
            Checklist de Custos
            <Badge variant="outline" className="ml-auto text-xs">
              {verified}/{total} validados
            </Badge>
            <Button 
              variant="ghost" 
              size="icon" 
              className="h-8 w-8 text-muted-foreground hover:text-primary"
              title="Recalcular com base nos valores sugeridos"
              onClick={() => {
                const resetRows = rows.map(r => {
                  const item = costItems.find(i => i.day_number === r.day_number && i.item_index === r.item_index);
                  if (!item) return r;
                  const isTotal = isTotalCostResolver ? isTotalCostResolver(item) : false;
                  const targetCost = isTotal ? (item.cost * (item.qty || 1)) : item.cost;
                  return { ...r, actual_cost: targetCost, is_verified: false };
                });
                setRows(resetRows);
                toast({ title: "Valores recalculados", description: "Todos os custos foram resetados para os valores sugeridos da proposta." });
              }}
            >
              <Save className="h-4 w-4 rotate-180" />
            </Button>
          </SheetTitle>
        </SheetHeader>

        {loadError && <p role="alert">Erro ao carregar conferências. Reabra o painel antes de salvar.</p>}
        {unresolved.length > 0 && <div className="my-4 border p-3 text-sm">
          <p>Conferências sem vínculo seguro ou com identidade antiga: histórico apenas, não foram aplicadas aos itens atuais. A limpeza desse histórico legado ainda não tem um caminho pela interface v1 — fica pendente de implementação.</p>
          {unresolved.map(c => <p key={c.id}>Dia {c.day_number}, posição {c.item_index}: {formatBRL(Number(c.actual_cost))} — {c.notes || 'Sem nota'} {c.is_verified ? '(conferido antigo)' : '(não conferido)'}</p>)}
        </div>}
        {isLoading ? (
          <p className="text-sm text-muted-foreground mt-4">Carregando...</p>
        ) : (
          <div className="mt-4 space-y-3">
            {/* Filters */}
            <div className="space-y-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  placeholder="Buscar por produto..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="h-8 text-xs pl-8"
                />
              </div>
              {uniqueCategories.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {uniqueCategories.map(cat => (
                    <Badge
                      key={cat}
                      variant={filterCategories.includes(cat) ? "default" : "outline"}
                      className="cursor-pointer text-[10px] px-2 py-0.5 select-none"
                      onClick={() => toggleCategory(cat)}
                    >
                      {cat}
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            {/* Pending alert */}
            {pendingItems.length > 0 && (
              <Alert className="border-amber-200 bg-amber-50 text-amber-800">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <AlertDescription className="text-[11px] space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{pendingItems.length} {pendingItems.length === 1 ? "item pendente" : "itens pendentes"} de validação</span>
                    <Button
                      type="button"
                      variant={filterPending ? "default" : "outline"}
                      size="sm"
                      className="h-6 text-[10px] px-2 gap-1"
                      onClick={() => setFilterPending(!filterPending)}
                    >
                      <Filter className="h-3 w-3" />
                      {filterPending ? "Mostrar todos" : "Filtrar pendentes"}
                    </Button>
                  </div>
                  {!filterPending && (
                    <ul className="list-disc list-inside pl-0.5 space-y-0.5 max-h-24 overflow-y-auto">
                      {pendingItems.slice(0, 8).map((p, i) => (
                        <li key={i} className="text-[10px]">D{p.day_number} — {p.item?.item_name || p.item?.category} ({p.item?.category})</li>
                      ))}
                      {pendingItems.length > 8 && (
                        <li className="text-[10px] text-muted-foreground">...e mais {pendingItems.length - 8}</li>
                      )}
                    </ul>
                  )}
                </AlertDescription>
              </Alert>
            )}

            {/* List */}
            <div className="space-y-2">
              {filteredRows.map((r) => {
                const item = costItems.find(i => i.day_number === r.day_number && i.item_index === r.item_index);
                if (!item) return null;
                return (
                  <div
                    key={`${r.day_number}-${r.item_index}`}
                    className={`border rounded-lg p-3 space-y-2 transition-colors ${r.is_verified ? "bg-muted/30 border-primary/20" : "bg-background border-border"}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{item.item_name || item.category}</p>
                        <div className="flex items-center gap-1.5">
                          <p className="text-[10px] text-muted-foreground">
                            Dia {item.day_number} · {item.category} · Qtd: {item.qty}
                          </p>
                          {item.value === 0 && (
                            <Badge variant="outline" className="text-[9px] text-amber-600 border-amber-300 px-1.5 py-0">
                              Venda R$ 0
                            </Badge>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Checkbox checked={r.is_verified} disabled />
                        <span className="text-[10px] text-muted-foreground">Confirmado</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-2 text-xs">
                      <div>
                        <span className="text-muted-foreground block mb-0.5">Lucro</span>
                        {(() => {
                          const isTotal = isTotalCostResolver ? isTotalCostResolver(item) : false;
                          const totalRevenue = isTotal && catalogSalePriceResolver
                            ? catalogSalePriceResolver(item)
                            : Number(r.unit_sale || 0) * (item.qty || 1);
                          const totalCost = isTotal ? (r.actual_cost || 0) : (r.actual_cost || 0) * (item.qty || 1);
                          const rawProfit = totalRevenue - totalCost;
                          const totalProfit = Math.abs(rawProfit) < 0.05 ? 0 : rawProfit;
                          const profitPct = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;
                          const color = totalProfit > 0 ? "text-green-600" : totalProfit < 0 ? "text-red-600" : "text-muted-foreground";
                          return (
                            <span className={`tabular-nums font-medium ${color}`}>{formatBRL(totalProfit)} <span className="text-[10px] font-normal">({profitPct.toFixed(1)}%)</span></span>
                          );
                        })()}
                      </div>
                      <div>
                        {(() => {
                          const isTotal = isTotalCostResolver ? isTotalCostResolver(item) : false;
                          return (
                            <>
                              <span className="text-muted-foreground block mb-0.5">
                                {isTotal ? "Venda /unidade" : "Venda /pessoa"}
                              </span>
                              <Input
                                type="number"
                                step="0.01"
                                min={0}
                                value={r.unit_sale}
                                onChange={(e) => updateRow(r.day_number, r.item_index, { unit_sale: Math.max(0, Number(e.target.value) || 0) })}
                                className="h-7 text-xs w-full"
                              />
                            </>
                          );
                        })()}
                      </div>
                      <div>
                        {(() => {
                          const isTotal = isTotalCostResolver ? isTotalCostResolver(item) : false;
                          const regCost = isTotal ? (r.catalog_cost * (item.qty || 1)) : r.catalog_cost;
                          return (
                            <>
                              <span className="text-muted-foreground block mb-0.5">
                                {isTotal ? "Custo cadastro" : "Custo cadastro /pessoa"}
                              </span>
                              <span className="tabular-nums">{formatBRL(regCost)}</span>
                            </>
                          );
                        })()}
                      </div>
                      <div>
                        <span className="text-muted-foreground block mb-0.5">
                          {isTotalCostResolver ? (isTotalCostResolver(item) ? "Custo real total" : "Custo real /pessoa") : "Custo real"}
                        </span>
                        <Input
                          type="number"
                          step="0.01"
                          min={0}
                          value={r.actual_cost}
                          onChange={(e) => {
                            const raw = Math.max(0, Number(e.target.value) || 0);
                            const v = raw;
                            updateRow(r.day_number, r.item_index, { actual_cost: v });
                          }}
                          className="h-7 text-xs w-full"
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Input
                        placeholder="Motivo da conferência (obrigatório para confirmar)"
                        value={r.reason}
                        onChange={(e) => updateRow(r.day_number, r.item_index, { reason: e.target.value })}
                        className="h-7 text-xs flex-1"
                      />
                      <Button
                        type="button"
                        size="sm"
                        className="h-7 gap-1 text-[10px] shrink-0"
                        disabled={!r.reason.trim() || reviewMutation.isPending || version == null}
                        onClick={() => reviewMutation.mutate({ row: r, item })}
                      >
                        <Check className="h-3 w-3" />
                        Confirmar
                      </Button>
                    </div>
                  </div>
                );
              })}

              {filteredRows.length === 0 && rows.length > 0 && (
                <p className="text-sm text-muted-foreground text-center py-6">Nenhum item corresponde aos filtros.</p>
              )}

              {rows.length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-6">Nenhum item com custo nesta proposta.</p>
              )}

            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
