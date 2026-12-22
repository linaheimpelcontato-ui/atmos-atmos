import { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Package, Plus, ImageIcon, Pencil, Trash2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { syncCatalog } from "@/lib/catalogSync";
import { PageHeader } from "@/components/admin/shared/PageHeader";
import { AtmosCard } from "@/components/admin/shared/AtmosCard";
import { ProductFilters } from "@/components/admin/products/ProductFilters";
import { ProductDialog } from "@/components/admin/products/ProductDialog";
import { CategoryDialog } from "@/components/admin/products/CategoryDialog";
import { DeleteConfirmationDialog } from "@/components/admin/shared/DeleteConfirmationDialog";
import ItineraryFormDialog from "@/components/admin/products/ItineraryFormDialog";
import {
  ProductTable, InlinePrice, productTypeLabels, DEDICATED_TYPES, 
  type Product, type UpdatePayload, type ColumnDef, useSmartFilters,
  ALL_COLUMNS, getVisibleColumns, saveVisibleColumns, type ColumnKey,
  getProductRegion, regionLabels
} from "@/components/admin/products/shared";
import { ProductTableRow } from "@/components/admin/products/ProductTableRow";
import { applyProductStatus, hasNoSupplier, productStatus, type CatalogStatus } from "@/components/admin/products/catalogRules";
import { priceTierLabels } from "@/lib/guideTariffs";
import { GuideTariffsCard } from "@/components/admin/products/GuideTariffsCard";
import { useRowSelection } from "@/hooks/useRowSelection";

import { exportProductsToExcel, readCatalogWorkbook } from "@/lib/excelUtils";
import { planCatalogImport, type CatalogImportPlan } from "@/lib/catalogExcel";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

export default function AdminProducts() {
  const [search, setSearch] = useState("");
  // Regras 2 e 25 (decisão #51): filtros de cadastro.
  const [catalogFilter, setCatalogFilter] = useState<"all" | "no_supplier" | "to_verify">("all");
  const [activeTab, setActiveTab] = useState("experience");
  const [visibleColumns, setVisibleColumns] = useState<ColumnKey[]>(getVisibleColumns(activeTab));
  
  useEffect(() => {
    setVisibleColumns(getVisibleColumns(activeTab));
  }, [activeTab]);

  const handleVisibleColumnsChange = (cols: ColumnKey[]) => {
    setVisibleColumns(cols);
    saveVisibleColumns(activeTab, cols);
  };

  const [dialogOpen, setDialogOpen] = useState(false);
  const [itinDialogOpen, setItinDialogOpen] = useState(false);
  const [catDialogOpen, setCatDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [bulkDeleteDialogOpen, setBulkDeleteDialogOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<string | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  const { toast } = useToast();
  const qc = useQueryClient();

  const { data: products = [], isLoading } = useQuery({
    queryKey: ["admin-products"],
    queryFn: async () => {
      const { data, error } = await supabase.from("products").select("*").order("name");
      if (error) throw error;
      return data as Product[];
    },
  });

  const dynamicTabs = useMemo(() => {
    const customTypes = new Set<string>();
    products.forEach((p) => {
      if (!DEDICATED_TYPES.includes(p.type)) customTypes.add(p.type);
    });
    return Array.from(customTypes).sort();
  }, [products]);

  const allTypes = useMemo(() => [...DEDICATED_TYPES, ...dynamicTabs], [dynamicTabs]);
  const getTypeLabel = (type: string) => productTypeLabels[type] || type.charAt(0).toUpperCase() + type.slice(1);

  const syncMutation = useMutation({
    mutationFn: syncCatalog,
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ["admin-products"] });
      toast({ title: "Catálogo sincronizado", description: `${result.inserted} novos, ${result.skipped} existiam.` });
    },
    onError: (err: Error) => {
      toast({ title: "Erro na sincronização", description: err.message, variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, variables, ...fields }: UpdatePayload) => {
      let finalVariables = variables;
      
      if (variables) {
        // Fetch the absolute latest variables from DB
        const { data: current, error: fetchError } = await supabase
          .from("products")
          .select("variables")
          .eq("id", id)
          .single();
          
        if (fetchError) throw fetchError;
        
        let existingVars = {};
        if (current?.variables) {
          existingVars = typeof current.variables === 'string' 
            ? JSON.parse(current.variables) 
            : current.variables;
        }
        
        finalVariables = { ...existingVars, ...variables };
      }

      const updateData: Record<string, unknown> = { 
        ...fields,
        ...(finalVariables ? { variables: finalVariables } : {}),
        updated_at: new Date().toISOString() // Force timestamp update
      };

      console.log("Saving product update:", { id, updateData });

      const { data, error } = await supabase
        .from("products")
        .update(updateData)
        .eq("id", id)
        .select()
        .single();
        
      if (error) throw error;
      if (!data) throw new Error("Falha ao verificar atualização do produto");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-products"] });
      toast({ title: "Produto atualizado" });
    },
    onError: (err: Error) => {
      console.error("Update error:", err);
      toast({ title: "Erro ao atualizar", description: err.message, variant: "destructive" });
    }
  });

  // Regra 22 (decisão #51): a importação mostra antes o que muda e só grava depois da confirmação.
  const [importPlan, setImportPlan] = useState<CatalogImportPlan | null>(null);
  const fetchAllSuppliers = async () => {
    const { data, error } = await supabase.from("suppliers").select("id, name");
    if (error) throw error;
    return (data || []) as { id: string; name: string }[];
  };

  const importMutation = useMutation({
    mutationFn: async (plan: CatalogImportPlan) => {
      if (plan.creates.length) {
        const { error } = await supabase.from("products").insert(plan.creates as any[]);
        if (error) throw error;
      }
      for (const u of plan.updates) {
        const { error } = await supabase.from("products").update(u.patch as any).eq("id", u.id);
        if (error) throw new Error(`${u.id}: ${error.message}`);
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-products"] });
      setImportPlan(null);
      toast({ title: "Catálogo importado" });
    },
    onError: (err: Error) => {
      toast({ title: "Erro na importação", description: err.message, variant: "destructive" });
    },
  });

  const handleImport = async (file: File) => {
    try {
      const sheets = await readCatalogWorkbook(file);
      const plan = planCatalogImport(products, await fetchAllSuppliers(), sheets);
      if (!plan.creates.length && !plan.updates.length) {
        // Diz se o arquivo foi lido e está igual ao cadastro, ou se não tinha nada para ler.
        const read = Object.values(sheets).reduce((n, rows) => n + rows.length, 0);
        toast({
          title: read && !plan.warnings.length ? "Nada mudou" : "Nada para importar",
          description: plan.warnings[0] || (read ? `Lemos ${read} linha${read === 1 ? "" : "s"} e o arquivo está igual ao cadastro.` : "Não encontramos produtos ou opções no arquivo."),
          variant: "default",
        });
        return;
      }
      setImportPlan(plan);
    } catch (err: any) {
      toast({ title: "Erro no arquivo", description: err.message, variant: "destructive" });
    }
  };

  // Status grava is_active e a marca "A verificar" juntos (troca o variables inteiro, para poder tirar a marca).
  const statusMutation = useMutation({
    mutationFn: async ({ product, status }: { product: Product; status: CatalogStatus }) => {
      const { data: current, error: readError } = await supabase.from("products").select("variables").eq("id", product.id).single();
      if (readError) throw readError;
      const next = applyProductStatus((current?.variables as Record<string, unknown>) || {}, status);
      const { error } = await supabase.from("products").update(next as any).eq("id", product.id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-products"] }),
    onError: (err: Error) => toast({ title: "Erro ao mudar o status", description: err.message, variant: "destructive" }),
  });

  const handleExport = async () => {
    try {
      exportProductsToExcel(products, await fetchAllSuppliers());
    } catch (err: any) {
      toast({ title: "Erro ao exportar", description: err.message, variant: "destructive" });
    }
  };

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("products").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-products"] });
      setDeleteDialogOpen(false);
      setItemToDelete(null);
      setDialogOpen(false);
      setEditingProduct(null);
      toast({ title: "Produto excluído" });
    },
    onError: (err: Error) => {
      toast({ title: "Erro ao excluir", description: err.message, variant: "destructive" });
    },
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.from("products").delete().in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-products"] });
      selection.clear();
      setBulkDeleteDialogOpen(false);
      toast({ title: "Produtos excluídos com sucesso" });
    },
    onError: (err: Error) => {
      toast({ title: "Erro ao excluir produtos", description: err.message, variant: "destructive" });
    },
  });

  const saveMutation = useMutation({
    mutationFn: async (payload: any) => {
      const { id, ...data } = payload;
      if (id) {
        const { error } = await supabase.from("products").update(data).eq("id", id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("products").insert([data]);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-products"] });
      setDialogOpen(false);
      setEditingProduct(null);
      toast({ title: "Produto salvo com sucesso" });
    },
    onError: (err: Error) => {
      toast({ title: "Erro ao salvar", description: err.message, variant: "destructive" });
    },
  });

  const filterState = useSmartFilters();
  const selection = useRowSelection();

  const columns: ColumnDef[] = useMemo(() => {
    return [
      ...visibleColumns.map(key => {
        const col = ALL_COLUMNS.find(c => c.key === key);
        const sortKeys: Record<string, string> = {
          name: "name",
          price: "unit_price",
          cost_price: "cost_price",
          status: "is_active",
          type: "type",
          subcategory: "variables->subcategory",
          category: "category",
          variations: "variables->variations",
          region: "variables->region",
          empresa: "variables->empresa",
          responsavel: "variables->responsavel",
          comissao: "variables->comissao",
          difficulty: "variables->difficulty",
          duration: "variables->duracao",
          cnpj: "variables->fiscal_cnpj",
          instagram: "variables->instagram",
          site: "variables->site",
          capacity: "variables->total_capacity",
          rooms: "variables->total_rooms",
          seasonality: "variables->sazonalidade",
          distance_trail: "variables->distanceKm",
          distance_car: "variables->distanceCarKm",
          tax_rate: "variables->fiscal_tax_rate",
          pricing_type: "variables->pricingType",
          limit_pax: "variables->limitPeople",
          price_tier: "variables->priceTier",
          guide_limit: "variables->guideLimit",
        };
        
        return {
          label: col?.label || key,
          sortKey: sortKeys[key],
          valueExtractor: (p: any) => {
            const v = p.variables || {};
            if (key === "region") return getProductRegion(p);
            // Map table key to variable key if they differ
            const varMap: Record<string, string> = {
              duration: "duracao",
              seasonality: "sazonalidade",
              distance_trail: "distanceKm",
              distance_car: "distanceCarKm",
              capacity: "total_capacity",
              rooms: "total_rooms",
              notes: "operational_notes",
              tax_rate: "fiscal_tax_rate",
              cnpj: "fiscal_cnpj",
              pricing_type: "pricingType",
              limit_pax: "limitPeople",
              price_tier: "priceTier",
              guide_limit: "guideLimit",
            };
            const vKey = varMap[key] || key;
            const val = v[vKey] !== undefined ? v[vKey] : (p[vKey] !== undefined ? p[vKey] : p[key]);
            return val;
          },
          labelMap: key === "region" ? regionLabels : key === "price_tier" ? priceTierLabels : (key === "status" ? { true: "Público", false: "Oculto" } : undefined),
        };
      }),
      { label: "Ações" }
    ];
  }, [visibleColumns]);

  const filteredProducts = useMemo(() => {
    let result = products.filter(p => p.type === activeTab);
    if (catalogFilter === "no_supplier") result = result.filter(p => hasNoSupplier(p));
    if (catalogFilter === "to_verify") result = result.filter(p => productStatus(p) === "to_verify");
    if (search) {
      const s = search.toLowerCase();
      result = result.filter(p => {
        const vars = (p.variables || {}) as any;
        return p.name.toLowerCase().includes(s) || 
               (p.category && p.category.toLowerCase().includes(s)) ||
               (vars.subcategory && String(vars.subcategory).toLowerCase().includes(s)) ||
               (p.description && p.description.toLowerCase().includes(s));
      });
    }
    return filterState.applyFilters(result);
  }, [products, activeTab, search, filterState, catalogFilter]);

  const tabCatalogCounts = useMemo(() => {
    const inTab = products.filter(p => p.type === activeTab);
    return { noSupplier: inTab.filter(p => hasNoSupplier(p)).length, toVerify: inTab.filter(p => productStatus(p) === "to_verify").length };
  }, [products, activeTab]);

  const counts = useMemo(() => {
    return allTypes.reduce((acc, t) => {
      acc[t] = products.filter(p => p.type === t).length;
      return acc;
    }, {} as Record<string, number>);
  }, [allTypes, products]);

  return (
    <div className="flex flex-col min-h-screen bg-admin-bg animate-in fade-in duration-500">
      <PageHeader
        title="Gestão de Produtos"
        subtitle="Administre seu catálogo de experiências, cachoeiras e serviços"
        icon={Package}
        actions={
          <div className="flex items-center gap-3">
            {selection.selectedIds.size > 0 && (
              <Button
                variant="destructive"
                onClick={() => setBulkDeleteDialogOpen(true)}
                className="h-11 px-6 rounded-xl font-bold uppercase tracking-widest text-xs flex gap-2 animate-in slide-in-from-right duration-300 shadow-lg shadow-red-500/10"
              >
                <Trash2 className="h-4 w-4" />
                Excluir ({selection.selectedIds.size})
              </Button>
            )}
            <Button
              onClick={() => { 
                setEditingProduct(null); 
                // Use case-insensitive check and ensure it's exactly the itinerary type
                if (activeTab.toLowerCase() === "itinerary") {
                  setItinDialogOpen(true);
                } else {
                  setDialogOpen(true);
                }
              }}
              className="bg-admin-primary hover:bg-black text-white px-6 h-11 rounded-xl shadow-lg shadow-admin-primary/20 font-bold uppercase tracking-widest text-xs transition-all active:scale-95 flex gap-2"
            >
              <Plus className="h-4 w-4" />
              Novo Produto
            </Button>
          </div>
        }
      />

        <AtmosCard className="flex-1 flex flex-col shadow-sm border-admin-border/40">
          <ProductFilters
            search={search}
            onSearchChange={setSearch}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            allTypes={allTypes}
            getTypeLabel={getTypeLabel}
            counts={counts}
            onNewCategory={() => setCatDialogOpen(true)}
            onSync={() => syncMutation.mutate()}
            isSyncing={syncMutation.isPending}
            onExport={handleExport}
            onImport={handleImport}
            visibleColumns={visibleColumns}
            onVisibleColumnsChange={handleVisibleColumnsChange}
          />

          <div className="flex flex-wrap items-center gap-2 pt-4 text-xs">
            {([
              ["all", "Todos"],
              ["no_supplier", `Sem fornecedor (${tabCatalogCounts.noSupplier})`],
              ["to_verify", `A verificar (${tabCatalogCounts.toVerify})`],
            ] as const).map(([k, label]) => (
              <button key={k} type="button" onClick={() => setCatalogFilter(k)}
                className={`rounded-full border px-3 py-1 font-semibold ${catalogFilter === k ? "bg-admin-primary text-white border-admin-primary" : "border-admin-border text-muted-foreground hover:bg-admin-muted"}`}>
                {label}
              </button>
            ))}
            {tabCatalogCounts.noSupplier > 0 && catalogFilter !== "no_supplier" && (
              <span className="text-amber-700">{tabCatalogCounts.noSupplier} produto(s) sem fornecedor nesta aba.</span>
            )}
          </div>

          <div className="flex-1 py-6">
            {activeTab === "waterfall" && <GuideTariffsCard />}
            <ProductTable
              products={filteredProducts}
              columnDefs={columns}
              isLoading={isLoading}
              filterState={filterState}
              selectedIds={selection.selectedIds}
              onToggleRow={selection.toggle}
              onToggleAll={selection.toggleAll}
              renderRow={(p) => (
                <ProductTableRow
                  key={p.id}
                  product={p}
                  selected={selection.isSelected(p.id)}
                  visibleColumns={visibleColumns}
                  onToggle={selection.toggle}
                  onClick={(product) => {
                    setEditingProduct(product);
                    if (product.type === "itinerary") setItinDialogOpen(true);
                    else setDialogOpen(true);
                  }}
                  onUpdateField={(id, field, value) => updateMutation.mutate({ id, [field]: value })}
                  onUpdateVariables={(id, vars) => updateMutation.mutate({ id, variables: vars })}
                  onToggleActive={(id, active) => updateMutation.mutate({ id, is_active: active })}
                  onSetStatus={(prod, st) => statusMutation.mutate({ product: prod, status: st })}
                  onDelete={(id) => {
                    setItemToDelete(id);
                    setDeleteDialogOpen(true);
                  }}
                  getTypeLabel={getTypeLabel}
                />
              )}
            />
          </div>
        </AtmosCard>

      <ProductDialog
        open={dialogOpen}
        onOpenChange={(open) => { setDialogOpen(open); if (!open) setEditingProduct(null); }}
        editingProduct={editingProduct}
        onSave={(data) => {
          if (editingProduct) saveMutation.mutate({ ...data, id: editingProduct.id });
          else saveMutation.mutate(data);
        }}
        isSaving={saveMutation.isPending}
        allTypes={allTypes}
        getTypeLabel={getTypeLabel}
        allProducts={products}
      />

      <CategoryDialog
        open={catDialogOpen}
        onOpenChange={setCatDialogOpen}
        onCreated={(slug, name) => {
          setActiveTab(slug);
          toast({ title: `Categoria "${name}" criada` });
        }}
      />

      <AlertDialog open={!!importPlan} onOpenChange={(o) => { if (!o && !importMutation.isPending) setImportPlan(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Importar catálogo</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                {importPlan && <>
                  <p>Produtos: {importPlan.productsCreated} novo(s), {importPlan.productsUpdated} alterado(s).</p>
                  <p>Opções: {importPlan.variationsCreated} nova(s), {importPlan.variationsUpdated} alterada(s).</p>
                  <p className="text-xs text-muted-foreground">Coluna ausente ou célula vazia não apaga nada. Produto novo sem status entra como Inativo.</p>
                  {importPlan.warnings.length > 0 && (
                    <ul className="max-h-40 overflow-y-auto list-disc pl-5 text-xs text-amber-800">
                      {importPlan.warnings.map((w, i) => <li key={i}>{w}</li>)}
                    </ul>
                  )}
                </>}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={importMutation.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction disabled={importMutation.isPending} onClick={(e) => { e.preventDefault(); if (importPlan) importMutation.mutate(importPlan); }}>
              {importMutation.isPending ? "Gravando…" : "Confirmar e gravar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <DeleteConfirmationDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        onConfirm={() => itemToDelete && deleteMutation.mutate(itemToDelete)}
        isLoading={deleteMutation.isPending}
        title="Excluir Produto"
        description="Deseja realmente remover este produto do catálogo? Esta ação não pode ser revertida."
      />

      <DeleteConfirmationDialog
        open={bulkDeleteDialogOpen}
        onOpenChange={setBulkDeleteDialogOpen}
        onConfirm={() => bulkDeleteMutation.mutate(Array.from(selection.selectedIds))}
        isLoading={bulkDeleteMutation.isPending}
        itemCount={selection.selectedIds.size}
        title="Excluir Produtos"
        description={`Você está prestes a excluir ${selection.selectedIds.size} produtos selecionados. Confirma esta ação?`}
      />

      <ItineraryFormDialog
        open={itinDialogOpen}
        onOpenChange={(open) => { setItinDialogOpen(open); if (!open) setEditingProduct(null); }}
        product={editingProduct}
        allProducts={products}
        isSaving={saveMutation.isPending || deleteMutation.isPending}
        onSave={async (data) => {
          if (editingProduct) {
            const { error } = await supabase.from("products").update({
              name: data.name, description: data.description, category: data.category,
              is_active: data.is_active, variables: JSON.parse(JSON.stringify(data.variables)),
            }).eq("id", editingProduct.id);
            if (error) { toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" }); return; }
          } else {
            const { error } = await supabase.from("products").insert([{
              name: data.name, description: data.description, type: "itinerary", category: data.category,
              segment: "b2c", is_active: data.is_active, variables: JSON.parse(JSON.stringify(data.variables)), unit_price: 0,
            }]);
            if (error) { toast({ title: "Erro ao cadastrar", description: error.message, variant: "destructive" }); return; }
          }
          qc.invalidateQueries({ queryKey: ["admin-products"] });
          setItinDialogOpen(false);
          setEditingProduct(null);
          toast({ title: editingProduct ? "Roteiro atualizado" : "Roteiro cadastrado" });
        }}
        onDelete={(id) => {
          setItemToDelete(id);
          setDeleteDialogOpen(true);
        }}
      />
    </div>
  );
}
